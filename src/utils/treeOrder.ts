import type { PlannerData, Subtask, Task } from "../types";

export const byOrder = <T extends { order?: number; createdAt?: string }>(a: T, b: T) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
  String(a.createdAt || "").localeCompare(String(b.createdAt || ""));

export function normalizeTreeOrder(data: PlannerData): PlannerData {
  const projects = [...data.projects].sort(byOrder).map((project, index) => ({ ...project, order: index }));
  const projectOrder = new Map(projects.map((project) => [project.id, project.order || 0]));
  const tasks = [...data.tasks]
    .map((task) => ({
      ...task,
      subtasks: task.subtasks ? normalizeTreeSubtaskOrder(task.subtasks) : [],
    }))
    .sort(
      (a, b) =>
        (projectOrder.get(a.projectId || "") ?? Number.MAX_SAFE_INTEGER) -
          (projectOrder.get(b.projectId || "") ?? Number.MAX_SAFE_INTEGER) || byOrder(a, b),
    );
  const grouped = new Map<string, Task[]>();
  tasks.forEach((task) => {
    const key = task.projectId || "";
    grouped.set(key, [...(grouped.get(key) || []), task]);
  });
  return {
    ...data,
    projects,
    tasks: tasks.map((task) => ({
      ...task,
      order: (grouped.get(task.projectId || "") || []).findIndex((item) => item.id === task.id),
    })),
  };
}

export function normalizeTreeSubtaskOrder(subtasks: Subtask[]): Subtask[] {
  return [...subtasks].sort(byOrder).map((item, index) => ({
    ...item,
    order: index,
    subtasks: item.subtasks ? normalizeTreeSubtaskOrder(item.subtasks) : undefined,
  }));
}

export function findSubtaskInTree(subtasks: Subtask[], id: string): Subtask | undefined {
  for (const item of subtasks) {
    if (item.id === id) return item;
    if (item.subtasks?.length) {
      const found = findSubtaskInTree(item.subtasks, id);
      if (found) return found;
    }
  }
  return undefined;
}

export function removeSubtaskFromTree(subtasks: Subtask[], id: string): Subtask[] {
  return subtasks
    .filter((item) => item.id !== id)
    .map((item) => ({
      ...item,
      subtasks: item.subtasks ? removeSubtaskFromTree(item.subtasks, id) : undefined,
    }));
}

export function addSubtaskToTree(
  subtasks: Subtask[],
  newItem: Subtask,
  parentId?: string,
): Subtask[] {
  if (!parentId) return [...subtasks, newItem];
  return subtasks.map((item) => {
    if (item.id === parentId) {
      return { ...item, subtasks: [...(item.subtasks || []), newItem] };
    }
    if (item.subtasks?.length) {
      return { ...item, subtasks: addSubtaskToTree(item.subtasks, newItem, parentId) };
    }
    return item;
  });
}

export function countSubtasks(subtasks: Subtask[] | undefined): number {
  if (!subtasks?.length) return 0;
  let count = 0;
  for (const item of subtasks) {
    count += 1 + countSubtasks(item.subtasks);
  }
  return count;
}

export function countDoneSubtasks(subtasks: Subtask[] | undefined): number {
  if (!subtasks?.length) return 0;
  let count = 0;
  for (const item of subtasks) {
    if (item.completed || item.done) count += 1;
    count += countDoneSubtasks(item.subtasks);
  }
  return count;
}

export function toggleSubtaskInTree(subtasks: Subtask[], id: string): Subtask[] {
  return subtasks.map((item) => {
    if (item.id === id) {
      const nextDone = !(item.completed || item.done);
      return { ...item, completed: nextDone, done: nextDone };
    }
    return item.subtasks
      ? { ...item, subtasks: toggleSubtaskInTree(item.subtasks, id) }
      : item;
  });
}

export type TreeDragNode = { kind: "project" | "task" | "subtask"; id: string };
export type TreeDropTarget = TreeDragNode & { position: "before" | "inside" | "after" };

export const UNASSIGNED_PROJECT = "__unassigned__";
const MAX_TREE_DEPTH = 64;

export function locateSubtask(tasks: Task[], id: string) {
  for (const owner of tasks) {
    const walk = (items: Subtask[], depth: number): { item: Subtask; depth: number } | undefined => {
      for (const item of items) {
        if (item.id === id) return { item, depth };
        const nested = walk(item.subtasks || [], depth + 1);
        if (nested) return nested;
      }
      return undefined;
    };
    const found = walk(owner.subtasks || [], 1);
    if (found) return { ...found, owner };
  }
  return undefined;
}

function subtreeDepth(items: Subtask[]): number {
  return items.reduce((depth, item) => Math.max(depth, 1 + subtreeDepth(item.subtasks || [])), 0);
}

function hasLinkedSubtask(items: Subtask[], taskId?: string): boolean {
  return items.some(item => (taskId ? item.plannedTaskId === taskId : Boolean(item.plannedTaskId))
    || hasLinkedSubtask(item.subtasks || [], taskId));
}

function taskCanBecomeSubtask(data: PlannerData, task: Task): boolean {
  // Embedded subtasks do not own execution records. Never silently remove an
  // active, recurring, externally backed or independently referenced task.
  return !task.fixedCourse && !task.caldav && !task.recurrence && !task.parentTaskId
    && !task.plannedForDate && !task.executionLane && !task.scheduledDate
    && !task.scheduledStart && !task.scheduledEnd && !task.executionStatus
    && !task.timelineRecords?.length
    && !data.timeEntries?.some(entry => entry.taskId === task.id)
    && !data.tasks.some(other => other.parentTaskId === task.id || hasLinkedSubtask(other.subtasks || [], task.id))
    && !hasLinkedSubtask(task.subtasks || []);
}

export function targetIsRoot(target: TreeDropTarget): boolean {
  return target.kind === "project" || (target.kind === "task" && target.position !== "inside");
}

export function treeDropPosition(source: TreeDragNode["kind"], target: TreeDragNode["kind"], offset: number, height: number): TreeDropTarget["position"] | null {
  if (source === "project") return target === "project" ? (offset < height / 2 ? "before" : "after") : null;
  if (target === "project") return "inside";
  const edge = Math.min(Math.max(height, 1) * 0.25, 12);
  return offset < edge ? "before" : offset > height - edge ? "after" : "inside";
}

export function canMoveTreeNode(data: PlannerData, source: TreeDragNode, target: TreeDropTarget): boolean {
  if (!source.id || !target.id || source.id === target.id) return false;
  if (source.kind === "project") {
    return target.kind === "project" && target.position !== "inside"
      && data.projects.some(p => p.id === source.id) && data.projects.some(p => p.id === target.id);
  }
  const task = source.kind === "task" ? data.tasks.find(item => item.id === source.id) : undefined;
  const sub = source.kind === "subtask" ? locateSubtask(data.tasks, source.id) : undefined;
  if (!task && !sub) return false;
  const targetTask = target.kind === "task" ? data.tasks.find(item => item.id === target.id) : undefined;
  const targetSub = target.kind === "subtask" ? locateSubtask(data.tasks, target.id) : undefined;
  if (target.kind === "task" && !targetTask || target.kind === "subtask" && !targetSub) return false;
  if (target.kind === "project" && (target.position !== "inside"
    || (target.id !== UNASSIGNED_PROJECT && !data.projects.some(p => p.id === target.id)))) return false;
  const root = targetIsRoot(target);
  const targetOwner = targetTask || targetSub?.owner;
  const children = task?.subtasks || sub?.item.subtasks || [];
  if (findSubtaskInTree(children, target.id)) return false;
  if (task && !root && (targetOwner?.id === task.id || !taskCanBecomeSubtask(data, task))) return false;
  if (sub && (root || targetOwner?.id !== sub.owner.id)
    && (sub.item.plannedTaskId || hasLinkedSubtask(children))) return false;
  if (root && sub && data.tasks.some(item => item.id === sub.item.id)) return false;
  if (!root) {
    const depth = targetSub ? targetSub.depth + (target.position === "inside" ? 1 : 0) : 1;
    if (depth + subtreeDepth(children) > MAX_TREE_DEPTH) return false;
  }
  return true;
}

export {
  insertSubtaskRelativeInTree,
  moveSubtaskInsideTree,
  moveSubtaskRelativeInTree,
  moveTreeNode,
  reorderProjects,
  reorderTasks,
} from "./treeMove";
