import type { PlannerData, Project, ProjectPhase, Task } from "../types";

export const PROJECT_PHASES = ["not-started", "active", "paused"] as const;
export const PROJECT_LINK_LIMIT = 8;

export const projectDisplayedPhase = (project: Project) => project.completed ? "done" : (project.phase || "not-started");

export function sanitizeProjectLink(input: unknown): string | undefined {
  if (typeof input !== "string" || input.trim().length > 2_048 || /[\u0000-\u001f\u007f]/.test(input)) return;
  try {
    const url = new URL(input.trim());
    if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password) return url.href;
  } catch { /* Do not create a link from an incomplete URL. */ }
}

export function normalizeProjectLinks(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return;
  const links = [...new Set(input.slice(0, PROJECT_LINK_LIMIT * 2).flatMap(input => sanitizeProjectLink(input) || []))].slice(0, PROJECT_LINK_LIMIT);
  return links.length ? links : undefined;
}

export function validProjectPhase(input: unknown): input is ProjectPhase {
  return PROJECT_PHASES.some(phase => input === phase);
}

export function projectTaskProgress(tasks: readonly Task[]) {
  const remaining = tasks.filter(task => !task.completed);
  return { remaining, completed: tasks.length - remaining.length, total: tasks.length };
}

/** Keep one pointer to a real unfinished task. Moving/removing a task clears only its old project's pointer. */
export function cleanProjectNextTasks(data: PlannerData, updatedAt?: string): PlannerData {
  const withNext = data.projects.filter(project => project.nextTaskId);
  if (!withNext.length) return data;
  const owners = new Map(data.tasks.filter(task => !task.completed).map(task => [task.id, task.projectId]));
  const invalid = new Set(withNext.filter(project => owners.get(project.nextTaskId!) !== project.id).map(project => project.id));
  if (!invalid.size) return data;
  return { ...data, projects: data.projects.map(project => invalid.has(project.id)
    ? { ...project, nextTaskId: undefined, updatedAt: updatedAt || project.updatedAt } : project) };
}
