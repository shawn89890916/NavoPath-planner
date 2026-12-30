import type { CalendarEvent, PlannerData } from "../types";
import { addDays } from "./recurrence";
import {
  clockToMinutes,
  isValidClockTime,
  isValidIsoDate,
  LEGACY_TIMETABLE_ID,
  normalizeTimetableOverrides,
  sanitizeLabel,
  sanitizeTimetableIds,
  TIMETABLE_COLORS,
} from "./timetableCore";

export {
  clockToMinutes,
  isValidClockTime,
  isValidIsoDate,
  LEGACY_TIMETABLE_ID,
  normalizeCourseEvent,
  normalizeTimetableOverrides,
  sameWeekDateForWeekday,
  scopeMatchesGroup,
  TIMETABLE_COLORS,
  timetableGroupId,
} from "./timetableCore";

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const GROUP_ID_RE = /^[a-z0-9_-]{1,100}$/i;

export function setTimetableHolidays(
  data: PlannerData,
  dates: readonly string[],
  enabled: boolean,
  options?: { timetableIds?: readonly string[]; label?: string },
  now = new Date().toISOString(),
): PlannerData {
  const validDates = [...new Set(dates.filter(isValidIsoDate))];
  if (!validDates.length) return data;
  const current = normalizeTimetableOverrides(data.timetableOverrides);
  const map = new Map(current.holidays.map((entry) => [entry.date, entry]));
  const scopedIds = sanitizeTimetableIds(options?.timetableIds);
  const label = sanitizeLabel(options?.label);

  for (const date of validDates) {
    if (enabled) {
      map.set(date, {
        date,
        ...(scopedIds ? { timetableIds: scopedIds } : {}),
        ...(label ? { label } : {}),
      });
    } else if (scopedIds) {
      const existing = map.get(date);
      if (!existing) continue;
      if (!existing.timetableIds?.length) {
        // Removing a single group from an "all" holiday is a no-op if we don't know all group IDs,
        // unless caller explicitly passed empty/undefined scope to clear the whole date.
        map.delete(date);
      } else {
        const remaining = existing.timetableIds.filter((id) => !scopedIds.includes(id));
        if (remaining.length > 0) map.set(date, { ...existing, timetableIds: remaining });
        else map.delete(date);
      }
    } else {
      map.delete(date);
    }
  }

  return {
    ...data,
    timetableOverrides: {
      holidays: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
      daySwaps: current.daySwaps,
      updatedAt: now,
    },
  };
}

export function setTimetableDaySwap(
  data: PlannerData,
  date: string,
  sourceWeekday: number | null,
  options?: { timetableIds?: readonly string[]; label?: string },
  now = new Date().toISOString(),
): PlannerData {
  if (!isValidIsoDate(date)) return data;
  const current = normalizeTimetableOverrides(data.timetableOverrides);
  const map = new Map(current.daySwaps.map((entry) => [entry.date, entry]));
  if (sourceWeekday === null) {
    if (!map.has(date)) return data;
    map.delete(date);
  } else {
    if (!Number.isInteger(sourceWeekday) || sourceWeekday < 0 || sourceWeekday > 6) return data;
    const scopedIds = sanitizeTimetableIds(options?.timetableIds);
    const label = sanitizeLabel(options?.label);
    map.set(date, {
      date,
      sourceWeekday,
      ...(scopedIds ? { timetableIds: scopedIds } : {}),
      ...(label ? { label } : {}),
    });
  }
  return {
    ...data,
    timetableOverrides: {
      holidays: current.holidays,
      daySwaps: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
      updatedAt: now,
    },
  };
}

export function skipCourseOccurrence(
  data: PlannerData,
  courseId: string,
  occurrenceDate: string,
  now = new Date().toISOString(),
): PlannerData {
  if (!courseId || !isValidIsoDate(occurrenceDate)) return data;
  const target = data.events.find((event) => event.fixedCourse && event.id === courseId);
  if (!target) return data;
  const isRecurring = Boolean(target.recurrence && target.recurrence.frequency !== "none");
  if (!isRecurring) {
    const events = data.events.filter((event) => event.id !== courseId);
    return {
      ...data,
      events,
      sync: {
        deleted: {
          ...(data.sync?.deleted || {}),
          [`events:${courseId}`]: now,
        },
      },
    };
  }
  const existing = new Set((target.excludedDates || []).filter(isValidIsoDate));
  if (existing.has(occurrenceDate)) return data;
  existing.add(occurrenceDate);
  const excludedDates = [...existing].sort();
  return {
    ...data,
    events: data.events.map((event) =>
      event.id === courseId
        ? { ...event, excludedDates, updatedAt: now }
        : event,
    ),
  };
}

export function restoreCourseOccurrence(
  data: PlannerData,
  courseId: string,
  occurrenceDate: string,
  options?: { removeMakeup?: boolean },
  now = new Date().toISOString(),
): PlannerData {
  if (!courseId || !isValidIsoDate(occurrenceDate)) return data;
  let changed = false;
  const events = data.events
    .filter((event) => {
      if (options?.removeMakeup && event.fixedCourse && event.rescheduledFrom
        && event.rescheduledFrom.eventId === courseId && event.rescheduledFrom.date === occurrenceDate) {
        changed = true;
        return false;
      }
      return true;
    })
    .map((event) => {
      if (!event.fixedCourse || event.id !== courseId || !event.excludedDates?.includes(occurrenceDate)) return event;
      changed = true;
      const remaining = event.excludedDates.filter((d) => d !== occurrenceDate);
      const next: CalendarEvent = { ...event, updatedAt: now };
      if (remaining.length > 0) next.excludedDates = remaining;
      else delete next.excludedDates;
      return next;
    });
  return changed ? { ...data, events } : data;
}

export interface CourseRescheduleInput {
  date: string;
  startTime: string;
  endTime: string;
  details?: string;
  scope: "single" | "series";
}

export function rescheduleCourseOccurrence(
  data: PlannerData,
  courseId: string,
  occurrenceDate: string,
  target: CourseRescheduleInput,
  now = new Date().toISOString(),
): PlannerData {
  if (!courseId || !isValidIsoDate(occurrenceDate) || !isValidIsoDate(target.date)
    || !isValidClockTime(target.startTime) || !isValidClockTime(target.endTime)
    || target.endTime <= target.startTime) {
    return data;
  }
  const source = data.events.find((event) => event.fixedCourse && event.id === courseId);
  if (!source) return data;
  const durationMinutes = clockToMinutes(target.endTime) - clockToMinutes(target.startTime);
  const details = target.details !== undefined ? target.details.trim().slice(0, 2000) : source.details;
  const isRecurring = Boolean(source.recurrence && source.recurrence.frequency !== "none");

  if (target.scope === "series" && isRecurring) {
    const oldWeekday = new Date(`${occurrenceDate}T12:00:00`).getDay();
    const newWeekday = new Date(`${target.date}T12:00:00`).getDay();
    const dayShift = newWeekday - oldWeekday;
    const baseDate = source.recurrence?.startDate || source.startDate || source.date;
    const shiftedDate = dayShift !== 0 ? addDays(baseDate, dayShift) : baseDate;
    return {
      ...data,
      events: data.events.map((event) => event.id === courseId ? {
        ...event,
        date: shiftedDate,
        startDate: shiftedDate,
        endDate: shiftedDate,
        startTime: target.startTime,
        endTime: target.endTime,
        details,
        recurrence: {
          ...event.recurrence!,
          startDate: shiftedDate,
          startTime: target.startTime,
          durationMinutes,
        },
        updatedAt: now,
      } : event),
    };
  }

  if (!isRecurring) {
    const changedDateOrTime = source.date !== target.date || source.startTime !== target.startTime || source.endTime !== target.endTime;
    return {
      ...data,
      events: data.events.map((event) => event.id === courseId ? {
        ...event,
        date: target.date,
        startDate: target.date,
        endDate: target.date,
        startTime: target.startTime,
        endTime: target.endTime,
        details,
        ...(changedDateOrTime && !event.rescheduledFrom ? { rescheduledFrom: { eventId: courseId, date: occurrenceDate } } : {}),
        updatedAt: now,
      } : event),
    };
  }

  // Single occurrence move of a recurring course: skip original date, add a one-off makeup course.
  const excluded = new Set((source.excludedDates || []).filter(isValidIsoDate));
  excluded.add(occurrenceDate);
  const makeupId = `course_move_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
  const makeup: CalendarEvent = {
    id: makeupId,
    title: source.title,
    date: target.date,
    startDate: target.date,
    endDate: target.date,
    startTime: target.startTime,
    endTime: target.endTime,
    category: source.category || "personal",
    details,
    imported: true,
    fixedCourse: true,
    ...(source.timetableId ? { timetableId: source.timetableId } : {}),
    ...(source.timetableName ? { timetableName: source.timetableName } : {}),
    ...(source.timetableColor ? { timetableColor: source.timetableColor } : {}),
    ...(source.timetableHidden ? { timetableHidden: true } : {}),
    rescheduledFrom: { eventId: source.id, date: occurrenceDate },
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...data,
    events: [
      ...data.events.map((event) => event.id === courseId ? {
        ...event,
        excludedDates: [...excluded].sort(),
        updatedAt: now,
      } : event),
      makeup,
    ],
  };
}

export interface CreateCourseInput {
  id?: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  details?: string;
  repeat?: "none" | "weekly" | "biweekly";
  endDate?: string;
  timetableId?: string;
  timetableName?: string;
  timetableColor?: string;
}

export function createCourseEvent(
  data: PlannerData,
  input: CreateCourseInput,
  now = new Date().toISOString(),
): { next: PlannerData; course: CalendarEvent } {
  const title = input.title.trim().slice(0, 300);
  if (!title || !isValidIsoDate(input.date) || !isValidClockTime(input.startTime) || !isValidClockTime(input.endTime) || input.endTime <= input.startTime) {
    throw new Error("Invalid course fields");
  }
  const id = input.id && input.id.trim() ? input.id.trim().slice(0, 200) : `course_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
  const repeat = input.repeat === "weekly" || input.repeat === "biweekly" ? input.repeat : "none";
  const endDate = input.endDate && isValidIsoDate(input.endDate) && input.endDate >= input.date ? input.endDate : undefined;
  const groupId = input.timetableId && GROUP_ID_RE.test(input.timetableId) ? input.timetableId : undefined;
  const existingColor = groupId
    ? data.events.find((e) => e.fixedCourse && (e.timetableId || LEGACY_TIMETABLE_ID) === groupId)?.timetableColor
    : undefined;
  const color = input.timetableColor && COLOR_RE.test(input.timetableColor)
    ? input.timetableColor
    : existingColor || TIMETABLE_COLORS[0];

  const course: CalendarEvent = {
    id,
    title,
    date: input.date,
    startDate: input.date,
    endDate: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    category: "personal",
    details: (input.details || "").trim().slice(0, 2000),
    imported: true,
    fixedCourse: true,
    ...(repeat !== "none" ? {
      recurrence: {
        mode: "scheduled",
        frequency: repeat,
        startDate: input.date,
        startTime: input.startTime,
        durationMinutes: clockToMinutes(input.endTime) - clockToMinutes(input.startTime),
        ...(endDate ? { endDate } : {}),
      },
    } : {}),
    ...(groupId && groupId !== LEGACY_TIMETABLE_ID ? {
      timetableId: groupId,
      timetableName: (input.timetableName || "").trim().slice(0, 120) || "Timetable",
      timetableColor: color,
    } : input.timetableColor && COLOR_RE.test(input.timetableColor) ? {
      timetableColor: color,
    } : {}),
    createdAt: now,
    updatedAt: now,
  };
  return { next: { ...data, events: [...data.events, course] }, course };
}

export interface CoursePatchInput {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  details?: string;
  repeat?: "none" | "weekly" | "biweekly";
  endDate?: string | null;
  timetableId?: string;
  timetableName?: string;
  timetableColor?: string;
}

export function updateCourseEvent(
  data: PlannerData,
  courseId: string,
  patch: CoursePatchInput,
  now = new Date().toISOString(),
): { next: PlannerData; changed: boolean } {
  const index = data.events.findIndex((event) => event.fixedCourse && event.id === courseId);
  if (index === -1) return { next: data, changed: false };
  const current = data.events[index];
  const title = patch.title !== undefined ? patch.title.trim().slice(0, 300) : current.title;
  const date = patch.date !== undefined ? patch.date : current.date;
  const startTime = patch.startTime !== undefined ? patch.startTime : current.startTime || "09:00";
  const endTime = patch.endTime !== undefined ? patch.endTime : current.endTime || "10:00";
  if (!title || !isValidIsoDate(date) || !isValidClockTime(startTime) || !isValidClockTime(endTime) || endTime <= startTime) {
    throw new Error("Invalid course fields");
  }
  const details = patch.details !== undefined ? patch.details.trim().slice(0, 2000) : current.details;
  const currentFreq = current.recurrence?.frequency === "weekly" || current.recurrence?.frequency === "biweekly"
    ? current.recurrence.frequency
    : "none";
  const repeat = patch.repeat !== undefined ? patch.repeat : currentFreq;
  const nextEndDate = patch.endDate === null
    ? undefined
    : patch.endDate !== undefined
      ? (isValidIsoDate(patch.endDate) && patch.endDate >= date ? patch.endDate : undefined)
      : current.recurrence?.endDate;

  const updated: CalendarEvent = {
    ...current,
    title,
    date,
    startDate: date,
    endDate: date,
    startTime,
    endTime,
    details,
    updatedAt: now,
  };
  if (repeat === "none") {
    delete updated.recurrence;
  } else {
    updated.recurrence = {
      mode: "scheduled",
      frequency: repeat,
      startDate: date,
      startTime,
      durationMinutes: clockToMinutes(endTime) - clockToMinutes(startTime),
      ...(nextEndDate ? { endDate: nextEndDate } : {}),
    };
  }
  if (patch.timetableId !== undefined) {
    if (!patch.timetableId || patch.timetableId === LEGACY_TIMETABLE_ID) {
      delete updated.timetableId;
    } else if (GROUP_ID_RE.test(patch.timetableId)) {
      updated.timetableId = patch.timetableId;
    }
  }
  if (patch.timetableName !== undefined) updated.timetableName = patch.timetableName.trim().slice(0, 120);
  if (patch.timetableColor !== undefined && COLOR_RE.test(patch.timetableColor)) updated.timetableColor = patch.timetableColor;

  const events = [...data.events];
  events[index] = updated;
  return { next: { ...data, events }, changed: true };
}
