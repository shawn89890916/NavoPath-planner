import type { PlannerData, Settings, Task } from "../types";
import { SETTINGS_SEARCH_ENTRIES, settingsSearchPath, type SettingsTarget } from "../settingsNavigation";
import { focusTargetForRecord, type TimelineFocusTarget } from "./timelineRecords";
import { archivedProjectIds, isArchivedProjectTask } from "./projectVisibility";

export type CommandKind = "action" | "task" | "project" | "note" | "habit" | "course" | "book" | "setting";
export type CommandMatchTier = "exact" | "strong" | "fuzzy";

export type CommandSearchBook = { id: string; title: string; author?: string; status?: string };

export type CommandSearchResult = {
  id: string;
  kind: CommandKind;
  title: string;
  subtitle: string;
  text: string;
  shortcut?: string;
  focusTarget?: TimelineFocusTarget;
  settingsTarget?: SettingsTarget;
  taskId?: string;
  projectId?: string;
  projectColor?: string;
  projectTitle?: string;
  completed?: boolean;
  priority?: Task["priority"];
  durationMinutes?: number;
  scheduledLabel?: string;
  dueLabel?: string;
  isArchived?: boolean;
  matchTier?: CommandMatchTier;
};

export function buildCommandSearchIndex(data: PlannerData, settings: Settings, readingBooks: readonly CommandSearchBook[] = []): CommandSearchResult[] {
  const language = settings.language || "en";
  const zh = language === "zh";
  const subs = zh ? ["快捷操作", "视图", "设置"] : ["Quick action", "View", "Settings"];
  const quickActionResults: CommandSearchResult[] = ([
    ["new-task", "新建任务", "New task", 0, "N", "create 添加"],
    ["today", "回到现在", "Back to now", 0, "T", "today 今天"],
    ["quick-add", "快速添加", "Quick add", 0, "Q", ""],
    ["auto-plan", "智能排程今天", "Auto-plan today", 0, "A", "ai schedule 安排"],
    ["toggle-ai", "Navo AI", "Navo AI", 0, "I", "助手"],
    ["history", "活动历史", "Activity history", 1, "G then H", ""],
    ["plugins", "打开插件市场", "Browse plugins", 2, "G then P", "extension 扩展", { category: "plugins", anchor: "plugin-market" }],
    ["backup", "备份与恢复数据", "Back up or restore data", 2, undefined, "backup json 导出", { category: "account-data", anchor: "data-backup" }],
    ["customize-toolbar", "自定义界面", "Customize workspace", 2, undefined, "toolbar layout 工具栏 布局",],
  ] as Array<[string, string, string, number, string | undefined, string, SettingsTarget?]>).map(
    ([id, zhTitle, enTitle, subIdx, shortcut, extra, settingsTarget]) => ({
      id: `action:${id}`,
      kind: "action",
      title: zh ? zhTitle : enTitle,
      subtitle: subs[subIdx],
      shortcut,
      settingsTarget,
      text: `${zhTitle} ${enTitle} ${extra}`.toLowerCase(),
    }),
  );
  const archivedIds = archivedProjectIds(data.projects || []);
  const projectById = new Map((data.projects || []).map((project) => [project.id, project]));
  const archivedLabel = zh ? "已归档项目" : "Archived project";
  const taskResults = (data.tasks || []).map((task): CommandSearchResult => {
    const record = (task.timelineRecords || []).find((item) => item.executionStatus === "scheduled");
    const project = task.projectId ? projectById.get(task.projectId) : undefined;
    const projectTitle = project?.title || "";
    const isArchived = isArchivedProjectTask(task, archivedIds);
    const scheduledLabel = record
      ? `${record.scheduledDate}${record.scheduledStart ? ` ${record.scheduledStart}${record.scheduledEnd ? `–${record.scheduledEnd}` : ""}` : ""}`
      : task.scheduledDate
        ? `${task.scheduledDate}${task.scheduledStart ? ` ${task.scheduledStart}${task.scheduledEnd ? `–${task.scheduledEnd}` : ""}` : ""}`
        : "";
    const dueLabel = task.dueDate ? (zh ? `截止 ${task.dueDate.slice(0, 10)}` : `Due ${task.dueDate.slice(0, 10)}`) : "";
    const subtaskText = (task.subtasks || []).map((sub) => sub.title || "").filter(Boolean).join(" ");
    const durationMinutes = typeof task.estimatedHours === "number" && Number.isFinite(task.estimatedHours) && task.estimatedHours > 0
      ? Math.round(task.estimatedHours * 60)
      : undefined;
    return {
      id: `task:${task.id}`,
      kind: "task",
      title: task.title,
      subtitle: [
        projectTitle,
        isArchived ? archivedLabel : "",
        task.completed ? (zh ? "已完成" : "Completed") : "",
        scheduledLabel,
        dueLabel,
      ].filter(Boolean).join(" · "),
      text: `${task.title} ${projectTitle} ${task.notes || ""} ${subtaskText}`.toLowerCase(),
      focusTarget: record ? focusTargetForRecord(record) : undefined,
      taskId: task.id,
      projectId: task.projectId || undefined,
      projectColor: project?.color || undefined,
      projectTitle: projectTitle || undefined,
      completed: Boolean(task.completed),
      priority: task.priority ?? null,
      durationMinutes,
      scheduledLabel: scheduledLabel || undefined,
      dueLabel: dueLabel || undefined,
      isArchived,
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
    shortcut: item.id === "shortcuts" ? "?" : item.id === "notifications" ? "G then N" : undefined,
    settingsTarget: item.target,
    text: [item.labelZh, item.labelEn, item.descriptionZh, item.descriptionEn, item.keywords].filter(Boolean).join(" ").toLowerCase(),
  }));
  return [...quickActionResults, ...taskResults, ...projectResults, ...habitResults, ...courseResults, ...bookResults, ...settingResults];
}

function splitTokens(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[\s,.;:!?/\\|·\-_()[\]{}"']+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Ordered subsequence match returning a tightness score (lower is better), or null. */
function subsequenceSpan(target: string, query: string): number | null {
  if (query.length < 2 || query.length > target.length) return null;
  let qIdx = 0;
  let first = -1;
  let last = -1;
  for (let i = 0; i < target.length && qIdx < query.length; i += 1) {
    if (target[i] === query[qIdx]) {
      if (first === -1) first = i;
      last = i;
      qIdx += 1;
    }
  }
  if (qIdx !== query.length) return null;
  const span = last - first + 1;
  // Require reasonable compactness so random long-distance letter hits do not flood results.
  if (span > Math.max(query.length * 3, query.length + 6)) return null;
  return span - query.length;
}

/** Returns true when two ASCII/Latin words are within Damerau-Levenshtein edit distance 1. */
function isOneEditAway(a: string, b: string): boolean {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;
  if (a === b) return true;
  if (lenA === lenB) {
    let diffs = 0;
    let first = -1;
    let second = -1;
    for (let i = 0; i < lenA; i += 1) {
      if (a[i] !== b[i]) {
        diffs += 1;
        if (diffs === 1) first = i;
        else if (diffs === 2) second = i;
        else return false;
      }
    }
    if (diffs === 1) return true;
    // Adjacent transposition
    return diffs === 2 && second === first + 1 && a[first] === b[second] && a[second] === b[first];
  }
  const shorter = lenA < lenB ? a : b;
  const longer = lenA < lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      if (skipped) return false;
      skipped = true;
      j += 1;
    }
  }
  return true;
}

const LATIN_TOKEN_RE = /^[a-z0-9]{4,}$/;

function matchesSingleEditTypo(token: string, titleWords: string[], textWords: string[]): number {
  if (!LATIN_TOKEN_RE.test(token)) return 9;
  for (const word of titleWords) {
    if (word.length >= 3 && isOneEditAway(token, word)) return 0;
  }
  for (const word of textWords) {
    if (word.length >= 3 && isOneEditAway(token, word)) return 1;
  }
  return 9;
}

export function searchCommands(index: CommandSearchResult[], query: string): CommandSearchResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    const actions = index.filter((item) => item.kind === "action");
    const others = index.filter((item) => item.kind !== "action");
    return [...actions, ...others].slice(0, 12);
  }
  const queryTokens = splitTokens(normalized);
  const compactQuery = queryTokens.join("");
  const scored: Array<{ item: CommandSearchResult; rank: number; tieBreaker: number; matchTier: CommandMatchTier }> = [];

  for (const item of index) {
    const titleLower = item.title.toLowerCase();
    const textLower = item.text;

    if (titleLower === normalized) {
      scored.push({ item, rank: 0, tieBreaker: 0, matchTier: "exact" });
      continue;
    }
    if (titleLower.startsWith(normalized)) {
      scored.push({ item, rank: 0, tieBreaker: 1 + titleLower.length, matchTier: "exact" });
      continue;
    }
    const titleIdx = titleLower.indexOf(normalized);
    if (titleIdx >= 0) {
      scored.push({ item, rank: 1, tieBreaker: titleIdx, matchTier: "strong" });
      continue;
    }
    const textIdx = textLower.indexOf(normalized);
    if (textIdx >= 0) {
      scored.push({ item, rank: 2, tieBreaker: textIdx, matchTier: "strong" });
      continue;
    }
    // Multi-token AND match across title and searchable text.
    if (queryTokens.length > 1) {
      const allHit = queryTokens.every((token) => titleLower.includes(token) || textLower.includes(token));
      if (allHit) {
        const titleHits = queryTokens.filter((token) => titleLower.includes(token)).length;
        scored.push({ item, rank: 3, tieBreaker: queryTokens.length - titleHits, matchTier: "fuzzy" });
        continue;
      }
    }
    // Ordered subsequence match against title.
    const subSpan = compactQuery.length >= 2 ? subsequenceSpan(titleLower, compactQuery) : null;
    if (subSpan !== null) {
      scored.push({ item, rank: 4, tieBreaker: subSpan, matchTier: "fuzzy" });
      continue;
    }
    // Single-edit typo tolerance for Latin tokens length >= 4.
    if (queryTokens.length > 0 && queryTokens.some((token) => LATIN_TOKEN_RE.test(token))) {
      const titleWords = splitTokens(titleLower);
      const textWords = splitTokens(textLower);
      let bestTypo = 9;
      for (const token of queryTokens) {
        if (!LATIN_TOKEN_RE.test(token)) {
          if (!titleLower.includes(token) && !textLower.includes(token)) {
            bestTypo = 9;
            break;
          }
          continue;
        }
        if (titleLower.includes(token) || textLower.includes(token)) continue;
        const typo = matchesSingleEditTypo(token, titleWords, textWords);
        if (typo === 9) {
          bestTypo = 9;
          break;
        }
        bestTypo = Math.min(bestTypo, typo);
      }
      if (bestTypo < 9) {
        scored.push({ item, rank: 4, tieBreaker: 20 + bestTypo * 10, matchTier: "fuzzy" });
      }
    }
  }

  return scored
    .sort((a, b) => a.rank - b.rank || a.tieBreaker - b.tieBreaker || a.item.title.localeCompare(b.item.title))
    .slice(0, 20)
    .map(({ item, matchTier }) => ({ ...item, matchTier }));
}
