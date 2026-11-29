/** Independent of the shelf's display cache. Do not infer old sessions from imported totals. */
export interface CounterSample {
  connectionId: string;
  bookId: string;
  seconds?: number;
  /** Provider's last reading update, epoch seconds. */
  recent?: number;
  observedAt: number;
}
export interface ReadingDelta {
  connectionId: string; bookId: string; fromSeconds: number; toSeconds: number;
  startAt: number; endAt: number; seconds: number;
}
export type CounterObservation = { baseline: CounterSample | undefined; delta?: ReadingDelta };
const valid = (n: number | undefined): n is number => Number.isSafeInteger(n) && n! >= 0;
export function observeWeReadCounter(previous: CounterSample | undefined, sample: CounterSample, maxGapMs = 10 * 60_000): CounterObservation {
  if (!valid(sample.seconds) || !valid(sample.observedAt)) return { baseline: undefined };
  const baseline = sample;
  if (!previous || !valid(previous.seconds) || !valid(previous.observedAt) ||
      sample.connectionId !== previous.connectionId || sample.bookId !== previous.bookId) return { baseline };
  const gap = sample.observedAt - previous.observedAt;
  if (gap <= 0) return { baseline: previous };
  const seconds = sample.seconds - previous.seconds;
  if (gap > maxGapMs || seconds <= 0 || seconds * 1000 > gap || !valid(sample.recent)) return { baseline };
  // A provider update is a time clue, not a verified session end. Reject stale/future
  // updates or durations that cannot fit in the observed interval.
  const endAt = sample.recent * 1000, startAt = endAt - seconds * 1000;
  if (endAt > sample.observedAt || startAt < previous.observedAt ||
      (valid(previous.recent) && sample.recent <= previous.recent)) return { baseline };
  return { baseline, delta: { connectionId: sample.connectionId, bookId: sample.bookId,
    fromSeconds: previous.seconds, toSeconds: sample.seconds, startAt, endAt, seconds } };
}
/** Only merge truly adjoining estimates. Gaps remain separate; never inflate duration. */
export function mergeReadingDelta(a: ReadingDelta, b: ReadingDelta): ReadingDelta | undefined {
  if (a.connectionId !== b.connectionId || a.bookId !== b.bookId ||
      a.toSeconds !== b.fromSeconds || a.endAt !== b.startAt) return;
  return { ...a, toSeconds: b.toSeconds, endAt: b.endAt, seconds: a.seconds + b.seconds };
}
