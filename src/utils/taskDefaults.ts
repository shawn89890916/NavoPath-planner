import type { NullablePriority } from "../types";

export const DEFAULT_TASK_PRIORITY: NullablePriority = null;

export function normalizeTaskPriority(value: unknown): NullablePriority {
  return value === "high" || value === "medium" || value === "low"
    ? value
    : DEFAULT_TASK_PRIORITY;
}
