import type { TaskOperation } from "../components/TaskOperationHistory";
import { setIntentDate } from "./dailyIntent";
import { latestUndoableTaskOperation } from "./taskOperationHistory";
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
  skipOrderCheck = false,
): T[] | null {
  if (!changes?.length) return list;
  const current = new Map(list.map((row) => [key(row), row]));
  const replacements = new Map<string, T | undefined>();
  const inserts: Array<{ index: number; row: T }> = [];

  for (const change of changes) {
    const actual = current.get(change.id);
    const matchesAfter = sameRow(actual, change.after, skipOrderCheck);
    const matchesSaved = "savedAfter" in change && sameRow(actual, change.savedAfter, skipOrderCheck);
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

export function canRedoTaskOperation(operation: TaskOperation): boolean {
  return !operation.sync && !operation.externalActivity && hasTaskUndo(operation.undo);
}

function invertRowChanges<T extends UndoRow>(changes: RowChange<T>[] | undefined, redo: boolean): RowChange<T>[] | undefined {
  if (!redo || !changes?.length) return changes;
  return changes.map((c) => ({ id: c.id, before: c.after, after: c.before, ...(c.beforeIndex !== undefined ? { beforeIndex: c.beforeIndex } : {}) }));
}

function applyTaskUndo(data: PlannerData, undo: TaskUndo, now: string, redo: boolean): PlannerData {
  if (!hasTaskUndo(undo)) return data;
  const rr = <T extends UndoRow>(list: T[] | undefined, ch: RowChange<T>[] | undefined, key: (v: T) => string, col: UndoCollection) =>
    restoreRows(data, list, invertRowChanges(ch, redo), key, col, now, redo);

  const projects = rr(data.projects, undo.projects, rowId, "projects"); if (!projects) return data;
  const habits = rr(data.habits, undo.habits, rowId, "habits"); if (!habits) return data;
  const habitDailyStates = rr(data.habitDailyStates, undo.habitDays, habitDayId, "habitDailyStates"); if (!habitDailyStates) return data;
  const projectProgressBlocks = rr(data.projectProgressBlocks, undo.projectProgressBlocks, rowId, "projectProgressBlocks"); if (!projectProgressBlocks) return data;
  const timeEntries = rr(data.timeEntries, undo.timeEntries, rowId, "timeEntries"); if (!timeEntries) return data;
  const scheduleTemplates = rr(data.scheduleTemplates, undo.scheduleTemplates, rowId, "scheduleTemplates"); if (!scheduleTemplates) return data;
  const events = rr(data.events, undo.events, rowId, "events"); if (!events) return data;
  const aiMemories = rr(data.aiMemories, undo.aiMemories, rowId, "aiMemories"); if (!aiMemories) return data;

  const currentTasks = new Map(data.tasks.map((task) => [task.id, task]));
  const dropList = redo ? undo.removed : undo.added;
  const addList = redo ? undo.added : undo.removed;
  const dropIds = new Set(dropList.map((task) => task.id));
  const changes = new Map(undo.changes.map((change) => [change.id, change.fields]));

  if (
    dropList.some((task) => {
      const actual = currentTasks.get(task.id);
      return !actual || (redo ? !sameRow(actual, task, true) : !matchesAddedTask(undo, task, actual));
    })
    || addList.some((task) => currentTasks.has(task.id))
    || undo.changes.some(({ id, fields }) => {
      const task = currentTasks.get(id);
      return !task || fields.some((field) => redo
        ? !same(task[field.key], field.before)
        : (!same(task[field.key], field.after) && !("savedAfter" in field && same(task[field.key], field.savedAfter))));
    })
  ) return data;

  const restoredTasks = addList.map((task) => ({
    ...task,
    updatedAt: restoredTimestamp(now, undefined, data.sync?.deleted[`tasks:${task.id}`], task.updatedAt),
  }));
  const restoredIds = new Set(restoredTasks.map((task) => task.id));

  let tasks = data.tasks.filter((task) => !dropIds.has(task.id)).map((task) => {
    const fields = changes.get(task.id);
    if (!fields?.length) return task;
    const nextTask = { ...task, updatedAt: restoredTimestamp(now, task.updatedAt) };
    for (const field of fields) {
      const target = redo ? field.after : field.before;
      if (target === undefined) delete nextTask[field.key];
      else Object.assign(nextTask, { [field.key]: target });
    }
    return nextTask;
  });

  if (restoredTasks.length) {
    if (redo) tasks = [...tasks, ...restoredTasks];
    else {
      const pairs = restoredTasks.map((task, index) => ({
        task,
        index: undo.removedIndexes?.[index] ?? Number.MAX_SAFE_INTEGER,
      })).sort((a, b) => a.index - b.index);
      for (const pair of pairs) tasks.splice(Math.min(Math.max(0, pair.index), tasks.length), 0, pair.task);
    }
    tasks = preserveRestoredTaskOrder(tasks, restoredIds);
  }

  const projectOrderChanged = Boolean(undo.projects?.some((change) => change.before?.order !== change.after?.order));
  const finalProjects = projectOrderChanged ? [...projects].sort(byOrder) : projects;
  const projectIds = new Set(finalProjects.map((project) => project.id));
  const removedProjectIds = new Set((undo.projects || []).filter((change) => !(redo ? change.after : change.before)).map((change) => change.id));

  if (undo.changes.some((change) => change.fields.some((field) => field.key === "order" || field.key === "projectId"))) {
    const projectOrder = new Map(finalProjects.map((project, index) => [project.id, index]));
    tasks = [...tasks].sort((a, b) =>
      (projectOrder.get(a.projectId || "") ?? Number.MAX_SAFE_INTEGER)
      - (projectOrder.get(b.projectId || "") ?? Number.MAX_SAFE_INTEGER) || byOrder(a, b));
  }

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const habitIds = new Set(habits.map((habit) => habit.id));

  if (
    (removedProjectIds.size > 0 && (
      tasks.some((task) => task.projectId && removedProjectIds.has(task.projectId))
      || habits.some((habit) => habit.projectId && removedProjectIds.has(habit.projectId))
      || projectProgressBlocks.some((block) => removedProjectIds.has(block.projectId))
    ))
    || addList.some((task) => task.projectId && !projectIds.has(task.projectId))
    || undo.changes.some(({ id, fields }) => {
      const task = taskById.get(id);
      if (!task) return false;
      if (fields.some((field) => field.key === "projectId") && task.projectId && !projectIds.has(task.projectId)) return true;
      if (fields.some((field) => field.key === "parentTaskId") && task.parentTaskId && !taskById.has(task.parentTaskId)) return true;
      return false;
    })
    || (undo.habits?.some((change) => { const side = redo ? change.after : change.before; return side?.projectId && !projectIds.has(side.projectId); }))
    || tasks.some((task) => !dropIds.has(task.id) && task.parentTaskId && (dropIds.has(task.parentTaskId) || (restoredIds.has(task.id) && !taskById.has(task.parentTaskId))))
    || ((undo.habits?.length || undo.habitDays?.length) && habitDailyStates.some((day) => !habitIds.has(day.habitId)))
    || (undo.habitDays || []).some((change) => {
      const day = redo ? change.after : change.before;
      return Boolean(day?.timelineRecordId && !taskById.get(`habit-task-${day.habitId}-${day.date}`)?.timelineRecords?.some((record) => record.id === day.timelineRecordId));
    })
    || timeEntries.some((entry) => {
      if (dropIds.has(entry.taskId)) return true;
      if (undo.timeEntries?.length && !taskById.has(entry.taskId)) return true;
      if (redo) return false;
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

/** Restore only this operation, and abort the whole undo when a later edit overlaps or integrity would break. */
export const undoTaskChanges = (data: PlannerData, undo: TaskUndo, now = new Date().toISOString()) => applyTaskUndo(data, undo, now, false);

/** Re-apply a previously undone operation (cancel undo), aborting if later edits overlap or integrity would break. */
export const redoTaskChanges = (data: PlannerData, undo: TaskUndo, now = new Date().toISOString()) => applyTaskUndo(data, undo, now, true);

export function applyTaskOperationBatch(
  data: PlannerData,
  operations: readonly TaskOperation[],
  direction: "undo" | "redo",
  now = new Date().toISOString(),
): { next: PlannerData; appliedIds: string[]; skippedIds: string[] } {
  const ordered = [...operations].sort((a, b) =>
    direction === "undo" ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at),
  );
  let working = data;
  const appliedIds: string[] = [];
  const skippedIds: string[] = [];
  for (const op of ordered) {
    if (direction === "undo") {
      if (op.undone) { skippedIds.push(op.id); continue; }
      const candidate = undoTaskChanges(working, op.undo, now);
      if (candidate === working) skippedIds.push(op.id);
      else { working = candidate; appliedIds.push(op.id); }
    } else {
      if (!op.undone || !canRedoTaskOperation(op)) { skippedIds.push(op.id); continue; }
      const candidate = redoTaskChanges(working, op.undo, now);
      if (candidate === working) skippedIds.push(op.id);
      else { working = candidate; appliedIds.push(op.id); }
    }
  }
  return { next: working, appliedIds, skippedIds };
}

export type TaskBatchHost = {
  getData: () => PlannerData | null;
  getOperations: () => readonly TaskOperation[];
  workspaceKey: string;
  nowMs: number;
  nowIso: string;
  retentionMs: number;
  lang: "zh" | "en";
  preserveViewport: () => void;
  save: (next: PlannerData, reversesOperationId?: string) => unknown;
  updateOps: (updater: (entries: TaskOperation[]) => TaskOperation[]) => void;
  markAiUndone?: (ids: ReadonlySet<string>) => void;
  clearIntentRedo?: () => void;
  showToast: (message: string) => void;
  undoSingleSpecial?: (op: TaskOperation) => Promise<boolean>;
};

export function runUndoOperation(
  operation: TaskOperation,
  host: TaskBatchHost & {
    canUndo: (op: TaskOperation) => boolean;
    onIntentReplay: (replay: NonNullable<ReturnType<typeof intentReplay>>) => void;
    toastUndone: (kind: TaskOperation["kind"]) => void;
  },
): boolean {
  const latest = host.getData();
  const action = host.getOperations().find((entry) => entry.id === operation.id) || operation;
  if (!latest || !host.canUndo(action)) return false;
  const next = undoTaskChanges(latest, action.undo, host.nowIso);
  if (next === latest) {
    host.showToast(host.lang === "zh" ? "相关记录已有后续改动，暂时无法撤销。" : "Related records have since changed. This action can’t be undone yet.");
    return false;
  }
  host.preserveViewport();
  host.save(next, action.id);
  host.updateOps((entries) => entries.map((entry) => entry.id === action.id ? { ...entry, undone: true } : entry));
  host.markAiUndone?.(new Set([action.id]));
  const replay = intentReplay(action);
  if (replay) { host.onIntentReplay(replay); return true; }
  host.clearIntentRedo?.();
  host.toastUndone(action.kind);
  return true;
}

export async function dispatchUndoTaskOperation(
  operation: TaskOperation,
  requireLatest: boolean,
  host: TaskBatchHost & {
    getWorkspaceKey: () => string;
    undoSync: (op: TaskOperation, isStillTarget: () => boolean) => Promise<unknown>;
    onIntentReplay: (replay: NonNullable<ReturnType<typeof intentReplay>>) => void;
    toastUndone: (kind: TaskOperation["kind"]) => void;
  },
): Promise<boolean> {
  const findOp = () => host.getOperations().find((entry) => entry.id === operation.id) || operation;
  const isStillTarget = () => !requireLatest || latestUndoableTaskOperation(
    host.getOperations(), host.getWorkspaceKey(), host.nowMs,
  )?.id === operation.id;
  const canUndo = (op: TaskOperation) => Boolean(host.getData()) && isStillTarget() && !op.undone
    && op.workspaceKey === host.getWorkspaceKey()
    && Date.parse(op.at) > host.nowMs - host.retentionMs;
  const fail = () => {
    host.showToast(host.lang === "zh" ? "撤销失败，请重试。" : "Undo failed. Try again.");
    return false;
  };
  const isUndone = () => Boolean(findOp().undone);
  const target = findOp();
  if (!canUndo(target)) return false;
  if (target.sync) return host.undoSync(target, isStillTarget).then(isUndone).catch(fail);
  if (target.externalActivity) {
    return import("../reading/readingActivityHost").then(async ({ undoReadingActivity }) => {
      await undoReadingActivity(target, {
        getData: () => isStillTarget() ? host.getData() : null,
        getWorkspaceKey: host.getWorkspaceKey,
        saveData: async (next) => host.save(next, target.id),
        preserveTimelineViewport: host.preserveViewport,
        markUndone: (_wk, id) => host.updateOps((es) => es.map((e) => e.id === id ? { ...e, undone: true } : e)),
        showToast: host.showToast,
        lang: host.lang,
      });
      return isUndone();
    }).catch(fail);
  }
  try { return runUndoOperation(target, { ...host, canUndo }); } catch { return fail(); }
}

export function runDeleteOperations(ids: string[], host: Pick<TaskBatchHost, "updateOps" | "showToast" | "lang">): void {
  if (!ids.length) return;
  const idSet = new Set(ids);
  host.updateOps((entries) => entries.filter((entry) => !idSet.has(entry.id)));
  host.showToast(host.lang === "zh" ? `已删除 ${idSet.size} 条历史记录` : `Deleted ${idSet.size} history entries`);
}

export function runRedoOperation(operation: TaskOperation, host: TaskBatchHost): boolean {
  const latest = host.getData();
  const action = host.getOperations().find((entry) => entry.id === operation.id) || operation;
  const zh = host.lang === "zh";
  if (!latest || !action.undone || action.workspaceKey !== host.workspaceKey
    || !(Date.parse(action.at) > host.nowMs - host.retentionMs) || !canRedoTaskOperation(action)) return false;
  const next = redoTaskChanges(latest, action.undo, host.nowIso);
  if (next === latest) {
    host.showToast(zh ? "相关记录已有后续改动，暂时无法取消撤回。" : "Related records have since changed. This undo can’t be cancelled yet.");
    return false;
  }
  host.preserveViewport();
  host.save(next, action.id);
  host.updateOps((entries) => entries.map((entry) => entry.id === action.id ? { ...entry, undone: false } : entry));
  host.showToast(zh ? "已取消撤回，操作已恢复" : "Undo cancelled — action restored");
  return true;
}

export async function runBatchOperation(operations: readonly TaskOperation[], direction: "undo" | "redo", host: TaskBatchHost): Promise<void> {
  const cutoff = host.nowMs - host.retentionMs;
  const map = new Map(host.getOperations().map((entry) => [entry.id, entry]));
  const eligible = operations
    .map((op) => map.get(op.id) || op)
    .filter((op) => (direction === "undo" ? !op.undone : Boolean(op.undone))
      && op.workspaceKey === host.workspaceKey && Date.parse(op.at) > cutoff);
  if (!eligible.length || !host.getData()) return;
  const standard = direction === "undo" ? eligible.filter((op) => !op.externalActivity && !op.sync) : eligible;
  const special = direction === "undo"
    ? eligible.filter((op) => op.externalActivity || op.sync).sort((a, b) => b.at.localeCompare(a.at))
    : [];
  let applied = 0;
  let skipped = 0;
  const latest = host.getData();
  if (standard.length && latest) {
    const result = applyTaskOperationBatch(latest, standard, direction, host.nowIso);
    applied += result.appliedIds.length;
    skipped += result.skippedIds.length;
    if (result.appliedIds.length) {
      const ids = new Set(result.appliedIds);
      host.preserveViewport();
      host.save(result.next);
      host.updateOps((entries) => entries.map((entry) => ids.has(entry.id) ? { ...entry, undone: direction === "undo" } : entry));
      if (direction === "undo") {
        host.markAiUndone?.(ids);
        host.clearIntentRedo?.();
      }
    }
  }
  if (host.undoSingleSpecial) {
    for (const op of special) {
      if (await host.undoSingleSpecial(op)) applied += 1;
      else skipped += 1;
    }
  }
  const zh = host.lang === "zh";
  const verb = direction === "undo" ? (zh ? "撤回" : "Undid") : (zh ? "恢复" : "Restored");
  if (applied && skipped) host.showToast(zh ? `已${verb} ${applied} 项，跳过 ${skipped} 项` : `${verb} ${applied}, skipped ${skipped}`);
  else if (applied) host.showToast(zh ? `已${verb} ${applied} 项操作` : `${verb} ${applied} action(s)`);
  else if (skipped) host.showToast(zh ? `所选记录已有后续改动，无法${verb}。` : `Selected records changed and can’t be ${direction === "undo" ? "undone" : "restored"}.`);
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
