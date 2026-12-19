import type { PlannerData, TimelineRecord } from "../types";
import { uid } from "./ids";
import { cloneTaskSubtasks } from "./cloneTaskSubtasks";
import { hasRecurrenceOccurrenceOnDate, matchesOccurrence } from "./recurrence";
import { calculateTimelineRecordEnd } from "./timelineRecords";
import { taskDuration } from "../WorkspacePresentation";

export type OccurrenceOutcome = "unfinished-return" | "unfinished-stay" | "skipped-return" | "skipped-stay";
export type OccurrenceOutcomeBuilder = (current: PlannerData) => { data: PlannerData; recordId: string } | undefined;

export function cancelOccurrence(
  current: PlannerData, taskId: string, occurrence: { scheduledDate: string; scheduledStart: string }, now: string,
): ReturnType<OccurrenceOutcomeBuilder> {
  const task = current.tasks.find(item => item.id === taskId);
  if (!task) return;
  const matches = (record: TimelineRecord) => matchesOccurrence(record, occurrence.scheduledDate, occurrence.scheduledStart);
  const records = task.timelineRecords || [];
  const cancelled: TimelineRecord = records.find(matches) || {
    id: `${task.id}_occ_cancelled_${Date.now().toString(36)}`, taskId,
    scheduledDate: occurrence.scheduledDate, scheduledStart: occurrence.scheduledStart,
    ...calculateTimelineRecordEnd(occurrence.scheduledDate, occurrence.scheduledStart, task.recurrence?.durationMinutes || taskDuration(task)),
    executionStatus: "cancelled", createdAt: now,
  };
  const timelineRecords = records.some(matches)
    ? records.map(record => matches(record) ? { ...record, executionStatus: "cancelled" as const } : record)
    : [...records, cancelled];
  return { data: { ...current, tasks: current.tasks.map(item => item.id === taskId ? { ...item, timelineRecords, updatedAt: now } : item) }, recordId: cancelled.id };
}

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
    tasks.push({
      id: uid("task"), title: task.title, category: task.category, priority: task.priority,
      notes: task.notes, goalId: task.goalId, projectId: task.projectId,
      importance: task.importance, urgency: task.urgency, estimatedHours: task.estimatedHours,
      engagement: task.engagement, subtasks: cloneTaskSubtasks(task.subtasks),
      completed: false, workflowStatus: "backlog", plannedForDate: today, executionLane: "candidate",
      dueDate: occurrence.scheduledDate, parentTaskId: task.id, timelineRecords: [],
      createdAt: now, updatedAt: now,
    });
  }
  return { data: { ...current, tasks }, recordId: record.id };
}
