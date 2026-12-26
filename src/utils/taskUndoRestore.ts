import type { TaskOperation } from "../components/TaskOperationHistory";
import { setIntentDate } from "./dailyIntent";
import type { PlannerData, Task } from "../types";
import {
  habitDayId,
  hasTaskUndo,
  matchesAddedTask,
  rowId,
  same,
  sameRow,
  type RowChange,
  type TaskUndo,
  type UndoRow,
} from "./taskUndo";

type UndoCollection =
  | "projects"
  | "habits"
  | "habitDailyStates"
  | "projectProgressBlocks"
  | "timeEntries"
  | "scheduleTemplates"
  | "events"
  | "aiMemories";

const byOrder = <T extends { order?: number; createdAt?: string }>(a: T, b: T) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
  || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));

function restoredTimestamp(now: string, ...priorStamps: Array<string | undefined>) {
  const prior = priorStamps.reduce((max, stamp) => Math.max(max, Date.parse(stamp || "") || 0), 0);
  const nowMs = Date.parse(now) || 0;
  return prior >= nowMs ? new Date(prior + 1).toISOString() : now;
}

function restoreRows<T extends UndoRow>(
  data: PlannerData,
  list: T[] = [],
  changes: RowChange<T>[] | undefined,
  key: (value: T) => string,
  collection: UndoCollection,
  now: string,
): T[] | null {
  if (!changes?.length) return list;
  const current = new Map(list.map((row) => [key(row), row]));
  const replacements = new Map<string, T | undefined>();
  const inserts: Array<{ index: number; row: T }> = [];

  for (const change of changes) {
    const actual = current.get(change.id);
    const matchesAfter = sameRow(actual, change.after);
    const matchesSaved = "savedAfter" in change && sameRow(actual, change.savedAfter);
    if (!matchesAfter && !matchesSaved) return null;
    const previous = change.before;
    const restored = previous
      ? {
          ...previous,
          updatedAt: restoredTimestamp(
            now,
            actual?.updatedAt,
            data.sync?.deleted[`${collection}:${previous.id}`],
            previous.updatedAt,
          ),
        }
      : undefined;
    if (actual) {
      replacements.set(change.id, restored);
    } else if (restored) {
      inserts.push({ index: change.beforeIndex ?? Number.MAX_SAFE_INTEGER, row: restored });
    }
  }

  const next: T[] = [];
  for (const row of list) {
    const id = key(row);
    if (replacements.has(id)) {
      const replacement = replacements.get(id);
      if (replacement) next.push(replacement);
      replacements.delete(id);
    } else {
      next.push(row);
    }
  }
  for (const replacement of replacements.values()) {
    if (replacement) next.push(replacement);
  }
  inserts.sort((a, b) => a.index - b.index);
  for (const item of inserts) {
    next.splice(Math.min(Math.max(0, item.index), next.length), 0, item.row);
  }
  return next;
}

function preserveRestoredTaskOrder(tasks: Task[], restoredIds: ReadonlySet<string>) {
  if (!restoredIds.size) return tasks;
  const byProject = new Map<string, number[]>();
  tasks.forEach((task, index) => {
    const key = task.projectId || "";
    const bucket = byProject.get(key);
    if (bucket) bucket.push(index);
    else byProject.set(key, [index]);
  });

  const next = [...tasks];
  for (const indices of byProject.values()) {
    let i = 0;
    while (i < indices.length) {
      if (!restoredIds.has(next[indices[i]].id)) {
        i += 1;
        continue;
      }
      const start = i;
      while (i < indices.length && restoredIds.has(next[indices[i]].id)) i += 1;
      const end = i - 1;
      const prevTask = start > 0 ? next[indices[start - 1]] : undefined;
      const nextTask = i < indices.length ? next[indices[i]] : undefined;
      const prevOrder = prevTask?.order;
      const nextOrder = nextTask?.order;
      const count = end - start + 1;
      let needsSpacing = false;
      for (let j = 0; j < count; j += 1) {
        const current = next[indices[start + j]];
        const afterPrev = !prevTask || byOrder(prevTask, current) <= 0;
        const beforeNext = !nextTask || byOrder(current, nextTask) <= 0;
        const afterLeft = j === 0 || byOrder(next[indices[start + j - 1]], current) <= 0;
        if (!afterPrev || !beforeNext || !afterLeft) {
          needsSpacing = true;
          break;
        }
      }
      if (!needsSpacing) continue;
      for (let j = 0; j < count; j += 1) {
        const idx = indices[start + j];
        let order: number;
        if (prevOrder !== undefined && nextOrder !== undefined && prevOrder < nextOrder) {
          order = prevOrder + ((nextOrder - prevOrder) * (j + 1)) / (count + 1);
        } else if (prevOrder !== undefined) {
          order = prevOrder + j + 1;
        } else if (nextOrder !== undefined) {
          order = nextOrder > 0 ? (nextOrder * (j + 1)) / (count + 1) : nextOrder - (count - j);
        } else {
          order = j;
        }
        next[idx] = { ...next[idx], order };
      }
    }
  }
  return next;
}

/** Restore only this operation, and abort the whole undo when a later edit overlaps or integrity would break. */
export function undoTaskChanges(data: PlannerData, undo: TaskUndo, now = new Date().toISOString()): PlannerData {
  if (!hasTaskUndo(undo)) return data;

  const projects = restoreRows(data, data.projects, undo.projects, rowId, "projects", now);
  if (!projects) return data;
  const habits = restoreRows(data, data.habits, undo.habits, rowId, "habits", now);
  if (!habits) return data;
  const habitDailyStates = restoreRows(data, data.habitDailyStates, undo.habitDays, habitDayId, "habitDailyStates", now);
  if (!habitDailyStates) return data;
  const projectProgressBlocks = restoreRows(data, data.projectProgressBlocks, undo.projectProgressBlocks, rowId, "projectProgressBlocks", now);
  if (!projectProgressBlocks) return data;
  const timeEntries = restoreRows(data, data.timeEntries, undo.timeEntries, rowId, "timeEntries", now);
  if (!timeEntries) return data;
  const scheduleTemplates = restoreRows(data, data.scheduleTemplates, undo.scheduleTemplates, rowId, "scheduleTemplates", now);
  if (!scheduleTemplates) return data;
  const events = restoreRows(data, data.events, undo.events, rowId, "events", now);
  if (!events) return data;
  const aiMemories = restoreRows(data, data.aiMemories, undo.aiMemories, rowId, "aiMemories", now);
  if (!aiMemories) return data;

  const currentTasks = new Map(data.tasks.map((task) => [task.id, task]));
  const added = new Set(undo.added.map((task) => task.id));
  const changes = new Map(undo.changes.map((change) => [change.id, change.fields]));

  if (
    undo.added.some((task) => {
      const actual = currentTasks.get(task.id);
      return !actual || !matchesAddedTask(undo, task, actual);
    })
    || undo.removed.some((task) => currentTasks.has(task.id))
    || undo.changes.some(({ id, fields }) => {
      const task = currentTasks.get(id);
      return !task || fields.some((field) => !same(task[field.key], field.after)
        && !("savedAfter" in field && same(task[field.key], field.savedAfter)));
    })
  ) return data;

  const restoredTasks = undo.removed.map((task) => ({
    ...task,
    updatedAt: restoredTimestamp(now, undefined, data.sync?.deleted[`tasks:${task.id}`], task.updatedAt),
  }));
  const restoredIds = new Set(restoredTasks.map((task) => task.id));

  let tasks = data.tasks.filter((task) => !added.has(task.id)).map((task) => {
    const fields = changes.get(task.id);
    if (!fields?.length) return task;
    const restored = { ...task, updatedAt: restoredTimestamp(now, task.updatedAt) };
    for (const field of fields) {
      if (field.before === undefined) delete restored[field.key];
      else Object.assign(restored, { [field.key]: field.before });
    }
    return restored;
  });

  if (restoredTasks.length) {
    const pairs = restoredTasks.map((task, index) => ({
      task,
      index: undo.removedIndexes?.[index] ?? Number.MAX_SAFE_INTEGER,
    })).sort((a, b) => a.index - b.index);
    for (const pair of pairs) {
      tasks.splice(Math.min(Math.max(0, pair.index), tasks.length), 0, pair.task);
    }
    tasks = preserveRestoredTaskOrder(tasks, restoredIds);
  }

  const projectOrderChanged = Boolean(undo.projects?.some((change) => change.before?.order !== change.after?.order));
  const finalProjects = projectOrderChanged ? [...projects].sort(byOrder) : projects;
  const projectIds = new Set(finalProjects.map((project) => project.id));
  const removedProjectIds = new Set((undo.projects || []).filter((change) => !change.before).map((change) => change.id));

  const taskOrderChanged = undo.changes.some((change) => change.fields.some((field) => field.key === "order" || field.key === "projectId"));
  if (taskOrderChanged) {
    const projectOrder = new Map(finalProjects.map((project, index) => [project.id, index]));
    tasks = [...tasks].sort((a, b) =>
      (projectOrder.get(a.projectId || "") ?? Number.MAX_SAFE_INTEGER)
      - (projectOrder.get(b.projectId || "") ?? Number.MAX_SAFE_INTEGER) || byOrder(a, b));
  }

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const habitIds = new Set(habits.map((habit) => habit.id));

  // Referential integrity checks across the entire restored state.
  if (
    (removedProjectIds.size > 0 && (
      tasks.some((task) => task.projectId && removedProjectIds.has(task.projectId))
      || habits.some((habit) => habit.projectId && removedProjectIds.has(habit.projectId))
      || projectProgressBlocks.some((block) => removedProjectIds.has(block.projectId))
    ))
    || undo.removed.some((task) => task.projectId && !projectIds.has(task.projectId))
    || undo.changes.some(({ id, fields }) => {
      const task = taskById.get(id);
      if (!task) return false;
      if (fields.some((field) => field.key === "projectId") && task.projectId && !projectIds.has(task.projectId)) return true;
      if (fields.some((field) => field.key === "parentTaskId") && task.parentTaskId && !taskById.has(task.parentTaskId)) return true;
      return false;
    })
    || (undo.habits?.some((change) => change.before?.projectId && !projectIds.has(change.before.projectId)))
    || tasks.some((task) => !added.has(task.id) && task.parentTaskId && (added.has(task.parentTaskId) || (restoredIds.has(task.id) && !taskById.has(task.parentTaskId))))
    || ((undo.habits?.length || undo.habitDays?.length) && habitDailyStates.some((day) => !habitIds.has(day.habitId)))
    || (undo.habitDays || []).some(({ before: day }) =>
      Boolean(day?.timelineRecordId && !taskById.get(`habit-task-${day.habitId}-${day.date}`)?.timelineRecords?.some((record) => record.id === day.timelineRecordId)))
    || timeEntries.some((entry) => {
      if (added.has(entry.taskId)) return true;
      if (undo.timeEntries?.length && !taskById.has(entry.taskId)) return true;
      const recordId = entry.timelineRecordId;
      return Boolean(
        recordId
        && changes.has(entry.taskId)
        && currentTasks.get(entry.taskId)?.timelineRecords?.some((record) => record.id === recordId)
        && !taskById.get(entry.taskId)?.timelineRecords?.some((record) => record.id === recordId),
      );
    })
  ) return data;

  return {
    ...data,
    tasks,
    ...(undo.projects?.length ? { projects: finalProjects } : {}),
    ...(undo.habits?.length ? { habits } : {}),
    ...(undo.habitDays?.length ? { habitDailyStates } : {}),
    ...(undo.projectProgressBlocks?.length ? { projectProgressBlocks } : {}),
    ...(undo.timeEntries?.length ? { timeEntries } : {}),
    ...(undo.scheduleTemplates?.length ? { scheduleTemplates } : {}),
    ...(undo.events?.length ? { events } : {}),
    ...(undo.aiMemories?.length ? { aiMemories } : {}),
  };
}

// Normalization can also derive workflowStatus from the date. Replay only
// the explicit edit, and refuse a stale redo after an intervening date edit.
export function intentReplay(action: TaskOperation) {
  const { changes, added, removed } = action.undo;
  if (action.kind !== "edit" || changes.length !== 1 || added.length || removed.length) return;
  const [{ id, fields }] = changes;
  const date = fields.find(field => field.key === "plannedForDate");
  if (!date || fields.some(field => field !== date && (field.key !== "workflowStatus" || field.before !== field.after))) return;
  return (data: PlannerData, history: TaskOperation[], now: string) => {
    const task = data.tasks.find(task => task.id === id);
    if (!task || task.completed || task.plannedForDate !== date.before
      || !history.some(item => item.id === action.id && item.undone && item.workspaceKey === action.workspaceKey)) return data;
    return setIntentDate(data, id, date.after as string | undefined, now);
  };
}
