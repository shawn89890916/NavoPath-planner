import { describe, expect, it } from "vitest";
import type { PlannerData, Task } from "../types";
import { buildWeeklyRhythm, resolveRhythmMode } from "./weeklyRhythm";
import type { MetricTaskEntry, TimeAllocationMetrics } from "./timeAllocation";

const date = (day: number, h = 0) => new Date(2026, 11, day, h);
const task = (partial: Partial<Task>) => ({ id: "p", projectId: "alpha", completed: false, ...partial }) as Task;
const plan = (partial: Partial<MetricTaskEntry>) => ({ taskId: "p", recordId: "r", projectId: "alpha", scheduledStart: date(14, 11), scheduledEnd: date(14, 13), ...partial }) as MetricTaskEntry;
const tracked = { id: "timer-1", taskId: "p", projectId: "alpha", start: date(14, 23), end: date(15, 2), minutes: 150, source: "timer" };
const fixture = (tasks: Task[], entries: MetricTaskEntry[] = [], time: typeof tracked[] = [], dayStartMinutes = 0, completion?: "all" | "completed" | "incomplete", now=date(16,12)) =>
  buildWeeklyRhythm({ data: { tasks } as PlannerData, allocation: { taskEntries: entries } as TimeAllocationMetrics,
    trackedEntries: time, anchorDate: date(16, 12), now, dayStartMinutes, weekStartsOn: 1, completion });

describe("weekly rhythm sources", () => {
  it("counts a completed task once on its actual date; does not infer it from schedule or strings without a timezone", () => {
    const done = task({ completed: true, completedAt: date(15, 8).toISOString() });
    const x = fixture([done, done, task({ id: "unknown", completed: true, completedAt: "2026-12-14" })], [plan({ completed: true })]);
    expect(x.days.map(d => d.completed.length)).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(x.undatedCompleted).toBe(1);
    expect(resolveRhythmMode(x.days)).toBe("plan");
    expect(resolveRhythmMode(x.days, "completed")).toBe("completed");
  });
  it("reports today by the configured metric-day boundary", () => {
    expect(fixture([], [], [], 240, undefined, date(16,2)).today).toBe("2026-12-15");
    expect(fixture([], [], [], 240, undefined, date(16,4)).today).toBe("2026-12-16");
  });
  it("applies completion scope to completion and workspace project evidence", () => {
    const done = task({ completed: true, completedAt: date(15, 8).toISOString() });
    const x = fixture([done, task({ id: "pending" })], [], [], 0, "incomplete");
    expect(x.days.flatMap(d => d.completed)).toEqual([]);
    expect(x.workspaceTasks.map(row => row.taskId)).toEqual(["pending"]);
  });
  it("projects tracked minutes across day boundaries but ignores modeled external time and duplicate ids", () => {
    const x = fixture([task({})], [], [tracked, tracked, { ...tracked, id: "external", source: "external" }]);
    expect(x.days.slice(0, 2).map(d => d.tracked[0]?.contribution)).toEqual([50, 100]);
    expect(x.days.flatMap(d => d.tracked)).toHaveLength(2);
    expect(resolveRhythmMode(x.days)).toBe("tracked");
  });
  it("uses the configured day boundary and keeps all-day estimates out of timed cells", () => {
    const data = [task({}), task({ id: "p2" })];
    const x = fixture(data, [plan({}), plan({}), plan({ recordId: "r2", isEstimatedAllDay: true }), plan({ taskId: "p2", recordId: "r3", isProjectedRecurrence: true })], [tracked], 240);
    expect(x.days[0].plan.map(g => g.length)).toEqual([2, 2, 0]);
    expect(x.days[0].allDay).toHaveLength(1);
    expect(x.days[0].tracked[0].contribution).toBe(150);
    expect(x.days[1].tracked).toHaveLength(0);
    expect(x.plannedByTask).toEqual([{ taskId: "p", projectId: "alpha", completed: false }]);
    expect(x.workspaceTasks).toHaveLength(2);
  });
});
