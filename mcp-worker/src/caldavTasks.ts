import type { CalendarEvent, Task, TimelineRecord } from "../../src/types";

type Binding = { taskId: string; kind: "task" | "record" | "series" | "legacy"; recordId?: string; primary?: boolean };
export type TaskAppointment = CalendarEvent & { binding?: Binding };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

async function nativeId(taskId: string, slot: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([taskId, slot])));
  return "navo-" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function createdDate(task: Task, formatter: Intl.DateTimeFormat) {
  const stamp = new Date(task.createdAt);
  if (!Number.isFinite(stamp.getTime())) return "";
  return formatter.format(stamp);
}

export async function taskAppointments(tasks: Task[], timezone: string): Promise<TaskAppointment[]> {
  const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (await Promise.all(tasks.map(async task => {
    if (task.completed || task.fixedCourse) return [];
    const records = task.timelineRecords || [];
    // 老账户的首个时间块继续使用原来的 URL 与 UID，避免连接升级后重复导入。
    const primaryId = task.caldav?.scope === "task" ? undefined : task.caldav?.recordId || records[0]?.id;
    const project = async (binding: Binding, date: string, startTime?: string, endTime?: string, endDate = date,
      caldav?: Task["caldav"], recurrence?: Task["recurrence"]): Promise<TaskAppointment> => ({
      id: await nativeId(task.id, binding.kind === "record" ? ["record", binding.recordId] : ["task", primaryId || null]), title: task.title, details: task.notes,
      date, startDate: date, endDate, startTime, endTime, recurrence,
      category: task.category, createdAt: task.createdAt, updatedAt: task.updatedAt,
      calendarKind: "appointment", caldav, binding,
    });
    const rule = task.recurrence;
    if (rule && rule.frequency !== "none" && DATE.test(rule.startDate || "")) {
      const date = rule.startDate!;
      const start = rule.mode === "scheduled" && TIME.test(rule.startTime || "") ? rule.startTime : undefined;
      const end = start ? new Date(Date.parse(date + "T" + start + ":00Z") + (rule.durationMinutes || 60) * 60_000).toISOString() : undefined;
      return [await project({ taskId: task.id, kind: "series", primary: true }, date, start,
        end?.slice(11, 16), end?.slice(0, 10) || date, task.caldav, rule)];
    }
    const active = records.filter(record => record.executionStatus === "scheduled" && DATE.test(record.scheduledDate)
      && ((!record.scheduledStart && !record.scheduledEnd) || (TIME.test(record.scheduledStart) && TIME.test(record.scheduledEnd))));
    if (active.length) return Promise.all(active.map(record => {
      const primary = Boolean(task.caldav && record.id === primaryId);
      return project({ taskId: task.id, kind: "record", recordId: record.id, primary }, record.scheduledDate,
        record.scheduledStart || undefined, record.scheduledEnd || undefined, record.scheduledEndDate || record.scheduledDate,
        primary ? task.caldav : record.caldav);
    }));
    if (!records.length && DATE.test(task.scheduledDate || "") && (!task.executionStatus || task.executionStatus === "scheduled")) {
      return [await project({ taskId: task.id, kind: "legacy", primary: true }, task.scheduledDate!,
        task.scheduledStart || undefined, task.scheduledEnd || undefined, task.scheduledDate, task.caldav)];
    }
    const date = [task.plannedForDate, task.dueDate].find(value => DATE.test(value || "")) || createdDate(task, formatter);
    if (!date) return [];
    // 已取消或已执行的时间块不应通过全天任务重新出现在原资源上。
    return [await project({ taskId: task.id, kind: "task", primary: true }, date, undefined, undefined, date,
      primaryId ? undefined : task.caldav)];
  }))).flat();
}

export function updateTaskAppointment(task: Task, previous: TaskAppointment, event: CalendarEvent): Task {
  const binding = previous.binding!;
  const date = event.startDate || event.date;
  const timestamp = event.updatedAt!;
  const metadata = event.caldav;
  const recordId = binding.recordId || event.id + "_schedule";
  const records = task.timelineRecords || [];
  const existing = binding.recordId ? records.find(record => record.id === binding.recordId) : undefined;
  const record: TimelineRecord = {
    ...existing, id: recordId, taskId: task.id, scheduledDate: date,
    scheduledStart: event.startTime || "", scheduledEnd: event.endTime || "",
    scheduledEndDate: event.endDate || date, executionStatus: "scheduled",
    createdAt: existing?.createdAt || timestamp,
    caldav: binding.primary ? existing?.caldav : metadata,
  };
  // 标题和备注属于任务，时间只属于选中的安排；保留截止日、子任务和历史执行。
  const next: Task = { ...task, title: event.title, notes: event.details, updatedAt: timestamp };
  if (binding.kind === "task" && !event.startTime && !event.recurrence && (event.endDate || date) === date) {
    next.plannedForDate = date;
    if (!task.dueDate || task.dueDate === previous.date) next.dueDate = date;
    next.caldav = metadata && { ...metadata, scope: "task" };
  } else if (event.recurrence) {
    next.recurrence = event.recurrence;
    next.caldav = metadata && { ...metadata, scope: "task" };
  } else {
    next.timelineRecords = existing ? records.map(item => item.id === recordId ? record : item) : [...records, record];
    if (binding.kind === "series") next.recurrence = undefined;
    if (binding.kind === "legacy") {
      next.scheduledDate = undefined; next.scheduledStart = undefined; next.scheduledEnd = undefined;
    }
    if (binding.primary) next.caldav = metadata && { ...metadata, recordId };
  }
  return next;
}

export function cancelTaskAppointment(task: Task, event: TaskAppointment, timestamp: string): Task {
  const binding = event.binding!;
  const records = binding.kind === "legacy" ? [{
    id: event.id + "_schedule", taskId: task.id, scheduledDate: event.date,
    scheduledStart: event.startTime || "", scheduledEnd: event.endTime || "",
    scheduledEndDate: event.endDate || event.date, executionStatus: "cancelled" as const, createdAt: task.createdAt,
  }] : (task.timelineRecords || []).map(record => record.id === binding.recordId
    ? { ...record, executionStatus: "cancelled" as const } : record);
  return {
    ...task, updatedAt: timestamp,
    ...(binding.kind === "legacy" ? { scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined } : {}),
    timelineRecords: records,
  };
}
