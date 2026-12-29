import { normalizeSplit, splitSummary, type SplitRow, type SplitProposal } from "../../shared/taskSplit.ts";
import { setEngagement } from "./engagement.ts";
import { loadCachedProfile, loadProfileMeta } from "./profileCache.ts";
import { resolvedFromRow, readWorkspaceWithMeta, workspaceMeta, type ResolvedWorkspace } from "./workspaces.ts";

export type Json = Record<string, any>;

export interface CloudAssistantEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ASSISTANT_QUEUE: Queue<AssistantMessage>;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
}

export type AssistantMessage = {
  userId: string;
  trigger: "morning" | "evening" | "workspace_event" | "gap_check" | "notification_tick";
  scheduledDate?: string;
};

export type TaskOperation =
  | { type: "create_task"; title: string; projectId?: string; dueDate?: string; date?: string; startTime?: string; durationMinutes?: number; notes?: string; reason?: string }
  | { type: "update_task"; taskId: string; patch: Json; reason?: string }
  | { type: "set_engagement"; taskId: string; recordId?: string; engagement: number; reason?: string }
  | { type: "split_task"; taskId: string; subtasks: SplitRow[]; reason?: string }
  | { type: "reschedule_task"; taskId: string; date: string; startTime: string; durationMinutes: number; reason?: string }
  | { type: "upsert_schedule_block"; taskId: string; blockId?: string; date: string; startTime: string; durationMinutes: number; reason?: string };

type Profile = { data: Json; settings: Json; revision: number };
// Assistant state and events are per-account and only target the default workspace.
async function assistantMeta(env: CloudAssistantEnv, userId: string) {
  const [row] = await dbJson<Json[]>(env, `dayflow_profiles?select=revision,updated_at,settings&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  if (row?.revision == null || !Number.isSafeInteger(Number(row.revision))) throw new Error("Workspace not found");
  return { revision: Number(row.revision), updated_at: row.updated_at || "", settings: row.settings || {} };
}
type Change = { requestHash?: string; split?: ReturnType<typeof splitSummary> & { existingRoots: number; timelineRecords: number; timeEntries: number }; entity: "task" | "schedule_block"; taskId: string; before: unknown; after: unknown; reason: string };
type InverseOperation =
  | { type: "delete_task"; taskId: string }
  | { type: "restore_task"; taskId: string; task: Json }
  | { type: "delete_schedule_block"; taskId: string; blockId: string }
  | { type: "restore_schedule_block"; taskId: string; block: Json };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const SAFE_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const EVENT_SETTLE_SECONDS = 30;
export const CLOUD_ASSISTANT_POLICY_VERSION = "proactive-v2";
const ASSISTANT_SNAPSHOT_VERSION = 1;

export function isQuarterHourTime(value: unknown): value is string {
  return typeof value === "string" && CLOCK.test(value) && Number(value.slice(3)) % 15 === 0;
}

function quarterHourDuration(value: unknown, fallback = 30) {
  const minutes = Number(value);
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : fallback;
  return Math.max(15, Math.min(1440, Math.round(safe / 15) * 15));
}

function serviceAuthHeaders(serviceRoleKey: string): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    ...(serviceRoleKey.startsWith("sb_secret_") ? {} : { authorization: `Bearer ${serviceRoleKey}` }),
  };
}

// Edge Functions authenticate cloud_decision by comparing the Bearer token
// (or apikey) with the service key, so always send both headers there even
// for sb_secret_ keys. REST keeps the apikey-only form above, which
// PostgREST accepts and which must not carry a non-JWT Bearer token.
export function edgeFunctionAuthHeaders(serviceRoleKey: string): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
  };
}

// Auth failures will fail identically on every retry; acking them keeps the
// dead-letter queue for genuinely transient failures.
export function isNonRetryableAssistantError(error: unknown): boolean {
  return error instanceof Error && /Decision model failed \((401|403)\)/.test(error.message);
}

export async function serviceDb(env: CloudAssistantEnv, path: string, init?: RequestInit) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      ...serviceAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
}

async function dbJson<T>(env: CloudAssistantEnv, path: string, init?: RequestInit): Promise<T> {
  const response = await serviceDb(env, path, init);
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload?.message === "string" ? payload.message : `Database request failed (${response.status})`);
  return payload as T;
}

function isoNow() {
  return new Date().toISOString();
}

function generatedId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyWebhookSignature(timestamp: string, signatureHeader: string, rawBody: string, token: string, currentTime = Date.now()) {
  const signature = signatureHeader.replace(/^sha256=/i, "");
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(currentTime - seconds * 1000) > 5 * 60 * 1000 || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`));
  const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  let mismatch = expected.length ^ signature.length;
  for (let index = 0; index < Math.min(expected.length, signature.length); index += 1) mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  return mismatch === 0;
}

function shanghaiDate(date = new Date()) {
  return shanghaiDateTime(date.toISOString())!.date;
}

function shanghaiClockMinutes(date = new Date()) {
  const parts = SHANGHAI_DATE_TIME_FORMATTER.formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function addMinutes(date: string, start: string, durationMinutes: number) {
  const minute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + durationMinutes;
  const days = Math.floor(minute / 1440);
  const clock = ((minute % 1440) + 1440) % 1440;
  return {
    scheduledEndDate: addDays(date, days),
    scheduledEnd: `${String(Math.floor(clock / 60)).padStart(2, "0")}:${String(clock % 60).padStart(2, "0")}`,
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function redactSensitiveText(value: unknown, max: number) {
  return cleanText(value, max)
    .replace(/\bnvp_[a-f0-9]{20,}\b/gi, "[REDACTED_NAVOPATH_TOKEN]")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [REDACTED]");
}

function taskLocked(task: Json) {
  return task.agentLocked === true || task.manualLocked === true || task.scheduleLocked === true;
}

function hardDeadline(task: Json) {
  return task.hardDeadline === true || task.deadlineType === "hard" || task.dueDateLocked === true;
}

function minutesFrom(date: string, time: string) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 60_000) + Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

function clockMinutes(value: unknown, fallback: number) {
  return typeof value === "string" && CLOCK.test(value)
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
    : fallback;
}

function clockLabel(value: number) {
  const minute = Math.max(0, Math.min(1439, Math.round(value)));
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

const SHANGHAI_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function shanghaiDateTime(value: unknown) {
  const date = new Date(typeof value === "string" ? value : "");
  if (Number.isNaN(date.getTime())) return null;
  const parts = SHANGHAI_DATE_TIME_FORMATTER.formatToParts(date);
  const item = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${item.year}-${item.month}-${item.day}`, minutes: Number(item.hour) * 60 + Number(item.minute) };
}

function fixedShanghaiTimestamp(date: string, time: string) {
  return Date.parse(`${date}T${time}:00+08:00`);
}

type StartReminder = { taskId: string; recordId: string; title: string; date: string; startTime: string; endTime: string };
type UnfinishedTask = StartReminder;

/** Returns scheduled blocks whose start is within the one-minute reminder window. */
export function findUpcomingTaskStarts(data: Json, now = new Date()): StartReminder[] {
  const nowAt = now.getTime();
  return (data.tasks || []).flatMap((task: Json) => (task.completed ? [] : (task.timelineRecords || []).flatMap((record: Json) => {
    if (record.executionStatus !== "scheduled" || !ISO_DATE.test(record.scheduledDate || "") || !CLOCK.test(record.scheduledStart || "") || !CLOCK.test(record.scheduledEnd || "")) return [];
    const startAt = fixedShanghaiTimestamp(record.scheduledDate, record.scheduledStart);
    const secondsUntilStart = (startAt - nowAt) / 1000;
    if (secondsUntilStart < -30 || secondsUntilStart > 90) return [];
    return [{ taskId: String(task.id), recordId: String(record.id), title: cleanText(task.title, 300), date: record.scheduledDate, startTime: record.scheduledStart, endTime: record.scheduledEnd }];
  })));
}

/** Returns incomplete scheduled blocks already started on the current work day. */
export function findUnfinishedTasks(data: Json, date: string, now = new Date()): UnfinishedTask[] {
  const nowAt = now.getTime();
  return (data.tasks || []).flatMap((task: Json) => (task.completed ? [] : (task.timelineRecords || []).flatMap((record: Json) => {
    if (record.executionStatus !== "scheduled" || record.scheduledDate !== date || !CLOCK.test(record.scheduledStart || "") || !CLOCK.test(record.scheduledEnd || "")) return [];
    const endDate = ISO_DATE.test(record.scheduledEndDate || "") ? record.scheduledEndDate : date;
    const startAt = fixedShanghaiTimestamp(record.scheduledDate, record.scheduledStart);
    const endAt = fixedShanghaiTimestamp(endDate, record.scheduledEnd);
    if (startAt > nowAt || !Number.isFinite(endAt)) return [];
    return [{ taskId: String(task.id), recordId: String(record.id), title: cleanText(task.title, 300), date, startTime: record.scheduledStart, endTime: record.scheduledEnd }];
  })));
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Only promotes observed routines after three records across at least two days. */
export function buildBehaviorProfile(data: Json, date = shanghaiDate()) {
  const cutoff = addDays(date, -90);
  const projectByTask = new Map<string, string>((data.tasks || []).map((task: Json): [string, string] => [String(task.id), typeof task.projectId === "string" ? task.projectId : "unassigned"]));
  const startsByProject = new Map<string, Array<{ day: string; minute: number }>>();
  const durationsByProject = new Map<string, number[]>();
  const activitySamples: Array<{ day: string; minutes: number }> = [];
  for (const entry of data.timeEntries || []) {
    const start = shanghaiDateTime(entry.startAt);
    if (!start || start.date < cutoff || start.date > date) continue;
    const minutes = Math.round(Number(entry.durationMinutes) || 0);
    if (minutes < 5 || minutes > 720) continue;
    activitySamples.push({ day: start.date, minutes });
    const projectId = projectByTask.get(entry.taskId) || "unassigned";
    const starts = startsByProject.get(projectId) || [];
    starts.push({ day: start.date, minute: start.minutes });
    startsByProject.set(projectId, starts);
    const durations = durationsByProject.get(projectId) || [];
    durations.push(minutes);
    durationsByProject.set(projectId, durations);
  }
  const projects: Json = {};
  for (const [projectId, samples] of startsByProject) {
    const distinctDays = new Set(samples.map((sample) => sample.day)).size;
    const confidence = samples.length >= 3 && distinctDays >= 2 ? "high" : "low";
    projects[projectId] = {
      confidence,
      sampleCount: samples.length,
      distinctDays,
      preferredStart: clockLabel(median(samples.map((sample) => sample.minute))),
      durationMinutes: Math.max(15, Math.min(240, Math.round(median(durationsByProject.get(projectId) || [30]) / 15) * 15)),
    };
  }
  const explicitPreferences = (data.aiMemories || [])
    .filter((memory: Json) => !memory.archived && Array.isArray(memory.tags) && memory.tags.includes("user-preference"))
    .slice(-12)
    .map((memory: Json) => cleanText(memory.content, 280));
  const activityDays = new Set(activitySamples.map((sample) => sample.day)).size;
  const hasConfidentGapEvidence = activitySamples.length >= 3 && activityDays >= 2;
  // A user's typical logged work chunk is a conservative proxy for how much
  // unlogged time is worth interrupting them about. Never lower the 60-minute
  // default automatically; explicit settings remain the first priority.
  const gapThresholdMinutes = hasConfidentGapEvidence
    ? Math.max(30, Math.min(90, Math.round(median(activitySamples.map((sample) => sample.minutes)) / 15) * 15))
    : 60;
  return {
    version: 1,
    policyVersion: CLOUD_ASSISTANT_POLICY_VERSION,
    updatedAt: isoNow(),
    projects,
    explicitPreferences,
    gapThresholdMinutes,
    gapThresholdConfidence: hasConfidentGapEvidence ? "high" : "low",
  };
}

/** Finds the latest unplanned past interval; scheduled blocks, calendar busy time, and actual logs close a gap. */
export function findUnrecordedGap(data: Json, input: { date: string; nowMinutes: number; startMinutes: number; endMinutes: number; thresholdMinutes: number; busy?: Json[] }) {
  const endLimit = Math.min(input.nowMinutes, input.endMinutes);
  if (endLimit - input.startMinutes < input.thresholdMinutes) return null;
  const intervals: Array<{ start: number; end: number }> = [];
  for (const task of data.tasks || []) for (const record of task.timelineRecords || []) {
    if (record.scheduledDate !== input.date || !CLOCK.test(record.scheduledStart || "") || !CLOCK.test(record.scheduledEnd || "")) continue;
    const start = clockMinutes(record.scheduledStart, 0);
    let end = clockMinutes(record.scheduledEnd, start);
    if ((record.scheduledEndDate || input.date) > input.date) end = 1440;
    if (end > start) intervals.push({ start, end });
  }
  for (const entry of data.timeEntries || []) {
    const start = shanghaiDateTime(entry.startAt);
    if (!start || start.date !== input.date) continue;
    const duration = Math.max(0, Math.round(Number(entry.durationMinutes) || 0));
    if (duration) intervals.push({ start: start.minutes, end: Math.min(1440, start.minutes + duration) });
  }
  for (const item of input.busy || []) {
    const start = shanghaiDateTime(item.start_at);
    const end = shanghaiDateTime(item.end_at);
    if (start?.date === input.date && end) intervals.push({ start: start.minutes, end: end.date === input.date ? end.minutes : 1440 });
  }
  const merged = intervals
    .map((item) => ({ start: Math.max(input.startMinutes, item.start), end: Math.min(endLimit, item.end) }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start)
    .reduce<Array<{ start: number; end: number }>>((result, item) => {
      const previous = result[result.length - 1];
      if (previous && item.start <= previous.end) previous.end = Math.max(previous.end, item.end);
      else result.push(item);
      return result;
    }, []);
  let cursor = input.startMinutes;
  let latest: { start: number; end: number } | null = null;
  for (const interval of [...merged, { start: endLimit, end: endLimit }]) {
    if (interval.start - cursor >= input.thresholdMinutes) latest = { start: cursor, end: interval.start };
    cursor = Math.max(cursor, interval.end);
  }
  return latest ? { ...latest, startTime: clockLabel(latest.start), endTime: clockLabel(latest.end) } : null;
}

function scheduleConflict(data: Json, taskId: string, blockId: string | undefined, date: string, startTime: string, durationMinutes: number) {
  const requestedStart = minutesFrom(date, startTime);
  const requestedEnd = requestedStart + durationMinutes;
  for (const task of data.tasks || []) {
    for (const record of task.timelineRecords || []) {
      if (task.id === taskId && (!blockId || record.id === blockId)) continue;
      if (record.executionStatus && record.executionStatus !== "scheduled") continue;
      if (!ISO_DATE.test(record.scheduledDate || "") || !CLOCK.test(record.scheduledStart || "") || !CLOCK.test(record.scheduledEnd || "")) continue;
      const otherStart = minutesFrom(record.scheduledDate, record.scheduledStart);
      let otherEnd = minutesFrom(record.scheduledEndDate || record.scheduledDate, record.scheduledEnd);
      if (otherEnd <= otherStart) otherEnd += 1440;
      if (requestedStart < otherEnd && requestedEnd > otherStart) return { taskId: task.id, blockId: record.id };
    }
  }
  return null;
}

export function normalizeTaskOperations(value: unknown): TaskOperation[] {
  if (!Array.isArray(value)) return [];
  const operations: TaskOperation[] = [];
  for (const raw of value.slice(0, 30)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Json;
    const reason = cleanText(item.reason, 500) || undefined;
    if (item.type === "create_task") {
      const title = cleanText(item.title, 300);
      if (!title) continue;
      const hasStartTime = item.startTime !== undefined && item.startTime !== null && item.startTime !== "";
      const hasDuration = item.durationMinutes !== undefined && item.durationMinutes !== null && item.durationMinutes !== "";
      if ((hasStartTime && !isQuarterHourTime(item.startTime)) || (hasDuration && (!Number.isInteger(Number(item.durationMinutes)) || Number(item.durationMinutes) < 15 || Number(item.durationMinutes) > 1440 || Number(item.durationMinutes) % 15 !== 0))) continue;
      const startTime = isQuarterHourTime(item.startTime) ? item.startTime : undefined;
      const dueDate = ISO_DATE.test(item.dueDate || "") ? item.dueDate : undefined;
      const date = ISO_DATE.test(item.date || "") ? item.date : undefined;
      operations.push({ type: "create_task", title, projectId: SAFE_ID.test(item.projectId || "") ? item.projectId : undefined, dueDate, date, startTime, durationMinutes: quarterHourDuration(item.durationMinutes), notes: cleanText(item.notes, 4000), reason });
      continue;
    }
    const taskId = cleanText(item.taskId, 200);
    if (item.type === "split_task" && (!SAFE_ID.test(taskId) || taskId !== item.taskId)) throw new Error("Invalid split taskId");
    if (!SAFE_ID.test(taskId)) continue;
    if (item.type === "set_engagement") {
      if (!Number.isInteger(item.engagement) || item.engagement < 10 || item.engagement > 100 || item.engagement % 10 !== 0) throw new Error("Engagement must be 10–100 in steps of 10");
      if (item.recordId !== undefined && !SAFE_ID.test(item.recordId)) throw new Error("Invalid execution record ID");
      operations.push({ type: "set_engagement", taskId, recordId: item.recordId, engagement: item.engagement, reason });
      continue;
    }
    if (item.type === "update_task" && item.patch && typeof item.patch === "object" && !Array.isArray(item.patch)) {
      const patch: Json = {};
      if (typeof item.patch.title === "string" && cleanText(item.patch.title, 300)) patch.title = cleanText(item.patch.title, 300);
      if (typeof item.patch.notes === "string") patch.notes = cleanText(item.patch.notes, 4000);
      if (typeof item.patch.completed === "boolean") patch.completed = item.patch.completed;
      if (typeof item.patch.projectId === "string" && SAFE_ID.test(item.patch.projectId)) patch.projectId = item.patch.projectId;
      if (item.patch.projectId === null) patch.projectId = null;
      if (ISO_DATE.test(item.patch.dueDate || "")) patch.dueDate = item.patch.dueDate;
      if (Number.isFinite(item.patch.estimatedHours)) patch.estimatedHours = Math.max(0.25, Math.min(24, Number(item.patch.estimatedHours)));
      if (Object.keys(patch).length) operations.push({ type: "update_task", taskId, patch, reason });
      continue;
    }
    if (item.type === "split_task") {
      operations.push({ type: "split_task", taskId, subtasks: normalizeSplit(item.subtasks), reason });
      continue;
    }
    if (item.type === "reschedule_task" || item.type === "upsert_schedule_block") {
      const date = cleanText(item.date, 10);
      const startTime = cleanText(item.startTime, 5);
      const durationMinutes = quarterHourDuration(item.durationMinutes, 0);
      if (!ISO_DATE.test(date) || !isQuarterHourTime(startTime) || !durationMinutes) continue;
      if (item.type === "reschedule_task") operations.push({ type: item.type, taskId, date, startTime, durationMinutes, reason });
      else operations.push({ type: item.type, taskId, blockId: SAFE_ID.test(item.blockId || "") ? item.blockId : undefined, date, startTime, durationMinutes, reason });
    }
  }
  return operations;
}

export function previewTaskOperations(data: Json, input: unknown, options: { allowProtected?: boolean } = {}) {
  return previewNormalized(data, normalizeTaskOperations(input), options);
}

function previewNormalized(data: Json, operations: TaskOperation[], options: { allowProtected?: boolean } = {}) {
  const next = clone(data);
  const changes: Change[] = [];
  const inverseOperations: InverseOperation[] = [];
  const confirmationRequired: Array<{ operation: TaskOperation; reason: string }> = [];
  const tasks: Json[] = Array.isArray(next.tasks) ? next.tasks : [];
  next.tasks = tasks;

  for (const operation of operations) {
    if (operation.type === "create_task") {
      const timestamp = isoNow();
      const id = generatedId("task");
      const task: Json = { id, title: operation.title, dueDate: operation.dueDate, category: "personal", priority: "medium", notes: operation.notes || "", goalId: "", projectId: operation.projectId, completed: false, estimatedHours: (operation.durationMinutes || 30) / 60, order: Date.now(), subtasks: [], createdAt: timestamp, updatedAt: timestamp };
      if (operation.startTime) {
        const scheduledDate = operation.date || operation.dueDate || shanghaiDate();
        const conflict = scheduleConflict(next, id, undefined, scheduledDate, operation.startTime, operation.durationMinutes || 30);
        if (conflict) throw new Error(`SCHEDULE_CONFLICT:${conflict.taskId}:${conflict.blockId}`);
        const end = addMinutes(scheduledDate, operation.startTime, operation.durationMinutes || 30);
        task.timelineRecords = [{ id: generatedId("record"), taskId: id, scheduledDate, scheduledStart: operation.startTime, ...end, executionStatus: "scheduled", createdAt: timestamp }];
      }
      tasks.push(task);
      changes.push({ entity: "task", taskId: id, before: null, after: task, reason: operation.reason || "Created by the cloud assistant" });
      inverseOperations.unshift({ type: "delete_task", taskId: id });
      continue;
    }

    const index = tasks.findIndex((task) => task.id === operation.taskId);
    if (index < 0) throw new Error(`Task not found: ${operation.taskId}`);
    const task = tasks[index];
    if (operation.type === "set_engagement") {
      const before = clone(task);
      const updated = { ...task, ...setEngagement(task as Parameters<typeof setEngagement>[0], operation.engagement, operation.recordId), updatedAt: isoNow() };
      tasks[index] = updated;
      changes.push({ entity: "task", taskId: task.id, before, after: updated, reason: operation.reason || "User-rated engagement via MCP" });
      inverseOperations.unshift({ type: "restore_task", taskId: task.id, task: before });
      continue;
    }
    if (operation.type === "update_task") {
      if (!options.allowProtected && hardDeadline(task) && operation.patch.dueDate && operation.patch.dueDate !== task.dueDate) {
        confirmationRequired.push({ operation, reason: "Moving a hard deadline requires confirmation." });
        continue;
      }
      const before = clone(task);
      const patch = { ...operation.patch };
      const clearProject = patch.projectId === null;
      if (clearProject) delete patch.projectId;
      const updated: Json = { ...task, ...patch, updatedAt: isoNow() };
      if (clearProject) delete updated.projectId;
      tasks[index] = updated;
      changes.push({ entity: "task", taskId: task.id, before, after: updated, reason: operation.reason || "Updated by the cloud assistant" });
      inverseOperations.unshift({ type: "restore_task", taskId: task.id, task: before });
      continue;
    }
    if (operation.type === "split_task") {
      const before = clone(task);
      const existing = Array.isArray(task.subtasks) ? task.subtasks : [];
      const timestamp = isoNow();
      const summary = splitSummary(operation.subtasks);
      if (!summary.count) throw new Error("No selected subtasks");
      const roots = [...existing];
      const nodes: Json[] = [];
      const firstOrder = existing.reduce((max: number, row: Json, i: number) =>
        Math.max(max, Number.isFinite(row.order) ? row.order : i), -1) + 1;
      operation.subtasks.forEach((row, i) => {
        if (!summary.included[i]) return;
        const siblings = row.parentIndex === undefined ? roots : nodes[row.parentIndex].subtasks;
        const node = { id: generatedId("subtask"), title: row.title, notes: row.notes,
          completed: false, order: row.parentIndex === undefined ? firstOrder + roots.length - existing.length : siblings.length,
          estimateMinutes: row.estimateMinutes, createdAt: timestamp, subtasks: [] };
        nodes[i] = node;
        siblings.push(node);
      });
      const updated = { ...task, subtasks: roots, updatedAt: timestamp };
      tasks[index] = updated;
      const split = { ...summary, existingRoots: existing.length, timelineRecords: task.timelineRecords?.length || 0,
        timeEntries: (next.timeEntries || []).filter((entry: Json) => entry.taskId === task.id).length };
      changes.push({ entity: "task", taskId: task.id, before, after: updated, split,
        reason: operation.reason || "Split into actionable subtasks" });
      inverseOperations.unshift({ type: "restore_task", taskId: task.id, task: before });
      continue;
    }

    if (!options.allowProtected && taskLocked(task)) {
      confirmationRequired.push({ operation, reason: "The user manually locked this task's schedule." });
      continue;
    }
    const records: Json[] = Array.isArray(task.timelineRecords) ? [...task.timelineRecords] : [];
    const selectedIndex = operation.type === "upsert_schedule_block" && operation.blockId
      ? records.findIndex((record) => record.id === operation.blockId)
      : records.findIndex((record) => !record.executionStatus || record.executionStatus === "scheduled");
    const existing = selectedIndex >= 0 ? records[selectedIndex] : null;
    const conflict = scheduleConflict(next, task.id, existing?.id, operation.date, operation.startTime, operation.durationMinutes);
    if (conflict) throw new Error(`SCHEDULE_CONFLICT:${conflict.taskId}:${conflict.blockId}`);
    const end = addMinutes(operation.date, operation.startTime, operation.durationMinutes);
    const requestedBlockId = operation.type === "upsert_schedule_block" ? operation.blockId : undefined;
    const block = { ...(existing || {}), id: existing?.id || requestedBlockId || generatedId("record"), taskId: task.id, scheduledDate: operation.date, scheduledStart: operation.startTime, ...end, executionStatus: "scheduled", createdAt: existing?.createdAt || isoNow() };
    if (selectedIndex >= 0) records[selectedIndex] = block;
    else records.push(block);
    tasks[index] = { ...task, timelineRecords: records, estimatedHours: operation.durationMinutes / 60, updatedAt: isoNow() };
    changes.push({ entity: "schedule_block", taskId: task.id, before: existing, after: block, reason: operation.reason || "Rescheduled by the cloud assistant" });
    inverseOperations.unshift(existing ? { type: "restore_schedule_block", taskId: task.id, block: existing } : { type: "delete_schedule_block", taskId: task.id, blockId: block.id });
  }
  return { data: next, operations, changes, inverseOperations, confirmationRequired };
}

function applyInverseOperations(data: Json, input: unknown) {
  const next = clone(data);
  const tasks: Json[] = Array.isArray(next.tasks) ? next.tasks : [];
  next.tasks = tasks;
  if (!Array.isArray(input)) throw new Error("Invalid inverse operations");
  for (const raw of input) {
    const operation = raw as InverseOperation;
    if (operation.type === "delete_task") next.tasks = next.tasks.filter((task: Json) => task.id !== operation.taskId);
    else if (operation.type === "restore_task") {
      const index = next.tasks.findIndex((task: Json) => task.id === operation.taskId);
      if (index >= 0) next.tasks[index] = clone(operation.task);
      else next.tasks.push(clone(operation.task));
    } else {
      const taskIndex = next.tasks.findIndex((task: Json) => task.id === operation.taskId);
      if (taskIndex < 0) throw new Error("Undo target task not found");
      const records = [...(next.tasks[taskIndex].timelineRecords || [])];
      if (operation.type === "delete_schedule_block") next.tasks[taskIndex] = { ...next.tasks[taskIndex], timelineRecords: records.filter((record: Json) => record.id !== operation.blockId), updatedAt: isoNow() };
      if (operation.type === "restore_schedule_block") {
        const blockIndex = records.findIndex((record: Json) => record.id === operation.block.id);
        if (blockIndex >= 0) records[blockIndex] = clone(operation.block);
        else records.push(clone(operation.block));
        next.tasks[taskIndex] = { ...next.tasks[taskIndex], timelineRecords: records, updatedAt: isoNow() };
      }
    }
  }
  return next;
}

/** Explicit plugin state supersedes legacy preferences; old clients without it retain their existing behavior. */
export function navoAiPluginEnabled(settings: Json): boolean {
  const extensions = settings?.extensions;
  const key = "official:navo-ai";
  if (extensions?.removed?.[key] && !extensions?.installed?.[key]) return false;
  if (extensions?.installed?.[key]) return extensions.installed[key].enabled === true;
  return settings?.hideAi !== true;
}

export async function getCloudProfileWithMeta(
  env: CloudAssistantEnv,
  userId: string,
  workspaceId: string | null = null,
): Promise<{ target: ResolvedWorkspace; profile: Profile }> {
  return readWorkspaceWithMeta((path, init) => serviceDb(env, path, init), userId, workspaceId);
}

export async function getCloudProfile(env: CloudAssistantEnv, userId: string, workspaceId: string | null = null): Promise<Profile> {
  return (await getCloudProfileWithMeta(env, userId, workspaceId)).profile;
}

export type BatchUpdateTasksResult = {
  workspaceId: string;
  workspaceTitle: string;
  isDefaultWorkspace: boolean;
  proposals?: SplitProposal[];
  dryRun?: boolean;
  applied?: boolean;
  revision?: number;
  operations?: TaskOperation[];
  changes?: Change[];
  confirmationRequired?: Array<{ operation: TaskOperation; reason: string }>;
  changeSet?: Json;
};

export async function batchUpdateTasks(
  env: CloudAssistantEnv,
  userId: string,
  params: {
    operations: unknown;
    expectedRevision?: number;
    dryRun: boolean;
    commit: boolean;
    idempotencyKey: string;
    source?: "cloud_assistant" | "mcp" | "workspace_event" | "manual";
    summary?: string;
    reason?: string;
    workspaceId?: string | null;
  },
): Promise<BatchUpdateTasksResult> {
  if (!params.dryRun && !params.commit) throw new Error("Set dry_run=true to preview or commit=true to apply");
  if (!/^[A-Za-z0-9._:-]{8,240}$/.test(params.idempotencyKey)) throw new Error("Invalid idempotency_key");
  const targetWorkspaceId = params.workspaceId ?? null;
  const { target, profile } = await getCloudProfileWithMeta(env, userId, targetWorkspaceId);
  const meta = workspaceMeta(target);
  if ((params.source === "cloud_assistant" || params.source === "workspace_event") && !navoAiPluginEnabled(profile.settings)) throw new Error("AI_PLUGIN_DISABLED");
  const operations = normalizeTaskOperations(params.operations);
  const hasSplit = operations.some(op => op.type === "split_task");
  const writing = params.commit && !params.dryRun;
  if (hasSplit && writing && (params.source ?? "mcp") === "mcp" && params.expectedRevision === undefined) {
    throw new Error("Split requires expected_revision from dry_run");
  }
  const requestHash = writing && (hasSplit || params.expectedRevision !== undefined)
    ? await sha256(JSON.stringify([params.expectedRevision, operations])) : undefined;
  async function replay(): Promise<BatchUpdateTasksResult | undefined> {
    const [prior] = await dbJson<Json[]>(env, "navopath_cloud_change_sets?select=id,workspace_id,status,change_cursor,applied_revision,changes"
      + "&user_id=eq." + encodeURIComponent(userId) + "&idempotency_key=eq." + encodeURIComponent(params.idempotencyKey) + "&limit=1");
    if (!prior) return;
    if ((prior.workspace_id ?? null) !== targetWorkspaceId) throw new Error("IDEMPOTENCY_KEY_WORKSPACE_MISMATCH");
    if (!requestHash || prior.changes?.[0]?.requestHash !== requestHash) throw new Error("IDEMPOTENCY_KEY_REUSED");
    return { ...meta, applied: prior.status === "applied", changes: prior.changes,
      changeSet: { change_set_id: prior.id, change_cursor: prior.change_cursor, revision: prior.applied_revision, status: prior.status, duplicate: true } };
  }
  if (params.expectedRevision !== undefined && params.expectedRevision !== profile.revision) {
    const prior = writing && await replay();
    if (prior) return prior;
    throw new Error("PROFILE_REVISION_CONFLICT");
  }
  const preview = previewNormalized(profile.data, operations);
  if (hasSplit && preview.confirmationRequired.length) throw new Error("Submit protected changes separately from split_task");
  const publicPreview = { operations: preview.operations, changes: preview.changes, confirmationRequired: preview.confirmationRequired };
  if (!writing) {
    const single = operations.length === 1 && operations[0];
    const proposals = single && single.type === "split_task" ? [{ workspaceId: meta.workspaceId, taskId: single.taskId,
      idempotency_key: params.idempotencyKey, expected_revision: profile.revision, subtasks: single.subtasks }] : undefined;
    return { ...meta, dryRun: true, revision: profile.revision, proposals, ...publicPreview };
  }
  if (preview.confirmationRequired.length) {
    const rows = await dbJson<Json[]>(env, "rpc/record_navopath_pending_change_set", { method: "POST", body: JSON.stringify({ target_user_id: userId, expected_revision: profile.revision, next_idempotency_key: params.idempotencyKey, next_source: params.source || "mcp", next_summary: params.summary || "Confirmation required", next_reason: params.reason || "Protected schedule or deadline", next_changes: preview.confirmationRequired, target_workspace_id: targetWorkspaceId }) });
    return { ...meta, applied: false, confirmationRequired: preview.confirmationRequired, changeSet: rows[0] };
  }
  if (!preview.changes.length) return { ...meta, applied: false, revision: profile.revision, changes: [] };
  if (requestHash) preview.changes[0].requestHash = requestHash;
  const rows = await dbJson<Json[]>(env, "rpc/apply_navopath_cloud_change_set", { method: "POST", body: JSON.stringify({ target_user_id: userId, expected_revision: profile.revision, next_data: preview.data, next_idempotency_key: params.idempotencyKey, next_source: params.source || "mcp", next_summary: params.summary || `${preview.changes.length} task change(s)`, next_reason: params.reason || "Validated NavoPath tool call", next_changes: preview.changes, next_inverse_operations: preview.inverseOperations, next_undo_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), target_workspace_id: targetWorkspaceId }) });
  if (rows[0]?.duplicate && requestHash) {
    const prior = await replay();
    if (!prior) throw new Error("Change set not found");
    return prior;
  }
  return { ...meta, applied: true, changeSet: rows[0], changes: preview.changes };
}

function workspaceFilterQuery(workspaceId: string | null | undefined) {
  return workspaceId ? `workspace_id=eq.${encodeURIComponent(workspaceId)}` : "workspace_id=is.null";
}

export async function getChangesSince(env: CloudAssistantEnv, userId: string, cursor: number, workspaceId: string | null = null) {
  const safeCursor = Math.max(0, Math.floor(cursor || 0));
  const rows = await dbJson<Json[]>(env, `navopath_cloud_change_sets?select=id,workspace_id,change_cursor,source,status,summary,reason,changes,base_revision,applied_revision,undo_expires_at,undone_at,created_at&user_id=eq.${encodeURIComponent(userId)}&${workspaceFilterQuery(workspaceId)}&change_cursor=gt.${safeCursor}&order=change_cursor.asc&limit=100`);
  return { cursor: rows.length ? rows[rows.length - 1].change_cursor : safeCursor, changes: rows };
}

export async function getActivityHistory(env: CloudAssistantEnv, userId: string, limit = 30, workspaceId: string | null = null) {
  return dbJson<Json[]>(env, `navopath_cloud_change_sets?select=id,workspace_id,change_cursor,source,status,summary,reason,changes,base_revision,applied_revision,undo_expires_at,undone_at,created_at&user_id=eq.${encodeURIComponent(userId)}&${workspaceFilterQuery(workspaceId)}&order=change_cursor.desc&limit=${Math.max(1, Math.min(100, Math.floor(limit)))}`);
}

export async function undoChange(env: CloudAssistantEnv, userId: string, changeSetId: string, workspaceId: string | null = null, options: { splitOnly?: boolean } = {}) {
  const rows = await dbJson<Json[]>(env, `navopath_cloud_change_sets?select=id,workspace_id,status,applied_revision,undo_expires_at,inverse_operations${options.splitOnly ? ",changes" : ""}&user_id=eq.${encodeURIComponent(userId)}&id=eq.${encodeURIComponent(changeSetId)}&limit=1`);
  const change = rows[0];
  if (!change) throw new Error("Change set not found");
  const changeWorkspaceId: string | null = change.workspace_id || null;
  if (changeWorkspaceId !== (workspaceId ?? null)) {
    throw new Error("WORKSPACE_SCOPE_FORBIDDEN: Change set does not belong to the target workspace.");
  }
  if (options.splitOnly && (change.changes?.length !== 1 || !change.changes[0].split)) throw new Error("Not a split");
  const { target, profile } = await getCloudProfileWithMeta(env, userId, changeWorkspaceId);
  if (change.status !== "applied" || change.applied_revision !== profile.revision) throw new Error("Later workspace changes prevent undo");
  if (!change.undo_expires_at || Date.parse(change.undo_expires_at) < Date.now()) throw new Error("Undo window expired");
  const nextData = applyInverseOperations(profile.data, change.inverse_operations);
  const result = await dbJson<Json[]>(env, "rpc/undo_navopath_cloud_change_set", { method: "POST", body: JSON.stringify({ target_user_id: userId, target_change_set_id: changeSetId, expected_revision: profile.revision, next_data: nextData, target_workspace_id: changeWorkspaceId }) });
  return { ...workspaceMeta(target), ...result[0] };
}

export async function confirmChange(env: CloudAssistantEnv, userId: string, changeSetId: string, workspaceId: string | null = null) {
  const rows = await dbJson<Json[]>(env, `navopath_cloud_change_sets?select=id,workspace_id,status,base_revision,changes&user_id=eq.${encodeURIComponent(userId)}&id=eq.${encodeURIComponent(changeSetId)}&limit=1`);
  const change = rows[0];
  if (!change || change.status !== "pending_confirmation") throw new Error("Pending change set not found");
  const changeWorkspaceId: string | null = change.workspace_id || null;
  if (changeWorkspaceId !== (workspaceId ?? null)) {
    throw new Error("WORKSPACE_SCOPE_FORBIDDEN: Change set does not belong to the target workspace.");
  }
  const { target, profile } = await getCloudProfileWithMeta(env, userId, changeWorkspaceId);
  if (change.base_revision !== profile.revision) throw new Error("Workspace changed after confirmation was requested");
  const operations = Array.isArray(change.changes) ? change.changes.map((item: Json) => item.operation) : [];
  const preview = previewTaskOperations(profile.data, operations, { allowProtected: true });
  if (!preview.changes.length) throw new Error("Pending change set has no valid operations");
  const result = await dbJson<Json[]>(env, "rpc/confirm_navopath_cloud_change_set", { method: "POST", body: JSON.stringify({ target_user_id: userId, target_change_set_id: changeSetId, expected_revision: profile.revision, next_data: preview.data, next_changes: preview.changes, next_inverse_operations: preview.inverseOperations, next_undo_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), target_workspace_id: changeWorkspaceId }) });
  return { ...workspaceMeta(target), ...result[0] };
}

export async function getWorkspaceEvents(env: CloudAssistantEnv, userId: string, cursor?: number, limit = 5) {
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) throw new Error("Invalid workspace event cursor");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10) throw new Error("Workspace event limit must be between 1 and 10");
  const query = new URLSearchParams({
    select: "id,event_cursor,changed_files,fragments,summary,schedule_impact,source_timestamp,created_at,status",
    user_id: `eq.${userId}`,
    order: `event_cursor.${cursor === undefined ? "desc" : "asc"}`,
    limit: String(limit + 1),
  });
  if (cursor !== undefined) query.set("event_cursor", `gt.${cursor}`);
  const rows = await dbJson<Json[]>(env, `navopath_workspace_events?${query}`);
  const events = rows.slice(0, limit);
  if (cursor === undefined) events.reverse();
  return {
    events,
    next_cursor: events.length ? Number(events[events.length - 1].event_cursor) : (cursor ?? 0),
    has_more: cursor !== undefined && rows.length > limit,
    older_events_omitted: cursor === undefined && rows.length > limit,
    checked_at: isoNow(),
    content_scope: "Previously uploaded allowlisted file changes and bounded excerpts; this does not read the live iCloud vault.",
  };
}

export async function ingestWorkspaceEvent(env: CloudAssistantEnv, userId: string, payload: Json) {
  const dedupeKey = cleanText(payload.dedupe_key, 200);
  const summary = redactSensitiveText(payload.summary, 4000);
  const scheduleImpact = redactSensitiveText(payload.schedule_impact, 2000);
  const timestamp = cleanText(payload.timestamp, 64);
  if (!/^[A-Za-z0-9._:-]{8,200}$/.test(dedupeKey)) throw new Error("Invalid dedupe_key");
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) throw new Error("Invalid timestamp");
  const changedFiles = Array.isArray(payload.changed_files) ? payload.changed_files.slice(0, 100).map((entry: unknown) => typeof entry === "string" ? cleanText(entry, 500) : { path: cleanText((entry as Json)?.path, 500), change_type: cleanText((entry as Json)?.change_type, 32), content_hash: cleanText((entry as Json)?.content_hash, 128) }).filter((entry: unknown) => typeof entry === "string" ? entry : (entry as Json).path) : [];
  const fragments = Array.isArray(payload.fragments) ? payload.fragments.slice(0, 20).map((entry: Json) => ({ path: cleanText(entry?.path, 500), excerpt: redactSensitiveText(entry?.excerpt, 4000), content_hash: cleanText(entry?.content_hash, 128) })).filter((entry: Json) => entry.path && entry.excerpt) : [];
  const fragmentBytes = new TextEncoder().encode(JSON.stringify(fragments)).byteLength;
  if (fragmentBytes > 24_000) throw new Error("Workspace fragments exceed 24 KB");
  const existing = await dbJson<Json[]>(env, `navopath_workspace_events?select=id,event_cursor,status&user_id=eq.${encodeURIComponent(userId)}&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`);
  if (existing[0]) return { accepted: true, duplicate: true, event: existing[0] };
  try {
    const created = await dbJson<Json[]>(env, "navopath_workspace_events", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ user_id: userId, dedupe_key: dedupeKey, changed_files: changedFiles, fragments, summary, schedule_impact: scheduleImpact, source_timestamp: new Date(timestamp).toISOString() }) });
    await env.ASSISTANT_QUEUE.send({ userId, trigger: "workspace_event" }, { delaySeconds: 45 });
    return { accepted: true, duplicate: false, event: created[0] };
  } catch (error) {
    const raced = await dbJson<Json[]>(env, `navopath_workspace_events?select=id,event_cursor,status&user_id=eq.${encodeURIComponent(userId)}&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`);
    if (raced[0]) return { accepted: true, duplicate: true, event: raced[0] };
    throw error;
  }
}

export async function configureCloudAssistant(env: CloudAssistantEnv, userId: string, enabled: boolean, emailEnabled: boolean, preferences: Json = {}) {
  const rows = await dbJson<Json[]>(env, "navopath_cloud_assistant_settings?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify({ user_id: userId, enabled, email_enabled: emailEnabled, timezone: "Asia/Shanghai", morning_time: "08:30", evening_time: "20:30", quiet_after: "19:00", quiet_until: "08:30", preferences: { policyVersion: CLOUD_ASSISTANT_POLICY_VERSION, ...preferences }, updated_at: isoNow() }) });
  return rows[0];
}

function nextMorning() {
  const date = shanghaiDate();
  const target = new Date(`${shanghaiClockMinutes() >= 8 * 60 + 30 ? addDays(date, 1) : date}T00:30:00Z`);
  return target.toISOString();
}

export async function sendNotification(env: CloudAssistantEnv, userId: string, input: Json) {
  const kind = ["summary", "material_change", "deadline_risk", "weather", "needs_input", "gap_check", "task_start", "unfinished_tasks", "daily_review"].includes(input.kind) ? input.kind : "summary";
  const urgency = input.urgency === "urgent" ? "urgent" : "normal";
  const title = cleanText(input.title, 160);
  const body = cleanText(input.body, 2000);
  const idempotencyKey = cleanText(input.idempotency_key, 240);
  if (!title || !body || !/^[A-Za-z0-9._:-]{8,240}$/.test(idempotencyKey)) throw new Error("Invalid notification");
  const currentMinutes = shanghaiClockMinutes();
  const quiet = (currentMinutes >= 19 * 60 || currentMinutes < 8 * 60 + 30) && input.allow_during_quiet !== true;
  const interruptible = urgency === "urgent" && kind === "deadline_risk";
  const deliverAfter = quiet && !interruptible ? nextMorning() : isoNow();
  const settings = await dbJson<Json[]>(env, `navopath_cloud_assistant_settings?select=email_enabled&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
  const channels = ["in_app", ...(settings[0]?.email_enabled && input.email === true ? ["email"] : [])];
  const rows = await dbJson<Json[]>(env, "navopath_notifications?on_conflict=user_id,idempotency_key", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify({ user_id: userId, idempotency_key: idempotencyKey, kind, title, body, urgency, channels, status: quiet && !interruptible ? "deferred" : "sent", deliver_after: deliverAfter, sent_at: quiet && !interruptible ? null : isoNow(), metadata: input.metadata && typeof input.metadata === "object" ? input.metadata : {} }) });
  if (rows[0] && channels.includes("email") && (!quiet || interruptible)) await sendEmail(env, userId, title, body);
  return rows[0] || { duplicate: true };
}

async function sendEmail(env: CloudAssistantEnv, userId: string, subject: string, body: string) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) return;
  const userResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { headers: serviceAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY) });
  if (!userResponse.ok) return;
  const email = (await userResponse.json() as Json).email;
  if (typeof email !== "string" || !email.includes("@")) return;
  await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: env.RESEND_FROM, to: [email], subject, text: body }) });
}

async function deliverDueNotifications(env: CloudAssistantEnv, userId: string) {
  const due = await dbJson<Json[]>(env, `navopath_notifications?select=id,title,body,channels&user_id=eq.${encodeURIComponent(userId)}&status=eq.deferred&deliver_after=lte.${encodeURIComponent(isoNow())}&order=created_at.asc&limit=20`);
  for (const notification of due) {
    if (Array.isArray(notification.channels) && notification.channels.includes("email")) await sendEmail(env, userId, notification.title, notification.body);
    await serviceDb(env, `navopath_notifications?id=eq.${encodeURIComponent(notification.id)}&user_id=eq.${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ status: "sent", sent_at: isoNow() }) });
  }
}

async function fetchLocalWeather(preferences: Json) {
  const location = preferences?.location;
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(latitude))}&longitude=${encodeURIComponent(String(longitude))}&current=temperature_2m,precipitation,rain,weather_code,wind_speed_10m&hourly=precipitation_probability,temperature_2m,weather_code&forecast_days=2&timezone=Asia%2FShanghai`;
  const response = await fetch(url, { headers: { "user-agent": "NavoPath-Cloud-Assistant/1.0" }, signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Weather request failed (${response.status})`);
  const data = await response.json() as Json;
  return { locationLabel: cleanText(location?.label, 120), current: data.current || {}, next24Hours: (data.hourly?.time || []).slice(0, 24).map((time: string, index: number) => ({ time, precipitationProbability: data.hourly?.precipitation_probability?.[index], temperature: data.hourly?.temperature_2m?.[index], weatherCode: data.hourly?.weather_code?.[index] })) };
}

function compactWorkspace(profile: Profile, date: string) {
  const tomorrow = addDays(date, 1);
  const tasks = (profile.data.tasks || []).filter((task: Json) => !task.completed).slice(0, 160).map((task: Json) => ({ id: task.id, title: cleanText(task.title, 300), projectId: task.projectId || null, dueDate: task.dueDate || null, priority: task.priority || null, importance: task.importance || null, urgency: task.urgency || null, estimatedMinutes: Math.round((Number(task.estimatedHours) || 0.5) * 60), agentLocked: taskLocked(task), hardDeadline: hardDeadline(task), subtasks: (task.subtasks || []).slice(0, 12).map((subtask: Json) => ({ id: subtask.id, title: cleanText(subtask.title, 240), completed: Boolean(subtask.completed || subtask.done) })), schedule: (task.timelineRecords || []).filter((record: Json) => [date, tomorrow].includes(record.scheduledDate) && (!record.executionStatus || record.executionStatus === "scheduled")).map((record: Json) => ({ id: record.id, date: record.scheduledDate, start: record.scheduledStart, endDate: record.scheduledEndDate || record.scheduledDate, end: record.scheduledEnd })) }));
  const habits = (profile.data.habits || []).filter((habit: Json) => habit.archived !== true).slice(0, 40).map((habit: Json) => ({ id: habit.id, title: cleanText(habit.title, 240), defaultDurationMinutes: Math.max(5, Math.min(720, Number(habit.defaultDurationMinutes) || 30)), frequencyRule: habit.frequencyRule || "daily", activeWeekdays: Array.isArray(habit.activeWeekdays) ? habit.activeWeekdays.slice(0, 7) : [], reminder: habit.reminder?.enabled ? { enabled: true, time: cleanText(habit.reminder.time, 5) } : { enabled: false } }));
  const habitHistory = (profile.data.habitDailyStates || []).filter((state: Json) => state.date >= addDays(date, -30) && state.date <= date).slice(-500).map((state: Json) => ({ habitId: state.habitId, date: state.date, completed: state.completed === true }));
  const dayTasks: Array<{ task: Json; record: Json }> = (profile.data.tasks || []).flatMap((task: Json) => (task.timelineRecords || []).filter((record: Json) => record.scheduledDate === date).map((record: Json) => ({ task, record })));
  const plannedMinutes = dayTasks.reduce((total, item) => total + Math.max(0, Math.round((fixedShanghaiTimestamp(item.record.scheduledEndDate || date, item.record.scheduledEnd) - fixedShanghaiTimestamp(item.record.scheduledDate, item.record.scheduledStart)) / 60_000)), 0);
  const completedTasks = dayTasks.filter((item) => item.task.completed || item.record.executionStatus === "completed").length;
  const actualMinutes = (profile.data.timeEntries || []).reduce((total: number, entry: Json) => {
    const start = shanghaiDateTime(entry.startAt);
    return total + (start?.date === date ? Math.max(0, Math.round(Number(entry.durationMinutes) || 0)) : 0);
  }, 0);
  return { revision: profile.revision, date, tomorrow, tasks, habits, habitHistory, dayReview: { scheduledBlocks: dayTasks.length, completedBlocks: completedTasks, unfinishedBlocks: dayTasks.filter((item) => !item.task.completed && item.record.executionStatus === "scheduled").length, plannedMinutes, actualMinutes } };
}

function mergeFileSnapshot(previous: unknown, events: Json[]) {
  const previousFiles = previous && typeof previous === "object" && Array.isArray((previous as Json).files) ? (previous as Json).files : [];
  const files = new Map<string, Json>();
  for (const item of previousFiles.slice(-100)) {
    const path = cleanText(item?.path, 500);
    if (path) files.set(path, { path, change_type: cleanText(item.change_type, 32), content_hash: cleanText(item.content_hash, 128), excerpt: cleanText(item.excerpt, 2000), timestamp: cleanText(item.timestamp, 64) });
  }
  for (const event of events) {
    for (const raw of event.changed_files || []) {
      const item = typeof raw === "string" ? { path: raw } : raw;
      const path = cleanText(item?.path, 500);
      if (!path) continue;
      if (item.change_type === "deleted") files.delete(path);
      else files.set(path, { ...(files.get(path) || {}), path, change_type: cleanText(item.change_type, 32), content_hash: cleanText(item.content_hash, 128), timestamp: event.source_timestamp });
    }
    for (const fragment of event.fragments || []) {
      const path = cleanText(fragment?.path, 500);
      if (!path) continue;
      files.set(path, { ...(files.get(path) || {}), path, content_hash: cleanText(fragment.content_hash, 128), excerpt: cleanText(fragment.excerpt, 2000), timestamp: event.source_timestamp });
    }
  }
  return [...files.values()].sort((a, b) => String(a.timestamp || "").localeCompare(String(b.timestamp || ""))).slice(-100);
}

/**
 * Reuse the last compact planner and behavior snapshots while the source
 * workspace revision and planning date are unchanged. File snapshots only
 * need to be merged when new workspace events arrive.
 */
export function hasReusableAssistantSnapshots(state: Json, revision: number, date: string) {
  const lastSnapshot = state?.last_snapshot;
  const cachedPlanner = lastSnapshot?.planner;
  const cachedBehaviorProfile = state?.behavior_profile;
  return Boolean(
    lastSnapshot?.version === ASSISTANT_SNAPSHOT_VERSION &&
    cachedPlanner &&
    cachedPlanner.revision === revision &&
    cachedPlanner.date === date &&
    cachedBehaviorProfile &&
    typeof cachedBehaviorProfile === "object" &&
    !Array.isArray(cachedBehaviorProfile),
  );
}

export function buildAssistantSnapshots(profile: Profile, state: Json, events: Json[], date: string) {
  const lastSnapshot = state?.last_snapshot;
  const cacheVersionMatches = lastSnapshot?.version === ASSISTANT_SNAPSHOT_VERSION;
  const reuse = hasReusableAssistantSnapshots(state, profile.revision, date);
  const plannerSnapshot = reuse ? lastSnapshot.planner : compactWorkspace(profile, date);
  const behaviorProfile = reuse ? state.behavior_profile : buildBehaviorProfile(profile.data, date);
  const cachedFiles = lastSnapshot?.files;
  const fileSnapshotCacheHit = cacheVersionMatches && events.length === 0 && Array.isArray(cachedFiles);
  // Pre-versioned snapshots still hold the only history for unchanged files.
  const previous = cacheVersionMatches || lastSnapshot?.version == null ? lastSnapshot : null;
  const fileSnapshot = fileSnapshotCacheHit ? cachedFiles : mergeFileSnapshot(previous, events);
  return {
    plannerSnapshot, behaviorProfile, fileSnapshot,
    cacheHits: { planner: reuse, behaviorProfile: reuse, fileSnapshot: fileSnapshotCacheHit },
  };
}

const resultTool = {
  type: "function",
  function: {
    name: "batch_update_tasks",
    description: "Propose a validated NavoPath task batch and an optional notification. The backend decides whether to apply it.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["summary", "reason", "operations", "notification"],
      properties: {
        summary: { type: "string", maxLength: 1200 },
        reason: { type: "string", maxLength: 1200 },
        operations: { type: "array", maxItems: 30, items: { type: "object", additionalProperties: false, required: ["type", "taskId", "title", "projectId", "dueDate", "date", "startTime", "durationMinutes", "notes", "blockId", "patch", "subtasks", "reason"], properties: { type: { type: "string", enum: ["create_task", "update_task", "split_task", "reschedule_task", "upsert_schedule_block"] }, taskId: { type: ["string", "null"] }, title: { type: ["string", "null"] }, projectId: { type: ["string", "null"] }, dueDate: { type: ["string", "null"] }, date: { type: ["string", "null"] }, startTime: { type: ["string", "null"] }, durationMinutes: { type: ["integer", "null"] }, notes: { type: ["string", "null"] }, blockId: { type: ["string", "null"] }, patch: { type: ["object", "null"], additionalProperties: false, required: ["title", "notes", "projectId", "completed", "dueDate", "estimatedHours"], properties: { title: { type: ["string", "null"] }, notes: { type: ["string", "null"] }, projectId: { type: ["string", "null"] }, completed: { type: ["boolean", "null"] }, dueDate: { type: ["string", "null"] }, estimatedHours: { type: ["number", "null"] } } }, subtasks: { type: ["array", "null"], maxItems: 12, items: { type: "object", additionalProperties: false, required: ["title", "estimateMinutes"], properties: { title: { type: "string" }, estimateMinutes: { type: "integer" } } } }, reason: { type: "string" } } } },
        notification: { type: ["object", "null"], additionalProperties: false, required: ["kind", "title", "body", "urgency"], properties: { kind: { type: "string", enum: ["summary", "material_change", "deadline_risk", "weather", "needs_input"] }, title: { type: "string" }, body: { type: "string" }, urgency: { type: "string", enum: ["normal", "urgent"] } } },
      },
    },
  },
};

async function callDecisionModel(env: CloudAssistantEnv, context: Json) {
  const response = await fetch(`${env.SUPABASE_URL}/functions/v1/ai-assistant`, { method: "POST", headers: { ...edgeFunctionAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY), "content-type": "application/json" }, body: JSON.stringify({ mode: "cloud_decision", cloudContext: context, cloudTool: resultTool }), signal: AbortSignal.timeout(55_000) });
  if (!response.ok) throw new Error(`Decision model failed (${response.status})`);
  const payload = await response.json() as Json;
  const call = payload?.toolCall;
  if (call?.name !== "batch_update_tasks" || typeof call.arguments !== "string") throw new Error("Decision model did not return the required tool call");
  const parsed = JSON.parse(call.arguments);
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.operations)) throw new Error("Decision model returned invalid arguments");
  return { summary: cleanText(parsed.summary, 1200), reason: cleanText(parsed.reason, 1200), operations: normalizeTaskOperations(parsed.operations), notification: parsed.notification && typeof parsed.notification === "object" ? parsed.notification : null, model: payload.model || "deepseek-ai/DeepSeek-V4-Flash" };
}

async function claimJob(env: CloudAssistantEnv, message: AssistantMessage, eventIds: string[], key: string) {
  const rows = await dbJson<Json[]>(env, "rpc/claim_navopath_assistant_job", { method: "POST", body: JSON.stringify({ target_user_id: message.userId, next_idempotency_key: key, next_trigger: message.trigger, next_event_ids: eventIds }) });
  return rows[0];
}

async function updateJob(env: CloudAssistantEnv, jobId: string, patch: Json) {
  await serviceDb(env, `navopath_assistant_jobs?id=eq.${encodeURIComponent(jobId)}`, { method: "PATCH", body: JSON.stringify(patch) });
}

async function processGapCheck(env: CloudAssistantEnv, userId: string, profile: Profile, settings: Json, state: Json, date: string) {
  const preferences = settings.preferences || {};
  if (preferences.gapCheck?.enabled === false || profile.settings.proactiveAssistantGapChecks === false) return { skipped: "gap_check_disabled" };
  const nowMinutes = shanghaiClockMinutes();
  const quietAfter = clockMinutes(settings.quiet_after?.slice?.(0, 5), 19 * 60);
  if (nowMinutes >= quietAfter) return { skipped: "quiet_hours" };
  const startMinutes = clockMinutes(preferences.workStart || profile.settings.scheduleDayStartTime, 8 * 60);
  const endMinutes = Math.min(clockMinutes(preferences.workEnd || profile.settings.dayEndTime, 22 * 60), quietAfter);
  const thresholdMinutes = Math.max(15, Math.min(180, Number(profile.settings.proactiveAssistantGapThresholdMinutes) || Number(preferences.gapCheck?.thresholdMinutes) || Number(state.behavior_profile?.gapThresholdMinutes) || 60));
  const busy = await dbJson<Json[]>(env, `navopath_calendar_occurrences?select=start_at,end_at&user_id=eq.${encodeURIComponent(userId)}&status=neq.cancelled&start_date=lte.${date}&end_date=gte.${date}&limit=100`);
  const gap = findUnrecordedGap(profile.data, { date, nowMinutes, startMinutes, endMinutes, thresholdMinutes, busy });
  if (!gap) return { skipped: "no_unrecorded_gap" };
  const key = `gap:${date}:${gap.startTime}`;
  const notification = await sendNotification(env, userId, {
    kind: "gap_check",
    title: "补记一段时间",
    body: `${gap.startTime}–${gap.endTime} 没有安排或实际记录。你刚才做了什么？`,
    urgency: "normal",
    idempotency_key: key,
    metadata: { action: "gap_check", date, startTime: gap.startTime, endTime: gap.endTime, thresholdMinutes },
  });
  await serviceDb(env, "navopath_cloud_assistant_state?on_conflict=user_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ user_id: userId, last_gap_check_at: isoNow(), updated_at: isoNow() }),
  });
  return { gap, notification };
}

function settingClock(settings: Json, primary: string, fallback: string) {
  const value = typeof settings[primary] === "string" && CLOCK.test(settings[primary]) ? settings[primary] : fallback;
  return value;
}

type NotificationProfile = { user_id?: string; tasks?: Json[]; settings?: Json; revision?: number };

async function processNotificationTick(
  env: CloudAssistantEnv,
  userId: string,
  date: string,
  preloadedSettings?: Json,
  now = new Date(),
  preloadedProfile?: NotificationProfile | null,
) {
  const [profileRows, settingsRows] = await Promise.all([
    preloadedProfile === undefined
      ? dbJson<Array<NotificationProfile>>(
          env,
          `dayflow_profiles?select=revision,settings,tasks:data-%3Etasks&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
        )
      : Promise.resolve(preloadedProfile ? [preloadedProfile] : []),
    preloadedSettings
      ? Promise.resolve([preloadedSettings])
      : dbJson<Json[]>(env, `navopath_cloud_assistant_settings?select=*&user_id=eq.${encodeURIComponent(userId)}&limit=1`),
  ]);
  const profileRow = profileRows[0];
  if (!profileRow) throw new Error("Workspace not found");
  const profile = {
    data: { tasks: Array.isArray(profileRow.tasks) ? profileRow.tasks : [] },
    settings: profileRow.settings || {},
    revision: Number(profileRow.revision || 0),
  };
  const assistantSettings = settingsRows[0] || {};
  if (!navoAiPluginEnabled(profile.settings) || assistantSettings.enabled !== true || profile.settings.proactiveAssistantEnabled === false) return { skipped: "disabled" };
  const local = shanghaiDateTime(now.toISOString());
  if (!local) return { skipped: "invalid_clock" };
  if (local.minutes >= 8 * 60 + 30 && local.minutes < 19 * 60) {
    await deliverDueNotifications(env, userId);
  }
  const startTime = settingClock(profile.settings, "scheduleDayStartTime", settingClock(profile.settings, "aiStartBriefTime", String(assistantSettings.morning_time || "08:30").slice(0, 5)));
  const endTime = settingClock(profile.settings, "dayEndTime", settingClock(profile.settings, "aiEndBriefTime", String(assistantSettings.evening_time || "20:30").slice(0, 5)));
  const result = { startReminders: 0, unfinished: 0, queued: [] as string[] };
  const starts = findUpcomingTaskStarts(profile.data, now);
  await Promise.all(starts.map((item) => sendNotification(env, userId, {
    kind: "task_start",
    title: "任务即将开始",
    body: `${item.startTime}–${item.endTime}：${item.title}`,
    urgency: "normal",
    allow_during_quiet: true,
    idempotency_key: `task-start:${item.date}:${item.recordId}`,
    metadata: { action: "task_start", taskId: item.taskId, recordId: item.recordId, date: item.date, startTime: item.startTime, endTime: item.endTime },
  })));
  result.startReminders = starts.length;

  if (local.minutes % 30 === 0) {
    await env.ASSISTANT_QUEUE.send({ userId, trigger: "gap_check", scheduledDate: date });
    result.queued.push("gap_check");
  }
  if (`${String(Math.floor(local.minutes / 60)).padStart(2, "0")}:${String(local.minutes % 60).padStart(2, "0")}` === startTime && profile.settings.aiBriefsEnabled !== false) {
    await env.ASSISTANT_QUEUE.send({ userId, trigger: "morning", scheduledDate: date });
    result.queued.push("morning");
  }
  if (`${String(Math.floor(local.minutes / 60)).padStart(2, "0")}:${String(local.minutes % 60).padStart(2, "0")}` === endTime) {
    const unfinished = findUnfinishedTasks(profile.data, date, now);
    if (unfinished.length) {
      await sendNotification(env, userId, {
        kind: "unfinished_tasks",
        title: "今天还有任务未完成",
        body: `有 ${unfinished.length} 个时间轴任务未完成，请确认下一步安排。`,
        urgency: "normal",
        allow_during_quiet: true,
        idempotency_key: `unfinished:${date}`,
        metadata: { action: "unfinished_tasks", date, items: unfinished },
      });
      result.unfinished = unfinished.length;
    }
    if (profile.settings.aiBriefsEnabled !== false) {
      await env.ASSISTANT_QUEUE.send({ userId, trigger: "evening", scheduledDate: date });
      result.queued.push("evening");
    }
  }
  return result;
}

export async function processAssistantMessage(env: CloudAssistantEnv, message: AssistantMessage) {
  const date = message.scheduledDate || shanghaiDate();
  if (message.trigger === "notification_tick") return processNotificationTick(env, message.userId, date);
  let events: Json[] = [];
  if (message.trigger === "workspace_event") {
    const readyBefore = new Date(Date.now() - EVENT_SETTLE_SECONDS * 1000).toISOString();
    events = await dbJson<Json[]>(env, "rpc/claim_navopath_workspace_events", { method: "POST", body: JSON.stringify({ target_user_id: message.userId, ready_before: readyBefore, max_events: 50 }) });
    if (!events.length) return { skipped: "no_new_events" };
  }
  const eventIds = events.map((event) => event.id).sort();
  const key = message.trigger === "workspace_event"
    ? `event:${await sha256(eventIds.join(":"))}`
    : message.trigger === "gap_check"
      ? `gap-run:${date}:${Math.floor(shanghaiClockMinutes() / 30)}`
      : `schedule:${message.trigger}:${date}`;
  const job = await claimJob(env, message, eventIds, key);
  if (!job?.claimed) return { skipped: "duplicate_job" };
  try {
    const gap = message.trigger === "gap_check";
    const db = (path: string, init?: RequestInit) => serviceDb(env, path, init);
    const [meta, settingsRows, stateRows, activityRows] = await Promise.all([
      gap ? loadProfileMeta(db, message.userId) : assistantMeta(env, message.userId),
      dbJson<Json[]>(env, `navopath_cloud_assistant_settings?select=enabled,intro_seen,preferences,quiet_after&user_id=eq.${encodeURIComponent(message.userId)}&limit=1`),
      dbJson<Json[]>(env, `navopath_cloud_assistant_state?select=${gap ? "behavior_profile" : "last_snapshot,behavior_profile,last_scan_summary,event_cursor"}&user_id=eq.${encodeURIComponent(message.userId)}&limit=1`),
      gap
        ? Promise.resolve([] as Json[])
        : dbJson<Json[]>(env, `navopath_cloud_change_sets?select=source,status,summary,reason,created_at&user_id=eq.${encodeURIComponent(message.userId)}&order=change_cursor.desc&limit=20`),
    ]);
    const reuse = "settings" in meta && hasReusableAssistantSnapshots(stateRows[0], meta.revision, date);
    const profile: Profile = reuse
      ? { ...meta, data: {} }
      : await loadCachedProfile<Json, Json>(env.SUPABASE_URL, db, message.userId, { knownMeta: meta });
    const assistantSettings = settingsRows[0] || {};
    if (!navoAiPluginEnabled(profile.settings) || (message.trigger !== "workspace_event" && (assistantSettings.enabled !== true || profile.settings.proactiveAssistantEnabled === false))) {
      // Keep the original workspace facts, but do not keep retrying disabled AI jobs.
      if (events.length) await serviceDb(env, `navopath_workspace_events?id=in.(${events.map((event) => event.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ status: "processed", processed_at: isoNow(), failure_reason: "AI plugin disabled" }) });
      await updateJob(env, job.job_id, { status: "completed", result: { skipped: "disabled" }, finished_at: isoNow() });
      return { skipped: "disabled" };
    }
    await deliverDueNotifications(env, message.userId);
    if (assistantSettings.intro_seen !== true && profile.settings.proactiveAssistantIntroSeen !== true) {
      const notification = await sendNotification(env, message.userId, {
        kind: "summary", title: "Navo AI 已准备好主动规划", body: "它会基于你的计划和实际时长主动安排普通任务；你可以随时在设置中关闭或调整。",
        urgency: "normal", idempotency_key: `assistant-intro:${message.userId}`.slice(0, 240),
      });
      await updateJob(env, job.job_id, { status: "completed", result: { skipped: "intro_pending", notification }, finished_at: isoNow() });
      return { skipped: "intro_pending", notification };
    }
    if (message.trigger === "gap_check") {
      const result = await processGapCheck(env, message.userId, profile, assistantSettings, stateRows[0] || {}, date);
      await updateJob(env, job.job_id, { status: "completed", result, finished_at: isoNow() });
      return result;
    }
    const { behaviorProfile, plannerSnapshot, fileSnapshot } = buildAssistantSnapshots(profile, stateRows[0] || {}, events, date);
    const weatherPreferences = { ...(assistantSettings.preferences || {}), location: profile.settings.proactiveAssistantLocation || assistantSettings.preferences?.location };
    const weather = message.trigger === "morning" ? await fetchLocalWeather(weatherPreferences).catch(() => null) : null;
    const eventContext = events.map((event) => ({ changed_files: event.changed_files, fragments: event.fragments, summary: event.summary, schedule_impact: event.schedule_impact, timestamp: event.source_timestamp }));
    const context = { trigger: message.trigger, timezone: "Asia/Shanghai", language: profile.settings.language === "zh" ? "zh" : "en", workspace: plannerSnapshot, weather, events: eventContext, workspaceSnapshot: fileSnapshot.slice(-40).map((file) => ({ ...file, excerpt: cleanText(file.excerpt, 800) })), persistentState: { preferences: { ...(assistantSettings.preferences || {}), autoAdjust: profile.settings.proactiveAssistantAutoAdjust !== false }, behaviorProfile, lastScanSummary: stateRows[0]?.last_scan_summary || "", eventCursor: stateRows[0]?.event_cursor || 0, recentActivity: activityRows } };
    await updateJob(env, job.job_id, { model_called: true });
    const decision = await callDecisionModel(env, context);
    const latestMeta = await assistantMeta(env, message.userId);
    if (!navoAiPluginEnabled(latestMeta.settings)) {
      if (events.length) await serviceDb(env, `navopath_workspace_events?id=in.(${events.map((event) => event.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ status: "processed", processed_at: isoNow(), failure_reason: "AI plugin disabled" }) });
      await updateJob(env, job.job_id, { status: "completed", result: { skipped: "disabled" }, finished_at: isoNow() });
      return { skipped: "disabled" };
    }
    const operations = message.trigger === "evening" || profile.settings.proactiveAssistantAutoAdjust === false || latestMeta.settings.proactiveAssistantAutoAdjust === false ? [] : decision.operations;
    // Never pass a partial profile into task validation or reuse a pre-model revision for writes.
    const applied: BatchUpdateTasksResult = operations.length
      ? await batchUpdateTasks(env, message.userId, {
          operations, dryRun: false, commit: true, idempotencyKey: key,
          source: message.trigger === "workspace_event" ? "workspace_event" : "cloud_assistant",
          summary: decision.summary, reason: decision.reason,
        })
      : { ...workspaceMeta(resolvedFromRow(null, latestMeta)), applied: false, revision: latestMeta.revision, changes: [] };
    const scheduledSummary = message.trigger === "morning" || message.trigger === "evening"
      ? await sendNotification(env, message.userId, {
          kind: message.trigger === "evening" ? "daily_review" : "summary",
          title: message.trigger === "evening" ? "今日收工复盘" : "今日开工简报",
          body: [decision.summary, decision.notification?.body].filter((item) => typeof item === "string" && item.trim()).join("\n\n") || (message.trigger === "evening" ? "今天的复盘暂时没有更多内容。" : "今天的简报暂时没有更多内容。"),
          urgency: "normal",
          email: message.trigger === "morning",
          allow_during_quiet: true,
          idempotency_key: `${key}:brief`.slice(0, 240),
          metadata: { action: message.trigger === "evening" ? "daily_review" : "morning_brief", date, targetConversation: message.trigger === "evening" ? "navopath-daily-review" : undefined, changeSetId: applied.changeSet?.change_set_id || null },
        })
      : decision.notification && (applied.applied || applied.confirmationRequired?.length || decision.notification.kind === "material_change" || decision.notification.kind === "deadline_risk" || decision.notification.kind === "weather" || decision.notification.kind === "needs_input")
        ? await sendNotification(env, message.userId, { ...decision.notification, idempotency_key: `${key}:notification`.slice(0, 240), metadata: { changeSetId: applied.changeSet?.change_set_id || null } })
        : null;
    const maxCursor = events.reduce((max, event) => Math.max(max, Number(event.event_cursor) || 0), Number(stateRows[0]?.event_cursor) || 0);
    await serviceDb(env, "navopath_cloud_assistant_state?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: message.userId, event_cursor: maxCursor, last_snapshot: { version: ASSISTANT_SNAPSHOT_VERSION, planner: plannerSnapshot, files: fileSnapshot }, behavior_profile: behaviorProfile, last_scan_summary: decision.summary, last_model_call_at: isoNow(), ...(message.trigger === "morning" ? { last_morning_run_date: date } : {}), ...(message.trigger === "evening" ? { last_evening_run_date: date } : {}), updated_at: isoNow() }) });
    if (events.length) await serviceDb(env, `navopath_workspace_events?id=in.(${events.map((event) => event.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ status: "processed", processed_at: isoNow() }) });
    const result = { model: decision.model, summary: decision.summary, applied, notification: scheduledSummary };
    await updateJob(env, job.job_id, { status: "completed", result, finished_at: isoNow() });
    return result;
  } catch (error) {
    const messageText = error instanceof Error ? error.message.slice(0, 1000) : "Assistant job failed";
    await updateJob(env, job.job_id, { status: "failed", failure_reason: messageText, finished_at: isoNow() });
    if (events.length) await serviceDb(env, `navopath_workspace_events?id=in.(${events.map((event) => event.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ status: "pending", failure_reason: messageText }) });
    throw error;
  }
}

export async function scheduleCloudRuns(env: CloudAssistantEnv, trigger: "morning" | "evening" | "gap_check" | "notification_tick", date = shanghaiDate()) {
  const rows = await dbJson<Array<{ user_id: string }>>(env, "navopath_cloud_assistant_settings?select=user_id&enabled=eq.true");
  await Promise.all(rows.map((row) => env.ASSISTANT_QUEUE.send({ userId: row.user_id, trigger, scheduledDate: date })));
  return rows.length;
}

/** Run minute-level deterministic checks without spending Queue operations. */
export async function processNotificationTicks(env: CloudAssistantEnv, date = shanghaiDate(), tickNow = new Date()) {
  const rows = await dbJson<Array<{ user_id: string } & Json>>(
    env,
    "navopath_cloud_assistant_settings?select=user_id,enabled,email_enabled,morning_time,evening_time,quiet_after,quiet_until,preferences&enabled=eq.true",
  );
  let failed = 0;
  for (let offset = 0; offset < rows.length; offset += 50) {
    const batch = rows.slice(offset, offset + 50);
    const userIds = batch.map((row) => encodeURIComponent(row.user_id)).join(",");
    const profiles = await dbJson<NotificationProfile[]>(
      env,
      `dayflow_profiles?select=user_id,revision,settings,tasks:data-%3Etasks&user_id=in.(${userIds})`,
    ).catch(() => null);
    // A failed batch falls back to isolated reads. A missing row stays missing.
    const byUser = profiles && new Map(profiles.map((profile) => [profile.user_id, profile]));
    const results = await Promise.allSettled(batch.map((row) => processNotificationTick(
      env, row.user_id, date, row, tickNow, byUser ? byUser.get(row.user_id) ?? null : undefined,
    )));
    failed += results.filter((result) => result.status === "rejected").length;
  }
  if (failed) throw new Error(`${failed} notification tick(s) failed`);
  return rows.length;
}
