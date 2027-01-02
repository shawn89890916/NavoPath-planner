import { describe, expect, it } from "vitest";
import type { PlannerData, ProjectProgressBlock, ScheduleTemplate, Task, TimeEntry } from "../types";
import { createDemoData } from "../productDemoData";
import { normalizeData } from "../browserFallback";
import { captureTaskUndo, hasTaskUndo, refreshTaskCreationUndo } from "./taskUndo";
import { applyTaskOperationBatch, canRedoTaskOperation, redoTaskChanges, undoTaskChanges } from "./taskUndoRestore";
import { removeHabit, scheduleHabitRecord, toggleHabitCompletion, unscheduleHabitRecord } from "./habits";
import { applyMobilePlacement } from "./mobilePlacement";
import { withDeletionTombstones } from "../syncMerge";
import { convertEditingEntity } from "./entityConversion";
import { cleanProjectNextTasks } from "./projectPrototype";
import { moveTreeNode } from "./treeOrder";
import { removeProject } from "./menuOperations";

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
    expect(refreshed.added[0].estimatedHours).toBe(created.estimatedHours);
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
    expect(persisted.tasks.slice(1)).toEqual(kept);
    expect(persisted.tasks[0]?.title).toBe(deleted.title);
    expect(persisted.tasks[0]?.updatedAt).toBe("2030-10-07T08:00:00.001Z");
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

  it("redoes undone create/edit/delete operations and chains batches in reverse/forward order", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const created: Task = { ...base.tasks[0], id: "redo-task", title: "Redo me", order: 100 };
    const afterCreate = { ...base, tasks: [...base.tasks, created] };
    const createUndo = captureTaskUndo(base, afterCreate);
    const afterEdit = {
      ...afterCreate,
      tasks: afterCreate.tasks.map((t) => (t.id === created.id ? { ...t, title: "Edited redo" } : t)),
    };
    const editUndo = captureTaskUndo(afterCreate, afterEdit);

    const op1 = { id: "op1", workspaceKey: "local", at: "2026-10-13T09:00:00.000Z", kind: "create" as const, titles: ["Redo me"], undo: createUndo };
    const op2 = { id: "op2", workspaceKey: "local", at: "2026-10-13T09:05:00.000Z", kind: "edit" as const, titles: ["Edited redo"], undo: editUndo };
    expect(canRedoTaskOperation(op1)).toBe(true);

    // Batch undo runs newest-first (op2 then op1)
    const undoneBatch = applyTaskOperationBatch(afterEdit, [op1, op2], "undo", stamp);
    expect(undoneBatch.appliedIds).toEqual(["op2", "op1"]);
    expect(undoneBatch.skippedIds).toEqual([]);
    expect(undoneBatch.next.tasks.some((t) => t.id === created.id)).toBe(false);

    // Batch redo runs oldest-first (op1 then op2)
    const redoneBatch = applyTaskOperationBatch(
      undoneBatch.next,
      [{ ...op1, undone: true }, { ...op2, undone: true }],
      "redo",
      stamp,
    );
    expect(redoneBatch.appliedIds).toEqual(["op1", "op2"]);
    expect(redoneBatch.next.tasks.find((t) => t.id === created.id)?.title).toBe("Edited redo");

    // Redo refuses if task already exists with conflicting state
    expect(redoTaskChanges(afterEdit, createUndo, stamp)).toBe(afterEdit);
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

describe("complete undo capture and restoration audit regressions", () => {
  const later = "2026-10-13T11:00:00.000Z";
  const evenLater = "2026-10-13T12:00:00.000Z";

  it("restores project.nextTaskId when completing, deleting, or moving the linked task", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const project = base.projects[0];
    const target: Task = { ...base.tasks[0], id: "next-task", title: "Next step", projectId: project.id, completed: false, createdAt: stamp, updatedAt: stamp };
    const before = normalizeData({
      ...base,
      projects: [{ ...project, nextTaskId: target.id }, ...base.projects.slice(1)],
      tasks: [target, ...base.tasks.filter(t => t.id !== target.id)],
    });

    // Complete
    const completed = { ...before, tasks: before.tasks.map(t => t.id === target.id ? { ...t, completed: true, updatedAt: later } : t) };
    const completeUndo = captureTaskUndo(before, completed);
    expect(undoTaskChanges(cleanProjectNextTasks(completed, later), completeUndo, evenLater).projects.find(p => p.id === project.id)?.nextTaskId).toBe(target.id);
    expect(undoTaskChanges(normalizeData(completed), completeUndo, evenLater).projects.find(p => p.id === project.id)?.nextTaskId).toBe(target.id);

    // Delete
    const deleted = { ...before, tasks: before.tasks.filter(t => t.id !== target.id) };
    const deleteUndo = captureTaskUndo(before, deleted);
    expect(undoTaskChanges(cleanProjectNextTasks(deleted, later), deleteUndo, evenLater).projects.find(p => p.id === project.id)?.nextTaskId).toBe(target.id);
    expect(undoTaskChanges(normalizeData(withDeletionTombstones(before, cleanProjectNextTasks(deleted, later), later)), deleteUndo, evenLater).projects.find(p => p.id === project.id)?.nextTaskId).toBe(target.id);

    // Move to another project
    const otherProjectId = before.projects[1].id;
    const moved = { ...before, tasks: before.tasks.map(t => t.id === target.id ? { ...t, projectId: otherProjectId, updatedAt: later } : t) };
    const moveUndo = captureTaskUndo(before, moved);
    const restoredMove = undoTaskChanges(normalizeData(moved), moveUndo, evenLater);
    expect(restoredMove.tasks.find(t => t.id === target.id)?.projectId).toBe(project.id);
    expect(restoredMove.projects.find(p => p.id === project.id)?.nextTaskId).toBe(target.id);
  });

  it("restores deleted task together with its timeEntries past tombstones", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const task = base.tasks[0];
    const entry: TimeEntry = {
      id: "entry-1", taskId: task.id, projectId: task.projectId,
      startAt: stamp, endAt: later, durationMinutes: 120, source: "timer", createdAt: stamp, updatedAt: stamp,
    };
    const before = normalizeData({ ...base, timeEntries: [entry] });
    const after = { ...before, tasks: before.tasks.filter(t => t.id !== task.id) };
    const undo = captureTaskUndo(before, after);
    expect(undo.timeEntries?.length).toBe(1);

    const cloudSaved = withDeletionTombstones(before, normalizeData(after), later);
    expect(cloudSaved.timeEntries).toEqual([]);
    expect(cloudSaved.sync?.deleted[`timeEntries:${entry.id}`]).toBe(later);

    const restored = undoTaskChanges(cloudSaved, undo, evenLater);
    expect(restored.tasks.some(t => t.id === task.id)).toBe(true);
    expect(restored.timeEntries).toHaveLength(1);
    expect(restored.timeEntries?.[0]).toMatchObject({ id: entry.id, taskId: task.id, durationMinutes: 120 });
    expect(withDeletionTombstones(cloudSaved, restored, evenLater).sync?.deleted[`timeEntries:${entry.id}`]).toBeUndefined();
  });

  it("restores timeEntry.timelineRecordId on unschedule and blocks schedule undo when a later timeEntry links to it", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const scheduled = schedule({ ...base.tasks[0], timelineRecords: [] });
    const recordId = scheduled.timelineRecords![0].id;
    const entry: TimeEntry = {
      id: "entry-rec", taskId: scheduled.id, projectId: scheduled.projectId, timelineRecordId: recordId,
      startAt: stamp, endAt: later, durationMinutes: 30, source: "timer", createdAt: stamp, updatedAt: stamp,
    };
    const before = normalizeData({ ...base, tasks: [scheduled, ...base.tasks.slice(1)], timeEntries: [entry] });
    const unscheduled = { ...before, tasks: [{ ...scheduled, timelineRecords: [] }, ...before.tasks.slice(1)] };
    const unscheduleUndo = captureTaskUndo(before, unscheduled);
    const saved = normalizeData(unscheduled);
    expect(saved.timeEntries?.[0].timelineRecordId).toBeUndefined();
    const restored = undoTaskChanges(saved, unscheduleUndo, evenLater);
    expect(restored.tasks.find(t => t.id === scheduled.id)?.timelineRecords?.[0].id).toBe(recordId);
    expect(restored.timeEntries?.[0].timelineRecordId).toBe(recordId);

    // Ordinary task: later timeEntry prevents undoing the schedule that created its record
    const rawBefore = normalizeData({ ...base, tasks: [{ ...base.tasks[0], timelineRecords: [] }, ...base.tasks.slice(1)] });
    const rawScheduled = { ...rawBefore, tasks: [scheduled, ...rawBefore.tasks.slice(1)] };
    const scheduleUndo = captureTaskUndo(rawBefore, rawScheduled);
    const withEntry = { ...rawScheduled, timeEntries: [entry] };
    expect(undoTaskChanges(withEntry, scheduleUndo, evenLater)).toBe(withEntry);
  });

  it("restores child.parentTaskId and subtask.plannedTaskId after deleting linked tasks", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const parent: Task = { ...base.tasks[0], id: "parent", title: "Parent", projectId: base.projects[0].id, subtasks: [{ id: "s1", title: "Step", completed: false, createdAt: stamp, plannedTaskId: "promoted" }] };
    const child: Task = { ...base.tasks[0], id: "promoted", title: "Promoted", projectId: base.projects[0].id, parentTaskId: "parent", subtasks: [] };
    const before = normalizeData({ ...base, tasks: [parent, child] });

    // Deleting parent restores child.parentTaskId
    const withoutParent = { ...before, tasks: [child] };
    const parentUndo = captureTaskUndo(before, withoutParent);
    const savedNoParent = normalizeData(withoutParent);
    expect(savedNoParent.tasks[0].parentTaskId).toBeUndefined();
    const restoredParent = undoTaskChanges(savedNoParent, parentUndo, evenLater);
    expect(restoredParent.tasks.find(t => t.id === "promoted")?.parentTaskId).toBe("parent");

    // Deleting promoted child restores parent.subtasks[0].plannedTaskId
    const withoutChild = { ...before, tasks: [parent] };
    const childUndo = captureTaskUndo(before, withoutChild);
    const savedNoChild = normalizeData(withoutChild);
    expect(savedNoChild.tasks[0].subtasks?.[0].plannedTaskId).toBeUndefined();
    const restoredChild = undoTaskChanges(savedNoChild, childUndo, evenLater);
    expect(restoredChild.tasks.find(t => t.id === "parent")?.subtasks?.[0].plannedTaskId).toBe("promoted");
  });

  it("restores a single deleted task at its original position and survives normalizeTreeOrder compaction", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const pid = base.projects[0].id;
    const mk = (id: string, order: number, createdAt: string): Task => ({
      ...base.tasks[0], id, title: id, projectId: pid, order, createdAt, updatedAt: createdAt, timelineRecords: [], subtasks: [],
    });
    const a = mk("a", 0, "2026-10-03T00:00:00.000Z");
    const b = mk("b", 1, "2026-10-02T00:00:00.000Z");
    const c = mk("c", 2, "2026-10-01T00:00:00.000Z");
    const before = normalizeData({ ...base, projects: [base.projects[0]], tasks: [a, b, c] });
    const after = { ...before, tasks: before.tasks.filter(t => t.id !== "b") };
    const undo = captureTaskUndo(before, after);
    const saved = normalizeData(after);
    const restored = undoTaskChanges(saved, undo, evenLater);
    expect(restored.tasks.map(t => t.id)).toEqual(["a", "b", "c"]);
    expect(normalizeData(restored).tasks.map(t => t.id)).toEqual(["a", "b", "c"]);
  });

  it("undoes habit-to-task and habit-to-project conversions including habitDailyStates", () => {
    const habitId = "habit-conv";
    const before = normalizeData({
      ...createDemoData("en", "planning", 0),
      habits: [{ id: habitId, title: "Stretch", startDate: date, frequencyRule: "daily", defaultDurationMinutes: 15, createdAt: stamp, updatedAt: stamp }],
      habitDailyStates: [{ id: `habit-state-${habitId}-${date}`, habitId, date, completed: true, completedAt: stamp, createdAt: stamp, updatedAt: stamp }],
    });
    const form = {
      title: "Stretch", projectId: "", projectColor: "#584D3D", dueDate: date, category: "personal" as const,
      priority: null, importance: null, urgency: null, estimatedHours: 0.25, details: "",
    };
    for (const target of ["task", "project"] as const) {
      const result = convertEditingEntity(before, habitId, target, form, later, "en", () => "#584D3D", 15)!;
      expect(result.next.habitDailyStates).toEqual([]);
      const undo = captureTaskUndo(before, result.next);
      const saved = normalizeData(withDeletionTombstones(before, result.next, later));
      const restored = undoTaskChanges(saved, undo, evenLater);
      expect(restored.habits?.some(h => h.id === habitId)).toBe(true);
      expect(restored.habitDailyStates?.find(d => d.habitId === habitId && d.date === date)?.completed).toBe(true);
    }
  });

  it("undoes deleting a project with detached tasks, habits, and nextTaskId intact", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const project = base.projects[0];
    const task: Task = { ...base.tasks[0], id: "p-task", projectId: project.id, completed: false };
    const before = normalizeData({
      ...base,
      projects: [{ ...project, nextTaskId: task.id }, ...base.projects.slice(1)],
      tasks: [task, ...base.tasks.slice(1)],
      habits: [{ id: "p-habit", title: "Habit", projectId: project.id, defaultDurationMinutes: 15, frequencyRule: "daily", createdAt: stamp, updatedAt: stamp }],
    });
    const after = removeProject(before, project.id, later);
    const undo = captureTaskUndo(before, after);
    const saved = normalizeData(withDeletionTombstones(before, after, later));
    const restored = undoTaskChanges(saved, undo, evenLater);
    expect(restored.projects.find(p => p.id === project.id)?.nextTaskId).toBe(task.id);
    expect(restored.tasks.find(t => t.id === task.id)?.projectId).toBe(project.id);
    expect(restored.habits?.find(h => h.id === "p-habit")?.projectId).toBe(project.id);
  });

  it("blocks undoing project creation when a later habit or projectProgressBlock references it", () => {
    const before = normalizeData(createDemoData("en", "planning", 0));
    const created = { ...before.projects[0], id: "new-proj", title: "New" };
    const after = { ...before, projects: [...before.projects, created] };
    const undo = captureTaskUndo(before, after);
    const withHabit = { ...after, habits: [{ id: "h-new", title: "H", projectId: created.id, defaultDurationMinutes: 15, frequencyRule: "daily" as const, createdAt: later, updatedAt: later }] };
    expect(undoTaskChanges(withHabit, undo, evenLater)).toBe(withHabit);
    const block: ProjectProgressBlock = {
      id: "b-new", projectId: created.id, projectTitle: created.title, notes: "",
      scheduledDate: date, scheduledStart: "09:00", scheduledEnd: "09:30", createdAt: later, updatedAt: later,
    };
    const withBlock = { ...after, projectProgressBlocks: [block] };
    expect(undoTaskChanges(withBlock, undo, evenLater)).toBe(withBlock);
  });

  it("still undoes renaming an existing task after automatic background enrichment", () => {
    const before = normalizeData(createDemoData("en", "planning", 0));
    const [original, ...rest] = before.tasks;
    const renamed: Task = { ...original, title: "Write thesis outline", updatedAt: later };
    const after = { ...before, tasks: [renamed, ...rest] };
    const undo = captureTaskUndo(before, after);
    const enriched: Task = {
      ...renamed,
      estimatedHours: 1.5,
      aiInference: { duration: { minutes: 90, confidence: 0.9, source: "ai", inferredAt: later, modelVersion: "jev" } },
      updatedAt: evenLater,
    };
    const next = { ...after, tasks: [enriched, ...rest] };
    const refreshed = refreshTaskCreationUndo(undo, renamed, enriched, next);
    const restored = undoTaskChanges(normalizeData(next), refreshed, evenLater);
    expect(restored.tasks.find(t => t.id === original.id)?.title).toBe(original.title);
    expect(restored.tasks.find(t => t.id === original.id)?.estimatedHours).toBe(original.estimatedHours);
  });

  it("captures and undoes projectProgressBlocks, scheduleTemplates, events, aiMemories, and tree moves", () => {
    const base = normalizeData(createDemoData("en", "planning", 0));
    const block: ProjectProgressBlock = {
      id: "blk-1", projectId: base.projects[0].id, projectTitle: base.projects[0].title, notes: "Plan",
      scheduledDate: date, scheduledStart: "10:00", scheduledEnd: "10:30", createdAt: stamp, updatedAt: stamp,
    };
    const withBlock = { ...base, projectProgressBlocks: [block] };
    expect(hasTaskUndo(captureTaskUndo(base, withBlock))).toBe(true);
    expect(undoTaskChanges(normalizeData(withBlock), captureTaskUndo(base, withBlock), later).projectProgressBlocks).toEqual([]);
    const editedBlock = { ...base, projectProgressBlocks: [{ ...block, notes: "Edited", updatedAt: later }] };
    expect(undoTaskChanges(normalizeData(editedBlock), captureTaskUndo(withBlock, editedBlock), evenLater).projectProgressBlocks?.[0].notes).toBe("Plan");
    const removedBlock = { ...base, projectProgressBlocks: [] };
    expect(undoTaskChanges(normalizeData(withDeletionTombstones(withBlock, removedBlock, later)), captureTaskUndo(withBlock, removedBlock), evenLater).projectProgressBlocks?.[0].id).toBe(block.id);

    const template: ScheduleTemplate = {
      id: "tpl-1", title: "Focus", slots: [{ id: "sl-1", label: "Deep work", start: "09:00", end: "11:00" }],
      createdAt: stamp, updatedAt: stamp,
    };
    const withTemplate = { ...base, scheduleTemplates: [template] };
    expect(undoTaskChanges(normalizeData(withTemplate), captureTaskUndo(base, withTemplate), later).scheduleTemplates).toEqual([]);
    expect(undoTaskChanges(normalizeData(withDeletionTombstones(withTemplate, base, later)), captureTaskUndo(withTemplate, base), evenLater).scheduleTemplates?.[0].title).toBe("Focus");

    const memory = { id: "mem-1", content: "Prefers mornings", tags: ["manual"], source: "manual" as const, createdAt: stamp, updatedAt: stamp };
    const withMemory = { ...base, aiMemories: [memory] };
    expect(undoTaskChanges(normalizeData(withMemory), captureTaskUndo(base, withMemory), later).aiMemories).toEqual([]);
    expect(undoTaskChanges(normalizeData(withDeletionTombstones(withMemory, base, later)), captureTaskUndo(withMemory, base), evenLater).aiMemories?.[0].content).toBe("Prefers mornings");

    const ev = { id: "ev-1", title: "Lab", date, startTime: "14:00", endTime: "16:00", category: "exam" as const, details: "", fixedCourse: true, createdAt: stamp };
    const withEvent = { ...base, events: [ev] };
    expect(undoTaskChanges(normalizeData(withEvent), captureTaskUndo(base, withEvent), later).events).toEqual([]);

    // Tree move: project reorder and task -> subtask -> task via unified captureTaskUndo
    const reordered = moveTreeNode(base, { kind: "project", id: base.projects[1].id }, { kind: "project", id: base.projects[0].id, position: "before" }, later);
    const reorderedUndo = captureTaskUndo(base, reordered);
    expect(undoTaskChanges(normalizeData(reordered), reorderedUndo, evenLater).projects.map(p => p.id)).toEqual(base.projects.map(p => p.id));

    const cleanA: Task = { ...base.tasks[0], id: "ta", title: "A", projectId: base.projects[0].id, timelineRecords: [], plannedForDate: undefined, executionLane: undefined, scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: undefined, subtasks: [] };
    const cleanB: Task = { ...cleanA, id: "tb", title: "B" };
    const treeBase = normalizeData({ ...base, tasks: [cleanA, cleanB] });
    const nested = moveTreeNode(treeBase, { kind: "task", id: "tb" }, { kind: "task", id: "ta", position: "inside" }, later);
    const nestedUndo = captureTaskUndo(treeBase, nested);
    const unnested = undoTaskChanges(normalizeData(withDeletionTombstones(treeBase, nested, later)), nestedUndo, evenLater);
    expect(unnested.tasks.map(t => t.id)).toEqual(["ta", "tb"]);
    expect(unnested.tasks[0].subtasks).toEqual([]);
  });
});
