import type { V2CourseEvent, V2TimetableDaySwapEntry, V2TimetableHolidayEntry, V2TimetableOverrides } from "../../integrations/navopath-plugin-api/v2";

export const LEGACY_TIMETABLE_ID = "legacy";
export const TIMETABLE_COLORS = [
  "#e0987a", "#8faee8", "#8ec08c", "#b89bd9", "#deb96b", "#78bab3",
] as const;

export interface TimetableGroup {
  id: string;
  name: string;
  color: string;
  hidden: boolean;
  events: V2CourseEvent[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isColor = (color: unknown): color is string => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
export const timetableIdOf = (event: V2CourseEvent) => event.timetableId || LEGACY_TIMETABLE_ID;
export const isValidDate = (value: unknown): value is string =>
  typeof value === "string" && DATE_RE.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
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

export function parseTimetableJson(text: string): V2CourseEvent[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw Error("Invalid timetable rows");
  const seen = new Set<string>();
  return rows.map<V2CourseEvent | null>((raw) => {
    const row = raw as Record<string, unknown>;
    if (!row || typeof row.title !== "string" || !row.title.trim() || row.title.length > 300
      || !isValidDate(row.date) || typeof row.startTime !== "string" || typeof row.endTime !== "string"
      || !TIME_RE.test(row.startTime) || !TIME_RE.test(row.endTime) || row.endTime <= row.startTime) {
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
      startTime: row.startTime,
      endTime: row.endTime,
      ...(typeof row.location === "string" && row.location ? { details: row.location.slice(0, 2000) } : {}),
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
  }).filter((event): event is V2CourseEvent => event !== null);
}

export function groupTimetables(courses: readonly V2CourseEvent[]): TimetableGroup[] {
  const groups = new Map<string, TimetableGroup>();
  for (const event of courses) {
    const id = timetableIdOf(event);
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

export function findOverlappingCourses(courses: readonly V2CourseEvent[]): Array<[V2CourseEvent, V2CourseEvent]> {
  const visible = courses.filter(event => !event.timetableHidden && event.startTime && event.endTime);
  const pairs: Array<[V2CourseEvent, V2CourseEvent]> = [];
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i];
    const aStart = toMinutes(a.startTime);
    const aEnd = toMinutes(a.endTime);
    const aRec = a.recurrence?.frequency === "weekly" || a.recurrence?.frequency === "biweekly";
    for (let j = i + 1; j < visible.length; j++) {
      const b = visible[j];
      const bRec = b.recurrence?.frequency === "weekly" || b.recurrence?.frequency === "biweekly";
      const sameDay = a.date === b.date || ((aRec || bRec) && weekdayOf(a.date) === weekdayOf(b.date));
      if (!sameDay) continue;
      if (aStart < toMinutes(b.endTime) && aEnd > toMinutes(b.startTime)) pairs.push([a, b]);
    }
  }
  return pairs;
}

function scopeMatches(timetableIds: readonly string[] | undefined, groupId: string): boolean {
  return !timetableIds || timetableIds.length === 0 || timetableIds.includes(groupId);
}

function courseMatchesDate(event: V2CourseEvent, date: string): boolean {
  const startDate = event.recurrence?.startDate || event.date;
  if (!isValidDate(startDate) || date < startDate) return false;
  const freq = event.recurrence?.frequency;
  if (!freq) return date === startDate;
  if (event.recurrence?.endDate && date > event.recurrence.endDate) return false;
  const diffDays = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
  if (freq === "weekly") return diffDays % 7 === 0;
  if (freq === "biweekly") return diffDays % 14 === 0;
  return weekdayOf(date) === weekdayOf(startDate);
}

export interface DayCourseOccurrence {
  course: V2CourseEvent;
  date: string;
  startTime: string;
  endTime: string;
  color: string;
  isRecurring: boolean;
  isRescheduled: boolean;
  swappedFromWeekday?: number;
}

export interface DayProjection {
  date: string;
  holiday?: V2TimetableHolidayEntry;
  daySwap?: V2TimetableDaySwapEntry;
  courses: DayCourseOccurrence[];
  skipped: V2CourseEvent[];
}

export function projectDayCourses(
  events: readonly V2CourseEvent[],
  overrides: V2TimetableOverrides,
  date: string,
): DayProjection {
  const holiday = overrides.holidays.find(h => h.date === date);
  const daySwap = overrides.daySwaps.find(s => s.date === date);
  const courses: DayCourseOccurrence[] = [];
  const skipped: V2CourseEvent[] = [];

  const colorMap = new Map<string, string>();
  let idx = 0;
  for (const e of events) {
    const gid = timetableIdOf(e);
    if (!colorMap.has(gid)) colorMap.set(gid, isColor(e.timetableColor) ? e.timetableColor : TIMETABLE_COLORS[idx++ % TIMETABLE_COLORS.length]);
  }

  for (const event of events) {
    if (event.timetableHidden) continue;
    const gid = timetableIdOf(event);
    const color = colorMap.get(gid) || TIMETABLE_COLORS[0];
    const isRecurring = Boolean(event.recurrence);
    const isRescheduled = Boolean(event.rescheduledFrom);
    const excluded = new Set(event.excludedDates || []);

    if (holiday && scopeMatches(holiday.timetableIds, gid)) continue;

    if (daySwap && scopeMatches(daySwap.timetableIds, gid)) {
      if (isRescheduled && event.date === date) {
        courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, isRecurring: false, isRescheduled: true });
      } else if (isRecurring) {
        const refDate = sameWeekDateForWeekday(date, daySwap.sourceWeekday);
        if (courseMatchesDate(event, refDate)) {
          if (excluded.has(refDate)) skipped.push(event);
          else courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, isRecurring: true, isRescheduled: false, swappedFromWeekday: daySwap.sourceWeekday });
        }
      }
      continue;
    }

    if (courseMatchesDate(event, date)) {
      if (excluded.has(date)) skipped.push(event);
      else courses.push({ course: event, date, startTime: event.startTime, endTime: event.endTime, color, isRecurring, isRescheduled });
    }
  }

  courses.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.course.title.localeCompare(b.course.title));
  return { date, holiday, daySwap, courses, skipped };
}
