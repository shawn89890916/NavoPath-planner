import type { PlannerData, TimelineRecord } from "../types";
import { uid } from "./ids";
import { hasRecurrenceOccurrenceOnDate } from "./recurrence";
import { calculateTimelineRecordEnd } from "./timelineRecords";
import { taskDuration } from "../WorkspacePresentation";

export type OccurrenceOutcome = "unfinished-return" | "unfinished-stay" | "skipped-return" | "skipped-stay";
export type OccurrenceOutcomeBuilder = (current: PlannerData) => { data: PlannerData; recordId: string } | undefined;

export function applyRecurringOccurrenceOutcome(
  current: PlannerData, taskId: string, occurrence: { scheduledDate: string; scheduledStart: string },
  outcome: OccurrenceOutcome, today: string, now: string,
): ReturnType<OccurrenceOutcomeBuilder> {
  const task = current.tasks.find(item => item.id === taskId);
  if (!task || outcome === "unfinished-stay" || !hasRecurrenceOccurrenceOnDate(task, occurrence.scheduledDate)
    || task.timelineRecords?.some(record => record.scheduledDate === occurrence.scheduledDate)) return;
  const status = outcome.startsWith("skipped") ? "skipped" : "returned_unfinished";
  const record: TimelineRecord = {
    id: `${task.id}_occ_${status}_${Date.now().toString(36)}`, taskId: task.id,
    scheduledDate: occurrence.scheduledDate, scheduledStart: occurrence.scheduledStart,
    ...calculateTimelineRecordEnd(occurrence.scheduledDate, occurrence.scheduledStart, task.recurrence?.durationMinutes || taskDuration(task)),
    executionStatus: status, createdAt: now,
  };
  const tasks = current.tasks.map(item => item.id === taskId
    ? { ...item, timelineRecords: [...(item.timelineRecords || []), record], updatedAt: now } : item);
  if (outcome.endsWith("return")) {
    tasks.push({ ...task, id: uid("task"), recurrence: undefined, completed: false, completedAt: undefined,
      plannedForDate: today, executionLane: "candidate", dueDate: occurrence.scheduledDate,
      scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: undefined,
      timelineRecords: [], parentTaskId: task.id, createdAt: now, updatedAt: now });
  }
  return { data: { ...current, tasks }, recordId: record.id };
}
