import type { ReadingLibrary } from "./model";
import type { WeReadAction, WeReadProgress, WeReadResult } from "./wereadConnection";
import { applyWeReadProgress, recentLinkedItems, syncWeReadShelf } from "./wereadSync";

export const POLL_INTERVAL = 5 * 60_000;
const MAX_BACKOFF = 60 * 60_000;
const activeRefreshes = new Set<string>();

/** Serialize whole refreshes (not just individual IPC calls) within the owning window. */
export function acquireWeReadRefresh(account: string): (() => void) | undefined {
  if (activeRefreshes.has(account)) return;
  activeRefreshes.add(account);
  let released = false;
  return () => { if (!released) { released = true; activeRefreshes.delete(account); } };
}
type Request = (action: WeReadAction, argument?: string) => Promise<WeReadResult>;
type Mutate = (update: (library: ReadingLibrary) => ReadingLibrary) => Promise<ReadingLibrary>;
export type PollResult = { status: "ok" | "idle" | "busy" | "paused" | "error"; code?: string };

export async function pollWeReadLibrary(options: {
  account: string; request: Request; getLibrary: () => ReadingLibrary | null;
  mutate: Mutate; isCurrent: () => boolean; now?: () => string;
}): Promise<PollResult> {
  const { account, request, getLibrary, mutate, isCurrent, now = () => new Date().toISOString() } = options;
  const library = getLibrary();
  if (!isCurrent() || !library || (!library.books.some(b => b.weread?.kind === "book") && !library.wereadPreferences?.autoImport)) return { status: "idle" };
  const release = acquireWeReadRefresh(account);
  if (!release) return { status: "busy" };
  const error = (code: string): PollResult => ({ status: code === "auth" || code === "not-connected" ? "paused" : code === "busy" ? "busy" : "error", code });
  try {
    const result = await request("shelf");
    if (!isCurrent()) return { status: "idle" };
    if (!result.ok) return error(result.code);
    if (!result.connectionId || !result.shelf) return error("response");
    const id = result.connectionId, items = result.shelf, timestamp = now();
    const next = syncWeReadShelf(getLibrary() ?? library, id, items, timestamp);
    const updates: WeReadProgress[] = [];
    let failure: PollResult | undefined;
    for (const item of recentLinkedItems(next, id, items)) {
      if (!isCurrent()) return { status: "idle" };
      const progress = await request("progress", item.id);
      if (!isCurrent()) return { status: "idle" };
      if (!progress.ok) { failure = error(progress.code); break; }
      if (progress.connectionId !== id || !progress.progress || progress.progress.id !== item.id) return error("response");
      updates.push(progress.progress);
    }
    // An authorization change invalidates the entire round.
    if (failure?.status === "paused" || !isCurrent()) return failure ?? { status: "idle" };
    if (next !== (getLibrary() ?? library) || updates.length) {
      await mutate(current => {
        if (!isCurrent()) throw Error("Reading refresh cancelled");
        // Reapply to the latest library; preserve explicit local progress and links.
        return updates.reduce((value, update) => applyWeReadProgress(value, id, update, timestamp),
          syncWeReadShelf(current, id, items, timestamp));
      });
    }
    return failure ?? { status: "ok" };
  } catch {
    return isCurrent() ? error("unavailable") : { status: "idle" };
  } finally { release(); }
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
