import type { Language, PlannerData, Project } from "../types";
import type { TaskOperation } from "../components/TaskOperationHistory";
import { normalizeData } from "../browserFallback";
import { cleanProjectNextTasks } from "./projectPrototype";
import { captureTaskUndo, type TaskUndo } from "./taskUndo";
import { undoTaskChanges } from "./taskUndoRestore";
import { recentTaskOperations, updateSavedTaskOperations } from "./taskOperationHistory";
import { uid } from "./ids";
import { t } from "../i18n";

type ProjectChange = { id: string; before?: Project; after?: Project; savedAfter?: Project };
export type SyncBatchUndo = { pairId: string; projects: ProjectChange[] };
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v,i) => same(v,b[i]));
  const x = a as Record<string,unknown>, y = b as Record<string,unknown>;
  return [...new Set([...Object.keys(x),...Object.keys(y)])].every(key => same(x[key],y[key]));
}
function sameProject(a?: Project, b?: Project) {
  if (!a || !b) return a === b;
  const { updatedAt: _a, ...left } = a, { updatedAt: _b, ...right } = b;
  return same(left, right);
}
export function captureSyncBatch(before: PlannerData, after: PlannerData, pairId: string): { undo: TaskUndo; sync: SyncBatchUndo } {
  const cleanedAfter = cleanProjectNextTasks(after);
  const original = new Map(before.projects.map(p => [p.id,p]));
  const updated = new Map(cleanedAfter.projects.map(p => [p.id,p]));
  const normalized = new Map(normalizeData(cleanedAfter).projects.map(p => [p.id,p]));
  const projects = [...new Set([...original.keys(),...updated.keys()])].flatMap(id => {
    const prev = original.get(id), next = updated.get(id);
    return sameProject(prev,next) ? [] : [{ id, before: prev, after: next, savedAfter: normalized.get(id) }];
  });
  const captured = captureTaskUndo(before,{ ...cleanedAfter, projects: before.projects });
  const { projects: _ignoredProjects, ...undo } = captured;
  return { undo, sync: { pairId, projects } };
}
export function undoSyncBatch(data: PlannerData, undo: TaskUndo, sync: SyncBatchUndo, now: string): PlannerData | null {
  const byId = new Map(data.projects.map(p => [p.id,p]));
  for (const change of sync.projects) {
    const current = byId.get(change.id);
    if (!sameProject(current,change.after) && !(change.savedAfter && sameProject(current,change.savedAfter))) return null;
  }
  const removedProjects = new Set(sync.projects.filter(p => !p.before).map(p => p.id));
  const changed = new Map(sync.projects.map(p => [p.id,p]));
  const restored = (p: Project) => {
    const cutoff = Math.max(Date.parse(now), (Date.parse(data.sync?.deleted[`projects:${p.id}`] || "") || 0) + 1, (Date.parse(byId.get(p.id)?.updatedAt || "") || 0) + 1);
    return { ...p, updatedAt: new Date(cutoff).toISOString() };
  };
  const projects = data.projects.flatMap(p => {
    const change = changed.get(p.id);
    return change ? change.before ? [restored(change.before)] : [] : [p];
  });
  for (const change of sync.projects) if (change.before && !byId.has(change.id)) projects.push(restored(change.before));
  const projectDraft = { ...data, projects };
  const next = undoTaskChanges(projectDraft,undo,now);
  if (next === projectDraft) return null;
  if (next.tasks.some(t => t.projectId && removedProjects.has(t.projectId))) return null;
  return next;
}

export interface SyncBatchHost {
  getData(): PlannerData | null;
  getWorkspaceKey(): string;
  now(): Date;
  nextOperationAt(): string;
  lang: Language;
  productDemo: boolean;
  isLocked(): boolean;
  setLocked(locked: boolean): void;
  pausedPairs: Set<string>;
  getOperations(): TaskOperation[];
  setOperations(entries: TaskOperation[]): void;
  changeOperations(workspaceKey: string, update: (entries: TaskOperation[]) => TaskOperation[]): void;
  saveData(next: PlannerData, source: "sync" | "undo", operationId?: string, link?: { reversesOperationId: string }): Promise<void>;
  preserveViewport(): void;
  confirm(message: string): Promise<boolean | null>;
  showToast(message: string): void;
  showUndoToast(message: string, label: string, onUndo: () => void): void;
  undoOperation(operation: TaskOperation): void;
  pauseRemote?(pairId: string): Promise<{ status: string; pairId: string }>;
}

export async function runCommitSyncBatch(
  host: SyncBatchHost,
  pairId: string,
  before: Pick<PlannerData, "tasks" | "projects">,
  after: Pick<PlannerData, "tasks" | "projects">,
) {
  const current = host.getData();
  if (!current || host.isLocked() || host.pausedPairs.has(pairId) || current.tasks !== before.tasks || current.projects !== before.projects) {
    throw new Error("Sync paused or workspace changed. Retry.");
  }
  const next = { ...current, ...after };
  const { undo, sync } = captureSyncBatch(current, next, pairId);
  if (!(undo.added.length || undo.removed.length || undo.changes.length || sync.projects.length)) return;
  const workspaceKey = host.getWorkspaceKey();
  const operation: TaskOperation = {
    id: uid("operation"),
    workspaceKey,
    at: host.nextOperationAt(),
    kind: "sync",
    titles: [...undo.added, ...undo.removed, ...undo.changes].map(({ title }) => title),
    undo,
    sync,
  };
  // Persist the inverse before the mutation; failed history storage prevents untracked imports.
  if (!host.productDemo) {
    await updateSavedTaskOperations(workspaceKey, entries => [operation, ...entries.filter(entry => entry.id !== operation.id)], host.now().getTime());
  }
  try {
    const latest = host.getData();
    if (!latest || workspaceKey !== host.getWorkspaceKey() || host.isLocked() || host.pausedPairs.has(pairId) || latest.tasks !== before.tasks || latest.projects !== before.projects) {
      throw new Error("Sync paused or workspace changed. Retry.");
    }
    await host.saveData({ ...latest, ...after }, "sync", operation.id);
  } catch (error) {
    if (!host.productDemo) {
      await updateSavedTaskOperations(workspaceKey, entries => entries.filter(entry => entry.id !== operation.id), host.now().getTime());
    }
    throw error;
  }
  if (workspaceKey === host.getWorkspaceKey()) {
    host.setOperations(recentTaskOperations([operation, ...host.getOperations().filter(entry => entry.id !== operation.id)], host.now().getTime()));
  }
  host.showUndoToast(
    host.lang === "zh" ? "已同步 Super Productivity，可在活动历史撤销" : "Super Productivity synced · undo in Activity history",
    t(host.lang, "toast.undo"),
    () => host.undoOperation(operation),
  );
}

export async function runUndoSyncOperation(
  host: SyncBatchHost,
  operation: TaskOperation,
  isStillTarget: () => boolean,
) {
  if (!operation.sync || !isStillTarget() || host.isLocked() || operation.workspaceKey !== host.getWorkspaceKey()) return;
  const sync = operation.sync, workspaceKey = operation.workspaceKey, zh = host.lang === "zh";
  const current = host.getData();
  if (!current || !undoSyncBatch(current, operation.undo, sync, host.now().toISOString())) {
    host.showToast(zh ? "同步涉及的数据后来有改动，无法安全撤销。" : "Synced records have changed since this batch; undo is unsafe.");
    return;
  }
  if (!await host.confirm(zh ? "撤销本次同步对 NavoPath 的更改？将先暂停双向同步，保留 SP 原始数据。之后需重新配对。" : "Undo this batch in NavoPath? Sync will pause first, preserving SP data. Pair again to resume.")) return;
  host.setLocked(true);
  try {
    if (!host.pauseRemote) throw new Error("Cloud sync API unavailable");
    const result = await host.pauseRemote(sync.pairId);
    if (result.status !== "paused" || result.pairId !== sync.pairId) throw new Error("Sync pause was not confirmed");
    host.pausedPairs.add(sync.pairId);
    const latest = host.getData();
    if (!latest || workspaceKey !== host.getWorkspaceKey()) throw new Error("Workspace changed");
    if (!isStillTarget()) throw new Error(zh ? "同步已暂停，但已记录更新的操作，未撤销。" : "Sync paused, but a newer activity was recorded. Nothing was undone.");
    const restored = undoSyncBatch(latest, operation.undo, sync, host.now().toISOString());
    if (!restored) throw new Error(zh ? "同步已暂停，但相关数据有后续修改，未撤销。" : "Sync paused, but later edits prevent undo.");
    host.preserveViewport();
    await host.saveData(restored, "undo", undefined, { reversesOperationId: operation.id });
    host.changeOperations(workspaceKey, entries => entries.map(entry => entry.id === operation.id ? { ...entry, undone: true } : entry));
    host.showToast(zh ? "已撤销本次同步；连接已暂停" : "Sync batch undone; connection paused");
  } catch (error) {
    host.showToast(error instanceof Error ? error.message : String(error));
  } finally {
    host.setLocked(false);
  }
}
