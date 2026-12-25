import type { Task, TimelineRecord } from "../types";
import type { TimelineBackgroundSlice } from "./courseBackground";
import { addIsoDays } from "./monthWindow";
import { calculateTimelineRecordEnd, rescheduleTimelineRecord } from "./timelineRecords";
import { canMoveRecurringOccurrence, hasRecurrenceOccurrenceOnDate, hasRecurringRule } from "./recurrence";

export type MonthDisplayItem = Task | TimelineBackgroundSlice;

export function isMonthCourseBackground(item: MonthDisplayItem): item is TimelineBackgroundSlice {
  return "kind" in item && item.kind === "course";
}

/** Use the same expanded schedules as the timeline; exclude unscheduled candidate tasks. */
export function buildMonthTaskBuckets(tasks: Task[], schedules: Task[], dates: Set<string>, backgrounds: TimelineBackgroundSlice[] = []) {
  const buckets = new Map<string, MonthDisplayItem[]>();
  const legacyAllDay = tasks.filter((task) => task.executionStatus !== "cancelled"
    && task.executionLane !== "candidate"
    && Boolean(task.scheduledDate)
    && !task.scheduledStart
    && !task.scheduledEnd
    && !task.timelineRecords?.length);
  for (const task of [...schedules, ...legacyAllDay]) {
    const date = task.scheduledDate;
    if (!date || !dates.has(date) || task.executionStatus === "cancelled") continue;
    const bucket = buckets.get(date) || [];
    if (bucket.some((item) => item.id === task.id)) continue;
    bucket.push(task);
    buckets.set(date, bucket);
  }
  for (const background of backgrounds) {
    if (!dates.has(background.scheduledDate)) continue;
    const bucket = buckets.get(background.scheduledDate) || [];
    if (bucket.some(item => item.id === background.id)) continue;
    bucket.push(background);
    buckets.set(background.scheduledDate, bucket);
  }
  for (const bucket of buckets.values()) bucket.sort((a, b) => {
    const aTimed = Boolean(a.scheduledStart);
    const bTimed = Boolean(b.scheduledStart);
    if (aTimed !== bTimed) return Number(aTimed) - Number(bTimed);
    const timeCmp = (a.scheduledStart || "").localeCompare(b.scheduledStart || "");
    if (timeCmp !== 0) return timeCmp;
    const aCourse = isMonthCourseBackground(a);
    const bCourse = isMonthCourseBackground(b);
    return Number(!aCourse && (a as Task).completed) - Number(!bCourse && (b as Task).completed)
      || (aCourse ? 0 : (a as Task).order || 0) - (bCourse ? 0 : (b as Task).order || 0);
  });
  return buckets;
}

/** Move only the selected execution; other records and the task's deadline stay intact. */
export function moveMonthTask(task: Task, display: Task, date: string, recordId: string, now: string): Task {
  const sourceDate = display.scheduledDate || display.plannedForDate || display.dueDate;
  if (sourceDate === date && display.scheduledDate) return task;
  const record = task.timelineRecords?.find((item) => item.id === recordId);
  const dayOffset = record ? Math.round((Date.parse(`${record.scheduledDate}T00:00:00Z`) - Date.parse(`${sourceDate}T00:00:00Z`)) / 86_400_000) : 0;
  const targetDate = addIsoDays(date, dayOffset);
  if (hasRecurringRule(task) && !canMoveRecurringOccurrence(task, targetDate, record?.id)) return task;
  if (record) {
    const moved = record.scheduledStart
      ? rescheduleTimelineRecord(record, targetDate, record.scheduledStart)
      : { ...record, scheduledDate: targetDate, scheduledEndDate: undefined };
    const records = task.timelineRecords!.map((item) => item.id === record.id ? moved : item);
    if (targetDate !== record.scheduledDate && hasRecurrenceOccurrenceOnDate(task, record.scheduledDate)
      && !records.some(item => item.scheduledDate === record.scheduledDate)) {
      const start = task.recurrence!.startTime!;
      records.push({ id: `${record.id}_cancelled_${now}`, taskId: task.id, scheduledDate: record.scheduledDate,
        scheduledStart: start, ...calculateTimelineRecordEnd(record.scheduledDate, start, task.recurrence!.durationMinutes || 30),
        executionStatus: "cancelled", createdAt: now });
    }
    return { ...task, updatedAt: now,
      plannedForDate: task.plannedForDate === sourceDate ? date : task.plannedForDate,
      timelineRecords: records };
  }
  if (task.recurrence?.startTime && display.id !== task.id && display.scheduledDate) {
    const start = display.scheduledStart || task.recurrence.startTime;
    const duration = task.recurrence.durationMinutes || Math.round((task.estimatedHours || 0.5) * 60);
    const exception: TimelineRecord = { id: `${display.id}_cancelled`, taskId: task.id,
      scheduledDate: display.scheduledDate, scheduledStart: start,
      ...calculateTimelineRecordEnd(display.scheduledDate, start, duration), executionStatus: "cancelled", createdAt: now };
    return { ...task, updatedAt: now, timelineRecords: [...(task.timelineRecords || []), exception,
      { ...rescheduleTimelineRecord(exception, date, start, duration), id: `${display.id}_moved_${now}`, executionStatus: "scheduled" }] };
  }
  if (task.timelineRecords?.length) {
    return { ...task, updatedAt: now, plannedForDate: date, executionLane: undefined,
      timelineRecords: [...task.timelineRecords, { id: `${task.id}_month_${now}`, taskId: task.id,
        scheduledDate: date, scheduledStart: "", scheduledEnd: "", createdAt: now,
        executionStatus: task.completed ? "completed" : "scheduled" }] };
  }
  return { ...task, updatedAt: now, plannedForDate: date, scheduledDate: date, executionLane: undefined };
}
