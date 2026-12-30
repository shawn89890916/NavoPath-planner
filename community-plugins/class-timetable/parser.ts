import type { CalendarEvent, PlannerData, TimetableDaySwapEntry, TimetableHolidayEntry, TimetableOverrides } from "../../src/types";

export const LEGACY_TIMETABLE_ID = "legacy";
export const TIMETABLE_COLORS = [
  "#e0987a", "#8faee8", "#8ec08c", "#b89bd9", "#deb96b", "#78bab3",
] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isColor = (color: unknown): color is string => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
export const isValidDate = (value: unknown): value is string =>
  typeof value === "string" && DATE_RE.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const isValidTime = (value: unknown): value is string => typeof value === "string" && TIME_RE.test(value);
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function localIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return localIsoDate(date);
}

export function weekdayOf(iso: string): number {
  return new Date(`${iso}T12:00:00`).getDay();
}

export function sameWeekDateForWeekday(date: string, targetWeekday: number): string {
  const monIndex = (d: number) => (d + 6) % 7;
  return addDaysIso(date, monIndex(targetWeekday) - monIndex(weekdayOf(date)));
}

export function parseTimetableJson(text: string, now = new Date().toISOString()): CalendarEvent[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw Error("Invalid timetable rows");
  const seen = new Set<string>();
  return rows.map<CalendarEvent | null>((raw) => {
    const row = raw as Record<string, unknown>;
    if (!row || typeof row.title !== "string" || !row.title.trim() || row.title.length > 300
      || !isValidDate(row.date) || !isValidTime(row.startTime) || !isValidTime(row.endTime)
      || row.endTime <= row.startTime) {
      throw Error("Invalid timetable row");
    }
    const title = row.title.trim();
    const key = `${row.date}_${row.startTime}_${row.endTime}_${title}`;
    if (seen.has(key)) return null;
    seen.add(key);
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
    const repeat = row.repeat === "biweekly" ? "biweekly" : row.repeat === "weekly" ? "weekly" : undefined;
    const endDate = isValidDate(row.endDate) && row.endDate >= row.date ? row.endDate : undefined;
    return {
      id: `course_${row.date}_${row.startTime}_${hash.toString(36)}`,
      title,
      date: row.date,
      startDate: row.date,
      endDate: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
      category: "personal" as const,
      details: String(row.location || "").slice(0, 2000),
      imported: true,
      fixedCourse: true,
      createdAt: now,
      ...(repeat ? {
        recurrence: {
          mode: "scheduled" as const,
          frequency: repeat,
          startDate: row.date,
          startTime: row.startTime,
          durationMinutes: toMinutes(row.endTime) - toMinutes(row.startTime),
          ...(endDate ? { endDate } : {}),
        },
      } : {}),
    };
  }).filter((event): event is CalendarEvent => event !== null);
}

type TimetableMetadata = { id: string; name: string; color: string; hidden?: boolean };
export type TimetableGroup = Required<TimetableMetadata> & { events: CalendarEvent[] };

const timetableId = (event: CalendarEvent) => event.timetableId || LEGACY_TIMETABLE_ID;
const eventKey = ({ date, startTime, endTime, title }: CalendarEvent) => JSON.stringify([date, startTime, endTime, title]);

export function listTimetables(data: PlannerData): TimetableGroup[] {
  const groups = new Map<string, TimetableGroup>();
  for (const event of data.events || []) {
    if (!event.fixedCourse) continue;
    const id = timetableId(event);
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        name: event.timetableName ?? "",
        color: isColor(event.timetableColor) ? event.timetableColor : TIMETABLE_COLORS[groups.size % TIMETABLE_COLORS.length],
        hidden: event.timetableHidden === true,
        events: [],
      };
      groups.set(id, group);
    }
    group.events.push(event);
  }
  return [...groups.values()];
}

export function mergeTimetable(data: PlannerData, imported: CalendarEvent[], group?: TimetableMetadata): PlannerData {
  if (group && (!/^[a-z0-9_-]{1,100}$/i.test(group.id) || !group.name.trim() || !isColor(group.color))) throw Error("Invalid timetable");
  const id = group?.id || LEGACY_TIMETABLE_ID;
  const existing = new Set(data.events.filter(event => event.fixedCourse && timetableId(event) === id).map(eventKey));
  const usedIds = new Set(data.events.map(event => event.id));
  const additions: CalendarEvent[] = [];
  for (const event of imported) {
    const key = eventKey(event);
    if (existing.has(key)) continue;
    existing.add(key);
    const prefix = group && id !== LEGACY_TIMETABLE_ID ? event.id + "_" + id : event.id;
    let eventId = prefix;
    for (let suffix = 2; usedIds.has(eventId); suffix++) eventId = prefix + "_" + suffix;
    usedIds.add(eventId);
    additions.push({
      ...event,
      id: eventId,
      ...(group ? { timetableId: id, timetableName: group.name.trim().slice(0, 120), timetableColor: group.color, timetableHidden: group.hidden === true } : {}),
    });
  }
  if (additions.length && data.events.length + additions.length > 5_000) throw Error("Too many timetable events (maximum 5000)");
  return additions.length ? { ...data, events: [...data.events, ...additions] } : data;
}

export function updateTimetable(data: PlannerData, id: string, patch: Partial<Omit<TimetableMetadata, "id">>): PlannerData {
  if ((patch.name !== undefined && !patch.name.trim()) || (patch.color !== undefined && !isColor(patch.color))) throw Error("Invalid timetable");
  const now = new Date().toISOString();
  let changed = false;
  const events = data.events.map(event => {
    if (!event.fixedCourse || timetableId(event) !== id) return event;
    const next = {
      ...event,
      ...(patch.name !== undefined ? { timetableName: patch.name.trim().slice(0, 120) } : {}),
      ...(patch.color !== undefined ? { timetableColor: patch.color } : {}),
      ...(patch.hidden !== undefined ? { timetableHidden: patch.hidden } : {}),
    };
    if (next.timetableName === event.timetableName && next.timetableColor === event.timetableColor && next.timetableHidden === event.timetableHidden) return event;
    changed = true;
    return { ...next, updatedAt: now };
  });
  return changed ? { ...data, events } : data;
}

export function removeTimetable(data: PlannerData, id: string): PlannerData {
  const events = data.events.filter(event => !event.fixedCourse || timetableId(event) !== id);
  return events.length < data.events.length ? { ...data, events } : data;
}

export function findOverlappingCourses(events: CalendarEvent[]): Array<[CalendarEvent, CalendarEvent]> {
  const courses = events.filter(event => event.fixedCourse && !event.timetableHidden && event.startTime && event.endTime);
  const pairs: Array<[CalendarEvent, CalendarEvent]> = [];
  for (let i = 0; i < courses.length; i++) {
    const a = courses[i];
    const aStart = toMinutes(a.startTime!);
    const aEnd = toMinutes(a.endTime!);
    const aRec = a.recurrence?.frequency === "weekly" || a.recurrence?.frequency === "biweekly";
    for (let j = i + 1; j < courses.length; j++) {
      const b = courses[j];
      const bRec = b.recurrence?.frequency === "weekly" || b.recurrence?.frequency === "biweekly";
      const sameDay = a.date === b.date || ((aRec || bRec) && weekdayOf(a.date) === weekdayOf(b.date));
      if (!sameDay) continue;
      if (aStart < toMinutes(b.endTime!) && aEnd > toMinutes(b.startTime!)) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function normalizeOverrides(raw: unknown): TimetableOverrides {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { holidays: [], daySwaps: [] };
  const input = raw as Partial<TimetableOverrides>;
  const holidays: TimetableHolidayEntry[] = Array.isArray(input.holidays)
    ? input.holidays.filter((e): e is TimetableHolidayEntry => Boolean(e && isValidDate(e.date)))
    : [];
  const daySwaps: TimetableDaySwapEntry[] = Array.isArray(input.daySwaps)
    ? input.daySwaps.filter((e): e is TimetableDaySwapEntry => Boolean(e && isValidDate(e.date) && Number.isInteger(e.sourceWeekday) && e.sourceWeekday >= 0 && e.sourceWeekday <= 6))
    : [];
  return { holidays, daySwaps, ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}) };
}

function scopeMatches(timetableIds: readonly string[] | undefined, groupId: string): boolean {
  return !timetableIds || timetableIds.length === 0 || timetableIds.includes(groupId);
}

function courseMatchesDate(event: CalendarEvent, date: string): boolean {
  const startDate = event.recurrence?.startDate || event.startDate || event.date;
  if (!isValidDate(startDate) || date < startDate) return false;
  const freq = event.recurrence?.frequency;
  if (!freq || freq === "none") return date === startDate;
  if (event.recurrence?.endDate && date > event.recurrence.endDate) return false;
  const diffDays = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
  if (freq === "weekly") return diffDays % 7 === 0;
  if (freq === "biweekly") return diffDays % 14 === 0;
  return weekdayOf(date) === weekdayOf(startDate);
}

export interface DayCourseOccurrence {
  course: CalendarEvent;
  date: string;
  startTime: string;
  endTime: string;
  color: string;
  groupId: string;
  groupName: string;
  isRecurring: boolean;
  isRescheduled: boolean;
  swappedFromWeekday?: number;
}

export interface DayProjection {
  date: string;
  holiday?: TimetableHolidayEntry;
  daySwap?: TimetableDaySwapEntry;
  courses: DayCourseOccurrence[];
  skipped: CalendarEvent[];
}

export function projectDayCourses(
  events: readonly CalendarEvent[],
  overrides: TimetableOverrides | undefined,
  date: string,
): DayProjection {
  const norm = normalizeOverrides(overrides);
  const holiday = norm.holidays.find(h => h.date === date);
  const daySwap = norm.daySwaps.find(s => s.date === date);
  const courses: DayCourseOccurrence[] = [];
  const skipped: CalendarEvent[] = [];

  const groups = new Map<string, string>();
  let colorIdx = 0;
  for (const event of events) {
    if (!event.fixedCourse) continue;
    const gid = timetableId(event);
    if (!groups.has(gid)) {
      groups.set(gid, isColor(event.timetableColor) ? event.timetableColor : TIMETABLE_COLORS[colorIdx % TIMETABLE_COLORS.length]);
      colorIdx += 1;
    }
  }

  for (const event of events) {
    if (!event.fixedCourse || event.timetableHidden || !event.startTime || !event.endTime) continue;
    const groupId = timetableId(event);
    const color = groups.get(groupId) || TIMETABLE_COLORS[0];
    const isRecurring = Boolean(event.recurrence && event.recurrence.frequency !== "none");
    const isRescheduled = Boolean(event.rescheduledFrom);
    const excluded = new Set(event.excludedDates || []);

    if (holiday && scopeMatches(holiday.timetableIds, groupId)) continue;

    if (daySwap && scopeMatches(daySwap.timetableIds, groupId)) {
      if (isRescheduled && event.date === date) {
        courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, groupId, groupName: event.timetableName || "", isRecurring: false, isRescheduled: true });
      } else if (isRecurring) {
        const refDate = sameWeekDateForWeekday(date, daySwap.sourceWeekday);
        if (courseMatchesDate(event, refDate)) {
          if (excluded.has(refDate)) skipped.push(event);
          else courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, groupId, groupName: event.timetableName || "", isRecurring: true, isRescheduled: false, swappedFromWeekday: daySwap.sourceWeekday });
        }
      }
      continue;
    }

    if (courseMatchesDate(event, date)) {
      if (excluded.has(date)) skipped.push(event);
      else courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, groupId, groupName: event.timetableName || "", isRecurring, isRescheduled });
    }
  }

  courses.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.course.title.localeCompare(b.course.title));
  return { date, holiday, daySwap, courses, skipped };
}

export function setHolidaysInData(
  data: PlannerData,
  dates: readonly string[],
  enabled: boolean,
  timetableIds?: readonly string[],
): PlannerData {
  const now = new Date().toISOString();
  const current = normalizeOverrides(data.timetableOverrides);
  const map = new Map(current.holidays.map(entry => [entry.date, entry]));
  for (const date of dates) {
    if (!isValidDate(date)) continue;
    if (enabled) {
      map.set(date, { date, ...(timetableIds?.length ? { timetableIds: [...timetableIds] } : {}) });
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

export function setDaySwapInData(
  data: PlannerData,
  date: string,
  sourceWeekday: number | null,
  timetableIds?: readonly string[],
): PlannerData {
  if (!isValidDate(date)) return data;
  const now = new Date().toISOString();
  const current = normalizeOverrides(data.timetableOverrides);
  const map = new Map(current.daySwaps.map(entry => [entry.date, entry]));
  if (sourceWeekday === null) map.delete(date);
  else map.set(date, { date, sourceWeekday, ...(timetableIds?.length ? { timetableIds: [...timetableIds] } : {}) });
  return {
    ...data,
    timetableOverrides: {
      holidays: current.holidays,
      daySwaps: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
      updatedAt: now,
    },
  };
}

export function skipOccurrenceInData(data: PlannerData, courseId: string, date: string): PlannerData {
  const now = new Date().toISOString();
  const target = data.events.find(e => e.fixedCourse && e.id === courseId);
  if (!target) return data;
  const isRecurring = Boolean(target.recurrence && target.recurrence.frequency !== "none");
  if (!isRecurring) return { ...data, events: data.events.filter(e => e.id !== courseId) };
  const excluded = [...new Set([...(target.excludedDates || []), date])].sort();
  return { ...data, events: data.events.map(e => e.id === courseId ? { ...e, excludedDates: excluded, updatedAt: now } : e) };
}

export function restoreOccurrenceInData(data: PlannerData, courseId: string, date: string): PlannerData {
  const now = new Date().toISOString();
  const events = data.events
    .filter(e => !(e.fixedCourse && e.rescheduledFrom?.eventId === courseId && e.rescheduledFrom?.date === date))
    .map(e => {
      if (e.id !== courseId || !e.excludedDates?.includes(date)) return e;
      const next = { ...e, updatedAt: now };
      const rem = e.excludedDates.filter(d => d !== date);
      if (rem.length) next.excludedDates = rem;
      else delete next.excludedDates;
      return next;
    });
  return { ...data, events };
}

export function rescheduleOccurrenceInData(
  data: PlannerData,
  courseId: string,
  occurrenceDate: string,
  target: { date: string; startTime: string; endTime: string; details?: string; scope: "single" | "series" },
): PlannerData {
  const now = new Date().toISOString();
  const source = data.events.find(e => e.fixedCourse && e.id === courseId);
  if (!source || !isValidDate(target.date) || !isValidTime(target.startTime) || !isValidTime(target.endTime) || target.endTime <= target.startTime) return data;
  const isRecurring = Boolean(source.recurrence && source.recurrence.frequency !== "none");
  const details = target.details !== undefined ? target.details.trim().slice(0, 2000) : source.details;
  if (target.scope === "series" && isRecurring) {
    const shift = weekdayOf(target.date) - weekdayOf(occurrenceDate);
    const base = source.recurrence?.startDate || source.date;
    const shifted = shift ? addDaysIso(base, shift) : base;
    return {
      ...data,
      events: data.events.map(e => e.id === courseId ? {
        ...e, date: shifted, startDate: shifted, endDate: shifted, startTime: target.startTime, endTime: target.endTime, details,
        recurrence: { ...e.recurrence!, startDate: shifted, startTime: target.startTime, durationMinutes: toMinutes(target.endTime) - toMinutes(target.startTime) },
        updatedAt: now,
      } : e),
    };
  }
  if (!isRecurring) {
    return {
      ...data,
      events: data.events.map(e => e.id === courseId ? {
        ...e, date: target.date, startDate: target.date, endDate: target.date, startTime: target.startTime, endTime: target.endTime, details,
        rescheduledFrom: e.rescheduledFrom || { eventId: courseId, date: occurrenceDate },
        updatedAt: now,
      } : e),
    };
  }
  const excluded = [...new Set([...(source.excludedDates || []), occurrenceDate])].sort();
  const makeup: CalendarEvent = {
    id: `course_move_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    title: source.title, date: target.date, startDate: target.date, endDate: target.date,
    startTime: target.startTime, endTime: target.endTime, category: source.category || "personal",
    details, imported: true, fixedCourse: true,
    ...(source.timetableId ? { timetableId: source.timetableId } : {}),
    ...(source.timetableName ? { timetableName: source.timetableName } : {}),
    ...(source.timetableColor ? { timetableColor: source.timetableColor } : {}),
    rescheduledFrom: { eventId: source.id, date: occurrenceDate },
    createdAt: now, updatedAt: now,
  };
  return {
    ...data,
    events: [...data.events.map(e => e.id === courseId ? { ...e, excludedDates: excluded, updatedAt: now } : e), makeup],
  };
}
