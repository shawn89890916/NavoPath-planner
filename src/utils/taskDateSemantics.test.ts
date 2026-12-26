import { describe, expect, it } from "vitest";
import { parseLocalPreviewData } from "../browserFallback";
import { mergePlannerData } from "../syncMerge";
import type { PlannerData, Task, TimelineRecord } from "../types";
import { localIsoDate } from "./localDate";
import { intentDate, setIntentDate, taskIntent } from "./dailyIntent";
import { captureTaskUndo } from "./taskUndo";
import { intentReplay, undoTaskChanges } from "./taskUndoRestore";
import { hasManualOverdueDate, hasPendingReservation } from "./overdueTasks";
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

describe("task dates across storage, reconciliation and sync (XIA-13 / XIA-14)", () => {
  it("reopens an offline snapshot without inventing a deadline, schedule, or completion", () => {
    const source = reopen(workspace(
      task("parent", { plannedForDate: yesterday, executionLane: "candidate" }),
      task("child", { plannedForDate: today, executionLane: "queued", parentTaskId: "parent" }),
      task("done", { plannedForDate: yesterday, completed: true, completedAt: "2026-12-02T12:00:00.000Z" }),
    ));
    expect(source.tasks.map(item => taskIntent(item, "2026-12-06"))).toEqual(["later", "later", "later"]);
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
    expect(hasPendingReservation(loaded.tasks[0], today, Date.parse(beforeEnd))).toBe(true);
    expect(hasPendingReservation(loaded.tasks[0], today, Date.parse(atEnd))).toBe(false);
    const after = reopen(loaded);
    expect(after.tasks[0].timelineRecords).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "partial", executionStatus: "returned_unfinished" }),
      expect.objectContaining({ id: "overnight", executionStatus: "scheduled", scheduledEndDate: today }),
    ]));
    expect(after.timeEntries).toEqual([expect.objectContaining({ id: "effort", timelineRecordId: "partial", durationMinutes: 12 })]);
    expect(after.tasks[0]).toMatchObject({ completed: false, dueDate: "" });
    const moved = setIntentDate(after, "work", tomorrow, atEnd);
    expect(moved.timeEntries).toBe(after.timeEntries);
    expect(moved.tasks[0].timelineRecords).toBe(after.tasks[0].timelineRecords);
    expect(undoTaskChanges(moved, captureTaskUndo(after, moved)).tasks[0].timelineRecords).toEqual(after.tasks[0].timelineRecords);
  });

  it("counts only manual or unclassified overdue deadlines and never rewrites their date", () => {
    const source = reopen(workspace(
      task("manual", { dueDate: yesterday, dueDateSource: "manual", hardDeadline: true }),
      task("legacy", { dueDate: yesterday }),
      task("automatic", { dueDate: yesterday, dueDateSource: "automatic" }),
    ));
    expect(source.tasks.map(task => hasManualOverdueDate(task, today))).toEqual([true, true, false]);
    const original = { ...source, tasks: [{ ...source.tasks[0], parentTaskId: "legacy", plannedForDate: yesterday }, ...source.tasks.slice(1)] };
    const moved = setIntentDate(original, "manual", tomorrow, createdAt);
    expect(moved.tasks[0]).toEqual({ ...original.tasks[0], plannedForDate: tomorrow });
    expect(setIntentDate(moved, "manual", tomorrow, createdAt)).toBe(moved);
    const undone = undoTaskChanges(moved, captureTaskUndo(original, moved));
    expect(undone.tasks[0]).toMatchObject({ plannedForDate: yesterday, parentTaskId: "legacy", hardDeadline: true, dueDate: yesterday });
    const later = setIntentDate(moved, "manual", undefined, createdAt);
    expect(reopen(later).tasks[0].plannedForDate).toBeUndefined();
    const undo = captureTaskUndo(moved, later);
    const restored = undoTaskChanges(later, undo);
    expect(restored.tasks[0].plannedForDate).toBe(tomorrow);
    const operation = { id: "change", workspaceKey: "local", kind: "edit" as const, at: createdAt, titles: ["manual"], undone: true, undo };
    const replay = intentReplay(operation)!;
    expect(replay(restored, [operation], createdAt).tasks[0]).toEqual(later.tasks[0]);
    expect(replay(original, [operation], createdAt)).toBe(original);
    expect(replay(restored, [], createdAt)).toBe(restored);
  });

  it("replays a quick draft even when normalization derives a workflow status", () => {
    const draft = workspace(task("new", { plannedForDate: tomorrow, executionLane: "candidate" }));
    const later = setIntentDate(draft, "new", undefined, createdAt);
    const undo = captureTaskUndo(draft, later);
    const operation = { id: "move", workspaceKey: "local", kind: "edit" as const, at: createdAt, titles: ["new"], undone: true, undo };
    const restored = undoTaskChanges(later, undo);
    expect(restored.tasks[0].plannedForDate).toBe(tomorrow);
    const replayed = intentReplay(operation)!(restored, [operation], createdAt);
    expect(replayed.tasks[0].plannedForDate).toBeUndefined();
    expect(replayed.tasks[0].id).toBe("new");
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

  it("inherits each entry and derives expiry without changing legacy or completed rows", () => {
    const entries = (["today", "tomorrow", "later"] as const).map(intent =>
      task(intent, { plannedForDate: intentDate(intent, today) }));
    expect(entries.map(item => item.plannedForDate)).toEqual([today, tomorrow, undefined]);
    expect(entries.map(item => taskIntent(item, today))).toEqual(["today", "tomorrow", "later"]);
    expect(entries.map(item => taskIntent(item, tomorrow))).toEqual(["later", "today", "later"]);
    expect(taskIntent(task("future", { plannedForDate: "2027-02-01" }), today)).toBe("later");
    const done = workspace(task("done", { completed: true, completedAt: createdAt }));
    expect(setIntentDate(done, "done", tomorrow, createdAt)).toBe(done);
    expect(intentDate("tomorrow", "2026-12-31")).toBe("2027-01-01");
  });

  it("uses the viewing zone for the logical day while leaving saved dates as calendar dates", () => {
    const instant = new Date("2026-12-02T16:30:00.000Z");
    expect(localIsoDate(instant, "Asia/Shanghai")).toBe(today);
    expect(localIsoDate(instant, "America/Los_Angeles")).toBe(yesterday);
    const source = reopen(workspace(task("work", {
      plannedForDate: yesterday, dueDate: tomorrow, timelineRecords: [overnight],
    })));
    expect(taskIntent(source.tasks[0], localIsoDate(instant, "America/Los_Angeles"))).toBe("today");
    expect(taskIntent(source.tasks[0], localIsoDate(instant, "Asia/Shanghai"))).toBe("later");
    const result = returnScheduledTaskToToday(source, overnight.id, localIsoDate(instant, "Asia/Shanghai"), instant.toISOString());
    expect(result.data.tasks[0]).toMatchObject({
      plannedForDate: today, dueDate: tomorrow, executionLane: "candidate", timelineRecords: [],
    });
  });
});
