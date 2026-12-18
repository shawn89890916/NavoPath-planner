import type { PlannerData } from "../types";
import { metricDay, type buildInsights } from "./insightFacts";
import type { MetricCompletionFilter, TimeAllocationMetrics } from "./timeAllocation";

type TrackedEntries = ReturnType<typeof buildInsights>["trackedEntries"];
export type RhythmMode = "completed" | "tracked" | "plan" | "projects";
export type RhythmRow = {
  taskId: string;
  projectId: string;
  day: string;
  contribution: number;
  recordId?: string;
  projected?: boolean;
};
export type RhythmDay = { date: string; completed: RhythmRow[]; tracked: RhythmRow[]; plan: RhythmRow[][]; allDay: RhythmRow[] };
type RhythmInput = {
  data: PlannerData;
  allocation: TimeAllocationMetrics;
  trackedEntries: TrackedEntries;
  dayStartMinutes: number;
  weekStartsOn: 0 | 1;
  anchorDate: Date;
  now: Date;
  projects?: string[];
  habit?: "include" | "exclude" | "only";
  completion?: MetricCompletionFilter;
};

const NONE = "__unassigned__";
const key = (taskId: string, recordId?: string) => JSON.stringify([taskId, recordId]);
const isRecordedTime = (source: string) => source === "timer" || source === "manual" || source === "idle_adjusted";

function calendarShift(d: Date, days: number) {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

function instant(value: string | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN;
}

export function resolveRhythmMode(days: RhythmDay[], selected?: RhythmMode): RhythmMode {
  if (selected) return selected;
  if (days.filter(day => day.completed.length > 0).length >= 2) return "completed";
  if (days.filter(day => day.tracked.length > 0).length >= 2) return "tracked";
  if (days.some(day => day.allDay.length || day.plan.some(rows => rows.length))) return "plan";
  if (days.some(day => day.completed.length)) return "completed";
  if (days.some(day => day.tracked.length)) return "tracked";
  return "projects";
}

/** Chart and drill-down consume the same evidence rows; do not backfill dates or scores. */
export function buildWeeklyRhythm(input: RhythmInput) {
  const { data, allocation, trackedEntries, dayStartMinutes, now, weekStartsOn } = input;
  const selected = new Set(input.projects);
  const dayAnchor = new Date(input.anchorDate);
  dayAnchor.setHours(Math.floor(dayStartMinutes / 60), dayStartMinutes % 60, 0, 0);
  if (dayAnchor > input.anchorDate) dayAnchor.setDate(dayAnchor.getDate() - 1);
  const start = calendarShift(dayAnchor, -((dayAnchor.getDay() - weekStartsOn + 7) % 7));
  const bounds = Array.from({ length: 8 }, (_, i) => calendarShift(start, i));
  const end = bounds[7];
  const elapsedEnd = Math.min(+end, +now);
  const days: RhythmDay[] = bounds.slice(0, 7).map(d => ({ date: metricDay(d, dayStartMinutes), completed: [], tracked: [], plan: [[], [], []], allDay: [] }));
  const byDate = new Map(days.map(day => [day.date, day]));
  const taskAllowed = (id: string, projectId: string) => {
    const habit = id.startsWith("habit-task-");
    return (!selected.size || selected.has(projectId)) &&
      (input.habit !== "only" || habit) && (input.habit !== "exclude" || !habit);
  };

  const taskCompletionAllowed = (completed: boolean) => input.completion !== "completed" && input.completion !== "incomplete"
    || (input.completion === "completed") === completed;
  const tasksById = new Map(data.tasks.map(task => [task.id, task]));
  const seenTasks = new Set<string>();
  let undatedCompleted = 0;
  for (const task of data.tasks) {
    const projectId = task.projectId || NONE;
    if (!taskAllowed(task.id, projectId) || !task.completed || !taskCompletionAllowed(true) || seenTasks.has(task.id)) continue;
    seenTasks.add(task.id);
    const timestamp = instant(task.completedAt);
    if (!Number.isFinite(timestamp)) { undatedCompleted++; continue; }
    if (timestamp < +start || timestamp >= elapsedEnd) continue;
    const day = byDate.get(metricDay(new Date(timestamp), dayStartMinutes));
    day?.completed.push({ taskId: task.id, projectId, day: day.date, contribution: 1 });
  }

  const seenEntries = new Set<string>();
  for (const record of trackedEntries) {
    if (!isRecordedTime(record.source) || seenEntries.has(record.id) || !taskAllowed(record.taskId, record.projectId)) continue;
    const a = +record.start, b = +record.end;
    if (!(b > a) || !Number.isFinite(record.minutes) || record.minutes <= 0) continue;
    seenEntries.add(record.id);
    days.forEach((day, i) => {
      const overlap = Math.min(b, +bounds[i + 1], elapsedEnd) - Math.max(a, +bounds[i]);
      if (overlap > 0) day.tracked.push({ taskId: record.taskId, projectId: record.projectId, day: day.date, recordId: record.id, contribution: record.minutes * overlap / (b - a) });
    });
  }

  const plannedByTask = new Map<string, { taskId: string; projectId: string; completed: boolean }>();
  const seenPlan = new Set<string>();
  for (const entry of allocation.taskEntries) {
    const a = +entry.scheduledStart, b = +entry.scheduledEnd;
    const projectId = entry.projectId || NONE;
    if (!(b > a) || b <= +start || a >= +end || !taskAllowed(entry.taskId, projectId)) continue;
    if (!entry.isProjectedRecurrence) {
      const task = tasksById.get(entry.taskId);
      if (task && taskCompletionAllowed(task.completed)) plannedByTask.set(task.id, { taskId: task.id, projectId, completed: task.completed });
    }
    days.forEach((day, i) => {
      const lo = Math.max(a, +bounds[i]), hi = Math.min(b, +bounds[i + 1]);
      if (hi <= lo) return;
      const cell = (segment: number, rows: RhythmRow[]) => {
        const id = key(day.date + ":" + segment, key(entry.taskId, entry.recordId));
        if (seenPlan.has(id)) return;
        seenPlan.add(id);
        rows.push({ taskId: entry.taskId, projectId, day: day.date, recordId: entry.recordId, contribution: 1, projected: entry.isProjectedRecurrence });
      };
      if (entry.isEstimatedAllDay) { cell(-1, day.allDay); return; }
      for (let cursor = lo; cursor < hi;) {
        const local = new Date(cursor);
        const segment = local.getHours() < 12 ? 0 : local.getHours() < 18 ? 1 : 2;
        cell(segment, day.plan[segment]);
        local.setHours(segment === 0 ? 12 : segment === 1 ? 18 : 24, 0, 0, 0);
        const stop = Math.min(hi, +local);
        if (stop <= cursor) break;
        cursor = stop;
      }
    });
  }
  const workspaceTasks = [...tasksById.values()].flatMap(task => {
    const projectId = task.projectId || NONE;
    return taskAllowed(task.id, projectId) && taskCompletionAllowed(task.completed) ? [{ taskId: task.id, projectId, completed: task.completed }] : [];
  });
  return { start, end, today: metricDay(now, dayStartMinutes), days, plannedByTask: [...plannedByTask.values()], workspaceTasks, undatedCompleted };
}
