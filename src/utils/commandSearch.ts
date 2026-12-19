import type { PlannerData, Settings } from "../types";
import { SETTINGS_SEARCH_ENTRIES, settingsSearchPath, type SettingsTarget } from "../settingsNavigation";
import { focusTargetForRecord, type TimelineFocusTarget } from "./timelineRecords";
import { archivedProjectIds, isArchivedProjectTask } from "./projectVisibility";

export type CommandKind = "action" | "task" | "project" | "note" | "habit" | "setting";
export type CommandAction = "open" | "focus" | "complete" | "start_timer" | "add_today" | "schedule_now";

export type CommandSearchResult = {
  id: string;
  kind: CommandKind;
  title: string;
  subtitle: string;
  text: string;
  actions: CommandAction[];
  focusTarget?: TimelineFocusTarget;
  settingsTarget?: SettingsTarget;
};

export function buildCommandSearchIndex(data: PlannerData, settings: Settings): CommandSearchResult[] {
  const language = settings.language || "en";
  const zh = language === "zh";
  const quickActionResults: CommandSearchResult[] = [
    {
      id: "action:new-task",
      kind: "action",
      title: zh ? "新建任务" : "New task",
      subtitle: zh ? "快捷操作" : "Quick action",
      text: "add create new task 新建 添加 任务",
      actions: ["open"],
    },
    {
      id: "action:today",
      kind: "action",
      title: zh ? "回到现在" : "Back to now",
      subtitle: zh ? "快捷操作" : "Quick action",
      text: "today now jump 今天 回到现在",
      actions: ["open"],
    },
    {
      id: "action:plugins",
      kind: "action",
      title: zh ? "打开插件市场" : "Browse plugins",
      subtitle: zh ? "设置 → 插件" : "Settings → Plugins",
      settingsTarget: { category: "plugins", anchor: "plugin-market" },
      text: "plugin market extension 插件 市场 扩展",
      actions: ["open"],
    },
    {
      id: "action:backup",
      kind: "action",
      title: zh ? "备份与恢复数据" : "Back up or restore data",
      subtitle: zh ? "设置 → 数据与备份" : "Settings → Data & Backup",
      settingsTarget: { category: "account-data", anchor: "data-backup" },
      text: "backup restore export json 备份 恢复 导出",
      actions: ["open"],
    },
  ];
  const archivedIds = archivedProjectIds(data.projects || []);
  const archivedLabel = zh ? "已归档项目" : "Archived project";
  const taskResults = (data.tasks || []).map((task): CommandSearchResult => {
    const record = (task.timelineRecords || []).find((item) => item.executionStatus === "scheduled");
    return {
      id: `task:${task.id}`,
      kind: "task",
      title: task.title,
      subtitle: [isArchivedProjectTask(task, archivedIds) ? archivedLabel : "", task.dueDate].filter(Boolean).join(" · "),
      text: `${task.title} ${task.notes || ""}`.toLowerCase(),
      actions: record ? ["open", "focus", "complete", "start_timer"] : ["open", "add_today", "schedule_now", "start_timer"],
      focusTarget: record ? focusTargetForRecord(record) : undefined,
    };
  });
  const projectResults = (data.projects || []).map((project): CommandSearchResult => ({
    id: `project:${project.id}`,
    kind: "project",
    title: project.title,
    subtitle: project.archivedAt ? archivedLabel : project.completed ? (language === "zh" ? "已完成" : "Completed") : "",
    text: `${project.title} ${project.notes || ""}`.toLowerCase(),
    actions: ["open"],
  }));
  const habitResults = (data.habits || []).filter((habit) => !habit.archived).map((habit): CommandSearchResult => ({
    id: `habit:${habit.id}`,
    kind: "habit",
    title: habit.title,
    subtitle: "",
    text: habit.title.toLowerCase(),
    actions: ["open", "schedule_now"],
  }));
  const settingResults: CommandSearchResult[] = SETTINGS_SEARCH_ENTRIES.map((item) => ({
    id: `setting:${item.id}`,
    kind: "setting",
    title: language === "zh" ? item.labelZh : item.labelEn,
    subtitle: settingsSearchPath(item, language),
    settingsTarget: item.target,
    text: [item.labelZh, item.labelEn, item.descriptionZh, item.descriptionEn, item.keywords].filter(Boolean).join(" ").toLowerCase(),
    actions: ["open"],
  }));
  return [...quickActionResults, ...taskResults, ...projectResults, ...habitResults, ...settingResults];
}

export function searchCommands(index: CommandSearchResult[], query: string): CommandSearchResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    const actions = index.filter((item) => item.kind === "action");
    const others = index.filter((item) => item.kind !== "action");
    return [...actions, ...others].slice(0, 12);
  }
  return index
    .map((item) => ({ item, rank: item.title.toLowerCase().includes(normalized) ? 0 : item.text.includes(normalized) ? 1 : 9 }))
    .filter(({ rank }) => rank < 9)
    .sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title))
    .map(({ item }) => item)
    .slice(0, 20);
}
