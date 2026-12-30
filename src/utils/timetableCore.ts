import type { CalendarEvent, TimetableDaySwapEntry, TimetableHolidayEntry, TimetableOverrides } from "../types";
import { addDays } from "./recurrence";

export const LEGACY_TIMETABLE_ID = "legacy";
export const TIMETABLE_COLORS = [
  "#e0987a",
  "#8faee8",
  "#8ec08c",
  "#b89bd9",
  "#deb96b",
  "#78bab3",
] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const GROUP_ID_RE = /^[a-z0-9_-]{1,100}$/i;

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string"
    && DATE_RE.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export function isValidClockTime(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

export function clockToMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

export function timetableGroupId(event: Pick<CalendarEvent, "timetableId">): string {
  return event.timetableId || LEGACY_TIMETABLE_ID;
}

/** Return the ISO date in the same Mon–Sun week as `date` with `targetWeekday` (0=Sun..6=Sat). */
export function sameWeekDateForWeekday(date: string, targetWeekday: number): string {
  const current = new Date(`${date}T12:00:00`).getDay();
  const monIndex = (d: number) => (d + 6) % 7;
  return addDays(date, monIndex(targetWeekday) - monIndex(current));
}

export function sanitizeTimetableIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = [...new Set(raw.filter((id): id is string => typeof id === "string" && GROUP_ID_RE.test(id)))].slice(0, 50);
  return ids.length > 0 ? ids : undefined;
}

export function sanitizeLabel(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().slice(0, 80);
  return trimmed || undefined;
}

export function normalizeTimetableOverrides(raw: unknown): TimetableOverrides {
  const empty: TimetableOverrides = { holidays: [], daySwaps: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty;
  const input = raw as Partial<TimetableOverrides>;

  const holidayMap = new Map<string, TimetableHolidayEntry>();
  if (Array.isArray(input.holidays)) {
    for (const entry of input.holidays) {
      if (!entry || typeof entry !== "object" || !isValidIsoDate(entry.date)) continue;
      const timetableIds = sanitizeTimetableIds(entry.timetableIds);
      const label = sanitizeLabel(entry.label);
      holidayMap.set(entry.date, {
        date: entry.date,
        ...(timetableIds ? { timetableIds } : {}),
        ...(label ? { label } : {}),
      });
    }
  }

  const swapMap = new Map<string, TimetableDaySwapEntry>();
  if (Array.isArray(input.daySwaps)) {
    for (const entry of input.daySwaps) {
      if (!entry || typeof entry !== "object" || !isValidIsoDate(entry.date)) continue;
      const weekday = Number(entry.sourceWeekday);
      if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
      const timetableIds = sanitizeTimetableIds(entry.timetableIds);
      const label = sanitizeLabel(entry.label);
      swapMap.set(entry.date, {
        date: entry.date,
        sourceWeekday: weekday,
        ...(timetableIds ? { timetableIds } : {}),
        ...(label ? { label } : {}),
      });
    }
  }

  const updatedAt = typeof input.updatedAt === "string" && Number.isFinite(Date.parse(input.updatedAt))
    ? input.updatedAt
    : undefined;

  return {
    holidays: [...holidayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    daySwaps: [...swapMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export function normalizeCourseEvent(event: CalendarEvent): CalendarEvent {
  if (!event.fixedCourse) return event;
  const excludedDates = Array.isArray(event.excludedDates)
    ? [...new Set(event.excludedDates.filter(isValidIsoDate))].sort()
    : undefined;
  const rawFrom = event.rescheduledFrom;
  const rescheduledFrom = rawFrom
    && typeof rawFrom === "object"
    && typeof rawFrom.eventId === "string"
    && rawFrom.eventId.trim()
    && isValidIsoDate(rawFrom.date)
    ? { eventId: rawFrom.eventId.trim().slice(0, 200), date: rawFrom.date }
    : undefined;
  const next: CalendarEvent = { ...event };
  if (excludedDates && excludedDates.length > 0) next.excludedDates = excludedDates;
  else delete next.excludedDates;
  if (rescheduledFrom) next.rescheduledFrom = rescheduledFrom;
  else delete next.rescheduledFrom;
  return next;
}

export function scopeMatchesGroup(timetableIds: readonly string[] | undefined, groupId: string): boolean {
  return !timetableIds || timetableIds.length === 0 || timetableIds.includes(groupId);
}
