import type { CalendarEvent, PlannerData } from "../../src/types";
export function parseTimetableJson(text: string, now = new Date().toISOString()): CalendarEvent[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw Error("Invalid timetable rows");
  const seen = new Set<string>();
  return rows.map<CalendarEvent | null>((row) => {
    if (!row || typeof row.title !== "string" || !row.title.trim() || row.title.length > 300 || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0, 10) !== row.date || typeof row.startTime !== "string" || typeof row.endTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime) || row.endTime <= row.startTime) throw Error("Invalid timetable row");
    const title = row.title.trim();
    const key = `${row.date}_${row.startTime}_${row.endTime}_${title}`;
    if (seen.has(key)) return null;
    seen.add(key);
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
    return { id: `course_${row.date}_${row.startTime}_${hash.toString(36)}`, title, date: row.date, startDate: row.date, endDate: row.date, startTime: row.startTime, endTime: row.endTime, category: "personal" as const, details: String(row.location || "").slice(0, 2000), imported: true, fixedCourse: true, createdAt: now };
  }).filter((event): event is CalendarEvent => event !== null);
}

export const LEGACY_TIMETABLE_ID = "legacy";
export const TIMETABLE_COLORS = [
  "#f2aa8c", "#a9c2f5", "#afd2ad", "#cfb7e9", "#efcd82", "#8ecdc6",
] as const;

type TimetableMetadata = { id: string; name: string; color: string; hidden?: boolean };
type TimetableGroup = Required<TimetableMetadata> & { events: CalendarEvent[] };

const timetableId = (event: CalendarEvent) => event.timetableId || LEGACY_TIMETABLE_ID;
const isColor = (color: unknown): color is string => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
const eventKey = ({ date, startTime, endTime, title }: CalendarEvent) => JSON.stringify([date, startTime, endTime, title]);

export function listTimetables(data: PlannerData): TimetableGroup[] {
  const groups = new Map<string, TimetableGroup>();
  for (const event of data.events) {
    if (!event.fixedCourse) continue;
    const id = timetableId(event);
    let group = groups.get(id);
    if (!group) {
      group = { id, name: event.timetableName ?? "", color: isColor(event.timetableColor) ? event.timetableColor : "", hidden: event.timetableHidden === true, events: [] };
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
  // Match the host event limit; reject the whole import rather than truncate.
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

export function findOverlappingCourses(events: CalendarEvent[]): Array<[CalendarEvent, CalendarEvent]> {
  const courses = events.filter(event => event.fixedCourse && !event.timetableHidden && event.startTime && event.endTime);
  const toMin = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const weekday = (date: string) => new Date(`${date}T12:00:00`).getDay();
  const pairs: Array<[CalendarEvent, CalendarEvent]> = [];
  for (let i = 0; i < courses.length; i++) {
    const a = courses[i];
    const aStart = toMin(a.startTime!);
    const aEnd = toMin(a.endTime!);
    const aWeekly = a.recurrence?.frequency === "weekly";
    for (let j = i + 1; j < courses.length; j++) {
      const b = courses[j];
      const bWeekly = b.recurrence?.frequency === "weekly";
      const sameDay = a.date === b.date || ((aWeekly || bWeekly) && weekday(a.date) === weekday(b.date));
      if (!sameDay) continue;
      if (aStart < toMin(b.endTime!) && aEnd > toMin(b.startTime!)) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function removeTimetable(data: PlannerData, id: string): PlannerData {
  const events = data.events.filter(event => !event.fixedCourse || timetableId(event) !== id);
  return events.length < data.events.length ? { ...data, events } : data;
}
