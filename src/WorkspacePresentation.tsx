import { subtaskDisplayTitle } from "./utils/taskDefaults";
import { UiFolderIcon } from "./components/UiIcons";
import { accentColorInk } from "./utils/theme";
import { UiMoreIcon } from "./components/UiIcons";
import { useMenuBindings } from "./components/WorkspaceMenus";
import { normalizeCourseOverlapOpacity, type TimelineBackgroundSlice } from "./utils/courseBackground";
import { useMobileSheetGesture } from "./useMobileSheetGesture";
import { normalizeEngagement } from "./utils/engagement";
import React, { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Suspense, lazy } from "react";
import { DURATION_OPTIONS, SLOT_MINUTES, formatMinutes } from "./utils/presentationMinutes";
import type { AgentAuditEntry, AgentRunState, AiConversation, Category, Language, NullablePriority, Project, RecurrenceFrequency, Settings, Subtask, Task, TaskRecurrence } from "./types";
import { type AiAction, type AiClarification, type AiStep } from "./aiAssistantApi";
import type { ParsedAttachment } from "./fileParser";
import { removeEmptyAiConversations } from "./aiConversationHistory";
import { timeBlockTop, timeBlockHeight, HOUR_HEIGHT, resizedBlockTop } from "./timelineGeometry";
import { t, weekdayName } from "./i18n";
import { term } from "./terminology";
import { hasManualOverdueDate } from "./utils/overdueTasks";
import { candidateReturnedScheduleSummary, candidateScheduleSummary, type CandidateScheduleSummary } from "./utils/candidateSchedule";
import { normalizeTaskCheckTone } from "./utils/productivityModel";
import { addDays, addMonths, hasRecurringRule } from "./utils/recurrence";
import { countSubtasks, countDoneSubtasks } from "./utils/treeOrder";
import { TaskActions, TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockPriority, TaskBlockRow, TaskCheckbox, TaskSubtaskShelf, type TaskBlockDragState } from "./components/TaskBlock";
import { Button, CloseButton, IconButton, Input } from "./components/UiPrimitives";
import { AnchoredNarrowMenu } from "./components/AnchoredNarrowMenu";
import { UiCalendarCheckIcon, UiCalendarClockIcon, UiCheckIcon, UiCloseIcon, UiDockSidebarIcon, UiFlagIcon, UiReturnIcon } from "./components/UiIcons";
import { clockTimeSpanMinutes } from "./utils/timelineRecords";
import { projectColorInk } from "./utils/presentationColor";

// Canonical product presentation: the workspace and isolated demos share these components.
export const COMPACT_LAYOUT_MEDIA_QUERY = "(orientation: portrait), (max-width: 980px) and (orientation: landscape)";

export { DURATION_OPTIONS, SLOT_MINUTES, formatMinutes } from "./utils/presentationMinutes";

export const ATTACHMENT_ACCEPT = ".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp";

export const DEFAULT_PROJECT_COLOR = "#584D3D";

export const PROJECT_COLOR_PRESETS = [DEFAULT_PROJECT_COLOR, "#7EA172", "#D7816A", "#0F0326", "#584D3D", "#8B5CF6", "#38BDF8", "#F59E0B", "#EF4444"];

export function taskBlockPriorityFor(priority: NullablePriority | undefined): TaskBlockPriority {
  if (priority === "high") return "high";
  if (priority === "medium") return "medium";
  if (priority === "low") return "low";
  return "normal";
}

export const categories: Record<Category, { label: string; color: string }> = {
  exam: { label: "考试", color: "#7C3AED" },
  uk: { label: "英国申请", color: "#8B5CF6" },
  us: { label: "美国申请", color: "#A78BFA" },
  essay: { label: "文书", color: "#EC4899" },
  materials: { label: "材料", color: "#22C55E" },
  project: { label: "项目", color: "#38BDF8" },
  personal: { label: "个人", color: "#64748B" }
};

export type AutoScheduleState = "idle" | "generating" | "preview" | "committing" | "error";

export type TimelineFocusSource = "schedule" | "autoschedule" | "recurrence" | "placement" | "now";

export type TimelineFocusTarget = {
  date: string;
  startTime?: string;
  taskId?: string;
  recordId?: string;
  placement?: "timeline" | "allDay" | "candidate";
  source: TimelineFocusSource;
  behavior?: ScrollBehavior;
  highlight?: boolean;
  viewportY?: number;
  flight?: {
    title?: string;
    fromRect?: { left: number; top: number; width: number; height: number };
    hudRect?: { left: number; top: number; width: number; height: number };
  };
};

export const PLACEMENT_PREVIEW_HOVER_DELAY_MS = 300;

export type PlacementPreview = {
  taskId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  source: "candidate-calendar";
} | null;

export type PlacementChoice = NonNullable<PlacementPreview>;

export function isEventDisplayTask(taskOrId: Task | string) {
  const id = typeof taskOrId === "string" ? taskOrId : taskOrId.id;
  return id.startsWith("event_occ_");
}

export function isExternalCalendarDisplayTask(taskOrId: Task | string) {
  const id = typeof taskOrId === "string" ? taskOrId : taskOrId.id;
  return id.startsWith("event_occ_external_");
}

export function normalizeHexColor(value: string, fallback: string) {
  const input = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(input)) return input;
  if (/^#[0-9a-f]{3}$/i.test(input)) return `#${input.slice(1).split("").map((ch) => ch + ch).join("")}`;
  return fallback;
}

export function hexToRgb(value: string) {
  const hex = normalizeHexColor(value, "#8B5CF6").slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16)
  };
}

export function isLightColor(value: string) {
  const { r, g, b } = hexToRgb(value);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 174;
}

export type ResizePreview = { taskId: string; start: string; end: string; startDate: string } | null;

export type AiAttachmentSnapshot = {
  name: string;
  size: number;
  pageCount?: number;
  truncated?: boolean;
  status: "ready" | "error";
  statusText: string;
  summary: string;
};

export type AiSessionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  saved?: boolean;
  status?: "thinking" | "done" | "error";
  streaming?: boolean;
  attachment?: AiAttachmentSnapshot;
  steps?: AiStep[];
  actions?: AiAction[];
  selectedActions?: Record<number, boolean>;
  actionState?: "pending" | "adopted" | "rejected" | "undone";
  intent?: string;
  plan?: Array<{ taskId?: string; title: string; start: string; end: string; durationMinutes?: number; reason?: string }>;
  format?: "text" | "markdown";
  agent?: AgentRunState;
  clarifications?: AiClarification[];
  importCommit?: {
    focus?: TimelineFocusTarget;
    addedCount: number;
    addedTaskIds: string[];
    addedEventIds?: string[];
    previousTasks: Task[];
    operationId?: string;
  };
};

export const AiClarificationQuestionsLazy = lazy(() => import("./components/AiClarificationQuestions"));

export function AiMarkdownLoadFallback({ children }: { children: string }) {
  return <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</p>;
}

export const AiMarkdownLazy = lazy(() => {
  const modulePromise = import("./components/AiMarkdown");
  const timeoutPromise = new Promise<{ default: typeof AiMarkdownLoadFallback }>((resolve) => {
    window.setTimeout(() => resolve({ default: AiMarkdownLoadFallback }), 2500);
  });
  return Promise.race([modulePromise, timeoutPromise]);
});

export function minutesToTime(minutes: number) {
  const normalized = ((minutes % (24 * 60)) + (24 * 60)) % (24 * 60);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function timeToMinutes(time = "09:00") {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function addMinutes(time: string, minutes: number) {
  return minutesToTime(timeToMinutes(time) + minutes);
}

export function dateDiff(a: string, b: string) {
  return Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000);
}

export function taskDuration(task: Task) {
  if (task.scheduledStart && task.scheduledEnd) {
    return Math.max(clockTimeSpanMinutes(task.scheduledStart, task.scheduledEnd), SLOT_MINUTES);
  }
  return Math.max(Math.round((task.estimatedHours || 0.5) * 60), SLOT_MINUTES);
}

export function extractNextAction(notes = "") {
  const match = notes.match(/下一步[:：]\s*(.+?)(?:\n|$)/);
  return match?.[1]?.trim() || "";
}

export function sortAiConversations(conversations: AiConversation[]) {
  return [...conversations].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
  });
}

export const PRODUCT_ICON_SRC = `${import.meta.env.BASE_URL}navopath-icon.png`;

export function ProductIcon({ compact = false }: { compact?: boolean }) {
  const size = compact ? 32 : 36;
  return (
    <div className={`dayflow-icon ${compact ? "compact" : ""}`} data-navo-icon="brand.navopath-mark" aria-hidden="true">
      <img src={PRODUCT_ICON_SRC} alt="" width={size} height={size} />
    </div>
  );
}

export function recurrenceOptions(lang: Language): Array<{ value: RecurrenceFrequency; label: string }> {
  const labels: Record<RecurrenceFrequency, { zh: string; en: string }> = {
    weekly: { zh: "每周", en: "Weekly" },
    biweekly: { zh: "每 2 周", en: "Every 2 weeks" },
    monthly: { zh: "每月", en: "Monthly" },
    quarterly: { zh: "每 3 个月", en: "Every 3 months" },
    weekdays: { zh: "工作日", en: "Weekdays" },
    weekends: { zh: "周末", en: "Weekends" },
    daily: { zh: "每天", en: "Daily" },
    none: { zh: "无", en: "None" },
  };
  return (["weekly", "biweekly", "monthly", "quarterly", "weekdays", "weekends", "daily", "none"] as RecurrenceFrequency[])
    .map((value) => ({ value, label: labels[value][lang] }));
}

export function recurrenceLabel(recurrence?: TaskRecurrence, lang: Language = "zh") {
  if (!recurrence || recurrence.frequency === "none") return "";
  if (lang === "en") {
    const englishLabels: Record<Exclude<RecurrenceFrequency, "none">, string> = {
      daily: "Daily",
      weekdays: "Weekdays",
      weekends: "Weekends",
      weekly: "Weekly",
      biweekly: "Every 2 weeks",
      monthly: "Monthly",
      quarterly: "Every 3 months",
    };
    return englishLabels[recurrence.frequency as Exclude<RecurrenceFrequency, "none">] || "Recurring";
  }
  return recurrenceOptions(lang).find((item) => item.value === recurrence.frequency)?.label || (lang === "zh" ? "重复" : "Recurring");
}

export function TaskRecurrenceIndicator({ recurrence, lang }: { recurrence?: TaskRecurrence; lang: Language }) {
  const repeatText = recurrenceLabel(recurrence, lang);
  if (!repeatText) return null;
  const label = lang === "zh" ? `循环周期：${repeatText}` : `Repeats: ${repeatText}`;
  return <span className="df-task-recurrence-indicator" tabIndex={0} role="img" aria-label={label} title={label}>
    <svg viewBox="0 0 24 24" shapeRendering="geometricPrecision" aria-hidden="true"><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M6.1 9a7 7 0 0 1 11.7-2L20 12M4 12l2.2 5a7 7 0 0 0 11.7-2" /></svg>
  </span>;
}

export const CandidateTaskCard = React.forwardRef<HTMLElement, Omit<React.ComponentPropsWithoutRef<typeof TaskBlock>, "variant" | "priority"> & {
  task: Task;
  row: ReactNode;
  rowClassName?: string;
}>(function CandidateTaskCard({ task, row, rowClassName, className, children, lang, ...props }, ref) {
  return <TaskBlock ref={ref} variant="candidate" priority={taskBlockPriorityFor(task.priority)}
    checked={task.completed} {...props} className={className ? `df-task-card ${className}` : "df-task-card"} lang={lang}>
    <TaskRecurrenceIndicator recurrence={task.recurrence} lang={lang || "en"} />
    <TaskBlockRow className={rowClassName ? `df-candidate-row ${rowClassName}` : "df-candidate-row"}>{row}</TaskBlockRow>
    {children}
  </TaskBlock>;
});

export function CandidateSubtaskItem({
  subtask,
  depth = 0,
  lang,
  onToggleSubtask,
  onSubtaskDragStart,
  planningTree = false,
  draggingSubtaskId,
  bindSubtask,
}: {
  subtask: Subtask;
  depth?: number;
  lang: Language;
  onToggleSubtask: (subtaskId: string) => void;
  onSubtaskDragStart?: (event: React.PointerEvent, subtaskId: string) => void;
  planningTree?: boolean;
  draggingSubtaskId?: string;
  bindSubtask?: (subtask: Subtask) => React.ComponentProps<typeof TaskBlock>["selectionBindings"];
}) {
  const [open, setOpen] = useState(true);
  const menu = bindSubtask?.(subtask);
  const menus=useMenuBindings();
  const children = subtask.subtasks || [];
  const hasChildren = children.length > 0;
  const done = Boolean(subtask.completed || subtask.done);
  const planned = Boolean(subtask.plannedTaskId);
  const displayTitle = subtaskDisplayTitle(subtask.title, lang);

  return (
    <div
      className="df-candidate-subtask-item"
      data-depth={depth}
      style={{ "--candidate-subtask-depth": String(depth) } as CSSProperties}
    >
      <TaskBlock
        as="div"
        variant="habit-child" selectionBindings={menu}
        appearance="calm"
        checked={done}
        selected={planned}
        projectColor="var(--accent-active)"
        className={`df-candidate-subtask-row${done ? " done" : ""}${planned ? " planned" : ""}`}
        dataAttrs={{ "candidate-subtask": subtask.id, "node-id": planningTree ? subtask.id : undefined, "node-type": planningTree ? "subtask" : undefined, "planning-drag-card": planningTree ? subtask.id : undefined }}
        ariaGrabbed={planningTree && draggingSubtaskId === subtask.id}
        title={displayTitle}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (!(event.target instanceof Element) || !event.target.closest("button, input, textarea, select, [contenteditable='true']")) {
            onSubtaskDragStart?.(event, subtask.id);
          }
        }}
      >
        <TaskBlockRow className="df-candidate-subtask-row-inner">
          <TaskCheckbox lang={lang}
            checked={done}
            tone={done ? "done" : "muted"}
            className={`df-subtask-check${done ? " done" : ""}`}
            title={done ? (lang === "zh" ? "Mark incomplete" : "Mark incomplete") : (lang === "zh" ? "Mark complete" : "Mark complete")}
            ariaLabel={done ? (lang === "zh" ? "标记为未完成" : "Mark incomplete") : (lang === "zh" ? "标记为完成" : "Mark complete")}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onToggleSubtask(subtask.id);
            }}
          >
            {done ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l3 3 5-6" /></svg> : ""}
          </TaskCheckbox>
          <TaskBlockContent className="df-candidate-subtask-main" title={displayTitle}>{subtask.dueDate && <time dateTime={subtask.dueDate}>{subtask.dueDate}</time>}</TaskBlockContent>
          <TaskBlockDuration>{planned ? (lang === "zh" ? "Planned" : "Planned") : null}</TaskBlockDuration>
          <TaskActions>
            {hasChildren ? (
              <button
                type="button"
                className="df-candidate-subtask-toggle"
                aria-label={open ? "Collapse subtasks" : "Expand subtasks"}
                aria-expanded={open}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpen((value) => !value);
                }}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d={open ? "M4 9.5 8 5.5l4 4" : "M5.5 4 9.5 8l-4 4"} /></svg>
              </button>
            ) : null}
            {menu && menus?.compact && <button type="button" className="df-candidate-subtask-toggle"
              onClick={menu.onContextMenu} aria-label={t(lang,"planning.more")}><UiMoreIcon size={16}/></button>}
          </TaskActions>
        </TaskBlockRow>
      </TaskBlock>
      {hasChildren && open ? (
        <div className="df-candidate-subtask-nest">
          {children.map((child) => (
            <CandidateSubtaskItem
              key={child.id}
              subtask={child}
              depth={depth + 1}
              lang={lang}
              onToggleSubtask={onToggleSubtask}
              onSubtaskDragStart={onSubtaskDragStart}
              planningTree={planningTree}
              draggingSubtaskId={draggingSubtaskId}
              bindSubtask={bindSubtask}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

const candidateDateFormatters = new Map<Language, Intl.DateTimeFormat>();
export function formatCandidateDate(date: string, lang: Language) {
  if (!date) return lang === "zh" ? "未定" : "No date";
  let formatter = candidateDateFormatters.get(lang);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", { timeZone: "UTC", month: "short", day: "numeric" });
    candidateDateFormatters.set(lang, formatter);
  }
  return formatter.format(new Date(`${date}T00:00:00Z`));
}

export function candidateRelativeScheduleOptions(focusDate: string, lang: Language) {
  const day = new Date(`${focusDate}T00:00:00`).getDay();
  const weekendOffset = day === 6 ? 0 : day === 0 ? 6 : 6 - day;
  const zh = lang === "zh";
  return [
    { date: focusDate, label: zh ? "今天" : "Today" },
    { date: addDays(focusDate, 1), label: zh ? "明天" : "Tomorrow" },
    { date: addDays(focusDate, weekendOffset), label: zh ? "本周末" : "Weekend" },
    { date: addDays(focusDate, 7), label: zh ? "下周" : "Next week" },
    { date: addDays(focusDate, 14), label: zh ? "两周后" : "In 2 weeks" },
    { date: addMonths(focusDate, 1), label: zh ? "一个月后" : "In a month" },
    { date: addMonths(focusDate, 3), label: zh ? "三个月后" : "In 3 months" },
  ];
}

export function candidateQuickScheduleOptions(focusDate: string, lang: Language, startTime: string) {
  return [1, 2, 3, 4].map((offset) => {
    const date = addDays(focusDate, offset);
    const dayLabel = offset === 1 ? (lang === "zh" ? "明天" : "Tomorrow") : weekdayName(lang, new Date(`${date}T00:00:00`).getDay());
    return { date, label: `${dayLabel} ${startTime}` };
  });
}

const CandidateDurationMenu = lazy(() => import("./components/CandidateDurationMenu"));

export function TaskMoreButton({ task, lang, menu }: {
  task: Task;
  lang: Language;
  menu?: ReturnType<NonNullable<ReturnType<typeof useMenuBindings>>["task"]> | ReturnType<NonNullable<ReturnType<typeof useMenuBindings>>["bind"]>;
}) {
  const menus = useMenuBindings();
  if (!menus?.portrait) return null;
  const trigger = menu ?? menus.task(task, "timeline");
  return <IconButton className="df-task-more" icon={<UiMoreIcon size={16} />} label={t(lang, "planning.more")}
    aria-haspopup="menu" onPointerDown={event => event.stopPropagation()} onClick={trigger.onContextMenu} />;
}

export function TaskCard({
  demo = false,
  task,
  projects,
  focusDate,
  onFocusSchedule,
  placementPreview,
  placementChoices,
  isPlacementLocated = false,
  onLocatePlacement,
  onReturnFromPlacementLocation,
  onQuickDuration,
  onProjectChange,
  onDelete: _onDelete,
  onToggleDone,
  onClick,
  onPointerDragStart,
  onMobileSchedule,
  onStartPlacementPreview,
  onCancelPlacementPreview,
  onConfirmPlacementPreview,
  onConfirmPlacementChoice,
  onScheduleDate,
  onSaveDueDate,
  onSaveRecurrence,
  onMetaUpdate: _onMetaUpdate,
  onMarkUnfinished,
  onUnschedule,
  onToggleSubtask,
  onSubtaskDragStart,
  dragState,
  completing = false,
  lang,
}: {
  demo?: boolean;
  compact?: boolean;
  task: Task;
  projects: Project[];
  focusDate: string;
  onFocusSchedule?: (schedule: CandidateScheduleSummary) => void;
  placementPreview: PlacementPreview;
  placementChoices: PlacementChoice[];
  isPlacementLocated?: boolean;
  onLocatePlacement?: (schedule: CandidateScheduleSummary) => void;
  onReturnFromPlacementLocation?: () => void;
  onQuickDuration: (minutes: number) => void;
  onProjectChange: (projectId: string) => void;
  onDelete: () => void;
  onToggleDone: () => void;
  onClick: () => void;
  onPointerDragStart: (event: React.PointerEvent) => void;
  onMobileSchedule?: () => void;
  onStartPlacementPreview: () => void;
  onCancelPlacementPreview: () => void;
  onConfirmPlacementPreview: () => void;
  onConfirmPlacementChoice: (choice: PlacementChoice) => void;
  onScheduleDate: (date: string) => void;
  onSaveDueDate: (date: string) => void;
  onSaveRecurrence: (recurrence?: TaskRecurrence) => void;
  onMetaUpdate?: (patch: Partial<Task>) => void;
  onMarkUnfinished: () => void;
  onUnschedule: () => void;
  onToggleSubtask?: (subtaskId: string) => void;
  onSubtaskDragStart?: (event: React.PointerEvent, subtaskId: string) => void;
  dragState?: TaskBlockDragState;
  completing?: boolean;
  lang: Language;
}) {
  const compact = window.matchMedia(COMPACT_LAYOUT_MEDIA_QUERY).matches;
  const cardRef = useRef<HTMLElement>(null);
  const [subtasksOpen, setSubtasksOpen] = useState(false);
  const [schedulePanelOpen, setSchedulePanelOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState<"duration" | "deadline" | "schedule-more" | null>(null);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [dismissedProjectId, setDismissedProjectId] = useState<string | null>(null);
  const [draftDueDate, setDraftDueDate] = useState(task.dueDate || focusDate);
  const [durationDraft, setDurationDraft] = useState(String(Math.round((task.estimatedHours || 0.5) * 60)));
  const durationTriggerRef = useRef<HTMLButtonElement>(null);
  const deadlineTriggerRef = useRef<HTMLButtonElement>(null);
  const scheduleMoreTriggerRef = useRef<HTMLButtonElement>(null);
  const schedulePanelRef = useRef<HTMLDivElement>(null);
  const placementHoverTimerRef = useRef<number | null>(null);
  const wasPlacementArmedRef = useRef(false);
  const [recurrenceDraft, setRecurrenceDraft] = useState<TaskRecurrence>(() => ({
    mode: task.recurrence?.mode || "flexible",
    frequency: task.recurrence?.frequency || "weekly",
    startDate: task.recurrence?.startDate || task.dueDate || focusDate,
    startTime: task.recurrence?.startTime || "09:00",
    durationMinutes: task.recurrence?.durationMinutes || Math.max(Math.round((task.estimatedHours || 0.5) * 60), 30),
    endDate: task.recurrence?.endDate,
    count: task.recurrence?.count,
  }));
  const overdue = hasManualOverdueDate(task, focusDate) ? dateDiff(task.dueDate, focusDate) : 0;
  const isEvent = isEventDisplayTask(task);
  const visualCompleted = (task.completed || Boolean(completing)) && !isEvent;
  const isProjectPreview = task.id.startsWith("project-preview:");
  const cardAccentColor = isEvent
    ? categories[task.category]?.color || "var(--accent-active)"
    : projects.find((p) => String(p.id) === String(task.projectId || ""))?.color || "var(--accent-active)";
  const isPlacementArmed = placementPreview?.taskId === task.id;
  const scheduleSummary = candidateScheduleSummary(task, focusDate);
  const returnedSchedule = candidateReturnedScheduleSummary(task);
  const isOverdueCandidate = overdue > 0 || Boolean(returnedSchedule);
  const hasSubtasks = (task.subtasks || []).length > 0;
  const displayTitle = task.title.trimStart();
  const recurrenceChoices = recurrenceOptions(lang);
  const relativeScheduleOptions = candidateRelativeScheduleOptions(focusDate, lang);
  const overdueDisplayTime = returnedSchedule
    ? `${formatCandidateDate(returnedSchedule.date, lang)} ${returnedSchedule.startTime}`
    : formatCandidateDate(task.dueDate, lang);
  const quickScheduleTime = placementPreview?.taskId === task.id ? placementPreview.startTime : returnedSchedule?.startTime || "09:00";
  const quickScheduleOptions = candidateQuickScheduleOptions(focusDate, lang, quickScheduleTime);
  const scheduleFocusTarget: CandidateScheduleSummary | null = returnedSchedule || (placementPreview?.taskId === task.id
    ? { date: placementPreview.date, startTime: placementPreview.startTime, label: `${placementPreview.date} ${placementPreview.startTime}` }
    : null);
  const suggestedProject = !task.projectId && !task.aiInference?.project?.userOverridden && (task.aiInference?.project?.confidence || 0) >= 0.45
    ? projects.find((project) => project.id === task.aiInference?.project?.projectId && project.id !== dismissedProjectId)
    : undefined;

  useEffect(() => {
    setDraftDueDate(task.dueDate || focusDate);
    setDurationDraft(String(Math.round((task.estimatedHours || 0.5) * 60)));
    setPopoverOpen(null);
    setRecurrenceDraft({
      mode: task.recurrence?.mode || "flexible",
      frequency: task.recurrence?.frequency || "weekly",
      startDate: task.recurrence?.startDate || task.dueDate || focusDate,
      startTime: task.recurrence?.startTime || "09:00",
      durationMinutes: task.recurrence?.durationMinutes || Math.max(Math.round((task.estimatedHours || 0.5) * 60), 30),
      endDate: task.recurrence?.endDate,
      count: task.recurrence?.count,
    });
  }, [focusDate, task]);

  useEffect(() => {
    if (wasPlacementArmedRef.current && !isPlacementArmed) setSchedulePanelOpen(false);
    wasPlacementArmedRef.current = isPlacementArmed;
  }, [isPlacementArmed]);

  useLayoutEffect(() => {
    if (!schedulePanelOpen || !schedulePanelRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const panel = schedulePanelRef.current;
      const list = panel?.closest<HTMLElement>(".df-candidate-list");
      if (!panel || !list) return;
      const overflow = panel.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom + 8;
      if (overflow > 0) list.scrollTop += overflow;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [schedulePanelOpen]);

  const previewPlacement = () => {
    if (placementHoverTimerRef.current !== null) window.clearTimeout(placementHoverTimerRef.current);
    placementHoverTimerRef.current = null;
    if (!isPlacementArmed) onStartPlacementPreview();
  };
  const queuePlacementPreview = () => {
    if (placementHoverTimerRef.current !== null) window.clearTimeout(placementHoverTimerRef.current);
    placementHoverTimerRef.current = window.setTimeout(() => {
      placementHoverTimerRef.current = null;
      if (!isPlacementArmed) onStartPlacementPreview();
    }, PLACEMENT_PREVIEW_HOVER_DELAY_MS);
  };
  const cancelQueuedPlacementPreview = () => {
    if (placementHoverTimerRef.current !== null) window.clearTimeout(placementHoverTimerRef.current);
    placementHoverTimerRef.current = null;
  };
  const renderPlacementLocateAction = () => isPlacementArmed && placementPreview && <button type="button" className="df-candidate-locate-action" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
    event.stopPropagation();
    if (isPlacementLocated) {
      onReturnFromPlacementLocation?.();
      return;
    }
    onLocatePlacement?.({ date: placementPreview.date, startTime: placementPreview.startTime, label: `${placementPreview.date} ${placementPreview.startTime}` });
  }}>{isPlacementLocated ? (lang === "zh" ? "返回" : "Back") : (lang === "zh" ? "定位" : "Locate")}</button>;

  useEffect(() => cancelQueuedPlacementPreview, []);
  const toggleSchedulePanel = (event?: React.MouseEvent) => {
    event?.stopPropagation();
    cancelQueuedPlacementPreview();
    setPopoverOpen(null);
    const next = !schedulePanelOpen;
    setSchedulePanelOpen(next);
    if (next && !isPlacementArmed) onStartPlacementPreview();
    if (!next && isPlacementArmed) onCancelPlacementPreview();
  };
  const commitDuration = (minutes: number) => {
    const next = Math.max(SLOT_MINUTES, Math.min(1440, Math.round(minutes / SLOT_MINUTES) * SLOT_MINUTES));
    onQuickDuration(next);
    setDurationDraft(String(next));
    setPopoverOpen(null);
  };

  const menus = useMenuBindings();
  const portraitMenu = menus?.portrait && onMobileSchedule && !isEvent
    ? menus.task(task, "candidates", {
        label: scheduleSummary
          ? (lang === "zh" ? "定位到时间轴 " : "Show on timeline ") + scheduleSummary.label
          : isOverdueCandidate ? (lang === "zh" ? "处理未完成任务" : "Review unfinished task") : lang === "zh" ? "安排" : "Plan",
        schedule: scheduleSummary ? () => onFocusSchedule?.(scheduleSummary) : isOverdueCandidate ? toggleSchedulePanel : onMobileSchedule,
        duration: commitDuration,
        options: DURATION_OPTIONS,
      })
    : undefined;

  return (
    <>
      <CandidateTaskCard selectionBindings={dragState ? undefined : portraitMenu} menuTask={task} menuScope="candidates"
        task={task}
        lang={lang}
        ref={cardRef}
        as="article"
        ariaLabel={displayTitle}
        checked={visualCompleted}
        selected={Boolean(schedulePanelOpen || isPlacementArmed)}
        dragState={dragState}
        projectColor={cardAccentColor}
        className={`${isOverdueCandidate && !isEvent && !portraitMenu ? "overdue" : ""} ${visualCompleted ? "completed" : ""} ${schedulePanelOpen ? "expanded" : ""} ${isPlacementArmed ? "placement-armed" : ""} ${isEvent ? "is-event" : ""}`}
        dataAttrs={{ "placement-card": task.id, kind: isEvent ? "event" : "task", "candidate-layout": "inline" }}
        onPointerDown={isEvent ? undefined : onPointerDragStart}
        onMouseLeave={isOverdueCandidate && !isEvent ? () => {
          cancelQueuedPlacementPreview();
          if (isPlacementArmed && !isPlacementLocated && !schedulePanelOpen) onCancelPlacementPreview();
        } : undefined}
        onClick={onClick}
        tabIndex={isEvent ? undefined : 0}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && event.key === "Enter") {
            event.preventDefault();
            onClick();
          }
        }}
        title={demo ? undefined : displayTitle}
        rowClassName={scheduleSummary ? "df-candidate-summary-row" : undefined}
        row={<>
          {!isEvent && (isProjectPreview ? <UiFolderIcon size={14} /> : <TaskCheckbox lang={lang}
            checked={visualCompleted}
            tone={normalizeTaskCheckTone(task)}
            priority={task.priority}
            title={visualCompleted ? t(lang, "taskCard.markIncomplete") : t(lang, "taskCard.markComplete")}
            onClick={(event) => { event.stopPropagation(); onToggleDone(); }}
          >
            {visualCompleted ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l3 3 5-6" /></svg> : ""}
          </TaskCheckbox>)}
          {isEvent ? <span className="df-task-block-check df-candidate-kind" aria-hidden="true" /> : null}
          <TaskBlockContent className="df-candidate-main" title={displayTitle}>
            {isEvent ? <span className="df-candidate-kind">EVENT</span> : null}
            {portraitMenu && isOverdueCandidate && <span className="df-overdue-time">
              <UiCalendarClockIcon size={12} />{overdueDisplayTime}
            </span>}
          </TaskBlockContent>
          {portraitMenu ? <TaskActions><TaskMoreButton task={task} lang={lang} menu={portraitMenu} /></TaskActions> : !isEvent && <>
          {!isProjectPreview && <TaskActions>
            {isOverdueCandidate && !scheduleSummary && <button type="button" aria-expanded={schedulePanelOpen} className={`df-overdue-time${isPlacementArmed ? " is-previewing" : ""}`} title={lang === "zh" ? "原安排时间保持不变；悬停可在时间轴预览建议位置" : "Keeps the original time; hover to preview a suggestion on the timeline"} onMouseEnter={queuePlacementPreview} onMouseLeave={cancelQueuedPlacementPreview} onBlur={cancelQueuedPlacementPreview} onFocus={previewPlacement} onClick={toggleSchedulePanel}>
                <UiCalendarClockIcon size={15} />
                <span>{overdueDisplayTime}</span>
              </button>}
            {!scheduleSummary && !isOverdueCandidate && <div className="df-candidate-schedule-actions" onMouseLeave={() => { cancelQueuedPlacementPreview(); if (isPlacementArmed && !isPlacementLocated && !schedulePanelOpen) onCancelPlacementPreview(); }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { cancelQueuedPlacementPreview(); if (isPlacementArmed && !isPlacementLocated && !schedulePanelOpen) onCancelPlacementPreview(); } }}>
              <>{onMobileSchedule ? <Button className="df-candidate-mobile-schedule" onClick={(event) => {
                event.stopPropagation();
                onMobileSchedule();
              }}>{lang === "zh" ? "安排" : "Plan"}</Button> : <IconButton className={`df-icon-button icon-schedule${schedulePanelOpen ? " is-active" : ""}`} icon={<UiCalendarClockIcon size={18} />} label={t(lang, "taskCard.openScheduling")} aria-expanded={schedulePanelOpen} onMouseEnter={queuePlacementPreview} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) previewPlacement(); }} onClick={toggleSchedulePanel} />}</>
              {renderPlacementLocateAction()}
            </div>}
            {isOverdueCandidate && !scheduleSummary && isPlacementArmed && <div className="df-candidate-schedule-actions" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !isPlacementLocated && !schedulePanelOpen) onCancelPlacementPreview();
            }}>{renderPlacementLocateAction()}</div>}
          </TaskActions>}

          <TaskBlockDuration>
            {scheduleSummary ? <button type="button" className="df-candidate-schedule-link" title={lang === "zh" ? `跳转到时间轴：${scheduleSummary.date} ${scheduleSummary.startTime}` : `Show on timeline: ${scheduleSummary.date} ${scheduleSummary.startTime}`} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onFocusSchedule?.(scheduleSummary); }}>{scheduleSummary.label}</button>
              : <button ref={durationTriggerRef} className="df-duration-pill" title={t(lang, "taskCard.adjustDuration")} aria-expanded={popoverOpen === "duration"} onClick={(event) => { event.stopPropagation(); setPopoverOpen((current) => current === "duration" ? null : "duration"); }}>{formatDuration(task.estimatedHours || 0.5)}</button>}
          </TaskBlockDuration>
          </>}
          {suggestedProject && <span className="df-ai-project-suggestion" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="df-ai-project-suggestion-accept" title={lang === "zh" ? `建议归入「${suggestedProject.title}」` : `Suggested project: ${suggestedProject.title}`} onClick={() => onProjectChange(suggestedProject.id)}>↗ {suggestedProject.title}</button>
            <CloseButton label={lang === "zh" ? "关闭项目建议" : "Dismiss project suggestion"} onClick={() => { setDismissedProjectId(suggestedProject.id); window.requestAnimationFrame(() => durationTriggerRef.current?.focus()); }} />
          </span>}
        </>}
      >
        {!isEvent && onToggleSubtask && hasSubtasks && <TaskSubtaskShelf
          label={lang === "zh" ? "子任务" : "Subtasks"}
          progress={`${countDoneSubtasks(task.subtasks)}/${countSubtasks(task.subtasks)}`}
          expanded={subtasksOpen}
          expandLabel={lang === "zh" ? "展开子任务" : "Expand subtasks"}
          collapseLabel={lang === "zh" ? "收起子任务" : "Collapse subtasks"}
          onToggle={() => setSubtasksOpen((value) => !value)}
        />}

        {!isEvent && onToggleSubtask && hasSubtasks && subtasksOpen && <div className="df-candidate-subtasks">{(task.subtasks || []).map((subtask) => <CandidateSubtaskItem key={subtask.id} subtask={subtask} lang={lang} onToggleSubtask={onToggleSubtask} onSubtaskDragStart={onSubtaskDragStart} />)}</div>}

        {schedulePanelOpen && (isOverdueCandidate ? <div ref={schedulePanelRef} className="df-candidate-schedule-panel is-overdue-actions" onClick={(event) => event.stopPropagation()}>
          <button type="button" className="df-candidate-schedule-primary" disabled={!scheduleFocusTarget} onClick={() => scheduleFocusTarget && onFocusSchedule?.(scheduleFocusTarget)}><span aria-hidden="true">→</span><span>{lang === "zh" ? "显示到时间轴" : "Show in schedule"}</span></button>
          <div className="df-candidate-schedule-tools">
            <button type="button" onClick={() => { onMarkUnfinished(); setSchedulePanelOpen(false); onCancelPlacementPreview(); }}><UiCalendarCheckIcon size={16} /><span>{term(lang, "incomplete")}</span></button>
            <button type="button" onClick={() => { onUnschedule(); setSchedulePanelOpen(false); onCancelPlacementPreview(); }}><UiCalendarClockIcon size={16} /><span>{term(lang, "unschedule")}</span></button>
          </div>
          <div className="df-candidate-schedule-choices">{quickScheduleOptions.map((option) => <button key={option.date} type="button" onClick={() => { onScheduleDate(option.date); setSchedulePanelOpen(false); }}><span>{option.label}</span></button>)}</div>
          <button ref={scheduleMoreTriggerRef} type="button" className="df-candidate-schedule-more" title={lang === "zh" ? "更多安排日期" : "More schedule dates"} aria-label={lang === "zh" ? "更多安排日期" : "More schedule dates"} aria-expanded={popoverOpen === "schedule-more"} onClick={() => setPopoverOpen((current) => current === "schedule-more" ? null : "schedule-more")}><span aria-hidden="true">•••</span></button>
        </div> : <div ref={schedulePanelRef} className="df-candidate-schedule-panel" onClick={(event) => event.stopPropagation()}>
          {isPlacementArmed && placementPreview && <button type="button" className="df-candidate-schedule-primary" onClick={() => { onConfirmPlacementPreview(); setSchedulePanelOpen(false); }}><UiCalendarCheckIcon size={17} /><span>{lang === "zh" ? `安排到 ${formatCandidateDate(placementPreview.date, lang)} ${placementPreview.startTime}` : `Schedule at ${formatCandidateDate(placementPreview.date, lang)} ${placementPreview.startTime}`}</span></button>}
          {!demo && <div className="df-candidate-schedule-tools">
            <button ref={deadlineTriggerRef} type="button" aria-expanded={popoverOpen === "deadline"} onClick={() => setPopoverOpen((current) => current === "deadline" ? null : "deadline")}><UiFlagIcon size={15} /><span>{lang === "zh" ? "截止日期" : "Due date"}</span></button>
            <button type="button" onClick={() => setRepeatOpen(true)}><UiReturnIcon size={15} /><span>{t(lang, "drawer.setRepeat")}</span></button>
          </div>}
          {placementChoices.length > 0 && <div className="df-candidate-schedule-choices">{placementChoices.slice(0, 4).map((choice) => <button key={`${choice.date}-${choice.startTime}`} type="button" onClick={() => { onConfirmPlacementChoice(choice); setSchedulePanelOpen(false); }}><span>{formatCandidateDate(choice.date, lang)}</span><strong>{choice.startTime}</strong></button>)}</div>}
          <button ref={scheduleMoreTriggerRef} type="button" className="df-candidate-schedule-more" title={lang === "zh" ? "更多安排日期" : "More schedule dates"} aria-label={lang === "zh" ? "更多安排日期" : "More schedule dates"} aria-expanded={popoverOpen === "schedule-more"} onClick={() => setPopoverOpen((current) => current === "schedule-more" ? null : "schedule-more")}><span aria-hidden="true">•••</span></button>
        </div>)}
      </CandidateTaskCard>

      {popoverOpen === "duration" && <Suspense fallback={null}><CandidateDurationMenu open anchorRef={durationTriggerRef} onClose={() => setPopoverOpen(null)} lang={lang} minutes={Math.round((task.estimatedHours || 0.5) * 60)} draft={durationDraft} onDraft={setDurationDraft} onCommit={commitDuration} /></Suspense>}

      <AnchoredNarrowMenu open={popoverOpen === "deadline"} anchorRef={deadlineTriggerRef} onClose={() => setPopoverOpen(null)} label={lang === "zh" ? "设置截止日期" : "Set due date"} className="df-candidate-deadline-menu">
        <label><input type="date" value={draftDueDate} onChange={(event) => setDraftDueDate(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { onSaveDueDate(draftDueDate); setPopoverOpen(null); } }} /></label>
        <button type="button" onClick={() => { onSaveDueDate(draftDueDate); setPopoverOpen(null); }}><UiCheckIcon size={15} /><span>{lang === "zh" ? "保存日期" : "Save date"}</span></button>
        <button type="button" onClick={() => { onSaveDueDate(""); setPopoverOpen(null); }}><UiCloseIcon size={15} /><span>{lang === "zh" ? "清除截止日期" : "Clear due date"}</span></button>
      </AnchoredNarrowMenu>

      <AnchoredNarrowMenu open={popoverOpen === "schedule-more"} anchorRef={scheduleMoreTriggerRef} onClose={() => setPopoverOpen(null)} label={lang === "zh" ? "更多安排日期" : "More schedule dates"}>
        {relativeScheduleOptions.map((option) => <button key={option.date} type="button" onClick={() => { onScheduleDate(option.date); setPopoverOpen(null); setSchedulePanelOpen(false); }}><UiCalendarClockIcon size={15} /><span>{option.label}</span></button>)}
      </AnchoredNarrowMenu>

      {repeatOpen && createPortal(
        <div className="df-modal-backdrop" onClick={() => setRepeatOpen(false)}>
          <div className="df-repeat-modal" role="dialog" aria-modal="true" aria-label={t(lang, "drawer.setRepeat")} onClick={(event) => event.stopPropagation()}>
            <div className="df-repeat-modal-head"><h3>{lang === "zh" ? "设置重复规则" : "Set repeat rule"}</h3><CloseButton label={lang === "zh" ? "关闭" : "Close"} onClick={() => setRepeatOpen(false)} /></div>
            <div className="df-repeat-modal-body">
              <p className="df-repeat-hint">
                {lang === "zh"
                  ? `从开始日期起按需持续生成，无自动结束日期；可随时取消或修改规则。${recurrenceDraft.frequency === "weekdays" ? "（工作日为周一至周五）" : recurrenceDraft.frequency === "weekends" ? "（周末为周六与周日）" : recurrenceDraft.frequency === "monthly" || recurrenceDraft.frequency === "quarterly" ? "（短月自动对齐至月末）" : ""}`
                  : `Repeats continuously on visible dates from the start date until cleared or stopped.${recurrenceDraft.frequency === "weekdays" ? " (Weekdays = Mon–Fri)" : recurrenceDraft.frequency === "weekends" ? " (Weekends = Sat–Sun)" : recurrenceDraft.frequency === "monthly" || recurrenceDraft.frequency === "quarterly" ? " (Clamps to month-end in shorter months)" : ""}`}
              </p>
              <label className={`df-repeat-option ${recurrenceDraft.mode === "flexible" ? "selected" : ""}`}><input type="radio" name={`recurrence-mode-${task.id}`} checked={recurrenceDraft.mode === "flexible"} onChange={() => setRecurrenceDraft((current) => ({ ...current, mode: "flexible" }))} /><div><strong>{lang === "zh" ? "灵活重复" : "Flexible repeat"}</strong><span>{lang === "zh" ? "每次重复任务回到候选区，等待单独安排。" : "Each occurrence returns to Candidates for individual scheduling."}</span></div></label>
              <label className={`df-repeat-option ${recurrenceDraft.mode === "scheduled" ? "selected" : ""}`}><input type="radio" name={`recurrence-mode-${task.id}`} checked={recurrenceDraft.mode === "scheduled"} onChange={() => setRecurrenceDraft((current) => ({ ...current, mode: "scheduled" }))} /><div><strong>{lang === "zh" ? "固定重复" : "Fixed repeat"}</strong><span>{lang === "zh" ? "每次重复按固定日期与时间出现在时间轴。" : "Each occurrence appears on the timeline at a fixed date and time."}</span></div></label>
              {recurrenceDraft.mode === "flexible" ? <div className="df-repeat-form"><label><span>{lang === "zh" ? "开始重复于" : "Repeat from"}</span><input type="date" value={recurrenceDraft.startDate || focusDate} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, startDate: event.target.value }))} /></label><label><span>{t(lang, "drawer.frequency")}</span><select value={recurrenceDraft.frequency} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, frequency: event.target.value as RecurrenceFrequency }))}>{recurrenceChoices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label></div>
                : <div className="df-repeat-form"><label><span>{t(lang, "drawer.startDate")}</span><input type="date" value={recurrenceDraft.startDate || focusDate} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, startDate: event.target.value }))} /></label><label><span>{t(lang, "drawer.startTime")}</span><input type="time" value={recurrenceDraft.startTime || "09:00"} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, startTime: event.target.value }))} /></label><label><span>{t(lang, "drawer.duration")}</span><select value={recurrenceDraft.durationMinutes || 30} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, durationMinutes: Number(event.target.value) }))}>{DURATION_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{formatMinutes(minutes)}</option>)}</select></label><label><span>{t(lang, "drawer.frequency")}</span><select value={recurrenceDraft.frequency} onChange={(event) => setRecurrenceDraft((current) => ({ ...current, frequency: event.target.value as RecurrenceFrequency }))}>{recurrenceChoices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label></div>}
            </div>
            <div className="df-repeat-modal-actions"><button className="primary" onClick={() => { onSaveRecurrence(recurrenceDraft.frequency === "none" ? undefined : recurrenceDraft); setRepeatOpen(false); }}>{lang === "zh" ? "保存重复规则" : "Save repeat rule"}</button><button onClick={() => setRepeatOpen(false)}>{lang === "zh" ? "关闭" : "Close"}</button></div>
          </div>
        </div>,
        document.getElementById("df-portal-target") || document.body,
      )}
    </>
  );
}



export function formatDuration(hours: number) {
  return formatMinutes(Math.round(hours * 60));
}

export function ReturnedToPlanIcon({ color }: { color?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" style={color ? { color } : undefined}>
      {/* Soft background circle using project color at low opacity */}
      <circle cx="11.5" cy="11.5" r="3.5" fill="currentColor" opacity="0.14" />
      {/* Three horizontal bars — thick, solid */}
      <rect x="1.5" y="2.5" width="9" height="2.2" rx="1.1" fill="currentColor" opacity="0.95" />
      <rect x="1.5" y="6.2" width="7" height="2.2" rx="1.1" fill="currentColor" opacity="0.72" />
      <rect x="1.5" y="9.9" width="5" height="2.2" rx="1.1" fill="currentColor" opacity="0.50" />
      {/* Checkmark in bottom-right */}
      <path d="M10.2 11.5L11.2 12.5L13 10.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function CourseBackgroundBlock({ background, viewMode, lang, dayStartHour = 0, hourHeight = HOUR_HEIGHT, extraStyle, dragging = false, onCreateTask, onOpenMenu, onQuickEdit }: {
  background: TimelineBackgroundSlice;
  viewMode: "daily" | "3day" | "weekly";
  lang: Language;
  dayStartHour?: number;
  hourHeight?: number;
  extraStyle?: CSSProperties;
  dragging?: boolean;
  onCreateTask?: (background: TimelineBackgroundSlice) => void;
  onOpenMenu?: (event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>, background: TimelineBackgroundSlice) => void;
  onQuickEdit?: (event: React.MouseEvent<HTMLElement>, background: TimelineBackgroundSlice) => void;
}) {
  if (!background.scheduledStart || !background.scheduledEnd) return null;
  const start = background.scheduledStart;
  const end = background.scheduledEnd;
  const top = timeBlockTop(start, dayStartHour, hourHeight);
  const minSlotHeight = hourHeight * SLOT_MINUTES / 60;
  const height = Math.max(timeBlockHeight(start, end, dayStartHour, hourHeight), minSlotHeight);
  const suppliedTop = typeof extraStyle?.top === "number" ? extraStyle.top : null;
  const movedBadge = background.isRescheduled || background.swappedFromWeekday !== undefined;
  const label = lang === "zh"
    ? `${background.title}，${start}–${end}${background.details ? `，${background.details}` : ""}，课程`
    : `${background.title}, ${start}–${end}${background.details ? `, ${background.details}` : ""}, Class`;
  return (
    <TaskBlock as="div" variant="course" className="df-course-background" accent={<></>}
      role="button" tabIndex={0} ariaLabel={label} title={label}
      dataAttrs={{ kind: "course", "course-id": background.sourceEventId, "view-mode": viewMode }}
      style={{ position: "absolute", ...extraStyle, "--df-course-color": background.timetableColor, top: suppliedTop ?? top, height, bottom: "auto", pointerEvents: dragging ? "none" : "auto", zIndex: 0 } as CSSProperties}
      onContextMenu={onOpenMenu ? (event) => { event.preventDefault(); event.stopPropagation(); onOpenMenu(event, background); } : undefined}
      onKeyDown={(onCreateTask || onOpenMenu) ? (event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          if (!onOpenMenu) return;
          event.preventDefault();
          event.stopPropagation();
          onOpenMenu(event, background);
        } else if (event.key === "Enter" || event.key === " ") {
          if (!onCreateTask) return;
          event.preventDefault();
          event.stopPropagation();
          onCreateTask(background);
        }
      } : undefined}>
      <span className="df-course-background-title">
        {background.title}
        {movedBadge && <span className="df-course-bg-flag" aria-label={lang === "zh" ? "已调整" : "Adjusted"}>{lang === "zh" ? "调" : "M"}</span>}
      </span>
      <span className="df-course-background-meta">
        <time>{start}–{end}</time>
        {background.details && height >= 42 ? <small>{background.details}</small> : <small>{lang === "zh" ? "课程" : "Class"}</small>}
      </span>
      {onQuickEdit && (
        <button
          type="button"
          className="df-course-bg-action"
          aria-label={lang === "zh" ? `调整 ${background.title}` : `Adjust ${background.title}`}
          title={lang === "zh" ? "调课 / 停课" : "Reschedule / Skip"}
          onPointerDown={(event) => { event.stopPropagation(); }}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onQuickEdit(event, background); }}
        >
          ···
        </button>
      )}
    </TaskBlock>
  );
}

export function TimeBlock({ task, showRange, blockRef, resolvedUnfinished, engagementEnabled, preview, projectName, projects, hovered, showResizeHint = false, projectInteractive = true, mouseOptimized = false, onHover, onSelect, onEdit, onDeleteProjectProgress, onToggleDone, onTaskUpdate, onProjectChange, onProjectColorChange, onCreateProject, onDragStart, onResizeStart, resizeEdges, extraStyle, onAcceptPreview, onCancelPreview, viewMode, lang, dayStartHour = 0, hourHeight = HOUR_HEIGHT, dragState, courseOverlap = false }: { task: Task; showRange?: boolean; blockRef?: React.Ref<HTMLElement>; resolvedUnfinished?: boolean; engagementEnabled?: boolean; preview: ResizePreview; projectName: string; projects: Project[]; hovered: boolean; showResizeHint?: boolean; projectInteractive?: boolean; mouseOptimized?: boolean; onHover: React.Dispatch<React.SetStateAction<string>>; onSelect: (event: React.MouseEvent) => void; onEdit: () => void; onDeleteProjectProgress?: () => void; onToggleDone: () => void; onTaskUpdate?: (patch: Partial<Task>) => void; onProjectChange: (projectId: string) => void; onProjectColorChange: (projectId: string, color: string) => void; onCreateProject: (title: string) => void; onDragStart: (event: React.PointerEvent) => void; onResizeStart: (event: React.PointerEvent, edge: "start" | "end") => void; resizeEdges?: { start: boolean; end: boolean }; extraStyle?: CSSProperties; onAcceptPreview?: () => void; onCancelPreview?: () => void; viewMode?: "daily" | "3day" | "weekly"; lang: Language; dayStartHour?: number; hourHeight?: number; dragState?: TaskBlockDragState; courseOverlap?: boolean }) {
  const menus = useMenuBindings();
  const compactMenu = !menus?.portrait && (menus?.compact ?? true);
  const [projectOpen, setProjectOpen] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const projectBtnRef = useRef<HTMLButtonElement>(null);
  const isWeekView = viewMode === "weekly";
  const start = preview?.start || task.scheduledStart || "09:00";
  const computedDuration = taskDuration(task);
  let end = preview?.end || task.scheduledEnd || addMinutes(start, computedDuration);

  const endMinutesValue = timeToMinutes(end);
  const startMinutesValue = timeToMinutes(start);
  // Cross-midnight spans (e.g. 23:30→00:30) must read as 60m, not -1380.
  // `clockTimeSpanMinutes` treats end ≤ start as next-day; we only fall back to the
  // task's estimated duration when the stored end is missing or >24h (bad data).
  let calculatedDurationMinutes = clockTimeSpanMinutes(start, end);

  if (calculatedDurationMinutes > 24 * 60) {
    end = addMinutes(start, computedDuration);
    calculatedDurationMinutes = computedDuration;
  }

  const top = timeBlockTop(start, dayStartHour, hourHeight);
  const minSlotHeight = hourHeight * SLOT_MINUTES / 60;
  const height = Math.max(timeBlockHeight(start, end, dayStartHour, hourHeight), minSlotHeight);
  const durationMinutes = calculatedDurationMinutes;
  const startMinutes = startMinutesValue;
  const endMinutes = timeToMinutes(end);
  const next = extractNextAction(task.notes);
  const stripeColor = projects.find((project) => String(project.id) === String(task.projectId || ""))?.color || categories[task.category].color;
  const isEvent = isEventDisplayTask(task);
  const isProjectPreview = task.id.startsWith("project-preview:");
  const isExternalEvent = isExternalCalendarDisplayTask(task);
  const isPreview = Boolean(extraStyle && (extraStyle as Record<string, unknown>)["--df-preview" as string]);
  const currentRecordStatus =
    task.executionStatus ||
    ((task.timelineRecords || []).some((record) => record.executionStatus === "scheduled")
      ? "scheduled"
      : undefined);
  const isReturnedUnfinished = currentRecordStatus === "returned_unfinished";
  const isSkipped = currentRecordStatus === "skipped";
  const isRecurring = Boolean(
    task.recurrence &&
    task.recurrence.frequency !== "none" &&
    currentRecordStatus === "scheduled" &&
    !isReturnedUnfinished &&
    !isPreview
  );
  const recurringTextColor = isLightColor(stripeColor) ? "#10212F" : "#F8FBFF";
  const isPersistedProjectProgress = Boolean(task.projectProgressBlockId);
  const projectProgress = isPersistedProjectProgress || isProjectPreview;
  const projectProgressMenu = isPersistedProjectProgress && !isPreview && !dragState ? menus?.projectProgress?.(task) : undefined;
  const canResize = !isEvent && !hasRecurringRule(task);
  const eventId = task.id;
  const sizeClass = height < 56 ? "short" : height >= 120 ? "tall" : "normal";
  const originalStart = task.scheduledStart || "09:00";
  const originalDate = task.scheduledDate || preview?.startDate || "1970-01-01";
  const suppliedTop = typeof extraStyle?.top === "number" ? extraStyle.top : null;
  const resolvedTop = preview && suppliedTop !== null
    ? resizedBlockTop(suppliedTop, originalDate, originalStart, preview.startDate || originalDate, start, hourHeight)
    : suppliedTop ?? top;

  return (
    <TaskBlock selectionBindings={projectProgressMenu} menuTask={isPreview || projectProgress ? undefined : task} menuScope="timeline" ref={blockRef} lang={lang} engagement={engagementEnabled && !isEvent && !projectProgress ? normalizeEngagement(task.engagement) : undefined} as="div" role={isPersistedProjectProgress ? "button" : undefined} tabIndex={isPersistedProjectProgress ? 0 : undefined} onKeyDown={isPersistedProjectProgress ? event => {
      projectProgressMenu?.onKeyDown(event);
      if (event.defaultPrevented) return;
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onEdit(); }
      else if ((event.key === "Delete" || event.key === "Backspace") && onDeleteProjectProgress) { event.preventDefault(); event.stopPropagation(); onDeleteProjectProgress(); }
    } : undefined} variant="scheduled" appearance="calm" priority={taskBlockPriorityFor(task.priority)} density={height < 56 ? "compact" : "normal"} checked={!isEvent && task.completed} selected={Boolean(showResizeHint || projectOpen || preview)} dragState={dragState} projectColor={stripeColor} className={`df-time-block priority-${task.priority} ${!isEvent && task.completed ? "completed" : ""} ${isEvent ? "is-event" : ""} ${isExternalEvent ? "is-external-calendar" : ""} ${isReturnedUnfinished ? "returned-unfinished" : ""} ${isSkipped ? "skipped" : ""} ${preview ? "resizing" : ""} ${showResizeHint ? "show-resize-hint" : ""} ${projectOpen ? "project-open" : ""} ${isPreview ? "df-time-block-preview" : ""} ${isWeekView ? "df-time-block-week" : ""} ${isRecurring ? "recurring" : ""}`} dataAttrs={{ kind: projectProgress ? "project-progress" : isEvent ? "event" : "task", "project-progress-id": task.projectProgressBlockId, "resolved-unfinished": resolvedUnfinished ? "true" : undefined, preview: isPreview ? "true" : undefined, "view-mode": viewMode, "schedule-size": sizeClass, "timeline-event-id": eventId, "vt-date": task.scheduledDate, "task-id": task.id, "course-overlap": courseOverlap ? "true" : undefined, readonly: isExternalEvent ? "true" : undefined, "mouse-optimized": mouseOptimized ? "true" : undefined, "mouse-hovered": hovered && !preview ? "true" : undefined, "alt-select": isPreview ? undefined : "timeline" }} style={{ zIndex: 3, ...extraStyle, top: resolvedTop, height, bottom: "auto", "--timeline-block-height": `${height}px`, "--recurring-text": recurringTextColor, "--block-left": typeof extraStyle?.left === "number" ? `${extraStyle.left}px` : "0px" } as CSSProperties} onPointerEnter={(event) => { if (event.pointerType === "mouse") onHover(task.id); }} onPointerMove={hovered || isPreview ? undefined : event => { if (event.pointerType === "mouse" && !event.buttons) onHover(task.id); }} onPointerLeave={(event) => {
      if (event.pointerType === "mouse") onHover(current => current === task.id ? "" : current);
    }} onPointerDown={isExternalEvent || isSkipped ? undefined : onDragStart} onClick={(event) => { event.stopPropagation(); onSelect(event); }} onDoubleClick={projectInteractive ? (event) => { event.stopPropagation(); onEdit(); } : undefined} title={isExternalEvent ? (lang === "zh" ? "外部日历（只读）" : "External calendar (read-only)") : isReturnedUnfinished ? t(lang, "timeBlock.returnedHint") : undefined}>
      {isPreview && <span className="df-preview-badge">{t(lang, "timeBlock.pending")}</span>}
      <TaskRecurrenceIndicator recurrence={task.recurrence} lang={lang} />
      {canResize && !isPreview && !isProjectPreview && !dragState && resizeEdges?.start !== false && <button type="button" className="df-resize-dot top" aria-label={t(lang, "timeBlock.adjustStart")} onPointerDown={(event) => onResizeStart(event, "start")} onClick={(event) => event.stopPropagation()} />}
      <div className="df-time-card-shell">
      <TaskBlockRow className="df-time-card-row" align="start">
        {projectProgress ? (
          <UiFolderIcon size={14} />
        ) : isEvent ? (
          <span className="df-task-block-check df-time-card-event-mark" aria-hidden="true" />
        ) : (
          <TaskCheckbox lang={lang} checked={task.completed} tone={normalizeTaskCheckTone(task)} priority={task.priority} returned={isReturnedUnfinished || isSkipped} onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
            event.stopPropagation();
            onToggleDone();
          }} ariaLabel={task.completed ? t(lang, "timeBlock.markIncomplete") : t(lang, "timeBlock.markComplete")}>
            {task.completed ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l3 3 5-6" /></svg> : isSkipped ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l6 6M9 3L3 9" /></svg> : isReturnedUnfinished ? <ReturnedToPlanIcon /> : ""}
          </TaskCheckbox>
        )}
        <TaskBlockContent className="df-time-card-main" title={task.title}>
          {isExternalEvent && <span className="df-external-calendar-label">{lang === "zh" ? "外部日历" : "External"}</span>}
          {next && <span className="df-next df-time-card-next">{t(lang, "timeBlock.nextStep")}：{next}</span>}
        </TaskBlockContent>
        {!isEvent && !isPreview && !dragState && !preview && (!projectProgress || isPersistedProjectProgress) && <TaskMoreButton task={task} lang={lang} menu={projectProgressMenu} />}
        {showRange && <TaskBlockDuration className="df-drag-range">{start}–{end} · {formatMinutes(durationMinutes)}</TaskBlockDuration>}
      </TaskBlockRow>
      </div>
      {isPreview && (
        <span className="df-preview-actions">
          <IconButton className="df-preview-action accept ui-icon-button--borderless" icon={<UiCheckIcon />} label={t(lang, "timeBlock.adopt")} onClick={(e) => { e.stopPropagation(); onAcceptPreview?.(); }} />
          <CloseButton className="df-preview-action cancel" onClick={(e) => { e.stopPropagation(); onCancelPreview?.(); }} label={t(lang, "timeBlock.cancel")} />
        </span>
      )}
      {compactMenu && !projectProgress && !isEvent && (hovered || showResizeHint || projectOpen) && <span className="df-block-project-wrap" onPointerDown={(event) => { if (projectInteractive) event.stopPropagation(); }} onMouseDown={(event) => { if (projectInteractive) event.stopPropagation(); }} onClick={(event) => { if (projectInteractive) event.stopPropagation(); }}>
        {projectInteractive ? <button ref={projectBtnRef} className="df-block-project" title={projectName} onClick={(event) => {
          event.stopPropagation();
          setProjectOpen((open) => !open);
        }}># {projectName}</button> : <span className="df-block-project" title={projectName}># {projectName}</span>}
      </span>}
      {canResize && !isPreview && !isProjectPreview && !dragState && resizeEdges?.end !== false && <button type="button" className="df-resize-dot bottom" aria-label={t(lang, "timeBlock.adjustEnd")} onPointerDown={(event) => onResizeStart(event, "end")} onClick={(event) => event.stopPropagation()} />}
      {compactMenu && projectOpen && projectBtnRef.current && createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 99998 }} onClick={() => setProjectOpen(false)}>
          <div className="df-project-popover-portal ui-divided-list" onClick={(event) => event.stopPropagation()} style={{
            top: projectBtnRef.current.getBoundingClientRect().bottom + 8,
            left: Math.max(8, projectBtnRef.current.getBoundingClientRect().right - 220),
          } as CSSProperties}>
            <button type="button" onClick={() => { onProjectChange(""); setProjectOpen(false); }}>{t(lang, "timeBlock.unassigned")}</button>
            {projects.filter((project) => !project.archivedAt).map((project) => <ProjectChoice key={project.id} project={project} selected={String(project.id) === String(task.projectId)} onChoose={() => { onProjectChange(project.id); setProjectOpen(false); }} onColorChange={(color) => onProjectColorChange(project.id, color)} />)}
            <ProjectCreateRow lang={lang} value={newProjectTitle} onValueChange={setNewProjectTitle} onCreate={() => { onCreateProject(newProjectTitle); setNewProjectTitle(""); setProjectOpen(false); }} />
          </div>
        </div>,
        document.querySelector('.df-app') || document.body
      )}
    </TaskBlock>
  );
}

export function PreviewBlock({ task, date, startTime, duration, courseConflict, onConfirm, lang, extraStyle, dayStartHour = 0, hourHeight = HOUR_HEIGHT }: { task?: Task; date?: string; startTime: string; duration: number; courseConflict?: string; onConfirm?: () => void; lang?: Language; extraStyle?: CSSProperties; dayStartHour?: number; hourHeight?: number }) {
  if (!task) return null;
  const top = timeBlockTop(startTime, dayStartHour, hourHeight);
  const endTime = addMinutes(startTime, duration);
  const height = Math.max(timeBlockHeight(startTime, endTime, dayStartHour, hourHeight), hourHeight * SLOT_MINUTES / 60);
  const color = categories[task.category]?.color || "#888";
  const isPlacementPreview = Boolean(extraStyle && (extraStyle as Record<string, unknown>)["--df-preview" as string]);
  const isEvent = isEventDisplayTask(task);
  const conflictSuffix = courseConflict ? (lang === "zh" ? ` · 与课程「${courseConflict}」重叠` : ` · overlaps class “${courseConflict}”`) : "";
  const label = (lang === "zh" ? `安排“${task.title}”到 ${date || ""} ${startTime}` : `Schedule “${task.title}” at ${date || ""} ${startTime}`) + conflictSuffix;
  return <button type="button" className={`df-drop-preview ${isPlacementPreview ? "placement-preview" : ""} ${isEvent ? "is-event" : ""}`} data-kind={isEvent ? "event" : "task"} data-placement-preview-task={task.id} data-course-overlap={courseConflict ? "true" : undefined} style={{ height, "--cat": projectColorInk(color), ...extraStyle, top: extraStyle?.top ?? top } as CSSProperties} aria-label={label} title={label} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onConfirm?.(); }}>
    <span className="df-placement-preview-icon" aria-hidden="true"><img src={PRODUCT_ICON_SRC} alt="" /><UiCalendarCheckIcon className="df-placement-preview-confirm-icon" size={16} /></span>
    <strong>{task.title}</strong>
    <span className="df-placement-preview-time">{startTime} · {formatMinutes(Math.round(duration))}{courseConflict ? (lang === "zh" ? ` · 重叠: ${courseConflict}` : ` · Overlaps: ${courseConflict}`) : ""}</span>
  </button>;
}

export function ProjectColorPicker({ value, onChange, compact = false, presets = PROJECT_COLOR_PRESETS }: { value: string; onChange: (color: string) => void; compact?: boolean; presets?: string[] }) {
  return (
    <div className={`df-project-color-picker ${compact ? "compact" : ""}`}>
      {presets.map((color) => <button key={color} type="button" className={value === color ? "active" : ""} style={{ "--project-color": color } as CSSProperties} aria-label={color} onClick={() => onChange(color)} />)}
      <label className="df-project-color-custom" style={{ "--project-color": value } as CSSProperties}>
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
        <span />
      </label>
    </div>
  );
}

export function ProjectCreateRow({ lang, value, onValueChange, onCreate, children }: {
  lang: Language;
  value: string;
  onValueChange: (value: string) => void;
  onCreate: () => void;
  children?: ReactNode;
}) {
  const projectName = t(lang, "timeBlock.newProjectPlaceholder");
  return (
    <div className="df-project-create-line">
      <Input className="df-project-create-name" value={value} aria-label={projectName} placeholder={projectName}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onCreate();
          }
        }}
      />
      {children}
      <IconButton className="df-project-create-confirm" icon={<UiCheckIcon size={20} strokeWidth={2.8} />}
        label={lang === "zh" ? "创建项目" : "Create project"} onClick={onCreate}
      />
    </div>
  );
}

export function ProjectChoice({ project, selected, shortcutKey, onChoose, onColorChange }: { project: Project; selected?: boolean; shortcutKey?: string; onChoose: () => void; onColorChange: (color: string) => void }) {
  const [colorOpen, setColorOpen] = useState(false);
  const color = project.color || categories[project.category].color;
  return (
    <div className="df-project-choice">
      <button type="button" aria-pressed={selected} onClick={onChoose}>
        <span className="df-project-choice-label"># {project.title}</span>
        {shortcutKey && <kbd className="df-popover-keycap" aria-hidden="true">{shortcutKey}</kbd>}
      </button>
      <span className="df-project-color-menu" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="df-project-color-dot-button" aria-label={`${project.title} color`} onClick={() => setColorOpen((open) => !open)}><span className="df-project-color-dot" style={{ "--project-color": projectColorInk(color) } as CSSProperties} /></button>
        {colorOpen && <ProjectColorPicker value={color} onChange={(nextColor) => { onColorChange(nextColor); }} compact />}
      </span>
    </div>
  );
}

export function MobileSheetDismissHandle({ onDismiss, onCollapse, onExpand, collapsed = false, lang }: { onDismiss: () => void; onCollapse?: () => void; onExpand?: () => void; collapsed?: boolean; lang: Language }) {
  const gesture = useMobileSheetGesture({ minDragY: collapsed ? -70 : 0,
    onSwipeUp: collapsed ? onExpand : undefined,
    onSwipeDown: onCollapse && !collapsed ? onCollapse : onDismiss });
  return <button {...gesture}
    type="button"
    className="df-mobile-sheet-dismiss-handle"
    aria-label={lang === "zh" ? "下滑关闭" : "Swipe down to close"}
  />;
}

export function aiStepLabel(step: AiStep, lang: Language) {
  const labels: Record<string, [string, string]> = {
    workspace_overview: ["读取工作区概览", "Reading workspace overview"],
    search_workspace: ["搜索工作区", "Searching workspace"],
    list_tasks: ["读取任务", "Reading tasks"],
    list_projects: ["读取项目", "Reading projects"],
    list_habits: ["读取习惯", "Reading habits"],
    list_notes: ["读取笔记", "Reading notes"],
    list_templates: ["读取模板", "Reading templates"],
    list_memories: ["读取记忆", "Reading memories"],
    get_settings: ["读取设置", "Reading settings"],
    list_calendar: ["检查日历", "Checking calendar"],
    get_metrics: ["读取统计", "Reading metrics"],
    get_timer_status: ["读取计时器", "Reading timer"],
    list_integrations: ["检查外部日历", "Checking integrations"],
  };
  const pair = labels[step.label];
  return pair ? pair[lang === "zh" ? 0 : 1] : step.label;
}

let aiPanelPromise: Promise<typeof import("./AiPanel")> | undefined;
function loadAiPanel() {
  return aiPanelPromise ??= import("./AiPanel").catch((error) => {
    aiPanelPromise = undefined;
    throw error;
  });
}
const AiPanelModule = lazy(loadAiPanel);

export function AiPanelLoading({ lang, onClose, closing = false, embedded = false, docked }: Pick<React.ComponentProps<typeof AiPanelModule>, "lang" | "onClose" | "closing" | "embedded" | "docked">) {
  return <aside className={`df-ai-panel df-ai-panel-reference df-ai-loading${embedded ? " is-embedded" : ""}${docked ? " is-docked" : ""}`} data-motion-closing={closing || undefined} inert={closing} aria-busy="true" aria-label="NavoPath AI" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    {!embedded && <MobileSheetDismissHandle onDismiss={onClose} lang={lang} />}
    <div className="df-ai-panel-head">
      <div className="df-ai-panel-title" aria-hidden="true"><span className="df-skeleton-brand" /></div>
      <div className="df-ai-head-actions"><CloseButton className="df-ai-reference-tool close" onClick={onClose} label={t(lang, "aiPanel.close")} /></div>
    </div>
    <div className="df-ai-panel-body" aria-hidden="true">
      <div className="df-ai-reference-empty">
        <div className="df-ai-reference-prompt"><span className="df-skeleton-title" /><span className="df-skeleton-title" /></div>
        {Array.from({ length: 3 }, (_, index) => <div className="df-skeleton-task" key={index}><span /></div>)}
      </div>
    </div>
    <div className="df-ai-panel-foot" aria-hidden="true"><div className="df-ai-composer-row"><span className="df-skeleton-tab" /><span className="df-skeleton-avatar" /></div></div>
  </aside>;
}

export function AiPanel(props: React.ComponentProps<typeof AiPanelModule>) {
  return <Suspense fallback={<AiPanelLoading {...props} />}><AiPanelModule {...props} /></Suspense>;
}

export function AttachmentCard({ attachment, referenced = false, onRemove }: { attachment: AiAttachmentSnapshot; referenced?: boolean; onRemove?: () => void }) {
  const ext = attachment.name.split(".").pop()?.toUpperCase() || "FILE";
  const size = attachment.size ? `${Math.max(attachment.size / 1024, 1).toFixed(0)} KB` : "";
  return <div className={`df-ai-attachment-card ${referenced ? "referenced" : ""} ${attachment.status}`}>
    <span className="df-ai-file-icon">{ext.slice(0, 4)}</span>
    <div><strong>{attachment.name}</strong><small>{referenced ? "引用附件" : attachment.statusText}{attachment.pageCount ? ` · ${attachment.pageCount} 页` : ""}{size ? ` · ${size}` : ""}</small>{referenced && attachment.summary ? <p>{attachment.summary}</p> : null}</div>
    {onRemove && <CloseButton onClick={onRemove} label="移除附件" />}
  </div>;
}

export function themeVars(settings: Settings, mode: "planning" | "execute", effectiveTheme = settings.theme) {
  const overrides: Record<string, string> = {};
  const dark = effectiveTheme === "dark";
  for (const [name, color] of [["execute", settings.executeAccentColor], ["planning", settings.planningAccentColor]] as const) {
    if (!color) continue;
    const normalized = normalizeHexColor(color, "#584D3D");
    const ink = dark ? accentColorInk(normalized) : normalized;
    const foreground = dark ? "#171717" : isLightColor(normalized) ? "#27231E" : "#FFFFFF";
    overrides[`--${name}-primary`] = ink;
    overrides[`--${name}-on-primary`] = foreground;
    if (name !== mode) continue;
    overrides["--accent-active"] = ink;
    overrides["--accent-on"] = foreground;
    if (!dark) {
      const { r, g, b } = hexToRgb(normalized);
      overrides["--accent-rgb"] = `${r}, ${g}, ${b}`;
    }
  }
  const installed = settings.extensions?.installed;
  const official = installed?.["official:class-timetable"];
  const course = official?.enabled ? official : Object.values(installed ?? {}).find(item => item.enabled && item.manifest.id === "class-timetable");
  const courseOpacity = course ? settings.extensionConfigs?.[course.key]?.overlapTaskOpacity : undefined;
  overrides["--class-timetable-overlap-opacity"] = `${normalizeCourseOverlapOpacity(courseOpacity)}%`;
  // Only a saved scale overrides theme CSS; the base stylesheet supplies 1.
  if (settings.timelineFontScale != null && settings.timelineFontScale !== 1) {
    overrides["--timeline-font-scale"] = String(Math.max(0.85, Math.min(1.3, settings.timelineFontScale)));
  }
  return overrides as CSSProperties;
}
