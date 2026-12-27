import type { SavedTaskFilter, Task } from "../types";
import { taskIntent, intentDate } from "./dailyIntent";
import { hasManualOverdueDate, hasPendingReservation } from "./overdueTasks";
import { addDays, hasRecurrenceOccurrenceOnDate } from "./recurrence";

export const scopes = ["all", "today", "tomorrow", "later", "due7d", "overdue"] as const;
export const priorities = ["high", "medium", "low"] as const;

export function matchesSavedTaskFilter(task: Task, filter: SavedTaskFilter, today: string, tomorrow: string, now: number) {
  const { dateScope, projectIds, priorities, maxMinutes, includeScheduled } = filter;
  if (projectIds?.length && (!task.projectId || !projectIds.includes(task.projectId))) return false;
  if (priorities?.length && (!task.priority || !priorities.includes(task.priority))) return false;
  if (maxMinutes && Math.round((task.estimatedHours || 0.5) * 60) > maxMinutes) return false;
  if (!includeScheduled && (hasPendingReservation(task, today, now) || hasRecurrenceOccurrenceOnDate(task, today))) return false;
  if (dateScope === "overdue") return !task.completed && hasManualOverdueDate(task, today);
  if (dateScope === "due7d") return task.dueDateSource !== "automatic" && task.dueDate >= today && task.dueDate < addDays(today, 7);
  return dateScope === "all" || taskIntent(task, today, tomorrow) === dateScope;
}

export function defaultsForSavedTaskFilter({ dateScope, projectIds, priorities }: SavedTaskFilter, today: string) {
  return {
    plannedForDate: dateScope === "today" || dateScope === "tomorrow" ? intentDate(dateScope, today) : undefined,
    projectId: projectIds?.length === 1 ? projectIds[0] : undefined,
    priority: priorities?.length === 1 ? priorities[0] : undefined,
  };
}

export function normalizeSavedTaskFilters(raw: unknown): SavedTaskFilter[] {
  const result: SavedTaskFilter[] = [];
  if (!Array.isArray(raw)) return result;
  for (const item of raw) {
    if (!item || typeof item.id !== "string" || typeof item.name !== "string" || !scopes.includes(item.dateScope)) continue;
    const id = item.id.trim();
    const name = Array.from(item.name.trim()).slice(0, 40).join("");
    if (!id || !name || result.some(f => f.id === id)) continue;
    const filter: SavedTaskFilter = { id, name, dateScope: item.dateScope };
    if (Array.isArray(item.projectIds)) filter.projectIds = [...new Set<string>(item.projectIds.filter((p: unknown) => typeof p === "string" && p.trim()))];
    if (Array.isArray(item.priorities)) filter.priorities = priorities.filter(p => item.priorities.includes(p));
    if (Number.isInteger(item.maxMinutes) && item.maxMinutes > 0) filter.maxMinutes = item.maxMinutes;
    if (typeof item.includeScheduled === "boolean") filter.includeScheduled = item.includeScheduled;
    result.push(filter);
    if (result.length === 20) break;
  }
  return result;
}
