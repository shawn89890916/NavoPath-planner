import { intentLabel, intents, taskIntent } from "./dailyIntent";
import type { ContextMenuItem as Item } from "../components/ContextMenu";
import {
  UiArchiveIcon,
  UiCalendarCheckIcon,
  UiCalendarClockIcon,
  UiCalendarDaysIcon,
  UiCalendarPlusIcon,
  UiCalendarXIcon,
  UiCheckIcon,
  UiChevronsDownUpIcon,
  UiChevronsUpDownIcon,
  UiCircleXIcon,
  UiClockIcon,
  UiCloseIcon,
  UiCopyIcon,
  UiFlagIcon,
  UiFolderIcon,
  UiFolderInputIcon,
  UiLayoutGridIcon,
  UiLayoutTemplateIcon,
  UiListChecksIcon,
  UiListTreeIcon,
  UiLocateIcon,
  UiMetricsIcon,
  UiMoreIcon,
  UiPaletteIcon,
  UiPauseIcon,
  UiPencilIcon,
  UiPlayIcon,
  UiPlusIcon,
  UiRepeatIcon,
  UiReturnIcon,
  UiRotateCcwIcon,
  UiSkipForwardIcon,
  UiSlidersIcon,
  UiSparklesIcon,
  UiSquareCheckIcon,
  UiTrashIcon,
  UiZapIcon,
} from "../components/UiIcons";
import type { Language, Project, Task } from "../types";
import { workspaceItemIcon } from "../components/workspaceItemIcon";
import { taskPaneVisibilityItems, timelineVisibilityItems, type VisibilityItem } from "../toolbar/workspaceCustomizeModel";
import type { ResolvedWorkspaceLayout, WorkspaceLayout } from "../toolbar/layoutScope";
import { addDays, addMonths } from "./recurrence";
import { normalizeEngagement } from "./engagement";

export type Command =
  | "complete"
  | "reopen"
  | "timer"
  | "details"
  | "copy"
  | "delete"
  | "plan"
  | "cancel"
  | "move"
  | "duration"
  | "customDuration"
  | "intent"
  | "candidateSchedule"
  | "planningSchedule"
  | "project"
  | "priority"
  | "engagement"
  | "due"
  | "unschedule"
  | "schedule"
  | "return"
  | "skip"
  | "toggleDay"
  | "ai"
  | "tree"
  | "locate"
  | "repeat"
  | "toProject"
  | "toHabit"
  | "new"
  | "allDay"
  | "place"
  | "template"
  | "now"
  | "view"
  | "color"
  | "expand"
  | "collapse"
  | "copyText"
  | "overview"
  | "archive"
  | "rename"
  | "addChild"
  | "toTask";
type Base = { lang: Language; run: (command: Command, value?: string) => void };
type Common = Base & { today: string; projects: Project[]; scheduled: boolean };
export type TaskKind = "candidate" | "scheduled" | "allDay" | "planning" | "month" | "readonly";
type TaskContext = Common & {
  task: Task;
  kind: TaskKind;
  candidate?: { label: string; options: number[] };
  minutes: number;
  running?: boolean;
  recommendation?: string;
  aiEnabled?: boolean;
  engagementEnabled?: boolean;
  habitsEnabled?: boolean;
  fixed?: boolean;
  canView?: boolean;
  tree?: boolean;
};
const separator: Item = { type: "separator" };
function kit({ lang, run }: Base) {
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const action = (label: string, command: Command, value?: string, props: Partial<Item> = {}): Item => ({
    type: "action",
    label,
    action: () => run(command, value),
    ...props,
  });
  const sub = (label: string, submenu: Item[], disabled = false, icon?: Item["icon"]): Item => ({
    type: "submenu",
    label,
    icon,
    submenu,
    disabled: disabled || !submenu.length,
  });
  const convert = (target: "task" | "project", habitsEnabled?: boolean) =>
    sub(t("转换为", "Convert to"), [
      target === "task"
        ? action(t("任务", "Task"), "toTask", undefined, { icon: UiSquareCheckIcon })
        : action(t("项目", "Project"), "toProject", undefined, { icon: UiFolderIcon }),
      ...(habitsEnabled ? [action(t("习惯", "Habit"), "toHabit", undefined, { icon: UiCalendarCheckIcon })] : []),
    ], false, UiRepeatIcon);
  const remove = (label = t("删除", "Delete")) =>
    action(label, "delete", undefined, { danger: true, icon: UiTrashIcon, shortcut: "Delete" });
  const header = (label: string): Item => ({ type: "header", label });
  return { t, action, sub, remove, header, convert };
}
function options(ctx: Common, task?: Task) {
  const { t, action, sub } = kit(ctx);
  const date = (offset: number) => addDays(ctx.today, offset);
  const dates = [
    t("今天", "Today"),
    t("明天", "Tomorrow"),
    t("后天", "In two days"),
    t("3 天后", "In three days"),
    t("下周", "Next week"),
    t("下个月", "Next month"),
  ];
  const moves = (offsets: number[]) =>
    offsets.map((i) => action(dates[i], "move", i === 5 ? addMonths(ctx.today, 1) : date(i === 4 ? 7 : i)));
  const durations = (current?: number, choices = [15, 30, 45, 60, 90, 120]) =>
    choices.map((m) =>
      action(m < 60 || m % 30 ? m + "m" : m / 60 + "h", "duration", String(m), {
        checked: current === undefined ? undefined : current === m,
      }),
    );
  const project = sub(
    task ? t("项目", "Project") : t("批量移动至项目", "Move to project"),
    [
      { id: "", title: t("未归类", "Unassigned"), color: undefined },
      ...ctx.projects.filter((p) => !p.completed && !p.archivedAt),
    ].map((p) =>
      action(p.title, "project", p.id, {
        colorDot: p.color,
        checked: task ? (task.projectId || "") === p.id : undefined,
      }),
    ),
    false,
    UiFolderInputIcon,
  );
  const priority = sub(
    task ? t("优先级", "Priority") : t("批量设置优先级", "Set priority"),
    ["high", "medium", "low", ""].map((value, i) =>
      action(t(["高", "中", "低", "无"][i], ["High", "Medium", "Low", "None"][i]), "priority", value, {
        checked: task ? (task.priority || "") === value : undefined,
      }),
    ),
    false,
    UiFlagIcon,
  );
  const due = sub(
    t("截止日期", "Due date"),
    [ctx.today, date(1), date((7 - new Date(ctx.today + "T12:00").getDay()) % 7), ""].map((d, i) =>
      action([dates[0], dates[1], t("本周末", "This weekend"), t("清除截止日期", "Clear due date")][i], "due", d, {
        checked: task ? task.dueDate === d : undefined,
      }),
    ),
    false,
    UiCalendarDaysIcon,
  );
  return { moves, durations, project, priority, due };
}
export function buildTaskContextMenu(ctx: TaskContext): Item[] {
  const { t, action, sub, remove, header, convert } = kit(ctx);
  const { task, kind, minutes, fixed } = ctx;
  const details = action(t("打开详情", "Open details"), "details", undefined, { icon: UiPencilIcon, shortcut: "Enter" });
  if (kind === "readonly")
    return [
      header(task.title),
      ...(ctx.canView ? [details] : []),
      action(t("复制标题与时间", "Copy title and time"), "copyText", undefined, { icon: UiCopyIcon }),
    ];
  const o = options(ctx, task);
  const timed = kind === "scheduled" || kind === "allDay" || (kind === "month" && ctx.scheduled);
  const items = [
    action(
      task.completed ? t("取消完成", "Mark incomplete") : t("标记完成", "Mark complete"),
      task.completed ? "reopen" : "complete",
      undefined,
      { icon: task.completed ? UiRotateCcwIcon : UiCheckIcon, shortcut: "X" },
    ),
    action(ctx.running ? t("暂停计时", "Pause timer") : t("开始专注计时", "Start focus timer"), "timer", undefined, {
      icon: ctx.running ? UiPauseIcon : UiPlayIcon,
      shortcut: "F",
    }),
    details,
    separator,
  ];
  if (kind === "candidate" && !task.completed) {
    const selected = taskIntent(task, ctx.today);
    items.push(sub(t("计划日期", "Planned date"), intents.map(intent =>
      action(intentLabel(intent, ctx.lang), "intent", intent, { checked: selected === intent })
    ), false, UiCalendarDaysIcon));
  }
  if (kind === "planning")
    items.push(action(
      ctx.scheduled ? t("查看安排", "View schedule") : t("安排时间…", "Schedule…"),
      "planningSchedule",
      undefined,
      { icon: UiCalendarClockIcon },
    ));
  if (timed) {
    items.push(
      sub(
        t("调整时长", "Duration"),
        [
          ...o.durations(minutes),
          action("+15m", "duration", String(Math.min(1440, minutes + 15)), { disabled: minutes >= 1440 }),
          action("−15m", "duration", String(minutes - 15), { disabled: minutes <= 15 }),
        ],
        fixed,
        UiClockIcon,
      ),
      sub(
        t("改期 / 移动", "Reschedule"),
        [
          ...o.moves([1, 2, 4]),
          action(
            kind === "allDay" || !task.scheduledStart
              ? t("改为时段", "Set start time")
              : t("转为全天任务", "Make all-day"),
            "toggleDay",
            undefined,
            { icon: UiClockIcon },
          ),
        ],
        fixed,
        UiCalendarClockIcon,
      ),
    );
    if (!task.completed)
      items.push(
        sub(
          t("未完成处理", "Incomplete task"),
          [
            action(t("放回候选区并标未完成", "Return as unfinished"), "return", undefined, { icon: UiReturnIcon }),
            action(t("标记跳过", "Skip"), "skip", undefined, { icon: UiSkipForwardIcon }),
            ...o.moves([1]).map((item) => ({ ...item, icon: UiCalendarClockIcon })),
          ],
          fixed,
          UiCircleXIcon,
        ),
      );
  } else {
    if (ctx.candidate) items.push(action(ctx.candidate.label, "candidateSchedule", undefined, { icon: UiCalendarClockIcon, shortcut: "S" }));
    if (!ctx.scheduled && !ctx.candidate)
      items.push(
        action(
          ctx.recommendation ? t("安排到 ", "Schedule at ") + ctx.recommendation : t("快速安排", "Quick schedule"),
          "schedule",
          undefined,
          { icon: UiCalendarCheckIcon, shortcut: "Shift+S" },
        ),
        sub(t("安排到", "Schedule on"), o.moves([1, 2, 3, 4, 5]), false, UiCalendarClockIcon),
      );
    else if (ctx.scheduled) items.push(sub(t("改期", "Reschedule"), o.moves([0, 1, 2, 4]), fixed, UiCalendarClockIcon));
    const estimates = o.durations(minutes, ctx.candidate?.options);
    if (kind === "planning" || ctx.candidate) estimates.push(action(t("自定义时长…", "Custom duration…"), "customDuration", undefined, { icon: UiClockIcon }));
    items.push(sub(t("预估时长", "Estimate"), estimates, false, UiClockIcon), o.due);
  }
  if (ctx.scheduled) items.push(action(t("取消安排", "Unschedule"), "unschedule", undefined, { icon: UiCalendarXIcon, shortcut: "U" }));
  items.push(separator, o.project, o.priority);
  if (ctx.engagementEnabled)
    items.push(
      sub(
        t("投入度", "Engagement"),
        [100, 80, 60, 40, 20].map((n) =>
          action(n + "%", "engagement", String(n), { checked: normalizeEngagement(task.engagement) === n }),
        ),
        false,
        UiZapIcon,
      ),
    );
  if (kind === "planning")
    items.push(
      action(t("编辑名称", "Rename"), "rename", undefined, { icon: UiPencilIcon }),
      action(t("添加子任务", "Add subtask"), "addChild", undefined, { icon: UiPlusIcon }),
    );
  const more = [action(t("复制任务", "Duplicate task"), "copy", undefined, { icon: UiCopyIcon, shortcut: "Shift+D" })];
  if (ctx.aiEnabled)
    more.push(action(t("AI 拆解子任务", "Generate subtasks with AI"), "ai", undefined, { icon: UiSparklesIcon }));
  if (ctx.tree) more.push(action(t("在项目树中定位", "Show in project tree"), "tree", undefined, { icon: UiListTreeIcon }));
  if (ctx.scheduled) more.push(action(t("在时间轴中定位", "Show on timeline"), "locate", undefined, { icon: UiLocateIcon }));
  more.push(action(t("设置重复", "Set repeat"), "repeat", undefined, { icon: UiRepeatIcon }));
  return [...items, sub(t("更多", "More"), more, false, UiMoreIcon), convert("project", ctx.habitsEnabled), separator, remove()];
}
export function buildBatchTaskContextMenu(ctx: Common & { count: number }): Item[] {
  const { header, t, action, sub, remove } = kit(ctx),
    o = options(ctx),
    n = ctx.count;
  return [
    header(t("已选 " + n + " 项任务", n + " tasks selected")),
    action(t("全部标记完成", "Mark all complete"), "complete", undefined, { icon: UiCheckIcon }),
    action(t("全部标为未完成", "Mark all incomplete"), "reopen", undefined, { icon: UiRotateCcwIcon }),
    action(t("AI 智能安排所选任务", "Auto-schedule selected tasks"), "plan", undefined, { icon: UiSparklesIcon }),
    separator,
    sub(t("批量改期", "Reschedule tasks"), o.moves([0, 1, 2, 4]), false, UiCalendarClockIcon),
    o.project,
    o.priority,
    sub(t("批量设置预估时长", "Set estimate"), o.durations(), false, UiClockIcon),
    action(t("批量取消安排", "Unschedule tasks"), "unschedule", undefined, { disabled: !ctx.scheduled, icon: UiCalendarXIcon }),
    separator,
    remove(t("批量删除", "Delete tasks") + " (" + n + ")"),
    action(t("取消选择", "Clear selection"), "cancel", undefined, { shortcut: "Esc", icon: UiCloseIcon }),
  ];
}
export function buildTimelineSlotContextMenu(
  ctx: Base & {
    date: string;
    startTime: string;
    view: string;
    candidates: { id: string; title: string; color?: string; minutes: number }[];
    templates: { id: string; title: string }[];
  },
): Item[] {
  const { header, t, action, sub } = kit(ctx);
  return [
    header(ctx.date + " · " + ctx.startTime),
    action(t("在此时间新建任务", "New task") + " (" + ctx.startTime + ")", "new", undefined, { icon: UiPlusIcon }),
    action(t("新建全天任务", "New all-day task"), "allDay", undefined, { icon: UiCalendarPlusIcon }),
    sub(
      t("把候选任务放到这里", "Schedule a candidate here"),
      ctx.candidates
        .slice(0, 8)
        .map((c) => action(c.title, "place", c.id, { colorDot: c.color, meta: c.minutes + "m" })),
      false,
      UiListChecksIcon,
    ),
    sub(
      t("应用排程模板", "Apply schedule template"),
      ctx.templates.map((c) => action(c.title, "template", c.id)),
      false,
      UiLayoutTemplateIcon,
    ),
    separator,
    action(t("回到现在", "Go to now"), "now", undefined, { icon: UiLocateIcon, shortcut: "T" }),
    sub(
      t("切换视图", "Switch view"),
      ["daily", "3day", "weekly", "month"].map((v, i) =>
        action(t(["日", "三日", "周", "月"][i], ["Day", "Three days", "Week", "Month"][i]), "view", v, {
          checked: v === ctx.view,
          shortcut: ["D", "2", "W", "M"][i],
        }),
      ),
      false,
      UiLayoutGridIcon,
    ),
  ];
}
export function buildProjectContextMenu(ctx: Base & { project?: Project; colors: string[]; habitsEnabled?: boolean }): Item[] {
  const { t, action, sub, remove, convert } = kit(ctx),
    p = ctx.project;
  const items = [
    action(t("新建任务", "New task"), "new", undefined, { icon: UiPlusIcon }),
    action(t("智能安排本项目全部任务", "Auto-schedule project tasks"), "plan", undefined, { icon: UiSparklesIcon }),
  ];
  if (p) {
    items.push(
      action(t("编辑项目", "Edit project"), "details", undefined, { icon: UiPencilIcon }),
      sub(
        t("更改颜色", "Change color"),
        ctx.colors.map((c) => action(c, "color", c, { colorDot: c, checked: p.color === c })),
        false,
        UiPaletteIcon,
      ),
    );
    if (!p.completed) items.push(action(t("完成项目", "Complete project"), "complete", undefined, { icon: UiCheckIcon }));
    items.push(convert("task", ctx.habitsEnabled));
  }
  items.push(
    separator,
    action(t("展开全部项目", "Expand all projects"), "expand", undefined, { icon: UiChevronsUpDownIcon }),
    action(t("折叠全部项目", "Collapse all projects"), "collapse", undefined, { icon: UiChevronsDownUpIcon }),
  );
  if (p) items.push(separator, remove(t("删除项目", "Delete project")));
  return items;
}

export { prepareTaskChange, batchUpdateTasks, removeProject, operationKind, operationLabel, taskText } from "./menuOperations";
export { readTemplatePeriods } from "./scheduleTemplates";
export function readOnlyText(lang: Language, text: string, copy: (value: string) => Promise<void>) {
  const { header, action, t } = kit({ lang, run: () => copy(text) });
  return [header(text), action(t("复制标题与时间", "Copy title and time"), "copyText", undefined, { icon: UiCopyIcon })];
}

export function buildSubtaskContextMenu(
  ctx: Common & { task: Task; count: number; done: boolean; canSchedule: boolean },
): Item[] {
  const { t, action, header, remove } = kit(ctx);
  const o = options(ctx, ctx.count > 1 ? undefined : ctx.task);
  const n = ctx.count;
  const items =
    n > 1
      ? [
          header(t("已选 " + n + " 项子任务", n + " subtasks selected")),
          action(t("全部标记完成", "Mark all complete"), "complete", undefined, { icon: UiCheckIcon }),
          action(t("全部标为未完成", "Mark all incomplete"), "reopen", undefined, { icon: UiRotateCcwIcon }),
        ]
      : [
          action(
            ctx.done ? t("取消完成", "Mark incomplete") : t("标记完成", "Mark complete"),
            ctx.done ? "reopen" : "complete",
            undefined,
            { icon: ctx.done ? UiRotateCcwIcon : UiCheckIcon },
          ),
          action(t("编辑名称", "Rename"), "rename", undefined, { icon: UiPencilIcon }),
          action(t("添加子任务", "Add subtask"), "addChild", undefined, { icon: UiPlusIcon }),
        ];
  if (n === 1 && ctx.canSchedule) items.push(action(t("安排", "Schedule"), "schedule", undefined, { icon: UiCalendarClockIcon }));
  items.push(
    o.due,
    { ...o.project, label: t("移动父任务至项目", "Move parent task to project") },
    separator,
    remove(n > 1 ? t("删除所选子任务", "Delete selected subtasks") : t("删除子任务", "Delete subtask")),
  );
  if (n > 1) items.push(action(t("取消选择", "Clear selection"), "cancel", undefined, { shortcut: "Esc", icon: UiCloseIcon }));
  return items;
}
export function buildMonthDayContextMenu(ctx: Base & { date: string; past: boolean }): Item[] {
  const { t, action, header } = kit(ctx);
  return [
    header(ctx.date),
    action(t("在此日新建任务", "New task on this day"), "new", undefined, { icon: UiPlusIcon }),
    action(t("打开日视图", "Open day view"), "view", undefined, { icon: UiCalendarDaysIcon, shortcut: "D" }),
    action(t("智能安排该日", "Auto-schedule this day"), "plan", undefined, { disabled: ctx.past, icon: UiSparklesIcon }),
  ];
}
function expansionAction(ctx: Base & { expanded: boolean }): Item {
  const { t, action } = kit(ctx);
  return action(
    ctx.expanded ? t("收起", "Collapse") : t("展开", "Expand"),
    ctx.expanded ? "collapse" : "expand", undefined,
    { icon: ctx.expanded ? UiChevronsDownUpIcon : UiChevronsUpDownIcon },
  );
}
export function buildHabitGroupContextMenu(ctx: Base & { expanded: boolean }): Item[] {
  const { t, action } = kit(ctx);
  return [
    action(t("习惯概览", "Habit overview"), "overview", undefined, { icon: UiMetricsIcon }),
    expansionAction(ctx),
  ];
}
export function buildReadingGroupContextMenu(ctx: Base & { expanded: boolean; canOpen: boolean }): Item[] {
  const { t, action } = kit(ctx);
  return [
    action(t("打开书架", "Open library"), "view", undefined, { disabled: !ctx.canOpen, icon: UiFolderIcon }),
    expansionAction(ctx),
  ];
}
export function buildReadingBookContextMenu(ctx: Base & { busy: boolean; expanded: boolean; canAdd: boolean }): Item[] {
  const { t, action } = kit(ctx);
  return [
    action(ctx.expanded ? t("收起详情", "Hide details") : t("查看详情", "View details"), "view", undefined, { icon: UiListChecksIcon }),
    action(t("编辑进度", "Edit progress"), "details", undefined, { disabled: ctx.busy, icon: UiPencilIcon }),
    ...(ctx.canAdd ? [action(t("添加阅读任务", "Add reading task"), "new", undefined, { disabled: ctx.busy, icon: UiPlusIcon })] : []),
    separator,
    action(t("删除书籍", "Delete book"), "delete", undefined, { disabled: ctx.busy, danger: true, icon: UiTrashIcon }),
  ];
}
export function buildProjectProgressContextMenu(ctx: { lang: Language; onOpen: () => void; onDelete: () => void }): Item[] {
  const t = (zh: string, en: string) => (ctx.lang === "zh" ? zh : en);
  return [
    { type: "action", label: t("项目详情", "Project details"), icon: UiFolderIcon, action: ctx.onOpen },
    separator,
    { type: "action", label: t("从时间轴移除", "Remove from timeline"), icon: UiTrashIcon, danger: true, action: ctx.onDelete },
  ];
}
export function buildHabitContextMenu(ctx: Base & { done: boolean; available: boolean }): Item[] {
  const { t, action } = kit(ctx);
  return [
    action(
      ctx.done ? t("取消今日打卡", "Undo today’s check-in") : t("今日打卡", "Check in today"),
      ctx.done ? "reopen" : "complete",
      undefined,
      { disabled: !ctx.available, icon: ctx.done ? UiRotateCcwIcon : UiCheckIcon },
    ),
    action(t("编辑习惯", "Edit habit"), "details", undefined, { icon: UiPencilIcon }),
    action(t("习惯概览", "Habit overview"), "overview", undefined, { icon: UiMetricsIcon }),
    separator,
    action(t("转换为任务", "Convert to task"), "toTask", undefined, { icon: UiSquareCheckIcon }),
    action(t("转换为项目", "Convert to project"), "toProject", undefined, { icon: UiFolderIcon }),
    action(t("归档习惯", "Archive habit"), "archive", undefined, { danger: true, icon: UiArchiveIcon }),
  ];
}
function regionCustomizeMenu(lang: Language, items: VisibilityItem[], onCustomize: () => void): Item[] {
  const zh = lang === "zh";
  return [
    {
      type: "submenu",
      label: zh ? "编辑显示项" : "Edit visible items",
      icon: UiListChecksIcon,
      submenu: items.map((item) => ({
        type: "action" as const,
        label: item.label,
        icon: workspaceItemIcon(item.id),
        checked: item.checked,
        keepOpen: true,
        action: item.toggle,
      })),
    },
    { type: "action", label: zh ? "自定义图标…" : "Customize icons…", icon: UiSlidersIcon, action: onCustomize },
  ];
}

export function buildTaskPaneRegionMenu(ctx: {
  lang: Language;
  layout?: ResolvedWorkspaceLayout;
  readingEnabled?: boolean;
  habitsEnabled?: boolean;
  groups?: readonly { id: string; name: string }[];
  onUpdate: (patch: WorkspaceLayout) => void;
  onCustomize: () => void;
}): Item[] {
  return regionCustomizeMenu(ctx.lang, taskPaneVisibilityItems(ctx), ctx.onCustomize);
}

export function buildTimelineCustomizeItems(ctx: {
  lang: Language;
  layout?: ResolvedWorkspaceLayout;
  onUpdate: (patch: WorkspaceLayout) => void;
  onCustomize: () => void;
}): Item[] {
  return regionCustomizeMenu(ctx.lang, timelineVisibilityItems(ctx), ctx.onCustomize);
}

export { prepareSubtasks } from "./menuOperations";
