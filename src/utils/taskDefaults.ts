import type { Language, NullablePriority } from "../types";

export const DEFAULT_TASK_PRIORITY: NullablePriority = null;

export function normalizeTaskPriority(value: unknown): NullablePriority {
  return value === "high" || value === "medium" || value === "low"
    ? value
    : DEFAULT_TASK_PRIORITY;
}

export function subtaskDisplayTitle(title: string | undefined | null, lang: Language): string {
  const trimmed = (title || "").trim();
  return trimmed || (lang === "zh" ? "未命名子任务" : "Untitled subtask");
}
