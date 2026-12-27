import type {
  Language,
  TaskPaneActionId,
  TaskPaneSectionId,
  TimelineControlId,
  TaskPaneCustomizeConfig,
  TimelineCustomizeConfig,
} from "../types";
import type { ResolvedWorkspaceLayout, WorkspaceLayout } from "./layoutScope";

export const actions: TaskPaneActionId[] = ["group-by-project", "completed-toggle", "ai-plan", "collapse-panel"];
export const controls: TimelineControlId[] = ["view-switch", "add-fab", "ai-fab"];
const sections: TaskPaneSectionId[] = ["ordinary", "reading", "habits"];
const isSection = (id: TaskPaneSectionId) => sections.includes(id) || /^plugin-group:[^\s]{1,200}$/.test(id);

export function workspaceItemLabel(id: string, lang: Language, groups?: readonly { id: string; name: string }[]): string {
  const zh = lang === "zh";
  switch (id) {
    case "ordinary": return zh ? "常规任务" : "Tasks";
    case "reading": return zh ? "阅读" : "Reading";
    case "habits": return zh ? "习惯" : "Habits";
    case "group-by-project": return zh ? "按项目分类" : "Group by project";
    case "completed-toggle": return zh ? "已完成筛选" : "Completed filter";
    case "ai-plan": return zh ? "AI 规划今日" : "AI plan today";
    case "collapse-panel": return zh ? "折叠任务区" : "Collapse task pane";
    case "view-switch": return zh ? "视图切换" : "View switcher";
    case "add-fab": return zh ? "快速添加" : "Quick add";
    case "ai-fab": return zh ? "AI 按钮" : "AI button";
    case "intent": return zh ? "快捷计划日期条" : "Planned date bar";
    default: return groups?.find((g) => `plugin-group:${g.id}` === id)?.name ?? id;
  }
}

export type VisibilityItem = { id: string; label: string; checked: boolean; toggle: () => void };

export function taskPaneVisibilityItems({
  lang,
  layout,
  readingEnabled,
  habitsEnabled,
  groups = [],
  onUpdate,
}: {
  lang: Language;
  layout?: ResolvedWorkspaceLayout;
  readingEnabled?: boolean;
  habitsEnabled?: boolean;
  groups?: readonly { id: string; name: string }[];
  onUpdate: (patch: WorkspaceLayout) => void;
}): VisibilityItem[] {
  const zh = lang === "zh";
  const pluginIds = groups.map((group) => `plugin-group:${group.id}` as const);
  const task = normalizeTaskPane(layout?.taskPaneLayout, pluginIds);
  const sectionIds: TaskPaneSectionId[] = [
    ...(readingEnabled ? ["reading" as const] : []),
    ...(habitsEnabled ? ["habits" as const] : []),
    ...pluginIds,
  ];
  return [
    ...sectionIds.map((id) => ({
      id,
      label: workspaceItemLabel(id, lang, groups),
      checked: !task.hiddenSections.includes(id),
      toggle: () => onUpdate({ taskPaneLayout: { ...task, hiddenSections: toggleHidden(task.hiddenSections, id) } }),
    })),
    ...task.actionOrder.map((id) => ({
      id,
      label: workspaceItemLabel(id, lang),
      checked: !task.hiddenActions.includes(id),
      toggle: () => onUpdate({ taskPaneLayout: { ...task, hiddenActions: toggleHidden(task.hiddenActions, id) } }),
    })),
    {
      id: "intent",
      label: workspaceItemLabel("intent", lang),
      checked: layout?.showIntentFilterBar === true,
      toggle: () => onUpdate({ showIntentFilterBar: layout?.showIntentFilterBar !== true }),
    },
    {
      id: "task-pane-side",
      label: zh ? "任务区置于右侧" : "Dock task pane right",
      checked: layout?.taskPaneSide === "right",
      toggle: () => onUpdate({ taskPaneSide: layout?.taskPaneSide === "right" ? "left" : "right" }),
    },
  ];
}

export function timelineVisibilityItems({
  lang,
  layout,
  onUpdate,
}: {
  lang: Language;
  layout?: ResolvedWorkspaceLayout;
  onUpdate: (patch: WorkspaceLayout) => void;
}): VisibilityItem[] {
  const zh = lang === "zh";
  const timeline = normalizeTimeline(layout?.timelineLayout);
  return [
    ...controls.map((id) => ({
      id,
      label: workspaceItemLabel(id, lang),
      checked: !timeline.hiddenControls.includes(id),
      toggle: () => onUpdate({ timelineLayout: { ...timeline, hiddenControls: toggleHidden(timeline.hiddenControls, id) } }),
    })),
    {
      id: "task-pane-side",
      label: zh ? "任务区置于右侧" : "Dock task pane right",
      checked: layout?.taskPaneSide === "right",
      toggle: () => onUpdate({ taskPaneSide: layout?.taskPaneSide === "right" ? "left" : "right" }),
    },
  ];
}

function unique<T extends string>(value: unknown, valid: (id: T) => boolean): T[] {
  return Array.isArray(value)
    ? [...new Set<T>(value.filter((id) => typeof id === "string" && valid(id as T)).slice(0, 128))]
    : [];
}

export function normalizeTaskPane(value?: TaskPaneCustomizeConfig, plugins: TaskPaneSectionId[] = []) {
  const saved = value?.version === 1 ? value : undefined;
  return {
    version: 1 as const,
    sectionOrder: [...new Set([...unique(saved?.sectionOrder, isSection), "ordinary" as const, ...plugins, ...sections])],
    hiddenSections: unique<TaskPaneSectionId>(saved?.hiddenSections, (id) => id !== "ordinary" && isSection(id)),
    actionOrder: [...new Set([...unique<TaskPaneActionId>(saved?.actionOrder, (id) => actions.includes(id)), ...actions])],
    hiddenActions: unique<TaskPaneActionId>(saved?.hiddenActions, (id) => actions.includes(id)),
  };
}

export function normalizeTimeline(value?: TimelineCustomizeConfig) {
  return {
    version: 1 as const,
    hiddenControls: unique<TimelineControlId>(value?.version === 1 && value.hiddenControls, (id) => controls.includes(id)),
  };
}

export function normalizeCustomization(value: WorkspaceLayout) {
  const result: WorkspaceLayout = {};
  if (value.taskPaneLayout?.version === 1) result.taskPaneLayout = normalizeTaskPane(value.taskPaneLayout);
  if (value.timelineLayout?.version === 1) result.timelineLayout = normalizeTimeline(value.timelineLayout);
  if (typeof value.showIntentFilterBar === "boolean") result.showIntentFilterBar = value.showIntentFilterBar;
  return result;
}

export function toggleHidden<T extends string>(hidden: T[], id: T) {
  return id === "ordinary" || hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id];
}

export function reorder<T>(items: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = items.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function defaultWorkspace(plugins: TaskPaneSectionId[] = []): WorkspaceLayout {
  return {
    taskPaneLayout: normalizeTaskPane(undefined, plugins),
    timelineLayout: normalizeTimeline(),
    showIntentFilterBar: false,
    taskPaneSide: "left",
  };
}
