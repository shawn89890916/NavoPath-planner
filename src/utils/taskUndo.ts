import type {
  AiMemory,
  CalendarEvent,
  Habit,
  HabitDailyState,
  PlannerData,
  Project,
  ProjectProgressBlock,
  ScheduleTemplate,
  Task,
  TimeEntry,
} from "../types";
import type { TaskOperation, TaskOperationKind } from "../components/TaskOperationHistory";
import { normalizeData } from "../browserFallback";
import { cleanProjectNextTasks } from "./projectPrototype";

type FieldChange = { key: keyof Task; before: unknown; after: unknown; savedAfter?: unknown };
type TaskChange = { id: string; title: string; fields: FieldChange[]; previousSlot: [string?, string?, string?] };
export type RowChange<T> = { id: string; before?: T; after?: T; savedAfter?: T; beforeIndex?: number };
export type TaskUndo = {
  added: Task[];
  removed: Task[];
  removedIndexes?: number[];
  changes: TaskChange[];
  savedAdded: ReadonlyMap<string, Task>;
  projects?: RowChange<Project>[];
  habits?: RowChange<Habit>[];
  habitDays?: RowChange<HabitDailyState>[];
  projectProgressBlocks?: RowChange<ProjectProgressBlock>[];
  timeEntries?: RowChange<TimeEntry>[];
  scheduleTemplates?: RowChange<ScheduleTemplate>[];
  events?: RowChange<CalendarEvent>[];
  aiMemories?: RowChange<AiMemory>[];
};

const ROW_KEYS = ["projects", "habits", "habitDays", "projectProgressBlocks", "timeEntries", "scheduleTemplates", "events", "aiMemories"] as const;
type UndoRowKey = typeof ROW_KEYS[number];

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const l = a as Record<string, unknown>, r = b as Record<string, unknown>;
  return [...new Set([...Object.keys(l), ...Object.keys(r)])].every((k) => same(l[k], r[k]));
}

function comparableData(data: PlannerData, keep?: { b: boolean; t: boolean; e: boolean; m: boolean }): PlannerData {
  return normalizeData({
    ...data, longTasks: [], notes: [], drafts: [], chat: [], aiConversations: [],
    projectProgressBlocks: keep?.b ? data.projectProgressBlocks : [],
    scheduleTemplates: keep?.t ? data.scheduleTemplates : [],
    events: keep?.e ? data.events : [],
    aiMemories: keep?.m ? data.aiMemories : [],
  });
}

export type UndoRow = { id: string; updatedAt?: string };
export const rowId = (row: UndoRow) => row.id;
export const habitDayId = ({ habitId, date }: HabitDailyState) => JSON.stringify([habitId, date]);

export function sameRow(a?: UndoRow, b?: UndoRow, skipOrder = false) {
  if (a === b) return true;
  if (!a || !b) return false;
  const l = { ...a } as Record<string, unknown>, r = { ...b } as Record<string, unknown>;
  delete l.updatedAt; delete r.updatedAt;
  if (skipOrder) { delete l.order; delete r.order; }
  return same(l, r);
}

function captureRows<T extends UndoRow>(
  before: T[] = [], after: T[] = [], normBefore: T[] = [], normAfter: T[] = [],
  key: (v: T) => string, skipNormOrder = false,
): RowChange<T>[] {
  const prior = new Map(before.map((row, index) => [key(row), { row, index }]));
  const next = new Map(after.map((row) => [key(row), row]));
  const bn = new Map(normBefore.map((row) => [key(row), row]));
  const an = new Map(normAfter.map((row) => [key(row), row]));
  const out: RowChange<T>[] = [];
  for (const id of new Set([...prior.keys(), ...next.keys(), ...bn.keys(), ...an.keys()])) {
    const p = prior.get(id), curr = next.get(id), np = bn.get(id), na = an.get(id);
    const rawDiff = !sameRow(p?.row, curr);
    if (!rawDiff && sameRow(np, na, skipNormOrder)) continue;
    const change: RowChange<T> = { id, before: rawDiff ? p?.row : (p?.row ?? np), after: curr, savedAfter: na };
    if (p && (!curr || !na)) change.beforeIndex = p.index;
    out.push(change);
  }
  return out;
}

export function hasTaskUndo(undo: TaskUndo) {
  return Boolean(undo.added.length || undo.removed.length || undo.changes.length || ROW_KEYS.some((k) => undo[k]?.length));
}

export function inferUndoKind(undo: TaskUndo): "create" | "delete" | "edit" {
  const lists = [undo.projects, undo.habits, undo.projectProgressBlocks, undo.scheduleTemplates, undo.events, undo.aiMemories];
  const added = undo.added.length + lists.reduce((n, l) => n + (l?.filter((c) => !c.before).length || 0), 0);
  const removed = undo.removed.length + lists.reduce((n, l) => n + (l?.filter((c) => !c.after).length || 0), 0);
  return added && !removed && !undo.changes.length ? "create" : removed && !added && !undo.changes.length ? "delete" : "edit";
}

export function undoTitles(undo: TaskUndo, previous: PlannerData | null, next: PlannerData): string[] {
  const pick = (rows: Array<{ before?: object; after?: object }> | undefined, key = "title") =>
    (rows || []).map((r) => String(((r.after || r.before) as Record<string, unknown> | undefined)?.[key] || "")).filter(Boolean);
  const byId = (rows: Array<{ before?: object; after?: object }> | undefined, fk: "habitId" | "taskId", dk: "habits" | "tasks") =>
    (rows || []).map((r) => {
      const id = ((r.after || r.before) as Record<string, unknown> | undefined)?.[fk];
      return next[dk]?.find((item) => item.id === id)?.title || previous?.[dk]?.find((item) => item.id === id)?.title || "";
    }).filter(Boolean);
  return [
    ...undo.added.map((t) => t.title), ...undo.removed.map((t) => t.title), ...undo.changes.map((t) => t.title),
    ...pick(undo.projects), ...pick(undo.habits), ...byId(undo.habitDays, "habitId", "habits"),
    ...pick(undo.projectProgressBlocks, "projectTitle"), ...pick(undo.scheduleTemplates),
    ...pick(undo.events), ...pick(undo.aiMemories, "content").map((s) => s.slice(0, 40)),
    ...byId(undo.timeEntries, "taskId", "tasks"),
  ].filter(Boolean);
}

export function createTaskOperation(
  previous: PlannerData | null,
  next: PlannerData,
  meta: { id: string; workspaceKey: string; at: string; kind?: TaskOperationKind; title?: string; titles?: string[]; precomputed?: TaskUndo | null },
): TaskOperation | null {
  const undo = meta.precomputed === undefined ? (previous && captureTaskUndo(previous, next)) : meta.precomputed;
  if (!undo || !hasTaskUndo(undo)) return null;
  return {
    id: meta.id,
    workspaceKey: meta.workspaceKey,
    at: meta.at,
    kind: meta.kind || inferUndoKind(undo),
    titles: meta.titles || (meta.title ? [meta.title] : undoTitles(undo, previous, next)),
    undo,
  };
}

function changedFields(before: Task, after: Task): FieldChange[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Task>;
  return [...keys].filter((key) => key !== "updatedAt" && !same(before[key], after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }));
}

/** Capture only this operation's fields and canonical side effects; never retain a workspace snapshot. */
export function captureTaskUndo(before: PlannerData, after: PlannerData): TaskUndo {
  const next = cleanProjectNextTasks(after);
  const prevTasks = new Map(before.tasks.map((t) => [t.id, t]));
  const nextIds = new Set(next.tasks.map((t) => t.id));
  const added = next.tasks.filter((t) => !prevTasks.has(t.id));
  const removed = before.tasks.filter((t) => !nextIds.has(t.id));
  const diff = (k: keyof PlannerData) => before[k] !== next[k];
  const dT = diff("tasks"), dP = diff("projects"), dH = diff("habits"), dD = diff("habitDailyStates");
  const dB = diff("projectProgressBlocks"), dE = diff("timeEntries"), dS = diff("scheduleTemplates"), dEv = diff("events"), dM = diff("aiMemories");
  const any = dT || dP || dH || dD || dB || dE || dS || dEv || dM;
  const keep = { b: dB || dP, t: dS, e: dEv, m: dM };
  const nb = any ? comparableData(before, keep) : undefined;
  const na = any ? comparableData(next, keep) : undefined;
  const nbTasks = nb && new Map(nb.tasks.map((t) => [t.id, t]));
  const naTasks = na && new Map(na.tasks.map((t) => [t.id, t]));

  const changes = next.tasks.flatMap((task): TaskChange[] => {
    const orig = prevTasks.get(task.id);
    if (!orig) return [];
    const no = nbTasks?.get(task.id), nc = naTasks?.get(task.id);
    if (orig === task && (!no || !nc || sameRow(no, nc))) return [];
    const byKey = new Map((orig === task ? [] : changedFields(orig, task)).map((f) => [f.key, f]));
    if (no && nc) {
      for (const k of new Set([...Object.keys(no), ...Object.keys(nc)]) as Set<keyof Task>) {
        if (k !== "updatedAt" && k !== "order" && !byKey.has(k) && !same(no[k], nc[k])) {
          byKey.set(k, { key: k, before: orig[k], after: task[k] });
        }
      }
      for (const f of byKey.values()) f.savedAfter = nc[f.key];
    }
    return byKey.size ? [{ id: task.id, title: task.title, fields: [...byKey.values()], previousSlot: [orig.scheduledDate, orig.scheduledStart, orig.scheduledEnd] }] : [];
  });

  const savedAdded = new Map<string, Task>();
  if (naTasks) for (const t of added) { const s = naTasks.get(t.id); if (s) savedAdded.set(t.id, s); }

  const undo: TaskUndo = {
    added, removed, changes, savedAdded,
    ...(removed.length ? { removedIndexes: before.tasks.flatMap((t, i) => nextIds.has(t.id) ? [] : [i]) } : {}),
  };
  if (nb && na) {
    const specs: Array<[UndoRowKey, keyof PlannerData, boolean, boolean?]> = [
      ["projects", "projects", dP || dT, true],
      ["habits", "habits", dH || dP],
      ["habitDays", "habitDailyStates", dD || dH || dT],
      ["timeEntries", "timeEntries", dE || dT || dP],
      ["projectProgressBlocks", "projectProgressBlocks", dB],
      ["scheduleTemplates", "scheduleTemplates", dS],
      ["events", "events", dEv],
      ["aiMemories", "aiMemories", dM],
    ];
    for (const [uk, dk, active, skipOrd] of specs) {
      if (!active) continue;
      const rows = captureRows(
        before[dk] as UndoRow[], next[dk] as UndoRow[], nb[dk] as UndoRow[], na[dk] as UndoRow[],
        (uk === "habitDays" ? habitDayId : rowId) as (v: UndoRow) => string, skipOrd,
      );
      if (rows.length) (undo as Record<string, unknown>)[uk] = rows;
    }
  }
  return undo;
}

export function matchesAddedTask(undo: TaskUndo, original: Task, current: Task) {
  const saved = undo.savedAdded.get(original.id);
  return !changedFields(original, current).length || (saved && !changedFields(saved, current).length);
}

/** Keep automatic enrichment with the creation or edit it belongs to, provided no later edit intervened. */
export function refreshTaskCreationUndo(undo: TaskUndo, current: Task, updated: Task, next: PlannerData): TaskUndo {
  const original = undo.added.find((t) => t.id === current.id);
  if (original) {
    if (!matchesAddedTask(undo, original, current)) return undo;
    const saved = comparableData(next).tasks.find((t) => t.id === updated.id);
    const savedAdded = new Map(undo.savedAdded);
    if (saved) savedAdded.set(updated.id, saved); else savedAdded.delete(updated.id);
    // Preserve the originally displayed estimate in `undo.added` so activity history never contradicts the creation toast.
    return { ...undo, savedAdded };
  }
  const change = undo.changes.find((c) => c.id === current.id);
  if (!change || !change.fields.every((f) => same(current[f.key], f.after) || ("savedAfter" in f && same(current[f.key], f.savedAfter)))) return undo;
  const enriched = changedFields(current, updated);
  if (!enriched.length) return undo;
  const saved = comparableData(next).tasks.find((t) => t.id === updated.id);
  const byKey = new Map(change.fields.map((f) => [f.key, f]));
  for (const f of enriched) {
    const prev = byKey.get(f.key);
    byKey.set(f.key, { key: f.key, before: prev ? prev.before : f.before, after: f.after, ...(saved ? { savedAfter: saved[f.key] } : {}) });
  }
  return { ...undo, changes: undo.changes.map((c) => c === change ? { ...c, fields: [...byKey.values()] } : c) };
}
