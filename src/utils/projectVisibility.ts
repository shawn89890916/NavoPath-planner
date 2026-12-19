import type { Project, Task } from "../types";

export function archivedProjectIds(projects: readonly Project[]): Set<string> {
  return new Set(projects.filter(project => project.archivedAt).map(project => project.id));
}

/** Missing projects remain recoverable through the unassigned list. */
export function isArchivedProjectTask(task: Pick<Task, "projectId">, archivedIds: ReadonlySet<string>): boolean {
  return Boolean(task.projectId && archivedIds.has(task.projectId));
}
