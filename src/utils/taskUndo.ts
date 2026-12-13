import type { Project, Habit, HabitDailyState, PlannerData, Task } from "../types";
import { normalizeData } from "../browserFallback";

type FieldChange = { key: keyof Task; before: unknown; after: unknown; savedAfter?: unknown };
type TaskChange = { id: string; title: string; fields: FieldChange[]; previousSlot: [string?, string?, string?] };
export type RowChange<T> = { id: string; before?: T; after?: T; savedAfter?: T };
export type TaskUndo = {
  added: Task[];
  removed: Task[];
  removedIndexes?: number[];
  changes: TaskChange[];
  savedAdded: ReadonlyMap<string, Task>;
  projects?: RowChange<Project>[];
  habits?: RowChange<Habit>[];
  habitDays?: RowChange<HabitDailyState>[];
};
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => same(item, b[index]));
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => same(left[key], right[key]));
}

function comparableData(data: PlannerData): PlannerData {
  // Use the same defaults and ordering as cloud saves without processing unrelated history.
  return normalizeData({
    ...data, timeEntries: [], longTasks: [], notes: [], drafts: [], chat: [],
    aiConversations: [], aiMemories: [], scheduleTemplates: [],
  });
}

export type UndoRow = { id: string; updatedAt: string };
export const rowId = (row: UndoRow) => row.id;
export const habitDayId = ({ habitId, date }: HabitDailyState) => JSON.stringify([habitId, date]);

export function sameRow(a?: UndoRow, b?: UndoRow) {
  if (a === b) return true;
  if (!a || !b) return false;
  const { updatedAt: _a, ...left } = a;
  const { updatedAt: _b, ...right } = b;
  return same(left, right);
}
function captureRows<T extends UndoRow>(before: T[] = [], after: T[] = [], saved: T[] = [], key: (value: T) => string) {
  const prior = new Map(before.map(row => [key(row), row]));
  const next = new Map(after.map(row => [key(row), row]));
  const canonical = new Map(saved.map(row => [key(row), row]));
  return Array.from(new Set([...prior.keys(), ...next.keys()])).flatMap((id): RowChange<T>[] => {
    const previous = prior.get(id), current = next.get(id);
    return sameRow(previous, current) ? [] : [{ id, before: previous, after: current, savedAfter: canonical.get(id) }];
  });
}

export function hasTaskUndo(undo: TaskUndo) {
  return Boolean(undo.added.length || undo.removed.length || undo.changes.length || undo.projects?.length || undo.habits?.length || undo.habitDays?.length);
}

function changedFields(before: Task, after: Task): FieldChange[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Task>;
  return [...keys].filter((key) => key !== "updatedAt" && !same(before[key], after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

/** Capture only this operation's fields; never retain a workspace snapshot. */
export function captureTaskUndo(before: PlannerData, after: PlannerData): TaskUndo {
  const previous = new Map(before.tasks.map((task) => [task.id, task]));
  const nextIds = new Set(after.tasks.map((task) => task.id));
  const added = after.tasks.filter((task) => !previous.has(task.id));
  const removed = before.tasks.filter((task) => !nextIds.has(task.id));
  const changes = after.tasks.flatMap((task): TaskChange[] => {
    const original = previous.get(task.id);
    if (!original || original === task) return [];
    const fields = changedFields(original, task);
    return fields.length ? [{
      id: task.id, title: task.title, fields,
      previousSlot: [original.scheduledDate, original.scheduledStart, original.scheduledEnd],
    }] : [];
  });
  const savedAdded = new Map<string, Task>();
  const trackProjects = before.projects !== after.projects;
  const trackHabits = before.habits !== after.habits;
  const trackDays = before.habitDailyStates !== after.habitDailyStates;
  const savedData = added.length || changes.length || trackProjects || trackHabits || trackDays ? comparableData(after) : undefined;
  if (savedData && (added.length || changes.length)) {
    const saved = new Map(savedData.tasks.map((task) => [task.id, task]));
    for (const task of added) {
      const savedTask = saved.get(task.id);
      if (savedTask) savedAdded.set(task.id, savedTask);
    }
    for (const { id, fields } of changes) {
      const savedTask = saved.get(id);
      if (savedTask) {
        for (const field of fields) field.savedAfter = savedTask[field.key];
      }
    }
  }
  return {
    added, removed, changes, savedAdded,
    ...(removed.length > 1 ? { removedIndexes: before.tasks.flatMap((task,index)=>nextIds.has(task.id)?[]:[index]) } : {}),
    ...(trackProjects ? { projects: captureRows(before.projects, after.projects, savedData?.projects, rowId) } : {}),
    ...(trackHabits ? { habits: captureRows(before.habits, after.habits, savedData?.habits, rowId) } : {}),
    ...(trackDays ? { habitDays: captureRows(before.habitDailyStates, after.habitDailyStates, savedData?.habitDailyStates, habitDayId) } : {}),
  };
}

export function matchesAddedTask(undo: TaskUndo, original: Task, current: Task) {
  const saved = undo.savedAdded.get(original.id);
  return !changedFields(original, current).length || (saved && !changedFields(saved, current).length);
}

/** Keep automatic enrichment with the creation it belongs to, provided no later edit intervened. */
export function refreshTaskCreationUndo(undo: TaskUndo, current: Task, updated: Task, next: PlannerData): TaskUndo {
  const original = undo.added.find((task) => task.id === current.id);
  if (!original || !matchesAddedTask(undo, original, current)) return undo;
  const saved = comparableData(next).tasks.find((task) => task.id === updated.id);
  const savedAdded = new Map(undo.savedAdded);
  if (saved) savedAdded.set(updated.id, saved);
  else savedAdded.delete(updated.id);
  return { ...undo, added: undo.added.map((task) => task === original ? updated : task), savedAdded };
}
