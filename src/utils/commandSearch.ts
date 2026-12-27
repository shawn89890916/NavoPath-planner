import type { PlannerData, Settings } from "../types";
import { SETTINGS_SEARCH_ENTRIES, settingsSearchPath, type SettingsTarget } from "../settingsNavigation";
import { focusTargetForRecord, type TimelineFocusTarget } from "./timelineRecords";
import { archivedProjectIds, isArchivedProjectTask } from "./projectVisibility";

export type CommandKind = "action" | "task" | "project" | "note" | "habit" | "course" | "book" | "setting";

export type CommandSearchBook = { id: string; title: string; author?: string; status?: string };

export type CommandSearchResult = {
  id: string;
  kind: CommandKind;
  title: string;
  subtitle: string;
  text: string;
  focusTarget?: TimelineFocusTarget;
  settingsTarget?: SettingsTarget;
};

export function buildCommandSearchIndex(data: PlannerData, settings: Settings, readingBooks: readonly CommandSearchBook[] = []): CommandSearchResult[] {
  const language = settings.language || "en";
  const zh = language === "zh";
  const quickActionResults: CommandSearchResult[] = [
    {
      id: "action:new-task",
      kind: "action",
      title: zh ? "新建任务" : "New task",
      subtitle: zh ? "快捷操作" : "Quick action",
      text: "add create new task 新建 添加 任务",
    },
    {
      id: "action:today",
      kind: "action",
      title: zh ? "回到现在" : "Back to now",
      subtitle: zh ? "快捷操作" : "Quick action",
      text: "today now jump 今天 回到现在",
    },
    {
      id: "action:plugins",
      kind: "action",
      title: zh ? "打开插件市场" : "Browse plugins",
      subtitle: zh ? "设置 → 插件" : "Settings → Plugins",
      settingsTarget: { category: "plugins", anchor: "plugin-market" },
      text: "plugin market extension 插件 市场 扩展",
    },
    {
      id: "action:backup",
      kind: "action",
      title: zh ? "备份与恢复数据" : "Back up or restore data",
      subtitle: zh ? "设置 → 数据与备份" : "Settings → Data & Backup",
      settingsTarget: { category: "account-data", anchor: "data-backup" },
      text: "backup restore export json 备份 恢复 导出",
    },
    {
      id: "action:customize-toolbar",
      kind: "action",
      title: zh ? "自定义界面" : "Customize workspace",
      subtitle: zh ? "外观与布局" : "Appearance & layout",
      text: "workspace toolbar customize layout buttons header task pane timeline 工具栏 自定义 布局 顶栏 按钮 任务区 时间轴",
    },
    {
      id: "action:toggle-task-pane-side",
      kind: "action",
      title: zh ? "切换任务区位置（左/右）" : "Toggle task pane side (left/right)",
      subtitle: zh ? "外观与布局" : "Appearance & layout",
      text: "task pane side left right swap layout 任务区 左侧 右侧 切换 布局",
    },
  ];
  const archivedIds = archivedProjectIds(data.projects || []);
  const projectMap = new Map((data.projects || []).map((project) => [project.id, project.title]));
  const archivedLabel = zh ? "已归档项目" : "Archived project";
  const taskResults = (data.tasks || []).map((task): CommandSearchResult => {
    const record = (task.timelineRecords || []).find((item) => item.executionStatus === "scheduled");
    const projectTitle = task.projectId ? projectMap.get(task.projectId) || "" : "";
    const scheduledLabel = record
      ? `${record.scheduledDate}${record.scheduledStart ? ` ${record.scheduledStart}${record.scheduledEnd ? `–${record.scheduledEnd}` : ""}` : ""}`
      : task.scheduledDate
        ? `${task.scheduledDate}${task.scheduledStart ? ` ${task.scheduledStart}${task.scheduledEnd ? `–${task.scheduledEnd}` : ""}` : ""}`
        : "";
    const dueLabel = task.dueDate ? (zh ? `截止 ${task.dueDate.slice(0, 10)}` : `Due ${task.dueDate.slice(0, 10)}`) : "";
    return {
      id: `task:${task.id}`,
      kind: "task",
      title: task.title,
      subtitle: [
        projectTitle,
        isArchivedProjectTask(task, archivedIds) ? archivedLabel : "",
        task.completed ? (zh ? "已完成" : "Completed") : "",
        scheduledLabel,
        dueLabel,
      ].filter(Boolean).join(" · "),
      text: `${task.title} ${projectTitle} ${task.notes || ""}`.toLowerCase(),
      focusTarget: record ? focusTargetForRecord(record) : undefined,
    };
  });
  const projectResults = (data.projects || []).map((project): CommandSearchResult => ({
    id: `project:${project.id}`,
    kind: "project",
    title: project.title,
    subtitle: project.archivedAt ? archivedLabel : project.completed ? (zh ? "已完成" : "Completed") : "",
    text: `${project.title} ${project.notes || ""}`.toLowerCase(),
  }));
  const habitResults = (data.habits || []).map((habit): CommandSearchResult => ({
    id: `habit:${habit.id}`,
    kind: "habit",
    title: habit.title,
    subtitle: habit.archived ? (zh ? "已停用" : "Disabled") : "",
    text: `${habit.title} ${habit.notes || ""}`.toLowerCase(),
  }));
  const courseResults = (data.events || [])
    .filter((event) => event.fixedCourse && !event.timetableHidden)
    .map((event): CommandSearchResult => {
      const date = event.startDate || event.date;
      const range = event.startTime ? `${event.startTime}${event.endTime ? `–${event.endTime}` : ""}` : (zh ? "全天" : "All day");
      return {
        id: `course:${event.id}`,
        kind: "course",
        title: event.title,
        subtitle: [date, range, event.timetableName || "", event.recurrence?.frequency === "weekly" ? (zh ? "每周" : "Weekly") : ""].filter(Boolean).join(" · "),
        text: `${event.title} ${event.details || ""} ${event.timetableName || ""}`.toLowerCase(),
        focusTarget: date ? { date, time: event.startTime || "09:00", taskId: event.id, recordId: "" } : undefined,
      };
    });
  const bookStatusLabel = (status?: string) =>
    status === "reading" ? (zh ? "正在读" : "Reading")
      : status === "finished" ? (zh ? "已读完" : "Finished")
        : (zh ? "准备读" : "To read");
  const bookResults = readingBooks.map((book): CommandSearchResult => ({
    id: `book:${book.id}`,
    kind: "book",
    title: book.title,
    subtitle: [book.author || "", bookStatusLabel(book.status)].filter(Boolean).join(" · "),
    text: `${book.title} ${book.author || ""}`.toLowerCase(),
  }));
  const settingResults: CommandSearchResult[] = SETTINGS_SEARCH_ENTRIES.map((item) => ({
    id: `setting:${item.id}`,
    kind: "setting",
    title: zh ? item.labelZh : item.labelEn,
    subtitle: settingsSearchPath(item, language),
    settingsTarget: item.target,
    text: [item.labelZh, item.labelEn, item.descriptionZh, item.descriptionEn, item.keywords].filter(Boolean).join(" ").toLowerCase(),
  }));
  return [...quickActionResults, ...taskResults, ...projectResults, ...habitResults, ...courseResults, ...bookResults, ...settingResults];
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
