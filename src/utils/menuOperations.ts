import type { Language, PlannerData, Task, TimelineRecord, Subtask } from "../types";
import type { Command } from "./contextMenuBuilders";
import { completeTaskRow } from "./taskCompletion";
import { engagementPatch } from "./engagement";
import { hasActiveTaskSchedule, rescheduleTimelineRecord } from "./timelineRecords";
import { isRecurringScheduledTask } from "./recurrence";
import { uid } from "./ids";
import { addDays, minutesToTime, timeToMinutes } from "../timelineGeometry";

type Change = { command: Command; value?: string; recordId?: string; today: string; now: string };
function changeRow(task: Task, { command, value = "", recordId, today, now }: Change): Task {
  const record = task.timelineRecords?.find((r) => r.id === recordId);
  const patch = (fields: Partial<Task>): Task => ({ ...task, ...fields, updatedAt: now });
  switch (command) {
    case "complete":
    case "reopen":
      if (task.completed === (command === "complete") &&
          !task.timelineRecords?.some(r => r.executionStatus === (task.completed ? "scheduled" : "completed")))
        return task;
      return completeTaskRow(task, command === "complete", now);
    case "priority":
      if ((task.priority || "") === value) return task;
      return patch({ priority: (value || null) as Task["priority"] });
    case "project":
      if ((task.projectId || "") === value) return task;
      return patch({
        projectId: value || undefined,
        aiInference: {
          ...task.aiInference,
          project: {
            projectId: value,
            confidence: 1,
            source: "user",
            modelVersion: "user",
            inferredAt: now,
            userOverridden: true,
          },
        },
      });
    case "engagement":
      return patch(engagementPatch(task, Number(value), record));
    case "due":
      return patch({ dueDate: value, dueDateSource: value ? "manual" : undefined });
    case "duration":
      value = String(Math.min(1440, Number(value)));
      if (!recordId && task.estimatedHours === Number(value) / 60) return task;
      if (!recordId || (!record?.scheduledStart && !task.scheduledStart))
        return patch({
          estimatedHours: Number(value) / 60,
          aiInference: {
            ...task.aiInference,
            duration: {
              minutes: Number(value),
              confidence: 1,
              source: "user",
              modelVersion: "user",
              inferredAt: now,
              userOverridden: true,
            },
          },
        });
      if (record)
        return patch({
          timelineRecords: task.timelineRecords?.map((r) =>
            r === record ? rescheduleTimelineRecord(r, r.scheduledDate, r.scheduledStart, Number(value)) : r,
          ),
        });
      return patch({ scheduledEnd: minutesToTime((timeToMinutes(task.scheduledStart!) + Number(value)) % 1440) });
    case "move":
    case "toggleDay":
    case "unschedule":
    case "skip":
    case "return":
      break;
    default:
      return task;
  }
  const legacy =
    !!task.scheduledDate &&
    (!task.executionStatus || task.executionStatus === "scheduled") &&
    (!recordId || task.id === recordId);
  const active = (r: TimelineRecord) => r.executionStatus === "scheduled" && (!recordId || recordId === r.id);
  const records = task.timelineRecords || [];
  if (command === "move") {
    if (isRecurringScheduledTask(task) && !hasActiveTaskSchedule(task)) return task;
    const first = records
      .filter(active)
      .map((r) => r.scheduledDate)
      .sort()[0];
    if ((!first || first === value) && (!legacy || task.scheduledDate === value) && task.plannedForDate === value) return task;
    const offset = first ? Math.round((Date.parse(value) - Date.parse(first)) / 86400000) : 0;
    return patch({
      plannedForDate: value,
      ...(legacy ? { scheduledDate: value } : {}),
      timelineRecords: records.map((r) => {
        if (!active(r)) return r;
        const scheduledDate = addDays(r.scheduledDate, offset);
        return r.scheduledStart
          ? rescheduleTimelineRecord(r, scheduledDate, r.scheduledStart)
          : { ...r, scheduledDate };
      }),
    });
  }
  if (!legacy && !records.some(active)) return task;
  if (command === "toggleDay") {
    const start = value;
    const convert = (r: TimelineRecord) =>
      start
        ? rescheduleTimelineRecord(r, r.scheduledDate, start, Math.round((task.estimatedHours || 0.5) * 60))
        : { ...r, scheduledStart: "", scheduledEnd: "", scheduledEndDate: undefined };
    if (legacy)
      return patch({
        scheduledStart: start || undefined,
        scheduledEnd: start
          ? minutesToTime((timeToMinutes(start) + Math.round((task.estimatedHours || 0.5) * 60)) % 1440)
          : undefined,
      });
    return patch({ timelineRecords: records.map((r) => (active(r) ? convert(r) : r)) });
  }
  const status = command === "skip" ? "skipped" : command === "return" ? "returned_unfinished" : undefined;
  const next = patch({
    timelineRecords: status
      ? records.map((r) => (active(r) ? { ...r, executionStatus: status } : r))
      : records.filter((r) => !active(r)),
    ...(legacy
      ? status
        ? { executionStatus: status }
        : {
            scheduledDate: undefined,
            scheduledStart: undefined,
            scheduledEnd: undefined,
            executionStatus: undefined,
          }
      : {}),
    ...(command === "return" ? { completed: false, completedAt: undefined, workflowStatus: "doing" } : {}),
  });
  return hasActiveTaskSchedule(next) || command === "skip"
    ? next
    : { ...next, executionLane: "candidate", plannedForDate: today };
}

export function batchUpdateTasks(data: PlannerData, ids: Set<string>, change: Change): PlannerData {
  return prepareTaskChange(data, ids, change).next;
}

export function prepareTaskChange(data: PlannerData, ids: Set<string>, change: Change) {
  const titles: string[] = [];
  const { command, now, today } = change;
  if (command === "copy") {
    const task = data.tasks.find((t) => ids.has(t.id));
    if (!task) return { next: data, titles };
    function cloneChildren(items?: Subtask[]): Subtask[] | undefined {
      return items?.map((item) => ({
        ...item,
        id: uid("subtask"),
        treeTaskSnapshot: undefined,
        plannedTaskId: undefined,
        subtasks: cloneChildren(item.subtasks),
      }));
    }
    const copy: Task = {
      ...task,
      id: uid("task"),
      caldav: undefined,
      parentTaskId: undefined,
      subtasks: cloneChildren(task.subtasks),
      completed: false,
      completedAt: undefined,
      workflowStatus: "backlog",
      recurrence: undefined,
      timelineRecords: [],
      executionStatus: undefined,
      plannedForDate: today,
      executionLane: "candidate",
      scheduledDate: undefined,
      scheduledStart: undefined,
      scheduledEnd: undefined,
      dueDate: "",
      createdAt: now,
      updatedAt: now,
    };
    return { next: { ...data, tasks: [...data.tasks, copy] }, titles: [task.title] };
  }
  const tasks = command === "delete"
    ? data.tasks.filter(task => {
        if (!ids.has(task.id)) return true;
        titles.push(task.title);
        return false;
      })
    : data.tasks.map(task => {
        if (!ids.has(task.id)) return task;
        const updated = changeRow(task, change);
        if (updated !== task) titles.push(task.title);
        return updated;
      });
  return { next: titles.length ? { ...data, tasks } : data, titles };
}

export function taskText(task: Task) {
  return [task.title, task.scheduledDate, [task.scheduledStart, task.scheduledEnd].filter(Boolean).join("–")]
    .filter(Boolean)
    .join(" ");
}
export function operationKind(command: Command) {
  switch (command) {
    case "delete":
    case "complete":
    case "reopen":
    case "unschedule":
      return command;
    case "copy":
      return "create";
    case "move":
      return "reschedule";
    default:
      return "edit";
  }
}
export function operationLabel(lang: string, c: Command, n: number) {
  return lang === "zh"
    ? (c === "delete" ? "已删除" : c === "copy" ? "已复制" : "已更新") + " " + n + " 项任务"
    : (c === "delete" ? "Deleted " : c === "copy" ? "Duplicated " : "Updated ") +
        n +
        (n === 1 ? " task" : " tasks");
}
export function removeProject(data: PlannerData, id: string, now: string): PlannerData {
  return {
    ...data,
    projects: data.projects.filter((p) => p.id !== id),
    tasks: data.tasks.map((t) => (t.projectId === id ? { ...t, projectId: undefined, updatedAt: now } : t)),
    habits: data.habits?.map((h) => (h.projectId === id ? { ...h, projectId: undefined, updatedAt: now } : h)),
  };
}

export function prepareSubtasks(
  data: PlannerData,
  ids: Set<string>,
  command: Command,
  value: string,
  now: string,
  lang: Language,
) {
  const titles: string[] = [];
  const kind = command === "delete" ? "delete" as const : "edit" as const;
  const tasks = data.tasks.map((task) => {
    const before = titles.length;
    function visit(list: Subtask[]): Subtask[] {
      return list.flatMap((item) => {
        const selected = ids.has(item.id) && (
          command === "delete" ||
          (command === "project" && (task.projectId || "") !== value) ||
          (command === "due" && (item.dueDate || "") !== value) ||
          ((command === "complete" || command === "reopen") && !!(item.completed || item.done) !== (command === "complete"))
        );
        if (selected) titles.push(item.title);
        const nested = item.subtasks ? { ...item, subtasks: visit(item.subtasks) } : item;
        if (selected && command === "delete") return [];
        if (!selected || command === "project") return [nested];
        if (command === "due") return [{ ...nested, dueDate: value || undefined }];
        return [{ ...nested, done: command === "complete", completed: command === "complete" }];
      });
    }
    const subtasks = visit(task.subtasks || []);
    return titles.length > before
      ? { ...task, subtasks, updatedAt: now, ...(command === "project" ? { projectId: value || undefined } : {}) }
      : task;
  });
  const n = titles.length;
  const toast = lang === "zh"
    ? (kind === "delete" ? "已删除" : "已更新") + " " + n + " 项子任务"
    : (kind === "delete" ? "Deleted " : "Updated ") + n + (n === 1 ? " subtask" : " subtasks");
  return { next: n ? { ...data, tasks } : data, titles, kind, toast };
}
