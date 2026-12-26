import type { Task, TimelineRecord } from "../types";
import { recordEndDateTime } from "./timelineRecords";

export function hasManualOverdueDate(task: Task, today: string) {
  return Boolean(task.dueDate) && task.dueDate < today && task.dueDateSource !== "automatic";
}

// Only the shelf treats elapsed reservations as available again. Keep the
// actual schedule intact, including unstarted blocks and legacy overnight spans.
export function hasPendingReservation(task: Task, today: string, now: number) {
  const pending = (record: TimelineRecord) => record.executionStatus === "scheduled"
    && (record.scheduledDate >= today || recordEndDateTime(record).getTime() > now);
  if (task.timelineRecords?.length) return task.timelineRecords.some(pending);
  return Boolean(task.scheduledDate && pending({
    id: task.id, taskId: task.id, scheduledDate: task.scheduledDate,
    scheduledStart: task.scheduledStart || "", scheduledEnd: task.scheduledEnd || "",
    executionStatus: task.executionStatus || "scheduled", createdAt: task.createdAt,
  }));
}
