type Json = Record<string, any>;

const LEGACY_TIMETABLE_ID = "legacy";
const COLORS = ["#e0987a", "#8faee8", "#8ec08c", "#b89bd9", "#deb96b", "#78bab3"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const DAY_MS = 86_400_000;

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function isClockTime(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const parseDayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const formatDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const sameWeekDate = (date: string, targetWeekday: number) => {
  const ms = parseDayMs(date);
  const current = new Date(ms).getUTCDay();
  const monIndex = (d: number) => (d + 6) % 7;
  return formatDay(ms + (monIndex(targetWeekday) - monIndex(current)) * DAY_MS);
};
const scopeMatches = (timetableIds: unknown, groupId: string) =>
  !Array.isArray(timetableIds) || timetableIds.length === 0 || timetableIds.includes(groupId);

export function normalizeOverrides(raw: unknown): { holidays: Json[]; daySwaps: Json[]; updatedAt?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { holidays: [], daySwaps: [] };
  const input = raw as Json;
  const holidays = Array.isArray(input.holidays) ? input.holidays.filter((h: Json) => h && isIsoDate(h.date)) : [];
  const daySwaps = Array.isArray(input.daySwaps)
    ? input.daySwaps.filter((s: Json) => s && isIsoDate(s.date) && Number.isInteger(Number(s.sourceWeekday)) && Number(s.sourceWeekday) >= 0 && Number(s.sourceWeekday) <= 6)
    : [];
  return { holidays, daySwaps, ...(typeof input.updatedAt === "string" ? { updatedAt: input.updatedAt } : {}) };
}

export function expandTimetableRange(data: Json, from: string, to: string): Json[] {
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return [];
  const overrides = normalizeOverrides(data.timetableOverrides);
  const holidays = new Map(overrides.holidays.map(h => [String(h.date), h]));
  const swaps = new Map(overrides.daySwaps.map(s => [String(s.date), s]));
  const results: Json[] = [];
  const courses = (data.events || []).filter((e: Json) => e && e.fixedCourse === true && !e.timetableHidden);
  const fromMs = parseDayMs(from);
  const toMs = Math.min(parseDayMs(to), fromMs + 180 * DAY_MS);

  for (let ms = fromMs; ms <= toMs; ms += DAY_MS) {
    const date = formatDay(ms);
    const holiday = holidays.get(date);
    const swap = swaps.get(date);
    for (const event of courses) {
      const groupId = String(event.timetableId || LEGACY_TIMETABLE_ID);
      if (holiday && scopeMatches(holiday.timetableIds, groupId)) continue;
      const excluded = new Set(Array.isArray(event.excludedDates) ? event.excludedDates : []);
      const rec = event.recurrence && typeof event.recurrence === "object" ? event.recurrence : null;
      const freq = rec?.frequency || "none";
      const isRecurring = freq === "weekly" || freq === "biweekly";
      const isRescheduled = Boolean(event.rescheduledFrom);
      const startDate = String(rec?.startDate || event.startDate || event.date || "");
      const endDate = String(rec?.endDate || "");
      const matches = (targetDate: string) => {
        if (!isIsoDate(startDate) || targetDate < startDate) return false;
        if (!isRecurring) return targetDate === startDate;
        if (endDate && targetDate > endDate) return false;
        const diffDays = Math.round((parseDayMs(targetDate) - parseDayMs(startDate)) / DAY_MS);
        return freq === "weekly" ? diffDays % 7 === 0 : diffDays % 14 === 0;
      };
      if (swap && scopeMatches(swap.timetableIds, groupId)) {
        if (isRescheduled && event.date === date) {
          results.push({ source: "course", id: event.id, title: event.title, date, startTime: event.startTime, endTime: event.endTime, details: event.details || "", rescheduledFrom: event.rescheduledFrom });
        } else if (isRecurring) {
          const refDate = sameWeekDate(date, Number(swap.sourceWeekday));
          if (!excluded.has(refDate) && matches(refDate)) {
            results.push({ source: "course", id: event.id, title: event.title, date, startTime: event.startTime, endTime: event.endTime, details: event.details || "", swappedFromWeekday: Number(swap.sourceWeekday) });
          }
        }
        continue;
      }
      if (!excluded.has(date) && matches(date)) {
        results.push({ source: "course", id: event.id, title: event.title, date, startTime: event.startTime, endTime: event.endTime, details: event.details || "", ...(isRescheduled ? { rescheduledFrom: event.rescheduledFrom } : {}) });
      }
    }
  }
  return results.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.startTime || "").localeCompare(String(b.startTime || "")));
}

export function listTimetableSnapshot(data: Json, from?: string, to?: string): Json {
  const courses = (data.events || []).filter((e: Json) => e && e.fixedCourse === true);
  const groupsMap = new Map<string, Json>();
  for (const c of courses) {
    const id = String(c.timetableId || LEGACY_TIMETABLE_ID);
    const existing = groupsMap.get(id) || { id, name: c.timetableName || "", color: c.timetableColor || COLORS[groupsMap.size % COLORS.length], hidden: c.timetableHidden === true, count: 0 };
    existing.count += 1;
    groupsMap.set(id, existing);
  }
  return {
    groups: [...groupsMap.values()],
    courses,
    overrides: normalizeOverrides(data.timetableOverrides),
    ...(from ? { expanded: expandTimetableRange(data, from, to || from) } : {}),
  };
}

export function upsertCourse(data: Json, input: Json, timestamp = new Date().toISOString()): { nextData: Json; course: Json } {
  const title = String(input.title || "").trim().slice(0, 300);
  const date = String(input.date || "");
  const startTime = String(input.startTime || "");
  const endTime = String(input.endTime || "");
  if (!title || !isIsoDate(date) || !isClockTime(startTime) || !isClockTime(endTime) || endTime <= startTime) {
    throw new Error("INVALID_COURSE_INPUT");
  }
  const events: Json[] = Array.isArray(data.events) ? [...data.events] : [];
  const existingIdx = input.courseId ? events.findIndex(e => e.fixedCourse && e.id === input.courseId) : -1;
  const repeat = input.repeat === "none" ? "none" : input.repeat === "biweekly" ? "biweekly" : "weekly";
  const endDate = input.endDate && isIsoDate(input.endDate) && input.endDate >= date ? input.endDate : undefined;
  const id = existingIdx >= 0 ? events[existingIdx].id : `course_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
  const prev = existingIdx >= 0 ? events[existingIdx] : {};
  const color = typeof input.timetableColor === "string" && COLOR_RE.test(input.timetableColor) ? input.timetableColor : (prev.timetableColor || COLORS[0]);
  const course: Json = {
    ...prev,
    id,
    title,
    date,
    startDate: date,
    endDate: date,
    startTime,
    endTime,
    category: "personal",
    details: String(input.details ?? prev.details ?? "").trim().slice(0, 2000),
    imported: true,
    fixedCourse: true,
    ...(repeat !== "none" ? {
      recurrence: { mode: "scheduled", frequency: repeat, startDate: date, startTime, durationMinutes: toMinutes(endTime) - toMinutes(startTime), ...(endDate ? { endDate } : {}) },
    } : {}),
    ...(input.timetableId && input.timetableId !== LEGACY_TIMETABLE_ID ? {
      timetableId: String(input.timetableId),
      timetableName: String(input.timetableName || prev.timetableName || "Timetable").slice(0, 120),
      timetableColor: color,
    } : prev.timetableId ? { timetableId: prev.timetableId, timetableName: prev.timetableName, timetableColor: color } : {}),
    createdAt: prev.createdAt || timestamp,
    updatedAt: timestamp,
  };
  if (repeat === "none") delete course.recurrence;
  if (existingIdx >= 0) events[existingIdx] = course;
  else events.push(course);
  return { nextData: { ...data, events }, course };
}

export function deleteCourse(data: Json, courseId: string, timestamp = new Date().toISOString()): Json {
  const events: Json[] = Array.isArray(data.events) ? data.events : [];
  if (!events.some(e => e.fixedCourse && e.id === courseId)) throw new Error("COURSE_NOT_FOUND");
  return {
    ...data,
    events: events.filter(e => e.id !== courseId),
    sync: { deleted: { ...(data.sync?.deleted || {}), [`events:${courseId}`]: timestamp } },
  };
}

export function skipCourse(data: Json, courseId: string, date: string, timestamp = new Date().toISOString()): Json {
  if (!isIsoDate(date)) throw new Error("INVALID_DATE");
  const events: Json[] = Array.isArray(data.events) ? data.events : [];
  const target = events.find(e => e.fixedCourse && e.id === courseId);
  if (!target) throw new Error("COURSE_NOT_FOUND");
  const isRecurring = Boolean(target.recurrence && target.recurrence.frequency !== "none");
  if (!isRecurring) return deleteCourse(data, courseId, timestamp);
  const excluded = [...new Set([...(Array.isArray(target.excludedDates) ? target.excludedDates : []), date])].sort();
  return { ...data, events: events.map(e => e.id === courseId ? { ...e, excludedDates: excluded, updatedAt: timestamp } : e) };
}

export function rescheduleCourse(data: Json, courseId: string, fromDate: string, toDate: string, startTime: string, endTime: string, details?: string, timestamp = new Date().toISOString()): Json {
  if (!isIsoDate(fromDate) || !isIsoDate(toDate) || !isClockTime(startTime) || !isClockTime(endTime) || endTime <= startTime) {
    throw new Error("INVALID_RESCHEDULE_INPUT");
  }
  const events: Json[] = Array.isArray(data.events) ? data.events : [];
  const source = events.find(e => e.fixedCourse && e.id === courseId);
  if (!source) throw new Error("COURSE_NOT_FOUND");
  const nextDetails = details !== undefined ? details.trim().slice(0, 2000) : (source.details || "");
  const isRecurring = Boolean(source.recurrence && source.recurrence.frequency !== "none");
  if (!isRecurring) {
    return { ...data, events: events.map(e => e.id === courseId ? { ...e, date: toDate, startDate: toDate, endDate: toDate, startTime, endTime, details: nextDetails, rescheduledFrom: e.rescheduledFrom || { eventId: courseId, date: fromDate }, updatedAt: timestamp } : e) };
  }
  const excluded = [...new Set([...(Array.isArray(source.excludedDates) ? source.excludedDates : []), fromDate])].sort();
  const makeup: Json = {
    id: `course_move_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`,
    title: source.title, date: toDate, startDate: toDate, endDate: toDate, startTime, endTime,
    category: source.category || "personal", details: nextDetails, imported: true, fixedCourse: true,
    ...(source.timetableId ? { timetableId: source.timetableId, timetableName: source.timetableName, timetableColor: source.timetableColor } : {}),
    rescheduledFrom: { eventId: source.id, date: fromDate }, createdAt: timestamp, updatedAt: timestamp,
  };
  return { ...data, events: [...events.map(e => e.id === courseId ? { ...e, excludedDates: excluded, updatedAt: timestamp } : e), makeup] };
}

export function setHolidays(data: Json, dates: string[], enabled: boolean, timetableIds?: string[], label?: string, timestamp = new Date().toISOString()): Json {
  const valid = [...new Set(dates.filter(isIsoDate))];
  if (!valid.length) throw new Error("INVALID_DATES");
  const cur = normalizeOverrides(data.timetableOverrides);
  const map = new Map(cur.holidays.map(h => [String(h.date), h]));
  for (const d of valid) {
    if (enabled) map.set(d, { date: d, ...(timetableIds?.length ? { timetableIds } : {}), ...(label ? { label: label.slice(0, 80) } : {}) });
    else map.delete(d);
  }
  return { ...data, timetableOverrides: { holidays: [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date))), daySwaps: cur.daySwaps, updatedAt: timestamp } };
}

export function setDaySwap(data: Json, date: string, sourceWeekday: number | null, timetableIds?: string[], label?: string, timestamp = new Date().toISOString()): Json {
  if (!isIsoDate(date)) throw new Error("INVALID_DATE");
  if (sourceWeekday !== null && (!Number.isInteger(sourceWeekday) || sourceWeekday < 0 || sourceWeekday > 6)) throw new Error("INVALID_WEEKDAY");
  const cur = normalizeOverrides(data.timetableOverrides);
  const map = new Map(cur.daySwaps.map(s => [String(s.date), s]));
  if (sourceWeekday === null) map.delete(date);
  else map.set(date, { date, sourceWeekday, ...(timetableIds?.length ? { timetableIds } : {}), ...(label ? { label: label.slice(0, 80) } : {}) });
  return { ...data, timetableOverrides: { holidays: cur.holidays, daySwaps: [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date))), updatedAt: timestamp } };
}

export function manageGroup(data: Json, timetableId: string, action: "update" | "delete", patch?: { name?: string; color?: string; hidden?: boolean }, timestamp = new Date().toISOString()): Json {
  const events: Json[] = Array.isArray(data.events) ? data.events : [];
  if (action === "delete") {
    const next = events.filter(e => !e.fixedCourse || String(e.timetableId || LEGACY_TIMETABLE_ID) !== timetableId);
    if (next.length === events.length) throw new Error("TIMETABLE_NOT_FOUND");
    return { ...data, events: next };
  }
  let changed = false;
  const next = events.map(e => {
    if (!e.fixedCourse || String(e.timetableId || LEGACY_TIMETABLE_ID) !== timetableId) return e;
    changed = true;
    return {
      ...e,
      ...(patch?.name ? { timetableName: patch.name.trim().slice(0, 120) } : {}),
      ...(patch?.color && COLOR_RE.test(patch.color) ? { timetableColor: patch.color } : {}),
      ...(patch?.hidden !== undefined ? { timetableHidden: patch.hidden } : {}),
      updatedAt: timestamp,
    };
  });
  if (!changed) throw new Error("TIMETABLE_NOT_FOUND");
  return { ...data, events: next };
}
