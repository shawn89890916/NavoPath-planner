import type { AiAction } from "./aiAssistantApi";
import { learnedTaskDurationMinutes } from "./aiPersonalization";
import { normalizeTaskRecurrence, persistedCategory as validCategory } from "./browserFallback";
import { t } from "./i18n";
import type { Category, Language, NullablePriority, PlannerData, Project, Task, TimelineRecord } from "./types";
import { appendAiSubtasks } from "./utils/aiSubtasks";
import { scheduledTaskIntervalsOnDate } from "./utils/conflictLayout";
import { uid } from "./utils/ids";
import { normalizeTaskPriority } from "./utils/taskDefaults";
import { validIsoDate, validTime } from "./utils/taskEditorFields";
import { applyScheduledTimelineRecord, calendarDateTimeSpanMinutes, clockTimeSpanMinutes, findScheduledTimelineRecord } from "./utils/timelineRecords";
import type { AiSessionMessage, TimelineFocusTarget } from "./WorkspacePresentation";
import { addMinutes, taskDuration, timeToMinutes } from "./WorkspacePresentation";

export type AiActionApplyContext = {
  lang: Language;
  today: string;
  projects: Project[];
  aiMessages: AiSessionMessage[];
  aiActionPatches: Record<string, Record<number, Partial<AiAction>>>;
  getData: () => PlannerData | null;
  isAiActive: () => boolean;
  nowIso: () => string;
  defaultTaskForm: () => {
    title: string;
    projectId: string;
    category: Category;
    priority: NullablePriority;
    dueDate: string;
    estimatedHours: number;
    [key: string]: any;
  };
  makeSmartTask: (form: any) => Task;
  normalizeTaskDuration: (minutes: number) => number;
  normalizeTaskStartTime: (start?: unknown) => string;
  createScheduledRecord: (task: Task, date: string, start: string, duration: number) => TimelineRecord;
  saveTaskOperation: (
    next: PlannerData,
    kind?: "create" | "edit" | "schedule",
    options?: { source?: "ai"; title?: string; toast?: string; onRecorded?: (op: { id: string }) => void },
  ) => Promise<void>;
  setAiMessages: (updater: (current: AiSessionMessage[]) => AiSessionMessage[]) => void;
  persistAiMessage: (id: string, patch: Partial<AiSessionMessage>) => void;
  setAiActionPatches: (updater: (current: Record<string, Record<number, Partial<AiAction>>>) => Record<string, Record<number, Partial<AiAction>>>) => void;
  removeAiMessageAction: (messageId: string, action: AiAction, actionIndex?: number) => void;
  showToast: (message: string) => void;
};

export function buildImportedTask(
  ctx: AiActionApplyContext,
  action: Extract<AiAction, { type: "import_schedule_item" }>,
  existingTasks: Task[],
): Task {
  const { title = "", date = ctx.today, startTime, endTime, endDate } = action;
  const projectId = ctx.projects.find((project) => project.id === action.projectId)?.id;
  const recurrence = normalizeTaskRecurrence(action.recurrence, { date, startTime, durationMinutes: action.durationMinutes });
  const span = startTime && endTime
    ? endDate && validIsoDate(endDate) && endDate > date
      ? calendarDateTimeSpanMinutes(date, startTime, endDate, endTime)
      : clockTimeSpanMinutes(startTime, endTime)
    : undefined;
  const duration = ctx.normalizeTaskDuration(action.durationMinutes || span || learnedTaskDurationMinutes(title, existingTasks, projectId));
  const task: Task = {
    ...ctx.makeSmartTask({ ...ctx.defaultTaskForm(), title, projectId: projectId || "", dueDate: date, estimatedHours: duration / 60 }),
    category: validCategory(action.category),
    priority: normalizeTaskPriority(action.priority),
    notes: action.notes || "",
    recurrence,
  };
  if (!recurrence && startTime) task.timelineRecords = [ctx.createScheduledRecord(task, date, startTime, duration)];
  return task;
}

export async function runAdoptSelectedAiActions(
  ctx: AiActionApplyContext,
  messageId: string,
  demoMessage?: AiSessionMessage,
) {
  if (!ctx.isAiActive()) return;
  const message = demoMessage || ctx.aiMessages.find((item) => item.id === messageId);
  const patches = ctx.aiActionPatches[messageId] || {};
  const selected = (message?.actions || [])
    .map((action, index) => ({ ...action, ...(patches[index] || {}) } as AiAction))
    .filter((_, index) => message?.selectedActions?.[index] !== false);
  if (selected.length === 0) return;
  const currentData = ctx.getData();
  if (!currentData) return;
  const now = ctx.nowIso();
  const nextTasks = [...currentData.tasks];
  const addedTaskIds: string[] = [];
  const previousTasks: Task[] = [];
  let focus: TimelineFocusTarget | undefined;
  for (const action of selected) {
    if (action.type === "create_subtasks" && action.taskId && action.subtasks?.length) {
      const index = nextTasks.findIndex((task) => task.id === action.taskId);
      if (index !== -1) {
        if (!previousTasks.some((task) => task.id === nextTasks[index].id)) previousTasks.push(nextTasks[index]);
        nextTasks[index] = {
          ...nextTasks[index],
          subtasks: appendAiSubtasks(nextTasks[index].subtasks, action.subtasks, () => uid("subtask"), now),
          updatedAt: now,
        };
      }
      continue;
    }
    if (action.type === "import_schedule_item" && action.title && action.date) {
      const task = buildImportedTask(ctx, action, nextTasks);
      nextTasks.push(task);
      addedTaskIds.push(task.id);
      const startTime = action.startTime || task.recurrence?.startTime;
      if (startTime) focus ||= { date: action.date, startTime, taskId: task.id, source: "schedule" };
      continue;
    }
    if ((action.type === "create_scheduled_task" || action.type === "create_task") && action.title) {
      const a = action as Record<string, any>;
      const projectId = ctx.projects.some((project) => project.id === a.projectId) ? a.projectId : undefined;
      const duration = ctx.normalizeTaskDuration(Number(a.durationMinutes) || learnedTaskDurationMinutes(action.title, nextTasks, projectId));
      const startTime = ctx.normalizeTaskStartTime(a.start);
      const date = a.date || ctx.today;
      const task: Task = {
        ...ctx.makeSmartTask({ ...ctx.defaultTaskForm(), title: action.title, projectId: projectId || "", dueDate: date, estimatedHours: duration / 60 }),
        importance: null, urgency: null, notes: a.reason || "", goalId: "",
        scheduledDate: date, scheduledStart: startTime,
        scheduledEnd: validTime(a.end) ? a.end : addMinutes(startTime, duration), subtasks: [], order: Date.now(),
        createdAt: now, updatedAt: now,
      };
      nextTasks.push(task);
      addedTaskIds.push(task.id);
      focus ||= { date, startTime, taskId: task.id, source: "schedule" };
      continue;
    }
    if (action.type === "schedule_task" && action.taskId && action.date) {
      const a = action as Record<string, any>;
      const index = nextTasks.findIndex((task) => task.id === action.taskId);
      if (index !== -1) {
        if (!previousTasks.some((task) => task.id === nextTasks[index].id)) previousTasks.push(nextTasks[index]);
        const startTime = ctx.normalizeTaskStartTime(a.start || nextTasks[index].scheduledStart);
        const endTime = validTime(a.end) ? a.end : addMinutes(startTime, ctx.normalizeTaskDuration(taskDuration(nextTasks[index])));
        const duration = ctx.normalizeTaskDuration(clockTimeSpanMinutes(startTime, endTime));
        const recordId = typeof a.recordId === "string" ? a.recordId : undefined;
        const record = findScheduledTimelineRecord(currentData.tasks[index]?.timelineRecords || [], recordId);
        if (scheduledTaskIntervalsOnDate(nextTasks, action.date, record?.id).some(interval => timeToMinutes(startTime) < interval.end && timeToMinutes(startTime) + duration > interval.start)) {
          ctx.showToast(ctx.lang === "zh" ? "这段时间已有安排，请调整时间" : "This time is already booked. Adjust the time.");
          return;
        }
        nextTasks[index] = {
          ...nextTasks[index],
          estimatedHours: duration / 60,
          projectId: typeof a.projectId === "string" ? a.projectId || undefined : nextTasks[index].projectId,
          plannedForDate: action.date,
          executionLane: undefined,
          scheduledDate: undefined,
          scheduledStart: undefined,
          scheduledEnd: undefined,
          timelineRecords: applyScheduledTimelineRecord(nextTasks[index].timelineRecords || [], ctx.createScheduledRecord(nextTasks[index], action.date, startTime, duration), record?.id),
          updatedAt: now,
        };
        focus ||= { date: action.date, startTime, taskId: action.taskId, source: "schedule" };
      }
    }
  }
  let operationId: string | undefined;
  await ctx.saveTaskOperation({ ...currentData, tasks: nextTasks }, undefined, { source: "ai", onRecorded: (op) => { operationId = op.id; } });
  ctx.setAiMessages((current) => current.map((item) => item.id === messageId ? { ...item, actionState: "adopted", actions: [], importCommit: { focus, addedCount: selected.length, addedTaskIds, previousTasks, operationId } } : item));
  ctx.persistAiMessage(messageId, { actionState: "adopted", actions: [] });
  ctx.setAiActionPatches((current) => {
    const next = { ...current };
    delete next[messageId];
    return next;
  });
}

export async function runConfirmAiAction(
  ctx: AiActionApplyContext,
  action: AiAction,
  messageId?: string,
  actionIndex?: number,
) {
  if (!ctx.isAiActive()) return;
  const currentData = ctx.getData();
  if (!currentData) return;
  if (action.type === "create_subtasks" && action.taskId && action.subtasks?.length) {
    const target = currentData.tasks.find((task) => task.id === action.taskId);
    if (!target) {
      ctx.showToast(ctx.lang === "zh" ? "未找到要拆解的任务" : "The task to break down was not found");
      return;
    }
    const now = ctx.nowIso();
    const subtasks = appendAiSubtasks(target.subtasks, action.subtasks, () => uid("subtask"), now);
    await ctx.saveTaskOperation({
      ...currentData,
      tasks: currentData.tasks.map((task) => task.id === target.id ? { ...task, subtasks, updatedAt: now } : task),
    }, "edit", { source: "ai", title: target.title });
    if (messageId) ctx.removeAiMessageAction(messageId, action, actionIndex);
    ctx.showToast(ctx.lang === "zh" ? `已添加 ${subtasks.length - (target.subtasks || []).length} 个子任务` : `Added ${subtasks.length - (target.subtasks || []).length} subtasks`);
    return;
  }
  if (action.type === "import_schedule_item" && action.title && action.date) {
    const task = buildImportedTask(ctx, action, currentData.tasks);
    await ctx.saveTaskOperation({ ...currentData, tasks: [...currentData.tasks, task] }, "create", { source: "ai", title: task.title });
    if (messageId) ctx.removeAiMessageAction(messageId, action, actionIndex);
    return;
  }
  if ((action.type === "create_scheduled_task" || action.type === "create_task") && action.title) {
    const a = action as Record<string, unknown>;
    const projectId = ctx.projects.some((project) => project.id === a.projectId) ? a.projectId as string : undefined;
    const dur = ctx.normalizeTaskDuration((a.durationMinutes as number) || learnedTaskDurationMinutes(action.title, currentData.tasks, projectId));
    const startTime = ctx.normalizeTaskStartTime(a.start);
    const endTime = validTime(a.end) ? a.end as string : addMinutes(startTime, dur);
    const now = ctx.nowIso();
    const newTask: Task = {
      id: `ai_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
      title: action.title,
      category: "personal",
      priority: normalizeTaskPriority(a.priority),
      importance: null,
      urgency: null,
      notes: (a.reason as string) || "",
      goalId: "",
      completed: false,
      projectId,
      dueDate: (a.date as string) || ctx.today,
      estimatedHours: dur / 60,
      scheduledDate: (a.date as string) || ctx.today,
      scheduledStart: startTime,
      scheduledEnd: endTime,
      subtasks: [],
      order: Date.now(),
      createdAt: now,
      updatedAt: now,
    } as Task;
    const updatedTasks = [...currentData.tasks, newTask];
    await ctx.saveTaskOperation({ ...currentData, version: currentData.version || 1, tasks: updatedTasks }, "create", {
      source: "ai", toast: t(ctx.lang, "toast.created").replace("%TITLE%", action.title),
    });
    if (messageId) ctx.removeAiMessageAction(messageId, action, actionIndex);
    return;
  }
  if (action.type === "schedule_task" && action.taskId && action.date) {
    const a = action as Record<string, unknown>;
    const target = currentData.tasks.find(task => task.id === action.taskId);
    if (!target) return;
    const start = ctx.normalizeTaskStartTime(a.start || target.scheduledStart);
    const duration = validTime(a.end) ? ctx.normalizeTaskDuration(clockTimeSpanMinutes(start, a.end as string)) : ctx.normalizeTaskDuration(taskDuration(target));
    const recordId = typeof a.recordId === "string" ? a.recordId : undefined;
    const record = findScheduledTimelineRecord(target.timelineRecords || [], recordId);
    if (scheduledTaskIntervalsOnDate(currentData.tasks, action.date, record?.id).some(interval => timeToMinutes(start) < interval.end && timeToMinutes(start) + duration > interval.start)) {
      ctx.showToast(ctx.lang === "zh" ? "这段时间已有安排，请调整时间" : "This time is already booked. Adjust the time.");
      return;
    }
    const updatedTasks = currentData.tasks.map((task) =>
      task.id === action.taskId
        ? { ...task, estimatedHours: duration / 60, projectId: typeof a.projectId === "string" ? a.projectId || undefined : task.projectId, plannedForDate: action.date, executionLane: undefined, scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, timelineRecords: applyScheduledTimelineRecord(task.timelineRecords || [], ctx.createScheduledRecord(task, action.date!, start, duration), record?.id), updatedAt: ctx.nowIso() }
        : task
    );
    await ctx.saveTaskOperation({ ...currentData, version: currentData.version || 1, tasks: updatedTasks }, "schedule", {
      source: "ai", toast: t(ctx.lang, "toast.scheduledToDate").replace("%DATE%", action.date),
    });
  }
  if (messageId) ctx.removeAiMessageAction(messageId, action, actionIndex);
}
