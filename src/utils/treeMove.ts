import type { PlannerData, Project, Subtask, Task } from "../types";
import {
  addSubtaskToTree,
  byOrder,
  canMoveTreeNode,
  findSubtaskInTree,
  locateSubtask,
  normalizeTreeOrder,
  removeSubtaskFromTree,
  targetIsRoot,
  type TreeDragNode,
  type TreeDropTarget,
  UNASSIGNED_PROJECT,
} from "./treeOrder";

export function reorderProjects(projects: Project[], activeId: string, targetId: string, after: boolean) {
  const next = [...projects].sort(byOrder);
  const active = next.find((item) => item.id === activeId);
  if (!active || activeId === targetId) return next;
  next.splice(next.findIndex((item) => item.id === activeId), 1);
  const targetIndex = next.findIndex((item) => item.id === targetId);
  next.splice(Math.max(0, targetIndex + (after ? 1 : 0)), 0, active);
  return next.map((item, index) => ({ ...item, order: index }));
}

export function reorderTasks(
  tasks: Task[],
  activeId: string,
  targetProjectId: string | undefined,
  targetId?: string,
  after = false,
) {
  const active = tasks.find((item) => item.id === activeId);
  if (!active) return tasks;
  const untouched = tasks.filter((item) => item.id !== activeId && item.projectId !== targetProjectId);
  const group = tasks
    .filter((item) => item.id !== activeId && item.projectId === targetProjectId)
    .sort(byOrder);
  const targetIndex = targetId ? group.findIndex((item) => item.id === targetId) : group.length;
  group.splice(targetIndex < 0 ? group.length : targetIndex + (after ? 1 : 0), 0, {
    ...active,
    projectId: targetProjectId,
  });
  return [...untouched, ...group.map((item, index) => ({ ...item, order: index }))];
}

export function insertSubtaskRelativeInTree(
  subtasks: Subtask[],
  newItem: Subtask,
  targetId: string,
  after: boolean,
): Subtask[] {
  const targetIndex = subtasks.findIndex((item) => item.id === targetId);
  if (targetIndex >= 0) {
    const next = [...subtasks];
    next.splice(targetIndex + (after ? 1 : 0), 0, newItem);
    return next.map((item, index) => ({ ...item, order: index }));
  }
  for (let index = 0; index < subtasks.length; index += 1) {
    const children = subtasks[index].subtasks;
    if (!children?.length) continue;
    const moved = insertSubtaskRelativeInTree(children, newItem, targetId, after);
    if (moved !== children) {
      const next = [...subtasks];
      next[index] = { ...next[index], subtasks: moved };
      return next;
    }
  }
  return subtasks;
}

export function moveSubtaskInsideTree(
  subtasks: Subtask[],
  activeId: string,
  targetId: string,
  order?: number,
): Subtask[] {
  const active = findSubtaskInTree(subtasks, activeId);
  const target = findSubtaskInTree(subtasks, targetId);
  if (
    !active ||
    !target ||
    activeId === targetId ||
    findSubtaskInTree(active.subtasks || [], targetId)
  ) {
    return subtasks;
  }
  return addSubtaskToTree(
    removeSubtaskFromTree(subtasks, activeId),
    { ...active, order },
    targetId,
  );
}

export function moveSubtaskRelativeInTree(
  subtasks: Subtask[],
  activeId: string,
  targetId: string,
  after: boolean,
): Subtask[] {
  const active = findSubtaskInTree(subtasks, activeId);
  const target = findSubtaskInTree(subtasks, targetId);
  if (
    !active ||
    !target ||
    activeId === targetId ||
    findSubtaskInTree(active.subtasks || [], targetId)
  ) {
    return subtasks;
  }
  return insertSubtaskRelativeInTree(
    removeSubtaskFromTree(subtasks, activeId),
    active,
    targetId,
    after,
  );
}

function restoreStamp(data: PlannerData, id: string, now: string): string {
  const deleted = Date.parse(data.sync?.deleted?.["tasks:" + id] || "");
  const stamp = Date.parse(now);
  return Number.isFinite(deleted) && deleted >= stamp ? new Date(deleted + 1).toISOString() : now;
}

function toIndependentTask(sub: Subtask, owner: Task, projectId: string | undefined, data: PlannerData, now: string): Task {
  const saved = sub.treeTaskSnapshot;
  const completed = Boolean(sub.completed || sub.done);
  return {
    dueDate: "", category: owner.category, priority: null, notes: "", goalId: "",
    ...saved,
    id: sub.id, title: sub.title, completed,
    workflowStatus: completed ? "done" : saved?.workflowStatus === "done" ? "backlog" : saved?.workflowStatus,
    completedAt: completed ? saved?.completedAt : undefined,
    projectId, order: Number.MAX_SAFE_INTEGER, subtasks: sub.subtasks || [],
    timelineRecords: [], createdAt: sub.createdAt, updatedAt: restoreStamp(data, sub.id, now),
  };
}

function finishTreeMove(data: PlannerData, projects: Project[], tasks: Task[], now: string): PlannerData {
  const next = normalizeTreeOrder({ ...data, projects, tasks });
  const oldTasks = new Map(data.tasks.map(task => [task.id, task]));
  const oldProjects = new Map(data.projects.map(project => [project.id, project]));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  next.tasks = next.tasks.map(task => same(task, oldTasks.get(task.id)) ? oldTasks.get(task.id)! : {
    ...task, updatedAt: restoreStamp(data, task.id, now),
  });
  next.projects = next.projects.map(project => same(project, oldProjects.get(project.id)) ? oldProjects.get(project.id)! : { ...project, updatedAt: now });
  if (next.tasks.length === data.tasks.length && next.projects.length === data.projects.length
    && next.tasks.every((task, i) => task === data.tasks[i])
    && next.projects.every((project, i) => project === data.projects[i])) return data;
  return next;
}

/** Atomic move: validate before detaching, retain identities and whole subtrees. */
export function moveTreeNode(data: PlannerData, source: TreeDragNode, target: TreeDropTarget, now = new Date().toISOString()): PlannerData {
  if (!canMoveTreeNode(data, source, target)) return data;
  if (source.kind === "project") {
    return finishTreeMove(data, reorderProjects(data.projects, source.id, target.id, target.position === "after"), data.tasks, now);
  }
  const root = targetIsRoot(target);
  const targetTask = target.kind === "task" ? data.tasks.find(task => task.id === target.id) : undefined;
  const targetSub = target.kind === "subtask" ? locateSubtask(data.tasks, target.id) : undefined;
  const projectId = target.kind === "project" ? (target.id === UNASSIGNED_PROJECT ? undefined : target.id) : targetTask?.projectId;
  if (source.kind === "task" && root) {
    return finishTreeMove(data, data.projects, reorderTasks(data.tasks, source.id, projectId, targetTask?.id, target.position === "after"), now);
  }
  const sourceTask = source.kind === "task" ? data.tasks.find(task => task.id === source.id) : undefined;
  const sourceSub = source.kind === "subtask" ? locateSubtask(data.tasks, source.id) : undefined;
  let moving: Subtask;
  let tasks: Task[];
  if (sourceTask) {
    const { subtasks, ...treeTaskSnapshot } = sourceTask;
    moving = { id: sourceTask.id, title: sourceTask.title, completed: sourceTask.completed,
      done: sourceTask.completed, createdAt: sourceTask.createdAt, subtasks, treeTaskSnapshot };
    tasks = data.tasks.filter(task => task.id !== sourceTask.id);
  } else if (sourceSub) {
    moving = sourceSub.item;
    tasks = data.tasks.map(task => task.id === sourceSub.owner.id
      ? { ...task, subtasks: removeSubtaskFromTree(task.subtasks || [], moving.id) } : task);
    if (root) {
      const restored = toIndependentTask(moving, sourceSub.owner, projectId, data, now);
      return finishTreeMove(data, data.projects, reorderTasks([...tasks, restored], restored.id, projectId, targetTask?.id, target.position === "after"), now);
    }
  } else return data;
  const ownerId = targetTask?.id || targetSub?.owner.id;
  if (!ownerId) return data;
  const owner = tasks.find(task => task.id === ownerId);
  if (!owner) return data;
  const children = owner.subtasks || [];
  const nextChildren = target.kind === "subtask" && target.position !== "inside"
    ? insertSubtaskRelativeInTree(children, moving, target.id, target.position === "after")
    : addSubtaskToTree(children, { ...moving, order: Number.MAX_SAFE_INTEGER }, target.kind === "subtask" ? target.id : undefined);
  if (!findSubtaskInTree(nextChildren, moving.id)) return data;
  return finishTreeMove(data, data.projects, tasks.map(task => task.id === ownerId ? { ...task, subtasks: nextChildren } : task), now);
}
