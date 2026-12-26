import { describe, expect, it } from "vitest";
import { emptyLocalWorkspace, normalizeData } from "../browserFallback";
import type { PlannerData, Task, TimeEntry, TimelineRecord } from "../types";
import { localGentleReminders as evaluate } from "./localGentleReminders";

const now = new Date("2026-03-09T00:30:00");
const yesterday = "2026-03-08";
const today = "2026-03-09";
const stamp = "2026-01-01T10:00:00Z";
const task = (fields: Partial<Task> = {}): Task => ({
  id: "a", title: "A", category: "personal", priority: null, notes: "", goalId: "",
  completed: false, dueDate: "", createdAt: stamp, updatedAt: stamp, ...fields,
});
const slot = (day = yesterday, fields: Partial<TimelineRecord> = {}): TimelineRecord => ({
  id: day, taskId: "a", scheduledDate: day, scheduledStart: "09:00", scheduledEnd: "10:00",
  executionStatus: "returned_unfinished", createdAt: stamp, ...fields,
});
function data(fields: Partial<Task> = {}): PlannerData {
  return { ...emptyLocalWorkspace(), tasks: [task(fields)] };
}
const entry = (day: string): TimeEntry => ({
  id: "e", taskId: "a", startAt: day + "T10:00:00", endAt: day + "T11:00:00",
  durationMinutes: 60, source: "manual", createdAt: stamp, updatedAt: stamp,
});
const reasons = (workspace: PlannerData) => evaluate(workspace, now).map(r => r.kind);

describe("local calendar and evidence", () => {
  it("uses calendar days across DST and year boundaries without touching the snapshot", () => {
    const workspace = data({ plannedForDate: yesterday, workflowStatus: "doing" });
    const before = structuredClone(workspace);
    expect(reasons(workspace)).toEqual(["yesterday"]);
    expect(workspace).toEqual(before);
    expect(evaluate(data({ dueDate: "2027-01-01" }), new Date("2026-12-31T23:59:00"))[0].kind).toBe("deadline");
    expect(evaluate(data({ plannedForDate: "2026-11-01" }), new Date("2026-11-02T00:05:00"))).toHaveLength(1);
  });
  it("waits until an overnight slot ends, including legacy single slots", () => {
    const r = slot(yesterday, { scheduledStart: "23:00", scheduledEnd: "01:00" });
    for (const w of [data({ timelineRecords: [r] }), data({ scheduledDate: yesterday, scheduledStart: "23:00", scheduledEnd: "01:00" })]) {
      expect(reasons(w)).toEqual([]);
      expect(evaluate(w, new Date(today + "T01:00:00"))[0].kind).toBe("yesterday");
    }
    expect(reasons(data({ timelineRecords: [slot(yesterday, { scheduledStart: "", scheduledEnd: "" })] }))).toEqual(["yesterday"]);
  });
  it("requires two distinct elapsed dates in the last 14 days and respects newer plans", () => {
    const timelineRecords = [slot(), slot("2026-02-23")];
    expect(reasons(data({ timelineRecords }))).toEqual(["repeated"]);
    expect(reasons(data({ timelineRecords: [slot(), slot(), slot("2026-02-22")] }))).toEqual(["yesterday"]);
    expect(reasons(data({ timelineRecords, plannedForDate: "2026-03-10" }))).toEqual([]);
    expect(reasons(data({ timelineRecords: [...timelineRecords, slot(today)] }))).toEqual([]);
    expect(reasons(data({ plannedForDate: "2026-02-23", updatedAt: yesterday }))).toEqual([]);
    expect(reasons(data({ timelineRecords: [slot(yesterday, { scheduledEnd: "broken" })] }))).toEqual([]);
    expect(reasons({ tasks: [task()] } as PlannerData)).toEqual([]);
  });
  it.each(["skipped", "cancelled", "completed"] as const)("ignores %s records", executionStatus => {
    expect(reasons(data({ timelineRecords: [slot(yesterday, { executionStatus })] }))).toEqual([]);
  });
  it("respects sessions, any time entry, completion and recurrence", () => {
    const w = data({ plannedForDate: yesterday });
    expect(evaluate(w, now, {}, "a")).toEqual([]);
    expect(reasons({ ...w, timeEntries: [entry("2026-01-01")] })).toEqual([]);
    for (const fields of [{ completed: true }, { completedAt: stamp }, { recurrence: { frequency: "daily", mode: "scheduled" } }] as Partial<Task>[]) {
      expect(reasons(data({ plannedForDate: yesterday, ...fields }))).toEqual([]);
    }
  });
  it("allows manual and legacy deadlines only today or tomorrow, excluding generated copies", () => {
    expect(reasons(data({ dueDate: today }))).toEqual(["deadline"]);
    expect(reasons(data({ dueDate: "2026-03-10", dueDateSource: "manual" }))).toEqual(["deadline"]);
    for (const dueDate of [yesterday, "2026-03-11", "2026-02-30", ""]) expect(reasons(data({ dueDate }))).toEqual([]);
    for (const id of ["habit-task-water-2026-03-09", "migrated_event_x_primary"]) expect(reasons(data({ id, dueDate: today }))).toEqual([]);
    expect(reasons(data({ dueDate: today, hardDeadline: true, dueDateSource: "automatic" }))).toEqual([]);
  });
  it("deduplicates by target and respects scope-independent preferences, expiry and changed evidence", () => {
    const w = data({ dueDate: today, plannedForDate: yesterday });
    w.tasks.push({ ...w.tasks[0] });
    const [r] = evaluate(w, now);
    expect(reasons(w)).toEqual(["deadline"]);
    expect(evaluate(w, now, { off: { all: true } })).toEqual([]);
    expect(evaluate(w, now, { off: { deadline: true } })[0].kind).toBe("yesterday");
    const hidden = { [r.id]: Number.MAX_SAFE_INTEGER };
    expect(evaluate(w, now, { hidden })).toEqual([]);
    expect(evaluate(data({ dueDate: "2026-03-10" }), now, { hidden })).toHaveLength(1);
    const snooze = { hidden: { [r.target]: +now + 14400000 } };
    expect(evaluate(w, new Date(+now + 14399999), snooze)).toEqual([]);
    expect(evaluate(w, new Date(+now + 14400000), snooze)).toHaveLength(1);
  });
});

describe("project activity", () => {
  function project() {
    const w = data({ projectId: "p" });
    w.projects = [{ ...task({ id: "p" }), phase: "active" }];
    w.timeEntries = [entry("2026-02-23")];
    return w;
  }
  it("requires an active or dated project with outstanding work and verified history", () => {
    const w = project();
    expect(reasons(w)).toEqual(["quiet"]);
    expect(evaluate(w, now, {}, "a")).toEqual([]);
    const p = w.projects[0];
    p.phase = undefined;
    expect(reasons(w)).toEqual([]);
    p.dueDate = "2027-01-01";
    expect(reasons(w)).toEqual(["quiet"]);
    p.phase = "paused";
    expect(reasons(w)).toEqual([]);
    p.phase = "active";
    p.archivedAt = stamp;
    expect(reasons(w)).toEqual([]);
  });
  it("suppresses recent or uncertain activity and synthetic legacy completions", () => {
    const w = project();
    w.timeEntries = [entry("2026-02-24")];
    expect(reasons(w)).toEqual([]);
    w.timeEntries = [entry("2026-02-23")];
    w.tasks.push(task({ id: "old", completed: true, projectId: "p", completedAt: yesterday + "T12:00:00" }));
    expect(reasons(w)).toEqual([]);
    delete w.tasks[1].completedAt;
    expect(reasons(w)).toEqual([]);
    delete w.timeEntries;
    expect(reasons(normalizeData(w))).toEqual([]);
  });
});
