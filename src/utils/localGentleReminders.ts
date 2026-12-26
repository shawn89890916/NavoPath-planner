import type { PlannerData, Task, TimelineRecord } from "../types";
import { addDays } from "../timelineGeometry";
import { isIsoDate, localIsoDate } from "./localDate";
import { scheduledHabitId } from "./habits";
import { hasRecurringRule } from "./recurrence";
import { recordEndDateTime, recordStartDateTime } from "./timelineRecords";

export const reminderKinds = ["deadline", "repeated", "yesterday", "quiet"] as const;
export type ReminderKind = typeof reminderKinds[number];
type Reason =
  | { kind: "quiet"; item: PlannerData["projects"][number] }
  | { kind: Exclude<ReminderKind, "quiet">; item: Task };
export type Reminder = Reason & {
  date: string;
  id: string;
  target: string;
};
export type Preferences = {
  off?: Partial<Record<ReminderKind | "all", boolean>>;
  hidden?: Record<string, number>;
};

function reservations(task: Task): TimelineRecord[] {
  if (task.timelineRecords?.length) return task.timelineRecords;
  if (!task.scheduledDate) return [];
  return [{
    id: task.id, taskId: task.id, scheduledDate: task.scheduledDate,
    scheduledStart: task.scheduledStart ?? "", scheduledEnd: task.scheduledEnd ?? "",
    createdAt: task.createdAt, executionStatus: task.executionStatus ?? "scheduled",
  }];
}

function ended(record: TimelineRecord, now: Date, today: string) {
  if (!isIsoDate(record.scheduledDate) || record.scheduledDate >= today) return false;
  if (record.scheduledEndDate && !isIsoDate(record.scheduledEndDate)) return false;
  if (record.scheduledStart === "" && record.scheduledEnd === "") {
    return (record.scheduledEndDate || record.scheduledDate) < today;
  }
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!clock.test(record.scheduledStart) || !clock.test(record.scheduledEnd)) return false;
  const end = recordEndDateTime(record);
  return end > recordStartDateTime(record) && end <= now;
}

export function localGentleReminders(data: PlannerData, now: Date, prefs: Preferences = {}, timerId?: string | null) {
  const reminders: Reminder[] = [];
  if (prefs.off?.all) return reminders;
  const today = localIsoDate(now);
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const cutoff = addDays(today, -14);
  const tasks = new Map(data.tasks.map(task => [task.id, task]));
  const projects = new Map(data.projects?.map(project => [project.id, project]));
  const started = new Set([timerId]);
  const tracked = new Set<string>();
  const activity = new Map<string, string>();
  const uncertain = new Set<string>();
  const openProjects = new Set<string>();

  // An undated completion or live session rules out a claim of inactivity.
  function observe(projectId?: string, stamp?: string) {
    if (!projectId) return;
    const instant = stamp && new Date(stamp);
    if (!instant || !Number.isFinite(instant.getTime()) || instant > now) {
      uncertain.add(projectId);
      return;
    }
    const day = isIsoDate(stamp) ? stamp : localIsoDate(instant);
    if (day > (activity.get(projectId) || "")) activity.set(projectId, day);
  }
  for (const entry of data.timeEntries ?? []) {
    started.add(entry.taskId);
    const owner = tasks.get(entry.taskId)?.projectId;
    const projectId = entry.projectId || owner;
    if (projectId && entry.durationMinutes > 0 && Date.parse(entry.endAt) > Date.parse(entry.startAt)) {
      tracked.add(projectId);
      observe(projectId, entry.endAt);
    } else if (projectId) uncertain.add(projectId);
    if (entry.projectId && owner && owner !== entry.projectId) uncertain.add(owner);
  }

  function offer(reason: Reason, date: string) {
    const { kind, item } = reason;
    if (prefs.off?.[kind]) return false;
    const target = JSON.stringify([kind === "quiet" ? "project" : "task", item.id]);
    const id = JSON.stringify([kind, item.id, date]);
    if ((prefs.hidden?.[target] ?? 0) <= now.getTime() && (prefs.hidden?.[id] ?? 0) <= now.getTime()) {
      reminders.push({ ...reason, date, id, target });
    }
    return true; // A muted higher priority reason must not reveal a duplicate.
  }

  for (const task of tasks.values()) {
    const project = task.projectId && projects.get(task.projectId);
    if (!task.id || project && (project.archivedAt || project.completed || project.phase === "paused")) continue;
    const records = reservations(task);
    const done = task.completed || task.completedAt || task.workflowStatus === "done";
    if (done) observe(task.projectId, task.completedAt);
    else if (task.projectId) openProjects.add(task.projectId);
    if (task.id === timerId) observe(task.projectId);
    const completedSlot = task.executionStatus === "completed" || records.some(r => r.executionStatus === "completed");
    if (completedSlot && !task.completedAt) observe(task.projectId);
    if (done || task.fixedCourse || hasRecurringRule(task) || task.id === timerId) continue;
    if (scheduledHabitId(task)) continue;
    const calendarCopy = task.id.startsWith("migrated_event_") || (task.caldav && task.caldav.scope !== "task");
    if (calendarCopy && task.dueDateSource !== "manual") continue;
    if (isIsoDate(task.dueDate) && task.dueDateSource !== "automatic"
      && task.dueDate >= today && task.dueDate <= tomorrow && offer({ kind: "deadline", item: task }, task.dueDate)) continue;
    if (started.has(task.id) || completedSlot || (task.plannedForDate || "") > today) continue;
    const slots = records.filter(r => r.executionStatus === "scheduled" || r.executionStatus === "returned_unfinished");
    if (slots.some(r => !ended(r, now, today))) continue;
    const days = new Set(slots.map(r => r.scheduledDate).filter(day => day >= cutoff));
    const latest = [...days].sort().pop();
    if (days.size >= 2 && latest && offer({ kind: "repeated", item: task }, latest)) continue;
    if (task.plannedForDate === yesterday || days.has(yesterday)) offer({ kind: "yesterday", item: task }, yesterday);
  }

  for (const project of projects.values()) {
    const last = activity.get(project.id);
    // Legacy imports can synthesize completedAt from updatedAt. Require a real
    // session as a baseline and use completion dates only to postpone a hint.
    if (!tracked.has(project.id) || !last || last > cutoff || uncertain.has(project.id) || !openProjects.has(project.id)
      || project.archivedAt || project.completed || project.phase === "paused") continue;
    if (project.phase === "active" || isIsoDate(project.dueDate)) offer({ kind: "quiet", item: project }, last);
  }
  return reminders.sort((a, b) => reminderKinds.indexOf(a.kind) - reminderKinds.indexOf(b.kind) || a.date.localeCompare(b.date));
}
