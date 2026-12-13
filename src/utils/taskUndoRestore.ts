import type { PlannerData } from "../types";
import { habitDayId, matchesAddedTask, rowId, same, sameRow, type RowChange, type TaskUndo, type UndoRow } from "./taskUndo";

type UndoCollection = "projects" | "habits" | "habitDailyStates";

function restoredTimestamp(now: string, updatedAt?: string, deletedAt?: string) {
  const prior = Math.max(Date.parse(updatedAt || "") || 0, Date.parse(deletedAt || "") || 0);
  return prior >= Date.parse(now) ? new Date(prior + 1).toISOString() : now;
}

function restoreRows<T extends UndoRow>(data: PlannerData, list: T[] = [], changes: RowChange<T>[], key: (value: T) => string, collection: UndoCollection, now: string): T[] | null {
  if (!changes.length) return list;
  const current = new Map(list.map(row => [key(row), row]));
  const restore = new Map<string, T | undefined>();
  for (const change of changes) {
    const actual = current.get(change.id);
    if (!sameRow(actual, change.after) && !(change.savedAfter && sameRow(actual, change.savedAfter))) return null;
    const previous = change.before;
    restore.set(change.id, previous && { ...previous, updatedAt: restoredTimestamp(
      now, actual?.updatedAt, data.sync?.deleted[collection + ":" + previous.id],
    ) });
  }
  const next: T[] = [];
  for (const row of list) {
    const id = key(row);
    const restored = restore.has(id) ? restore.get(id) : row;
    if (restored) next.push(restored);
    restore.delete(id);
  }
  for (const restored of restore.values()) if (restored) next.push(restored);
  return next;
}

/** Restore only this operation, and abort the whole undo when a later edit overlaps. */
export function undoTaskChanges(data: PlannerData, undo: TaskUndo, now = new Date().toISOString()): PlannerData {
  if (undo.projects?.length) {
    const projects = restoreRows(data, data.projects, undo.projects, rowId, "projects", now);
    if (!projects) return data;
    const restored = undoTaskChanges({ ...data, projects }, { ...undo, projects: undefined }, now);
    if (restored.tasks === data.tasks || restored.tasks.some(task => task.projectId && undo.projects?.some(change =>
      change.id === task.projectId && !change.before))) return data;
    return restored;
  }
  const current = new Map(data.tasks.map((task) => [task.id, task]));
  const added = new Set(undo.added.map((task) => task.id));
  const changes = new Map(undo.changes.map((change) => [change.id, change.fields]));
  if (
    undo.added.some((task) => {
      const actual = current.get(task.id);
      return !actual || !matchesAddedTask(undo, task, actual);
    })
    || undo.removed.some((task) => current.has(task.id) || (task.projectId && !data.projects.some((project) => project.id === task.projectId)))
    || undo.changes.some(({ id, fields }) => {
      const task = current.get(id);
      return !task || fields.some((field) => !same(task[field.key], field.after)
        && !("savedAfter" in field && same(task[field.key], field.savedAfter)));
    })
    || data.tasks.some((task) => !added.has(task.id) && task.parentTaskId && added.has(task.parentTaskId))
    || data.timeEntries?.some((entry) => added.has(entry.taskId))
  ) return data;
  const restoredTasks = undo.removed.map((task) => ({
    ...task, updatedAt: restoredTimestamp(now, undefined, data.sync?.deleted[`tasks:${task.id}`]),
  }));
  const tasks = data.tasks.filter((task) => !added.has(task.id)).map((task) => {
    const fields = changes.get(task.id);
    if (!fields?.length) return task;
    const restored = { ...task, updatedAt: restoredTimestamp(now, task.updatedAt) };
    for (const field of fields) {
      if (field.before === undefined) delete restored[field.key];
      else Object.assign(restored, { [field.key]: field.before });
    }
    return restored;
  });
  restoredTasks.forEach((task,index)=>tasks.splice(undo.removedIndexes?.[index] ?? tasks.length,0,task));
  if (!undo.habits?.length && !undo.habitDays?.length) return { ...data, tasks };

  const habits = restoreRows(data, data.habits, undo.habits || [], rowId, "habits", now);
  const habitDailyStates = restoreRows(data, data.habitDailyStates, undo.habitDays || [], habitDayId, "habitDailyStates", now);
  if (!habits || !habitDailyStates) return data;

  // A completion, a scheduled block and its daily link are one operation.
  // Refuse an inverse that would leave newer history or state dangling.
  const habitIds = new Set(habits.map(habit => habit.id));
  if (habitDailyStates.some(day => !habitIds.has(day.habitId))) return data;
  const taskById = new Map(tasks.map(task => [task.id, task]));
  for (const { before: day } of undo.habitDays || []) {
    if (day?.timelineRecordId && !taskById.get(`habit-task-${day.habitId}-${day.date}`)?.timelineRecords?.some(record => record.id === day.timelineRecordId)) return data;
  }
  if (data.timeEntries?.some(entry => {
    const id = entry.timelineRecordId;
    return id && changes.has(entry.taskId)
      && current.get(entry.taskId)?.timelineRecords?.some(record => record.id === id)
      && !taskById.get(entry.taskId)?.timelineRecords?.some(record => record.id === id);
  })) return data;
  return { ...data, tasks, habits, habitDailyStates };
}
