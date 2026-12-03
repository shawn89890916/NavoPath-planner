import type {
  Language,
  Task,
  TimelineRecord,
  WidgetTimerMode,
  WidgetTimerPreferences,
  WidgetTimerRuntime,
  WidgetTimerTick,
} from "../types";
import { getTimerMode, getTimerModes } from "../extensions/timers";
import { timelineRecordBounds } from "./widgetSchedule";

export function advanceTaskElapsedSeconds(baseSeconds: number, startedAt: number, now: number): number {
  return Math.max(0, Math.floor(baseSeconds + Math.max(0, now - startedAt) / 1_000));
}

export type StoredTaskTimer = {
  taskId: string;
  elapsedSeconds: number;
  recordId?: string;
};

export function normalizeStoredTaskTimer(value: unknown): StoredTaskTimer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stored = value as Record<string, unknown>;
  if (typeof stored.taskId !== "string" || !stored.taskId.trim()) return null;
  const roundedElapsed = typeof stored.elapsed === "number" ? Math.floor(stored.elapsed) : -1;
  const elapsedSeconds = Number.isSafeInteger(roundedElapsed) && roundedElapsed >= 0 ? roundedElapsed : 0;
  const recordId = typeof stored.recordId === "string" && stored.recordId ? stored.recordId : undefined;
  return { taskId: stored.taskId, elapsedSeconds, ...(recordId && { recordId }) };
}

export type StopwatchTaskTimerAction = {
  type: "start" | "resume" | "pause";
  elapsedSeconds: number;
};

export function getStopwatchTaskTimerAction(
  taskId: string | null,
  elapsedBaseSeconds: number,
  startedAt: number | null,
  now: number,
): StopwatchTaskTimerAction {
  if (!taskId) return { type: "start", elapsedSeconds: 0 };
  if (startedAt === null) return { type: "resume", elapsedSeconds: Math.max(0, Math.floor(elapsedBaseSeconds)) };
  return {
    type: "pause",
    elapsedSeconds: advanceTaskElapsedSeconds(elapsedBaseSeconds, startedAt, now),
  };
}

export function getWidgetTimerModeChangeTaskAction(
  currentMode: WidgetTimerMode,
  taskId: string | null,
  elapsedBaseSeconds: number,
  startedAt: number | null,
  now: number,
): StopwatchTaskTimerAction | null {
  if (currentMode !== "stopwatch" || startedAt === null) return null;
  return getStopwatchTaskTimerAction(taskId, elapsedBaseSeconds, startedAt, now);
}

export function normalizeWidgetTimerMode(value: unknown, fallback: WidgetTimerMode): WidgetTimerMode {
  if (typeof value === "string" && (value === "stopwatch" || getTimerMode(value))) return value;
  return getTimerMode(fallback) ? fallback : "stopwatch";
}

export function getWidgetTimerSnapshotDisplaySeconds(
  mode: WidgetTimerMode,
  widgetDisplaySeconds: number,
  taskElapsedBase: number,
  taskRunning: boolean,
  taskStartedAt: number | null,
  now: number,
): number {
  if (mode !== "stopwatch") return widgetDisplaySeconds;
  return taskRunning && taskStartedAt !== null
    ? advanceTaskElapsedSeconds(taskElapsedBase, taskStartedAt, now)
    : Math.max(0, Math.floor(taskElapsedBase));
}

export function getWidgetTimerNotificationDescriptor(transition: string, lang: Language) {
  for (const item of getTimerModes()) {
    const descriptor = getTimerMode(item.mode)?.notification?.(transition, lang);
    if (descriptor) return descriptor;
  }
}

export const DEFAULT_WIDGET_TIMER_PREFERENCES: WidgetTimerPreferences = { mode: "stopwatch", countdownSeconds: 25 * 60 };

export const DEFAULT_WIDGET_RUNTIME: WidgetTimerRuntime = {
  mode: "stopwatch",
  phase: "stopwatch",
  running: false,
  round: 1,
  phaseStartedAt: 0,
};

export function createDeadlineAlignedTimerRuntime(mode: string, startAt: number, endAt: number, preferences: WidgetTimerPreferences): WidgetTimerRuntime | undefined {
  return getTimerMode(mode)?.createDeadlineRuntime?.(startAt, endAt, preferences);
}

function isValidCountdownTarget(value: unknown): value is number {
  return Number.isFinite(value) && Number(value) > 0;
}

export function taskDueDateTargetAt(dueDate?: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || "")) return undefined;
  const target = new Date(`${dueDate}T23:59:59.999`);
  return Number.isFinite(target.getTime()) ? target.getTime() : undefined;
}

export function resolveCountdownOverrun(tasks: readonly Task[], runtime: WidgetTimerRuntime, activeTaskId: string | null, now: number) {
  if (runtime.mode !== "countdown" || !runtime.countdownTaskId || !runtime.countdownTargetAt ||
    now < runtime.countdownTargetAt || (!runtime.running && activeTaskId !== runtime.countdownTaskId)) return;
  const task = tasks.find(item => item.id === runtime.countdownTaskId);
  const bounds = timelineRecordBounds(task, runtime.countdownRecordId, runtime.countdownTargetAt - 1);
  if (task && bounds) return { task, ...bounds, state: "active" as const };
}

export function resolveWidgetCountdownTarget(dueDate: string | undefined, taskId: string | undefined, runtime: WidgetTimerRuntime, scheduledEndAt?: number): number | undefined {
  if (isValidCountdownTarget(scheduledEndAt)) return scheduledEndAt;
  const dueDateTarget = taskDueDateTargetAt(dueDate);
  if (dueDateTarget !== undefined) return dueDateTarget;
  return runtime.mode === "countdown" && runtime.countdownTaskId === taskId && isValidCountdownTarget(runtime.countdownTargetAt)
    ? runtime.countdownTargetAt
    : undefined;
}

export function scheduleWidgetCountdown(task: Task, now: Date, durationMinutes: number): { record: TimelineRecord; countdownTargetAt: number } {
  const duration = Math.min(1_440, Math.max(1, Math.round(durationMinutes)));
  const start = new Date(now);
  start.setSeconds(0, 0);
  const end = new Date(start.getTime() + duration * 60_000);
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  const dateOf = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  const time = (value: Date) => `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
  return {
    record: {
      id: `${task.id}_widget_${start.getTime().toString(36)}`,
      taskId: task.id,
      scheduledDate: date,
      scheduledStart: time(start),
      scheduledEndDate: dateOf(end),
      scheduledEnd: time(end),
      executionStatus: "scheduled",
      createdAt: start.toISOString(),
    },
    countdownTargetAt: end.getTime(),
  };
}

function normalizeInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min
    ? Math.min(max, Math.round(parsed))
    : fallback;
}

export function normalizeWidgetTimerPreferences(
  value?: Partial<WidgetTimerPreferences> | null,
): WidgetTimerPreferences {
  const mode = normalizeWidgetTimerMode(value?.mode, "stopwatch");
  const preferences = { ...value, mode, countdownSeconds: normalizeInteger(value?.countdownSeconds, DEFAULT_WIDGET_TIMER_PREFERENCES.countdownSeconds, 1, 86_400) };
  return getTimerMode(mode)?.normalizePreferences(preferences) || preferences;
}

export function createWidgetTimerModeTransition(
  modeValue: unknown,
  currentPreferences: WidgetTimerPreferences,
  now: number,
  countdownTargetAt?: number,
) {
  const mode = normalizeWidgetTimerMode(modeValue, currentPreferences.mode);
  const preferences = normalizeWidgetTimerPreferences({ ...currentPreferences, mode });
  return {
    preferences,
    runtime: {
      ...createWidgetTimerRuntime(mode, now, preferences, countdownTargetAt),
      running: false,
      pausedAt: now,
    } satisfies WidgetTimerRuntime,
  };
}

export function normalizeWidgetTimerRuntime(
  value: Partial<WidgetTimerRuntime> | null | undefined,
  preferenceValue: Partial<WidgetTimerPreferences>,
  now: number,
): WidgetTimerRuntime {
  const preferences = normalizeWidgetTimerPreferences(preferenceValue);
  const provider = getTimerMode(preferences.mode);
  if (provider) return provider.normalizeRuntime(value, preferences, now);
  const phaseStartedAt = Number.isFinite(value?.phaseStartedAt) && value!.phaseStartedAt! >= 0 && value!.phaseStartedAt! <= now ? value!.phaseStartedAt! : now;
  const running = value?.mode === "stopwatch" && value.running === true;
  const pausedAt = Number.isFinite(value?.pausedAt) && value!.pausedAt! >= phaseStartedAt ? value!.pausedAt : undefined;
  return {
    ...DEFAULT_WIDGET_RUNTIME, running, phaseStartedAt,
    ...(pausedAt !== undefined || !running ? { pausedAt: pausedAt ?? now } : {}),
  };
}

function calculateWidgetWorkMilliseconds(
  value: WidgetTimerRuntime,
  preferenceValue: Partial<WidgetTimerPreferences>,
  from: number,
  now: number,
): number {
  if (!value.running || value.pausedAt !== undefined || now <= from) return 0;
  const provider = getTimerMode(value.mode);
  return provider ? provider.workMilliseconds(value, normalizeWidgetTimerPreferences(preferenceValue), from, now) : value.mode === "stopwatch" ? now - from : 0;
}

export function calculateWidgetWorkSeconds(
  value: WidgetTimerRuntime,
  preferenceValue: Partial<WidgetTimerPreferences>,
  from: number,
  now: number,
): number {
  return Math.floor(calculateWidgetWorkMilliseconds(value, preferenceValue, from, now) / 1_000);
}

export function accumulateWidgetWorkTime(
  value: WidgetTimerRuntime,
  preferenceValue: Partial<WidgetTimerPreferences>,
  from: number,
  now: number,
  priorRemainderMs: number,
): { wholeSeconds: number; remainderMs: number } {
  const totalMs = Math.max(0, priorRemainderMs)
    + calculateWidgetWorkMilliseconds(value, preferenceValue, from, now);
  return {
    wholeSeconds: Math.floor(totalMs / 1_000),
    remainderMs: totalMs % 1_000,
  };
}

export function createWidgetTimerRuntime(
  mode: WidgetTimerMode,
  now: number,
  value: Partial<WidgetTimerPreferences> = DEFAULT_WIDGET_TIMER_PREFERENCES,
  countdownTargetAt?: number,
): WidgetTimerRuntime {
  const preferences = normalizeWidgetTimerPreferences({ ...value, mode });
  const provider = getTimerMode(preferences.mode);
  return provider?.createRuntime(now, preferences, countdownTargetAt)
    ?? { ...DEFAULT_WIDGET_RUNTIME, running: true, phaseStartedAt: now };
}

export function resetWidgetTimerRuntime(
  runtime: WidgetTimerRuntime,
  preferenceValue: Partial<WidgetTimerPreferences>,
  now: number,
): WidgetTimerRuntime {
  const reset = createWidgetTimerRuntime(runtime.mode, now, preferenceValue, runtime.countdownTargetAt);
  if (runtime.mode === "countdown" && runtime.countdownTaskId) reset.countdownTaskId = runtime.countdownTaskId;
  if (runtime.mode === "countdown" && runtime.countdownRecordId) reset.countdownRecordId = runtime.countdownRecordId;
  return { ...reset, running: false, pausedAt: now };
}

export function resolvePomodoroSessionTaskId(runtime: WidgetTimerRuntime, recordedTaskId: string | null): string | null | undefined {
  if (runtime.mode !== "pomodoro") return undefined;
  if (typeof runtime.pomodoroTaskId === "string" || runtime.pomodoroTaskId === null) return runtime.pomodoroTaskId;
  // Restore sessions persisted before the runtime carried its task association.
  if (runtime.unlinked) return null;
  if (runtime.running || runtime.phase !== "focus" || runtime.round > 1 || (runtime.pausedAt ?? 0) > runtime.phaseStartedAt) {
    return recordedTaskId;
  }
  return undefined;
}

export function preparePomodoroRuntime(now: number, preferences: WidgetTimerPreferences, endAt?: number): WidgetTimerRuntime {
  const aligned = endAt !== undefined && endAt > now
    ? createDeadlineAlignedTimerRuntime("pomodoro", now, endAt, preferences)
    : undefined;
  return aligned ?? createWidgetTimerModeTransition("pomodoro", preferences, now).runtime;
}

export function advanceWidgetTimer(
  value: WidgetTimerRuntime,
  preferenceValue: Partial<WidgetTimerPreferences>,
  now: number,
): WidgetTimerTick & WidgetTimerRuntime {
  const preferences = normalizeWidgetTimerPreferences(preferenceValue);
  const provider = getTimerMode(value.mode);
  if (provider) return provider.advance(value, preferences, now);
  const runtime = { ...value };
  if (runtime.mode !== "stopwatch") return { ...runtime, runtime, displaySeconds: 0, transitions: [], countsAsWork: false };
  if (runtime.pausedAt !== undefined) {
    if (!runtime.running) now = runtime.pausedAt;
    else {
      runtime.phaseStartedAt += Math.max(0, now - runtime.pausedAt);
      delete runtime.pausedAt;
    }
  }
  const displaySeconds = Math.max(0, Math.floor((now - runtime.phaseStartedAt) / 1000));
  return { ...runtime, runtime, displaySeconds, transitions: [], countsAsWork: true };
}
