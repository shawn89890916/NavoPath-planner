import type { V2CourseEvent } from "../../integrations/navopath-plugin-api/v2";

export const LEGACY_TIMETABLE_ID = "legacy";
export const TIMETABLE_COLORS = [
  "#f2aa8c", "#a9c2f5", "#afd2ad", "#cfb7e9", "#efcd82", "#8ecdc6",
] as const;

export interface TimetableGroup {
  id: string;
  name: string;
  color: string;
  hidden: boolean;
  events: V2CourseEvent[];
}

const isColor = (color: unknown): color is string => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
export const timetableIdOf = (event: V2CourseEvent) => event.timetableId || LEGACY_TIMETABLE_ID;

export function parseTimetableJson(text: string): V2CourseEvent[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw Error("Invalid timetable rows");
  const seen = new Set<string>();
  return rows.map<V2CourseEvent | null>((raw) => {
    const row = raw as Record<string, unknown>;
    if (!row || typeof row.title !== "string" || !row.title.trim() || row.title.length > 300 ||
        typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        !Number.isFinite(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0, 10) !== row.date ||
        typeof row.startTime !== "string" || typeof row.endTime !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime) ||
        row.endTime <= row.startTime) {
      throw Error("Invalid timetable row");
    }
    const title = row.title.trim();
    const key = `${row.date}_${row.startTime}_${row.endTime}_${title}`;
    if (seen.has(key)) return null;
    seen.add(key);
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
    return {
      id: `course_${row.date}_${row.startTime}_${hash.toString(36)}`,
      title,
      date: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
      ...(typeof row.location === "string" && row.location ? { details: row.location.slice(0, 2000) } : {}),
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
        color: isColor(event.timetableColor) ? event.timetableColor : "",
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
  const toMin = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const weekday = (date: string) => new Date(`${date}T12:00:00`).getDay();
  const pairs: Array<[V2CourseEvent, V2CourseEvent]> = [];
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i];
    const aStart = toMin(a.startTime);
    const aEnd = toMin(a.endTime);
    const aWeekly = a.recurrence?.frequency === "weekly";
    for (let j = i + 1; j < visible.length; j++) {
      const b = visible[j];
      const bWeekly = b.recurrence?.frequency === "weekly";
      const sameDay = a.date === b.date || ((aWeekly || bWeekly) && weekday(a.date) === weekday(b.date));
      if (!sameDay) continue;
      if (aStart < toMin(b.endTime) && aEnd > toMin(b.startTime)) pairs.push([a, b]);
    }
  }
  return pairs;
}
