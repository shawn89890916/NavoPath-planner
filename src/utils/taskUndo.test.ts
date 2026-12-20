import { describe, expect, it } from "vitest";
import type { PlannerData, Task } from "../types";
import { createDemoData } from "../productDemoData";
import { normalizeData } from "../browserFallback";
import { captureTaskUndo, hasTaskUndo, refreshTaskCreationUndo } from "./taskUndo";
import { undoTaskChanges } from "./taskUndoRestore";
import { removeHabit, scheduleHabitRecord, toggleHabitCompletion, unscheduleHabitRecord } from "./habits";
import { applyMobilePlacement } from "./mobilePlacement";
import { withDeletionTombstones } from "../syncMerge";
import { convertEditingEntity } from "./entityConversion";

const date = "2026-10-13";
const stamp = `${date}T09:00:00.000Z`;

function schedule(task: Task) {
  return applyMobilePlacement(task, { id: "test-record", taskId: task.id, scheduledDate: date,
    scheduledStart: "09:00", scheduledEnd: "09:30", executionStatus: "scheduled", createdAt: stamp });
}

describe("operation-scoped task undo", () => {
  it("undoes a quick-added task after the cloud canonicalizes its defaults and order", () => {
    const before = normalizeData(createDemoData("en", "planning", 0));
    const created: Task = {
      ...before.tasks[0], id: "quick-add", title: "Quick add", order: 100,
      projectId: undefined, goalId: "goal_admission", timelineRecords: undefined, workflowStatus: undefined,
    };
    const after = { ...before, tasks: [...before.tasks, created] };
    const undo = captureTaskUndo(before, after);
    const saved = normalizeData(JSON.parse(JSON.stringify(after)));

    expect(undoTaskChanges(after, undo, stamp).tasks).toEqual(before.tasks);
    expect(undoTaskChanges(saved, undo, stamp).tasks).toEqual(before.tasks);
    const edited = { ...saved, tasks: saved.tasks.map((task) => task.id === created.id ? { ...task, notes: "Later edit" } : task) };
    expect(undoTaskChanges(edited, undo, stamp)).toBe(edited);
  });

  it("restores subtasks edited before the cloud fills in their persisted fields", () => {
    const before = normalizeData(createDemoData("en", "planning", 0));
    const [task, ...rest] = before.tasks;
    const after = { ...before, tasks: [{ ...task, subtasks: [{ id: "new-subtask", title: "Subtask", completed: false, createdAt: stamp }] }, ...rest] };
    const undo = captureTaskUndo(before, after);
    const saved = normalizeData(JSON.parse(JSON.stringify(after)));

    expect(undoTaskChanges(saved, undo, stamp).tasks[0].subtasks).toEqual(task.subtasks);
  });

  it("undoes task creation after automatic enrichment of a cloud-saved task", () => {
    const before = normalizeData(createDemoData("en", "planning", 0));
    const created = { ...before.tasks[0], id: "enriched", order: 100 };
    const after = { ...before, tasks: [...before.tasks, created] };
    const undo = captureTaskUndo(before, after);
    const saved = normalizeData(after);
    const current = saved.tasks.find((task) => task.id === created.id)!;
    const enriched = { ...current, estimatedHours: 2 };
    const next = { ...saved, tasks: saved.tasks.map((task) => task.id === current.id ? enriched : task) };
    const refreshed = refreshTaskCreationUndo(undo, current, enriched, next);

    expect(undoTaskChanges(normalizeData(next), refreshed, stamp).tasks).toEqual(before.tasks);
    expect(refreshTaskCreationUndo(undo, { ...current, title: "Manually renamed" }, enriched, next)).toBe(undo);
  });

  it("blocks the entire undo when a later change overlaps, then permits it after that change is undone", () => {
    const before = createDemoData("en", "planning", 0);
    const first = { ...before, tasks: [schedule(before.tasks[0]), ...before.tasks.slice(1)] };
    const later = { ...first, tasks: [{ ...first.tasks[0], plannedForDate: "2026-10-15" }, ...first.tasks.slice(1)] };
    const firstUndo = captureTaskUndo(before, first);
    expect(undoTaskChanges(later, firstUndo, stamp)).toBe(later);
    const restored = undoTaskChanges(later, captureTaskUndo(first, later), stamp);
    expect(undoTaskChanges(restored, firstUndo, stamp).tasks[0].timelineRecords).toEqual(before.tasks[0].timelineRecords);
  });

  it("protects a task created by an operation after later work modifies it", () => {
    const before = createDemoData("en", "planning", 0);
    const added = { ...before.tasks[0], id: "created" };
    const after = { ...before, tasks: [...before.tasks, added] };
    const undo = captureTaskUndo(before, after);
    const modified = { ...after, tasks: [...before.tasks, { ...added, notes: "Later notes" }] };
    expect(undoTaskChanges(modified, undo, stamp)).toBe(modified);
    expect(undoTaskChanges(after, undo, stamp).tasks).toEqual(before.tasks);
  });

  it("restores a deleted task past its sync tombstone while preserving other tasks", () => {
    const before = createDemoData("en", "planning", 0);
    const [deleted, ...kept] = before.tasks;
    const after = withDeletionTombstones(before, { ...before, tasks: kept }, stamp);
    const restored = undoTaskChanges(after, captureTaskUndo(before, after), stamp);
    const persisted = withDeletionTombstones(after, restored, stamp);
    expect(persisted.tasks.slice(0, kept.length)).toEqual(kept);
    expect(persisted.tasks.find((task) => task.id === deleted.id)?.title).toBe(deleted.title);
    expect(persisted.sync?.deleted[`tasks:${deleted.id}`]).toBeUndefined();
  });

  it("retains tasks, notes, and same-task title edits made after scheduling a task", () => {
    const before = createDemoData("en", "planning", 0);
    const after = { ...before, tasks: [schedule(before.tasks[0]), ...before.tasks.slice(1)] };
    const undo = captureTaskUndo(before, after);
    const newTask: Task = { ...before.tasks[0], id: "new", title: "New work" };
    const latest = { ...after, tasks: [...after.tasks.map((task, i) => i === 0 ? { ...task, title: "Edited title" } : task), newTask], notes: [{ id: "note", content: "New note", tags: [], createdAt: stamp }] };
    const restored = undoTaskChanges(latest, undo, stamp);
    expect(restored.tasks.find((task) => task.id === "new")).toBe(newTask);
    expect(restored.tasks[0].title).toBe("Edited title");
    expect(restored.tasks[0].plannedForDate).toBe(before.tasks[0].plannedForDate);
    expect(restored.notes).toBe(latest.notes);
  });

  it("does not overwrite a later reschedule or resurrect a deleted task", () => {
    const before = createDemoData("en", "planning", 0);
    const after = { ...before, tasks: [schedule(before.tasks[0]), ...before.tasks.slice(1)] };
    const undo = captureTaskUndo(before, after);
    const latest = { ...after, tasks: after.tasks.map((task, i) => i === 0 ? { ...task, plannedForDate: "2026-10-15" } : task) };
    expect(undoTaskChanges(latest, undo, stamp).tasks[0].plannedForDate).toBe("2026-10-15");
    const deleted = { ...latest, tasks: latest.tasks.slice(1) };
    expect(undoTaskChanges(deleted, undo, stamp).tasks.map((task) => task.id)).toEqual(deleted.tasks.map((task) => task.id));
  });

  it("undoes a promoted subtask and persists a tombstone while keeping new work", () => {
    const before = createDemoData("en", "planning", 0);
    before.tasks[0] = { ...before.tasks[0], subtasks: [{ id: "sub", title: "Subtask", completed: false, createdAt: stamp }] };
    const parent = { ...before.tasks[0], subtasks: [{ ...before.tasks[0].subtasks![0], plannedTaskId: "promoted" }] };
    const promoted = schedule({ ...before.tasks[0], id: "promoted", parentTaskId: parent.id, subtasks: [] });
    const after = { ...before, tasks: [parent, ...before.tasks.slice(1), promoted] };
    const latest = { ...after, tasks: [...after.tasks, { ...before.tasks[1], id: "later" }] };
    const undone = undoTaskChanges(latest, captureTaskUndo(before, after), stamp);
    const persisted = withDeletionTombstones(latest, undone, stamp);
    expect(persisted.tasks.some((task) => task.id === "promoted")).toBe(false);
    expect(persisted.tasks.some((task) => task.id === "later")).toBe(true);
    expect(persisted.tasks[0].subtasks?.[0].plannedTaskId).toBeUndefined();
    expect(persisted.sync?.deleted["tasks:promoted"]).toBe(stamp);
  });
});

describe("operation-scoped habit history", () => {
  const date = "2026-10-13";
  const started = date + "T00:00:00.000Z";
  const later = date + "T11:00:00.000Z";
  const habitId = "habit-focus";
  function workspace() {
    return normalizeData({
      ...createDemoData("en", "planning", 0),
      habits: [{ id: habitId, title: "Read", startDate: date, frequencyRule: "daily", defaultDurationMinutes: 30, createdAt: started, updatedAt: started }],
      habitDailyStates: [],
    });
  }

  it("undoes a check-in that has no scheduled task", () => {
    const before = workspace();
    const checked = toggleHabitCompletion(before, habitId, date, true, stamp);
    const undo = captureTaskUndo(before, checked);
    expect(hasTaskUndo(undo)).toBe(true);
    expect(undo.added).toEqual([]);
    expect(undo.changes).toEqual([]);
    expect(undoTaskChanges(normalizeData(checked), undo, later).habitDailyStates).toEqual([]);
  });

  it("undoes schedule, check-in and return as complete task/day operations", () => {
    const before = workspace();
    const { data: scheduled, recordId } = scheduleHabitRecord(before, habitId, date, "09:00", stamp);
    const checked = toggleHabitCompletion(scheduled, habitId, date, true, stamp);
    const undoCheck = undoTaskChanges(normalizeData(checked), captureTaskUndo(scheduled, checked), later);
    expect(undoCheck.habitDailyStates?.[0]).toMatchObject({ completed: false, timelineRecordId: recordId });
    expect(undoCheck.tasks.find(t => t.timelineRecords?.some(r => r.id === recordId))?.timelineRecords?.[0].executionStatus).toBe("scheduled");
    const returned = unscheduleHabitRecord(scheduled, habitId, date, stamp);
    const unscheduleUndo = undoTaskChanges(normalizeData(returned), captureTaskUndo(scheduled, returned), later);
    expect(unscheduleUndo.habitDailyStates?.[0].timelineRecordId).toBe(recordId);
    expect(unscheduleUndo.tasks.some(t => t.timelineRecords?.some(r => r.id === recordId))).toBe(true);
    const reverted = undoTaskChanges(unscheduleUndo, captureTaskUndo(before, scheduled), later);
    expect(reverted.habitDailyStates).toEqual([]);
    expect(reverted.tasks).toEqual(before.tasks);
  });

  it("blocks the whole inverse when the same day changed or a later time entry would lose its record", () => {
    const before = workspace();
    const { data: scheduled, recordId } = scheduleHabitRecord(before, habitId, date, "09:00", stamp);
    const moved = scheduleHabitRecord(scheduled, habitId, date, "10:00", later);
    const undo = captureTaskUndo(scheduled, moved.data);
    const laterDay = { ...moved.data, habitDailyStates: moved.data.habitDailyStates!.map(day => ({ ...day, completed: true })) };
    expect(undoTaskChanges(laterDay, undo, later)).toBe(laterDay);
    const timed = {
      ...moved.data, timeEntries: [{
        id: "time-entry", taskId: `habit-task-${habitId}-${date}`, timelineRecordId: moved.recordId,
        startAt: stamp, endAt: later, durationMinutes: 5, source: "timer" as const, createdAt: later, updatedAt: later,
      }],
    };
    expect(undoTaskChanges(timed, undo, later)).toBe(timed);
    expect(undoTaskChanges(timed, undo, later).tasks.some(task =>
      task.timelineRecords?.some(record => record.id === moved.recordId))).toBe(true);
    expect(recordId).not.toBe(moved.recordId);
  });

  it("restores a removed habit and days past both tombstones, preserving other changes", () => {
    const before = scheduleHabitRecord(workspace(), habitId, date, "09:00", stamp).data;
    const removed = removeHabit(before, habitId);
    const undo = captureTaskUndo(before, removed);
    const stored = withDeletionTombstones(before, removed, later);
    const edited = { ...stored, tasks: stored.tasks.map((task, index) => index === 0 ? { ...task, notes: "Unrelated edit" } : task) };
    const restored = undoTaskChanges(normalizeData(edited), undo, later);
    expect(restored.habits?.[0]).toMatchObject({ id: habitId, updatedAt: date + "T11:00:00.001Z" });
    expect(restored.habitDailyStates?.[0]).toMatchObject({ habitId, timelineRecordId: before.habitDailyStates?.[0].timelineRecordId, updatedAt: date + "T11:00:00.001Z" });
    expect(restored.tasks[0].notes).toBe("Unrelated edit");
    expect(withDeletionTombstones(stored, restored, later).sync?.deleted[`habits:${habitId}`]).toBeUndefined();
  });

  it("undoes project-to-task conversion with child tasks, child habits, and nextTaskId intact", () => {
    const base = normalizeData({
      ...createDemoData("en", "planning", 0),
      habits: [{ id: habitId, title: "Daily review", startDate: date, frequencyRule: "daily", defaultDurationMinutes: 30, createdAt: started, updatedAt: started }],
      habitDailyStates: [],
    });
    const project = base.projects[0];
    const childTask: Task = { ...base.tasks[0], id: "child-task", title: "Child task", projectId: project.id, createdAt: started, updatedAt: started };
    const projectWithNext = { ...project, nextTaskId: childTask.id };
    const before = normalizeData({
      ...base,
      projects: [projectWithNext, ...base.projects.slice(1)],
      tasks: [childTask, ...base.tasks.slice(1)],
      habits: [{ ...base.habits![0], projectId: project.id }],
    });
    const result = convertEditingEntity(
      before,
      project.id,
      "task",
      {
        title: project.title,
        projectId: project.id,
        projectColor: project.color || "#584D3D",
        dueDate: date,
        category: project.category,
        priority: null,
        importance: null,
        urgency: null,
        estimatedHours: 0.5,
        details: project.notes,
      },
      later,
      "zh",
      () => "#584D3D",
      15,
    )!;
    const after: PlannerData = result.next;
    const converted = after.tasks.find(task => !before.tasks.some(existing => existing.id === task.id))!;
    expect(converted.projectId).toBeUndefined();
    expect(result.toast).toBe("已将项目转换为任务");

    const undo = captureTaskUndo(before, after);
    const optimistic = undoTaskChanges(after, undo, later);
    expect(optimistic.projects.find(item => item.id === project.id)?.nextTaskId).toBe(childTask.id);
    expect(optimistic.tasks.some(task => task.id === converted.id)).toBe(false);
    expect(optimistic.tasks.find(task => task.id === childTask.id)?.projectId).toBe(project.id);
    expect(optimistic.habits?.[0].projectId).toBe(project.id);

    const persisted = normalizeData(withDeletionTombstones(before, after, stamp));
    const restored = undoTaskChanges(persisted, undo, later);
    expect(restored.projects.find(item => item.id === project.id)).toMatchObject({ id: project.id, nextTaskId: childTask.id });
    expect(restored.tasks.some(task => task.id === converted.id)).toBe(false);
    expect(restored.tasks.find(task => task.id === childTask.id)?.projectId).toBe(project.id);
    expect(restored.habits?.[0].projectId).toBe(project.id);
    expect(withDeletionTombstones(persisted, restored, later).sync?.deleted[`projects:${project.id}`]).toBeUndefined();
  });

  it("undoes empty project-to-task conversion and project-to-habit conversion", () => {
    const emptyProject = { id: "empty-project", title: "Empty project", category: "project" as const, notes: "", completed: false, createdAt: started, updatedAt: started };
    const before = normalizeData({
      ...workspace(),
      projects: [emptyProject],
      tasks: workspace().tasks.map(task => ({ ...task, projectId: undefined })),
    });
    const form = {
      title: emptyProject.title,
      projectId: emptyProject.id,
      projectColor: "#584D3D",
      dueDate: "",
      category: emptyProject.category,
      priority: null,
      importance: null,
      urgency: null,
      estimatedHours: 0.5,
      details: "",
    };
    const taskResult = convertEditingEntity(before, emptyProject.id, "task", form, later, "en", () => "#584D3D", 15)!;
    const afterTask = taskResult.next;
    const convertedTask = afterTask.tasks.find(task => !before.tasks.some(existing => existing.id === task.id))!;
    const taskUndo = captureTaskUndo(before, afterTask);
    const restoredFromTask = undoTaskChanges(normalizeData(withDeletionTombstones(before, afterTask, stamp)), taskUndo, later);
    expect(restoredFromTask.projects.map(p => p.id)).toEqual([emptyProject.id]);
    expect(restoredFromTask.tasks.some(t => t.id === convertedTask.id)).toBe(false);

    const habitResult = convertEditingEntity(before, emptyProject.id, "habit", form, later, "en", () => "#584D3D", 15)!;
    const afterHabit = habitResult.next;
    const convertedHabit = afterHabit.habits!.find(habit => !before.habits?.some(existing => existing.id === habit.id))!;
    expect(convertedHabit.projectId).toBeUndefined();
    const habitUndo = captureTaskUndo(before, afterHabit);
    const restoredFromHabit = undoTaskChanges(normalizeData(withDeletionTombstones(before, afterHabit, stamp)), habitUndo, later);
    expect(restoredFromHabit.projects.map(p => p.id)).toEqual([emptyProject.id]);
    expect(restoredFromHabit.habits?.some(h => h.id === convertedHabit.id)).toBe(false);
  });
});
