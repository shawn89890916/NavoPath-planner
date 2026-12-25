import type { CalendarEvent, Task } from "../types";
import { computeConflictLayout, scheduledDateTimesOverlap, type ConflictLayout } from "./conflictLayout";
import { expandTimedCalendarEvent } from "./calendarEventSlices";
import { enumerateRecurrenceDates } from "./recurrence";

/** Runtime-only timeline projection. Course events remain CalendarEvent records. */
export interface TimelineBackgroundSlice {
  kind: "course";
  id: string;
  sourceEventId: string;
  title: string;
  timetableColor?: string;
  scheduledDate: string;
  scheduledStart?: string;
  scheduledEnd?: string;
}

export function expandCourseBackgrounds(events: CalendarEvent[], visibleDates: Iterable<string>): TimelineBackgroundSlice[] {
  const dates = [...visibleDates];
  if (!dates.length) return [];
  const expanded: TimelineBackgroundSlice[] = [];
  for (const event of events) {
    if (!event.fixedCourse || event.timetableHidden) continue;
    const timetableColor = /^#[0-9a-f]{6}$/i.test(event.timetableColor || "") ? event.timetableColor : undefined;
    if (event.startTime) {
      for (const slice of expandTimedCalendarEvent(event, dates)) {
        expanded.push({
          kind: "course", id: slice.id, sourceEventId: event.id, title: event.title, timetableColor,
          scheduledDate: slice.date, scheduledStart: slice.startTime, scheduledEnd: slice.endTime,
        });
      }
      continue;
    }
    const occurrenceDates = event.recurrence
      ? enumerateRecurrenceDates(event.recurrence, new Set(dates))
      : dates.filter(date => date >= (event.startDate || event.date) && date <= (event.endDate || event.startDate || event.date));
    for (const date of occurrenceDates) {
      expanded.push({
        kind: "course", id: `event_occ_${event.id}_${date}_all`, sourceEventId: event.id,
        title: event.title, scheduledDate: date,
      });
    }
  }
  return expanded.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)
    || (a.scheduledStart || "").localeCompare(b.scheduledStart || "") || a.id.localeCompare(b.id));
}

/** Reuse task lane packing, independently for each visible calendar date. */
export function computeCourseConflictLayout(backgrounds: TimelineBackgroundSlice[]): ConflictLayout {
  const dates = new Map<string, TimelineBackgroundSlice[]>();
  for (const background of backgrounds) {
    if (!background.scheduledStart || !background.scheduledEnd) continue;
    const sameDate = dates.get(background.scheduledDate);
    if (sameDate) sameDate.push(background);
    else dates.set(background.scheduledDate, [background]);
  }
  const layout: ConflictLayout = new Map();
  for (const day of dates.values()) {
    for (const [id, lane] of computeConflictLayout(day)) layout.set(id, lane);
  }
  return layout;
}

/** True only when a scheduled task and a timed course slice intersect in real time. */
export function hasCourseOverlap(task: Task, backgrounds: TimelineBackgroundSlice[]): boolean {
  if (task.fixedCourse || !task.scheduledStart || !task.scheduledEnd) return false;
  const date = task.scheduledDate || task.dueDate;
  if (!date) return false;
  return backgrounds.some(background => background.scheduledStart && background.scheduledEnd
    && scheduledDateTimesOverlap(date, task.scheduledStart!, task.scheduledEnd!,
      background.scheduledDate, background.scheduledStart!, background.scheduledEnd!));
}

/** In wide Day / 3-Day lanes, inset an overlapping task beside the course rail so both stay readable and clickable. */
export function computeCourseOverlapTrack(
  task: Task,
  backgrounds: TimelineBackgroundSlice[],
  lane: { left: number; width: number },
  minColumnWidth = 180,
): { left: number; width: number } | null {
  if (lane.width < minColumnWidth || !hasCourseOverlap(task, backgrounds)) return null;
  const courseRail = Math.round(Math.min(Math.max(lane.width * 0.36, 72), 140));
  const gap = 4;
  return { left: lane.left + courseRail + gap, width: Math.max(lane.width - courseRail - gap, 80) };
}

export function courseBusyEvents(events: CalendarEvent[], dateRange: string[]) {
  return expandCourseBackgrounds(events, dateRange)
    .filter((slice): slice is TimelineBackgroundSlice & { scheduledStart: string; scheduledEnd: string } => Boolean(slice.scheduledStart && slice.scheduledEnd))
    .map(slice => ({
      id: slice.id,
      title: slice.title,
      scheduledDate: slice.scheduledDate,
      scheduledStart: slice.scheduledStart,
      scheduledEnd: slice.scheduledEnd,
      fixedCourse: true as const,
    }));
}

/** Keep the slider on the supported 80–100% range and 5-point increments. */
export function normalizeCourseOverlapOpacity(value: unknown): number {
  if (value == null || value === "") return 100;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 100;
  return Math.round(Math.max(80, Math.min(100, numeric)) / 5) * 5;
}

export function blockingCalendarEvents(events: CalendarEvent[]): CalendarEvent[] {
  return events.filter(event => !event.fixedCourse);
}

// 旧版把课程事件转成普通任务：只合并从未编辑过、时间完全一致的自动副本。
export function isUneditedMigratedCourse(task: Task, events: CalendarEvent[]): boolean {
  if (!task.id.startsWith("migrated_event_course_") || task.completed || task.projectId || task.subtasks?.length) return false;
  const event = events.find(event => event.fixedCourse && task.id === `migrated_event_${event.id}_primary`);
  if (!event || task.title !== event.title || task.notes !== (event.details || "")) return false;
  const records = task.timelineRecords || [];
  return records.length === 1 && records[0].executionStatus === "scheduled"
    && records[0].scheduledDate === (event.startDate || event.date)
    && records[0].scheduledStart === event.startTime && records[0].scheduledEnd === event.endTime
    && (!records[0].scheduledEndDate || records[0].scheduledEndDate === (event.endDate || event.date));
}
