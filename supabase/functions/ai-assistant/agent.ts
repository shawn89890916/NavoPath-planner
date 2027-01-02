export type AgentEntity = "task" | "project" | "habit" | "note" | "memory" | "template" | "course" | "timetable" | "settings" | "integration" | "app" | "timer";

export type AgentOperation =
  | "create"
  | "update"
  | "schedule"
  | "reschedule"
  | "unschedule"
  | "complete"
  | "checkin"
  | "append_subtasks"
  | "archive"
  | "delete"
  | "skip_occurrence"
  | "reschedule_occurrence"
  | "set_holidays"
  | "set_day_swap"
  | "update_group"
  | "delete_group"
  | "update_settings"
  | "navigate"
  | "start"
  | "pause"
  | "ui_action"
  | "restore_entity";

export type AgentRisk = "auto" | "confirm" | "forbidden";
export type AgentSafetyLevel = "ask" | "approve" | "full";

export interface AgentCommand {
  id: string;
  entity: AgentEntity;
  operation: AgentOperation;
  targetId?: string;
  values?: Record<string, unknown>;
  reason?: string;
}

export interface AgentCommandDecision {
  command: AgentCommand;
  risk: AgentRisk;
  reason: string;
}

export interface AgentExecutionResult {
  data: Record<string, any>;
  settings: Record<string, any>;
  applied: Array<{
    commandId: string;
    entity: AgentEntity;
    operation: AgentOperation;
    targetId?: string;
    title: string;
    detail?: string;
    date?: string;
    start?: string;
    end?: string;
    projectName?: string;
    color?: string;
  }>;
  inverseCommands: AgentCommand[];
  clientActions: AgentCommand[];
  integrationCommands: AgentCommand[];
}

type BusyOccurrence = { start_at?: string; end_at?: string; start_date?: string; end_date?: string; all_day?: boolean; status?: string };

const DATA_COLLECTIONS: Partial<Record<AgentEntity, string>> = {
  task: "tasks",
  project: "projects",
  habit: "habits",
  note: "notes",
  memory: "aiMemories",
  template: "scheduleTemplates",
  course: "events",
};

const ALLOWED_OPERATIONS: Record<AgentEntity, Set<AgentOperation>> = {
  task: new Set(["create", "update", "schedule", "reschedule", "unschedule", "complete", "append_subtasks", "archive", "delete"]),
  project: new Set(["create", "update", "complete", "archive", "delete"]),
  habit: new Set(["create", "update", "checkin", "archive", "delete"]),
  note: new Set(["create", "update", "delete"]),
  memory: new Set(["create", "update", "archive", "delete"]),
  template: new Set(["create", "update", "delete"]),
  course: new Set(["create", "update", "delete", "skip_occurrence", "reschedule_occurrence"]),
  timetable: new Set(["set_holidays", "set_day_swap", "update_group", "delete_group"]),
  settings: new Set(["update_settings"]),
  integration: new Set(["update"]),
  app: new Set(["navigate", "ui_action"]),
  timer: new Set(["start", "pause"]),
};

const COSMETIC_SETTING_KEYS = new Set([
  "theme",
  "baseMode",
  "language",
  "timelineView",
  "defaultView",
  "voiceHudEnabled",
  "voiceHudShortcut",
]);

const COURSE_COLORS = ["#e0987a", "#8faee8", "#8ec08c", "#b89bd9", "#deb96b", "#78bab3"] as const;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_HEX_RE = /^#[0-9a-f]{6}$/i;
const LEGACY_TIMETABLE_ID = "legacy";

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE_RE.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function sameWeekDateUtc(date: string, targetWeekday: number): string {
  const ms = parseIsoDayUtc(date);
  const current = new Date(ms).getUTCDay();
  const monIndex = (d: number) => (d + 6) % 7;
  return formatIsoDayUtc(ms + (monIndex(targetWeekday) - monIndex(current)) * 86_400_000);
}

function scopeMatchesTimetable(timetableIds: unknown, groupId: string): boolean {
  if (!Array.isArray(timetableIds) || timetableIds.length === 0) return true;
  return timetableIds.includes(groupId);
}

const SENSITIVE_SETTING_RE = /(password|secret|token|api.?key|auth|account|identity|mcp|calendar.?url|ics.?url|baseurl)/i;
const RECURRENCE_RE = /recurrence/i;
const ID_RE = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_COMMANDS = 50;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export type AgentCommandBatch = { commands: AgentCommand[]; valid: boolean; reason?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value: unknown, max: number, fallback = "") {
  return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

function isQuarterHourTime(value: unknown): value is string {
  return typeof value === "string" && CLOCK.test(value) && Number(value.slice(3)) % 15 === 0;
}

function normalizeEngagementValue(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  const clamped = Math.min(100, Math.max(10, Math.round(num / 10) * 10));
  return clamped;
}

function computeEndFromStartAndDuration(start: string, durationMinutes: number) {
  const [hour, minute] = start.split(":").map(Number);
  const endMinutes = hour * 60 + minute + durationMinutes;
  return `${String(Math.floor(endMinutes / 60) % 24).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
}

function parseIsoDayUtc(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

function formatIsoDayUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function expandCalendarEventsForRange(
  events: Array<Record<string, any>>,
  fromArg?: string,
  toArg?: string,
  overridesRaw?: Record<string, any> | null,
): Array<Record<string, any>> {
  const DAY_MS = 86_400_000;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(fromArg || "") ? fromArg! : "";
  const to = /^\d{4}-\d{2}-\d{2}$/.test(toArg || "") ? toArg! : from;
  const result: Array<Record<string, any>> = [];
  const maxOccurrences = 500;
  const maxWindowDays = 180;
  const holidays = new Map<string, Record<string, any>>();
  const daySwaps = new Map<string, Record<string, any>>();
  if (overridesRaw && typeof overridesRaw === "object") {
    if (Array.isArray(overridesRaw.holidays)) {
      for (const h of overridesRaw.holidays) if (h && isIsoDate(h.date)) holidays.set(h.date, h);
    }
    if (Array.isArray(overridesRaw.daySwaps)) {
      for (const s of overridesRaw.daySwaps) if (s && isIsoDate(s.date) && Number.isInteger(Number(s.sourceWeekday))) daySwaps.set(s.date, s);
    }
  }

  for (const event of events) {
    if (!event || typeof event !== "object" || event.timetableHidden === true) continue;
    const baseDate = boundedText(event.startDate || event.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDate)) continue;
    const rec = isRecord(event.recurrence) ? event.recurrence : null;
    const freq = rec ? boundedText(rec.frequency, 20) : "none";
    const source = event.fixedCourse ? "course" : "event";
    const groupId = typeof event.timetableId === "string" && event.timetableId ? event.timetableId : LEGACY_TIMETABLE_ID;
    const excluded = new Set(Array.isArray(event.excludedDates) ? event.excludedDates.filter(isIsoDate) : []);
    const isRescheduled = Boolean(event.rescheduledFrom);
    const details = typeof event.details === "string" ? event.details.slice(0, 300) : "";

    const pushItem = (date: string, swappedFromWeekday?: number) => {
      if (result.length >= maxOccurrences) return;
      result.push({
        source,
        id: event.id,
        title: event.title,
        date,
        startTime: event.startTime || rec?.startTime || undefined,
        endTime: event.endTime || undefined,
        fixedCourse: Boolean(event.fixedCourse),
        ...(event.timetableId ? { timetableId: event.timetableId } : {}),
        ...(event.timetableName ? { timetableName: event.timetableName } : {}),
        ...(isRescheduled ? { rescheduledFrom: event.rescheduledFrom } : {}),
        ...(swappedFromWeekday !== undefined ? { swappedFromWeekday } : {}),
        ...(details ? { details } : {}),
      });
    };

    const allowedNormalDate = (date: string) => {
      if (excluded.has(date)) return false;
      if (event.fixedCourse) {
        const hol = holidays.get(date);
        if (hol && scopeMatchesTimetable(hol.timetableIds, groupId)) return false;
        const swap = daySwaps.get(date);
        if (swap && scopeMatchesTimetable(swap.timetableIds, groupId) && !isRescheduled) return false;
      }
      return true;
    };

    if (!rec || !freq || freq === "none") {
      if ((!from || baseDate >= from) && (!to || baseDate <= to) && allowedNormalDate(baseDate)) pushItem(baseDate);
      continue;
    }

    const recStart = /^\d{4}-\d{2}-\d{2}$/.test(String(rec.startDate || "")) ? String(rec.startDate) : baseDate;
    const recEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(rec.endDate || "")) ? String(rec.endDate) : "";
    const recCount = typeof rec.count === "number" && Number.isFinite(rec.count) && rec.count > 0 ? Math.min(365, Math.floor(rec.count)) : 0;
    const windowStart = from && from > recStart ? from : recStart;
    const defaultEnd = formatIsoDayUtc(parseIsoDayUtc(windowStart) + 30 * DAY_MS);
    let windowEnd = to || (recEnd && recEnd <= defaultEnd ? recEnd : defaultEnd);
    if (recEnd && recEnd < windowEnd) windowEnd = recEnd;
    if (parseIsoDayUtc(windowEnd) - parseIsoDayUtc(windowStart) > maxWindowDays * DAY_MS) {
      windowEnd = formatIsoDayUtc(parseIsoDayUtc(windowStart) + maxWindowDays * DAY_MS);
    }

    const startMs = parseIsoDayUtc(recStart);
    const startDateObj = new Date(startMs);
    const startWeekday = startDateObj.getUTCDay();
    const startDom = startDateObj.getUTCDate();
    let emitted = 0;

    if (!from && !to) {
      if (allowedNormalDate(recStart)) pushItem(recStart);
      continue;
    }

    const matchesRecDate = (dateStr: string) => {
      const ms = parseIsoDayUtc(dateStr);
      if (ms < startMs) return false;
      if (recEnd && dateStr > recEnd) return false;
      const day = new Date(ms);
      const weekday = day.getUTCDay();
      const diffDays = Math.round((ms - startMs) / DAY_MS);
      if (freq === "daily") return true;
      if (freq === "weekdays") return weekday >= 1 && weekday <= 5;
      if (freq === "weekends") return weekday === 0 || weekday === 6;
      if (freq === "weekly") return weekday === startWeekday;
      if (freq === "biweekly") return weekday === startWeekday && Math.floor(diffDays / 7) % 2 === 0;
      if (freq === "monthly") return day.getUTCDate() === startDom;
      return false;
    };

    for (let ms = startMs; ms <= parseIsoDayUtc(windowEnd) && result.length < maxOccurrences; ms += DAY_MS) {
      const dateStr = formatIsoDayUtc(ms);
      if (!matchesRecDate(dateStr)) continue;
      emitted += 1;
      if (dateStr >= windowStart && dateStr <= windowEnd && allowedNormalDate(dateStr)) pushItem(dateStr);
      if (recCount && emitted >= recCount) break;
    }

    if (event.fixedCourse && daySwaps.size > 0 && from) {
      const swapEnd = to || windowEnd;
      for (const [swapDate, swap] of daySwaps.entries()) {
        if (swapDate < from || swapDate > swapEnd) continue;
        if (!scopeMatchesTimetable(swap.timetableIds, groupId)) continue;
        const hol = holidays.get(swapDate);
        if (hol && scopeMatchesTimetable(hol.timetableIds, groupId)) continue;
        const refDate = sameWeekDateUtc(swapDate, Number(swap.sourceWeekday));
        if (!excluded.has(refDate) && matchesRecDate(refDate)) pushItem(swapDate, Number(swap.sourceWeekday));
      }
    }
  }
  return result;
}

function now() {
  return new Date().toISOString();
}

function clockMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function localDateTime(value: string, timeZone: string) {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
}

function absoluteLocalMinute(date: string, time: string) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 60_000) + clockMinutes(time);
}

function scheduleWouldConflict(
  data: Record<string, any>,
  targetId: string,
  date: string,
  start: string,
  end: string,
  busy: BusyOccurrence[],
  timeZone: string,
  ignoreRecordIds?: Set<string>,
  ignoreLegacySelf = false,
) {
  const requestStart = absoluteLocalMinute(date, start);
  let requestEnd = absoluteLocalMinute(date, end);
  if (requestEnd <= requestStart) requestEnd += 24 * 60;
  const overlaps = (otherStart: number, otherEnd: number) => requestStart < otherEnd && requestEnd > otherStart;
  for (const task of data.tasks || []) {
    for (const record of task.timelineRecords || []) {
      if (record.executionStatus && record.executionStatus !== "scheduled") continue;
      if (ignoreRecordIds && record.id && ignoreRecordIds.has(record.id)) continue;
      if (!record.scheduledDate || !record.scheduledStart || !record.scheduledEnd) continue;
      const otherStart = absoluteLocalMinute(record.scheduledDate, record.scheduledStart);
      let otherEnd = absoluteLocalMinute(record.scheduledEndDate || record.scheduledDate, record.scheduledEnd);
      if (otherEnd <= otherStart) otherEnd += 24 * 60;
      if (overlaps(otherStart, otherEnd)) return true;
    }
    if ((!ignoreLegacySelf || task.id !== targetId) && task.id !== targetId && task.scheduledDate && task.scheduledStart && task.scheduledEnd) {
      const otherStart = absoluteLocalMinute(task.scheduledDate, task.scheduledStart);
      let otherEnd = absoluteLocalMinute(task.scheduledDate, task.scheduledEnd);
      if (otherEnd <= otherStart) otherEnd += 24 * 60;
      if (overlaps(otherStart, otherEnd)) return true;
    }
  }
  for (const occurrence of busy) {
    if (occurrence.status === "cancelled") continue;
    if (occurrence.all_day) {
      const startDate = occurrence.start_date || "";
      const endDate = occurrence.end_date || startDate;
      if (date <= endDate && new Date(requestEnd * 60_000).toISOString().slice(0, 10) >= startDate) return true;
      continue;
    }
    if (!occurrence.start_at || !occurrence.end_at) continue;
    const occurrenceStart = localDateTime(occurrence.start_at, timeZone);
    const occurrenceEnd = localDateTime(occurrence.end_at, timeZone);
    const otherStart = absoluteLocalMinute(occurrenceStart.date, occurrenceStart.time);
    let otherEnd = absoluteLocalMinute(occurrenceEnd.date, occurrenceEnd.time);
    if (otherEnd <= otherStart) otherEnd += 24 * 60;
    if (overlaps(otherStart, otherEnd)) return true;
  }
  return false;
}

function generatedId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function normalizeAgentCommands(value: unknown, options: { allowInternalRestore?: boolean } = {}): AgentCommand[] {
  if (!Array.isArray(value)) return [];
  const commands: AgentCommand[] = [];
  for (const raw of value.slice(0, MAX_COMMANDS)) {
    if (!isRecord(raw)) continue;
    const id = boundedText(raw.id, 200);
    const entity = boundedText(raw.entity, 30) as AgentEntity;
    const operation = boundedText(raw.operation, 40) as AgentOperation;
    if (!ID_RE.test(id) || !Object.prototype.hasOwnProperty.call(ALLOWED_OPERATIONS, entity)) continue;
    if (operation === "restore_entity" && options.allowInternalRestore) {
      commands.push({ id, entity, operation, targetId: boundedText(raw.targetId, 200) || undefined, values: isRecord(raw.values) ? clone(raw.values) : undefined });
      continue;
    }
    if (!ALLOWED_OPERATIONS[entity].has(operation)) continue;
    const targetId = boundedText(raw.targetId, 200) || undefined;
    if (!["create", "update_settings", "navigate", "ui_action", "start", "pause", "set_holidays", "set_day_swap"].includes(operation) && !targetId) continue;
    commands.push({
      id,
      entity,
      operation,
      targetId,
      values: isRecord(raw.values) ? clone(raw.values) : {},
      reason: boundedText(raw.reason, 500) || undefined,
    });
  }
  return commands;
}

/** Validate a model batch before execution. Invalid entries must never be silently
 * dropped from a destructive batch: doing so could apply only part of the user's
 * requested operation. The permissive normalizer remains useful for read/display
 * paths and backwards-compatible callers. */
export function validateAgentCommandBatch(value: unknown, options: { allowInternalRestore?: boolean } = {}): AgentCommandBatch {
  if (!Array.isArray(value)) return { commands: [], valid: false, reason: "Commands must be an array" };
  if (value.length > MAX_COMMANDS) return { commands: [], valid: false, reason: `A command batch may contain at most ${MAX_COMMANDS} commands` };
  if (value.some((raw) => isRecord(raw) && raw.values !== undefined && !isRecord(raw.values))) return { commands: [], valid: false, reason: "Command values must be objects" };
  const commands = normalizeAgentCommands(value, options);
  if (commands.length !== value.length) return { commands: [], valid: false, reason: "Command batch contains an invalid or unsupported command" };
  if (new Set(commands.map((command) => command.id)).size !== commands.length) return { commands: [], valid: false, reason: "Command batch contains duplicate command ids" };
  return { commands, valid: true };
}

export function classifyAgentCommands(input: AgentCommand[]): AgentCommandDecision[] {
  const commands = normalizeAgentCommands(input);
  const createCount = commands.filter((command) => command.operation === "create").length;
  const memoryCreateCount = commands.filter((command) => command.entity === "memory" && command.operation === "create").length;
  const existingMutationCount = commands.filter((command) => !["create", "navigate", "ui_action", "start", "pause"].includes(command.operation)).length;
  const forceBatchConfirmation = createCount > 12 || existingMutationCount > 8 || memoryCreateCount > 4;

  return commands.map((command) => {
    const valueKeys = Object.keys(command.values || {});
    if (command.entity === "settings" && valueKeys.some((key) => key === "aiSafetyLevel" || SENSITIVE_SETTING_RE.test(key))) {
      return { command, risk: "forbidden", reason: "Sensitive account and credential settings are never available to AI." };
    }
    if (command.entity === "integration") {
      const validToggle = command.operation === "update" && typeof command.values?.enabled === "boolean" && valueKeys.every((key) => key === "enabled");
      return validToggle
        ? { command, risk: "confirm", reason: "External calendar changes require confirmation." }
        : { command, risk: "forbidden", reason: "AI may only enable or disable an existing external calendar; URLs and connection credentials stay manual." };
    }
    if (valueKeys.some((key) => /(?:password|secret|token|api.?key|authorization)/i.test(key))) {
      return { command, risk: "forbidden", reason: "Commands may not contain credentials or authorization material." };
    }
    if (command.operation === "update_settings") {
      const isCosmeticOnly = valueKeys.length > 0 && valueKeys.every((key) => COSMETIC_SETTING_KEYS.has(key));
      if (!isCosmeticOnly) {
        return { command, risk: "confirm", reason: "Destructive, archival, and settings changes require confirmation." };
      }
      return { command, risk: "auto", reason: "This is a reversible appearance or preference update." };
    }
    if (["delete", "delete_group", "archive"].includes(command.operation)) {
      return { command, risk: "confirm", reason: "Destructive, archival, and settings changes require confirmation." };
    }
    if (command.entity !== "course" && command.operation !== "create" && valueKeys.some((key) => RECURRENCE_RE.test(key))) {
      return { command, risk: "confirm", reason: "Recurrence changes require confirmation." };
    }
    if (forceBatchConfirmation && !["navigate", "ui_action", "start", "pause"].includes(command.operation)) {
      return { command, risk: "confirm", reason: "Bulk changes require confirmation." };
    }
    return { command, risk: "auto", reason: "This is a reversible, low-risk NavoPath action." };
  });
}

export function applyAgentSafetyLevel(decisions: AgentCommandDecision[], level: unknown): AgentCommandDecision[] {
  const safetyLevel = level === "ask" || level === "full" ? level : "approve";
  if (safetyLevel === "full") return decisions.map((decision) => decision.risk === "forbidden" ? decision : { ...decision, risk: "auto" });
  return decisions.map((decision) => {
    if (decision.risk === "forbidden" || decision.command.entity === "app") return decision;
    if (safetyLevel === "ask" && decision.risk === "auto") {
      return { ...decision, risk: "confirm", reason: "Approval is required for workspace changes." };
    }
    return decision;
  });
}

function titleFor(item: Record<string, any> | undefined, fallback: string) {
  return boundedText(item?.title ?? item?.content, 120, fallback);
}

function defaultEntity(entity: AgentEntity, values: Record<string, unknown>, timestamp: string): Record<string, any> {
  const title = boundedText(values.title, 300);
  switch (entity) {
    case "task": {
      if (!title) throw new Error("Task title is required");
      const id = generatedId("task");
      const engagement = normalizeEngagementValue(values.engagement);
      const completed = values.completed === true || values.executionStatus === "completed";
      const allDay = values.allDay === true;
      const scheduledDate = boundedText(values.scheduledDate ?? values.date, 10);
      const scheduledStart = allDay ? "" : boundedText(values.scheduledStart ?? values.start, 5);
      const rawEnd = allDay ? "" : boundedText(values.scheduledEnd ?? values.end, 5);
      const rawDuration = values.durationMinutes !== undefined ? Number(values.durationMinutes) : 0;
      let timelineRecords: Array<Record<string, any>> | undefined;
      let estimatedHours = Math.max(Number(values.estimatedHours) || (Number(values.durationMinutes) || 30) / 60, 0.25);

      if (!allDay && scheduledDate && scheduledStart && (rawEnd || rawDuration > 0)) {
        if (!isQuarterHourTime(scheduledStart)) throw new Error("SCHEDULE_TIME_MUST_USE_15_MINUTE_GRID");
        let scheduledEnd = rawEnd;
        let spanMinutes = rawDuration;
        if (scheduledEnd) {
          if (!isQuarterHourTime(scheduledEnd)) throw new Error("SCHEDULE_TIME_MUST_USE_15_MINUTE_GRID");
          spanMinutes = clockMinutes(scheduledEnd) - clockMinutes(scheduledStart);
          if (spanMinutes <= 0) spanMinutes += 24 * 60;
        } else {
          if (!Number.isFinite(rawDuration) || rawDuration < 15 || rawDuration > 1440 || rawDuration % 15 !== 0) {
            throw new Error("SCHEDULE_DURATION_MUST_USE_15_MINUTE_GRID");
          }
          scheduledEnd = computeEndFromStartAndDuration(scheduledStart, rawDuration);
        }
        estimatedHours = Math.max(spanMinutes / 60, 0.25);
        const executionStatus = values.executionStatus === "completed" || completed ? "completed" : "scheduled";
        timelineRecords = [{
          id: generatedId("record"),
          taskId: id,
          scheduledDate,
          scheduledStart,
          scheduledEnd,
          executionStatus,
          ...(engagement !== undefined ? { engagement } : {}),
          createdAt: timestamp,
        }];
      }

      const allDayDate = allDay ? (isIsoDate(scheduledDate) ? scheduledDate : timestamp.slice(0, 10)) : "";

      return {
        id,
        title,
        dueDate: boundedText(values.dueDate ?? values.date, 10, allDayDate || scheduledDate || timestamp.slice(0, 10)),
        category: boundedText(values.category, 20, "personal"),
        priority: values.priority ?? "medium",
        notes: boundedText(values.notes, 10_000),
        goalId: "",
        completed,
        ...(completed ? { completedAt: timestamp } : {}),
        ...(engagement !== undefined ? { engagement } : {}),
        ...(allDay ? { plannedForDate: allDayDate, scheduledDate: allDayDate, executionLane: undefined, executionStatus: completed ? "completed" : undefined } : {}),
        ...(timelineRecords ? { timelineRecords } : {}),
        projectId: boundedText(values.projectId, 200) || undefined,
        estimatedHours,
        subtasks: [],
        order: Date.now(),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    }
    case "project":
      if (!title) throw new Error("Project title is required");
      return { id: generatedId("project"), title, category: boundedText(values.category, 20, "project"), notes: boundedText(values.notes, 10_000), completed: false, order: Date.now(), createdAt: timestamp, updatedAt: timestamp };
    case "habit":
      if (!title) throw new Error("Habit title is required");
      return { id: generatedId("habit"), title, defaultDurationMinutes: Math.max(5, Math.min(1440, Number(values.defaultDurationMinutes) || 30)), notes: boundedText(values.notes, 10_000), frequencyRule: values.frequencyRule || "daily", activeWeekdays: Array.isArray(values.activeWeekdays) ? values.activeWeekdays : [1, 2, 3, 4, 5], archived: false, order: Date.now(), createdAt: timestamp, updatedAt: timestamp };
    case "note": {
      const content = boundedText(values.content, 20_000);
      if (!content) throw new Error("Note content is required");
      return { id: generatedId("note"), content, tags: Array.isArray(values.tags) ? values.tags.slice(0, 20).map((tag) => boundedText(tag, 80)).filter(Boolean) : [], createdAt: timestamp };
    }
    case "memory": {
      const content = boundedText(values.content, 2_000);
      if (!content) throw new Error("Memory content is required");
      return { id: generatedId("memory"), content, tags: Array.isArray(values.tags) ? values.tags.slice(0, 20).map((tag) => boundedText(tag, 80)).filter(Boolean) : [], source: "auto", pinned: false, archived: false, createdAt: timestamp, updatedAt: timestamp };
    }
    case "template":
      if (!title) throw new Error("Template title is required");
      return { id: generatedId("template"), title, slots: Array.isArray(values.slots) ? values.slots.slice(0, 48) : [], createdAt: timestamp, updatedAt: timestamp };
    case "course": {
      if (!title) throw new Error("Course title is required");
      const date = boundedText(values.date, 10);
      const startTime = boundedText(values.startTime ?? values.start, 5);
      const endTime = boundedText(values.endTime ?? values.end, 5);
      if (!isIsoDate(date) || !CLOCK.test(startTime) || !CLOCK.test(endTime) || endTime <= startTime) {
        throw new Error("Invalid course date or time");
      }
      const rawRepeat = boundedText(values.repeat ?? (isRecord(values.recurrence) ? values.recurrence.frequency : "weekly"), 20);
      const freq = rawRepeat === "none" ? "none" : rawRepeat === "biweekly" ? "biweekly" : "weekly";
      const endDate = boundedText(values.endDate ?? (isRecord(values.recurrence) ? values.recurrence.endDate : ""), 10);
      const durationMinutes = Math.max(1, clockMinutes(endTime) - clockMinutes(startTime));
      const timetableId = boundedText(values.timetableId, 100);
      const timetableName = boundedText(values.timetableName, 120);
      const timetableColor = boundedText(values.timetableColor, 7);
      return {
        id: generatedId("course"),
        title,
        date,
        startDate: date,
        endDate: date,
        startTime,
        endTime,
        category: "personal",
        details: boundedText(values.details ?? values.location, 2000),
        imported: true,
        fixedCourse: true,
        ...(freq !== "none" ? {
          recurrence: {
            mode: "scheduled",
            frequency: freq,
            startDate: date,
            startTime,
            durationMinutes,
            ...(isIsoDate(endDate) && endDate >= date ? { endDate } : {}),
          },
        } : {}),
        ...(timetableId && timetableId !== LEGACY_TIMETABLE_ID ? {
          timetableId,
          timetableName: timetableName || "Timetable",
          timetableColor: COLOR_HEX_RE.test(timetableColor) ? timetableColor : COURSE_COLORS[0],
        } : COLOR_HEX_RE.test(timetableColor) ? { timetableColor } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    }
    default:
      throw new Error(`Cannot create ${entity}`);
  }
}

function collectionFor(data: Record<string, any>, entity: AgentEntity) {
  const key = DATA_COLLECTIONS[entity];
  if (!key) throw new Error(`No collection for ${entity}`);
  if (!Array.isArray(data[key])) data[key] = [];
  return { key, collection: data[key] as Array<Record<string, any>> };
}

function syncDeletion(data: Record<string, any>, collectionKey: string, targetId: string, timestamp: string, deleted: boolean) {
  if (!isRecord(data.sync)) data.sync = {};
  if (!isRecord(data.sync.deleted)) data.sync.deleted = {};
  const key = `${collectionKey}:${targetId}`;
  if (deleted) data.sync.deleted[key] = timestamp;
  else delete data.sync.deleted[key];
}

function restoreCommand(command: AgentCommand, snapshot: Record<string, any> | null, collectionKey?: string): AgentCommand {
  return {
    id: `undo_${command.id}`,
    entity: command.entity,
    operation: "restore_entity",
    targetId: command.targetId || snapshot?.id,
    values: { snapshot: snapshot ? clone(snapshot) : null, collectionKey },
  };
}

function applyTaskCompletion(
  data: Record<string, any>,
  item: Record<string, any>,
  completed: boolean,
  timestamp: string,
  inverseCommands: AgentCommand[],
  commandId: string,
  options?: { recordId?: string; date?: string },
): { updated: Record<string, any>; matchedRecord: Record<string, any> | null } {
  const existingRecords = Array.isArray(item.timelineRecords) ? item.timelineRecords as Array<Record<string, any>> : null;
  const targetRecordId = options?.recordId || "";
  const targetDate = options?.date || "";
  let targetedSingleRecord = false;
  let matchedRecord: Record<string, any> | null = null;
  let nextRecords: Array<Record<string, any>> | undefined;

  if (existingRecords) {
    const exactMatch = targetRecordId ? existingRecords.find((r) => r && r.id === targetRecordId) : undefined;
    const dateMatches = !exactMatch && targetDate
      ? existingRecords.filter((r) => r && r.scheduledDate === targetDate && (!r.executionStatus || r.executionStatus === "scheduled" || r.executionStatus === "completed"))
      : [];
    targetedSingleRecord = Boolean(exactMatch);
    nextRecords = existingRecords.map((r) => {
      if (!r || r.executionStatus === "cancelled") return r;
      if (exactMatch) {
        if (r.id !== exactMatch.id) return r;
        const nextRec = { ...r, executionStatus: completed ? "completed" : "scheduled" };
        matchedRecord = nextRec;
        return nextRec;
      }
      if (dateMatches.length > 0) {
        if (!dateMatches.includes(r)) return r;
        const nextRec = { ...r, executionStatus: completed ? "completed" : "scheduled" };
        matchedRecord = nextRec;
        return nextRec;
      }
      if (r.executionStatus && r.executionStatus !== "scheduled" && r.executionStatus !== "completed") return r;
      const nextRec = { ...r, executionStatus: completed ? "completed" : "scheduled" };
      matchedRecord = nextRec;
      return nextRec;
    });
  }

  const activeRecords = (nextRecords || []).filter((r) => !r?.executionStatus || r.executionStatus === "scheduled" || r.executionStatus === "completed");
  const hasRecurrence = Boolean(item.recurrence && item.recurrence.frequency && item.recurrence.frequency !== "none");
  const taskCompleted = targetedSingleRecord
    ? (!hasRecurrence && activeRecords.length > 0 && activeRecords.every((r) => r.executionStatus === "completed"))
    : completed;

  const updated: Record<string, any> = {
    ...item,
    completed: taskCompleted,
    completedAt: taskCompleted ? timestamp : undefined,
    workflowStatus: taskCompleted ? "done" : (item.workflowStatus === "done" ? "doing" : item.workflowStatus),
    ...(nextRecords ? { timelineRecords: nextRecords } : {}),
    ...(!targetedSingleRecord && item.executionStatus ? { executionStatus: completed ? "completed" : "scheduled" } : {}),
    updatedAt: timestamp,
  };

  if (typeof item.id === "string" && item.id.startsWith("habit-task-") && Array.isArray(data.habits)) {
    for (const habit of data.habits) {
      if (!habit?.id) continue;
      const prefix = `habit-task-${habit.id}-`;
      if (item.id.startsWith(prefix)) {
        const habitDate = item.id.slice(prefix.length);
        if (/^\d{4}-\d{2}-\d{2}$/.test(habitDate)) {
          const states = Array.isArray(data.habitDailyStates) ? data.habitDailyStates as Array<Record<string, any>> : (data.habitDailyStates = []);
          const idx = states.findIndex((s) => s.habitId === habit.id && s.date === habitDate);
          const prevHabitState = idx === -1 ? null : clone(states[idx]);
          const nextHabitState = {
            ...(prevHabitState || {}),
            id: prevHabitState?.id || generatedId("habit_state"),
            habitId: habit.id,
            date: habitDate,
            completed: taskCompleted,
            completedAt: taskCompleted ? timestamp : undefined,
            createdAt: prevHabitState?.createdAt || timestamp,
            updatedAt: timestamp,
          };
          if (idx === -1) states.push(nextHabitState); else states[idx] = nextHabitState;
          inverseCommands.unshift(restoreCommand({ id: `${commandId}_habit`, entity: "habit", operation: "checkin", targetId: nextHabitState.id }, prevHabitState, "habitDailyStates"));
        }
        break;
      }
    }
  }

  return { updated, matchedRecord };
}

export function executeAgentCommands(
  originalData: Record<string, any>,
  originalSettings: Record<string, any>,
  input: AgentCommand[],
  options: { allowInternalRestore?: boolean; timestamp?: string; busyOccurrences?: BusyOccurrence[]; timezone?: string; integrations?: Array<Record<string, any>> } = {},
): AgentExecutionResult {
  const batch = validateAgentCommandBatch(input, { allowInternalRestore: options.allowInternalRestore });
  if (!batch.valid) throw new Error(`INVALID_COMMAND_BATCH: ${batch.reason}`);
  const commands = batch.commands;
  const data = clone(originalData);
  const settings = clone(originalSettings);
  const applied: AgentExecutionResult["applied"] = [];
  const inverseCommands: AgentCommand[] = [];
  const clientActions: AgentCommand[] = [];
  const integrationCommands: AgentCommand[] = [];
  const timestamp = options.timestamp || now();
  const createdIdsByCommand = new Map<string, { id: string; title: string }>();
  const projectMeta = (projectId?: string) => {
    if (!projectId) return {};
    const project = (data.projects || []).find((p: Record<string, any>) => p.id === projectId);
    if (!project) return {};
    return {
      ...(typeof project.title === "string" && project.title ? { projectName: project.title.slice(0, 80) } : {}),
      ...(typeof project.color === "string" && project.color ? { color: project.color.slice(0, 32) } : {}),
    };
  };

  for (const command of commands) {
    if (command.operation === "navigate" || command.operation === "ui_action" || command.entity === "timer") {
      let resolvedCommand = command;
      let label = command.reason || command.operation;
      let detail: string | undefined;
      if (command.entity === "timer" && command.operation === "start") {
        let targetId = command.targetId;
        const fromCmdId = boundedText(command.values?.fromCommandId, 200);
        const taskTitle = boundedText(command.values?.taskTitle, 300);
        if (!targetId && fromCmdId && createdIdsByCommand.has(fromCmdId)) {
          const ref = createdIdsByCommand.get(fromCmdId)!;
          targetId = ref.id;
          label = ref.title;
        } else if (!targetId && taskTitle) {
          const found = (data.tasks || []).find((t: Record<string, any>) => String(t.title || "").trim().toLowerCase() === taskTitle.toLowerCase());
          if (found) {
            targetId = found.id;
            label = titleFor(found, taskTitle);
          }
        } else if (targetId) {
          const found = (data.tasks || []).find((t: Record<string, any>) => t.id === targetId);
          if (found) label = titleFor(found, label);
        }
        resolvedCommand = { ...command, ...(targetId ? { targetId } : {}) };
        detail = command.values?.fromCommandId ? "Started timer" : undefined;
      } else if (command.operation === "navigate") {
        const vals = command.values || {};
        if (vals.mode === "planning") label = "Planning";
        else if (vals.mode === "execute") label = "Execute";
        else if (typeof vals.view === "string") label = vals.view;
        else if (typeof vals.settingsCategory === "string") label = vals.settingsCategory;
        else if (typeof vals.openPanel === "string") label = vals.openPanel;
        else if (typeof vals.date === "string") label = vals.date;
      } else if (command.operation === "ui_action") {
        const vals = command.values || {};
        if (typeof vals.action === "string") label = vals.action;
        if (typeof vals.theme === "string") detail = vals.theme;
        else if (typeof vals.language === "string") detail = vals.language;
      }
      clientActions.push(resolvedCommand);
      applied.push({
        commandId: command.id,
        entity: command.entity,
        operation: command.operation,
        targetId: resolvedCommand.targetId,
        title: label,
        ...(detail ? { detail } : {}),
      });
      continue;
    }
    if (command.entity === "integration") {
      const source = (options.integrations || []).find((item) => item.id === command.targetId);
      if (!source) throw new Error(`integration not found: ${command.targetId}`);
      if (typeof command.values?.enabled !== "boolean") throw new Error("Integration enabled state is required");
      integrationCommands.push(command);
      inverseCommands.unshift({ id: `undo_${command.id}`, entity: "integration", operation: "update", targetId: command.targetId, values: { enabled: Boolean(source.enabled) } });
      applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, targetId: command.targetId, title: boundedText(source.name, 120, "External calendar") });
      continue;
    }
    if (command.operation === "update_settings") {
      const patch = command.values || {};
      const previous = Object.fromEntries(Object.keys(patch).map((key) => [key, settings[key]]));
      Object.assign(settings, patch);
      inverseCommands.unshift({ id: `undo_${command.id}`, entity: "settings", operation: "restore_entity", values: { snapshot: previous } });
      applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, title: "Settings" });
      continue;
    }
    if (command.operation === "restore_entity") {
      if (!options.allowInternalRestore) continue;
      if (command.entity === "settings") {
        Object.assign(settings, isRecord(command.values?.snapshot) ? command.values?.snapshot : {});
        applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, title: "Settings" });
        continue;
      }
      if (command.entity === "timetable") {
        const snap = command.values?.snapshot;
        if (command.values?.collectionKey === "timetableOverrides") {
          data.timetableOverrides = isRecord(snap) ? clone(snap) : { holidays: [], daySwaps: [] };
        } else if (Array.isArray(snap)) {
          data.events = clone(snap);
        }
        applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, targetId: command.targetId, title: "Timetable" });
        continue;
      }
      const collectionKey = boundedText(command.values?.collectionKey, 80) || DATA_COLLECTIONS[command.entity];
      if (!collectionKey) continue;
      if (!Array.isArray(data[collectionKey])) data[collectionKey] = [];
      const snapshot = isRecord(command.values?.snapshot) ? clone(command.values?.snapshot as Record<string, any>) : null;
      const targetId = command.targetId || boundedText(snapshot?.id, 200);
      const index = data[collectionKey].findIndex((item: Record<string, any>) => item.id === targetId);
      if (snapshot) {
        if (index === -1) data[collectionKey].push(snapshot);
        else data[collectionKey][index] = snapshot;
        syncDeletion(data, collectionKey, targetId, timestamp, false);
      } else if (index !== -1) data[collectionKey].splice(index, 1);
      if (!snapshot && targetId) syncDeletion(data, collectionKey, targetId, timestamp, true);
      applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, targetId, title: titleFor(snapshot || undefined, targetId || command.entity) });
      continue;
    }

    if (command.operation === "checkin" && command.entity === "habit") {
      const { collection } = collectionFor(data, "habit");
      if (!command.targetId || !collection.some(habit => habit.id === command.targetId)) {
        throw new Error(`habit not found: ${command.targetId}`);
      }
      const states = Array.isArray(data.habitDailyStates) ? data.habitDailyStates as Array<Record<string, any>> : (data.habitDailyStates = []);
      const date = command.values?.date ?? localDateTime(timestamp, options.timezone || "UTC").date;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
        throw new Error("Invalid habit check-in date");
      }
      const existingIndex = states.findIndex((state) => state.habitId === command.targetId && state.date === date);
      const previous = existingIndex === -1 ? null : clone(states[existingIndex]);
      const next = { ...(previous || {}), id: previous?.id || generatedId("habit_state"), habitId: command.targetId, date, completed: command.values?.completed !== false, completedAt: command.values?.completed === false ? undefined : timestamp, createdAt: previous?.createdAt || timestamp, updatedAt: timestamp };
      if (existingIndex === -1) states.push(next); else states[existingIndex] = next;
      inverseCommands.unshift(restoreCommand({ ...command, targetId: next.id, entity: "habit" }, previous, "habitDailyStates"));
      applied.push({ commandId: command.id, entity: command.entity, operation: command.operation, targetId: command.targetId, title: date });
      continue;
    }

    if (command.entity === "timetable") {
      if (!Array.isArray(data.events)) data.events = [];
      if (command.operation === "set_holidays") {
        const prevOverrides = isRecord(data.timetableOverrides) ? clone(data.timetableOverrides) : { holidays: [], daySwaps: [] };
        const current = {
          holidays: Array.isArray(prevOverrides.holidays) ? [...prevOverrides.holidays] : [],
          daySwaps: Array.isArray(prevOverrides.daySwaps) ? [...prevOverrides.daySwaps] : [],
        };
        const map = new Map<string, Record<string, any>>(current.holidays.filter((h: any) => h && isIsoDate(h.date)).map((h: any) => [h.date, h]));
        const dates: string[] = [];
        if (Array.isArray(command.values?.dates)) {
          for (const d of command.values.dates) if (isIsoDate(d)) dates.push(d);
        } else if (isIsoDate(command.values?.from) && isIsoDate(command.values?.to) && command.values.from <= command.values.to) {
          let cur = command.values.from;
          for (let i = 0; i < 180 && cur <= command.values.to; i++) {
            dates.push(cur);
            cur = formatIsoDayUtc(parseIsoDayUtc(cur) + 86_400_000);
          }
        } else if (isIsoDate(command.values?.date)) {
          dates.push(command.values.date);
        }
        if (!dates.length) throw new Error("Holiday dates are required");
        const enabled = command.values?.enabled !== false;
        const scopedIds = Array.isArray(command.values?.timetableIds)
          ? [...new Set(command.values.timetableIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0))]
          : [];
        const label = boundedText(command.values?.label, 80);
        for (const d of dates) {
          if (enabled) map.set(d, { date: d, ...(scopedIds.length ? { timetableIds: scopedIds } : {}), ...(label ? { label } : {}) });
          else map.delete(d);
        }
        data.timetableOverrides = {
          holidays: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
          daySwaps: current.daySwaps,
          updatedAt: timestamp,
        };
        inverseCommands.unshift({ id: `undo_${command.id}`, entity: "timetable", operation: "restore_entity", values: { snapshot: prevOverrides, collectionKey: "timetableOverrides" } });
        applied.push({ commandId: command.id, entity: "timetable", operation: "set_holidays", title: `${enabled ? "Holidays" : "Restore"} (${dates.length}d)` });
        continue;
      }
      if (command.operation === "set_day_swap") {
        const date = boundedText(command.values?.date, 10);
        if (!isIsoDate(date)) throw new Error("Valid swap date is required");
        const rawWd = command.values?.sourceWeekday;
        const sourceWeekday = rawWd === null ? null : Number(rawWd);
        if (sourceWeekday !== null && (!Number.isInteger(sourceWeekday) || sourceWeekday < 0 || sourceWeekday > 6)) {
          throw new Error("sourceWeekday must be 0..6 or null");
        }
        const prevOverrides = isRecord(data.timetableOverrides) ? clone(data.timetableOverrides) : { holidays: [], daySwaps: [] };
        const current = {
          holidays: Array.isArray(prevOverrides.holidays) ? [...prevOverrides.holidays] : [],
          daySwaps: Array.isArray(prevOverrides.daySwaps) ? [...prevOverrides.daySwaps] : [],
        };
        const map = new Map<string, Record<string, any>>(current.daySwaps.filter((s: any) => s && isIsoDate(s.date)).map((s: any) => [s.date, s]));
        if (sourceWeekday === null) map.delete(date);
        else {
          const scopedIds = Array.isArray(command.values?.timetableIds)
            ? [...new Set(command.values.timetableIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0))]
            : [];
          const label = boundedText(command.values?.label, 80);
          map.set(date, { date, sourceWeekday, ...(scopedIds.length ? { timetableIds: scopedIds } : {}), ...(label ? { label } : {}) });
        }
        data.timetableOverrides = {
          holidays: current.holidays,
          daySwaps: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)),
          updatedAt: timestamp,
        };
        inverseCommands.unshift({ id: `undo_${command.id}`, entity: "timetable", operation: "restore_entity", values: { snapshot: prevOverrides, collectionKey: "timetableOverrides" } });
        applied.push({ commandId: command.id, entity: "timetable", operation: "set_day_swap", title: date });
        continue;
      }
      if (command.operation === "update_group" && command.targetId) {
        const prevEvents = clone(data.events);
        const name = typeof command.values?.name === "string" ? boundedText(command.values.name, 120) : undefined;
        const color = typeof command.values?.color === "string" && COLOR_HEX_RE.test(command.values.color) ? command.values.color : undefined;
        const hidden = typeof command.values?.hidden === "boolean" ? command.values.hidden : undefined;
        let changed = false;
        data.events = data.events.map((event: Record<string, any>) => {
          if (!event.fixedCourse || (event.timetableId || LEGACY_TIMETABLE_ID) !== command.targetId) return event;
          changed = true;
          return {
            ...event,
            ...(name ? { timetableName: name } : {}),
            ...(color ? { timetableColor: color } : {}),
            ...(hidden !== undefined ? { timetableHidden: hidden } : {}),
            updatedAt: timestamp,
          };
        });
        if (!changed) throw new Error(`timetable not found: ${command.targetId}`);
        inverseCommands.unshift({ id: `undo_${command.id}`, entity: "timetable", operation: "restore_entity", values: { snapshot: prevEvents } });
        applied.push({ commandId: command.id, entity: "timetable", operation: "update_group", targetId: command.targetId, title: name || command.targetId });
        continue;
      }
      if (command.operation === "delete_group" && command.targetId) {
        const prevEvents = clone(data.events);
        const nextEvents = data.events.filter((event: Record<string, any>) => !event.fixedCourse || (event.timetableId || LEGACY_TIMETABLE_ID) !== command.targetId);
        if (nextEvents.length === data.events.length) throw new Error(`timetable not found: ${command.targetId}`);
        data.events = nextEvents;
        inverseCommands.unshift({ id: `undo_${command.id}`, entity: "timetable", operation: "restore_entity", values: { snapshot: prevEvents } });
        applied.push({ commandId: command.id, entity: "timetable", operation: "delete_group", targetId: command.targetId, title: command.targetId });
        continue;
      }
      throw new Error(`Unsupported timetable operation: ${command.operation}`);
    }

    const { key, collection } = collectionFor(data, command.entity);
    if (command.operation === "create") {
      const item = defaultEntity(command.entity, command.values || {}, timestamp);
      if (command.entity === "task" && Array.isArray(item.timelineRecords) && item.timelineRecords.length > 0) {
        const record = item.timelineRecords[0];
        if (record.executionStatus === "scheduled" && scheduleWouldConflict(data, item.id, record.scheduledDate, record.scheduledStart, record.scheduledEnd, options.busyOccurrences || [], options.timezone || "UTC")) {
          throw new Error("SCHEDULE_CONFLICT");
        }
      }
      collection.push(item);
      createdIdsByCommand.set(command.id, { id: item.id, title: titleFor(item, command.entity) });
      syncDeletion(data, key, item.id, timestamp, false);
      inverseCommands.unshift(restoreCommand({ ...command, targetId: item.id }, null, key));
      const rec = Array.isArray(item.timelineRecords) && item.timelineRecords.length > 0 ? item.timelineRecords[item.timelineRecords.length - 1] : null;
      const isAllDayCreated = command.entity === "task" && Boolean(item.scheduledDate && !item.scheduledStart && !item.scheduledEnd && !rec);
      applied.push({
        commandId: command.id,
        entity: command.entity,
        operation: command.operation,
        targetId: item.id,
        title: titleFor(item, command.entity),
        ...(command.entity === "task" && rec ? { date: rec.scheduledDate, start: rec.scheduledStart, end: rec.scheduledEnd } : {}),
        ...(isAllDayCreated ? { date: item.scheduledDate, detail: "allDay" } : {}),
        ...(command.entity === "course" ? { date: item.date, start: item.startTime, end: item.endTime, ...(item.details ? { detail: String(item.details).slice(0, 80) } : {}) } : {}),
        ...(command.entity === "task" && !rec && !isAllDayCreated && item.dueDate ? { date: item.dueDate } : {}),
        ...(command.entity === "task" ? projectMeta(item.projectId) : {}),
      });
      continue;
    }

    const index = collection.findIndex((item) => item.id === command.targetId);
    if (index === -1) throw new Error(`${command.entity} not found: ${command.targetId}`);
    const previous = clone(collection[index]);
    const item = collection[index];

    if (command.operation === "delete") {
      collection.splice(index, 1);
      syncDeletion(data, key, command.targetId!, timestamp, true);
    }
    else if (command.operation === "archive") collection[index] = { ...item, archived: true, completed: command.entity === "project" ? true : item.completed, updatedAt: timestamp };
    else if (command.operation === "complete") {
      const completedFlag = command.values?.completed !== false;
      if (command.entity === "task") {
        const recordId = boundedText(command.values?.recordId, 200) || undefined;
        const date = boundedText(command.values?.date, 10) || undefined;
        collection[index] = applyTaskCompletion(data, item, completedFlag, timestamp, inverseCommands, command.id, { recordId, date }).updated;
      } else {
        collection[index] = { ...item, completed: completedFlag, completedAt: completedFlag ? timestamp : undefined, updatedAt: timestamp };
      }
    }
    else if (command.operation === "append_subtasks" && command.entity === "task") {
      const subtasks = Array.isArray(command.values?.subtasks) ? command.values?.subtasks as Array<Record<string, unknown>> : [];
      collection[index] = { ...item, subtasks: [...(item.subtasks || []), ...subtasks.slice(0, 20).map((subtask, order) => ({ id: generatedId("subtask"), title: boundedText(subtask.title, 300), completed: false, done: false, order: (item.subtasks || []).length + order, createdAt: timestamp })).filter((subtask) => subtask.title)], updatedAt: timestamp };
    } else if ((command.operation === "schedule" || command.operation === "reschedule") && command.entity === "task") {
      const recordId = boundedText(command.values?.recordId, 200);
      const executionStatus = command.values?.executionStatus === "completed" ? "completed" : "scheduled";
      const replaceExisting = command.operation === "reschedule" || (executionStatus === "scheduled" && command.values?.keepExisting !== true);
      const existingRecords = Array.isArray(item.timelineRecords) ? item.timelineRecords as Array<Record<string, any>> : [];
      const toReplace = replaceExisting
        ? existingRecords.filter((record) => (!record.executionStatus || record.executionStatus === "scheduled") && (!recordId || record.id === recordId))
        : [];
      const sourceRecord = toReplace[toReplace.length - 1];
      if (command.values?.allDay === true) {
        const allDayDate = boundedText(command.values?.date ?? command.values?.scheduledDate, 10, sourceRecord?.scheduledDate || item.scheduledDate || item.dueDate || timestamp.slice(0, 10));
        const retainedRecords = existingRecords.filter((record) => !toReplace.includes(record));
        const prevScheduledDate = sourceRecord?.scheduledDate || item.scheduledDate;
        const nextDueDate = !item.dueDate || (replaceExisting && item.dueDate === prevScheduledDate) ? allDayDate : item.dueDate;
        collection[index] = {
          ...item,
          dueDate: nextDueDate,
          plannedForDate: allDayDate,
          executionLane: undefined,
          scheduledDate: allDayDate,
          scheduledStart: undefined,
          scheduledEnd: undefined,
          executionStatus: item.completed ? "completed" : undefined,
          timelineRecords: retainedRecords,
          updatedAt: timestamp,
        };
      } else {
      let preservedDuration = 0;
      if (sourceRecord?.scheduledStart && sourceRecord?.scheduledEnd) {
        preservedDuration = clockMinutes(sourceRecord.scheduledEnd) - clockMinutes(sourceRecord.scheduledStart);
        if (preservedDuration <= 0) preservedDuration += 24 * 60;
      } else if (item.scheduledStart && item.scheduledEnd) {
        preservedDuration = clockMinutes(item.scheduledEnd) - clockMinutes(item.scheduledStart);
        if (preservedDuration <= 0) preservedDuration += 24 * 60;
      } else if (typeof item.estimatedHours === "number" && Number.isFinite(item.estimatedHours) && item.estimatedHours > 0) {
        preservedDuration = Math.max(15, Math.min(1440, Math.round((item.estimatedHours * 60) / 15) * 15));
      }
      const date = boundedText(command.values?.date ?? command.values?.scheduledDate, 10, sourceRecord?.scheduledDate || item.scheduledDate || item.dueDate || timestamp.slice(0, 10));
      const start = boundedText(command.values?.start ?? command.values?.scheduledStart, 5, sourceRecord?.scheduledStart || item.scheduledStart || "09:00");
      const rawDuration = command.values?.durationMinutes !== undefined && command.values?.durationMinutes !== null && command.values?.durationMinutes !== ""
        ? Number(command.values.durationMinutes)
        : (preservedDuration > 0 ? preservedDuration : 30);
      const duration = Math.max(15, Math.min(1440, Math.round(rawDuration / 15) * 15));
      if (!isQuarterHourTime(start)) throw new Error("SCHEDULE_TIME_MUST_USE_15_MINUTE_GRID");
      if (command.values?.durationMinutes !== undefined && command.values?.durationMinutes !== null && command.values?.durationMinutes !== "" && (Number(command.values.durationMinutes) < 15 || Number(command.values.durationMinutes) > 1440 || Number(command.values.durationMinutes) % 15 !== 0)) {
        throw new Error("SCHEDULE_DURATION_MUST_USE_15_MINUTE_GRID");
      }
      const rawEnd = boundedText(command.values?.end ?? command.values?.scheduledEnd, 5);
      if (rawEnd && !isQuarterHourTime(rawEnd)) throw new Error("SCHEDULE_TIME_MUST_USE_15_MINUTE_GRID");
      const end = rawEnd || computeEndFromStartAndDuration(start, duration);
      const engagement = normalizeEngagementValue(command.values?.engagement);
      const ignoreIds = new Set(toReplace.map((r) => String(r.id)).filter(Boolean));
      if (executionStatus === "scheduled" && scheduleWouldConflict(data, item.id, date, start, end, options.busyOccurrences || [], options.timezone || "UTC", ignoreIds.size ? ignoreIds : undefined, replaceExisting)) {
        throw new Error("SCHEDULE_CONFLICT");
      }
      const nextCompleted = executionStatus === "completed" && command.values?.completed !== false ? true : item.completed;
      const retainedRecords = replaceExisting
        ? existingRecords.filter((record) => !toReplace.includes(record))
        : existingRecords;
      const prevScheduledDate = sourceRecord?.scheduledDate || item.scheduledDate;
      const nextDueDate = !item.dueDate || (replaceExisting && item.dueDate === prevScheduledDate) ? date : item.dueDate;
      collection[index] = {
        ...item,
        dueDate: nextDueDate,
        ...(replaceExisting ? { scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined } : {}),
        completed: nextCompleted,
        ...(nextCompleted && !item.completedAt ? { completedAt: timestamp } : {}),
        ...(engagement !== undefined ? { engagement } : {}),
        timelineRecords: [...retainedRecords, {
          id: generatedId("record"),
          taskId: item.id,
          scheduledDate: date,
          scheduledStart: start,
          scheduledEnd: end,
          executionStatus,
          ...(engagement !== undefined ? { engagement } : {}),
          createdAt: timestamp,
        }],
        updatedAt: timestamp,
      };
      }
    } else if (command.operation === "unschedule" && command.entity === "task") {
      const recordId = boundedText(command.values?.recordId, 200);
      collection[index] = { ...item, timelineRecords: (item.timelineRecords || []).filter((record: Record<string, any>) => record.executionStatus !== "scheduled" || (recordId && record.id !== recordId)), scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, updatedAt: timestamp };
    } else if (command.operation === "skip_occurrence" && command.entity === "course") {
      if (!item.fixedCourse) throw new Error(`course not found: ${command.targetId}`);
      const dates: string[] = [];
      if (Array.isArray(command.values?.dates)) {
        for (const d of command.values.dates) if (isIsoDate(d)) dates.push(d);
      } else if (isIsoDate(command.values?.date)) {
        dates.push(command.values.date);
      }
      if (!dates.length) throw new Error("Skip date is required");
      const isRecurring = Boolean(item.recurrence && item.recurrence.frequency !== "none");
      if (!isRecurring) {
        collection.splice(index, 1);
        syncDeletion(data, key, command.targetId!, timestamp, true);
      } else {
        const excluded = [...new Set([...(Array.isArray(item.excludedDates) ? item.excludedDates : []), ...dates])].sort();
        collection[index] = { ...item, excludedDates: excluded, updatedAt: timestamp };
      }
    } else if (command.operation === "reschedule_occurrence" && command.entity === "course") {
      if (!item.fixedCourse) throw new Error(`course not found: ${command.targetId}`);
      const fromDate = boundedText(command.values?.fromDate, 10);
      const toDate = boundedText(command.values?.toDate ?? command.values?.date, 10);
      const startTime = boundedText(command.values?.startTime ?? command.values?.start, 5, item.startTime || "09:00");
      const endTime = boundedText(command.values?.endTime ?? command.values?.end, 5, item.endTime || "10:00");
      if (!isIsoDate(fromDate) || !isIsoDate(toDate) || !CLOCK.test(startTime) || !CLOCK.test(endTime) || endTime <= startTime) {
        throw new Error("Invalid course reschedule values");
      }
      const details = command.values?.details !== undefined ? boundedText(command.values.details, 2000) : (command.values?.location !== undefined ? boundedText(command.values.location, 2000) : item.details || "");
      const isRecurring = Boolean(item.recurrence && item.recurrence.frequency !== "none");
      if (!isRecurring) {
        collection[index] = { ...item, date: toDate, startDate: toDate, endDate: toDate, startTime, endTime, details, rescheduledFrom: item.rescheduledFrom || { eventId: item.id, date: fromDate }, updatedAt: timestamp };
      } else {
        const excluded = [...new Set([...(Array.isArray(item.excludedDates) ? item.excludedDates : []), fromDate])].sort();
        collection[index] = { ...item, excludedDates: excluded, updatedAt: timestamp };
        const makeup = {
          id: generatedId("course_move"),
          title: item.title,
          date: toDate,
          startDate: toDate,
          endDate: toDate,
          startTime,
          endTime,
          category: item.category || "personal",
          details,
          imported: true,
          fixedCourse: true,
          ...(item.timetableId ? { timetableId: item.timetableId } : {}),
          ...(item.timetableName ? { timetableName: item.timetableName } : {}),
          ...(item.timetableColor ? { timetableColor: item.timetableColor } : {}),
          rescheduledFrom: { eventId: item.id, date: fromDate },
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        collection.push(makeup);
        inverseCommands.unshift(restoreCommand({ ...command, id: `makeup_${command.id}`, targetId: makeup.id }, null, key));
      }
    } else if (command.operation === "update") {
      const patch = { ...(command.values || {}) };
      if (command.entity === "task" && Object.prototype.hasOwnProperty.call(patch, "allDay")) {
        const wantsAllDay = patch.allDay === true;
        delete patch.allDay;
        if (wantsAllDay) {
          const allDayDate = boundedText(patch.date ?? patch.scheduledDate, 10, item.scheduledDate || item.dueDate || timestamp.slice(0, 10));
          delete patch.date;
          patch.plannedForDate = allDayDate;
          patch.scheduledDate = allDayDate;
          patch.scheduledStart = undefined;
          patch.scheduledEnd = undefined;
          patch.executionLane = undefined;
          if (patch.timelineRecords === undefined) {
            patch.timelineRecords = (Array.isArray(item.timelineRecords) ? item.timelineRecords : []).filter((r: Record<string, any>) => r?.executionStatus && r.executionStatus !== "scheduled");
          }
        } else {
          patch.scheduledDate = undefined;
          patch.scheduledStart = undefined;
          patch.scheduledEnd = undefined;
          if (patch.timelineRecords === undefined) {
            patch.timelineRecords = (Array.isArray(item.timelineRecords) ? item.timelineRecords : []).filter((r: Record<string, any>) => r?.executionStatus && r.executionStatus !== "scheduled");
          }
        }
      }
      if (Object.prototype.hasOwnProperty.call(patch, "engagement")) {
        const normalizedEngagement = normalizeEngagementValue(patch.engagement);
        if (normalizedEngagement === undefined) delete patch.engagement;
        else patch.engagement = normalizedEngagement;
      }
      if (command.entity === "task" && typeof patch.completed === "boolean" && patch.timelineRecords === undefined) {
        const completedFlag = patch.completed;
        delete patch.completed;
        const baseItem = { ...item, ...patch, id: item.id };
        collection[index] = applyTaskCompletion(data, baseItem, completedFlag, timestamp, inverseCommands, command.id).updated;
      } else {
        collection[index] = { ...item, ...patch, id: item.id, updatedAt: "updatedAt" in item ? timestamp : item.updatedAt };
      }
    }
    else throw new Error(`Unsupported operation: ${command.operation}`);

    inverseCommands.unshift(restoreCommand(command, previous, key));
    const afterItem = collection[index];
    const lastRec = command.entity === "task" && Array.isArray(afterItem?.timelineRecords) && afterItem.timelineRecords.length > 0
      ? (command.operation === "complete"
          ? ([...afterItem.timelineRecords].reverse().find((rec: Record<string, any>) => rec?.executionStatus === "completed") || afterItem.timelineRecords[afterItem.timelineRecords.length - 1])
          : afterItem.timelineRecords[afterItem.timelineRecords.length - 1])
      : null;
    const isAllDayAfter = command.entity === "task" && Boolean(afterItem?.scheduledDate && !afterItem?.scheduledStart && !afterItem?.scheduledEnd && !(command.operation === "unschedule") && command.values?.allDay !== false);
    const updatedTitle = command.operation === "update" && typeof command.values?.title === "string" && command.values.title.trim()
      ? titleFor(afterItem, titleFor(previous, command.entity))
      : titleFor(previous, command.entity);
    applied.push({
      commandId: command.id,
      entity: command.entity,
      operation: command.operation,
      targetId: command.targetId,
      title: updatedTitle,
      ...((command.operation === "schedule" || command.operation === "reschedule" || command.operation === "complete") && lastRec ? { date: lastRec.scheduledDate, start: lastRec.scheduledStart, end: lastRec.scheduledEnd } : {}),
      ...((command.operation === "schedule" || command.operation === "reschedule" || (command.operation === "update" && command.values?.allDay === true)) && isAllDayAfter ? { date: afterItem.scheduledDate, detail: "allDay" } : {}),
      ...(command.operation === "reschedule_occurrence" && command.values ? {
        date: boundedText(command.values.toDate ?? command.values.date, 10) || undefined,
        start: boundedText(command.values.startTime ?? command.values.start, 5) || undefined,
        end: boundedText(command.values.endTime ?? command.values.end, 5) || undefined,
      } : {}),
      ...(command.entity === "task" ? projectMeta(afterItem?.projectId ?? previous.projectId) : {}),
    });
  }

  return { data, settings, applied, inverseCommands, clientActions, integrationCommands };
}

export type AgentReadToolName =
  | "workspace_overview"
  | "search_workspace"
  | "list_tasks"
  | "list_projects"
  | "list_habits"
  | "list_notes"
  | "list_templates"
  | "list_memories"
  | "list_timetable"
  | "get_settings"
  | "list_calendar"
  | "find_free_slots"
  | "get_metrics"
  | "get_timer_status"
  | "list_integrations";

export interface AgentToolCall {
  id: string;
  name: AgentReadToolName;
  arguments: Record<string, unknown>;
}

export function normalizeToolCalls(value: unknown): AgentToolCall[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set<AgentReadToolName>(["workspace_overview", "search_workspace", "list_tasks", "list_projects", "list_habits", "list_notes", "list_templates", "list_memories", "list_timetable", "get_settings", "list_calendar", "find_free_slots", "get_metrics", "get_timer_status", "list_integrations"]);
  return value.slice(0, 20).flatMap((raw) => {
    if (!isRecord(raw)) return [];
    const id = boundedText(raw.id, 200);
    const name = boundedText(raw.name, 80) as AgentReadToolName;
    if (!ID_RE.test(id) || !allowed.has(name)) return [];
    return [{ id, name, arguments: isRecord(raw.arguments) ? clone(raw.arguments) : {} }];
  });
}

function matchesText(item: Record<string, any>, query: string) {
  if (!query) return true;
  const normalize = (value: unknown) => String(value || "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const haystack = normalize([item.title, item.content, item.notes, item.details, ...(item.tags || [])].filter(Boolean).join(" "));
  const normalizedQuery = normalize(query).replace(/(?:project|项目|task|任务)$/u, "");
  return haystack.includes(normalizedQuery);
}

function filtered(items: Array<Record<string, any>>, args: Record<string, unknown>) {
  const query = boundedText(args.query, 300).toLowerCase();
  const projectId = boundedText(args.projectId, 200);
  const from = boundedText(args.from, 10);
  const to = boundedText(args.to, 10);
  const completed = typeof args.completed === "boolean" ? args.completed : undefined;
  return items.filter((item) => matchesText(item, query)
    && (!projectId || item.projectId === projectId)
    && (completed === undefined || Boolean(item.completed) === completed)
    && (!from || (item.dueDate || item.date || item.createdAt || "") >= from)
    && (!to || (item.dueDate || item.date || item.createdAt || "") <= to));
}

function readRecord(item: Record<string, any>) {
  // Keep tool results compact so an ordinary delete/update request does not
  // force the model to re-read a large workspace snapshot.
  const record: Record<string, unknown> = { id: item.id, title: item.title, content: item.content };
  for (const key of ["projectId", "completed", "archived", "dueDate", "dueDateSource", "date", "startDate", "endDate", "startTime", "endTime", "fixedCourse", "engagement", "scheduledDate", "scheduledStart", "scheduledEnd", "plannedForDate", "workflowStatus", "executionLane", "category", "priority", "order"]) {
    if (item[key] !== undefined) record[key] = item[key];
  }
  if (Array.isArray(item.timelineRecords)) {
    record.timelineRecords = item.timelineRecords.slice(-20).map((entry: Record<string, any>) => ({
      id: entry.id,
      scheduledDate: entry.scheduledDate,
      scheduledStart: entry.scheduledStart,
      scheduledEnd: entry.scheduledEnd,
      executionStatus: entry.executionStatus,
      ...(entry.engagement !== undefined ? { engagement: entry.engagement } : {}),
    }));
  }
  if (typeof item.notes === "string") record.notes = item.notes.slice(0, 800);
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

export function findFreeSlotsForRange(
  data: Record<string, any>,
  externalOccurrences: Array<Record<string, any>> = [],
  options: {
    date?: string;
    from?: string;
    to?: string;
    durationMinutes?: number;
    dayStart?: string;
    dayEnd?: string;
    timezone?: string;
  } = {},
): Array<{ date: string; start: string; end: string; durationMinutes: number }> {
  const timeZone = options.timezone || "Asia/Shanghai";
  const defaultDate = localDateTime(now(), timeZone).date;
  const from = isIsoDate(options.from) ? options.from : isIsoDate(options.date) ? options.date : defaultDate;
  const to = isIsoDate(options.to) ? options.to : from;
  const minDuration = Math.max(15, Math.min(480, Math.ceil((Number(options.durationMinutes) || 30) / 15) * 15));
  const rawStart = CLOCK.test(options.dayStart || "") ? options.dayStart! : "08:00";
  const rawEnd = CLOCK.test(options.dayEnd || "") ? options.dayEnd! : "23:00";
  const dayStartMin = Math.ceil(clockMinutes(rawStart) / 15) * 15;
  const dayEndMin = Math.floor(clockMinutes(rawEnd) / 15) * 15;
  if (dayEndMin <= dayStartMin) return [];

  const visibleEvents = (data.events || []).filter((event: Record<string, any>) => !event?.timetableHidden);
  const expandedEvents = expandCalendarEventsForRange(visibleEvents, from, to, data.timetableOverrides);
  const formatClock = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
  const slots: Array<{ date: string; start: string; end: string; durationMinutes: number }> = [];
  const DAY_MS = 86_400_000;

  for (let ms = parseIsoDayUtc(from), days = 0; ms <= parseIsoDayUtc(to) && days < 14; ms += DAY_MS, days += 1) {
    const date = formatIsoDayUtc(ms);
    const busy: Array<[number, number]> = [];
    const addBusy = (startClock?: string, endClock?: string) => {
      if (!CLOCK.test(startClock || "") || !CLOCK.test(endClock || "")) return;
      const s = clockMinutes(startClock!);
      let e = clockMinutes(endClock!);
      if (e <= s) e = 24 * 60;
      const clampedStart = Math.max(dayStartMin, Math.floor(s / 15) * 15);
      const clampedEnd = Math.min(dayEndMin, Math.ceil(e / 15) * 15);
      if (clampedEnd > clampedStart) busy.push([clampedStart, clampedEnd]);
    };

    for (const task of data.tasks || []) {
      for (const rec of task.timelineRecords || []) {
        if (rec.executionStatus && rec.executionStatus !== "scheduled") continue;
        if (rec.scheduledDate === date) addBusy(rec.scheduledStart, rec.scheduledEnd);
      }
      if (task.scheduledDate === date && task.scheduledStart && task.scheduledEnd) {
        addBusy(task.scheduledStart, task.scheduledEnd);
      }
    }
    for (const ev of expandedEvents) {
      if (ev.date === date && ev.startTime && ev.endTime) addBusy(ev.startTime, ev.endTime);
    }
    for (const pb of data.projectProgressBlocks || []) {
      if (pb && pb.scheduledDate === date) addBusy(pb.scheduledStart, pb.scheduledEnd);
    }
    for (const occ of externalOccurrences) {
      if (occ.status === "cancelled") continue;
      if (occ.all_day) {
        const sd = occ.start_date || "";
        const ed = occ.end_date || sd;
        if (date >= sd && date <= ed) busy.push([dayStartMin, dayEndMin]);
        continue;
      }
      if (!occ.start_at || !occ.end_at) continue;
      const s = localDateTime(occ.start_at, timeZone);
      const e = localDateTime(occ.end_at, timeZone);
      if (s.date === date && e.date === date) addBusy(s.time, e.time);
      else if (s.date === date && e.date > date) addBusy(s.time, "23:59");
      else if (s.date < date && e.date === date) addBusy("00:00", e.time);
      else if (s.date < date && e.date > date) busy.push([dayStartMin, dayEndMin]);
    }

    busy.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: Array<[number, number]> = [];
    for (const interval of busy) {
      const prev = merged[merged.length - 1];
      if (prev && interval[0] <= prev[1]) prev[1] = Math.max(prev[1], interval[1]);
      else merged.push([interval[0], interval[1]]);
    }

    let cursor = dayStartMin;
    for (const [bs, be] of merged) {
      if (bs - cursor >= minDuration) {
        slots.push({ date, start: formatClock(cursor), end: formatClock(bs), durationMinutes: bs - cursor });
      }
      cursor = Math.max(cursor, be);
    }
    if (dayEndMin - cursor >= minDuration) {
      slots.push({ date, start: formatClock(cursor), end: formatClock(dayEndMin), durationMinutes: dayEndMin - cursor });
    }
  }
  return slots.slice(0, 40);
}

export function executeReadTool(
  call: AgentToolCall,
  data: Record<string, any>,
  settings: Record<string, any>,
  externalOccurrences: Array<Record<string, any>> = [],
  runtime: { timerStatus?: Record<string, unknown>; integrations?: Array<Record<string, any>>; timezone?: string } = {},
) {
  const limit = Math.max(1, Math.min(200, Number(call.arguments.limit) || 100));
  const offset = Math.max(0, Math.min(10_000, Number(call.arguments.offset) || 0));
  const visibleEvents = (data.events || []).filter((event: Record<string, any>) => !event?.timetableHidden);
  if (call.name === "workspace_overview") return {
    projects: (data.projects || []).length,
    tasks: (data.tasks || []).length,
    openTasks: (data.tasks || []).filter((task: Record<string, any>) => !task.completed).length,
    events: visibleEvents.length,
    courses: visibleEvents.filter((event: Record<string, any>) => Boolean(event.fixedCourse)).length,
    habits: (data.habits || []).filter((habit: Record<string, any>) => !habit.archived).length,
    notes: (data.notes || []).length,
    memories: (data.aiMemories || []).filter((memory: Record<string, any>) => !memory.archived).length,
    templates: (data.scheduleTemplates || []).length,
    externalCalendarOccurrences: externalOccurrences.length,
    externalCalendars: (runtime.integrations || []).length,
  };
  if (call.name === "search_workspace") {
    const types = Array.isArray(call.arguments.types) ? call.arguments.types.map(String) : ["tasks", "projects", "events", "habits", "notes", "memories", "templates"];
    const map: Record<string, Array<Record<string, any>>> = { tasks: data.tasks || [], projects: data.projects || [], events: visibleEvents, habits: data.habits || [], notes: data.notes || [], memories: data.aiMemories || [], templates: data.scheduleTemplates || [] };
    const projectMatches = filtered(map.projects || [], call.arguments);
    const projectIds = new Set(projectMatches.map((project) => String(project.id)));
    return types.flatMap((type) => {
      const direct = filtered(map[type] || [], call.arguments);
      const related = type === "tasks" && projectIds.size
        ? (map.tasks || []).filter((task) => projectIds.has(String(task.projectId)) && !direct.some((item) => String(item.id) === String(task.id)))
        : [];
      const records = type === "projects" ? projectMatches : [...direct, ...related];
      return records.map((item) => ({ type, ...readRecord(item) }));
    }).slice(offset, offset + limit);
  }
  if (call.name === "list_tasks") return filtered(data.tasks || [], call.arguments).slice(offset, offset + limit).map(readRecord);
  if (call.name === "list_projects") return filtered(data.projects || [], call.arguments).slice(offset, offset + limit).map(readRecord);
  if (call.name === "list_habits") return filtered(data.habits || [], call.arguments).slice(offset, offset + limit).map(readRecord);
  if (call.name === "list_notes") return filtered(data.notes || [], call.arguments).slice(offset, offset + limit).map(readRecord);
  if (call.name === "list_templates") return filtered(data.scheduleTemplates || [], call.arguments).slice(offset, offset + limit).map(readRecord);
  if (call.name === "list_memories") return filtered(data.aiMemories || [], call.arguments).filter((memory) => !memory.archived).slice(offset, offset + limit).map(readRecord);
  if (call.name === "get_settings") {
    const safeKeys = Object.keys(settings).filter((key) => !SENSITIVE_SETTING_RE.test(key));
    return Object.fromEntries(safeKeys.map((key) => [key, settings[key]]));
  }
  if (call.name === "list_timetable") {
    const courses = (data.events || []).filter((event: Record<string, any>) => Boolean(event?.fixedCourse));
    const groupMap = new Map<string, { id: string; name: string; color: string; hidden: boolean; count: number }>();
    for (const c of courses) {
      const id = c.timetableId || LEGACY_TIMETABLE_ID;
      const g = groupMap.get(id) || { id, name: c.timetableName || "", color: c.timetableColor || COURSE_COLORS[0], hidden: c.timetableHidden === true, count: 0 };
      g.count += 1;
      groupMap.set(id, g);
    }
    const fromArg = boundedText(call.arguments.from, 10);
    const toArg = boundedText(call.arguments.to, 10);
    return {
      groups: [...groupMap.values()],
      courses: courses.slice(offset, offset + limit).map((c: Record<string, any>) => ({
        id: c.id,
        title: c.title,
        date: c.date,
        startTime: c.startTime,
        endTime: c.endTime,
        details: c.details || "",
        timetableId: c.timetableId || LEGACY_TIMETABLE_ID,
        timetableName: c.timetableName || "",
        timetableHidden: c.timetableHidden === true,
        recurrence: c.recurrence || null,
        excludedDates: c.excludedDates || [],
        ...(c.rescheduledFrom ? { rescheduledFrom: c.rescheduledFrom } : {}),
      })),
      overrides: isRecord(data.timetableOverrides) ? data.timetableOverrides : { holidays: [], daySwaps: [] },
      ...(fromArg ? { expanded: expandCalendarEventsForRange(visibleEvents.filter((e: Record<string, any>) => e.fixedCourse), fromArg, toArg || fromArg, data.timetableOverrides) } : {}),
    };
  }
  if (call.name === "list_calendar") {
    const fromArg = boundedText(call.arguments.from, 10);
    const toArg = boundedText(call.arguments.to, 10);
    const taskBlocks = (data.tasks || [])
      .flatMap((task: Record<string, any>) => (task.timelineRecords || []).map((record: Record<string, any>) => ({ source: "navopath", taskId: task.id, title: task.title, ...record })))
      .filter((record: Record<string, any>) => (!fromArg || record.scheduledDate >= fromArg) && (!toArg || record.scheduledDate <= toArg));
    const localEvents = expandCalendarEventsForRange(visibleEvents, fromArg, toArg, data.timetableOverrides);
    const progressBlocks = (data.projectProgressBlocks || [])
      .filter((block: Record<string, any>) => block && (!fromArg || block.scheduledDate >= fromArg) && (!toArg || block.scheduledDate <= toArg))
      .map((block: Record<string, any>) => ({
        source: "project_progress",
        id: block.id,
        projectId: block.projectId,
        title: block.projectTitle,
        scheduledDate: block.scheduledDate,
        scheduledStart: block.scheduledStart,
        scheduledEnd: block.scheduledEnd,
        ...(block.notes ? { notes: String(block.notes).slice(0, 300) } : {}),
      }));
    const external = externalOccurrences.filter((item) => (!fromArg || item.start_date >= fromArg) && (!toArg || item.start_date <= toArg));
    return [...localEvents, ...taskBlocks, ...progressBlocks, ...external].slice(offset, offset + limit);
  }
  if (call.name === "find_free_slots") {
    return findFreeSlotsForRange(data, externalOccurrences, {
      date: boundedText(call.arguments.date, 10) || undefined,
      from: boundedText(call.arguments.from, 10) || undefined,
      to: boundedText(call.arguments.to, 10) || undefined,
      durationMinutes: Number(call.arguments.durationMinutes) || 30,
      dayStart: boundedText(call.arguments.dayStart, 5) || "08:00",
      dayEnd: boundedText(call.arguments.dayEnd, 5) || "23:00",
      timezone: runtime.timezone || "Asia/Shanghai",
    });
  }
  if (call.name === "get_metrics") {
    const tasks = filtered(data.tasks || [], call.arguments);
    return { totalTasks: tasks.length, completedTasks: tasks.filter((task) => task.completed).length, plannedMinutes: tasks.reduce((sum, task) => sum + (task.timelineRecords || []).reduce((inner: number, record: Record<string, any>) => inner + Math.max(0, ((Number(record.scheduledEnd?.slice(0, 2)) * 60 + Number(record.scheduledEnd?.slice(3))) || 0) - ((Number(record.scheduledStart?.slice(0, 2)) * 60 + Number(record.scheduledStart?.slice(3))) || 0)), 0), 0) };
  }
  if (call.name === "get_timer_status") {
    const status = runtime.timerStatus || {};
    const taskId = boundedText(status.taskId, 200);
    const task = (data.tasks || []).find((item: Record<string, any>) => item.id === taskId);
    return { running: status.running === true, elapsedSeconds: Math.max(0, Math.floor(Number(status.elapsedSeconds) || 0)), taskId: task?.id || null, taskTitle: task?.title || null };
  }
  if (call.name === "list_integrations") {
    return (runtime.integrations || []).slice(0, limit).map((source) => ({ id: source.id, name: source.name, displayUrl: source.display_url, enabled: source.enabled, syncStatus: source.sync_status, lastSyncedAt: source.last_synced_at || null }));
  }
  throw new Error(`Unknown read tool: ${call.name}`);
}

export function executeReadToolPage(call: AgentToolCall, data: Record<string, any>, settings: Record<string, any>, externalOccurrences: Array<Record<string, any>> = [], runtime: { timerStatus?: Record<string, unknown>; integrations?: Array<Record<string, any>> } = {}) {
  const offset = Math.max(0, Math.min(10_000, Number(call.arguments.offset) || 0));
  const limit = Math.max(1, Math.min(200, Number(call.arguments.limit) || 100));
  const collections: Record<string, Array<Record<string, any>>> = { tasks: data.tasks || [], projects: data.projects || [], events: (data.events || []).filter((event: Record<string, any>) => !event?.timetableHidden), habits: data.habits || [], notes: data.notes || [], templates: data.scheduleTemplates || [], memories: (data.aiMemories || []).filter((memory: Record<string, any>) => !memory.archived) };
  let rows: Array<Record<string, any>>;
  if (call.name === "search_workspace") {
    const types = Array.isArray(call.arguments.types) ? call.arguments.types.map(String) : ["tasks", "projects", "events", "habits", "notes", "memories", "templates"];
    const projects = filtered(collections.projects, call.arguments);
    const projectIds = new Set(projects.map((project) => String(project.id)));
    rows = [...(types.includes("projects") ? [{ __type: "projects", items: projects }] : []), ...types.filter((type) => type !== "projects").map((type) => ({ __type: type, items: [] as any[] }))].flatMap(({ __type: type, items: forced }) => {
      const direct = filtered(collections[type] || [], call.arguments);
      const related = type === "tasks" ? filtered(collections.tasks || [], { ...call.arguments, query: "" }).filter((task) => projectIds.has(String(task.projectId)) && !direct.some((item) => String(item.id) === String(task.id))) : [];
      const records = type === "projects" ? (forced.length ? forced : direct) : [...direct, ...related];
      return records.map((item) => ({ type, ...readRecord(item) }));
    });
  } else {
    const map: Record<string, string> = { list_tasks: "tasks", list_projects: "projects", list_habits: "habits", list_notes: "notes", list_templates: "templates", list_memories: "memories" };
    const key = map[call.name];
    if (!key) return executeReadTool(call, data, settings, externalOccurrences, runtime);
    rows = filtered(collections[key] || [], call.arguments).map(readRecord);
  }
  return { items: rows.slice(offset, offset + limit), total: rows.length, offset, nextOffset: offset + limit < rows.length ? offset + limit : null };
}
