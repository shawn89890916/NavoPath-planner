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
import { useSheetViewport } from "./useSheetViewport";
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

export default function EditDrawer(props: {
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
  type: AddType; setType: (type: AddType) => void; form: FormState; setForm: React.Dispatch<React.SetStateAction<FormState>>; projects: Project[]; editing: boolean; task?: Task; project?: Project; habit?: Habit; today: string; onClose: () => void; onSave: (convert?: typeof convertEditingEntity) => void; onDelete: () => void; onCopy: () => void; onTaskUpdate: (taskId: string, patch: Partial<Task>) => Promise<void> | undefined; onQuickReschedule: (taskId: string, date: string, recordId?: string, occurrence?: EditingOccurrence, moveRecurring?: (duration: number, record?: TimelineRecord) => string | undefined) => void; onLocateTimeline: (date: string, startTime: string, taskId: string) => void; onLocateTree?: (task: Task) => void; onProjectColorChange: (projectId: string, color: string) => void; onCompleteProject: (projectId: string) => void; onToggleDone: () => void; onCreateProject: (title: string) => string;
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
  const [quickActionMenu, setQuickActionMenu] = useState<"reschedule" | null>(null);
  const [incompleteMenuOpen, setIncompleteMenuOpen] = useState(false);
  const incompleteMenuHoverTimer = useRef<number | null>(null);
  const quickRescheduleHoverTimer = useRef<number | null>(null);
  const [cancelAllConfirm, setCancelAllConfirm] = useState(false);
  const f = props.form;
  const set = (key: keyof FormState, value: FormState[keyof FormState]) => props.setForm((current) => ({ ...current, [key]: value }));
  const zh = props.lang === "zh";
  const selectedProject = props.projects.find((project) => String(project.id) === String(f.projectId));
  const selectedProjectTitle = selectedProject?.title || (zh ? "未归属" : "Unassigned");
  useEffect(() => {
    if (!props.editing || !props.task?.id || props.compactSummary) return;
    const timer = window.setTimeout(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLTextAreaElement>(".df-drawer .df-detail-title-trevor")?.focus({ preventScroll: true });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [props.editing, props.task?.id, props.compactSummary]);
  useEffect(() => {
    setRecurrenceOpen(!!props.menuRepeat);
    setRecurrenceDraft(null);
    setRescheduleOpen(false);
    setQuickActionMenu(null);
    setIncompleteMenuOpen(false);
    if (incompleteMenuHoverTimer.current !== null) window.clearTimeout(incompleteMenuHoverTimer.current);
    if (quickRescheduleHoverTimer.current !== null) window.clearTimeout(quickRescheduleHoverTimer.current);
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
      <div className={`df-subtask-tree-item ui-divided-list${depth > 0 ? " nested" : ""}${aiGenerated ? " ai-generated" : ""}`} key={subtask.id} style={{ "--subtask-depth": depth, "--subtask-reveal-index": index } as CSSProperties}>
        <div className={`df-subtask-row-new${done ? " completed" : ""}`}>
          <TaskCheckbox lang={props.lang} checked={done} tone={done ? "done" : "muted"} className={`df-subtask-check${done ? " done" : ""}`} ariaLabel={done ? (props.lang === "zh" ? "标记为未完成" : "Mark incomplete") : (props.lang === "zh" ? "标记为完成" : "Mark complete")} onClick={() => updateSubtask(subtask.id, { completed: !done })}>
            {done ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6l3 3 5-6" /></svg> : null}
          </TaskCheckbox>
          <input className="df-subtask-title-input" value={subtask.title} aria-label={props.lang === "zh" ? "子任务名称" : "Subtask title"} onChange={(event) => updateSubtask(subtask.id, { title: event.target.value })} />
          <button
            type="button"
            className="df-subtask-add-child"
            title={props.lang === "zh" ? "添加下一级子任务" : "Add nested subtask"}
            aria-label={props.lang === "zh" ? `在 ${subtask.title} 下添加子任务` : `Add a subtask under ${subtask.title}`}
            onClick={() => void addSubtask(subtask.id)}
          >
            <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 2v8M2 6h8" /></svg>
          </button>
        </div>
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
    return <div className={`df-level-selector df-level-${kind === "priority" ? "importance" : kind}`} role="group" aria-label={kind === "priority" ? (props.lang === "zh" ? "优先级" : "Priority") : kind === "importance" ? (props.lang === "zh" ? "重要程度" : "Importance") : (props.lang === "zh" ? "紧急程度" : "Urgency")}>
      {options.map((option) => <button
        key={`${kind}-${option.value}`}
        type="button"
        className={`df-level-option df-level-${option.value}`}
        data-selected={selectedValue === option.value ? "true" : "false"}
        aria-pressed={selectedValue === option.value}
        onClick={() => commitTaskMeta(kind, option.value)}
        title={props.lang === "zh" ? option.zh : option.en}
        style={{ "--option-color": levelColors[option.value] } as React.CSSProperties}
      >
        {kind !== "urgency"
          ? option.value === "unset"
            ? <svg viewBox="0 0 24 24" className="df-level-icon" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"/><line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
            : <svg viewBox="0 0 24 24" className="df-level-icon" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill="currentColor"/><line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
          : <span className={`df-urgency-mark${option.value === "unset" ? " df-urgency-dash" : ""}`}>{option.value === "high" ? "!!!" : option.value === "medium" ? "!!" : option.value === "low" ? "!" : "—"}</span>}
      </button>)}
    </div>;
  }
  const dueLabel = props.lang === "zh" ? "截止日期" : "Due date";
  const editDueDate = (onChange: (date: string) => void) => <EditorDate outlined clearable label={dueLabel} value={f.dueDate} today={props.today} weekStartsOn={props.weekStartsOn} lang={props.lang} emptyLabel={props.lang === "zh" ? "未设置" : "Not set"} onChange={onChange} />;
  const selectProject = <button ref={projectTriggerRef} type="button" className={`df-detail-pill-trevor ${projectPickerOpen ? "active" : ""}`} onClick={toggleProjectPicker} title={selectedProjectTitle} aria-expanded={projectPickerOpen}>
    <span className="df-detail-project-dot" style={{ background: projectColorInk(selectedProject?.color || "#888") }} />
    <span className="df-detail-project-name"># {selectedProjectTitle}</span>
    <UiChevronDownIcon size={12} />
  </button>;
  const selectDuration = (minutes: number, label: string) => <button ref={durationTriggerRef} type="button" className={`df-detail-pill-trevor ${durationPickerOpen ? "active" : ""}`} onClick={toggleDurationPicker} aria-label={`${label} · ${formatMinutes(minutes)}`} aria-expanded={durationPickerOpen}>
    <UiTimerIcon size={14} /><span>{formatMinutes(minutes)}</span><UiChevronDownIcon size={12} />
  </button>;
  function chooseProject(projectId: string) {
    set("projectId", projectId);
    if (props.editing && props.type === "task" && props.task) props.onTaskUpdate(props.task.id, { projectId: projectId || undefined });
    setProjectPickerOpen(false);
  }
  const projectPopover = (allowCreate: boolean) => projectPickerOpen && createPortal(
          <div className="df-detail-popover-layer" onMouseDown={() => setProjectPickerOpen(false)}>
            <section ref={detailPopoverRef} className="df-detail-floating-popover project" style={detailPopoverPosition} onMouseDown={(event) => event.stopPropagation()}>
              <header><strong>{t(props.lang, "drawer.assignProject")}</strong><span>{selectedProjectTitle}</span></header>
              <div className="df-drawer-project-list ui-divided-list">
                <button onClick={() => chooseProject("")}>{t(props.lang, "drawer.unassigned")}</button>
                {props.projects.filter((project) => !(props.editing && props.project && props.type !== "project" && project.id === props.project.id)).map((project) => <ProjectChoice key={project.id} project={project} selected={selectedProject === project} onChoose={() => chooseProject(project.id)} onColorChange={(color) => props.onProjectColorChange(project.id, color)} />)}
                {allowCreate && <ProjectCreateRow lang={props.lang} value={newProjectTitle} onValueChange={setNewProjectTitle} onCreate={createAndSelectProject} />}
              </div>
            </section>
          </div>,
          document.getElementById("df-portal-target") || document.body,
        );
  const durationPopover = (value: number) => durationPickerOpen && createPortal(<div className="df-detail-popover-layer" onMouseDown={() => setDurationPickerOpen(false)}>
            <section ref={detailPopoverRef} className="df-detail-floating-popover duration" style={detailPopoverPosition} onMouseDown={(event) => event.stopPropagation()}>
              <header><strong>{t(props.lang, "drawer.duration")}</strong><span>{formatMinutes(value)}</span></header>
              <div className="df-detail-duration-options">
                {DURATION_OPTIONS.map((minutes) => (
                  <button
                    key={minutes}
                    className={value === minutes ? "active" : ""}
                    onClick={() => {
                      setDurationMinutes(minutes);
                      setDurationPickerOpen(false);
                    }}
                  >
                    {formatMinutes(minutes)}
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
  if (!props.editing || props.type === "habit" || (props.type === "task" && !props.task)) {
    const type = props.type;
    const isTask = type === "task";
    const isProject = type === "project";
    const titlePlaceholder = isTask ? (zh ? "任务名称" : "Task name") : isProject ? (zh ? "项目名称" : "Project name") : (zh ? "习惯名称" : "Habit name");
    const estimatedMinutes = Math.max(Math.round((f.estimatedHours || 0.5) * 60), SLOT_MINUTES);
    const duration = f.dueTime && f.endTime && isTask ? Math.max(clockTimeSpanMinutes(f.dueTime, f.endTime), SLOT_MINUTES) : estimatedMinutes;
    const setStartTime = (startTime: string) => props.setForm((current) => ({
      ...current, dueTime: startTime,
      endTime: startTime ? addMinutes(startTime, Math.max(Math.round((current.estimatedHours || 0.5) * 60), SLOT_MINUTES)) : "",
    }));
    const setEndTime = (endTime: string) => props.setForm((current) => ({
      ...current, endTime,
      estimatedHours: current.dueTime && endTime ? Math.max(clockTimeSpanMinutes(current.dueTime, endTime), SLOT_MINUTES) / 60 : current.estimatedHours,
    }));
    return (
      <aside ref={drawerRef} className="df-drawer df-task-detail df-entity-editor df-create-editor" onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" label={t(props.lang, "form.close")} onClick={props.onClose} />
        <SegmentedControl className="df-segment df-detail-type-segment"
          label={zh ? "选择添加类型" : "Choose what to add"} value={type}
          items={(["task", "project", "habit"] as const).map(value => {
            const Icon = CREATE_TYPE_ICONS[value];
            return { value, label: typeName(value), icon: <Icon size={14} />, disabled: value === "habit" && !props.habitsEnabled };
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
        {isTask && !props.editing && <section className="df-detail-time-range" aria-label={zh ? "起止时间" : "Start and end time"}>
          <label><span>{t(props.lang, "drawer.startTime")}</span><input type="time" step={SLOT_MINUTES * 60} value={f.dueTime} onChange={(event) => setStartTime(event.target.value)} /></label>
          <span className="df-detail-time-arrow" aria-hidden="true">→</span>
          <label><span>{t(props.lang, "drawer.endTime")}</span><input type="time" step={SLOT_MINUTES * 60} value={f.endTime} disabled={!f.dueTime} onChange={(event) => setEndTime(event.target.value)} /></label>
        </section>}
        {!isProject && projectPopover(isTask)}
        {!isProject && durationPopover(duration)}
        <EditorNotes key={type} lang={props.lang} value={f.details} onChange={(notes) => set("details", notes)} />
        <EditorActionRow className="df-create-editor-actions">
          <Button className="df-editor-action" variant="primary" disabled={!f.title.trim()} onClick={() => props.onSave(convertEditingEntity)}><UiPlusIcon size={14} />{createLabel(type)}</Button>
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
    const setCandidateReschedule = (date: string) => {
      const taskId = props.task!.id;
      const occurrence = props.editingOccurrence || undefined;
      props.onQuickReschedule(taskId, date, activeRecord?.id, occurrence, (duration, record) => {
        const sourceDate = occurrence?.scheduledDate || record!.scheduledDate;
        const start = occurrence?.scheduledStart || record!.scheduledStart;
        const end = calculateTimelineRecordEnd(sourceDate, start, duration);
        const nextEnd = calculateTimelineRecordEnd(date, start, duration);
        return props.onEditSchedule(taskId,
          { date: sourceDate, start, endDate: end.scheduledEndDate || sourceDate, end: end.scheduledEnd },
          { date, start, endDate: nextEnd.scheduledEndDate || date, end: nextEnd.scheduledEnd },
          duration, record?.id, occurrence);
      });
      setRescheduleOpen(false);
      setQuickActionMenu(null);
    };
    const quickRescheduleOptions = [
      { date: addDays(props.today, 1), zh: "明天", en: "Tomorrow" },
      { date: addDays(props.today, 2), zh: "后天", en: "In 2 days" },
      { date: addDays(props.today, 3), zh: "3 天后", en: "In 3 days" },
      { date: addDays(props.today, 7), zh: "下周", en: "Next week" },
      { date: addDays(props.today, 30), zh: "下个月", en: "Next month" },
    ];
    const removeConfirmLabel = isScheduled ? (zh ? "确认删除" : "Confirm") : undefined;
    if (props.compactSummary) {
      return (
        <>
          {dialog.host}
          <Suspense fallback={null}><MobileTaskSummary engagementEnabled={props.engagementEnabled} lang={props.lang} task={props.task} form={f} setForm={props.setForm} projects={props.projects} record={activeRecord} occurrence={activeOccurrence} today={props.today} onClose={props.onClose} onDelete={props.onDelete} removeConfirmLabel={removeConfirmLabel} onMore={showMore} onIncomplete={() => chooseIncompleteOutcome("unfinished-return")} onUpdate={props.onTaskUpdate} onActionSuccess={props.onCompactActionSuccess} /></Suspense>
        </>
      );
    }
    return (
      <>
      {dialog.host}
      <aside ref={drawerRef} className={`df-drawer df-task-detail df-entity-editor${summaryExpanded.current ? " is-expanded-from-summary" : ""}`} style={{ "--mobile-sheet-start-inset": summaryExpanded.current } as CSSProperties} onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" type="button" label={t(props.lang, "form.close")} onClick={props.onClose} />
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
          <button className={`df-detail-pill-trevor action ${props.task.completed || recordStatus === "completed" ? "green" : ""}`} onClick={props.onToggleDone}>
            <UiCheckIcon size={13} />
            <span>{t(props.lang, "drawer.complete")}</span>
          </button>
          {!isScheduled && selectDuration(Math.round((f.estimatedHours || 0.5) * 60), t(props.lang, "form.estimatedTime"))}
          {isScheduled && showUncomplete && <div className={`df-detail-incomplete-menu${incompleteMenuOpen ? " open" : ""}`} onMouseEnter={() => {
            if (incompleteMenuHoverTimer.current !== null) window.clearTimeout(incompleteMenuHoverTimer.current);
            incompleteMenuHoverTimer.current = window.setTimeout(() => { setIncompleteMenuOpen(true); incompleteMenuHoverTimer.current = null; }, 100);
          }} onMouseLeave={() => {
            if (incompleteMenuHoverTimer.current !== null) window.clearTimeout(incompleteMenuHoverTimer.current);
            incompleteMenuHoverTimer.current = null;
            setIncompleteMenuOpen(false);
          }} onFocus={() => setIncompleteMenuOpen(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIncompleteMenuOpen(false); }} onKeyDown={(event) => { if (event.key === "Escape") { setIncompleteMenuOpen(false); event.currentTarget.querySelector("button")?.focus(); } }}>
            <button type="button" className="df-detail-pill-trevor action df-detail-incomplete-trigger" aria-haspopup="menu" aria-expanded={incompleteMenuOpen} onClick={() => {
              if (incompleteMenuHoverTimer.current !== null) window.clearTimeout(incompleteMenuHoverTimer.current);
              incompleteMenuHoverTimer.current = null;
              setIncompleteMenuOpen(true);
            }}>
              <UiCircleXIcon size={13} />
              <span>{t(props.lang, "drawer.unfinished")}</span>
              <UiChevronRightIcon className="df-detail-incomplete-chevron" size={12} />
            </button>
            {incompleteMenuOpen && <div className="df-detail-incomplete-options" role="menu" aria-label={props.lang === "zh" ? "未完成处理方式" : "Incomplete options"}>
              {INCOMPLETE_OUTCOMES.map((outcome, index) => {
                const OutcomeIcon = INCOMPLETE_OUTCOME_ICONS[index];
                return <button key={outcome} type="button" role="menuitem" onClick={() => chooseIncompleteOutcome(outcome)}><OutcomeIcon size={15} /><span>{INCOMPLETE_LABELS[props.lang === "zh" ? "zh" : "en"][index]}</span></button>;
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
          <div className={`df-detail-incomplete-menu${quickActionMenu === "reschedule" ? " open" : ""}`} onMouseEnter={() => {
            if (quickRescheduleHoverTimer.current !== null) window.clearTimeout(quickRescheduleHoverTimer.current);
            quickRescheduleHoverTimer.current = window.setTimeout(() => { setQuickActionMenu("reschedule"); quickRescheduleHoverTimer.current = null; }, 100);
          }} onMouseLeave={() => {
            if (quickRescheduleHoverTimer.current !== null) window.clearTimeout(quickRescheduleHoverTimer.current);
            quickRescheduleHoverTimer.current = null;
            setQuickActionMenu(null);
          }} onFocus={() => setQuickActionMenu("reschedule")} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setQuickActionMenu(null); }} onKeyDown={(event) => { if (event.key === "Escape") { setQuickActionMenu(null); event.currentTarget.querySelector("button")?.focus(); } }}>
            <button type="button" className="df-detail-pill-trevor action df-detail-incomplete-trigger" aria-haspopup="menu" aria-expanded={quickActionMenu === "reschedule"} onClick={() => {
              if (quickRescheduleHoverTimer.current !== null) window.clearTimeout(quickRescheduleHoverTimer.current);
              quickRescheduleHoverTimer.current = null;
              setQuickActionMenu((open) => open === "reschedule" ? null : "reschedule");
            }}>
              <UiClockIcon size={13} />
              <span>{isScheduled ? t(props.lang, "drawer.quickReschedule") : zh ? "安排至" : "Schedule to"}</span>
              <UiChevronRightIcon className="df-detail-incomplete-chevron" size={12} />
            </button>
            {quickActionMenu === "reschedule" && <div className="df-detail-incomplete-options" role="menu" aria-label={props.lang === "zh" ? "快速改期选项" : "Quick reschedule options"}>
              {quickRescheduleOptions.map((option) => <button key={option.date} type="button" role="menuitem" onClick={() => setCandidateReschedule(option.date)}><UiCalendarClockIcon size={15} /><span>{props.lang === "zh" ? option.zh : option.en}</span></button>)}
              <button type="button" role="menuitem" onClick={() => { setQuickActionMenu(null); setRescheduleDate(props.task!.plannedForDate || props.today); setRescheduleOpen(true); }}><UiCalendarDaysIcon size={15} /><span>{props.lang === "zh" ? "选择日期…" : "Choose a date…"}</span></button>
            </div>}
          </div>
          {isScheduled && <button className="df-detail-pill-trevor action" onClick={() => {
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
          <EditorRemove confirmLabel={removeConfirmLabel} onClick={props.onDelete}>{t(props.lang, "drawer.remove")}</EditorRemove>
        </section>

        {rescheduleOpen && (
          <section className="df-detail-project-pick df-reschedule-editor">
            <label><span>{props.lang === "zh" ? "改期至" : "Reschedule to"}</span><input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} /></label>
            <div className="df-recurrence-editor-actions">
              <button type="button" className="primary" onClick={() => setCandidateReschedule(rescheduleDate || props.today)}>{props.lang === "zh" ? "确认改期" : "Confirm"}</button>
              <button type="button" onClick={() => setRescheduleOpen(false)}>{props.lang === "zh" ? "取消" : "Cancel"}</button>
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
            <div className="df-recurrence-editor-actions">
              <button type="button" className="primary" onClick={() => { props.onSaveRecurrence(props.task!.id, { ...recurrenceEditor, mode: "scheduled" }); setRecurrenceOpen(false); setRecurrenceDraft(null); }}>{props.lang === "zh" ? "确认" : "Confirm"}</button>
              <button type="button" onClick={() => { setRecurrenceOpen(false); setRecurrenceDraft(null); }}>{props.lang === "zh" ? "取消" : "Cancel"}</button>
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
                title={props.lang === "zh" ? "AI 自动拆解" : "Break down with AI"}
                label={props.lang === "zh" ? `使用 AI 拆解“${props.task.title}”` : `Break down “${props.task.title}” with AI`}
                aria-busy={props.subtaskAiLoading}
                disabled={props.subtaskAiLoading}
                onClick={() => props.onGenerateSubtasks(props.task!.id)}
              />}
              <IconButton className="ui-icon-button--borderless" icon={<UiPlusIcon size={15} />} label={t(props.lang, "drawer.addSubtask")} onClick={() => void addSubtask()} />
            </div>
          </div>
          <div className="df-subtask-list-new ui-divided-list">
            {renderSubtaskRows(props.task.subtasks || [])}
          </div>
        </section>

        <EditorNotes key={props.task.id} lang={props.lang} value={f.details} onChange={(notes) => set("details", notes)}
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
      <aside ref={drawerRef} className="df-drawer df-task-detail df-project-detail df-entity-editor" onMouseDown={(event) => event.stopPropagation()}>
        <CloseButton className="df-detail-close" label={t(props.lang, "form.close")} onClick={props.onClose} />
        <section className="df-detail-hero-trevor">
          <EditorTitle label={props.lang === "zh" ? "项目名称" : "Project name"} readOnly={!props.project && Boolean(props.projectProgress)} autoFocus value={f.title} onChange={(event) => set("title", event.target.value)} />
        </section>
        {(props.project || !props.projectProgress) && projectMetadata()}
        {(props.project || !props.projectProgress) && <EditorActionRow className="df-editor-action-row--equal">
          <Button className="df-editor-action" variant="primary" onClick={() => props.onSave(convertEditingEntity)}><UiCheckIcon size={14} />{props.project ? t(props.lang, "drawer.save") : createLabel("project")}</Button>
          {props.project && <EditorRemove onClick={props.onDelete}>{props.projectProgress ? (zh ? "移除项目" : "Remove project") : t(props.lang, "drawer.remove")}</EditorRemove>}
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
        {props.projectProgress && <ProjectProgressFields key={props.projectProgress.id} block={props.projectProgress} lang={props.lang}
          onSave={block => props.onSaveProjectProgress?.(block)} onDelete={() => props.onDeleteProjectProgress?.(props.projectProgress!.id)} onDirty={updateDirtyBlock} />}
        {props.project && <ProjectEditorTasks key={props.project.id} project={props.project} projects={props.projects} lang={props.lang}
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
        {props.project && props.onProjectUpdate && ((props.project.links?.length ?? 0) > 0 || editingProjectLinkId === props.project.id) && <ProjectEditorLinks key={props.project.id} project={props.project} lang={props.lang}
          editing={editingProjectLinkId === props.project.id} onCloseEditor={() => setEditingProjectLinkId("")}
          onChange={links => props.onProjectUpdate!(props.project!.id, { links })} />}
        {(props.project || !props.projectProgress) && <EditorNotes key={props.project?.id} lang={props.lang} value={f.details} onChange={(notes) => set("details", notes)} />}
      </aside>
    );
  }
  return null;
}
