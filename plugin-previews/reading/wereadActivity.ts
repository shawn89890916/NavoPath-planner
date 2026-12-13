/** Conservative WeRead cumulative-counter observation.
 * updateTime is only a time clue; missing/stale samples never become invented sessions. */
export interface CounterSample {
  connectionId: string;
  streamId: string;
  bookId: string;
  seconds?: number;
  recent?: number;
  observedAt: number;
}
export interface ReadingDelta {
  connectionId: string; streamId: string; bookId: string; fromSeconds: number; toSeconds: number;
  startAt: number; endAt: number; seconds: number;
}
export interface ReadingSession extends ReadingDelta {}
export interface BookTracking {
  sample?: CounterSample;
  pending?: CounterSample;
  session?: ReadingSession;
  zeroPolls: number;
}
export interface WeReadTrackingState {
  version: 1;
  runtimeId: string;
  books: Record<string, BookTracking>;
}
const valid = (n: number | undefined): n is number => Number.isSafeInteger(n) && n! >= 0;
const sameCounter = (a: CounterSample, b: CounterSample) =>
  a.connectionId === b.connectionId && a.streamId === b.streamId && a.bookId === b.bookId;
const empty = (runtimeId: string): WeReadTrackingState => ({ version: 1, runtimeId, books: {} });
export function decodeWeReadTracking(raw: string | null, runtimeId: string): WeReadTrackingState {
  if (!raw) return empty(runtimeId);
  try {
    const value = JSON.parse(raw) as Partial<WeReadTrackingState>;
    if (value.version !== 1 || value.runtimeId !== runtimeId || !value.books || typeof value.books !== "object" || Array.isArray(value.books)) return empty(runtimeId);
    const books: Record<string, BookTracking> = {};
    for (const [id, item] of Object.entries(value.books)) {
      if (!item || typeof item !== "object" || !Number.isInteger(item.zeroPolls) || item.zeroPolls < 0 || item.zeroPolls > 2) continue;
      const sample = item.sample;
      if (sample && (sample.bookId !== id || typeof sample.connectionId !== "string" || !sample.connectionId || typeof sample.streamId !== "string" || !sample.streamId ||
          !valid(sample.seconds) || !valid(sample.observedAt) || (sample.recent !== undefined && !valid(sample.recent)))) continue;
      const pending = item.pending;
      const safePending = pending && sample && sameCounter(sample, pending) &&
        valid(sample.seconds) && valid(pending.seconds) && pending.seconds > sample.seconds &&
        valid(pending.observedAt) && pending.observedAt > sample.observedAt &&
        (pending.recent === undefined || valid(pending.recent)) ? pending : undefined;
      const session = item.session;
      if (session && (session.bookId !== id || typeof session.connectionId !== "string" || typeof session.streamId !== "string" || !session.streamId ||
          !valid(session.fromSeconds) || !valid(session.toSeconds) || session.toSeconds <= session.fromSeconds ||
          !valid(session.startAt) || !valid(session.endAt) || session.endAt <= session.startAt ||
          session.seconds !== session.toSeconds - session.fromSeconds)) continue;
      books[id] = { ...(sample ? { sample } : {}), ...(safePending ? { pending: safePending } : {}), ...(session ? { session } : {}), zeroPolls: item.zeroPolls };
    }
    return { version: 1, runtimeId, books };
  } catch { return empty(runtimeId); }
}
export const encodeWeReadTracking = (state: WeReadTrackingState) => JSON.stringify(state);

export function observeWeReadCounter(
  previous: CounterSample | undefined,
  sample: CounterSample,
  maxGapMs = 10 * 60_000,
  pending?: CounterSample,
): { baseline: CounterSample | undefined; pending?: CounterSample; delta?: ReadingDelta } {
  if (!valid(sample.seconds) || !valid(sample.observedAt) || typeof sample.connectionId !== "string" || !sample.connectionId || typeof sample.streamId !== "string" || !sample.streamId || !sample.bookId) return { baseline: undefined };
  const baseline = sample;
  if (!previous || !valid(previous.seconds) || !valid(previous.observedAt) || !sameCounter(sample, previous)) return { baseline };
  const latest = pending && sameCounter(previous, pending) && valid(pending.seconds) &&
    pending.seconds > previous.seconds && valid(pending.observedAt) && pending.observedAt > previous.observedAt ? pending : previous;
  const gap = sample.observedAt - latest.observedAt;
  if (gap <= 0) return latest === previous ? { baseline: previous } : { baseline: previous, pending: latest };
  const increment = sample.seconds - latest.seconds!;
  // Never carry old time across an offline gap, a reset, or an implausible counter jump.
  if (gap > maxGapMs || increment < 0 || increment * 1000 > gap) return { baseline };
  if (latest !== previous && sample.observedAt - previous.observedAt > 2 * maxGapMs) {
    return observeWeReadCounter(latest, sample, maxGapMs);
  }
  const seconds = sample.seconds - previous.seconds;
  if (!seconds) return { baseline };
  const hold = { baseline: previous, pending: sample };
  if (!valid(sample.recent)) return hold;
  const endAt = sample.recent * 1000, startAt = endAt - seconds * 1000;
  if (endAt > sample.observedAt) return { baseline };
  // Compare the lower bound at WeRead's whole-second precision. If its timestamp
  // hasn't caught up, keep the original counter and remember the latest poll separately.
  const previousSecond = Math.floor(previous.observedAt / 1000) * 1000;
  if (startAt < previousSecond || (valid(previous.recent) && sample.recent <= previous.recent) ||
      (latest !== previous && valid(latest.recent) && sample.recent < latest.recent)) return hold;
  return { baseline, delta: { connectionId: sample.connectionId, streamId: sample.streamId, bookId: sample.bookId,
    fromSeconds: previous.seconds, toSeconds: sample.seconds, startAt, endAt, seconds } };
}

/** Merge one book's contiguous counter increments across at most one empty poll.
 * Gaps remain visible in the estimated range; duration remains the exact counter delta. */
export function advanceReadingSession(previous: ReadingSession | undefined, delta: ReadingDelta, zeroPolls = 0, maxGapMs = 10 * 60_000): ReadingSession {
  if (!previous || zeroPolls >= 2 || previous.connectionId !== delta.connectionId || previous.streamId !== delta.streamId || previous.bookId !== delta.bookId ||
      previous.toSeconds !== delta.fromSeconds || delta.startAt < previous.endAt || delta.startAt - previous.endAt > maxGapMs) return { ...delta };
  return { ...previous, toSeconds: delta.toSeconds, endAt: delta.endAt, seconds: previous.seconds + delta.seconds };
}
export function mergeReadingDelta(a: ReadingDelta, b: ReadingDelta): ReadingDelta | undefined {
  if (a.connectionId !== b.connectionId || a.streamId !== b.streamId || a.bookId !== b.bookId || a.toSeconds !== b.fromSeconds || b.startAt < a.endAt || b.startAt - a.endAt > 10 * 60_000) return;
  return { ...a, toSeconds: b.toSeconds, endAt: b.endAt, seconds: a.seconds + b.seconds };
}
