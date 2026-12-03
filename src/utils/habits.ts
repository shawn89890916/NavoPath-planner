import type { Habit, HabitDailyState, HabitFrequency, PlannerData, Task, TimelineRecord } from "../types";
import { localIsoDate } from "./localDate";

const MAX_LEGACY_HABITS = 1_000;
const MAX_LEGACY_HABIT_TEXT_LENGTH = 60_000;
const MAX_LEGACY_HABIT_TITLE_LENGTH = 10_000;

function uid(prefix: string, seed: string) {
  const slug = seed.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
  let hash = 2_166_136_261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return `${prefix}-${slug || "item"}-${(hash >>> 0).toString(36)}`;
}

function legacyHabitTitles(value: unknown) {
  if (typeof value !== "string") return [];
  const titles: string[] = [];
  const seen = new Set<string>();
  for (const line of value.slice(0, MAX_LEGACY_HABIT_TEXT_LENGTH).split(/\r?\n/)) {
    const title = line.trim().slice(0, MAX_LEGACY_HABIT_TITLE_LENGTH);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
    if (titles.length >= MAX_LEGACY_HABITS) break;
  }
  return titles;
}

const LEGACY_DEFAULT_HABITS = ["复盘今天", "整理任务", "查看明日计划"];

export function normalizeLegacyHabitPluginConfigs(value: unknown): PlannerData["pluginConfigs"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const tracker = (value as Record<string, unknown>)["habit-tracker"];
  if (!tracker || typeof tracker !== "object" || Array.isArray(tracker)) return undefined;
  const titles = legacyHabitTitles((tracker as Record<string, unknown>).habits);
  return titles.length > 0
    ? { "habit-tracker": { habits: titles.join("\n") } }
    : undefined;
}

type LegacyHabitTrackerConfig = {
  habits?: unknown;
  doneByDate?: unknown;
};

export function migrateLegacyHabitTracker(
  data: PlannerData,
  pluginConfigs: Record<string, Record<string, unknown>> | undefined,
  now = new Date().toISOString(),
): PlannerData {
  if ((data.habits || []).length > 0) return data;

  const legacy = pluginConfigs?.["habit-tracker"] as LegacyHabitTrackerConfig | undefined;
  if (!legacy || typeof legacy !== "object") return data;

  const customTitles = legacyHabitTitles(legacy.habits);
  const titles = customTitles.length > 0 ? customTitles : LEGACY_DEFAULT_HABITS;
  const habits: Habit[] = titles.map((title, index) => ({
    id: uid("habit", title),
    title,
    defaultDurationMinutes: 15,
    activeWeekdays: [1, 2, 3, 4, 5],
    archived: false,
    order: index,
    createdAt: now,
    updatedAt: now,
  }));
  const habitByTitle = new Map(habits.map((habit) => [habit.title, habit]));
  const doneByDate = legacy.doneByDate && typeof legacy.doneByDate === "object"
    ? legacy.doneByDate as Record<string, unknown>
    : {};
  const habitDailyStates: HabitDailyState[] = Object.entries(doneByDate).flatMap(([date, titlesForDate]) => {
    if (!Array.isArray(titlesForDate)) return [];
    return titlesForDate.flatMap((title) => {
      const habit = typeof title === "string" ? habitByTitle.get(title) : undefined;
      if (!habit) return [];
      return [{
        id: `habit-state-${habit.id}-${date}`,
        habitId: habit.id,
        date,
        completed: true,
        createdAt: now,
        updatedAt: now,
      }];
    });
  });

  return { ...data, habits, habitDailyStates };
}

function addMinutes(date: string, time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = Math.max(0, h * 60 + m + minutes);
  const [year, month, day] = date.split("-").map(Number);
  const endDate = new Date(Date.UTC(year, month - 1, day + Math.floor(total / 1440)));
  return {
    date: `${endDate.getUTCFullYear()}-${String(endDate.getUTCMonth() + 1).padStart(2, "0")}-${String(endDate.getUTCDate()).padStart(2, "0")}`,
    time: `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`,
  };
}

export function normalizeHabits(data: PlannerData, now = new Date().toISOString()): Pick<PlannerData, "habits" | "habitDailyStates"> {
  if (Array.isArray(data.habits) && data.habits.length > 0) {
    return { habits: data.habits, habitDailyStates: data.habitDailyStates || [] };
  }
  const titles = legacyHabitTitles(data.pluginConfigs?.["habit-tracker"]?.habits);
  const habits: Habit[] = titles.map((title, index) => ({
    id: uid("habit", title),
    title,
    defaultDurationMinutes: 15,
    activeWeekdays: [1, 2, 3, 4, 5],
    archived: false,
    order: index,
    createdAt: now,
    updatedAt: now,
  }));
  return { habits, habitDailyStates: data.habitDailyStates || [] };
}

export function habitStateForDate(data: PlannerData, habitId: string, date: string): HabitDailyState | null {
  return (data.habitDailyStates || []).find((state) => state.habitId === habitId && state.date === date) || null;
}

export function toggleHabitCompletion(data: PlannerData, habitId: string, date: string, completed: boolean, now = new Date().toISOString(), recordId?: string): PlannerData {
  const habit = (data.habits || []).find((item) => item.id === habitId);
  if (!habit || !isHabitDueOnDate(habit, date)) return data;
  const states = data.habitDailyStates || [];
  const existing = states.find((state) => state.habitId === habitId && state.date === date);
  const taskId = `habit-task-${habitId}-${date}`;
  const records = data.tasks.find((task) => task.id === taskId)?.timelineRecords || [];
  const activeRecords = records.filter((record) => record.executionStatus === "scheduled" || record.executionStatus === "completed");
  const targetRecord = recordId
    ? records.find((record) => record.id === recordId && record.executionStatus !== "cancelled")
    : activeRecords.find((record) => record.id === existing?.timelineRecordId) || activeRecords.at(-1);
  const nextState: HabitDailyState = {
    id: existing?.id || `habit-state-${habitId}-${date}`,
    habitId,
    date,
    completed,
    completedAt: completed ? now : undefined,
    timelineRecordId: targetRecord?.id,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  const tasks = data.tasks.map((task) => task.id === taskId ? {
    ...task,
    completed,
    completedAt: completed ? now : undefined,
    workflowStatus: completed ? "done" as const : task.workflowStatus === "done" ? "doing" as const : task.workflowStatus,
    timelineRecords: (task.timelineRecords || []).map((record) => record.id === targetRecord?.id ? {
      ...record,
      executionStatus: completed ? "completed" as const : "scheduled" as const,
    } : record),
    updatedAt: now,
  } : task);
  return { ...data, tasks, habitDailyStates: [...states.filter((state) => state.id !== nextState.id), nextState] };
}

export function scheduleHabitRecord(data: PlannerData, habitId: string, date: string, start: string, now = new Date().toISOString()): { data: PlannerData; recordId: string } {
  const habit = (data.habits || []).find((item) => item.id === habitId);
  if (!habit) throw new Error(`Habit not found: ${habitId}`);
  const taskId = `habit-task-${habit.id}-${date}`;
  const state = habitStateForDate(data, habitId, date);
  const historicalIds = habitTimeRecordIds(data, taskId);
  const existingTask = data.tasks.find(item => item.id === taskId);
  const existingRecords = existingTask?.timelineRecords || [];
  const scheduledId = `habit-record-${habit.id}-${date}-${start.replace(":", "")}`;
  const linkedId = state?.timelineRecordId;
  const previous = existingRecords.find(record => record.id === linkedId && historicalIds.has(record.id))
    ?? existingRecords.find(record => record.id === scheduledId && historicalIds.has(record.id));
  const recordId = previous?.id ?? scheduledId;
  const duration = Math.max(5, habit.defaultDurationMinutes || 15);
  const end = addMinutes(date, start, duration);
  const completed = state?.completed || false;
  const task: Task = {
    id: taskId,
    title: habit.title,
    projectId: habit.projectId,
    dueDate: date,
    category: "personal",
    priority: null,
    notes: "",
    goalId: "",
    completed,
    workflowStatus: "doing",
    estimatedHours: duration / 60,
    plannedForDate: date,
    createdAt: now,
    updatedAt: now,
  };
  const record: TimelineRecord = {
    ...previous,
    id: recordId,
    taskId,
    scheduledDate: date,
    scheduledStart: start,
    scheduledEndDate: end.date,
    scheduledEnd: end.time,
    executionStatus: completed ? "completed" : "scheduled",
    createdAt: previous?.createdAt ?? now,
  };
  const stateData = toggleHabitCompletion(data, habitId, date, completed, now);
  const states = (stateData.habitDailyStates || []).map((state) => state.habitId === habitId && state.date === date ? { ...state, timelineRecordId: recordId, updatedAt: now } : state);
  const timelineRecords = [
    ...existingRecords.filter(item => item.id !== recordId && historicalIds.has(item.id)),
    record,
  ];
  const tasks = existingTask
    ? data.tasks.map((item) => item.id === taskId ? { ...item, title: habit.title, projectId: habit.projectId, completed, timelineRecords, updatedAt: now } : item)
    : [...data.tasks, { ...task, timelineRecords }];
  return { data: { ...stateData, tasks, habitDailyStates: states }, recordId };
}

const WEEKDAY_LABELS_ZH = ["日", "一", "二", "三", "四", "五", "六"];
const WEEKDAY_LABELS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekdayLabels(lang: "zh" | "en"): string[] {
  return lang === "zh" ? WEEKDAY_LABELS_ZH : WEEKDAY_LABELS_EN;
}

export function habitStartDate(habit: Pick<Habit, "startDate" | "createdAt">): string {
  if (habit.startDate) return habit.startDate;
  const createdAt = new Date(habit.createdAt);
  return Number.isNaN(createdAt.getTime()) ? habit.createdAt.slice(0, 10) : localIsoDate(createdAt);
}

export function isHabitWithinDateRange(habit: Pick<Habit, "startDate" | "endDate" | "createdAt">, date: string): boolean {
  const start = habitStartDate(habit);
  return (!start || date >= start) && (!habit.endDate || date <= habit.endDate);
}

export function isHabitDueOnDate(habit: Habit, date: string): boolean {
  if (habit.archived) return false;
  if (!isHabitWithinDateRange(habit, date)) return false;
  const rule: HabitFrequency = habit.frequencyRule || "daily";
  if (rule === "daily") return true;
  if (rule === "weekly") {
    if (!habit.weeklyTarget || habit.weeklyTarget <= 0) return true;
    return true;
  }
  if (rule === "custom") {
    const weekdays = habit.activeWeekdays || [];
    if (weekdays.length === 0) return true;
    const [y, m, d] = date.split("-").map(Number);
    const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return weekdays.includes(day);
  }
  return true;
}

function scheduledHabitId(task: Task): string | undefined {
  return /^habit-task-(.+)-\d{4}-\d{2}-\d{2}$/.exec(task.id)?.[1];
}

export function syncHabitTaskTitles(tasks: Task[], habits: Habit[]): Task[] {
  const habitById = new Map(habits.map((habit) => [habit.id, habit]));
  return tasks.map((task) => {
    const habitId = scheduledHabitId(task);
    const habit = habitId ? habitById.get(habitId) : undefined;
    return habit && task.title !== habit.title
      ? { ...task, title: habit.title, updatedAt: habit.updatedAt > task.updatedAt ? habit.updatedAt : task.updatedAt }
      : task;
  });
}

export function updateHabit(data: PlannerData, habitId: string, patch: Partial<Habit>, now = new Date().toISOString()): PlannerData {
  const habits = (data.habits || []).map((habit) =>
    habit.id === habitId ? { ...habit, ...patch, updatedAt: now } : habit
  );
  const habit = habits.find((item) => item.id === habitId);
  if (!habit) return data;
  const tasks = data.tasks.map((task) => {
    if (scheduledHabitId(task) !== habitId) return task;
    const title = patch.title === undefined ? task.title : habit.title;
    const projectId = "projectId" in patch ? habit.projectId : task.projectId;
    return title !== task.title || projectId !== task.projectId
      ? { ...task, title, projectId, updatedAt: now }
      : task;
  });
  return { ...data, habits, tasks };
}

export function archiveHabit(data: PlannerData, habitId: string, archived: boolean, now = new Date().toISOString()): PlannerData {
  return updateHabit(data, habitId, { archived }, now);
}

function habitTimeRecordIds(data: PlannerData, taskId: string) {
  return new Set((data.timeEntries || []).flatMap(entry => entry.taskId === taskId && entry.timelineRecordId ? [entry.timelineRecordId] : []));
}

export function removeHabit(data: PlannerData, habitId: string): PlannerData {
  if (!data.habits?.some(habit => habit.id === habitId)) return data;
  return {
    ...data,
    habits: data.habits.filter(habit => habit.id !== habitId),
    habitDailyStates: (data.habitDailyStates || []).filter(day => day.habitId !== habitId),
  };
}

export function unscheduleHabitRecord(data: PlannerData, habitId: string, date: string, now = new Date().toISOString()): PlannerData {
  const states = (data.habitDailyStates || []).map((state) =>
    state.habitId === habitId && state.date === date
      ? { ...state, timelineRecordId: undefined, updatedAt: now }
      : state
  );
  const taskId = `habit-task-${habitId}-${date}`;
  const historicalIds = habitTimeRecordIds(data, taskId);
  const tasks = data.tasks
    .map((task) =>
      task.id === taskId
        ? {
            ...task,
            timelineRecords: (task.timelineRecords || []).flatMap((record) =>
              record.executionStatus !== "scheduled" ? [record]
                : historicalIds.has(record.id) ? [{ ...record, executionStatus: "cancelled" as const }] : [],
            ),
            plannedForDate: undefined,
            executionLane: undefined,
            updatedAt: now,
          }
        : task
    )
  return { ...data, tasks, habitDailyStates: states };
}

export interface HabitMetrics {
  total: number;
  active: number;
  archived: number;
  todayCompleted: number;
  todayPlanned: number;
  todayDue: number;
  plannedMinutes: number;
  completionRate7d: number;
  completionRate30d: number;
  perHabit: Array<{
    habit: Habit;
    completedToday: boolean;
    plannedToday: boolean;
    completed7d: number;
    completed30d: number;
    due7d: number;
    plannedCount: number;
    plannedMinutes: number;
  }>;
}

function dateRange(endDate: string, days: number): string[] {
  // Parse date parts directly to avoid timezone shifting the day
  const [y, m, d] = endDate.split("-").map(Number);
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.UTC(y, m - 1, d - i));
    result.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`);
  }
  return result;
}

export function buildHabitMetrics(data: PlannerData, today: string): HabitMetrics {
  const habits = data.habits || [];
  const states = data.habitDailyStates || [];
  const active = habits.filter((h) => !h.archived);
  const archived = habits.filter((h) => h.archived);

  const todayStates = states.filter((s) => s.date === today);
  const todayCompleted = todayStates.filter((state) => state.completed && active.some((habit) => habit.id === state.habitId && isHabitDueOnDate(habit, today))).length;
  const todayPlanned = todayStates.filter((state) => state.timelineRecordId && active.some((habit) => habit.id === state.habitId && isHabitDueOnDate(habit, today))).length;
  const todayDue = active.filter((h) => isHabitDueOnDate(h, today)).length;

  const plannedMinutes = todayStates.reduce((sum, s) => {
    if (!s.timelineRecordId) return sum;
    const habit = habits.find((h) => h.id === s.habitId);
    return habit && isHabitDueOnDate(habit, today) ? sum + (habit.defaultDurationMinutes || 15) : sum;
  }, 0);

  const days7 = dateRange(today, 7);
  const days30 = dateRange(today, 30);

  const completedIn = (days: string[]) => days.filter((date) =>
    states.some((state) => state.date === date && state.completed && active.some((habit) => habit.id === state.habitId && isHabitDueOnDate(habit, date)))
  ).length;
  const dueIn = (days: string[]) => days.filter((date) =>
    active.some((h) => isHabitDueOnDate(h, date))
  ).length;

  const completionRate7d = days7.length > 0 ? completedIn(days7) / Math.max(1, dueIn(days7)) : 0;
  const completionRate30d = days30.length > 0 ? completedIn(days30) / Math.max(1, dueIn(days30)) : 0;

  const perHabit = active.map((habit) => {
    const todayState = states.find((s) => s.habitId === habit.id && s.date === today);
    const completed7 = days7.filter((date) => isHabitDueOnDate(habit, date) && states.some((s) => s.habitId === habit.id && s.date === date && s.completed)).length;
    const completed30 = days30.filter((date) => isHabitDueOnDate(habit, date) && states.some((s) => s.habitId === habit.id && s.date === date && s.completed)).length;
    const due7 = days7.filter((date) => isHabitDueOnDate(habit, date)).length;
    const plannedCount = days7.filter((date) => isHabitDueOnDate(habit, date) && states.some((s) => s.habitId === habit.id && s.date === date && s.timelineRecordId)).length;
    const habitPlannedMinutes = plannedCount * (habit.defaultDurationMinutes || 15);
    return {
      habit,
      completedToday: isHabitDueOnDate(habit, today) && Boolean(todayState?.completed),
      plannedToday: isHabitDueOnDate(habit, today) && Boolean(todayState?.timelineRecordId),
      completed7d: completed7,
      completed30d: completed30,
      due7d: due7,
      plannedCount,
      plannedMinutes: habitPlannedMinutes,
    };
  });

  return {
    total: habits.length,
    active: active.length,
    archived: archived.length,
    todayCompleted,
    todayPlanned,
    todayDue,
    plannedMinutes,
    completionRate7d,
    completionRate30d,
    perHabit,
  };
}
