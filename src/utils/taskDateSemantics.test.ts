import { describe, expect, it } from "vitest";
import { parseLocalPreviewData } from "../browserFallback";
import { mergePlannerData } from "../syncMerge";
import type { PlannerData, Task, TimelineRecord } from "../types";
import { localIsoDate } from "./localDate";
import { reconcileOverdueTasks } from "./overdueTasks";
import { returnScheduledTaskToToday } from "./todayCandidates";

const createdAt = "2026-12-01T08:00:00.000Z";
const yesterday = "2026-12-02";
const today = "2026-12-03";
const tomorrow = "2026-12-04";

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id, title: id, dueDate: "", category: "personal", priority: null, notes: "", goalId: "",
  completed: false, createdAt, updatedAt: createdAt, ...fields,
});

const overnight: TimelineRecord = {
  id: "overnight", taskId: "work", scheduledDate: yesterday, scheduledStart: "23:00",
  scheduledEnd: "01:00", executionStatus: "scheduled", createdAt,
};

const workspace = (...tasks: Task[]): PlannerData => ({
  version: 2, importedSeedVersion: "date-audit", generatedAt: createdAt, tasks,
  goals: [], projects: [], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [],
});

function reopen(data: PlannerData): PlannerData {
  const loaded = parseLocalPreviewData(JSON.stringify(data));
  if (!loaded) throw new Error("Expected the date-audit fixture to reopen");
  return loaded;
}

describe("task dates across storage, reconciliation and sync (XIA-13 baseline)", () => {
  it("reopens an offline snapshot without inventing a deadline, schedule, or completion", () => {
    const source = reopen(workspace(
      task("parent", { plannedForDate: yesterday, executionLane: "candidate" }),
      task("child", { plannedForDate: today, executionLane: "queued", parentTaskId: "parent" }),
      task("done", { plannedForDate: yesterday, completed: true, completedAt: "2026-12-02T12:00:00.000Z" }),
    ));
    const result = reconcileOverdueTasks(source, "2026-12-06", new Date(2026, 11, 6, 8).toISOString());

    // This is the current reader. Expiring stale intent is a subsequent behavior change.
    expect(result.data).toBe(source);
    expect(source.tasks[0]).toMatchObject({ plannedForDate: yesterday, dueDate: "", completed: false, timelineRecords: [] });
    expect(source.tasks[1]).toMatchObject({ plannedForDate: today, executionLane: "queued", parentTaskId: "parent" });
    expect(source.tasks[2]).toMatchObject({ completed: true, completedAt: "2026-12-02T12:00:00.000Z" });
  });

  it("preserves an old overnight block and real partial effort across reopening and retry", () => {
    const partial = { ...overnight, id: "partial", scheduledStart: "09:00", scheduledEnd: "10:00",
      executionStatus: "returned_unfinished" as const };
    const source = workspace(task("work", { timelineRecords: [partial, overnight] }));
    source.timeEntries = [{
      id: "effort", taskId: "work", timelineRecordId: partial.id, source: "timer",
      startAt: "2026-12-02T09:00:00.000Z", endAt: "2026-12-02T09:12:00.000Z",
      durationMinutes: 12, createdAt, updatedAt: createdAt,
    }];
    const loaded = reopen(source);
    const beforeEnd = new Date(2026, 11, 3, 0, 59).toISOString();
    const atEnd = new Date(2026, 11, 3, 1, 0).toISOString();

    expect(loaded.tasks[0].timelineRecords?.find(item => item.id === overnight.id)?.scheduledEndDate).toBe(today);
    expect(reconcileOverdueTasks(loaded, today, beforeEnd).data).toBe(loaded);
    const after = reopen(reconcileOverdueTasks(loaded, today, atEnd).data);
    expect(after.tasks[0].timelineRecords).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "partial", executionStatus: "returned_unfinished" }),
      expect.objectContaining({ id: "overnight", executionStatus: "returned_unfinished", scheduledEndDate: today }),
    ]));
    expect(after.timeEntries).toEqual([expect.objectContaining({ id: "effort", timelineRecordId: "partial", durationMinutes: 12 })]);
    expect(after.tasks[0]).toMatchObject({ completed: false, dueDate: "" });
    expect(reconcileOverdueTasks(after, today, atEnd).data).toBe(after);
  });

  it("counts only manual or unclassified overdue deadlines and never rewrites their date", () => {
    const source = reopen(workspace(
      task("manual", { dueDate: yesterday, dueDateSource: "manual", hardDeadline: true }),
      task("legacy", { dueDate: yesterday }),
      task("automatic", { dueDate: yesterday, dueDateSource: "automatic" }),
    ));
    const now = new Date(2026, 11, 3, 9).toISOString();
    const result = reconcileOverdueTasks(source, today, now);
    expect(result.overdueReturnedCount).toBe(2);
    expect(result.data.tasks[0]).toMatchObject({ dueDate: yesterday, hardDeadline: true, plannedForDate: today });
    expect(result.data.tasks[1]).toMatchObject({ dueDate: yesterday, plannedForDate: today });
    expect(result.data.tasks[2]).toBe(source.tasks[2]);
    expect(reconcileOverdueTasks(result.data, today, now).overdueReturnedCount).toBe(0);
  });

  it("keeps a newer manual change to the intended date when a stale device syncs", () => {
    const stale = reopen(workspace(task("work", { plannedForDate: yesterday, dueDate: tomorrow, timelineRecords: [overnight] })));
    const rescheduledAt = "2026-12-03T08:00:00.000Z";
    const current = reopen(workspace({
      ...stale.tasks[0], plannedForDate: tomorrow, executionLane: "queued", updatedAt: rescheduledAt,
    }));
    const merged = mergePlannerData(stale, current, "2026-12-03T09:00:00.000Z");
    const replayed = mergePlannerData(stale, merged, "2026-12-03T10:00:00.000Z");
    expect(replayed.tasks).toEqual(merged.tasks);
    expect(merged.tasks[0]).toMatchObject({
      plannedForDate: tomorrow, executionLane: "queued", dueDate: tomorrow, updatedAt: rescheduledAt,
      timelineRecords: [expect.objectContaining({ id: overnight.id, scheduledDate: yesterday, scheduledEndDate: today })],
    });
  });

  it("uses the viewing zone for the logical day while leaving saved dates as calendar dates", () => {
    const instant = new Date("2026-12-02T16:30:00.000Z");
    expect(localIsoDate(instant, "Asia/Shanghai")).toBe(today);
    expect(localIsoDate(instant, "America/Los_Angeles")).toBe(yesterday);
    const source = reopen(workspace(task("work", {
      plannedForDate: yesterday, dueDate: tomorrow, timelineRecords: [overnight],
    })));
    const result = returnScheduledTaskToToday(source, overnight.id, localIsoDate(instant, "Asia/Shanghai"), instant.toISOString());
    expect(result.data.tasks[0]).toMatchObject({
      plannedForDate: today, dueDate: tomorrow, executionLane: "candidate", timelineRecords: [],
    });
  });
});
