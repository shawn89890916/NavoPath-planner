import type { ReadingLibrary } from "./reading/model";
import { createDragProjection } from "./motion/dragProjection";
import { rememberDragLanding } from "./motion/layout";
import "./PlanningView.css";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MetricsHeaderSlot } from "./metrics/MetricsPanelShell";
import { UiChevronRightIcon } from "./components/UiIcons";
import { createPortal } from "react-dom";
import { useMenuBindings } from "./components/WorkspaceMenus";
import { UiMoreIcon } from "./components/UiIcons";
import { useTaskLayoutMotion } from "./motion/useTaskLayoutMotion";
import { PLANNING_MOTION_SELECTOR } from "./motion/layout";
import type { PlannerData, Project, Settings, Subtask, Task, WorkflowStatus } from "./types";
import { DEFAULT_TASK_PRIORITY } from "./utils/taskDefaults";
import { t, type Language } from "./i18n";
import { useInAppDialog } from "./InAppDialog";
import { hasActiveTaskSchedule } from "./utils/timelineRecords";
import { isPointInTriangle } from "./utils/triangle";
import { localIsoDate } from "./utils/localDate";
import { highlightTaskLocation } from "./utils/highlightTaskLocation";
import { projectColorInk } from "./utils/presentationColor";
import { buildTaskMetaBadges } from "./utils/taskMetaBadges";
import { autoScrollAtDragEdge } from "./utils/dragAutoScroll";
import { kanbanGroups, WORKFLOW_LABELS } from "./utils/productivity";
import { normalizeTaskCheckTone, normalizeWorkflowStatus, workflowStatusForPatch, type UiWorkflowStatus, type StateFilterValue } from "./utils/productivityModel";
import { findSubtaskInTree, addSubtaskToTree, countSubtasks, countDoneSubtasks, canMoveTreeNode, treeDropPosition } from "./utils/treeOrder";
import { TaskActions, TaskBlockContent, TaskBlockDuration, TaskCheckbox, TaskSubtaskShelf } from "./components/TaskBlock";
import { EmptyState } from "./components/EmptyState";
import { Button, IconButton } from "./components/UiPrimitives";
import { UiCalendarCheckIcon, UiCheckIcon, UiFilterIcon, UiFolderIcon } from "./components/UiIcons";
import { TaskDragLayer } from "./unifiedDrag";
import { bindHeldTouchScroll } from "./useUnifiedDrag";
import type { MetricCompletionFilter, MetricDisplayMetric, MetricGroupBy, MetricHabitMode, MetricRangePreset } from "./metrics/timeAllocation";
import type { MetricsQuery } from "./metrics/savedViews";
const MetricsFilterChoices=React.lazy(()=>import("./metrics/MetricsFilterChoices"));
const MetricsInsights=React.lazy(()=>import("./metrics/MetricsInsights").then(m=>({default:m.MetricsInsights})));
import type { NativePlanningViewMode } from "./extensions/types";
import type { V2TaskListView, V2TaskBoardGroup, V2TaskBoardView } from "./extensions/sdkV2";
import { CandidateSubtaskItem, CandidateTaskCard, categories, formatDuration, isEventDisplayTask } from "./WorkspacePresentation";

type TreeNodeKind = "project" | "task" | "subtask";
type TreeDragNode = { kind: TreeNodeKind; id: string };
type DropPosition = "before" | "inside" | "after";
type TreeDropTarget = TreeDragNode & { position: DropPosition; element: HTMLElement };

const nativeKanbanGroups: readonly V2TaskBoardGroup[] = [
  { id: "backlog", label: { zh: "任务", en: "Tasks" }, target: { kind: "workflow", completed: false } },
  { id: "done", label: { zh: "已完成", en: "Done" }, target: { kind: "workflow", completed: true } },
];
const nativeMatrixGroups: readonly V2TaskBoardGroup[] = [
  { id: "q1", label: { zh: "立即处理", en: "Focus now" }, target: { kind: "priority", important: true, urgent: true } },
  { id: "q2", label: { zh: "安排时间", en: "Plan" }, target: { kind: "priority", important: true, urgent: false } },
  { id: "q3", label: { zh: "尽快处理", en: "Handle soon" }, target: { kind: "priority", important: false, urgent: true } },
  { id: "q4", label: { zh: "稍后处理", en: "Later" }, target: { kind: "priority", important: false, urgent: false } },
];

const DEFAULT_PROJECT_COLOR = "var(--accent-active)";
const DRAG_START_THRESHOLD_PX = 5;
const SUPPRESS_CLICK_AFTER_DRAG_MS = 220;

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
}

function todayIso() {
  return localIsoDate();
}

function truncate(text: string, max: number) {
  if (!text || text.length <= max) return text;
  return `${text.slice(0, max)}...`;
}

function alphaColor(color: string, alpha: number) {
  color = color.trim() || DEFAULT_PROJECT_COLOR;
  const hex = color;
  if (/^#([0-9a-f]{3}){1,2}$/i.test(hex)) {
    const value = hex.slice(1);
    const full = value.length === 3
      ? value.split("").map((ch) => ch + ch).join("")
      : value;
    const r = Number.parseInt(full.slice(0, 2), 16);
    const g = Number.parseInt(full.slice(2, 4), 16);
    const b = Number.parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `color-mix(in srgb, ${color} ${alpha * 100}%, transparent)`;
}

function localDateTimeLabel(date: Date) {
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function localDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isIncompletePlanningSubtask(subtask: Subtask) {
  return !subtask.completed && !subtask.done;
}

function createProjectShell(title: string): Project {
  return {
    id: "__unassigned__",
    title,
    category: "project",
    notes: "",
    completed: false,
    color: "#7B8191",
    createdAt: "",
    updatedAt: "",
  };
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {open ? <path d="M4 6.5 8 10.5 12 6.5" /> : <path d="M6 4 10 8 6 12" />}
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}


interface TooltipState {
  text: string;
  x: number;
  y: number;
}

let tooltipTimer: ReturnType<typeof setTimeout> | null = null;

function useTooltip() {
  const [tip, setTip] = useState<TooltipState | null>(null);

  const showTip = useCallback((text: string, target: HTMLElement) => {
    if (tooltipTimer) clearTimeout(tooltipTimer);
    const rect = target.getBoundingClientRect();
    setTip({ text, x: rect.left + rect.width / 2, y: rect.top - 10 });
  }, []);

  const hideTip = useCallback(() => {
    tooltipTimer = setTimeout(() => setTip(null), 80);
  }, []);

  const tooltipEl = tip
    ? createPortal(
        <span className="df-tree-tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </span>,
        document.body,
      )
    : null;

  return { tooltipEl, showTip, hideTip };
}

function PlanningSubtaskNode(props: {
  demo?: boolean;
  lang: Language;
  subtask: Subtask;
  onToggle: (subtaskId: string) => void;
  onSchedule?: (subtaskId: string) => void;
  onRename: (subtaskId: string) => void;
  parent: Task;
  projects: Project[];
  today: string;
  confirm: ReturnType<typeof useInAppDialog>["confirm"];
  onDelete: (subtaskId: string) => void;
  onAddSubtask: (parentId: string) => void;
  onDragStart: (event: React.PointerEvent, subtaskId: string) => void;
  draggingSubtaskId?: string;
}) {
  const menus = useMenuBindings();
  return (
    <CandidateSubtaskItem
      subtask={props.subtask}
      lang={props.lang}
      planningTree
      draggingSubtaskId={props.draggingSubtaskId}
      onToggleSubtask={props.onToggle}
      onSubtaskDragStart={props.onDragStart}
      bindSubtask={
        props.demo
          ? undefined
          : (subtask) =>
              menus?.selectable("subtasks", subtask.id, (selected) => (b) => {
                const ids = selected.size >= 2 ? selected : new Set([subtask.id]);
                return b.buildSubtaskContextMenu({
                  lang: props.lang,
                  task: { ...props.parent, dueDate: subtask.dueDate || "" },
                  today: props.today,
                  projects: props.projects,
                  count: ids.size,
                  done: !!(subtask.completed || subtask.done),
                  canSchedule: !!props.onSchedule && !subtask.plannedTaskId,
                  scheduled: false,
                  run: async (command, value = "") => {
                    menus.clear();
                    if (command === "cancel") return;
                    if (command === "schedule") return props.onSchedule?.(subtask.id);
                    if (command === "rename") return props.onRename(subtask.id);
                    if (command === "addChild") return props.onAddSubtask(subtask.id);
                    if (command === "delete" && ids.size === 1) return props.onDelete(subtask.id);
                    if (
                      command === "delete" &&
                      !(await props.confirm(
                        props.lang === "zh" ? "删除所选子任务？" : "Delete selected subtasks?",
                      ))
                    )
                      return;
                    menus.editSubtasks((data) =>
                      b.prepareSubtasks(data, ids, command, value, new Date().toISOString(), props.lang),
                    );
                  },
                });
              })
      }
    />
  );
}
function PlanningCandidateCard({ task, lang, meta, actions, onToggle, children, ...props }:
  Omit<React.ComponentPropsWithoutRef<typeof CandidateTaskCard>, "row"> & {
    meta?: React.ReactNode;
    actions?: React.ReactNode;
    onToggle?: () => void;
  }) {
  const isEvent = isEventDisplayTask(task);
  const isProjectPreview = task.id.startsWith("project-preview:");
  const done = !isEvent && !isProjectPreview && normalizeWorkflowStatus(task) === "done";
  return <CandidateTaskCard {...props} menuTask={isProjectPreview ? undefined : task} menuScope="planning" task={task} lang={lang} checked={done} title={task.title} tabIndex={isEvent || isProjectPreview ? undefined : 0} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); event.currentTarget.click(); } }} row={<>
    {isProjectPreview ? <UiFolderIcon size={14} /> : isEvent ? <span className="df-task-block-check df-candidate-kind" aria-hidden="true" /> : <TaskCheckbox lang={lang} checked={done} tone={normalizeTaskCheckTone(task)} priority={task.priority}
      ariaLabel={t(lang || "en", done ? "planning.markIncomplete" : "planning.markComplete")}
      onClick={onToggle && ((event) => { event.stopPropagation(); onToggle(); })} />}
    <TaskBlockContent className="df-candidate-main" title={task.title}>{isEvent ? <span className="df-candidate-kind">EVENT</span> : meta}</TaskBlockContent>
    {!isEvent && <>
      {task.estimatedHours !== 0 && <TaskBlockDuration>{formatDuration(task.estimatedHours || 0.5)}</TaskBlockDuration>}
      {!isProjectPreview && actions}
    </>}
  </>}>{children}</CandidateTaskCard>;
}

function PlanningTaskNode(props: {
  demo?: boolean;
  lang: Language;
  task: Task;
  projectColor: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpen: () => void;
  onSchedule?: () => void;
  onToggleComplete: () => void;
  onToggleSubtask: (subtaskId: string) => void;
  subtaskContent?: React.ReactNode;
  dragging?: boolean;
}) {
  const menus=useMenuBindings();
  const hasSubtasks = (props.task.subtasks || []).some(isIncompletePlanningSubtask);
  const doneCount = countDoneSubtasks(props.task.subtasks);
  const totalCount = countSubtasks(props.task.subtasks);
  const metaBadges = buildTaskMetaBadges(props.task, props.lang);

  return (
      <div
        className="df-plan-task-node"
        data-node-id={props.task.id}
        data-node-type="task"
        aria-grabbed={props.dragging}
        style={{ "--project-color": projectColorInk(props.projectColor), "--task-project-color": projectColorInk(props.projectColor) } as React.CSSProperties}
      >
        <PlanningCandidateCard
          as="div"
          task={props.task}
          lang={props.lang}
          projectColor={props.projectColor}
          className="df-task-node-inner"
          dragState={props.dragging ? "source-placeholder" : undefined}
          dataAttrs={{ "planning-drag-card": props.task.id }}
          ariaGrabbed={props.dragging}
          onClick={props.onOpen}
          onToggle={props.onToggleComplete}
          meta={metaBadges.length > 0 && <span className="df-task-meta-badges" aria-label="Task status">
            {metaBadges.map((badge) => <span key={badge.key} className={badge.className}>{badge.label}</span>)}
          </span>}
          actions={<TaskActions className="df-task-node-actions">
            {props.demo && props.onSchedule && <IconButton className="df-tree-icon-button" icon={<UiCalendarCheckIcon size={16} />} label={props.lang === "zh" ? "安排" : "Schedule"} onClick={(event) => { event.stopPropagation(); props.onSchedule?.(); }} />}
            {!props.demo && menus && <IconButton className="df-tree-icon-button" label={t(props.lang,"planning.more")}
              icon={<UiMoreIcon size={16}/>} aria-haspopup="menu" onPointerDown={event => event.stopPropagation()}
              onClick={event => menus.task(props.task, "planning").onContextMenu(event)} />}
          </TaskActions>}
        >
          {hasSubtasks && <TaskSubtaskShelf
            label={props.lang === "zh" ? "子任务" : "Subtasks"}
            progress={`${doneCount}/${totalCount}`}
            expanded={!props.collapsed}
            expandLabel={t(props.lang, "planning.expandSubtasks")}
            collapseLabel={t(props.lang, "planning.collapseSubtasks")}
            onToggle={props.onToggleCollapse}
          />}
          {props.subtaskContent}
        </PlanningCandidateCard>
      </div>
  );
}

function PlanningProjectNode(props: {
  compact?: boolean;
  demo?: boolean;
  lang: Language;
  project: Project;
  taskCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpen: () => void;
  onAddTask: () => void;
  onComplete?: () => void;
  dragging?: boolean;
}) {
  const menus=useMenuBindings();
  const { tooltipEl, showTip, hideTip } = useTooltip();
  const titleRef = useRef<HTMLButtonElement>(null);
  const color = props.project.color || DEFAULT_PROJECT_COLOR;

  return (
    <>
      {tooltipEl}
      <div
        className={`df-plan-project-node ${props.collapsed ? "collapsed" : ""}${props.dragging ? " is-dragging-source" : ""}`}
        {...(!props.demo && menus?.project(props.project))}
        data-node-id={props.project.id}
        data-node-type="project"
        data-planning-drag-card={props.project.id}
        aria-grabbed={props.dragging}
        style={{
          "--project-color": projectColorInk(color),
          "--project-color-soft": alphaColor(projectColorInk(color), 0.16),
          "--project-color-border": alphaColor(projectColorInk(color), 0.34),
        } as React.CSSProperties}
      >
        <button type="button" data-project-title
          className="df-project-name"
          ref={titleRef}
          disabled={props.project.id === "__unassigned__"}
          onClick={props.onOpen}
          onMouseEnter={() => {
            if (titleRef.current && titleRef.current.scrollWidth > titleRef.current.clientWidth) {
              showTip(props.project.title, titleRef.current);
            }
          }}
          onMouseLeave={hideTip}
        >
          {props.project.title}
        </button>
        {!props.compact && <span className="df-project-badge">{props.taskCount}</span>}
        <div className="df-project-node-actions">
          {menus?.compact && props.onComplete && !props.project.completed && (
            <button
              className="df-tree-icon-button df-project-complete-btn"
              onClick={(event) => {
                event.stopPropagation();
                props.onComplete?.();
              }}
              aria-label={props.lang === "zh" ? "完成项目" : "Complete project"}
            >
              <UiCheckIcon size={12} strokeWidth={4.4} />
            </button>
          )}
          {!props.demo && <button className="df-tree-icon-button df-project-add-btn" onClick={props.onAddTask} aria-label={t(props.lang, "planning.addTask")}>
            <PlusIcon />
          </button>}
          <button type="button" className="df-tree-icon-button df-collapse-btn" onClick={props.onToggleCollapse} aria-expanded={!props.collapsed} aria-label={props.collapsed ? t(props.lang, "planning.expandProject") : t(props.lang, "planning.collapseProject")}>
            <ChevronIcon open={!props.collapsed} />
          </button>
        </div>
      </div>
    </>
  );
}

function useTreeLines(
  treeRef: React.RefObject<HTMLDivElement | null>,
  projects: Project[],
  tasks: Task[],
  collapsedProjects: ReadonlySet<string>,
  collapsedSubtasks: Record<string, boolean>,
) {
  const [lines, setLines] = useState<React.ReactNode>(null);

  useEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;

    let frame = 0;
    const render = () => {
      const treeRect = tree.getBoundingClientRect();
      const paths: React.ReactNode[] = [];

      projects.forEach((project) => {
        if (collapsedProjects.has(project.id)) return;

        const projectEl = tree.querySelector(
          `[data-node-id="${CSS.escape(project.id)}"][data-node-type="project"]`,
        ) as HTMLElement | null;
        if (!projectEl) return;

        const projectRect = projectEl.getBoundingClientRect();
        const projectColor = project.color || DEFAULT_PROJECT_COLOR;
        const projectTaskList = tasks.filter(
          (t) => String(t.projectId || "") === String(project.id) && !t.completed,
        );
        if (projectTaskList.length === 0) return;

        // Simplified tree lines: subtle, minimal.
        // Collect task positions
        const taskPositions: Array<{
          id: string;
          top: number;
          bottom: number;
          centerY: number;
          left: number;
        }> = [];

        projectTaskList.forEach((task) => {
          const taskEl = tree.querySelector(
            `[data-node-id="${CSS.escape(task.id)}"][data-node-type="task"]`,
          ) as HTMLElement | null;
          if (!taskEl) return;
          const r = taskEl.getBoundingClientRect();
          taskPositions.push({
            id: task.id,
            top: r.top - treeRect.top,
            bottom: r.bottom - treeRect.top,
            centerY: r.top + r.height / 2 - treeRect.top,
            left: r.left - treeRect.left,
          });
        });

        if (taskPositions.length === 0) return;

        // Trunk x-position relative to tree: 28px indent from project left.
        const trunkX = 28;
        const projBottom = projectRect.bottom - treeRect.top;

        const firstCenterY = Math.min(...taskPositions.map((t) => t.centerY));
        const lastCenterY = Math.max(...taskPositions.map((t) => t.centerY));

        const colMain = alphaColor(projectColor, 0.08);
        const colBranch = alphaColor(projectColor, 0.05);

        // 1. Trunk: short vertical from project bottom to first task.
        paths.push(
          <path
            key={`trunk-${project.id}`}
            d={`M ${trunkX} ${projBottom + 8} L ${trunkX} ${firstCenterY}`}
            className="df-tree-line trunk"
            style={{ stroke: colMain }}
          />,
        );

        // 2. Vertical trunk connecting multiple tasks
        if (taskPositions.length > 1) {
          paths.push(
            <path
              key={`vtrunk-${project.id}`}
              d={`M ${trunkX} ${firstCenterY} L ${trunkX} ${lastCenterY}`}
              className="df-tree-line trunk"
              style={{ stroke: colMain }}
            />,
          );
        }

        // 3. Horizontal branches from trunk to each task (elbow connectors)
        taskPositions.forEach((tp) => {
          const endX = tp.left - 8;
          if (endX > trunkX + 8) {
            paths.push(
              <path
                key={`branch-${project.id}-${tp.id}`}
                d={`M ${trunkX} ${tp.centerY} L ${endX} ${tp.centerY}`}
                className="df-tree-line branch"
                style={{ stroke: colBranch }}
              />,
            );
          }
        });

        // 4. Subtask connectors (very subtle)
        projectTaskList.forEach((task) => {
          if (collapsedSubtasks[task.id]) return;
          const subs = task.subtasks || [];
          if (subs.length === 0) return;

          const subPositions: Array<{
            id: string;
            centerY: number;
            left: number;
          }> = [];

          subs.forEach((sub) => {
            const subEl = tree.querySelector(
              `[data-node-id="${CSS.escape(sub.id)}"][data-node-type="subtask"]`,
            ) as HTMLElement | null;
            if (!subEl) return;
            const r = subEl.getBoundingClientRect();
            subPositions.push({
              id: sub.id,
              centerY: r.top + r.height / 2 - treeRect.top,
              left: r.left - treeRect.left,
            });
          });

          if (subPositions.length === 0) return;

          const taskPos = taskPositions.find((tp) => tp.id === task.id);
          if (!taskPos) return;

          const subTrunkX = taskPos.left + 18;
          const taskBottom = taskPos.bottom;
          const subFirstCenterY = Math.min(...subPositions.map((s) => s.centerY));

          // Short drop line from task bottom to first subtask
          paths.push(
            <path
              key={`sub-conn-${task.id}`}
              d={`M ${subTrunkX} ${taskBottom + 4} L ${subTrunkX} ${subFirstCenterY}`}
              className="df-tree-line subtask-line"
              style={{ stroke: alphaColor(projectColor, 0.05) }}
            />,
          );
        });
      });

      setLines(
        <svg
          className="df-tree-svg"
          style={{ width: Math.max(tree.scrollWidth, 1), height: Math.max(tree.scrollHeight, 1) }}
        >
          {paths}
        </svg>,
      );
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    };

    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(tree);
    tree.querySelectorAll("[data-node-type]").forEach((el) => ro.observe(el));
    tree.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      tree.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [projects, tasks, collapsedProjects, collapsedSubtasks, treeRef]);

  return lines;
}

export type PlanningViewSession = {
  collapsedSubtasks: Record<string, boolean>;
  includeCompleted: boolean;
  filterProjects: string[];
  filterWorkflows: UiWorkflowStatus[];
  filterImportances: StateFilterValue[];
  filterUrgencies: StateFilterValue[];
  filterDueDate: "overdue" | "this-week" | "no-date" | null;
  filterScheduled: "scheduled" | "unscheduled" | null;
  scrollTop: number;
};

export default function PlanningView(props: {
  analyticsScope?: string;
  readingLibrary?: ReadingLibrary;
  weekStartsOn?: 0|1;
  session?: React.RefObject<PlanningViewSession | null>;
  focusTaskId?: string | null;
  onFocusHandled?: () => void;
  presentationNote?: React.ReactNode;
  demo?: boolean;
  lang: Language;
  referenceDate?: string;
  viewMode: NativePlanningViewMode;
  taskList?: V2TaskListView;
  taskBoard?: V2TaskBoardView;
  filterAnchor?: HTMLElement | null;
  onScheduleTask?: (task: Task) => void;
  onScheduleSubtask?: (task: Task, subtaskId: string) => void;
  onTouchScheduleDrag?: (event: React.PointerEvent, task: Task, subtaskId?: string) => void;
  onTimelineDrag?: (task: Task, point: { x: number; y: number } | null, subtaskId?: string) => void;
  showCompleted?: boolean;
  onProjectTimelineDrag?: (project: Project, point: { x: number; y: number } | null) => boolean | void;
  onProjectTimelineDrop?: (project: Project, point: { x: number; y: number }) => boolean;
  onTimelineDrop?: (task: Task, point: { x: number; y: number }, subtaskId?: string) => boolean;
  data: PlannerData;
  projects: Project[];
  tasks: Task[];
  compact: boolean;
  collapsed: ReadonlySet<string>;
  onSetProjectFold: (id: string, collapsed: boolean) => void;
  onRevealProject: (id: string) => void;
  onProjectEdit: (project: Project) => void;
  onProjectComplete?: (projectId: string) => void;
  onTaskEdit: (task: Task) => void;
  onTaskUpdate: (taskId: string, patch: Partial<Task>) => void;
  onTaskCreate: (projectId: string) => void;
  onProjectCreate?: () => void;
  onOpenTimeline?: () => void;
  onDeleteSubtask: (subtaskId: string) => void;
  onDataChange: (data: PlannerData) => void;
  onTreeMove: (source: TreeDragNode, target: Omit<TreeDropTarget, "element">) => void;
  engagementEnabled?: boolean;
  dayStartTime?: string;
  metricsProjectId?: string;
  metricsRangePreset?: MetricRangePreset;
  metricsGroupBy?: MetricGroupBy;
  metricsDisplayMetric?: MetricDisplayMetric;
  metricsIncludeHabits?: MetricHabitMode;
  metricsCompletionFilter?: MetricCompletionFilter;
  metricsCustomStart?: string;
  metricsCustomEnd?: string;
  onMetricsSettingsChange?: (patch: Partial<Settings>) => void;
}) {
  const safeProjects = Array.isArray(props.projects) ? props.projects : [];
  const safeTasks = Array.isArray(props.tasks) ? props.tasks : [];
  const { session } = props;
  const menus = useMenuBindings();
  const [collapsedSubtasks, setCollapsedSubtasks] = useState<Record<string, boolean>>(() => session?.current?.collapsedSubtasks ?? {});
  const [dragNode, setDragNode] = useState<TreeDragNode | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const releaseDragRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => releaseDragRef.current?.(), []);
  const dialog = useInAppDialog(props.lang);
  const { viewMode } = props;
  const [metricsRangePreset, setMetricsRangePreset] = useState<MetricRangePreset>(props.metricsRangePreset || "today");
  const [metricsGroupBy, setMetricsGroupBy] = useState<MetricGroupBy>(props.metricsGroupBy || "project");
  const [metricsDisplayMetric, setMetricsDisplayMetric] = useState<MetricDisplayMetric>(props.metricsDisplayMetric || "percentage");
  const [metricsHabitMode, setMetricsHabitMode] = useState<MetricHabitMode>(props.metricsIncludeHabits || "include");
  const [metricsCompletion, setMetricsCompletion] = useState<MetricCompletionFilter>(props.metricsCompletionFilter || "all");
  const [metricsCustomStart, setMetricsCustomStart] = useState(props.metricsCustomStart || todayIso());
  const [metricsCustomEnd, setMetricsCustomEnd] = useState(props.metricsCustomEnd || todayIso());
  const [metricsFilterOpen, setMetricsFilterOpen] = useState(false);
  const metricPopover = useRef<HTMLDivElement>(null);
  const metricTrigger = useRef<HTMLButtonElement>(null);
  const metricFilterDialogId = React.useId();
  useEffect(() => {
    if (!metricsFilterOpen) return;
    metricPopover.current?.querySelector<HTMLButtonElement>("button")?.focus({preventScroll:true});
    const outside = (e:PointerEvent) => {
      if (e.target instanceof Node && !metricPopover.current?.contains(e.target) && !metricTrigger.current?.contains(e.target)) setMetricsFilterOpen(false);
    };
    const escape = (e:KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation(); setMetricsFilterOpen(false); metricTrigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true);};
  },[metricsFilterOpen]);
  const [metricsFilterCategory, setMetricsFilterCategory] = useState<"range" | "group" | "habit" | "completion" | "metric" | "project">("range");
  const metricHoverPrevRef = useRef<{ x: number; y: number } | null>(null);
  const metricHoverTimerRef = useRef<number | null>(null);
  const clearMetricHoverTimer = useCallback(() => {
    if (metricHoverTimerRef.current !== null) {
      window.clearTimeout(metricHoverTimerRef.current);
      metricHoverTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => clearMetricHoverTimer(), [clearMetricHoverTimer]);
  useEffect(() => { if (!metricsFilterOpen) { clearMetricHoverTimer(); metricHoverPrevRef.current = null; } }, [metricsFilterOpen, clearMetricHoverTimer]);
  const hoverMetricCategory = (key: typeof metricsFilterCategory, event: React.MouseEvent<HTMLButtonElement>) => {
    clearMetricHoverTimer();
    const prev = metricHoverPrevRef.current;
    const choices = metricPopover.current?.querySelector<HTMLElement>(".df-metric-filter-choices");
    if (prev && choices) {
      const r = choices.getBoundingClientRect();
      const edge = event.clientX <= r.left ? r.left : r.right;
      if (isPointInTriangle({ x: event.clientX, y: event.clientY }, prev, { x: edge, y: r.top - 8 }, { x: edge, y: r.bottom + 8 })) {
        metricHoverTimerRef.current = window.setTimeout(() => {
          metricHoverTimerRef.current = null;
          setMetricsFilterCategory(key);
        }, 180);
        return;
      }
    }
    setMetricsFilterCategory(key);
  };
  const [metricsProjectFilter, setMetricsProjectFilter] = useState<string[]>([]);
  const metricsProjectId = props.metricsProjectId;
  const effectiveMetricsProjectIds = useMemo(
    () => metricsProjectId ? [metricsProjectId] : metricsProjectFilter,
    [metricsProjectId, metricsProjectFilter],
  );
  const [includeCompleted, setIncludeCompleted] = useState(() => session?.current?.includeCompleted ?? false);
  const [filterProjects, setFilterProjects] = useState<string[]>(() => session?.current?.filterProjects ?? []);
  const [filterWorkflows, setFilterWorkflows] = useState<UiWorkflowStatus[]>(() => session?.current?.filterWorkflows ?? []);
  const [filterImportances, setFilterImportances] = useState<StateFilterValue[]>(() => session?.current?.filterImportances ?? []);
  const [filterUrgencies, setFilterUrgencies] = useState<StateFilterValue[]>(() => session?.current?.filterUrgencies ?? []);
  const [filterOpen, setFilterOpen] = useState(false);
  useEffect(() => {
    if (!filterOpen || !props.filterAnchor) return;
    const anchor = props.filterAnchor;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target)) setFilterOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setFilterOpen(false);
      anchor.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [filterOpen, props.filterAnchor]);
  const [filterExpandedCategory, setFilterExpandedCategory] = useState<string | null>(null);
  const [filterDueDate, setFilterDueDate] = useState<PlanningViewSession["filterDueDate"]>(() => session?.current?.filterDueDate ?? null);
  const [filterScheduled, setFilterScheduled] = useState<PlanningViewSession["filterScheduled"]>(() => session?.current?.filterScheduled ?? null);
  useLayoutEffect(() => {
    if (!session) return;
    session.current = { collapsedSubtasks, includeCompleted, filterProjects, filterWorkflows, filterImportances, filterUrgencies,
      filterDueDate, filterScheduled, scrollTop: session.current?.scrollTop ?? 0 };
  }, [session, collapsedSubtasks, includeCompleted, filterProjects, filterWorkflows, filterImportances, filterUrgencies, filterDueDate, filterScheduled]);
  useLayoutEffect(() => {
    const scroll = viewRef.current?.closest<HTMLElement>("[data-shelf-scroll]");
    if (!session?.current || !scroll) return;
    scroll.scrollTop = session.current.scrollTop;
    const saveScroll = () => { if (session.current) session.current.scrollTop = scroll.scrollTop; };
    scroll.addEventListener("scroll", saveScroll, { passive: true });
    return () => scroll.removeEventListener("scroll", saveScroll);
  }, [session]);
  const dragLayer = useRef<HTMLDivElement | null>(null);
  const dragPosition = useRef({ x: 0, y: 0, offsetX: 0, offsetY: 0 });
  const moveDragLayer = useCallback((x: number, y: number) => {
    dragPosition.current.x = x; dragPosition.current.y = y;
    if (dragLayer.current) {
      dragLayer.current.style.left = (x - dragPosition.current.offsetX) + "px";
      dragLayer.current.style.top = (y - dragPosition.current.offsetY) + "px";
    }
  }, []);
  const bindDragLayer = useCallback((node: HTMLDivElement | null) => {
    dragLayer.current = node;
    if (node) moveDragLayer(dragPosition.current.x, dragPosition.current.y);
  }, [moveDragLayer]);
  const [planningDragTask, setPlanningDragTask] = useState<{
    task: Task;
    sourceRect: { width: number; height: number };
    offset: { x: number; y: number };
    pointer: { x: number; y: number };
    snapped?: boolean;
  } | null>(null);
  useTaskLayoutMotion({
    root: () => viewRef.current,
    selector: PLANNING_MOTION_SELECTOR,
    scope: viewMode,
    revision: [props.data, props.collapsed, collapsedSubtasks, includeCompleted, props.showCompleted, filterProjects, filterWorkflows, filterImportances, filterUrgencies, filterDueDate, filterScheduled],
    blocked: Boolean(dragNode || planningDragTask),
  });
  const suppressClickUntilRef = useRef(0);

  const suppressPostDragClick = useCallback(() => {
    suppressClickUntilRef.current = Date.now() + SUPPRESS_CLICK_AFTER_DRAG_MS;
  }, []);

  const shouldSuppressTaskClick = useCallback(() => Date.now() < suppressClickUntilRef.current, []);

  const openTaskFromPlanning = useCallback((task: Task) => {
    if (shouldSuppressTaskClick()) return;
    props.onTaskEdit(task);
  }, [props, shouldSuppressTaskClick]);

  const today = props.referenceDate || todayIso();

  useEffect(() => setMetricsRangePreset(props.metricsRangePreset || "today"), [props.metricsRangePreset]);
  useEffect(() => setMetricsGroupBy(props.metricsGroupBy || "project"), [props.metricsGroupBy]);
  useEffect(() => setMetricsDisplayMetric(props.metricsDisplayMetric || "percentage"), [props.metricsDisplayMetric]);
  useEffect(() => setMetricsHabitMode(props.metricsIncludeHabits || "include"), [props.metricsIncludeHabits]);
  useEffect(() => setMetricsCompletion(props.metricsCompletionFilter || "all"), [props.metricsCompletionFilter]);
  useEffect(() => setMetricsCustomStart(props.metricsCustomStart || todayIso()), [props.metricsCustomStart]);
  useEffect(() => setMetricsCustomEnd(props.metricsCustomEnd || todayIso()), [props.metricsCustomEnd]);

  const addSubtask = useCallback(async (task: Task, parentId?: string) => {
    const title = await dialog.prompt(t(props.lang, "planning.addSubtask"));
    if (!title?.trim()) return;
    const nextSubtask: Subtask = {
      id: uid("subtask"),
      title: title.trim(),
      completed: false,
      done: false,
      order: Date.now(),
      subtasks: [],
      createdAt: new Date().toISOString(),
    };
    props.onTaskUpdate(task.id, {
      subtasks: addSubtaskToTree(task.subtasks || [], nextSubtask, parentId),
    });
  }, [dialog, props]);

  const toggleSubtask = useCallback((taskId: string, subtaskId: string) => {
    const task = safeTasks.find((item) => item.id === taskId);
    if (!task) return;
    const toggleRecursive = (subtasks: Subtask[]): Subtask[] =>
      subtasks.map((subtask) =>
        subtask.id === subtaskId
          ? { ...subtask, completed: !(subtask.completed || subtask.done), done: !(subtask.completed || subtask.done) }
          : { ...subtask, subtasks: subtask.subtasks ? toggleRecursive(subtask.subtasks) : subtask.subtasks }
      );
    props.onTaskUpdate(taskId, { subtasks: toggleRecursive(task.subtasks || []) });
  }, [props, safeTasks]);

  const renameSubtask = useCallback(async (subtaskId: string) => {
    const title = await dialog.prompt(t(props.lang, "planning.editName"));
    if (!title?.trim()) return;
    for (const task of safeTasks) {
      if (findSubtaskInTree(task.subtasks || [], subtaskId)) {
        const recurse = (subtasks: Subtask[]): Subtask[] =>
          subtasks.map((s) =>
            s.id === subtaskId ? { ...s, title: title.trim() } : { ...s, subtasks: s.subtasks ? recurse(s.subtasks) : s.subtasks }
          );
        props.onTaskUpdate(task.id, { subtasks: recurse(task.subtasks || []) });
        return;
      }
    }
  }, [dialog, safeTasks, props]);

  const deleteSubtask = useCallback(async (subtaskId: string) => {
    const confirmed = await dialog.confirm(props.lang === "zh" ? "删除这个子任务？" : "Delete this subtask?");
    if (!confirmed) return;
    props.onDeleteSubtask(subtaskId);
  }, [dialog, props]);

  const subtaskOwner = useCallback((subtaskId: string) =>
    safeTasks.find((task) => findSubtaskInTree(task.subtasks || [], subtaskId)), [safeTasks]);

  const taskFromSubtask = useCallback((subtask: Subtask, projectId?: string): Task => ({
    id: uid("task"),
    title: subtask.title.trim() || (props.lang === "zh" ? "未命名子任务" : "Untitled subtask"),
    dueDate: today,
    category: "personal",
    priority: DEFAULT_TASK_PRIORITY,
    notes: "",
    goalId: "",
    completed: Boolean(subtask.completed || subtask.done),
    projectId,
    order: Date.now(),
    subtasks: subtask.subtasks || [],
    timelineRecords: [],
    createdAt: subtask.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }), [today]);

  const viewFilteredTasks = useMemo(() => {
    return safeTasks.filter((task) => {
      if ((viewMode === "tree" || viewMode === "list") && !includeCompleted && task.completed && task.id !== props.focusTaskId) return false;
      if (filterProjects.length > 0 && !filterProjects.includes(String(task.projectId || ""))) return false;
      const uiStatus = normalizeWorkflowStatus(task);
      if (filterWorkflows.length > 0 && !filterWorkflows.includes(uiStatus)) return false;
      if (filterImportances.length > 0) {
        const imp = task.importance || null;
        const matches = filterImportances.some((f) => f === "empty" ? !imp : imp === f);
        if (!matches) return false;
      }
      if (filterUrgencies.length > 0) {
        const urg = task.urgency || null;
        const matches = filterUrgencies.some((f) => f === "empty" ? !urg : urg === f);
        if (!matches) return false;
      }
      if (filterDueDate) {
        const due = task.dueDate;
        if (filterDueDate === "no-date") { if (due) return false; }
        else if (filterDueDate === "overdue") { if (!due || due >= today) return false; }
        else if (filterDueDate === "this-week") {
          if (!due) return false;
          const dueTime = new Date(due + "T00:00:00").getTime();
          const now = new Date(today + "T00:00:00").getTime();
          if (dueTime < now || dueTime > now + 6 * 86400000) return false;
        }
      }
      if (filterScheduled) {
        const hasSchedule = hasActiveTaskSchedule(task);
        if (filterScheduled === "scheduled" && !hasSchedule) return false;
        if (filterScheduled === "unscheduled" && hasSchedule) return false;
      }
      return true;
    });
  }, [safeTasks, filterProjects, filterWorkflows, filterImportances, filterUrgencies, filterDueDate, filterScheduled, viewMode, includeCompleted, props.focusTaskId]);
  const orderPlanningTasks = useCallback((items: Task[]) => {
    if (props.taskList) {
      const tasksById = new Map(items.map(task => [task.id, task]));
      try {
        return props.taskList.arrange(items.map(({ id, order, createdAt }) => ({ id, order, createdAt })))
          .map(id => tasksById.get(id)!);
      } catch {
        // Keep the list usable if a plugin is revoked or its ordering fails.
      }
    }
    return [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
  }, [props.taskList]);

  const visibleProjects = useMemo(
    () => safeProjects
      .filter(project => !project.archivedAt)
      .map((project) => ({
        project,
        tasks: viewFilteredTasks.filter((task) => String(task.projectId || "") === String(project.id)),
      }))
      .filter(({ project }) => filterProjects.length === 0 || filterProjects.includes(String(project.id))),
    [safeProjects, viewFilteredTasks, filterProjects],
  );
  const archivedProjects = safeProjects.filter(project => project.archivedAt);
  const unassigned = useMemo(
    () => viewFilteredTasks.filter((task) => task && !task.projectId),
    [viewFilteredTasks],
  );

  const svgLines = useTreeLines(treeRef, safeProjects, viewFilteredTasks, props.collapsed, collapsedSubtasks);

  // This entry note stays dismissed after the user closes it.

  const renderTaskSubtasks = (task: Task) => {
    if (collapsedSubtasks[task.id] || !(task.subtasks || []).some(isIncompletePlanningSubtask)) return null;
    return (
      <div className="df-candidate-subtasks df-plan-subtask-list" data-parent-id={task.id}>
        {(task.subtasks || []).filter(isIncompletePlanningSubtask).map((subtask) => (
          <React.Fragment key={subtask.id}>
            <PlanningSubtaskNode
              demo={props.demo}
              lang={props.lang}
              subtask={subtask}
              onToggle={(subtaskId) => toggleSubtask(task.id, subtaskId)}
              onSchedule={props.onScheduleSubtask ? (subtaskId) => props.onScheduleSubtask?.(task, subtaskId) : undefined}
              onRename={renameSubtask}
              parent={task} projects={safeProjects} today={today} confirm={dialog.confirm}
              onDelete={deleteSubtask}
              onAddSubtask={(parentId) => addSubtask(task, parentId)}
              draggingSubtaskId={dragNode?.kind === "subtask" ? dragNode.id : undefined}
              onDragStart={(event, subtaskId) => {
                if (event.pointerType === "touch" && props.onTouchScheduleDrag) props.onTouchScheduleDrag(event, task, subtaskId);
                else beginTreeDrag(event, { kind: "subtask", id: subtaskId });
              }}
            />
          </React.Fragment>
        ))}
      </div>
    );
  };

  const projectColor = useCallback((projectId?: string) => {
    if (!projectId) return DEFAULT_PROJECT_COLOR;
    const project = safeProjects.find((p) => String(p.id) === String(projectId));
    return project?.color || DEFAULT_PROJECT_COLOR;
  }, [safeProjects]);

  const projectName = useCallback((projectId?: string) => {
    if (!projectId) return (props.lang === "zh" ? "未归属" : "Unassigned");
    const project = safeProjects.find((p) => String(p.id) === String(projectId));
    return project?.title || (props.lang === "zh" ? "未归属" : "Unassigned");
  }, [safeProjects, props.lang]);

  const reorderPlanningTasks = useCallback((dragId: string, targetTaskId: string, position: "before" | "after", sequence: Task[]) => {
    if (!dragId || dragId === targetTaskId) {
      return;
    }
    const ordered = orderPlanningTasks(sequence);
    const dragged = ordered.find((t) => t.id === dragId);
    if (!dragged) return;
    const without = ordered.filter((t) => t.id !== dragId);
    const targetIdx = without.findIndex((t) => t.id === targetTaskId);
    if (targetIdx < 0) {
      return;
    }
    const insertAt = position === "before" ? targetIdx : targetIdx + 1;
    without.splice(insertAt, 0, dragged);
    const nextOrder = new Map(without.map((task, idx) => [task.id, idx * 10]));
    const now = new Date().toISOString();
    props.onDataChange({
      ...props.data,
      tasks: props.data.tasks.map((task) => (
        nextOrder.has(task.id)
          ? { ...task, order: nextOrder.get(task.id), updatedAt: now }
          : task
      )),
    });
  }, [orderPlanningTasks, props]);

  const kanbanStatus = (task: Task) => normalizeWorkflowStatus(task) === "done" ? "done" : "backlog";
  const taskBoardGroups = props.taskBoard?.groups ?? (viewMode === "kanban" ? nativeKanbanGroups : nativeMatrixGroups);
  const planningContainer = (task: Task) => {
    if (viewMode === "list") return "list";
    return taskBoardGroups.find(({ target }) => target.kind === "workflow"
      ? target.completed === (kanbanStatus(task) === "done")
      : target.important === (task.importance === "high") && target.urgent === (task.urgency === "high"))?.id;
  };

  const beginPlanningDrag = (event: React.PointerEvent, task: Task) => {
    if (event.button !== 0 || isEventDisplayTask(task)) return;
    if (event.pointerType === "touch" && props.onTouchScheduleDrag) {
      props.onTouchScheduleDrag(event, task);
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest("button,input,textarea,select,a,[contenteditable='true']")) return;
    const dragElement = event.currentTarget as HTMLElement;
    const surface = dragElement.closest(".df-shelf-view");
    const scroll = dragElement.closest<HTMLElement>("[data-shelf-scroll]");
    const sourceContainer = planningContainer(task);
    let marker: HTMLElement | undefined;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;
    let holdReady = !(props.compact && event.pointerType === "touch");
    let holdCancelled = false;
    const holdTimer = holdReady ? undefined : window.setTimeout(() => {
      holdReady = true;
      dragElement.classList.add("is-drag-armed");
      window.navigator.vibrate?.(8);
    }, 260);

    const releaseHeldTouch = event.pointerType === "touch"
      ? bindHeldTouchScroll(dragElement, () => holdReady && !holdCancelled)
      : undefined;
    let projection: ReturnType<typeof createDragProjection> | undefined;
    const cleanup = () => {
      projection?.close();
      window.removeEventListener("blur", cancel);
      if (releaseDragRef.current === cleanup) releaseDragRef.current = null;
      releaseHeldTouch?.();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      document.body.classList.remove("df-unified-dragging");
      dragElement.classList.remove("is-dragging-source", "is-drag-armed");
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      if (active) props.onTimelineDrag?.(task, null);
      marker?.removeAttribute("data-planning-drop");
      setPlanningDragTask(null);
      if (dragElement.hasPointerCapture(pointerId)) {
        try { dragElement.releasePointerCapture(pointerId); } catch { /* ignore */ }
      }
    };

    const readDropTarget = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !surface?.contains(hit)) return;
      const group = hit.closest<HTMLElement>("[data-planning-group]");
      if (!group) return;
      const container = group.dataset.planningGroup!;
      const card = hit.closest<HTMLElement>("[data-planning-task-id]");
      if (card?.dataset.planningTaskId === task.id || card?.dataset.kind === "event") return;
      if (!card || sourceContainer !== container) return { container, element: group, position: "inside" as const };
      const rect = card.getBoundingClientRect();
      return { container, element: card, taskId: card.dataset.planningTaskId,
        position: y < rect.top + rect.height / 2 ? "before" as const : "after" as const };
    };
    const getDropTarget = (x: number, y: number) => projection ? projection.logical(() => readDropTarget(x, y)) : readDropTarget(x, y);

    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const distance = Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY);
      if (!holdReady) {
        if (distance >= 9) {
          holdCancelled = true;
          if (holdTimer !== undefined) window.clearTimeout(holdTimer);
          dragElement.classList.remove("is-drag-armed");
        }
        return;
      }
      if (holdCancelled) return;
      if (!active && distance < DRAG_START_THRESHOLD_PX) return;
      if (!active) {
        active = true;
        pointerEvent.preventDefault();
        try { dragElement.setPointerCapture(pointerId); } catch { /* ignore */ }
        document.body.classList.add("df-unified-dragging");
        dragElement.classList.add("is-dragging-source");
        projection = createDragProjection(dragElement);
        const rect = dragElement.getBoundingClientRect();
        const offX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
        const offY = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
        dragPosition.current = { x: pointerEvent.clientX, y: pointerEvent.clientY, offsetX: offX, offsetY: offY };
        setPlanningDragTask({ task, sourceRect: { width: rect.width, height: rect.height }, offset: { x: offX, y: offY }, pointer: { x: pointerEvent.clientX, y: pointerEvent.clientY } });
      }
      pointerEvent.preventDefault();
      moveDragLayer(pointerEvent.clientX, pointerEvent.clientY);
      const { clientX, clientY } = pointerEvent;
      autoScrollAtDragEdge(clientX, clientY, [scroll]);
      const drop = getDropTarget(clientX, clientY);
      if (marker !== drop?.element) marker?.removeAttribute("data-planning-drop");
      marker = drop?.element;
      if (drop) drop.element.dataset.planningDrop = drop.position;
      projection?.update(drop?.element, drop?.position);
      props.onTimelineDrag?.(task, { x: pointerEvent.clientX, y: pointerEvent.clientY });
    };

    const up = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      if (active) {
        suppressPostDragClick();
        if (props.onTimelineDrop?.(task, { x: pointerEvent.clientX, y: pointerEvent.clientY })) {
          rememberDragLanding(task.id, "schedule");
          cleanup();
          return;
        }
        const drop = getDropTarget(pointerEvent.clientX, pointerEvent.clientY);
        if (drop && drop.container === sourceContainer) {
          const sequence = viewFilteredTasks.filter((item) => !isEventDisplayTask(item) && planningContainer(item) === sourceContainer);
          const targetId = drop.taskId || orderPlanningTasks(sequence).filter((item) => item.id !== task.id).at(-1)?.id;
          if (targetId) { rememberDragLanding(task.id, "planning"); reorderPlanningTasks(task.id, targetId, drop.position === "before" ? "before" : "after", sequence); }
        } else if (drop && viewMode !== "list") {
          const target = taskBoardGroups.find(group => group.id === drop.container)?.target;
          if (target) {
            rememberDragLanding(task.id, "planning");
            props.onTaskUpdate(task.id, target.kind === "workflow"
              ? workflowStatusForPatch(target.completed ? "done" : "backlog")
              : { importance: target.important ? "high" : "low", urgency: target.urgent ? "high" : "low" });
          }
        }
      }
      cleanup();
    };

    const cancel = () => cleanup();
    const keydown = (kb: KeyboardEvent) => { if (kb.key === "Escape") cancel(); };

    releaseDragRef.current?.();
    releaseDragRef.current = cleanup;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("blur", cancel);
  };

  const beginTreeDrag = useCallback((event: React.PointerEvent, node: TreeDragNode) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button:not([data-project-title]),input,textarea,select,a,[contenteditable='true']")) return;
    const sourceNodeEl = target.closest<HTMLElement>("[data-node-type][data-node-id]");
    if (!sourceNodeEl || node.id === "__unassigned__") return;
    const sourceNode = node;
    const sourceProject = sourceNode.kind === "project" ? safeProjects.find((item) => item.id === sourceNode.id) : undefined;
    const tree = treeRef.current;
    const scroll = tree?.closest<HTMLElement>("[data-shelf-scroll]") || tree?.parentElement;
    const task = sourceNode.kind === "task" ? safeTasks.find((item) => item.id === sourceNode.id)
      : sourceNode.kind === "subtask" ? subtaskOwner(sourceNode.id) : undefined;
    const subtaskId = sourceNode.kind === "subtask" ? sourceNode.id : undefined;
    const subtask = subtaskId && task ? findSubtaskInTree(task.subtasks || [], subtaskId) : undefined;
    let marker: HTMLElement | undefined;
    let expandTimer: number | undefined;
    let expandKey = "";
    const clearExpand = () => {
      if (expandTimer !== undefined) window.clearTimeout(expandTimer);
      expandTimer = undefined;
      expandKey = "";
    };
    let scrollFrame = 0;
    let x = event.clientX;
    let y = event.clientY;
    const dragElement = sourceNodeEl;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;
    let holdReady = !(props.compact && event.pointerType === "touch");
    let holdCancelled = false;
    const holdTimer = holdReady ? undefined : window.setTimeout(() => {
      holdReady = true;
      dragElement.classList.add("is-drag-armed");
      window.navigator.vibrate?.(8);
    }, 260);

    const releaseHeldTouch = event.pointerType === "touch"
      ? bindHeldTouchScroll(dragElement, () => holdReady && !holdCancelled)
      : undefined;
    let projection: ReturnType<typeof createDragProjection> | undefined;
    const cleanup = () => {
      projection?.close();
      window.removeEventListener("blur", cancel);
      clearExpand();
      if (releaseDragRef.current === cleanup) releaseDragRef.current = null;
      releaseHeldTouch?.();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      document.body.classList.remove("df-unified-dragging");
      dragElement.classList.remove("is-dragging-source", "is-drag-armed");
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      window.cancelAnimationFrame(scrollFrame);
      marker?.removeAttribute("data-planning-drop");
      if (active && task) props.onTimelineDrag?.(task, null, subtaskId);
      if (active && sourceProject) props.onProjectTimelineDrag?.(sourceProject, null);
      setDragNode(null);
      setPlanningDragTask(null);
      if (dragElement.hasPointerCapture(pointerId)) {
        try { dragElement.releasePointerCapture(pointerId); } catch { /* ignore */ }
      }
    };

    const readDropTarget = (): TreeDropTarget | undefined => {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !tree?.contains(hit)) return;
      const node = hit.closest<HTMLElement>("[data-node-type][data-node-id]");
      const empty = hit.closest<HTMLElement>("[data-empty-project-drop]");
      if (!node) {
        if (sourceNode.kind !== "project" && empty) {
          const target: TreeDropTarget = { kind: "project", id: empty.dataset.emptyProjectDrop!, position: "inside", element: empty };
          return canMoveTreeNode(props.data, sourceNode, target) ? target : undefined;
        }
        return;
      }
      const kind = node.dataset.nodeType as TreeNodeKind;
      const id = node.dataset.nodeId!;
      const row = kind === "task" ? node.querySelector<HTMLElement>(".df-task-node-inner > .df-task-block-row") || node : node;
      const rect = row.getBoundingClientRect();
      const position = sourceNode.kind !== "project" && kind === "task" && y > rect.bottom + 4
        ? "inside" : treeDropPosition(sourceNode.kind, kind, y - rect.top, rect.height);
      if (!position) return;
      const element = sourceNode.kind === "project" ? node.closest<HTMLElement>("[data-project-id]") || node
        : position !== "inside" && kind === "subtask" ? node.closest<HTMLElement>(".df-candidate-subtask-item") || node
        : position !== "inside" && kind === "task" ? node : row;
      const target: TreeDropTarget = { kind, id, position, element };
      return canMoveTreeNode(props.data, sourceNode, target) ? target : undefined;
    };
    const getDropTarget = () => projection ? projection.logical(readDropTarget) : readDropTarget();

    const updateDropTarget = () => {
      const drop = getDropTarget();
      if (marker !== drop?.element) marker?.removeAttribute("data-planning-drop");
      marker = drop?.element;
      if (drop) drop.element.dataset.planningDrop = drop.position;
      projection?.update(drop?.element, drop?.position);
      const key = drop?.position === "inside" ? drop.kind + ":" + drop.id : "";
      if (key !== expandKey) {
        clearExpand();
        if (drop && key) {
          expandKey = key;
          expandTimer = window.setTimeout(() => {
            if (drop.kind === "project") {
              const id = drop.id === "__unassigned__" ? "unassigned" : drop.id;
              props.onRevealProject(id);
            } else if (drop.kind === "task") {
              setCollapsedSubtasks(current => current[drop.id] ? { ...current, [drop.id]: false } : current);
            } else {
              drop.element.querySelector<HTMLButtonElement>(".df-candidate-subtask-toggle[aria-expanded='false']")?.click();
            }
          }, 550);
        }
      }
      if (task) props.onTimelineDrag?.(task, { x, y }, subtaskId);
      if (sourceProject) {
        const snapped = Boolean(props.onProjectTimelineDrag?.(sourceProject, { x, y }));
        setPlanningDragTask((current) => current && current.snapped !== snapped ? { ...current, snapped } : current);
      }
    };
    const scrollAtEdge = () => {
      scrollFrame = 0;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !scroll?.contains(hit) || !autoScrollAtDragEdge(x, y, [scroll])) return;
      updateDropTarget();
      scrollFrame = window.requestAnimationFrame(scrollAtEdge);
    };

    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const distance = Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY);
      if (!holdReady) {
        if (distance >= 9) {
          holdCancelled = true;
          if (holdTimer !== undefined) window.clearTimeout(holdTimer);
          dragElement.classList.remove("is-drag-armed");
        }
        return;
      }
      if (holdCancelled) return;
      if (!active && distance < DRAG_START_THRESHOLD_PX) return;
      if (!active) {
        active = true;
        pointerEvent.preventDefault();
        try { dragElement.setPointerCapture(pointerId); } catch { /* ignore */ }
        document.body.classList.add("df-unified-dragging");
        dragElement.classList.add("is-dragging-source");
        projection = createDragProjection(dragElement);
        setDragNode(sourceNode);
        const sourceCard = sourceNodeEl.querySelector<HTMLElement>("[data-planning-drag-card]") || sourceNodeEl;
        const rect = sourceCard.getBoundingClientRect();
        const offX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
        const offY = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
        let overlayTask = subtask ? taskFromSubtask(subtask, task?.projectId) : task;
        if (sourceNode.kind === "project") {
          const project = sourceProject;
          overlayTask = project ? {
            id: `project-preview:${project.id}`,
            title: project.title,
            category: project.category || "project",
            priority: null,
            notes: project.notes || "",
            goalId: "",
            completed: Boolean(project.completed),
            dueDate: "",
            projectId: project.id === "__unassigned__" ? undefined : project.id,
            estimatedHours: 0.5,
            createdAt: project.createdAt || "",
            updatedAt: project.updatedAt || "",
          } : undefined;
        }
        if (overlayTask) {
          dragPosition.current = { x: pointerEvent.clientX, y: pointerEvent.clientY, offsetX: offX, offsetY: offY };
          setPlanningDragTask({
            task: overlayTask,
            sourceRect: { width: rect.width, height: rect.height },
            offset: { x: offX, y: offY },
            pointer: { x: pointerEvent.clientX, y: pointerEvent.clientY },
          });
        }
      }
      pointerEvent.preventDefault();
      moveDragLayer(pointerEvent.clientX, pointerEvent.clientY);
      x = pointerEvent.clientX;
      y = pointerEvent.clientY;
      updateDropTarget();
      if (!scrollFrame) scrollFrame = window.requestAnimationFrame(scrollAtEdge);
    };

    const up = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      if (active) {
        suppressPostDragClick();
        x = pointerEvent.clientX;
        y = pointerEvent.clientY;
        if (sourceProject && props.onProjectTimelineDrop?.(sourceProject, { x, y })) { cleanup(); return; }
        if (!task || !props.onTimelineDrop?.(task, { x, y }, subtaskId)) {
          const drop = getDropTarget();
          if (drop) { rememberDragLanding(sourceNode.id, "planning"); props.onTreeMove(sourceNode, { kind: drop.kind, id: drop.id, position: drop.position }); }
        } else rememberDragLanding(subtaskId || task!.id, "schedule");
      }
      cleanup();
    };

    const cancel = () => { if (active) suppressPostDragClick(); cleanup(); };
    const keydown = (kb: KeyboardEvent) => { if (kb.key === "Escape") cancel(); };

    releaseDragRef.current?.();
    releaseDragRef.current = cleanup;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("blur", cancel);
  }, [props.compact, props.onTimelineDrag, props.onTimelineDrop, props.onProjectTimelineDrag, props.onProjectTimelineDrop, props.data, props.onTreeMove, props.onRevealProject, safeProjects, safeTasks, subtaskOwner, suppressPostDragClick, taskFromSubtask, moveDragLayer]);

  const hasActiveFilters = includeCompleted || filterProjects.length > 0 || filterWorkflows.length > 0 || filterImportances.length > 0 || filterUrgencies.length > 0 || !!filterDueDate || !!filterScheduled;

  const toggleArray = <T,>(setter: React.Dispatch<React.SetStateAction<T[]>>, value: T) => {
    setter((prev) => prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]);
  };

  const filterChips: Array<{
    key: string;
    label: string;
    selected: string[];
    options: Array<{ value: string; label: string; checked: boolean; onToggle: () => void }>;
  }> = [
    {
      key: "project",
      label: props.lang === "zh" ? "项目" : "Project",
      selected: filterProjects.map((id) => safeProjects.find((p) => String(p.id) === id)?.title || id).filter(Boolean),
      options: safeProjects.map((p) => ({
        value: String(p.id),
        label: p.title,
        checked: filterProjects.includes(String(p.id)),
        onToggle: () => toggleArray(setFilterProjects, String(p.id)),
      })),
    },
    {
      key: "status",
      label: props.lang === "zh" ? "状态" : "Status",
      selected: filterWorkflows.map((s) => s === "backlog" ? (props.lang === "zh" ? "待办" : "To do") : s === "doing" ? (props.lang === "zh" ? "进行中" : "Doing") : (props.lang === "zh" ? "已完成" : "Done")),
      options: (["backlog"] as UiWorkflowStatus[]).map((s) => ({
        value: s,
        label: s === "backlog" ? (props.lang === "zh" ? "待办" : "To do") : s === "doing" ? (props.lang === "zh" ? "进行中" : "Doing") : (props.lang === "zh" ? "已完成" : "Done"),
        checked: filterWorkflows.includes(s),
        onToggle: () => toggleArray(setFilterWorkflows, s),
      })),
    },
    {
      key: "importance",
      label: props.lang === "zh" ? "重要性" : "Importance",
      selected: filterImportances.map((i) => i === "high" ? (props.lang === "zh" ? "高" : "High") : i === "medium" ? (props.lang === "zh" ? "中" : "Medium") : i === "low" ? (props.lang === "zh" ? "低" : "Low") : (props.lang === "zh" ? "未设置" : "Unset")),
      options: (["high", "medium", "low", "empty"] as StateFilterValue[]).map((i) => ({
        value: i,
        label: i === "high" ? (props.lang === "zh" ? "高" : "High") : i === "medium" ? (props.lang === "zh" ? "中" : "Medium") : i === "low" ? (props.lang === "zh" ? "低" : "Low") : (props.lang === "zh" ? "未设置" : "Unset"),
        checked: filterImportances.includes(i),
        onToggle: () => toggleArray(setFilterImportances, i),
      })),
    },
    {
      key: "urgency",
      label: props.lang === "zh" ? "紧迫性" : "Urgency",
      selected: filterUrgencies.map((u) => u === "high" ? (props.lang === "zh" ? "高" : "High") : u === "medium" ? (props.lang === "zh" ? "中" : "Medium") : u === "low" ? (props.lang === "zh" ? "低" : "Low") : (props.lang === "zh" ? "未设置" : "Unset")),
      options: (["high", "medium", "low", "empty"] as StateFilterValue[]).map((u) => ({
        value: u,
        label: u === "high" ? (props.lang === "zh" ? "高" : "High") : u === "medium" ? (props.lang === "zh" ? "中" : "Medium") : u === "low" ? (props.lang === "zh" ? "低" : "Low") : (props.lang === "zh" ? "未设置" : "Unset"),
        checked: filterUrgencies.includes(u),
        onToggle: () => toggleArray(setFilterUrgencies, u),
      })),
    },
  ];

  // Linear-style active filter chips: each active filter becomes a removable chip.
  type ActiveChip = { key: string; label: string; onClear: () => void };
  const stateLabel = (v: StateFilterValue) =>
    v === "high" ? (props.lang === "zh" ? "高" : "High")
    : v === "medium" ? (props.lang === "zh" ? "中" : "Medium")
    : v === "low" ? (props.lang === "zh" ? "低" : "Low")
    : (props.lang === "zh" ? "未设置" : "Unset");
  const workflowLabel = (s: UiWorkflowStatus) =>
    s === "backlog" ? (props.lang === "zh" ? "待办" : "To do")
    : s === "doing" ? (props.lang === "zh" ? "进行中" : "Doing")
    : (props.lang === "zh" ? "已完成" : "Done");

  const activeFilterChips: ActiveChip[] = [
    ...filterProjects.map((id) => ({
      key: `project-${id}`,
      label: `${props.lang === "zh" ? "项目" : "Project"}: ${safeProjects.find((p) => String(p.id) === id)?.title || id}`,
      onClear: () => toggleArray(setFilterProjects, id),
    })),
    ...filterWorkflows.map((s) => ({
      key: `status-${s}`,
      label: `${props.lang === "zh" ? "状态" : "Status"}: ${workflowLabel(s)}`,
      onClear: () => toggleArray(setFilterWorkflows, s),
    })),
    ...filterImportances.map((v) => ({
      key: `importance-${v}`,
      label: `${props.lang === "zh" ? "优先级" : "Priority"}: ${stateLabel(v)}`,
      onClear: () => toggleArray(setFilterImportances, v),
    })),
    ...filterUrgencies.map((v) => ({
      key: `urgency-${v}`,
      label: `${props.lang === "zh" ? "紧迫性" : "Urgency"}: ${stateLabel(v)}`,
      onClear: () => toggleArray(setFilterUrgencies, v),
    })),
    ...(filterDueDate ? [{
      key: `due-${filterDueDate}`,
      label: `${props.lang === "zh" ? "截止日期" : "Due"}: ${filterDueDate === "overdue" ? (props.lang === "zh" ? "已逾期" : "Overdue") : filterDueDate === "this-week" ? (props.lang === "zh" ? "本周" : "This week") : (props.lang === "zh" ? "无日期" : "No date")}`,
      onClear: () => setFilterDueDate(null),
    }] : []),
    ...(filterScheduled ? [{
      key: `scheduled-${filterScheduled}`,
      label: `${props.lang === "zh" ? "已安排" : "Scheduled"}: ${filterScheduled === "scheduled" ? (props.lang === "zh" ? "已安排" : "Scheduled") : (props.lang === "zh" ? "未安排" : "Unscheduled")}`,
      onClear: () => setFilterScheduled(null),
    }] : []),
  ];

  const clearAllFilters = () => {
    setIncludeCompleted(false);
    setFilterProjects([]);
    setFilterWorkflows([]);
    setFilterImportances([]);
    setFilterUrgencies([]);
    setFilterDueDate(null);
    setFilterScheduled(null);
  };

  useEffect(() => {
    const task = safeTasks.find((item) => item.id === props.focusTaskId);
    if (!task) return;
    clearAllFilters();
    if (task.completed) setIncludeCompleted(true);
    setFilterOpen(false);
    const branch = task.projectId || "unassigned";
    props.onRevealProject(branch);
  }, [props.focusTaskId]);

  useLayoutEffect(() => {
    if (!props.focusTaskId || viewMode !== "tree") return;
    const frame = window.requestAnimationFrame(() => {
      const node = treeRef.current?.querySelector<HTMLElement>(`[data-node-type="task"][data-node-id="${CSS.escape(props.focusTaskId!)}"]`);
      if (!node) return;
      node.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
      const block = node.querySelector<HTMLElement>(".df-task-block") || node;
      block.tabIndex = -1;
      block.focus({ preventScroll: true });
      highlightTaskLocation(block);
      props.onFocusHandled?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.focusTaskId, viewMode, viewFilteredTasks, props.collapsed]);

  // Linear-style nested filter categories. Level 1 = category list, Level 2 = options.
  const dueDateLabel = (d: "overdue" | "this-week" | "no-date") =>
    d === "overdue" ? (props.lang === "zh" ? "已逾期" : "Overdue")
    : d === "this-week" ? (props.lang === "zh" ? "本周" : "This week")
    : (props.lang === "zh" ? "无日期" : "No date");

  type FilterCategory = {
    key: string;
    label: string;
    icon: string;
    activeCount: number;
    summary: string;
  };
  type FilterOption = {
    value: string;
    label: string;
    checked: boolean;
    inputType?: "checkbox" | "radio";
    dotColor?: string;
    onToggle: () => void;
  };
  const filterHasSchedule = hasActiveTaskSchedule;
  const filterDueMatches = (task: Task, value: "overdue" | "this-week" | "no-date") => {
    const due = task.dueDate;
    if (value === "no-date") return !due;
    if (!due) return false;
    if (value === "overdue") return due < today;
    const dueTime = new Date(due + "T00:00:00").getTime();
    const now = new Date(today + "T00:00:00").getTime();
    return dueTime >= now && dueTime <= now + 6 * 86400000;
  };
  const filterOptionsByCategory: Record<string, FilterOption[]> = {
    status: (["backlog"] as UiWorkflowStatus[])
      .filter((s) => filterWorkflows.includes(s) || safeTasks.some((task) => normalizeWorkflowStatus(task) === s))
      .map((s) => ({
        value: s,
        label: workflowLabel(s),
        checked: filterWorkflows.includes(s),
        onToggle: () => toggleArray(setFilterWorkflows, s),
      })),
    importance: (["high", "medium", "low", "empty"] as StateFilterValue[])
      .filter((v) => filterImportances.includes(v) || safeTasks.some((task) => v === "empty" ? !task.importance : task.importance === v))
      .map((v) => ({
        value: v,
        label: stateLabel(v),
        checked: filterImportances.includes(v),
        onToggle: () => toggleArray(setFilterImportances, v),
      })),
    urgency: (["high", "medium", "low", "empty"] as StateFilterValue[])
      .filter((v) => filterUrgencies.includes(v) || safeTasks.some((task) => v === "empty" ? !task.urgency : task.urgency === v))
      .map((v) => ({
        value: v,
        label: stateLabel(v),
        checked: filterUrgencies.includes(v),
        onToggle: () => toggleArray(setFilterUrgencies, v),
      })),
    project: safeProjects
      .filter((project) => filterProjects.includes(String(project.id)) || safeTasks.some((task) => String(task.projectId || "") === String(project.id)))
      .map((project) => ({
        value: String(project.id),
        label: project.title,
        checked: filterProjects.includes(String(project.id)),
        dotColor: projectColorInk(project.color || DEFAULT_PROJECT_COLOR),
        onToggle: () => toggleArray(setFilterProjects, String(project.id)),
      })),
    due: (["overdue", "this-week", "no-date"] as const)
      .filter((d) => filterDueDate === d || safeTasks.some((task) => filterDueMatches(task, d)))
      .map((d) => ({
        value: d,
        label: dueDateLabel(d),
        checked: filterDueDate === d,
        inputType: "radio" as const,
        onToggle: () => setFilterDueDate(filterDueDate === d ? null : d),
      })),
    scheduled: (["scheduled", "unscheduled"] as const)
      .filter((s) => filterScheduled === s || safeTasks.some((task) => s === "scheduled" ? filterHasSchedule(task) : !filterHasSchedule(task)))
      .map((s) => ({
        value: s,
        label: s === "scheduled" ? (props.lang === "zh" ? "已安排" : "Scheduled") : (props.lang === "zh" ? "未安排" : "Unscheduled"),
        checked: filterScheduled === s,
        inputType: "radio" as const,
        onToggle: () => setFilterScheduled(filterScheduled === s ? null : s),
      })),
  };
  const filterCategories: FilterCategory[] = [
    { key: "status", label: props.lang === "zh" ? "状态" : "Status", icon: "circle", activeCount: filterWorkflows.length, summary: filterWorkflows.length > 0 ? filterWorkflows.map(workflowLabel).join(", ") : "" },
    { key: "importance", label: props.lang === "zh" ? "优先级" : "Priority", icon: "flag", activeCount: filterImportances.length, summary: filterImportances.length > 0 ? filterImportances.map(stateLabel).join(", ") : "" },
    { key: "urgency", label: props.lang === "zh" ? "紧迫性" : "Urgency", icon: "clock", activeCount: filterUrgencies.length, summary: filterUrgencies.length > 0 ? filterUrgencies.map(stateLabel).join(", ") : "" },
    { key: "project", label: props.lang === "zh" ? "项目" : "Project", icon: "folder", activeCount: filterProjects.length, summary: filterProjects.length > 0 ? filterProjects.map((id) => safeProjects.find((p) => String(p.id) === id)?.title || id).join(", ") : "" },
    { key: "due", label: props.lang === "zh" ? "Due date" : "Due date", icon: "calendar", activeCount: filterDueDate ? 1 : 0, summary: filterDueDate ? dueDateLabel(filterDueDate) : "" },
    { key: "scheduled", label: props.lang === "zh" ? "已安排" : "Scheduled", icon: "layers", activeCount: filterScheduled ? 1 : 0, summary: filterScheduled ? (filterScheduled === "scheduled" ? (props.lang === "zh" ? "已安排" : "Scheduled") : (props.lang === "zh" ? "未安排" : "Unscheduled")) : "" },
  ];
  const effectiveFilterCategories = filterCategories.filter((cat) => (filterOptionsByCategory[cat.key] || []).length > 0);
  const activeFilterCategory = filterExpandedCategory && effectiveFilterCategories.some((cat) => cat.key === filterExpandedCategory)
    ? filterExpandedCategory
    : null;

  const updateMetricsSetting = useCallback((patch: Partial<Settings>) => {
    if (!metricsProjectId) props.onMetricsSettingsChange?.(patch);
  }, [metricsProjectId, props.onMetricsSettingsChange]);

  const setMetricRange = useCallback((value: MetricRangePreset) => {
    setMetricsRangePreset(value);
    updateMetricsSetting({ metricsRangePreset: value });
  }, [updateMetricsSetting]);

  const setMetricGroup = useCallback((value: MetricGroupBy) => {
    setMetricsGroupBy(value);
    updateMetricsSetting({ metricsGroupBy: value });
  }, [updateMetricsSetting]);

  const setMetricDisplay = useCallback((value: MetricDisplayMetric) => {
    setMetricsDisplayMetric(value);
    updateMetricsSetting({ metricsDisplayMetric: value });
  }, [updateMetricsSetting]);

  const setMetricHabit = useCallback((value: MetricHabitMode) => {
    setMetricsHabitMode(value);
    updateMetricsSetting({ metricsIncludeHabits: value });
  }, [updateMetricsSetting]);

  const setMetricCompletion = useCallback((value: MetricCompletionFilter) => {
    setMetricsCompletion(value);
    updateMetricsSetting({ metricsCompletionFilter: value });
  }, [updateMetricsSetting]);

  const groupOptions: Array<{ value: MetricGroupBy; label: string; disabled?: boolean }> = [
    { value: "project", label: props.lang === "zh" ? "项目" : "Project" },
    { value: "importance", label: props.lang === "zh" ? "重要程度" : "Importance" },
    { value: "urgency", label: props.lang === "zh" ? "紧急程度" : "Urgency" },
    { value: "completion", label: props.lang === "zh" ? "完成状态" : "Completion" },
    { value: "taskType", label: props.lang === "zh" ? "任务类型" : "Task type" },
    { value: "customCategory", label: props.lang === "zh" ? "自定义分类（未来）" : "Custom category (later)", disabled: true },
    { value: "tag", label: props.lang === "zh" ? "标签（未来）" : "Tag (later)", disabled: true },
  ];
  const metricActiveChips = [
    metricsGroupBy !== "project" ? { key: "group", label: `${props.lang === "zh" ? "分组" : "Group"}: ${groupOptions.find((item) => item.value === metricsGroupBy)?.label}`, onClear: () => setMetricGroup("project") } : null,
    metricsHabitMode !== "include" ? { key: "habit", label: `${props.lang === "zh" ? "习惯" : "Habits"}: ${metricsHabitMode === "exclude" ? (props.lang === "zh" ? "排除" : "Exclude") : (props.lang === "zh" ? "仅习惯" : "Only habits")}`, onClear: () => setMetricHabit("include") } : null,
    metricsCompletion !== "all" ? { key: "completion", label: `${props.lang === "zh" ? "完成" : "Completion"}: ${metricsCompletion === "completed" ? (props.lang === "zh" ? "已完成" : "Completed") : (props.lang === "zh" ? "未完成" : "Incomplete")}`, onClear: () => setMetricCompletion("all") } : null,
    !metricsProjectId && metricsProjectFilter.length > 0 ? { key: "project", label: `${props.lang === "zh" ? "项目" : "Project"}: ${metricsProjectFilter.length}`, onClear: () => setMetricsProjectFilter([]) } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; onClear: () => void }>;
  const metricRangeLabel = useMemo(() => {
    const names: Record<MetricRangePreset, [string, string]> = {
      all: ["全部时间", "All time"],
      today: ["今天", "Today"],
      yesterday: ["昨天", "Yesterday"],
      thisWeek: ["本周", "This week"],
      lastWeek: ["上周", "Last week"],
      thisMonth: ["本月", "This month"],
      custom: ["自定义", "Custom"],
    };
    const title = names[metricsRangePreset][props.lang === "zh" ? 0 : 1];
    if (metricsRangePreset === "all") return title;
    const parseIso = (iso: string) => {
      const [y, m, d] = iso.split("-").map(Number);
      return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
    };
    const add = (base: Date, delta: number) => {
      const next = new Date(base);
      next.setDate(next.getDate() + delta);
      return next;
    };
    const anchor = props.referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(props.referenceDate) ? parseIso(props.referenceDate) : new Date();
    const weekStart = props.weekStartsOn ?? 1;
    const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
    let startDate = anchor;
    let endDate = anchor;
    if (metricsRangePreset === "yesterday") {
      startDate = add(anchor, -1);
      endDate = startDate;
    } else if (metricsRangePreset === "thisWeek") {
      startDate = add(anchor, -((anchor.getDay() - weekStart + 7) % 7));
      endDate = add(startDate, 6);
    } else if (metricsRangePreset === "lastWeek") {
      startDate = add(anchor, -((anchor.getDay() - weekStart + 7) % 7) - 7);
      endDate = add(startDate, 6);
    } else if (metricsRangePreset === "thisMonth") {
      startDate = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12, 0, 0, 0);
      endDate = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 12, 0, 0, 0);
    } else if (metricsRangePreset === "custom") {
      startDate = /^\d{4}-\d{2}-\d{2}$/.test(metricsCustomStart) ? parseIso(metricsCustomStart) : anchor;
      endDate = /^\d{4}-\d{2}-\d{2}$/.test(metricsCustomEnd) ? parseIso(metricsCustomEnd) : startDate;
    }
    const startText = fmt(startDate);
    const endText = fmt(endDate);
    return startText === endText ? `${title} · ${startText}` : `${title} · ${startText}–${endText}`;
  }, [metricsRangePreset, props.lang, props.referenceDate, metricsCustomStart, metricsCustomEnd, props.weekStartsOn]);

  const scheduleButton = (task: Task) => props.onScheduleTask && !task.completed && (
    <IconButton className="df-shelf-task-schedule" icon={<UiCalendarCheckIcon size={16} />}
      label={hasActiveTaskSchedule(task) ? (props.lang === "zh" ? "查看安排" : "View schedule") : (props.lang === "zh" ? "安排" : "Schedule")}
      onClick={(event) => { event.stopPropagation(); props.onScheduleTask?.(task); }} />
  );

  const scheduleSubtasks = (task: Task) => {
    if (!(task.subtasks || []).some(isIncompletePlanningSubtask)) return null;
    const expanded = collapsedSubtasks[task.id] === false;
    return <>
      <TaskSubtaskShelf label={props.lang === "zh" ? "子任务" : "Subtasks"}
        progress={`${countDoneSubtasks(task.subtasks)}/${countSubtasks(task.subtasks)}`} expanded={expanded}
        expandLabel={props.lang === "zh" ? "展开子任务" : "Expand subtasks"}
        collapseLabel={props.lang === "zh" ? "收起子任务" : "Collapse subtasks"}
        onToggle={() => setCollapsedSubtasks((current) => ({ ...current, [task.id]: current[task.id] === false }))} />
      {expanded && renderTaskSubtasks(task)}
    </>;
  };

  function renderPlanningTask(task: Task) {
    return <PlanningCandidateCard key={task.id} as="div" task={task} lang={props.lang}
      projectColor={isEventDisplayTask(task) ? categories[task.category]?.color : projectColor(task.projectId)}
      dragState={planningDragTask?.task.id === task.id ? "source-placeholder" : undefined}
      dataAttrs={{ "planning-task-id": task.id, kind: isEventDisplayTask(task) ? "event" : undefined }}
      onPointerDown={event => beginPlanningDrag(event, task)} onClick={() => openTaskFromPlanning(task)}
      onToggle={() => props.onTaskUpdate(task.id, workflowStatusForPatch(kanbanStatus(task) === "done" ? "backlog" : "done"))}
      meta={<span className="df-shelf-task-meta">
        <span>{projectName(task.projectId)}</span>{task.dueDate && <time dateTime={task.dueDate}>{task.dueDate.slice(5)}</time>}
      </span>}
      actions={<TaskActions>
        {props.demo && scheduleButton(task)}
        {!props.demo && menus && <IconButton label={t(props.lang, "planning.more")} aria-haspopup="menu"
          icon={<UiMoreIcon size={16} />} onPointerDown={event => event.stopPropagation()}
          onClick={event => menus.task(task, "planning").onContextMenu(event)} />}
      </TaskActions>}>
      {scheduleSubtasks(task)}
    </PlanningCandidateCard>;
  }

  const projectFilters = (<>
              {(viewMode === "tree" || viewMode === "list") && (
              <div className="df-filter-popover-anchor" onClick={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className={`df-filter-trigger${filterOpen ? " active" : ""}${hasActiveFilters ? " has-active" : ""}`}
                  aria-expanded={filterOpen}
                  aria-label={props.lang === "zh" ? "筛选项目任务" : "Filter project tasks"}
                  title={props.lang === "zh" ? "筛选" : "Filter"}
                  onClick={() => { setFilterOpen((open) => !open); setFilterExpandedCategory(null); }}
                >
                  <UiFilterIcon size={17} />
                  {props.compact && <span>{props.lang === "zh" ? "筛选任务" : "Filter tasks"}</span>}
                  {hasActiveFilters && <b>{activeFilterChips.length + Number(includeCompleted)}</b>}
                </button>
                {filterOpen && (
                  <>
                    <div className="df-filter-panel" onClick={(e) => e.stopPropagation()}>
                      <div className="df-filter-categories">
                        <label className="df-filter-option">
                          <input type="checkbox" checked={includeCompleted} onChange={(event) => setIncludeCompleted(event.target.checked)} />
                          {props.lang === "zh" ? "显示已完成" : "Show completed"}
                        </label>
                        {effectiveFilterCategories.map((cat) => (
                          <button
                            key={cat.key}
                            type="button"
                            className={`df-filter-cat-row${activeFilterCategory === cat.key ? " active" : ""}${cat.activeCount > 0 ? " has-active" : ""}`}
                            onMouseEnter={() => setFilterExpandedCategory(cat.key)}
                            onFocus={() => setFilterExpandedCategory(cat.key)}
                            onClick={() => setFilterExpandedCategory(cat.key)}
                          >
                            <span className="df-filter-cat-icon" aria-hidden="true">
                              {cat.icon === "circle" && <svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>}
                              {cat.icon === "flag" && <svg viewBox="0 0 14 14"><path d="M3 2v10M3 3h8l-1.5 2.5L11 8H3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>}
                              {cat.icon === "clock" && <svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M7 4v3l2 1.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>}
                              {cat.icon === "folder" && <svg viewBox="0 0 14 14"><path d="M2 4v7h10V5H7L5.5 3.5H2z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>}
                              {cat.icon === "calendar" && <svg viewBox="0 0 14 14"><rect x="2" y="3" width="10" height="9" rx="1" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2 6h10M5 2v2M9 2v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>}
                              {cat.icon === "layers" && <svg viewBox="0 0 14 14"><path d="M7 2l5 2.5-5 2.5-5-2.5L7 2zM2 7l5 2.5L12 7M2 9.5L7 12l5-2.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>}
                              {cat.icon === "check" && <svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M4.5 7l1.8 1.8L9.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                            </span>
                            <span className="df-filter-cat-label">{cat.label}</span>
                            {cat.activeCount > 0 && <span className="df-filter-cat-count">{cat.activeCount}</span>}
                            <svg className="df-filter-cat-chevron" viewBox="0 0 8 14" aria-hidden="true"><path d="M2 2l4 5-4 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          </button>
                        ))}
                        {effectiveFilterCategories.length === 0 && <div className="df-filter-empty">{props.lang === "zh" ? "\u6682\u65e0\u53ef\u7528\u7b5b\u9009" : "No filters available"}</div>}
                      </div>
                      {hasActiveFilters && (
                        <button type="button" className="df-filter-reset" onClick={clearAllFilters}>
                          {props.lang === "zh" ? "\u6e05\u9664\u5168\u90e8" : "Clear all"}
                        </button>
                      )}
                      {activeFilterCategory && (
                        <div
                          className="df-filter-flyout-panel"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="df-filter-options-view">
                            <div className="df-filter-options-title">{effectiveFilterCategories.find((cat) => cat.key === activeFilterCategory)?.label}</div>
                            {(filterOptionsByCategory[activeFilterCategory] || []).map((option) => (
                              <label key={option.value} className={`df-filter-option${option.checked ? " checked" : ""}`}>
                                <input type={option.inputType || "checkbox"} checked={option.checked} onChange={option.onToggle} />
                                {option.dotColor && <span className="df-filter-option-dot" style={{ background: option.dotColor }} />}
                                <span>{option.label}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
              )}
  </>);
  const zh = props.lang === "zh";
  const taskViewEmpty = !props.demo && viewMode !== "metrics" && viewFilteredTasks.length === 0;
  const filtersHideTasks = taskViewEmpty && activeFilterChips.length > 0 && safeTasks.length > 0;
  const clearMetricFilters = () => {
    setMetricRange("today");
    setMetricGroup("project");
    setMetricHabit("include");
    setMetricCompletion("all");
    setMetricsProjectFilter([]);
  };
  return (
    <div ref={viewRef} className={`df-planning df-shelf-view${props.compact ? " compact-layout" : ""}`}>
      {dialog.host}
      <section className={`df-planning-main is-view-${viewMode}`}>
        {props.filterAnchor && createPortal(projectFilters, props.filterAnchor)}
        <div className="df-planning-content">
          {taskViewEmpty && (filtersHideTasks || viewMode !== "tree" || safeProjects.length === 0) && !dragNode && !planningDragTask && (
            <EmptyState announce title={filtersHideTasks ? (zh ? "没有符合筛选条件的任务" : "No tasks match these filters")
              : viewMode === "tree" && props.onProjectCreate && !props.demo
                ? (zh ? "点上方的「+」新建项目" : 'Click "+" above to create a project')
                : (zh ? "这里还没有任务" : "No tasks here yet")}>
              {filtersHideTasks ? <Button onClick={clearAllFilters}>{zh ? "清除筛选" : "Clear filters"}</Button>
                : viewMode === "tree" && props.onProjectCreate ? <Button onClick={props.onProjectCreate}>{zh ? "新建项目" : "New project"}</Button>
                : viewMode !== "tree" && <Button onClick={() => props.onTaskCreate("")}>{zh ? "添加任务" : "Add task"}</Button>}
            </EmptyState>
          )}
              {viewMode === "metrics" && (
                <MetricsHeaderSlot slot="filters">
                  <div className="df-metric-filter-anchor">
                    <button type="button" className="df-icon-action df-metric-filter-trigger" ref={metricTrigger}
                      aria-label={zh?"指标筛选":"Metrics filters"} title={zh?"指标筛选":"Metrics filters"}
                      aria-haspopup="dialog" aria-expanded={metricsFilterOpen} aria-controls={metricsFilterOpen?metricFilterDialogId:undefined}
                      onClick={() => setMetricsFilterOpen(open=>!open)}>
                      <UiFilterIcon size={17}/>{metricActiveChips.length>0&&<b>{metricActiveChips.length}</b>}
                    </button>
                    {metricsFilterOpen&&<div ref={metricPopover} id={metricFilterDialogId} className="ui-context-panel ui-popover navo-menu-surface df-metric-filter-popover"
                      role="dialog" aria-label={zh?"筛选统计":"Filter metrics"}
                      onMouseMove={e=>{metricHoverPrevRef.current={x:e.clientX,y:e.clientY};}}
                      onMouseLeave={()=>{clearMetricHoverTimer();metricHoverPrevRef.current=null;}}
                      onBlur={e=>{
                        if(e.relatedTarget instanceof Node&&!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==metricTrigger.current)setMetricsFilterOpen(false);
                      }}>
                      <div className="df-metric-filter-categories">
                        {([
                          ["range",zh?"时间范围":"Range"],["group",zh?"分组方式":"Group by"],["project",zh?"项目":"Projects"],
                          ["completion",zh?"完成状态":"Completion"],["habit",zh?"习惯":"Habits"],["metric",zh?"显示指标":"Metric"]
                        ] as Array<[typeof metricsFilterCategory,string]>).filter(([key])=>!metricsProjectId||key!=="project").map(([key,label])=>(
                          <Button className="navo-menu-option" key={key} aria-pressed={metricsFilterCategory===key} onFocus={()=>setMetricsFilterCategory(key)}
                            onMouseEnter={e=>hoverMetricCategory(key,e)} onClick={()=>{clearMetricHoverTimer();setMetricsFilterCategory(key);}}>
                            <span>{label}</span><UiChevronRightIcon size={14}/>
                          </Button>
                        ))}
                        {metricActiveChips.length>0&&<Button className="navo-menu-option" onClick={clearMetricFilters}>{zh?"清除全部":"Clear all"}</Button>}
                      </div>
                      <React.Suspense fallback={null}><MetricsFilterChoices lang={props.lang} category={metricsFilterCategory}
                        range={metricsRangePreset} group={metricsGroupBy} display={metricsDisplayMetric} habit={metricsHabitMode}
                        completion={metricsCompletion} customStart={metricsCustomStart} customEnd={metricsCustomEnd}
                        groups={groupOptions} projects={safeProjects} selected={metricsProjectFilter} locked={!!metricsProjectId}
                        onRange={setMetricRange} onGroup={setMetricGroup} onDisplay={setMetricDisplay} onHabit={setMetricHabit}
                        onCompletion={setMetricCompletion} onProject={id=>id===undefined?setMetricsProjectFilter([]):toggleArray(setMetricsProjectFilter,id)}
                        onStart={value=>{setMetricsCustomStart(value);updateMetricsSetting({metricsCustomStart:value});}}
                        onEnd={value=>{setMetricsCustomEnd(value);updateMetricsSetting({metricsCustomEnd:value});}}/></React.Suspense>
                    </div>}
                  </div>
                </MetricsHeaderSlot>
              )}
            <div className="df-tree-wrap">
          {(viewMode === "tree" || viewMode === "list") && activeFilterChips.length > 0 && (
            <div className="df-active-filter-bar" role="region" aria-label={props.lang === "zh" ? "已启用筛选" : "Active filters"}>
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="df-active-filter-chip"
                  onClick={chip.onClear}
                  title={props.lang === "zh" ? "\u79fb\u9664\u7b5b\u9009" : "Remove filter"}
                >
                  <span className="df-active-filter-chip-label">{chip.label}</span>
                  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
                </button>
              ))}
              <button type="button" className="df-active-filter-clear" onClick={clearAllFilters}>
                {props.lang === "zh" ? "\u6e05\u9664\u5168\u90e8" : "Clear all"}
              </button>
            </div>
          )}

          {viewMode === "metrics" && (
            <section className="df-metrics-view" aria-label={props.lang === "zh" ? "时间占比" : "Time allocation metrics"}>


              <div className="df-active-filter-bar df-metrics-chip-bar" role="region" aria-label={props.lang === "zh" ? "指标筛选" : "Metric filters"}>
                <button
                  type="button"
                  className="df-active-filter-chip"
                  onClick={() => { setMetricsFilterCategory("range"); setMetricsFilterOpen(true); }}
                  title={props.lang === "zh" ? "点击修改统计时间范围" : "Click to change metrics time range"}
                >
                  <span className="df-active-filter-chip-label">{metricRangeLabel}</span>
                </button>
                {metricActiveChips.map((chip) => (
                  <button key={chip.key} type="button" className="df-active-filter-chip" onClick={chip.onClear}>
                    <span className="df-active-filter-chip-label">{chip.label}</span>
                    <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
                  </button>
                ))}
              </div>

              <React.Suspense fallback={<div className="df-metrics-empty" role="status">{props.lang === "zh" ? "正在加载指标…" : "Loading metrics…"}</div>}>
              <MetricsInsights key={props.analyticsScope || "demo"} scope={props.analyticsScope} readingLibrary={props.readingLibrary} data={props.data} referenceDate={props.referenceDate} dayStartTime={props.dayStartTime} weekStartsOn={props.weekStartsOn} engagementEnabled={props.engagementEnabled} onEnableEngagement={!metricsProjectId && props.onMetricsSettingsChange ? () => props.onMetricsSettingsChange?.({ coreEngagementEnabled: true }) : undefined} projectIds={effectiveMetricsProjectIds} projectScoped={Boolean(metricsProjectId)} habitMode={metricsHabitMode} completion={metricsCompletion} lang={props.lang}
                query={{range:metricsRangePreset,customStart:metricsCustomStart,customEnd:metricsCustomEnd,group:metricsGroupBy,display:metricsDisplayMetric,habit:metricsHabitMode,completion:metricsCompletion,projects:effectiveMetricsProjectIds}}
                onApplyQuery={(q:MetricsQuery)=>{setMetricsRangePreset(q.range);setMetricsCustomStart(q.customStart);setMetricsCustomEnd(q.customEnd);setMetricsGroupBy(q.group);setMetricsDisplayMetric(q.display);setMetricsHabitMode(q.habit);setMetricsCompletion(q.completion);if (!metricsProjectId) setMetricsProjectFilter(q.projects);updateMetricsSetting({metricsRangePreset:q.range,metricsCustomStart:q.customStart,metricsCustomEnd:q.customEnd,metricsGroupBy:q.group,metricsDisplayMetric:q.display,metricsIncludeHabits:q.habit,metricsCompletionFilter:q.completion});}}/>

              </React.Suspense>
            </section>
          )}

          {(viewMode === "kanban" || viewMode === "eisenhower") && (() => {
            const zh = props.lang === "zh";
            const kanban = viewMode === "kanban";
            const matrixAxisLabels: Record<string, { zh: string; en: string }> = {
              q1: { zh: "重要且紧急", en: "Important & urgent" },
              q2: { zh: "重要不紧急", en: "Important, not urgent" },
              q3: { zh: "紧急不重要", en: "Urgent, not important" },
              q4: { zh: "不重要不紧急", en: "Neither urgent nor important" },
            };
            const groups = taskBoardGroups.filter(({ target }) => target.kind !== "workflow" || !target.completed || props.showCompleted);
            const hiddenDoneCount = kanban && !props.showCompleted
              ? viewFilteredTasks.filter((task) => task.completed).length
              : 0;
            return <>
              {!kanban && (
                <p className="df-matrix-rule-hint" style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 8px" }}>
                  {zh ? "按重要程度与紧急程度自动分组，可拖动卡片调整象限。" : "Grouped by importance & urgency; drag cards between quadrants."}
                </p>
              )}
              <div className={kanban ? "df-kanban-board" : "df-eisenhower-grid"}>
                {groups.map(({ id: key, label }) => {
                  const cards = orderPlanningTasks(viewFilteredTasks.filter((task) => planningContainer(task) === key));
                  const hours = cards.reduce((sum, task) => sum + (task.estimatedHours || 0), 0);
                  const axis = !kanban ? matrixAxisLabels[key] : undefined;
                  return <div key={key} className={kanban ? "df-kanban-column" : "df-eisenhower-quadrant"} data-planning-group={key}>
                    <div className={kanban ? "df-kanban-column-header" : "df-eisenhower-quadrant-header"}>
                      <span>{label[props.lang]}</span>
                      {axis && <small style={{ marginInlineStart: 6, opacity: 0.8 }}>{zh ? axis.zh : axis.en}</small>}
                      <small>{cards.length}</small>
                      {hours > 0 && <em className="df-kanban-column-duration">{formatDuration(hours)}</em>}
                    </div>
                    <div className={kanban ? "df-kanban-card-list" : "df-eisenhower-task-list"}>
                      {cards.map(renderPlanningTask)}
                      {props.demo && cards.length === 0 && <div className="df-eisenhower-empty">{zh ? "暂无任务" : "No tasks"}</div>}
                    </div>
                  </div>;
                })}
                {kanban && !props.showCompleted && (
                  <div className="df-kanban-column" data-planning-group="done-collapsed">
                    <div className="df-kanban-column-header">
                      <span>{zh ? "已完成" : "Done"}</span>
                      <small>{hiddenDoneCount > 0 ? hiddenDoneCount : (zh ? "已隐藏" : "Hidden")}</small>
                    </div>
                    <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "6px 0 0" }}>
                      {zh ? "点击顶部「已完成」按钮显示已完成列。" : "Toggle Done in the header to show completed tasks."}
                    </p>
                  </div>
                )}
              </div>
            </>;
          })()}

          {viewMode === "list" && <div className="df-kanban-card-list" data-planning-group="list">
            {orderPlanningTasks(viewFilteredTasks).map(renderPlanningTask)}
          </div>}

          {viewMode === "tree" && (
          <div
            className={`df-tree${dragNode ? " is-tree-dragging" : ""}`}
            ref={treeRef}
            onPointerDown={(event) => {
              if(event.button!==0)return;
              const origin = event.target as HTMLElement;
              if (origin.closest("button:not([data-project-title]), input, textarea, select, [contenteditable='true']")) return;
              const node = origin.closest<HTMLElement>("[data-node-type][data-node-id]");
              if (!node) return;
              const source = { kind: node.dataset.nodeType as TreeNodeKind, id: node.dataset.nodeId || "" };
              const task = source.kind === "task" && safeTasks.find((item) => item.id === source.id);
              if (task && event.pointerType === "touch" && props.onTouchScheduleDrag) props.onTouchScheduleDrag(event, task);
              else beginTreeDrag(event, source);
            }}
          >
            {svgLines}
            {visibleProjects.map(({ project, tasks }) => (
              <React.Fragment key={project.id}>
                <div className="df-category-branch" data-project-id={project.id}>
                  <PlanningProjectNode
                compact={props.compact}
                demo={props.demo}
                    lang={props.lang}
                    project={project}
                    taskCount={tasks.length}
                    collapsed={Boolean(props.collapsed.has(project.id))}
                    onToggleCollapse={() => { if (!shouldSuppressTaskClick()) props.onSetProjectFold(project.id, !props.collapsed.has(project.id)); }}
                    onOpen={() => { if (!shouldSuppressTaskClick()) props.onProjectEdit(project); }}
                    onAddTask={() => props.onTaskCreate(project.id)}
                    onComplete={props.demo ? undefined : () => props.onProjectComplete?.(project.id)}
                    dragging={dragNode?.kind === "project" && dragNode.id === project.id}
                  />
                  {!props.collapsed.has(project.id) && (
                    <div className="df-project-tasks" data-empty-project-drop={tasks.length === 0 ? project.id : undefined}>
                      {!props.demo && tasks.length === 0 && activeFilterChips.length === 0 && !dragNode && (
                        <p className="df-tree-empty-hint">{zh ? "点上方的「+」添加待办任务" : 'Click "+" above to add a new open task'}</p>
                      )}
                      {tasks.map((task) => (
                        <div className="df-task-branch" key={task.id}>
                        <PlanningTaskNode
                          demo={props.demo}
                          lang={props.lang}
                          task={task}

                          projectColor={project.color || DEFAULT_PROJECT_COLOR}
                          collapsed={Boolean(collapsedSubtasks[task.id])}
                          onToggleCollapse={() => setCollapsedSubtasks((current) => ({ ...current, [task.id]: !current[task.id] }))}
                          onOpen={() => openTaskFromPlanning(task)}
                          onSchedule={props.onScheduleTask ? () => props.onScheduleTask?.(task) : undefined}
                          onToggleComplete={() => props.onTaskUpdate(task.id, workflowStatusForPatch(normalizeWorkflowStatus(task) === "done" ? "backlog" : "done"))}
                          onToggleSubtask={(subtaskId) => toggleSubtask(task.id, subtaskId)}
                          subtaskContent={renderTaskSubtasks(task)}
                          dragging={dragNode?.kind === "task" && dragNode.id === task.id}
                        />
                      </div>
                    ))}
                  </div>
                )}
                </div>
              </React.Fragment>
            ))}

            {!props.demo && archivedProjects.length > 0 && <details className="df-archived-projects">
              <summary>{props.lang === "zh" ? "已归档项目" : "Archived projects"}</summary>
              {archivedProjects.map(project => <Button key={project.id} variant="text" onClick={() => props.onProjectEdit(project)}>{project.title}</Button>)}
            </details>}

            {(!props.demo || unassigned.length > 0) && (
              <React.Fragment>
                <div className="df-category-branch" data-project-id="__unassigned__">
                <PlanningProjectNode
                compact={props.compact}
                demo={props.demo}
                  lang={props.lang}
                  project={createProjectShell(t(props.lang, "planning.unassignedTasks"))}
                  taskCount={unassigned.length}
                  collapsed={Boolean(props.collapsed.has("unassigned"))}
                  onToggleCollapse={() => { if (!shouldSuppressTaskClick()) props.onSetProjectFold("unassigned", !props.collapsed.has("unassigned")); }}
                  onOpen={() => {}}
                  onAddTask={() => props.onTaskCreate("")}
                />
                {!props.collapsed.has("unassigned") && (
                  <div className="df-project-tasks" data-empty-project-drop={unassigned.length === 0 ? "__unassigned__" : undefined}>
                    {unassigned.map((task) => (
                      <div className="df-task-branch" key={task.id}>
                        <PlanningTaskNode
                          demo={props.demo}
                          lang={props.lang}
                          task={task}

                          projectColor={DEFAULT_PROJECT_COLOR}
                          collapsed={Boolean(collapsedSubtasks[task.id])}
                          onToggleCollapse={() => setCollapsedSubtasks((current) => ({ ...current, [task.id]: !current[task.id] }))}
                          onOpen={() => openTaskFromPlanning(task)}
                          onSchedule={props.onScheduleTask ? () => props.onScheduleTask?.(task) : undefined}
                          onToggleComplete={() => props.onTaskUpdate(task.id, workflowStatusForPatch(normalizeWorkflowStatus(task) === "done" ? "backlog" : "done"))}
                          onToggleSubtask={(subtaskId) => toggleSubtask(task.id, subtaskId)}
                          subtaskContent={renderTaskSubtasks(task)}
                          dragging={dragNode?.kind === "task" && dragNode.id === task.id}
                        />
                      </div>
                    ))}
                  </div>
                )}
                </div>
              </React.Fragment>
            )}
          </div>
          )}
        </div>
        {props.presentationNote}
        </div>
      </section>

      {planningDragTask && !planningDragTask.snapped && (
        <TaskDragLayer
          layerRef={bindDragLayer}
          pointer={planningDragTask.pointer}
          sourceRect={planningDragTask.sourceRect}
          offset={planningDragTask.offset}
        >
          <PlanningCandidateCard task={planningDragTask.task} lang={props.lang} dragState="overlay"
            projectColor={projectColor(planningDragTask.task.projectId)}
            style={{ width: "100%", height: "100%", minHeight: 0 }} />
        </TaskDragLayer>
      )}
    </div>
  );
}
