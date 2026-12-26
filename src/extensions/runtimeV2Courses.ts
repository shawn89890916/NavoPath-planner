import type { CalendarEvent, PlannerData } from "../types";
import type { V2CourseEvent, V2CourseGroupMeta, V2CourseGroupPatch, V2CourseMergeResult, V2Json } from "./sdkV2";
import { V2ContractError } from "./runtimeV2";

export const LEGACY_TIMETABLE_ID = "legacy";
const MAX_EVENTS = 5_000;
const MAX_WEATHER_BYTES = 512 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const GROUP_ID_RE = /^[a-z0-9_-]{1,100}$/i;

const invalid = (message: string) => new V2ContractError("INVALID_INPUT", message);

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function isValidTime(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

function toMinutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function isPrivateIpv4(hostname: string) {
  const parts = hostname.split(".");
  if (parts.length !== 4 || !parts.every(part => /^\d+$/.test(part) && Number(part) <= 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 0 || a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224 || (a === 100 && b >= 64 && b <= 127);
}

/** Validate weather endpoints to HTTPS (or exact loopback dev hosts), rejecting SSRF targets. */
export function validateWeatherUrl(rawUrl: string): URL {
  if (typeof rawUrl !== "string" || !rawUrl.trim() || rawUrl.length > 2048) throw invalid("Invalid weather URL");
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw invalid("Invalid weather URL"); }
  if (url.username || url.password) throw invalid("Weather URL must not include credentials");
  const host = url.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw invalid("Weather endpoint must use HTTPS");
  }
  if (!isLoopback) {
    if (isPrivateIpv4(host) || /^127\./.test(host) || host.endsWith(".local") || host.endsWith(".internal") ||
        (host.startsWith("[") && /^\[(?:fe[89ab]|fc|fd|::1|::)/i.test(host))) {
      throw invalid("Weather endpoint cannot target a private host");
    }
  }
  return url;
}

export async function readBoundedJson(response: Response): Promise<V2Json> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const len = Number(response.headers.get("content-length"));
  if (Number.isFinite(len) && len > MAX_WEATHER_BYTES) throw invalid("Weather response exceeds size limit");
  const reader = response.body?.getReader();
  if (!reader) return await response.json() as V2Json;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_WEATHER_BYTES) {
      await reader.cancel();
      throw invalid("Weather response exceeds size limit");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes)) as V2Json;
}

export function listCourses(data: PlannerData): readonly V2CourseEvent[] {
  return data.events.filter(event => event.fixedCourse === true).map(event => ({
    id: event.id,
    title: event.title,
    date: event.date,
    startTime: event.startTime ?? "00:00",
    endTime: event.endTime ?? "00:00",
    ...(event.details ? { details: event.details } : {}),
    ...(event.recurrence && event.recurrence.frequency === "weekly" ? {
      recurrence: {
        mode: "scheduled" as const,
        frequency: "weekly" as const,
        startDate: event.recurrence.startDate ?? event.date,
        startTime: event.recurrence.startTime ?? event.startTime ?? "00:00",
        durationMinutes: event.recurrence.durationMinutes ?? 60,
      },
    } : {}),
    ...(event.timetableId ? { timetableId: event.timetableId } : {}),
    ...(event.timetableName ? { timetableName: event.timetableName } : {}),
    ...(event.timetableColor ? { timetableColor: event.timetableColor } : {}),
    ...(event.timetableHidden ? { timetableHidden: true } : {}),
  }));
}

const courseKey = (event: Pick<CalendarEvent, "date" | "startTime" | "endTime" | "title">) =>
  JSON.stringify([event.date, event.startTime, event.endTime, event.title]);

export function mergeCourses(
  data: PlannerData,
  input: readonly V2CourseEvent[],
  group?: V2CourseGroupMeta,
  now = new Date().toISOString(),
): { next: PlannerData; result: V2CourseMergeResult } {
  if (!Array.isArray(input) || input.length > 1000) throw invalid("Invalid course batch");
  if (group !== undefined) {
    if (!group || !GROUP_ID_RE.test(group.id) || typeof group.name !== "string" || !group.name.trim() ||
        group.name.length > 120 || typeof group.color !== "string" || !COLOR_RE.test(group.color)) {
      throw invalid("Invalid timetable group metadata");
    }
  }
  const targetId = group?.id || LEGACY_TIMETABLE_ID;
  const existing = new Set(
    data.events
      .filter(event => event.fixedCourse === true && (event.timetableId || LEGACY_TIMETABLE_ID) === targetId)
      .map(courseKey),
  );
  const usedIds = new Set(data.events.map(event => event.id));
  const additions: CalendarEvent[] = [];

  for (const row of input) {
    if (!row || typeof row.id !== "string" || !row.id.trim() || row.id.length > 200 ||
        typeof row.title !== "string" || !row.title.trim() || row.title.length > 300 ||
        !isValidDate(row.date) || !isValidTime(row.startTime) || !isValidTime(row.endTime) ||
        row.endTime <= row.startTime) {
      throw invalid("Invalid course event");
    }
    const title = row.title.trim();
    const key = courseKey({ date: row.date, startTime: row.startTime, endTime: row.endTime, title });
    if (existing.has(key)) continue;
    existing.add(key);

    const prefix = group && targetId !== LEGACY_TIMETABLE_ID ? `${row.id}_${targetId}` : row.id;
    let id = prefix;
    for (let suffix = 2; usedIds.has(id); suffix++) id = `${prefix}_${suffix}`;
    usedIds.add(id);

    const recurrence = row.recurrence ? {
      mode: "scheduled" as const,
      frequency: "weekly" as const,
      startDate: isValidDate(row.recurrence.startDate) ? row.recurrence.startDate : row.date,
      startTime: isValidTime(row.recurrence.startTime) ? row.recurrence.startTime : row.startTime,
      durationMinutes: Number.isFinite(row.recurrence.durationMinutes) && row.recurrence.durationMinutes > 0
        ? Math.min(1440, Math.round(row.recurrence.durationMinutes))
        : toMinutes(row.endTime) - toMinutes(row.startTime),
    } : undefined;

    additions.push({
      id,
      title,
      date: row.date,
      startDate: row.date,
      endDate: row.date,
      startTime: row.startTime,
      endTime: row.endTime,
      category: "personal",
      details: typeof row.details === "string" ? row.details.slice(0, 2000) : "",
      imported: true,
      fixedCourse: true,
      createdAt: now,
      ...(recurrence ? { recurrence } : {}),
      ...(group ? {
        timetableId: targetId,
        timetableName: group.name.trim().slice(0, 120),
        timetableColor: group.color,
        timetableHidden: group.hidden === true,
      } : {}),
    });
  }

  if (additions.length && data.events.length + additions.length > MAX_EVENTS) {
    throw invalid("Too many timetable events (maximum 5000)");
  }
  const next = additions.length ? { ...data, events: [...data.events, ...additions] } : data;
  return { next, result: { added: additions.length, total: next.events.filter(e => e.fixedCourse === true).length } };
}

export function updateCourseGroup(
  data: PlannerData,
  id: string,
  patch: V2CourseGroupPatch,
  now = new Date().toISOString(),
): { next: PlannerData; changed: boolean } {
  if (typeof id !== "string" || !id || !patch || typeof patch !== "object") throw invalid("Invalid timetable patch");
  if ((patch.name !== undefined && (typeof patch.name !== "string" || !patch.name.trim() || patch.name.length > 120)) ||
      (patch.color !== undefined && (typeof patch.color !== "string" || !COLOR_RE.test(patch.color))) ||
      (patch.hidden !== undefined && typeof patch.hidden !== "boolean")) {
    throw invalid("Invalid timetable patch");
  }
  let changed = false;
  const events = data.events.map(event => {
    if (event.fixedCourse !== true || (event.timetableId || LEGACY_TIMETABLE_ID) !== id) return event;
    const next = {
      ...event,
      ...(patch.name !== undefined ? { timetableName: patch.name.trim().slice(0, 120) } : {}),
      ...(patch.color !== undefined ? { timetableColor: patch.color } : {}),
      ...(patch.hidden !== undefined ? { timetableHidden: patch.hidden } : {}),
    };
    if (next.timetableName === event.timetableName && next.timetableColor === event.timetableColor && next.timetableHidden === event.timetableHidden) {
      return event;
    }
    changed = true;
    return { ...next, updatedAt: now };
  });
  return { next: changed ? { ...data, events } : data, changed };
}

export function removeCourseGroup(data: PlannerData, id: string): { next: PlannerData; changed: boolean } {
  if (typeof id !== "string" || !id) throw invalid("Invalid timetable id");
  const events = data.events.filter(event => event.fixedCourse !== true || (event.timetableId || LEGACY_TIMETABLE_ID) !== id);
  const changed = events.length < data.events.length;
  return { next: changed ? { ...data, events } : data, changed };
}

export function removeCourseById(data: PlannerData, id: string): { next: PlannerData; changed: boolean } {
  if (typeof id !== "string" || !id) throw invalid("Invalid course id");
  const events = data.events.filter(event => !(event.fixedCourse === true && event.id === id));
  const changed = events.length < data.events.length;
  return { next: changed ? { ...data, events } : data, changed };
}
