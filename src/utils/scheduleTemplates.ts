import { addDays, minutesToTime, timeToMinutes } from "../timelineGeometry";
import type { Language, ScheduleTemplate, Task, TimelineRecord } from "../types";
import { clockTimeSpanMinutes } from "./timelineRecords";

export const TEMPLATE_DAY_MINUTES = 24 * 60;

export type TemplatePeriod = {
  id: string;
  title: string;
  startMinutes: number;
  durationMinutes: number;
};

export type TemplateInterval = {
  start: number;
  end: number;
  title?: string;
  kind?: "task" | "course" | "event";
  startTime?: string;
  endTime?: string;
};

export function readTemplatePeriods(slots: ScheduleTemplate["slots"]): TemplatePeriod[] {
  return slots.map((slot) => ({
    id: slot.id,
    title: slot.label,
    startMinutes: timeToMinutes(slot.start),
    durationMinutes: clockTimeSpanMinutes(slot.start, slot.end),
  }));
}

export function templatePeriodEnd(period: TemplatePeriod) {
  return period.startMinutes + period.durationMinutes;
}

export function templateApplication(
  periods: TemplatePeriod[],
  date: string,
  getIntervals: (date: string) => TemplateInterval[],
  onEmptyTitle: string,
) {
  const day = getIntervals(date);
  const overnight = periods.some((period) => templatePeriodEnd(period) > TEMPLATE_DAY_MINUTES)
    ? getIntervals(addDays(date, 1))
    : [];
  const skipped = new Set<string>();
  const conflicts = new Map<string, TemplateInterval[]>();
  const available: TemplatePeriod[] = [];

  for (const period of [...periods].sort((a, b) => a.startMinutes - b.startMinutes)) {
    const end = templatePeriodEnd(period);
    const matches = [
      ...day.filter((interval) => period.startMinutes < interval.end && end > interval.start),
      ...overnight.filter((interval) => end - TEMPLATE_DAY_MINUTES > interval.start),
    ];
    if (matches.length > 0) {
      skipped.add(period.id);
      conflicts.set(period.id, matches);
    } else {
      available.push({ ...period, title: period.title.trim() || onEmptyTitle });
    }
  }

  return { available, skipped, conflicts };
}

export function prepareTemplateSchedule(
  date: string,
  periods: TemplatePeriod[],
  getIntervals: (date: string) => TemplateInterval[],
  lang: Language,
  createTask: (title: string, dueDate: string, durationMinutes: number) => Task,
  createRecord: (task: Task, date: string, start: string, durationMinutes: number, options: { preserveTime: boolean }) => TimelineRecord,
) {
  const zh = lang === "zh";
  const { available, skipped } = templateApplication(periods, date, getIntervals, zh ? "模板时间段" : "Template block");
  const due = addDays(date, 1);
  const tasks = available.map(({ title, startMinutes, durationMinutes }) => {
    const task = createTask(title, due, durationMinutes);
    return {
      ...task,
      estimatedHours: durationMinutes / 60,
      plannedForDate: date,
      executionLane: undefined,
      timelineRecords: [createRecord(task, date, minutesToTime(startMinutes), durationMinutes, { preserveTime: true })],
    };
  });
  const added = tasks.length;
  const notice = zh
    ? (skipped.size ? "已添加 " + added + " 个时间块，跳过 " + skipped.size + " 个冲突时间块" : "已添加 " + added + " 个模板时间块")
    : (skipped.size ? "Added " + added + " blocks and skipped " + skipped.size + " conflicting blocks" : "Added " + added + " template blocks");
  return { tasks, notice };
}

export function saveTemplatePeriods(periods: TemplatePeriod[], fallbackTitle: (position: number) => string) {
  return [...periods].sort((a, b) => a.startMinutes - b.startMinutes).map((period, index) => ({
    id: period.id,
    label: period.title.trim() || fallbackTitle(index + 1),
    start: minutesToTime(period.startMinutes),
    end: minutesToTime(templatePeriodEnd(period)),
  }));
}
