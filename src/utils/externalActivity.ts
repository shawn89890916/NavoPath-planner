import type { PlannerData, TimeEntry } from "../types";

export type ExternalCounterActivity = NonNullable<TimeEntry["external"]> & {
  taskId: string; startAt: string; endAt: string;
};
export type ExternalActivityResult =
  | { status: "recorded"; data: PlannerData; entry: TimeEntry }
  | { status: "duplicate" | "conflict" | "invalid"; data: PlannerData };

const validKey = (value: string, max: number) => typeof value === "string" && value.length <= max && /^[a-zA-Z0-9_-]+$/.test(value);
const validSeconds = (value: number) => Number.isSafeInteger(value) && value >= 0;
const overlap = (a: number, b: number, c: number, d: number) => a < d && c < b;

/** Pure host mutation for external cumulative counters. Caller must authenticate
 * provider/stream ownership and serialize the authoritative workspace commit.
 * No plan block, timer transition, or task completion is synthesized. */
export function recordExternalActivity(data: PlannerData, input: ExternalCounterActivity, now: string): ExternalActivityResult {
  const invalid = (): ExternalActivityResult => ({ status: "invalid", data });
  if (!input || !validKey(input.provider, 24) || !validKey(input.streamId, 80) || input.estimated !== true ||
      !validSeconds(input.fromSeconds) || !validSeconds(input.toSeconds) || input.toSeconds <= input.fromSeconds) return invalid();
  const a = Date.parse(input.startAt), b = Date.parse(input.endAt), observed = Date.parse(now);
  const seconds = input.toSeconds - input.fromSeconds;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(observed) || b > observed ||
      b - a !== seconds * 1000 || seconds > 7 * 86400) return invalid();
  const task = data.tasks.find(t => t.id === input.taskId);
  if (!task) return invalid();
  const id = ["external", input.provider, input.streamId, input.fromSeconds, input.toSeconds].join(":");
  const entries = data.timeEntries ?? [];
  if (entries.some(e => e.id === id) || data.sync?.deleted["timeEntries:" + id]) return { status: "duplicate", data };
  // Overlapping counter ranges cannot be safely added (including differently
  // segmented observations). Manual/timer entries for the same task also take
  // precedence over a guessed overlapping interval.
  if (entries.some(e =>
    (e.external?.provider === input.provider && e.external.streamId === input.streamId &&
      overlap(e.external.fromSeconds, e.external.toSeconds, input.fromSeconds, input.toSeconds)) ||
    (e.taskId === task.id && overlap(Date.parse(e.startAt), Date.parse(e.endAt), a, b))
  )) return { status: "conflict", data };
  const entry: TimeEntry = {
    id, taskId: task.id, projectId: task.projectId, startAt: new Date(a).toISOString(), endAt: new Date(b).toISOString(),
    durationMinutes: seconds / 60, source: "external",
    external: { provider: input.provider, streamId: input.streamId, fromSeconds: input.fromSeconds, toSeconds: input.toSeconds, estimated: true },
    createdAt: now, updatedAt: now,
  };
  return { status: "recorded", data: { ...data, timeEntries: [...entries, entry] }, entry };
}

/** Guarded undo: preserve tasks and unrelated records; the normal save path
 * records the deletion tombstone. */
export function undoExternalActivity(data: PlannerData, expected: TimeEntry): PlannerData {
  const found = data.timeEntries?.find(e => e.id === expected.id);
  if (!found || found.source !== "external" || expected.source !== "external" ||
      found.updatedAt !== expected.updatedAt || found.taskId !== expected.taskId ||
      found.startAt !== expected.startAt || found.endAt !== expected.endAt ||
      found.durationMinutes !== expected.durationMinutes ||
      JSON.stringify(found.external) !== JSON.stringify(expected.external)) return data;
  return { ...data, timeEntries: data.timeEntries!.filter(e => e.id !== expected.id) };
}
