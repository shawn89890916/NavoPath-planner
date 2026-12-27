import type {
  TaskPaneActionId,
  TaskPaneSectionId,
  TimelineControlId,
  TaskPaneCustomizeConfig,
  TimelineCustomizeConfig,
} from "../types";
import type { WorkspaceLayout } from "./layoutScope";

export const actions: TaskPaneActionId[] = ["group-by-project", "completed-toggle", "ai-plan", "collapse-panel"];
export const controls: TimelineControlId[] = ["view-switch", "add-fab", "ai-fab"];
const sections: TaskPaneSectionId[] = ["ordinary", "reading", "habits"];
const isSection = (id: TaskPaneSectionId) => sections.includes(id) || /^plugin-group:[^\s]{1,200}$/.test(id);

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
