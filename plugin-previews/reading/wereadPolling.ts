import type { ReadingLibrary } from "./model";
import type { WeReadItem, WeReadProgress } from "./wereadProtocol";
import { applyWeReadProgress, sourceUsesProfile, syncWeReadShelf } from "./wereadSync";
import { observeWeReadCounter, advanceReadingSession, type WeReadTrackingState, type ReadingSession } from "./wereadActivity";

export const POLL_INTERVAL = 5 * 60_000;
export const SHELF_REFRESH_INTERVAL = 60 * 60_000;
const MAX_BACKOFF = 60 * 60_000;
const activeRefreshes = new Set<string>();

/** Serialize refreshes with the visible shelf's manual refresh in this renderer. */
export function acquireWeReadRefresh(account: string): (() => void) | undefined {
  if (activeRefreshes.has(account)) return;
  activeRefreshes.add(account);
  let released = false;
  return () => { if (!released) { released = true; activeRefreshes.delete(account); } };
}
type Observation = { ok: true; connectionId?: string; accountId?: string; shelf?: WeReadItem[]; progress?: WeReadProgress }
  | { ok: false; code: string };
type Request = (action: "shelf" | "progress", argument?: string) => Promise<Observation>;
type Mutate = (update: (library: ReadingLibrary) => ReadingLibrary) => Promise<ReadingLibrary>;
export type PollResult = { status: "ok" | "idle" | "busy" | "paused" | "error"; code?: string };

const failure = (code: string): PollResult => ({
  status: code === "auth" || code === "not-connected" || code === "connection-changed" ? "paused" : code === "busy" ? "busy" : "error",
  code,
});

/** Shelf metadata/import is deliberately separate from the five-minute progress poll. */
export async function refreshWeReadShelf(options: {
  account: string; request: Request; getLibrary: () => ReadingLibrary | null;
  mutate: Mutate; isCurrent: () => boolean; now?: () => string;
}): Promise<PollResult> {
  const { account, request, getLibrary, mutate, isCurrent, now = () => new Date().toISOString() } = options;
  if (!isCurrent() || !getLibrary()) return { status: "idle" };
  const release = acquireWeReadRefresh(account);
  if (!release) return { status: "busy" };
  try {
    const result = await request("shelf");
    if (!isCurrent()) return { status: "idle" };
    if (!result.ok) return failure(result.code);
    if (!result.connectionId || !result.accountId || !result.shelf) return failure("response");
    const timestamp = now();
    await mutate(current => {
      if (!isCurrent()) throw Error("Reading refresh cancelled");
      return syncWeReadShelf(current, result.connectionId!, result.accountId!, result.shelf!, timestamp);
    });
    return { status: "ok" };
  } catch { return isCurrent() ? failure("unavailable") : { status: "idle" }; }
  finally { release(); }
}

/** Query at most five recent linked electronic books. No shelf request is made here. */
export async function pollWeReadLibrary(options: {
  account: string; request: Request; getLibrary: () => ReadingLibrary | null;
  mutate: Mutate; isCurrent: () => boolean; tracking: WeReadTrackingState;
  profile?: { accountId: string; connectionId: string };
  persistTracking: (state: WeReadTrackingState) => void | Promise<void>;
  stageActivities?: (sessions: readonly ReadingSession[]) => Promise<void>;
  onActivity: (session: ReadingSession) => Promise<void>;
  now?: () => number;
}): Promise<PollResult> {
  const { account, request, getLibrary, mutate, isCurrent, tracking, profile, persistTracking, stageActivities, onActivity, now = () => Date.now() } = options;
  const library = getLibrary();
  if (!isCurrent() || !library || library.wereadPreferences?.autoRecord === false) return { status: "idle" };
  const linked = library.books.filter(book => book.weread?.kind === "book" && (!profile || sourceUsesProfile(book.weread, profile)))
    .sort((a,b) => (b.weread?.recent ?? 0) - (a.weread?.recent ?? 0)).slice(0,5);
  if (!linked.length) return { status: "idle" };
  const release = acquireWeReadRefresh(account);
  if (!release) return { status: "busy" };
  const staged: WeReadTrackingState = { ...tracking, books: { ...tracking.books } };
  const updates: Array<{connectionId:string; progress:WeReadProgress}> = [];
  const activities: ReadingSession[] = [];
  let firstFailure: PollResult | undefined;
  try {
    for (const book of linked) {
      if (!isCurrent()) return { status: "idle" };
      const source = book.weread!;
      const result = await request("progress", source.externalId);
      if (!isCurrent()) return { status: "idle" };
      if (!result.ok) {
        firstFailure ||= failure(result.code);
        if (firstFailure.status === "paused" || result.code === "rate-limit" || result.code === "busy") break;
        continue;
      }
      const identityMatches = source.streamId
        ? result.accountId === source.accountId && result.progress?.accountId === source.accountId && result.progress?.streamId === source.streamId
        : source.accountId
          ? result.accountId === source.accountId && result.progress?.accountId === source.accountId
          : result.connectionId === source.connectionId;
      if (!result.connectionId || !result.accountId || !result.progress || result.progress.id !== source.externalId || !identityMatches) {
        firstFailure ||= failure("connection-changed");
        if (firstFailure.status === "paused") break;
        continue;
      }
      const observedAt = now();
      const sample = { connectionId: result.connectionId, streamId: result.progress.streamId, bookId: source.externalId,
        seconds: result.progress.seconds, recent: result.progress.recent, observedAt };
      const previous = staged.books[source.externalId];
      const observation = observeWeReadCounter(previous?.sample, sample, undefined, previous?.pending);
      let session = previous?.session;
      let zeroPolls = previous?.zeroPolls ?? 0;
      if (observation.delta) {
        session = advanceReadingSession(session, observation.delta, zeroPolls);
        zeroPolls = 0;
        activities.push(session);
      } else {
        zeroPolls = Math.min(2, zeroPolls + 1);
        if (zeroPolls >= 2) session = undefined;
      }
      staged.books[source.externalId] = {
        ...(observation.baseline ? { sample: observation.baseline } : {}),
        ...(observation.pending ? { pending: observation.pending } : {}),
        ...(session ? { session } : {}), zeroPolls,
      };
      updates.push({ connectionId: result.connectionId, progress: result.progress });
    }
    if (!isCurrent()) return { status: "idle" };
    if (updates.length) await mutate(current => {
      if (!isCurrent()) throw Error("Reading refresh cancelled");
      return updates.reduce((value, item) => applyWeReadProgress(value, item.connectionId, item.progress, new Date(now()).toISOString()), current);
    });
    // Core activity writes are awaited before checkpoints advance. A failed write is retried
    // from the previous cumulative sample next cycle and uses a deterministic entry identity.
    if (activities.length) await stageActivities?.(activities);
    for (const activity of activities) {
      if (!isCurrent()) return { status: "idle" };
      await onActivity(activity);
    }
    if (!isCurrent()) return { status: "idle" };
    await persistTracking(staged);
    return firstFailure ?? { status: updates.length ? "ok" : "idle" };
  } catch { return isCurrent() ? failure("unavailable") : { status: "idle" }; }
  finally { release(); }
}

/** Single recursive timeout; no overlapping cycles and no timers after disposal.
 * Authorization errors wait for an explicit reconnect; transient errors back off. */
export function startWeReadPoller(run: () => Promise<PollResult>, report: (result: PollResult) => void = () => {}) {
  let stopped = false, running = false, wakePending = false, failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (delay: number) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void tick(); }, delay);
  };
  async function tick() {
    if (stopped || running) return;
    running = true;
    let result: PollResult;
    try { result = await run(); } catch { result = { status: "error", code: "unavailable" }; }
    running = false;
    if (stopped) return;
    report(result);
    if (wakePending) { wakePending = false; failures = 0; schedule(0); return; }
    if (result.status === "paused") return;
    failures = result.status === "error" ? Math.min(failures + 1, 8) : 0;
    schedule(result.status === "busy" ? 60_000 : Math.min(MAX_BACKOFF, POLL_INTERVAL * 2 ** failures));
  }
  schedule(0);
  return {
    wake() { if (stopped) return; if (running) { wakePending = true; return; } failures = 0; schedule(0); },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
