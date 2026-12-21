import type { PlannerData, Task } from "../types";

export type AiImportChangeSet = {
  previousTasks: Task[];
  addedTaskIds: string[];
  addedEventIds?: string[];
  operationId?: string;
};

/** Restore one accepted AI batch, retaining unrelated work. Persistence belongs to the caller. */
export function undoAiImportData(data: PlannerData, commit: AiImportChangeSet, now = new Date().toISOString()): PlannerData {
  const nowMs = Date.parse(now) || 0;
  const previousById = new Map(commit.previousTasks.map((task) => [task.id, task]));
  return {
    ...data,
    tasks: data.tasks.filter((task) => !commit.addedTaskIds.includes(task.id)).map((task) => {
      const previous = previousById.get(task.id);
      if (!previous) return task;
      const prior = Math.max(Date.parse(task.updatedAt || "") || 0, Date.parse(previous.updatedAt || "") || 0);
      const updatedAt = prior >= nowMs ? new Date(prior + 1).toISOString() : now;
      return { ...previous, updatedAt };
    }),
    ...(commit.addedEventIds?.length ? { events: data.events.filter((event) => !commit.addedEventIds?.includes(event.id)) } : {}),
  };
}
