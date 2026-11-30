import type { PluginContextV2, V2Json } from "../../integrations/navopath-plugin-api/v2";
import type { ReadingController } from "./main";
import type { ReadingLibrary } from "./model";
import { sourceUsesProfile } from "./wereadSync";
import { createWeReadClient } from "./wereadProtocol";
import { startWeReadPoller, pollWeReadLibrary, refreshWeReadShelf, SHELF_REFRESH_INTERVAL } from "./wereadPolling";
import { decodeWeReadTracking, type ReadingSession } from "./wereadActivity";

const PENDING = "weread-observed-sessions";

function isSession(value: unknown): value is ReadingSession {
  if (!value || typeof value !== "object") return false;
  const record = value as ReadingSession;
  return typeof record.connectionId === "string" && typeof record.streamId === "string" &&
    typeof record.bookId === "string" && [record.fromSeconds, record.toSeconds, record.startAt, record.endAt].every(n => Number.isSafeInteger(n) && n >= 0) &&
    record.toSeconds > record.fromSeconds && record.endAt > record.startAt && record.seconds === record.toSeconds - record.fromSeconds;
}

export function startReadingBackground(ctx: PluginContextV2, controller: ReadingController) {
  if (!ctx.connections.weread.available || !ctx.capabilities.includes("activity.recordCounter")) return;
  const client = createWeReadClient(ctx.connections.weread);
  let tracking = decodeWeReadTracking(null, crypto.randomUUID());
  let lastShelfRefresh = 0;
  let generation = 0;
  let blockedConnection: string | undefined;
  const bookState = () => controller.library ?? null;
  const current = (expected: number) => expected === generation && !ctx.signal.aborted && ctx.activity.ownsBackground();
  const request: Parameters<typeof pollWeReadLibrary>[0]["request"] = async (kind, argument) => {
    try {
      if (kind === "shelf") {
        const result = await client.shelf();
        return { ok: true, ...result, shelf: result.items };
      }
      if (!argument) return { ok: false, code: "format" };
      return { ok: true, ...await client.progress(argument) };
    } catch (error) { return { ok: false, code: error instanceof Error ? error.message : "unavailable" }; }
  };
  async function commit(session: ReadingSession, expected: number) {
    if (!current(expected)) throw new Error("Reading background ownership ended");
    const book = bookState()?.books.find(item => {
      const source = item.weread;
      return source?.kind === "book" && source.externalId === session.bookId &&
        (source.streamId ? source.streamId === session.streamId : source.connectionId === session.connectionId);
    });
    if (!book) return;
    const identity = await client.status();
    if (identity.connectionId !== session.connectionId || bookState()?.wereadPreferences?.autoRecord === false) return;
    const taskId = await controller.ensureCounterTask(book.id, session.streamId, () => current(expected));
    if (!current(expected)) throw new Error("Reading background ownership ended");
    const result = await ctx.activity.recordCounter({
      provider: "weread", entityId: book.id, taskId, streamId: session.streamId,
      fromSeconds: session.fromSeconds, toSeconds: session.toSeconds,
      startAt: new Date(session.startAt).toISOString(), endAt: new Date(session.endAt).toISOString(),
    });
    if (result === "invalid" || result === "unavailable") throw new Error("Reading activity unavailable");
  }
  const poller = startWeReadPoller(async () => {
    const expected = generation;
    if (!current(expected) || !controller.ready()) return { status: "busy" };
    await controller.refresh();
    if (!current(expected) || !controller.ready()) return { status: "busy" };
    const pending: unknown = await ctx.storage.readDevice(PENDING);
    if (!current(expected)) return { status: "idle" };
    if (Array.isArray(pending) && pending.length && pending.length <= 5 && pending.every(isSession)) {
      for (const session of pending) await commit(session, expected);
      if (!current(expected)) return { status: "idle" };
      await ctx.storage.writeDevice(PENDING, null);
    } else if (pending !== null) {
      await ctx.storage.writeDevice(PENDING, null);
    }
    const library = bookState();
    if (!library) return { status: "idle" };
    const preferences = library.wereadPreferences;
    if (!preferences?.autoImport && !library.books.some(book => book.weread?.kind === "book")) return { status: "idle" };
    const identity = await client.status();
    if (!current(expected) || !identity.connectionId || !identity.accountId || identity.connectionId === blockedConnection) return { status: "idle" };
    const profile = { connectionId: identity.connectionId, accountId: identity.accountId };
    const hasLinks = library.books.some(book => book.weread?.kind === "book" && sourceUsesProfile(book.weread, profile));
    if (!hasLinks && !(preferences?.autoImport && sourceUsesProfile(preferences, profile))) return { status: "idle" };
    const shared = {
      account: ctx.id, request, getLibrary: bookState, isCurrent: () => current(expected),
      mutate: (update: (value: ReadingLibrary) => ReadingLibrary) => controller.mutate(update),
    };
    if (Date.now() - lastShelfRefresh >= SHELF_REFRESH_INTERVAL) {
      const refreshed = await refreshWeReadShelf(shared);
      if (refreshed.status === "paused") {
        blockedConnection = identity.connectionId;
        return { status: "idle" };
      }
      if (refreshed.status !== "ok") return refreshed;
      lastShelfRefresh = Date.now();
    }
    if (!hasLinks || bookState()?.wereadPreferences?.autoRecord === false) return { status: "idle" };
    const polled = await pollWeReadLibrary({
      ...shared, profile, tracking,
      stageActivities: sessions => {
        if (!current(expected)) throw new Error("Reading background ownership ended");
        return ctx.storage.writeDevice(PENDING, sessions as unknown as V2Json);
      },
      onActivity: session => commit(session, expected),
      async persistTracking(next) {
        if (!current(expected)) return;
        await ctx.storage.writeDevice(PENDING, null);
        tracking = next;
      },
    });
    if (polled.status === "paused") {
      blockedConnection = identity.connectionId;
      return { status: "idle" };
    }
    return polled;
  });
  const wake = () => poller.wake();
  function connectionChanged() {
    generation++;
    tracking = decodeWeReadTracking(null, crypto.randomUUID());
    lastShelfRefresh = 0;
    blockedConnection = undefined;
    wake();
  }
  let initialized = false;
  const off = controller.subscribe(() => {
    if (!initialized && controller.ready()) { initialized = true; wake(); }
  });
  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
  ctx.register(() => {
    generation++;
    off();
    poller.stop();
    window.removeEventListener("focus", wake);
    window.removeEventListener("online", wake);
  });
  return { connectionChanged, wake };
}
