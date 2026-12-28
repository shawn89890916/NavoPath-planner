import { convertEditingEntity } from "./utils/entityConversion";
import { PROJECT_LINK_LIMIT, projectDisplayedPhase, validProjectPhase } from "./utils/projectPrototype";
import { ProjectEditorLinks, ProjectEditorTasks, ProjectProgressFields } from "./components/ProjectProgressEditor";
import { anchorPlacement, observeAnchor, viewportBounds } from "./motion/anchor";
import { uid } from "./utils/ids";
import { setTaskCompletion } from "./utils/taskCompletion";
import { workspaceNow } from "./workspaceEnvironment";
import { applyRecurringOccurrenceOutcome, cancelOccurrence, type OccurrenceOutcomeBuilder } from "./utils/recurringOccurrenceOutcome";
import { SettingColorInput } from "./components/SettingsControls";
import { SLOT_MINUTES, DURATION_OPTIONS, DEFAULT_PROJECT_COLOR, categories, addMinutes, taskDuration, recurrenceOptions, recurrenceLabel, formatMinutes, formatDuration, ProjectChoice, ProjectCreateRow } from "./WorkspacePresentation";
import React, { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lazy, Suspense } from "react";
import type { Habit, Language, PlannerData, Priority, Project, ProjectProgressBlock, RecurrenceFrequency, Subtask, Task, TaskLevel, TaskRecurrence, TimelineRecord } from "./types";
import { t } from "./i18n";
import { taskMetaPatch } from "./utils/productivityModel";
import { addDays, buildRecurrenceOccurrenceId, isRecurringScheduledTask } from "./utils/recurrence";
import { addSubtaskToTree } from "./utils/treeOrder";
import { useInAppDialog } from "./InAppDialog";
import { useModalFocus } from "./useModalFocus";
import { useSheetViewport } from "./useSheetViewport";
import { subtaskDisplayTitle } from "./utils/taskDefaults";
import { timeToMinutes } from "./timelineGeometry";
import { TaskCheckbox } from "./components/TaskBlock";
import { projectColorInk } from "./utils/presentationColor";
import { ActionDisclosure, Button, CloseButton, IconButton } from "./components/UiPrimitives";
import type { TaskScheduleRange } from "./components/TaskDetailSchedule";
import { EditorActionRow, EditorConversion, EditorDate, EditorNotes, EditorRemove, EditorTitle } from "./components/EntityEditor";
import {
  UiCalendarClockIcon,
  UiCalendarDaysIcon,
  UiCalendarXIcon,
  UiCheckIcon,
  UiChevronDownIcon,
  UiChevronRightIcon,
  UiCircleXIcon,
  UiClockIcon,
  UiCloseIcon,
  UiCopyIcon,
  UiFolderIcon,
  UiListTreeIcon,
  UiLocateIcon,
  UiPlusIcon,
  UiRepeatIcon,
  UiReturnIcon,
  UiSkipForwardIcon,
  UiSparklesIcon,
  UiSquareCheckIcon,
  UiTimerIcon,
} from "./components/UiIcons";
import { SegmentedControl } from "./components/SegmentedControl";
import { calculateTimelineRecordEnd, clockTimeSpanMinutes, normalizeTimelineRecord, rescheduleTimelineRecord } from "./utils/timelineRecords";
import { getExecutionLane,validIsoDate } from "./utils/taskEditorFields";
import { isTypingContext, normalizeShortcutKey } from "./utils/shortcuts";
import { recordShortcutKeyUsed } from "./utils/shortcutHabits";
import type {FormState,AddType,EditingOccurrence} from "./main";

const INCOMPLETE_OUTCOMES = ["unfinished-return", "unfinished-stay", "skipped-return", "skipped-stay"] as const;
const INCOMPLETE_OUTCOME_ICONS = [UiReturnIcon, UiCircleXIcon, UiSkipForwardIcon, UiCloseIcon] as const;
const INCOMPLETE_LABELS = {
  en: ["Unfinished · continue", "Unfinished · stop", "Skipped · do later", "Skipped · no return"],
  zh: ["没完成 · 继续", "没完成 · 不继续", "没做 · 之后再做", "没做 · 之后不做"],
};
const CREATE_TYPE_ICONS = {
  task: UiSquareCheckIcon,
  project: UiFolderIcon,
  habit: UiRepeatIcon,
} as const;
const TaskDetailSchedule = lazy(() => import("./components/TaskDetailSchedule").then(({ TaskDetailSchedule }) => ({ default: TaskDetailSchedule })));
const MobileTaskSummary = lazy(() => import("./MobileTaskSummary"));
const EngagementRating = lazy(() => import("./components/EngagementRating").then(module => ({ default: module.EngagementRating })));

const SplitReview = lazy(() => import("./components/SplitReview"));

export default function EditDrawer(props: {
  splitReview?: import("./components/SplitReview").ReviewContext;
  onOpenProjectMetrics?: (projectId: string) => void;
  onProjectUpdate?: (projectId: string, patch: Partial<Project>) => void;
  projectProgress?: ProjectProgressBlock;
  onSaveProjectProgress?: (block: ProjectProgressBlock) => void;
  onDeleteProjectProgress?: (id: string) => void;
  onProjectArchive?: (projectId: string, archived: boolean) => void;
  onAddProjectTask?: (projectId: string, title: string) => void;
  onToggleProjectTask?: (taskId: string) => void;
  onOpenProjectTask?: (task: Task) => void;
  onOccurrenceOutcome: (build: OccurrenceOutcomeBuilder, cancelled?: boolean) => void;
  menuRepeat?: boolean;
  engagementEnabled?: boolean;
  habitsEnabled: boolean;
  type: AddType; setType: (type: AddType) => void; form: FormState; setForm: React.Dispatch<React.SetStateAction<FormState>>; projects: Project[]; editing: boolean; task?: Task; project?: Project; habit?: Habit; today: string; onClose: () => void; onSave: (convert?: typeof convertEditingEntity) => void; onDelete: () => void; onCopy: () => void; onTaskUpdate: (taskId: string, patch: Partial<Task>) => Promise<void> | undefined; onQuickReschedule: (taskId: string, date: string, recordId?: string, occurrence?: EditingOccurrence, moveRecurring?: (duration: number, record?: TimelineRecord) => string | undefined, explicitStartTime?: string) => { error?: string; suggestedDate?: string; suggestedStartTime?: string } | void; onLocateTimeline: (date: string, startTime: string, taskId: string) => void; onLocateTree?: (task: Task) => void; onProjectColorChange: (projectId: string, color: string) => void; onCompleteProject: (projectId: string) => void; onToggleDone: () => void; onToggleTimer?: (taskId: string) => void; onCreateProject: (title: string) => string;
  onEditSchedule: (taskId: string, source: TaskScheduleRange, next: TaskScheduleRange, duration: number, recordId?: string, occurrence?: EditingOccurrence) => string | undefined; weekStartsOn: 0 | 1;
  editingRecordId?: string; setEditingRecordId?: (id: string | undefined) => void; editingOccurrence?: EditingOccurrence; data?: PlannerData | null; saveData?: (next: PlannerData) => Promise<void>; onSaveRecurrence: (taskId: string, recurrence?: TaskRecurrence) => void; onCancelAllRecurrence: (taskId: string, cutoffDate: string) => void; aiEnabled: boolean; subtaskAiLoading: boolean; subtaskAiRevealIds: string[]; onGenerateSubtasks: (taskId: string) => void; lang: Language; compactSummary?: boolean; onCompactActionSuccess: (message: string) => void; onShowMore?: () => void;
}) {
  const dialog = useInAppDialog(props.lang);
  const drawerRef = useRef<HTMLElement>(null);
  useSheetViewport(drawerRef, !(props.compactSummary && props.editing && props.type === "task" && props.task));
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [editingProjectLinkId, setEditingProjectLinkId] = useState("");
  const [dirtyBlockId, setDirtyBlockId] = useState("");
  const updateDirtyBlock = useCallback((id: string, dirty: boolean) => {
    setDirtyBlockId(current => dirty ? id : current === id ? "" : current);
  }, []);
  const keepCreateChooserFocus = useRef(false);
  const shortcutHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [durationPickerOpen, setDurationPickerOpen] = useState(false);
  const [detailPopoverPosition, setDetailPopoverPosition] = useState<CSSProperties>({ top: 0, left: 0, width: 280 });
  const detailPopoverRef = useRef<HTMLElement>(null);
  const projectTriggerRef = useRef<HTMLButtonElement>(null);
  const durationTriggerRef = useRef<HTMLButtonElement>(null);
  const summaryExpanded = useRef("");
  const showMore = (inset: string) => { summaryExpanded.current = inset; props.onShowMore?.(); };
  const [recurrenceOpen, setRecurrenceOpen] = useState(false);
  const [recurrenceDraft, setRecurrenceDraft] = useState<TaskRecurrence | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("09:00");
  const [rescheduleError, setRescheduleError] = useState("");
  const [quickActionMenu, setQuickActionMenu] = useState<"reschedule" | null>(null);
  const [incompleteMenuOpen, setIncompleteMenuOpen] = useState(false);
  const incompleteTriggerRef = useRef<HTMLButtonElement>(null);
  const rescheduleTriggerRef = useRef<HTMLButtonElement>(null);
  const [cancelAllConfirm, setCancelAllConfirm] = useState(false);
  const lastNonEmptySubtaskTitles = useRef<Record<string, string>>({});
  const f = props.form;
  const set = (key: keyof FormState, value: FormState[keyof FormState]) => props.setForm((current) => ({ ...current, [key]: value }));
  const zh = props.lang === "zh";
  const visibleProjects = props.projects.filter((project) => !project.archivedAt && !(props.editing && props.project && props.type !== "project" && project.id === props.project.id));
  const selectedProject = props.projects.find((project) => String(project.id) === String(f.projectId));
  const selectedProjectTitle = selectedProject?.title || (zh ? "未归属" : "Unassigned");
  const isCompactSummaryActive = Boolean(props.compactSummary && props.editing && props.type === "task" && props.task);
  useModalFocus(!isCompactSummaryActive, drawerRef, false);
  useModalFocus(projectPickerOpen || durationPickerOpen, detailPopoverRef);
  useEffect(() => {
    if (!projectPickerOpen && !durationPickerOpen && quickActionMenu !== "reschedule" && !incompleteMenuOpen) return;
    const raf = window.requestAnimationFrame?.(() => {
      const container = (projectPickerOpen || durationPickerOpen)
        ? detailPopoverRef.current
        : drawerRef.current?.querySelector<HTMLElement>(".df-detail-incomplete-options");
      if (!container) return;
      const selector = projectPickerOpen
        ? ".df-drawer-project-list > button, .df-project-choice > button:first-child"
        : durationPickerOpen
          ? ".df-detail-duration-options > button"
          : 'button[role="menuitem"]';
      const items = Array.from(container.querySelectorAll<HTMLButtonElement>(selector)).filter((btn) => !btn.disabled);
      const preferred = items.find((btn) => btn.getAttribute("aria-pressed") === "true" || btn.classList.contains("active")) || items[0];
      preferred?.focus({ preventScroll: true });
      preferred?.scrollIntoView?.({ block: "nearest" });
    });
    return () => { if (raf !== undefined) window.cancelAnimationFrame?.(raf); };
  }, [projectPickerOpen, durationPickerOpen, quickActionMenu, incompleteMenuOpen]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => shortcutHandlerRef.current(event);
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    const hasSubLayer = durationPickerOpen || projectPickerOpen || Boolean(quickActionMenu) || incompleteMenuOpen || rescheduleOpen || recurrenceOpen;
    if (!hasSubLayer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (durationPickerOpen) { setDurationPickerOpen(false); durationTriggerRef.current?.focus(); }
      else if (projectPickerOpen) { setProjectPickerOpen(false); projectTriggerRef.current?.focus(); }
      else if (quickActionMenu) { setQuickActionMenu(null); rescheduleTriggerRef.current?.focus(); }
      else if (incompleteMenuOpen) { setIncompleteMenuOpen(false); incompleteTriggerRef.current?.focus(); }
      else if (rescheduleOpen) { setRescheduleOpen(false); setRescheduleError(""); rescheduleTriggerRef.current?.focus(); }
      else if (recurrenceOpen) { setRecurrenceOpen(false); setRecurrenceDraft(null); }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [durationPickerOpen, projectPickerOpen, quickActionMenu, incompleteMenuOpen, rescheduleOpen, recurrenceOpen]);
  useEffect(() => {
    setRecurrenceOpen(!!props.menuRepeat);
    setRecurrenceDraft(null);
    setRescheduleOpen(false);
    setRescheduleError("");
    setQuickActionMenu(null);
    setIncompleteMenuOpen(false);
    setCancelAllConfirm(false);
  }, [props.task?.id, props.task?.notes, props.project?.id, props.project?.notes, props.habit?.id, props.habit?.notes, props.editingOccurrence?.scheduledDate, props.editingRecordId]);
  function positionDetailPopover(trigger: HTMLButtonElement | null, width: number) {
    const panel = detailPopoverRef.current;
    if (!trigger || !panel) return;
    const placement = anchorPlacement(trigger.getBoundingClientRect(), viewportBounds(), width, Math.min(350, panel.scrollHeight + panel.offsetHeight - panel.clientHeight));
    const { upward, ...geometry } = placement;
    setDetailPopoverPosition({ ...geometry, transformOrigin: upward ? "center bottom" : "center top", "--detail-popover-shift-y": upward ? "7px" : "-7px" } as CSSProperties);
  }
  function toggleProjectPicker() {
    const next = !projectPickerOpen;
    setDurationPickerOpen(false);
    setProjectPickerOpen(next);
  }
  function toggleDurationPicker() {
    const next = !durationPickerOpen;
    setProjectPickerOpen(false);
    setDurationPickerOpen(next);
  }
  useLayoutEffect(() => {
    if (!projectPickerOpen && !durationPickerOpen) return;
    const update = () => positionDetailPopover(
      projectPickerOpen ? projectTriggerRef.current : durationTriggerRef.current,
      projectPickerOpen ? 300 : 260,
    );
    return observeAnchor([detailPopoverRef.current, projectPickerOpen ? projectTriggerRef.current : durationTriggerRef.current], update);
  }, [projectPickerOpen, durationPickerOpen]);
  function createAndSelectProject() {
    const id = props.onCreateProject(newProjectTitle);
    if (!id) return;
    chooseProject(id);
    setNewProjectTitle("");
  }
  function setDurationMinutes(minutes: number) {
    const safeMinutes = Math.max(minutes, SLOT_MINUTES);
    props.setForm((current) => ({
      ...current,
      estimatedHours: safeMinutes / 60,
      durationTouched: true,
      ...(!props.editing && props.type === "task" && current.dueTime ? { endTime: addMinutes(current.dueTime, safeMinutes) } : {}),
    }));
    if (!props.editing || props.type !== "task" || !props.task) return;
    const patch: Partial<Task> = { estimatedHours: safeMinutes / 60 };
    if (props.editingRecordId && props.task.timelineRecords?.length) {
      patch.timelineRecords = props.task.timelineRecords.map((record) =>
        record.id === props.editingRecordId
          ? rescheduleTimelineRecord(record, record.scheduledDate, record.scheduledStart, safeMinutes)
          : record,
      );
    }
    if (props.task.scheduledStart) patch.scheduledEnd = addMinutes(props.task.scheduledStart, safeMinutes);
    props.onTaskUpdate(props.task.id, patch);
  }
  async function addSubtask(parentId?: string) {
    if (!props.task) return;
    const title = await dialog.prompt(props.lang === "zh" ? "子任务名称" : "Subtask name");
    if (!title?.trim()) return;
    const nextSubtask: Subtask = {
      id: uid("subtask"),
      title: title.trim(),
      completed: false,
      done: false,
      order: Date.now(),
      subtasks: [],
      createdAt: workspaceNow().toISOString(),
    };
    props.onTaskUpdate(props.task.id, {
      subtasks: addSubtaskToTree(props.task.subtasks || [], nextSubtask, parentId),
    });
  }
  function updateSubtask(subtaskId: string, patch: { title?: string; completed?: boolean }) {
    if (!props.task) return;
    const recurse = (st: Subtask[]): Subtask[] =>
      st.map((sub) =>
        sub.id === subtaskId
          ? { ...sub, ...patch, done: patch.completed ?? sub.done }
          : { ...sub, subtasks: sub.subtasks ? recurse(sub.subtasks) : sub.subtasks }
      );
    props.onTaskUpdate(props.task.id, { subtasks: recurse(props.task.subtasks || []) });
  }
  function renderSubtaskRows(subtasks: Subtask[], depth = 0): React.ReactNode {
    return subtasks.map((subtask, index) => {
      const done = Boolean(subtask.completed || subtask.done);
      const aiGenerated = props.subtaskAiRevealIds.includes(subtask.id);
      return (
      <div className={`df-subtask-tree-item ui-divided-list${depth > 0 ? " nested" : ""}${aiGenerated ? " ai-generated" : ""}`} data-alt-select="drawer-item" key={subtask.id} style={{ "--subtask-depth": depth, "--subtask-reveal-index": index } as CSSProperties}>
        <div className={`df-subtask-row-new${done ? " completed" : ""}`}>
          <TaskCheckbox lang={props.lang} checked={done} tone={done ? "done" : "muted"} className={`df-subtask-check${done ? " done" : ""}`} ariaLabel={done ? (props.lang === "zh" ? "标记为未完成" : "Mark incomplete") : (props.lang === "zh" ? "标记为完成" : "Mark complete")} onClick={() => updateSubtask(subtask.id, { completed: !done })}>
            {done ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6l3 3 5-6" /></svg> : null}
          </TaskCheckbox>
          <input className="df-subtask-title-input" value={subtask.title}
            placeholder={zh ? "未命名子任务" : "Untitled subtask"}
            aria-label={props.lang === "zh" ? "子任务名称" : "Subtask title"}
            onFocus={() => { if (subtask.title.trim()) lastNonEmptySubtaskTitles.current[subtask.id] = subtask.title; }}
            onChange={(event) => updateSubtask(subtask.id, { title: event.target.value })}
            onBlur={(event) => {
              const trimmed = event.target.value.trim();
              if (!trimmed) {
                const fallback = lastNonEmptySubtaskTitles.current[subtask.id];
                if (fallback) updateSubtask(subtask.id, { title: fallback });
              } else if (trimmed !== event.target.value) {
                updateSubtask(subtask.id, { title: trimmed });
              }
            }} />
          <button
            type="button"
            className="df-subtask-add-child"
            title={props.lang === "zh" ? "添加下一级子任务" : "Add nested subtask"}
            aria-label={props.lang === "zh" ? `在 ${subtaskDisplayTitle(subtask.title, props.lang)} 下添加子任务` : `Add a subtask under ${subtaskDisplayTitle(subtask.title, props.lang)}`}
            onClick={() => void addSubtask(subtask.id)}
          >
            <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 2v8M2 6h8" /></svg>
          </button>
        </div>
        {(subtask.estimateMinutes || subtask.notes) && <small className="df-split-meta">
          {[subtask.estimateMinutes && formatMinutes(subtask.estimateMinutes), subtask.notes].filter(Boolean).join(" · ")}
        </small>}
        {(subtask.subtasks || []).length > 0 && <div className="df-subtask-tree-children ui-divided-list">{renderSubtaskRows(subtask.subtasks || [], depth + 1)}</div>}
      </div>
    );
    });
  }
  function scheduleText(task: Task) {
    const activeRecord = props.editingRecordId
      ? (task.timelineRecords || []).find((r) => r.id === props.editingRecordId)
      : null;
    const occurrence = props.editingOccurrence;
    const sd = activeRecord?.scheduledDate || task.scheduledDate;
    const ss = activeRecord?.scheduledStart || occurrence?.scheduledStart || task.scheduledStart;
    const se = activeRecord?.scheduledEnd || task.scheduledEnd;
    if (sd && ss && se) {
      const dur = clockTimeSpanMinutes(ss, se) / 60;
      return `${sd} ${ss} - ${se} · ${formatDuration(dur)}`;
    }
    if (occurrence?.scheduledDate && occurrence.scheduledStart && task.recurrence) {
      return `${occurrence.scheduledDate} ${occurrence.scheduledStart} · ${formatMinutes(task.recurrence.durationMinutes || taskDuration(task))}`;
    }
    if (isRecurringScheduledTask(task) && task.recurrence?.startDate && task.recurrence.startTime) {
      return `${task.recurrence.startDate} ${task.recurrence.startTime} · ${recurrenceLabel(task.recurrence)} · ${formatMinutes(task.recurrence.durationMinutes || taskDuration(task))}`;
    }
    if (task.plannedForDate === props.today) return t(props.lang, "drawer.todayUnscheduled");
    if (task.dueDate) return `${task.dueDate} · ${formatDuration(f.estimatedHours || 0.5)}`;
    return t(props.lang, "drawer.unscheduled");
  }
  const importanceOptions: Array<{ value: TaskLevel; zh: string; en: string }> = [
    { value: "high", zh: "高", en: "High" },
    { value: "medium", zh: "中", en: "Medium" },
    { value: "low", zh: "低", en: "Low" },
    { value: "unset", zh: "未设置", en: "Unset" },
  ];
  const urgencyOptions: Array<{ value: TaskLevel; zh: string; en: string }> = [
    { value: "high", zh: "高", en: "High" },
    { value: "medium", zh: "中", en: "Medium" },
    { value: "low", zh: "低", en: "Low" },
    { value: "unset", zh: "未设置", en: "Unset" },
  ];
  const levelColors: Record<TaskLevel, string> = {
    high: "var(--task-priority-high, #C96F5B)",
    medium: "var(--task-priority-medium, #C49A32)",
    low: "var(--task-priority-low, #6E8DA6)",
    unset: "var(--task-priority-unset, #8E8478)",
  };
  function commitTaskMeta(kind: "priority" | "importance" | "urgency", value: TaskLevel) {
    set(kind, value === "unset" ? null : value);
    if (!props.editing || props.type !== "task" || !props.task) return;
    props.onTaskUpdate(props.task.id, taskMetaPatch(kind, value));
  }
  function taskLevelSelector(kind: "priority" | "importance" | "urgency", options: Array<{ value: TaskLevel; zh: string; en: string }>) {
    const selectedValue = (f[kind] ?? "unset") as TaskLevel;
    const isCreate = !props.editing || props.type === "habit" || (props.type === "task" && !props.task);
    const showGroupCycleHint = isCreate && kind === "priority";
    return <div
      className={`df-level-selector df-level-${kind === "priority" ? "importance" : kind}`}
      role="group"
      aria-label={kind === "priority" ? (props.lang === "zh" ? "优先级" : "Priority") : kind === "importance" ? (props.lang === "zh" ? "重要程度" : "Importance") : (props.lang === "zh" ? "紧急程度" : "Urgency")}
      data-shortcut-tip={showGroupCycleHint ? (props.lang === "zh" ? "循环切换优先级" : "Cycle priority") : undefined}
      data-shortcut-keys={showGroupCycleHint ? "P" : undefined}
      data-shortcut-badge-side={showGroupCycleHint ? "corner-tr" : undefined}
    >
      {options.map((option) => {
        const keyHint = !isCreate && (kind === "priority" || (kind === "importance" && props.type === "project"))
          ? (option.value === "high" ? "1" : option.value === "medium" ? "2" : option.value === "low" ? "3" : "0")
          : undefined;
        return <button
          key={`${kind}-${option.value}`}
          type="button"
          className={`df-level-option df-level-${option.value}`}
          data-selected={selectedValue === option.value ? "true" : "false"}
          data-shortcut-tip={keyHint ? `${props.lang === "zh" ? "优先级" : "Priority"} · ${props.lang === "zh" ? option.zh : option.en}` : undefined}
          data-shortcut-keys={keyHint}
          data-shortcut-badge-side={keyHint ? "top" : undefined}
          aria-pressed={selectedValue === option.value}
          onClick={() => commitTaskMeta(kind, option.value)}
          title={keyHint ? undefined : (props.lang === "zh" ? option.zh : option.en)}
          style={{ "--option-color": levelColors[option.value] } as React.CSSProperties}
        >
          {kind !== "urgency"
            ? option.value === "unset"
              ? <svg viewBox="0 0 24 24" className="df-level-icon" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"/><line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              : <svg viewBox="0 0 24 24" className="df-level-icon" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill="currentColor"/><line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
            : <span className={`df-urgency-mark${option.value === "unset" ? " df-urgency-dash" : ""}`}>{option.value === "high" ? "!!!" : option.value === "medium" ? "!!" : option.value === "low" ? "!" : "—"}</span>}
        </button>;
      })}
    </div>;
  }
  const dueLabel = props.lang === "zh" ? "截止日期" : "Due date";
  const editDueDate = (onChange: (date: string) => void) => <EditorDate outlined clearable shortcutKey="D" label={dueLabel} value={f.dueDate} today={props.today} weekStartsOn={props.weekStartsOn} lang={props.lang} emptyLabel={props.lang === "zh" ? "未设置" : "Not set"} onChange={onChange} />;
  const selectProject = <button ref={projectTriggerRef} type="button" className={`df-detail-pill-trevor ${projectPickerOpen ? "active" : ""}`} data-shortcut-tip={t(props.lang, "drawer.assignProject")} data-shortcut-keys="#" data-shortcut-badge-side="corner-tr" onClick={toggleProjectPicker} aria-expanded={projectPickerOpen}>
    <span className="df-detail-project-dot" style={{ background: projectColorInk(selectedProject?.color || "#888") }} />
    <span className="df-detail-project-name"># {selectedProjectTitle}</span>
    <UiChevronDownIcon size={12} />
  </button>;
  const selectDuration = (minutes: number, label: string) => <button ref={durationTriggerRef} type="button" className={`df-detail-pill-trevor ${durationPickerOpen ? "active" : ""}`} data-shortcut-tip={label} data-shortcut-keys="[ / ]" data-shortcut-badge-side="corner-tr" onClick={toggleDurationPicker} aria-label={`${label} · ${formatMinutes(minutes)}`} aria-expanded={durationPickerOpen}>
    <UiTimerIcon size={14} /><span>{formatMinutes(minutes)}</span><UiChevronDownIcon size={12} />
  </button>;
  function chooseProject(projectId: string) {
    set("projectId", projectId);
    if (props.editing && props.type === "task" && props.task) props.onTaskUpdate(props.task.id, { projectId: projectId || undefined });
    setProjectPickerOpen(false);
  }
  const projectPopover = (allowCreate: boolean) => projectPickerOpen && createPortal(
          <div className="df-detail-popover-layer" onMouseDown={() => setProjectPickerOpen(false)}>
            <section ref={detailPopoverRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={t(props.lang, "drawer.assignProject")} className="df-detail-floating-popover project" style={detailPopoverPosition} onMouseDown={(event) => event.stopPropagation()}>
              <header><strong>{t(props.lang, "drawer.assignProject")}</strong><span>{selectedProjectTitle}</span></header>
              <div className="df-drawer-project-list ui-divided-list">
                <button type="button" className="df-project-option-unassigned" aria-pressed={!selectedProject} onClick={() => chooseProject("")}>
                  <span className="df-project-choice-label">{t(props.lang, "drawer.unassigned")}</span>
                  <kbd className="df-popover-keycap" aria-hidden="true">0</kbd>
                </button>
                {visibleProjects.map((project, index) => <ProjectChoice key={project.id} project={project} selected={selectedProject === project} shortcutKey={index < 9 ? String(index + 1) : undefined} onChoose={() => chooseProject(project.id)} onColorChange={(color) => props.onProjectColorChange(project.id, color)} />)}
                {allowCreate && <ProjectCreateRow lang={props.lang} value={newProjectTitle} onValueChange={setNewProjectTitle} onCreate={createAndSelectProject} />}
              </div>
            </section>
          </div>,
          document.getElementById("df-portal-target") || document.body,
        );
  const durationPopover = (value: number) => durationPickerOpen && createPortal(<div className="df-detail-popover-layer" onMouseDown={() => setDurationPickerOpen(false)}>
            <section ref={detailPopoverRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={t(props.lang, "drawer.duration")} className="df-detail-floating-popover duration" style={detailPopoverPosition} onMouseDown={(event) => event.stopPropagation()}>
              <header><strong>{t(props.lang, "drawer.duration")}</strong><span>{formatMinutes(value)}</span></header>
              <div className="df-detail-duration-options">
                {DURATION_OPTIONS.map((minutes, index) => (
                  <button
                    key={minutes}
                    type="button"
                    className={value === minutes ? "active" : ""}
                    onClick={() => {
                      setDurationMinutes(minutes);
                      setDurationPickerOpen(false);
                    }}
                  >
                    <span>{formatMinutes(minutes)}</span>
                    {index < 9 && <kbd className="df-popover-keycap" aria-hidden="true">{index + 1}</kbd>}
                  </button>
                ))}
              </div>
            </section>
          </div>,
          document.getElementById("df-portal-target") || document.body,
        );
  const projectMetadata = () => <section className="df-editor-metadata">
    <div className="df-editor-project-fields">
      <div className="df-detail-meta-setting">
        <span>{zh ? "重要程度" : "Importance"}</span>
        {taskLevelSelector("importance", importanceOptions)}
      </div>
      {editDueDate((date) => set("dueDate", date))}
    </div>
    {props.project && props.onProjectUpdate && <label className="df-detail-meta-setting">
      <span>{zh ? "项目状态" : "Project status"}</span>
      <select className="ui-input" value={projectDisplayedPhase(props.project)}
        onChange={event => {
          const phase = event.currentTarget.value;
          const project = props.project!;
          if (phase === "done") props.onCompleteProject(project.id);
          else if (validProjectPhase(phase)) props.onProjectUpdate!(project.id, { phase, completed: false });
        }}>
        <option value="not-started">{zh ? "待开始" : "Not started"}</option>
        <option value="active">{zh ? "进行中" : "In progress"}</option>
        <option value="paused">{zh ? "暂停" : "Paused"}</option>
        <option value="done">{zh ? "完成" : "Done"}</option>
      </select>
    </label>}
    <div className="df-detail-meta-setting">
      <span>{t(props.lang, "form.color")}</span>
      <SettingColorInput ariaLabel={zh ? "项目颜色" : "Project color"} value={f.projectColor || props.project?.color || DEFAULT_PROJECT_COLOR} onChange={(color) => set("projectColor", color)} />
    </div>
  </section>;
  const typeName = (type: AddType) => type === "habit" ? (zh ? "习惯" : "Habit") : t(props.lang, `form.${type}`);
  const createLabel = (type: AddType) => props.editing
    ? (zh ? `转换为${typeName(type)}` : `Convert to ${typeName(type)}`)
    : (zh ? `创建${typeName(type)}` : `Create ${typeName(type).toLowerCase()}`);
  const isCreateView = !props.editing || props.type === "habit" || (props.type === "task" && !props.task);
  const isTaskDetailView = Boolean(props.editing && props.type === "task" && props.task && !props.compactSummary);
  const isProjectDetailView = Boolean(props.editing && props.type === "project");
  const isTaskScheduled = (() => {
    if (!props.task) return false;
    const activeRec = props.editingRecordId ? (props.task.timelineRecords || []).find((r) => r.id === props.editingRecordId) : null;
    const activeOcc = props.editingOccurrence || (activeRec ? { taskId: props.task.id, scheduledDate: activeRec.scheduledDate, scheduledStart: activeRec.scheduledStart } : null);
    return activeRec
      ? Boolean(activeRec.scheduledDate)
      : Boolean(props.task.scheduledDate || activeOcc || (props.task.timelineRecords || []).some((record) => record.executionStatus === "scheduled") || isRecurringScheduledTask(props.task));
  })();
  const priorityOrder: TaskLevel[] = ["unset", "high", "medium", "low"];
  const stepDrawerDuration = (delta: number) => {
    const currentMinutes = Math.round((f.estimatedHours || 0.5) * 60);
    const nextMinutes = Math.max(SLOT_MINUTES, Math.min(480, currentMinutes + delta));
    setDurationMinutes(nextMinutes);
  };
  shortcutHandlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (props.compactSummary && props.editing && props.type === "task" && props.task) return;
    if (document.querySelector(".ui-shortcut-modal, .df-command-palette, .df-dialog")) return;
    const hasPrimary = event.ctrlKey || event.metaKey;
    if (hasPrimary && event.key === "Enter" && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (isCreateView) {
        if (f.title.trim()) { recordShortcutKeyUsed("drawer-save"); props.onSave(convertEditingEntity); }
      } else if (isProjectDetailView) {
        recordShortcutKeyUsed("drawer-save");
        props.onSave(convertEditingEntity);
      } else if (isTaskDetailView) {
        recordShortcutKeyUsed("drawer-save");
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        props.onClose();
      }
      return;
    }
    const activePopover = projectPickerOpen || durationPickerOpen
      ? detailPopoverRef.current
      : (quickActionMenu === "reschedule" || incompleteMenuOpen)
        ? drawerRef.current?.querySelector<HTMLElement>(".df-detail-incomplete-options")
        : null;
    if (activePopover && !hasPrimary && !event.altKey) {
      const targetEl = event.target instanceof HTMLElement ? event.target : null;
      const inField = Boolean(targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA" || targetEl.tagName === "SELECT"));
      if (!inField) {
        const selector = projectPickerOpen
          ? ".df-drawer-project-list > button, .df-project-choice > button:first-child"
          : durationPickerOpen
            ? ".df-detail-duration-options > button"
            : 'button[role="menuitem"]';
        const items = Array.from(activePopover.querySelectorAll<HTMLButtonElement>(selector)).filter((btn) => !btn.disabled);
        const navKey = normalizeShortcutKey(event);
        const lowerNav = navKey.length === 1 ? navKey.toLowerCase() : navKey;
        const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(event.code || "");
        const digit = !event.shiftKey ? (digitMatch ? digitMatch[1] : (/^[0-9]$/.test(navKey) ? navKey : null)) : null;
        if (digit !== null) {
          const n = Number(digit);
          if (projectPickerOpen) {
            if (n === 0) {
              event.preventDefault();
              chooseProject("");
              return;
            }
            const picked = visibleProjects[n - 1];
            if (picked) {
              event.preventDefault();
              chooseProject(picked.id);
              return;
            }
          } else if (durationPickerOpen && n >= 1) {
            const minutes = DURATION_OPTIONS[n - 1];
            if (minutes !== undefined) {
              event.preventDefault();
              setDurationMinutes(minutes);
              setDurationPickerOpen(false);
              return;
            }
          } else if ((quickActionMenu === "reschedule" || incompleteMenuOpen) && n >= 1) {
            const pickedBtn = items[n - 1];
            if (pickedBtn) {
              event.preventDefault();
              pickedBtn.click();
              return;
            }
          }
        }
        const isNext = event.key === "ArrowDown" || lowerNav === "j" || (durationPickerOpen && event.key === "ArrowRight");
        const isPrev = event.key === "ArrowUp" || lowerNav === "k" || (durationPickerOpen && event.key === "ArrowLeft");
        if (items.length && (isNext || isPrev || event.key === "Home" || event.key === "End")) {
          event.preventDefault();
          const cur = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : cur === -1
                ? (isNext ? 0 : items.length - 1)
                : (cur + (isNext ? 1 : -1) + items.length) % items.length;
          items[next]?.focus({ preventScroll: true });
          items[next]?.scrollIntoView?.({ block: "nearest" });
          return;
        }
      }
      return;
    }
    if (hasPrimary || event.altKey || isTypingContext(event.target)) return;
    if (projectPickerOpen || durationPickerOpen || quickActionMenu || incompleteMenuOpen || rescheduleOpen || recurrenceOpen) return;
    const key = normalizeShortcutKey(event);
    const lower = key.length === 1 ? key.toLowerCase() : key;
    if (isTaskDetailView && props.task) {
      const task = props.task;
      if (lower === "x" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("task-complete");
        props.onToggleDone();
      } else if (["1", "2", "3", "0"].includes(key) && !event.shiftKey) {
        event.preventDefault();
        const map: Record<string, TaskLevel> = { "1": "high", "2": "medium", "3": "low", "0": "unset" };
        recordShortcutKeyUsed("drawer-priority-direct");
        commitTaskMeta("priority", map[key]);
      } else if (lower === "p" && !event.shiftKey) {
        event.preventDefault();
        const cur = (f.priority ?? "unset") as TaskLevel;
        const next = priorityOrder[(priorityOrder.indexOf(cur) + 1) % priorityOrder.length];
        recordShortcutKeyUsed("task-priority");
        commitTaskMeta("priority", next);
      } else if (key === "#" || (lower === "l" && !event.shiftKey)) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-project");
        toggleProjectPicker();
      } else if (lower === "d" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-due");
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-date-trigger="true"]')?.click();
      } else if (key === "D" && event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("task-duplicate");
        props.onCopy();
      } else if (key === "[" || key === "]") {
        event.preventDefault();
        recordShortcutKeyUsed(key === "]" ? "task-duration-inc" : "task-duration-dec");
        stepDrawerDuration(key === "]" ? SLOT_MINUTES : -SLOT_MINUTES);
      } else if (lower === "s" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("task-schedule");
        setQuickActionMenu("reschedule");
        window.requestAnimationFrame?.(() => {
          drawerRef.current?.querySelector<HTMLButtonElement>(".df-detail-incomplete-options button")?.focus();
        });
      } else if (lower === "u" && !event.shiftKey && isTaskScheduled) {
        event.preventDefault();
        recordShortcutKeyUsed("task-unschedule");
        const activeRec = props.editingRecordId ? (task.timelineRecords || []).find((r) => r.id === props.editingRecordId) : null;
        const activeOcc = props.editingOccurrence || (activeRec ? { taskId: task.id, scheduledDate: activeRec.scheduledDate, scheduledStart: activeRec.scheduledStart } : null);
        if (isRecurringScheduledTask(task) && activeOcc) {
          props.onOccurrenceOutcome((current) => cancelOccurrence(current, task.id, activeOcc, workspaceNow().toISOString()), true);
        } else {
          props.onTaskUpdate(task.id, { scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, timelineRecords: (task.timelineRecords || []).filter((record) => record.executionStatus !== "scheduled") });
        }
      } else if (lower === "f" && !event.shiftKey && props.onToggleTimer) {
        event.preventDefault();
        recordShortcutKeyUsed("task-focus-timer");
        props.onToggleTimer(task.id);
      } else if (lower === "a" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-subtask");
        void addSubtask();
      } else if (key === "A" && event.shiftKey && props.aiEnabled && !props.subtaskAiLoading) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-ai-subtask");
        props.onGenerateSubtasks(task.id);
      } else if (lower === "r" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-repeat");
        const baseRec = task.recurrence || {
          mode: "scheduled" as const,
          frequency: "weekly" as RecurrenceFrequency,
          startDate: props.editingOccurrence?.scheduledDate || task.dueDate || props.today,
          startTime: props.editingOccurrence?.scheduledStart || task.scheduledStart || "09:00",
          durationMinutes: Math.max(Math.round((f.estimatedHours || 0.5) * 60), 30),
        };
        setQuickActionMenu(null);
        setRecurrenceDraft({ ...baseRec, mode: "scheduled" });
        setRecurrenceOpen(true);
      } else if (lower === "e" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-notes");
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-notes-trigger="true"]')?.click();
      } else if (key === "Delete" || key === "Backspace") {
        const removeBtn = drawerRef.current?.querySelector<HTMLButtonElement>(".df-detail-remove");
        if (removeBtn) {
          event.preventDefault();
          recordShortcutKeyUsed("task-delete");
          removeBtn.focus();
          removeBtn.click();
        }
      }
      return;
    }
    if (isCreateView) {
      if (["1", "2", "3"].includes(key) && !event.shiftKey) {
        const targetType: AddType = key === "1" ? "task" : key === "2" ? "project" : "habit";
        if (targetType === "habit" && !props.habitsEnabled) return;
        event.preventDefault();
        keepCreateChooserFocus.current = true;
        setProjectPickerOpen(false);
        setDurationPickerOpen(false);
        setNewProjectTitle("");
        props.setType(targetType);
      } else if ((key === "#" || lower === "l") && props.type !== "project") {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-project");
        toggleProjectPicker();
      } else if (lower === "d" && (props.type === "task" || props.type === "project")) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-due");
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-date-trigger="true"]')?.click();
      } else if ((key === "[" || key === "]") && props.type !== "project") {
        event.preventDefault();
        stepDrawerDuration(key === "]" ? SLOT_MINUTES : -SLOT_MINUTES);
      } else if (lower === "p" && props.type === "task") {
        event.preventDefault();
        const cur = (f.priority ?? "unset") as TaskLevel;
        const next = priorityOrder[(priorityOrder.indexOf(cur) + 1) % priorityOrder.length];
        commitTaskMeta("priority", next);
      } else if (lower === "e" && !event.shiftKey) {
        event.preventDefault();
        recordShortcutKeyUsed("drawer-notes");
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-notes-trigger="true"]')?.click();
      }
      return;
    }
    if (isProjectDetailView) {
      if (["1", "2", "3", "0"].includes(key) && !event.shiftKey) {
        event.preventDefault();
        const map: Record<string, TaskLevel> = { "1": "high", "2": "medium", "3": "low", "0": "unset" };
        commitTaskMeta("importance", map[key]);
      } else if (lower === "d" && !event.shiftKey) {
        event.preventDefault();
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-date-trigger="true"]')?.click();
      } else if (lower === "e" && !event.shiftKey) {
        event.preventDefault();
        drawerRef.current?.querySelector<HTMLButtonElement>('[data-editor-notes-trigger="true"]')?.click();
      } else if (lower === "a" && !event.shiftKey) {
        const input = drawerRef.current?.querySelector<HTMLInputElement>('.df-project-tasks-add input, input[type="text"]');
        if (input) { event.preventDefault(); input.focus(); }
      } else if (key === "Delete" || key === "Backspace") {
        const removeBtn = drawerRef.current?.querySelector<HTMLButtonElement>(".df-detail-remove");
        if (removeBtn) { event.preventDefault(); removeBtn.focus(); removeBtn.click(); }
      }
    }
  };
  if (!props.editing || props.type === "habit" || (props.type === "task" && !props.task)) {
    const type = props.type;
    const isTask = type === "task";
    const isProject = type === "project";
    const titlePlaceholder = isTask ? (zh ? "任务名称" : "Task name") : isProject ? (zh ? "项目名称" : "Project name") : (zh ? "习惯名称" : "Habit name");
    const estimatedMinutes = Math.max(Math.round((f.estimatedHours || 0.5) * 60), SLOT_MINUTES);
    const duration = f.dueTime && f.endTime && isTask ? Math.max(clockTimeSpanMinutes(f.dueTime, f.endTime), SLOT_MINUTES) : estimatedMinutes;
    const setStartTime = (startTime: string) => props.setForm((current) => ({
      ...current, dueTime: startTime,
      scheduledDate: current.scheduledDate || props.today,
      endTime: startTime ? addMinutes(startTime, Math.max(Math.round((current.estimatedHours || 0.5) * 60), SLOT_MINUTES)) : "",
    }));
    const setEndTime = (endTime: string) => props.setForm((current) => ({
      ...current, endTime,
      durationTouched: true,
      estimatedHours: current.dueTime && endTime ? Math.max(clockTimeSpanMinutes(current.dueTime, endTime), SLOT_MINUTES) / 60 : current.estimatedHours,
    }));
    const crossesMidnight = Boolean(f.dueTime && f.endTime && timeToMinutes(f.endTime) <= timeToMinutes(f.dueTime));
    return (
      <aside ref={drawerRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={createLabel(type)} className="df-drawer df-task-detail df-entity-editor df-create-editor" onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" label={t(props.lang, "form.close")} data-shortcut-tip={t(props.lang, "form.close")} data-shortcut-keys="Esc" data-shortcut-badge-side="left" onClick={props.onClose} />
        <SegmentedControl className="df-segment df-detail-type-segment"
          label={zh ? "选择添加类型" : "Choose what to add"} value={type}
          items={(["task", "project", "habit"] as const).map((value, idx) => {
            const Icon = CREATE_TYPE_ICONS[value];
            return { value, label: typeName(value), tooltip: typeName(value), shortcut: String(idx + 1), icon: <Icon size={14} />, disabled: value === "habit" && !props.habitsEnabled };
          })}
          onChange={option => {
            keepCreateChooserFocus.current = true;
            setProjectPickerOpen(false);
            setDurationPickerOpen(false);
            setNewProjectTitle("");
            props.setType(option);
          }} />
        <section className="df-detail-hero-trevor">
          <EditorTitle key={type} label={titlePlaceholder} autoFocus={!keepCreateChooserFocus.current} value={f.title} onChange={(event) => set("title", event.target.value)} onKeyDown={(event) => {
            if (!isTask && event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              props.onSave(convertEditingEntity);
            }
          }} />
        </section>
        {isProject ? projectMetadata() : <section className="df-editor-metadata">
          <div className="df-detail-tag-row df-editor-task-fields">
            {selectProject}
            {isTask && editDueDate((date) => set("dueDate", date))}
            {selectDuration(duration, isTask ? t(props.lang, "form.estimatedTime") : (zh ? "每次时长" : "Duration per session"))}
          </div>
          {isTask && <div className="df-detail-importance-row" role="group" aria-label={zh ? "任务标记" : "Task flags"}>{taskLevelSelector("priority", importanceOptions)}</div>}
        </section>}
        {isTask && !props.editing && <section className="df-detail-time-range" aria-label={zh ? "安排日期与起止时间" : "Schedule date and time"}>
          <label><span>{zh ? "安排日期" : "Schedule date"}</span><input type="date" value={f.scheduledDate || props.today} onChange={(event) => set("scheduledDate", event.target.value)} /></label>
          <label><span>{t(props.lang, "drawer.startTime")}</span><input type="time" step={SLOT_MINUTES * 60} value={f.dueTime} onChange={(event) => setStartTime(event.target.value)} /></label>
          <span className="df-detail-time-arrow" aria-hidden="true">→</span>
          <label><span>{t(props.lang, "drawer.endTime")}{crossesMidnight && <small className="df-detail-next-day-badge"> · {zh ? "次日" : "Next day"}</small>}</span><input type="time" step={SLOT_MINUTES * 60} value={f.endTime} disabled={!f.dueTime} onChange={(event) => setEndTime(event.target.value)} /></label>
        </section>}
        {!isProject && projectPopover(isTask)}
        {!isProject && durationPopover(duration)}
        <EditorNotes key={type} lang={props.lang} shortcutKey="E" value={f.details} onChange={(notes) => set("details", notes)} />
        <EditorActionRow className="df-create-editor-actions">
          <Button className="df-editor-action" variant="primary" disabled={!f.title.trim()} data-shortcut-tip={createLabel(type)} data-shortcut-keys="Ctrl/Cmd+Enter" data-shortcut-badge-side="corner-tr" onClick={() => props.onSave(convertEditingEntity)}><UiPlusIcon size={14} />{createLabel(type)}</Button>
        </EditorActionRow>
      </aside>
    );
  }
  if (props.editing && props.type === "task" && props.task) {
    const activeRecord = props.editingRecordId
      ? (props.task.timelineRecords || []).find((r) => r.id === props.editingRecordId)
      : null;
    const activeOccurrence = props.editingOccurrence || (activeRecord ? {
      taskId: props.task.id,
      scheduledDate: activeRecord.scheduledDate,
      scheduledStart: activeRecord.scheduledStart,
    } : null);
    const scheduledRecord = props.task.timelineRecords?.find((record) => record.executionStatus === "scheduled");
    const timelineRecord = activeRecord || scheduledRecord || props.task.timelineRecords?.at(-1);
    const scheduleRecord = activeRecord || (!props.editingOccurrence ? scheduledRecord : undefined);
    const legacySchedule = !props.task.executionStatus || props.task.executionStatus === "scheduled" || props.task.completed;
    const scheduleDate = scheduleRecord?.scheduledDate || props.editingOccurrence?.scheduledDate || (legacySchedule ? props.task.scheduledDate : undefined);
    const scheduleStart = scheduleRecord ? scheduleRecord.scheduledStart
      : props.editingOccurrence?.scheduledStart || (legacySchedule ? props.task.scheduledStart : undefined);
    let scheduleRange: TaskScheduleRange | undefined;
    const clockTime = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (scheduleDate && scheduleStart && validIsoDate(scheduleDate) && clockTime.test(scheduleStart)) {
      const fallbackDuration = props.task.recurrence?.durationMinutes || taskDuration(props.task);
      const legacyDuration = props.task.scheduledEnd && !props.editingOccurrence && clockTime.test(props.task.scheduledEnd)
        ? clockTimeSpanMinutes(scheduleStart, props.task.scheduledEnd) : fallbackDuration;
      const end = (scheduleRecord?.scheduledEnd && normalizeTimelineRecord(scheduleRecord))
        || calculateTimelineRecordEnd(scheduleDate, scheduleStart, legacyDuration);
      const endDate = end.scheduledEndDate || scheduleDate;
      if (validIsoDate(endDate) && clockTime.test(end.scheduledEnd)) {
        scheduleRange = { date: scheduleDate, start: scheduleStart, endDate, end: end.scheduledEnd };
      }
    }
    const timelineLocation = timelineRecord
      ? { date: timelineRecord.scheduledDate, startTime: timelineRecord.scheduledStart, taskId: timelineRecord.id }
      : activeOccurrence
        ? { date: activeOccurrence.scheduledDate, startTime: activeOccurrence.scheduledStart, taskId: buildRecurrenceOccurrenceId(props.task.id, activeOccurrence.scheduledDate, activeOccurrence.scheduledStart) }
        : props.task.scheduledDate && props.task.scheduledStart
          ? { date: props.task.scheduledDate, startTime: props.task.scheduledStart, taskId: props.task.id }
          : null;
    const isCandidate = props.task.plannedForDate === props.today && getExecutionLane(props.task) === "candidate" && !activeRecord && !(props.task.timelineRecords || []).some((r) => r.executionStatus === "scheduled");
    const isScheduled = activeRecord
      ? Boolean(activeRecord.scheduledDate)
      : Boolean(props.task.scheduledDate || activeOccurrence || (props.task.timelineRecords || []).some((record) => record.executionStatus === "scheduled") || isRecurringScheduledTask(props.task));
    const recordStatus = activeRecord?.executionStatus;
    const recurrenceText = recurrenceLabel(props.task.recurrence);
    const showUncomplete = (
      props.task.completed ||
      (isScheduled && recordStatus !== "returned_unfinished")
    );
    function chooseIncompleteOutcome(outcome: "unfinished-return" | "unfinished-stay" | "skipped-return" | "skipped-stay") {
      if (!props.task) return;
      const showInPlanning = outcome === "unfinished-return" || outcome === "skipped-return";
      const wasDone = outcome === "skipped-return" || outcome === "skipped-stay";
      const executionStatus = wasDone ? "skipped" : showInPlanning ? "returned_unfinished" : "scheduled";
      const taskPatch: Partial<Task> = {
        completed: false,
        plannedForDate: showInPlanning ? props.today : undefined,
        executionLane: showInPlanning ? "candidate" : undefined,
      };
      setIncompleteMenuOpen(false);
      if (props.editingOccurrence) {
        const { id } = props.task;
        const occurrence = props.editingOccurrence;
        props.onOccurrenceOutcome(current => applyRecurringOccurrenceOutcome(current, id, occurrence, outcome, props.today, workspaceNow().toISOString()));
        return;
      }
      if (props.editingRecordId && props.data && props.saveData) {
        const now = workspaceNow().toISOString();
        const incompleteData = setTaskCompletion(props.data, props.editingRecordId, false, now);
        return props.saveData({
          ...incompleteData,
          tasks: incompleteData.tasks.map((task) => task.id === props.task!.id
            ? {
                ...task,
                ...taskPatch,
                executionStatus: undefined,
                timelineRecords: (task.timelineRecords || []).map((record) => record.id === props.editingRecordId
                  ? { ...record, executionStatus }
                  : record),
                updatedAt: now,
              }
            : task),
        });
      }
      return props.onTaskUpdate(props.task.id, { ...taskPatch, executionStatus });
    }
    const statusText = props.task.completed
      ? t(props.lang, "drawer.completed")
      : recordStatus === "returned_unfinished"
        ? t(props.lang, "drawer.unfinishedReturned")
        : isScheduled
          ? t(props.lang, "drawer.scheduledOnTimeline")
          : isCandidate
            ? t(props.lang, "drawer.candidateStatus")
            : t(props.lang, "drawer.unscheduled");
    const fixedRecurrence = props.task.recurrence || {
      mode: "scheduled" as const,
      frequency: "weekly" as RecurrenceFrequency,
      startDate: activeOccurrence?.scheduledDate || props.task.dueDate || props.today,
      startTime: activeOccurrence?.scheduledStart || props.task.scheduledStart || "09:00",
      durationMinutes: Math.max(Math.round((f.estimatedHours || 0.5) * 60), 30),
    };
    const recurrenceEditor = recurrenceDraft || fixedRecurrence;
    const setCandidateReschedule = (date: string, explicitStartTime?: string) => {
      const taskId = props.task!.id;
      const occurrence = props.editingOccurrence || undefined;
      const result = props.onQuickReschedule(taskId, date, activeRecord?.id, occurrence, (duration, record) => {
        const sourceDate = occurrence?.scheduledDate || record!.scheduledDate;
        const start = explicitStartTime || occurrence?.scheduledStart || record!.scheduledStart;
        const end = calculateTimelineRecordEnd(sourceDate, start, duration);
        const nextEnd = calculateTimelineRecordEnd(date, start, duration);
        return props.onEditSchedule(taskId,
          { date: sourceDate, start, endDate: end.scheduledEndDate || sourceDate, end: end.scheduledEnd },
          { date, start, endDate: nextEnd.scheduledEndDate || date, end: nextEnd.scheduledEnd },
          duration, record?.id, occurrence);
      }, explicitStartTime);
      setQuickActionMenu(null);
      if (result?.error) {
        setRescheduleDate(result.suggestedDate || date);
        setRescheduleTime(result.suggestedStartTime || scheduleStart || "09:00");
        setRescheduleError(result.error);
        setRescheduleOpen(true);
        return;
      }
      setRescheduleError("");
      setRescheduleOpen(false);
    };
    const quickRescheduleOptions = [
      ...(!isScheduled || scheduleDate !== props.today ? [{ date: props.today, zh: "今天", en: "Today" }] : []),
      { date: addDays(props.today, 1), zh: "明天", en: "Tomorrow" },
      { date: addDays(props.today, 2), zh: "后天", en: "In 2 days" },
      { date: addDays(props.today, 3), zh: "3 天后", en: "In 3 days" },
      { date: addDays(props.today, 7), zh: "下周", en: "Next week" },
      { date: addDays(props.today, 30), zh: "下个月", en: "Next month" },
    ];
    const removeConfirmLabel = zh ? "确认删除" : "Confirm";
    if (props.compactSummary) {
      return (
        <>
          {dialog.host}
          <Suspense fallback={null}><MobileTaskSummary engagementEnabled={props.engagementEnabled} lang={props.lang} task={props.task} form={f} setForm={props.setForm} projects={props.projects} record={activeRecord} occurrence={activeOccurrence} scheduleRange={scheduleRange} today={props.today} onClose={props.onClose} onDelete={props.onDelete} removeConfirmLabel={removeConfirmLabel} onMore={showMore} onIncomplete={() => chooseIncompleteOutcome("unfinished-return")} onUpdate={props.onTaskUpdate} onActionSuccess={props.onCompactActionSuccess} /></Suspense>
        </>
      );
    }
    return (
      <>
      {dialog.host}
      <aside ref={drawerRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={f.title || t(props.lang, "drawer.titlePlaceholder")} className={`df-drawer df-task-detail df-entity-editor${summaryExpanded.current ? " is-expanded-from-summary" : ""}`} style={{ "--mobile-sheet-start-inset": summaryExpanded.current } as CSSProperties} onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" type="button" label={t(props.lang, "form.close")} data-shortcut-tip={t(props.lang, "form.close")} data-shortcut-keys="Esc" data-shortcut-badge-side="left" onClick={props.onClose} />
        {/* ── Hero title area ── */}
        <section className="df-detail-hero-trevor">
          <EditorTitle label={t(props.lang, "drawer.titlePlaceholder")} value={f.title} onChange={(event) => set("title", event.target.value)} />
          {scheduleRange && <Suspense fallback={null}><TaskDetailSchedule range={scheduleRange} today={props.today} weekStartsOn={props.weekStartsOn} lang={props.lang}
            countdown={!props.task.completed && (!scheduleRecord || scheduleRecord.executionStatus === "scheduled")}
            onSave={(source, next, duration) => props.onEditSchedule(props.task!.id, source, next, duration, scheduleRecord?.id, props.editingOccurrence || undefined)} /></Suspense>}
        </section>

        <section className="df-editor-metadata">
          <div className="df-detail-tag-row df-editor-task-fields">
          {selectProject}
          {editDueDate((dueDate) => { set("dueDate", dueDate); props.onTaskUpdate(props.task!.id, { dueDate, dueDateSource: dueDate ? "manual" : undefined }); })}
          {isScheduled && !scheduleRange && selectDuration(Math.round((f.estimatedHours || 0.5) * 60), t(props.lang, "form.estimatedTime"))}
          {recurrenceText ? <span className="df-detail-pill-trevor">↻ {recurrenceText}</span> : null}
          </div>
        <div className="df-detail-importance-row" role="group" aria-label={props.lang === "zh" ? "任务标记" : "Task flags"}>
          {taskLevelSelector("priority", importanceOptions)}
          {props.engagementEnabled && <Suspense fallback={null}><EngagementRating task={props.task} record={activeRecord} lang={props.lang} onUpdate={props.onTaskUpdate} /></Suspense>}
        </div>
        </section>

        <EditorActionRow className="df-editor-action-row--equal">
          <button className={`df-detail-pill-trevor action ${props.task.completed || recordStatus === "completed" ? "green" : ""}`} data-shortcut-tip={t(props.lang, "drawer.complete")} data-shortcut-keys="X" data-shortcut-badge-side="corner-tr" onClick={props.onToggleDone}>
            <UiCheckIcon size={13} />
            <span>{t(props.lang, "drawer.complete")}</span>
          </button>
          {!isScheduled && selectDuration(Math.round((f.estimatedHours || 0.5) * 60), t(props.lang, "form.estimatedTime"))}
          {isScheduled && showUncomplete && <div className={`df-detail-incomplete-menu${incompleteMenuOpen ? " open" : ""}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIncompleteMenuOpen(false); }}>
            <button ref={incompleteTriggerRef} type="button" className="df-detail-pill-trevor action df-detail-incomplete-trigger" aria-haspopup="menu" aria-expanded={incompleteMenuOpen} onClick={() => setIncompleteMenuOpen((open) => !open)}>
              <UiCircleXIcon size={13} />
              <span>{t(props.lang, "drawer.unfinished")}</span>
              <UiChevronRightIcon className="df-detail-incomplete-chevron" size={12} />
            </button>
            {incompleteMenuOpen && <div className="df-detail-incomplete-options" role="menu" aria-label={props.lang === "zh" ? "未完成处理方式" : "Incomplete options"}>
              {INCOMPLETE_OUTCOMES.map((outcome, index) => {
                const OutcomeIcon = INCOMPLETE_OUTCOME_ICONS[index];
                return <button key={outcome} type="button" role="menuitem" onClick={() => chooseIncompleteOutcome(outcome)}><OutcomeIcon size={15} /><span>{INCOMPLETE_LABELS[props.lang === "zh" ? "zh" : "en"][index]}</span>{index < 9 && <kbd className="df-popover-keycap" aria-hidden="true">{index + 1}</kbd>}</button>;
              })}
            </div>}
          </div>}
          <ActionDisclosure label={props.lang === "zh" ? "更多" : "More"}>
            {timelineLocation && <Button onClick={() => props.onLocateTimeline(timelineLocation.date, timelineLocation.startTime, timelineLocation.taskId)}><UiLocateIcon size={15} /><span>{props.lang === "zh" ? `跳转到时间轴 · ${timelineLocation.date} ${timelineLocation.startTime}` : `Go to timeline · ${timelineLocation.date} ${timelineLocation.startTime}`}</span></Button>}
            {props.onLocateTree && !props.task.completed && props.task.workflowStatus !== "done" && <Button onClick={() => props.onLocateTree?.(props.task!)}><UiListTreeIcon size={15} /><span>{props.lang === "zh" ? "在 Tree 中查看任务" : "Go to task in Tree"}</span></Button>}
            <Button onClick={() => { setQuickActionMenu(null); setRecurrenceDraft({ ...fixedRecurrence, mode: "scheduled" }); setRecurrenceOpen(true); }}><UiRepeatIcon size={15} /><span>{t(props.lang, "drawer.setRepeat")}</span></Button>
            <Button onClick={props.onCopy}><UiCopyIcon size={15} /><span>{t(props.lang, "drawer.duplicate")}</span></Button>
            {!isScheduled && showUncomplete && INCOMPLETE_OUTCOMES.map((outcome, index) => {
              const OutcomeIcon = INCOMPLETE_OUTCOME_ICONS[index];
              return <Button key={outcome} onClick={() => chooseIncompleteOutcome(outcome)}><OutcomeIcon size={15} /><span>{INCOMPLETE_LABELS[zh ? "zh" : "en"][index]}</span></Button>;
            })}
            <EditorConversion targets={["project", "habit"]} lang={props.lang} onConvert={props.setType} />
          </ActionDisclosure>
        </EditorActionRow>

        <section className={isScheduled ? "df-detail-schedule-row df-detail-schedule-actions df-editor-action-row--equal" : "df-detail-schedule-row df-detail-schedule-actions df-editor-action-row--equal df-detail-schedule-actions--unscheduled"}>
          <div className={`df-detail-incomplete-menu${quickActionMenu === "reschedule" ? " open" : ""}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setQuickActionMenu(null); }}>
            <button ref={rescheduleTriggerRef} type="button" className="df-detail-pill-trevor action df-detail-incomplete-trigger" aria-haspopup="menu" aria-expanded={quickActionMenu === "reschedule"} data-shortcut-tip={isScheduled ? t(props.lang, "drawer.quickReschedule") : zh ? "安排至" : "Schedule to"} data-shortcut-keys="S" data-shortcut-badge-side="corner-tr" onClick={() => setQuickActionMenu((open) => open === "reschedule" ? null : "reschedule")}>
              <UiClockIcon size={13} />
              <span>{isScheduled ? t(props.lang, "drawer.quickReschedule") : zh ? "安排至" : "Schedule to"}</span>
              <UiChevronRightIcon className="df-detail-incomplete-chevron" size={12} />
            </button>
            {quickActionMenu === "reschedule" && <div className="df-detail-incomplete-options" role="menu" aria-label={isScheduled ? (props.lang === "zh" ? "快速改期选项" : "Quick reschedule options") : (props.lang === "zh" ? "快速安排选项" : "Quick schedule options")}>
              {quickRescheduleOptions.map((option, index) => <button key={option.date} type="button" role="menuitem" onClick={() => setCandidateReschedule(option.date)}><UiCalendarClockIcon size={15} /><span>{props.lang === "zh" ? option.zh : option.en}</span>{index < 9 && <kbd className="df-popover-keycap" aria-hidden="true">{index + 1}</kbd>}</button>)}
              <button type="button" role="menuitem" onClick={() => { setQuickActionMenu(null); setRescheduleDate(scheduleDate || props.task!.plannedForDate || props.today); setRescheduleTime(scheduleStart || "09:00"); setRescheduleError(""); setRescheduleOpen(true); }}><UiCalendarDaysIcon size={15} /><span>{props.lang === "zh" ? "选择日期与时间…" : "Choose date & time…"}</span>{quickRescheduleOptions.length < 9 && <kbd className="df-popover-keycap" aria-hidden="true">{quickRescheduleOptions.length + 1}</kbd>}</button>
            </div>}
          </div>
          {isScheduled && <button className="df-detail-pill-trevor action" data-shortcut-tip={t(props.lang, "drawer.cancelSchedule")} data-shortcut-keys="U" data-shortcut-badge-side="corner-tr" onClick={() => {
              if (isRecurringScheduledTask(props.task!) && activeOccurrence) {
                const id = props.task!.id;
                props.onOccurrenceOutcome(current => cancelOccurrence(current, id, activeOccurrence, workspaceNow().toISOString()), true);
                return;
              }
              props.onTaskUpdate(props.task!.id, { scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, timelineRecords: (props.task!.timelineRecords || []).filter((record) => record.executionStatus !== "scheduled") });
            }}>
              <UiCalendarXIcon size={13} />
              <span>{t(props.lang, "drawer.cancelSchedule")}</span>
          </button>}
          <EditorRemove key={props.task.id} shortcutKey="Delete" confirmLabel={removeConfirmLabel} onClick={props.onDelete}>{t(props.lang, "drawer.remove")}</EditorRemove>
        </section>

        {rescheduleOpen && (
          <section className="df-detail-project-pick df-reschedule-editor">
            <label><span>{isScheduled ? (zh ? "改期至" : "Reschedule to") : (zh ? "安排日期" : "Schedule date")}</span><input type="date" value={rescheduleDate} onChange={(event) => { setRescheduleDate(event.target.value); setRescheduleError(""); }} /></label>
            <label><span>{zh ? "开始时间" : "Start time"}</span><input type="time" step={SLOT_MINUTES * 60} value={rescheduleTime} onChange={(event) => { setRescheduleTime(event.target.value); setRescheduleError(""); }} /></label>
            {rescheduleError && <p role="alert" style={{ color: "var(--danger-ink, #B34F47)", fontSize: 12, margin: "4px 0" }}>{rescheduleError}</p>}
            <div className="df-recurrence-editor-actions">
              <button type="button" className="primary" onClick={() => setCandidateReschedule(rescheduleDate || props.today, rescheduleTime || "09:00")}>{isScheduled ? (zh ? "确认改期" : "Confirm reschedule") : (zh ? "确认安排" : "Confirm schedule")}</button>
              <button type="button" onClick={() => { setRescheduleOpen(false); setRescheduleError(""); }}>{zh ? "取消" : "Cancel"}</button>
            </div>
          </section>
        )}

        {projectPopover(true)}
        {durationPopover(Math.round((f.estimatedHours || 0.5) * 60))}

        {/* ── Dropdown: Recurrence Form ── */}
        {recurrenceOpen && (
          <section className="df-detail-project-pick df-recurrence-editor">
            <div className="df-repeat-form">
              <label><span>{t(props.lang, "drawer.startDate")}</span><input type="date" value={recurrenceEditor.startDate || props.today} onChange={(event) => setRecurrenceDraft((current) => ({ ...(current || recurrenceEditor), startDate: event.target.value }))} /></label>
              <label><span>{t(props.lang, "drawer.startTime")}</span><input type="time" value={recurrenceEditor.startTime || "09:00"} onChange={(event) => setRecurrenceDraft((current) => ({ ...(current || recurrenceEditor), startTime: event.target.value }))} /></label>
              <label><span>{t(props.lang, "drawer.frequency")}</span><select value={recurrenceEditor.frequency} onChange={(event) => setRecurrenceDraft((current) => ({ ...(current || recurrenceEditor), frequency: event.target.value as RecurrenceFrequency }))}>{recurrenceOptions(props.lang).filter((option) => option.value !== "none").map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <label><span>{props.lang === "zh" ? "时长" : "Duration"}</span><select value={recurrenceEditor.durationMinutes || Math.max(Math.round((f.estimatedHours || 0.5) * 60), 30)} onChange={(event) => setRecurrenceDraft((current) => ({ ...(current || recurrenceEditor), durationMinutes: Number(event.target.value) }))}>{DURATION_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{formatMinutes(minutes)}</option>)}</select></label>
            </div>
            <p className="df-repeat-hint">
              {zh
                ? `从开始日期起按需持续生成，无自动结束日期；可随时点击「停止重复」保留历史记录。${recurrenceEditor.frequency === "weekdays" ? "（工作日为周一至周五）" : recurrenceEditor.frequency === "weekends" ? "（周末为周六与周日）" : recurrenceEditor.frequency === "monthly" || recurrenceEditor.frequency === "quarterly" ? "（短月自动对齐至月末）" : ""}`
                : `Repeats continuously on visible dates from the start date until stopped (completed records are preserved).${recurrenceEditor.frequency === "weekdays" ? " (Weekdays = Mon–Fri)" : recurrenceEditor.frequency === "weekends" ? " (Weekends = Sat–Sun)" : recurrenceEditor.frequency === "monthly" || recurrenceEditor.frequency === "quarterly" ? " (Clamps to month-end in shorter months)" : ""}`}
            </p>
            <div className="df-recurrence-editor-actions">
              <button type="button" className="primary" onClick={() => { props.onSaveRecurrence(props.task!.id, { ...recurrenceEditor, mode: "scheduled" }); setRecurrenceOpen(false); setRecurrenceDraft(null); }}>{props.lang === "zh" ? "确认" : "Confirm"}</button>
              {props.task.recurrence && props.task.recurrence.frequency !== "none" && (
                <button type="button" onClick={() => {
                  if (!cancelAllConfirm) { setCancelAllConfirm(true); return; }
                  props.onCancelAllRecurrence(props.task!.id, props.today);
                  setRecurrenceOpen(false);
                  setRecurrenceDraft(null);
                  setCancelAllConfirm(false);
                }}>{cancelAllConfirm ? (zh ? "确认停止" : "Confirm stop") : (zh ? "停止重复" : "Stop repeating")}</button>
              )}
              <button type="button" onClick={() => { setRecurrenceOpen(false); setRecurrenceDraft(null); setCancelAllConfirm(false); }}>{props.lang === "zh" ? "取消" : "Cancel"}</button>
            </div>
          </section>
        )}

        {/* ── Sub-tasks ── */}
        <section className="df-detail-subtasks-new">
          <div className="df-detail-section-head">
            <h3>{t(props.lang, "drawer.subtasks")}</h3>
            <div className="df-detail-subtask-tools">
              {props.aiEnabled && <IconButton
                className={`ui-icon-button--borderless df-detail-ai-subtasks${props.subtaskAiLoading ? " loading" : ""}`}
                icon={<UiSparklesIcon size={15} />}
                title={undefined}
                label={props.lang === "zh" ? `使用 AI 拆解“${props.task.title}”` : `Break down “${props.task.title}” with AI`}
                data-shortcut-tip={props.lang === "zh" ? "AI 自动拆解" : "Break down with AI"}
                data-shortcut-keys="Shift+A"
                data-shortcut-badge-side="left"
                aria-busy={props.subtaskAiLoading}
                disabled={props.subtaskAiLoading}
                onClick={() => props.onGenerateSubtasks(props.task!.id)}
              />}
              <IconButton className="ui-icon-button--borderless" icon={<UiPlusIcon size={15} />} label={t(props.lang, "drawer.addSubtask")} data-shortcut-tip={t(props.lang, "drawer.addSubtask")} data-shortcut-keys="A" data-shortcut-badge-side="top" onClick={() => void addSubtask()} />
            </div>
          </div>
          {props.splitReview && <Suspense fallback={null}>
            <SplitReview key={JSON.stringify([props.splitReview.owner, props.splitReview.workspaceId, props.task.id])}
              {...props.splitReview} taskId={props.task.id} zh={zh} />
          </Suspense>}
          <div className="df-subtask-list-new ui-divided-list">
            {renderSubtaskRows(props.task.subtasks || [])}
          </div>
        </section>

        <EditorNotes key={props.task.id} lang={props.lang} shortcutKey="E" value={f.details} onChange={(notes) => set("details", notes)}
          onCommit={(notes) => props.onTaskUpdate(props.task!.id, { notes })} />
      </aside>
      </>
    );
  }
  if (props.editing && props.type === "project") {
    const project = props.project;
    const unsavedProject = project && (f.title !== project.title || f.details !== project.notes
      || f.dueDate !== (project.dueDate || "") || f.category !== project.category
      || f.projectColor !== (project.color || categories[project.category].color)
      || f.importance !== (project.importance ?? null));
    const cannotOpenMetrics = Boolean(unsavedProject || (props.projectProgress && dirtyBlockId === props.projectProgress.id));
    return (
      <aside ref={drawerRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={f.title || (zh ? "项目详情" : "Project details")} className="df-drawer df-task-detail df-project-detail df-entity-editor" onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" label={t(props.lang, "form.close")} data-shortcut-tip={t(props.lang, "form.close")} data-shortcut-keys="Esc" data-shortcut-badge-side="left" onClick={props.onClose} />
        <section className="df-detail-hero-trevor">
          <EditorTitle label={props.lang === "zh" ? "项目名称" : "Project name"} readOnly={!props.project && Boolean(props.projectProgress)} autoFocus value={f.title} onChange={(event) => set("title", event.target.value)} />
        </section>
        {(props.project || !props.projectProgress) && projectMetadata()}
        {(props.project || !props.projectProgress) && <EditorActionRow className="df-editor-action-row--equal">
          <Button className="df-editor-action" variant="primary" data-shortcut-tip={props.project ? t(props.lang, "drawer.save") : createLabel("project")} data-shortcut-keys="Ctrl/Cmd+Enter" data-shortcut-badge-side="corner-tr" onClick={() => props.onSave(convertEditingEntity)}><UiCheckIcon size={14} />{props.project ? t(props.lang, "drawer.save") : createLabel("project")}</Button>
          {props.project && <EditorRemove key={props.project.id} shortcutKey="Delete" confirmLabel={zh ? "确认删除" : "Confirm"} onClick={props.onDelete}>{props.projectProgress ? (zh ? "移除项目" : "Remove project") : t(props.lang, "drawer.remove")}</EditorRemove>}
          <ActionDisclosure label={props.lang === "zh" ? "更多" : "More"}>
            {props.project && !props.project.completed && <Button variant="ghost" onClick={() => props.onCompleteProject(props.project!.id)}><UiCheckIcon size={15} /><span>{zh ? "完成项目" : "Complete project"}</span></Button>}
            {props.project && props.onProjectArchive && <Button variant="ghost" onClick={() => props.onProjectArchive!(props.project!.id, !props.project!.archivedAt)}>
              {props.project.archivedAt ? (zh ? "恢复项目" : "Restore project") : (zh ? "归档项目" : "Archive project")}
            </Button>}
            {props.project && props.onProjectUpdate && (props.project.links?.length ?? 0) < PROJECT_LINK_LIMIT && <Button variant="ghost" onClick={() => setEditingProjectLinkId(props.project!.id)}>
              {zh ? "添加链接" : "Add link"}
            </Button>}
            <EditorConversion targets={["task", "habit"]} lang={props.lang} onConvert={props.setType} />
          </ActionDisclosure>
        </EditorActionRow>}
        {props.projectProgress && <ProjectProgressFields key={`progress:${props.projectProgress.id}`} block={props.projectProgress} lang={props.lang}
          onSave={block => props.onSaveProjectProgress?.(block)} onDelete={() => props.onDeleteProjectProgress?.(props.projectProgress!.id)} onDirty={updateDirtyBlock} />}
        {props.project && <ProjectEditorTasks key={`tasks:${props.project.id}`} project={props.project} projects={props.projects} lang={props.lang}
          tasks={(props.data?.tasks || []).filter(task => task.projectId === props.project!.id)}
          onToggle={id => props.onToggleProjectTask?.(id)}
          onMove={(id, projectId) => props.onTaskUpdate(id, { projectId: projectId || undefined })}
          onPin={props.onProjectUpdate ? id => props.onProjectUpdate!(props.project!.id, { nextTaskId: id || undefined }) : undefined}
          onOpenTask={props.onOpenProjectTask}
          onAdd={title => props.onAddProjectTask?.(props.project!.id, title)} />}
        {project && props.onOpenProjectMetrics && <Button variant="text"
          disabled={cannotOpenMetrics}
          title={cannotOpenMetrics ? (zh ? "先保存项目和时间块的更改" : "Save project and time-block changes first") : undefined}
          onClick={() => props.onOpenProjectMetrics!(project.id)}>{zh ? "查看项目统计" : "View project metrics"}</Button>}
        {props.project && props.onProjectUpdate && ((props.project.links?.length ?? 0) > 0 || editingProjectLinkId === props.project.id) && <ProjectEditorLinks key={`links:${props.project.id}`} project={props.project} lang={props.lang}
          editing={editingProjectLinkId === props.project.id} onCloseEditor={() => setEditingProjectLinkId("")}
          onChange={links => props.onProjectUpdate!(props.project!.id, { links })} />}
        {(props.project || !props.projectProgress) && <EditorNotes key={`notes:${props.project?.id || "none"}`} lang={props.lang} shortcutKey="E" value={f.details} onChange={(notes) => set("details", notes)} />}
      </aside>
    );
  }
  return null;
}
