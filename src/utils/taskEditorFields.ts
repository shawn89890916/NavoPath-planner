import type { Task, ExecutionLane } from "../types";
import { isRecurringScheduledTask } from "./recurrence";

export function getExecutionLane(task: Task): ExecutionLane | undefined {
  if (task.executionLane) return task.executionLane;
  const hasScheduledRecord = (task.timelineRecords || []).some((record) => record.executionStatus === "scheduled");
  if (
    !task.plannedForDate ||
    hasScheduledRecord ||
    Boolean(task.scheduledDate) ||
    Boolean(task.scheduledStart) ||
    isRecurringScheduledTask(task)
  )
    return undefined;
  return "candidate";
}

export function validIsoDate(value: unknown) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
  );
}
import { SLOT_MINUTES } from "./presentationMinutes";

export function validTime(value: unknown) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) && Number(value.slice(3)) % SLOT_MINUTES === 0;
}
