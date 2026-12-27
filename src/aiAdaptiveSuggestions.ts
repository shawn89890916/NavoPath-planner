import { modelDisplayName } from "./utils/aiModels";
import type { ContextMenuItem } from "./components/ContextMenu";
import type { AiUserSummary, CalendarEvent, Language, PlannerData, Settings, Task } from "./types";
export { normalizeAiReply } from "./utils/aiReply";

export type AiMentionKind = "task" | "project" | "habit" | "note" | "plugin";

export type AiMention = {
  kind: AiMentionKind;
  id: string;
  title: string;
  detail?: string;
};

export type AdaptiveSuggestion = {
  id: string;
  label: string;
  prompt: string;
  kind: "prompt" | "plugin-guide";
  pluginId?: string;
  badge?: string;
};

const STUDENT_RE = /课表|上课|课程|高数|线代|概率|微积分|物理|化学|英语|四六级|考研|雅思|托福|作业|复习|预习|考试|实验|论文|期中|期末|选课|学分|背单词|lecture|homework|exam|midterm|final|course|class|study|assignment|syllabus|semester|calculus|physics|essay|gpa|esat|tara|ucas/gi;
const DEV_RE = /代码|编程|开发|调试|接口|重构|上线|测试|部署|bug|fix|feat|repo|commit|deploy|api|pr|debug|coding|build|sprint|frontend|backend/gi;
const RESEARCH_RE = /阅读|读书|文献|摘录|笔记|书单|精读|paper|literature|reading|book|journal|citation|research|summary/gi;
const CREATOR_RE = /设计|文案|写作|脚本|剪辑|排版|草图|发布|公众号|小红书|design|draft|write|video|script|content|publish|storyboard/gi;

function collectWorkspaceText(data: PlannerData): string[] {
  const parts: string[] = [];
  for (const task of data.tasks || []) {
    if (task.title) parts.push(task.title);
    if (task.notes) parts.push(task.notes);
  }
  for (const project of data.projects || []) {
    if (project.title) parts.push(project.title);
    if (project.notes) parts.push(project.notes);
  }
  for (const habit of data.habits || []) {
    if (!habit.archived && habit.title) parts.push(habit.title);
  }
  for (const event of data.events || []) {
    if (event.title) parts.push(event.title);
    if (event.details) parts.push(event.details);
  }
  for (const note of (data.notes || []).slice(-20)) {
    if (note.content) parts.push(note.content);
  }
  for (const memory of (data.aiMemories || []).filter((item) => !item.archived).slice(-20)) {
    if (memory.content) parts.push(memory.content);
  }
  for (const conversation of (data.aiConversations || []).slice(-4)) {
    for (const message of (conversation.messages || []).filter((item) => item.role === "user").slice(-6)) {
      if (message.content) parts.push(message.content);
    }
  }
  return parts;
}

function isPluginEnabled(installed: Record<string, { enabled?: boolean }>, id: string): boolean {
  return Boolean(installed[`official:${id}`]?.enabled ?? installed[id]?.enabled);
}

export function hasImportedCourses(data: PlannerData): boolean {
  return (data.events || []).some((event) => Boolean(event.fixedCourse))
    || (data.tasks || []).some((task) => Boolean(task.fixedCourse));
}

function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T12:00:00`);
  base.setDate(base.getDate() + days);
  return toLocalIsoDate(base);
}

function eventMatchesDate(event: CalendarEvent, isoDate: string): boolean {
  const start = event.startDate || event.date;
  if (!start) return false;
  if (event.recurrence?.frequency === "weekly") {
    if (isoDate < start) return false;
    const until = (event.recurrence as { endDate?: string; until?: string }).endDate
      || (event.recurrence as { until?: string }).until;
    if (until && isoDate > until) return false;
    const targetDay = new Date(`${isoDate}T12:00:00`).getDay();
    const days = (event.recurrence as { weekdays?: number[] }).weekdays;
    if (Array.isArray(days) && days.length > 0) return days.includes(targetDay);
    return new Date(`${start}T12:00:00`).getDay() === targetDay;
  }
  if (event.date === isoDate || start === isoDate) return true;
  if (event.endDate && start <= isoDate && isoDate <= event.endDate) return true;
  return false;
}

export function getCoursesForDate(data: PlannerData, isoDate: string): Array<{ id: string; title: string; startTime?: string }> {
  const eventCourses = (data.events || [])
    .filter((event) => Boolean(event.fixedCourse) && eventMatchesDate(event, isoDate))
    .map((event) => ({ id: event.id, title: event.title, startTime: event.startTime }));
  const taskCourses = (data.tasks || [])
    .filter((task) => Boolean(task.fixedCourse) && task.scheduledDate === isoDate)
    .map((task) => ({ id: task.id, title: task.title, startTime: task.scheduledStart }));
  return [...eventCourses, ...taskCourses].sort((a, b) => (a.startTime || "99:99").localeCompare(b.startTime || "99:99"));
}

function pickTopOpenTask(data: PlannerData, todayIso: string): { topTask?: Task; overdueCount: number } {
  const openTasks = (data.tasks || []).filter((task) => !task.completed && !task.fixedCourse && task.title);
  const weekAheadIso = addDaysIso(todayIso, 7);
  let overdueCount = 0;
  let topTask: Task | undefined;
  let bestScore = -1;

  for (const task of openTasks) {
    const due = task.dueDate || "";
    if (due && due < todayIso) overdueCount += 1;
    let score = 0;
    if (due && due <= todayIso) score += 100;
    else if (due && due <= weekAheadIso) score += 60;
    if (task.priority === "high") score += 30;
    else if (task.priority === "medium") score += 10;
    if (task.category === "exam" || /考试|exam|midterm|final|esat|tara|ucas|ddl|deadline/i.test(`${task.title} ${task.notes || ""}`)) {
      score += 25;
    }
    if (!task.scheduledStart) score += 12;
    if (score > bestScore || (score === bestScore && due && (!topTask?.dueDate || due < topTask.dueDate))) {
      bestScore = score;
      topTask = task;
    }
  }
  return { topTask, overdueCount };
}

export function summarizeUserHabits(
  data: PlannerData,
  installedPlugins: Record<string, { enabled?: boolean }> = {},
  lang: Language = "zh",
): AiUserSummary {
  const text = collectWorkspaceText(data).join("\n");
  const scores: Array<{ persona: AiUserSummary["persona"]; matches: string[] }> = [
    { persona: "student", matches: Array.from(new Set((text.match(STUDENT_RE) || []).map((item) => item.toLowerCase()))) },
    { persona: "developer", matches: Array.from(new Set((text.match(DEV_RE) || []).map((item) => item.toLowerCase()))) },
    { persona: "researcher", matches: Array.from(new Set((text.match(RESEARCH_RE) || []).map((item) => item.toLowerCase()))) },
    { persona: "creator", matches: Array.from(new Set((text.match(CREATOR_RE) || []).map((item) => item.toLowerCase()))) },
  ];
  scores.sort((a, b) => b.matches.length - a.matches.length);
  const winner = scores[0] && scores[0].matches.length > 0 ? scores[0] : { persona: "general" as const, matches: [] };
  const openTasks = (data.tasks || []).filter((task) => !task.completed).length;
  const activeHabits = (data.habits || []).filter((habit) => !habit.archived).length;
  const hasCourses = hasImportedCourses(data);
  const timetableEnabled = isPluginEnabled(installedPlugins, "class-timetable");

  let recommendedPluginId: string | undefined;
  if (winner.persona === "student" && (!timetableEnabled || !hasCourses)) {
    recommendedPluginId = "class-timetable";
  } else if (winner.persona === "researcher" && !isPluginEnabled(installedPlugins, "reading")) {
    recommendedPluginId = "reading";
  } else if (winner.persona === "developer" && !isPluginEnabled(installedPlugins, "kanban")) {
    recommendedPluginId = "kanban";
  } else if (winner.persona === "creator" && !isPluginEnabled(installedPlugins, "pomodoro")) {
    recommendedPluginId = "pomodoro";
  }

  const zh = lang === "zh";
  const personaLabel = zh
    ? { student: "学习与课程规划", developer: "研发与技术推进", researcher: "阅读与资料整理", creator: "创作与内容推进", general: "日常日程规划" }[winner.persona]
    : { student: "study & coursework", developer: "engineering & builds", researcher: "reading & research", creator: "creative work", general: "daily planning" }[winner.persona];
  const summaryText = zh
    ? `当前工作区偏向${personaLabel}，现有 ${openTasks} 项待办与 ${activeHabits} 项习惯${winner.matches.length ? `（常见主题：${winner.matches.slice(0, 4).join("、")}）` : ""}。`
    : `Workspace focuses on ${personaLabel} with ${openTasks} open tasks and ${activeHabits} active habits${winner.matches.length ? ` (${winner.matches.slice(0, 4).join(", ")})` : ""}.`;

  return {
    persona: winner.persona,
    signals: winner.matches.slice(0, 6),
    summaryText,
    recommendedPluginId,
    updatedAt: new Date().toISOString(),
  };
}

export function buildAdaptiveAiWelcome(params: {
  data?: PlannerData | null;
  installedPlugins?: Record<string, { enabled?: boolean }>;
  enabled: boolean;
  lang: Language;
  today?: string;
}): { heading: string; suggestions: AdaptiveSuggestion[]; summary?: AiUserSummary } {
  const { data, installedPlugins = {}, enabled, lang, today } = params;
  const zh = lang === "zh";
  if (!enabled || !data) {
    return {
      heading: zh ? "今天要推进什么？" : "What should we build today?",
      suggestions: zh
        ? [
            { id: "default-1", kind: "prompt", label: "把今天最重要的三件事排好", prompt: "把今天最重要的三件事排好" },
            { id: "default-2", kind: "prompt", label: "安排 90 分钟专注时段", prompt: "安排 90 分钟专注时段" },
            { id: "default-3", kind: "prompt", label: "把今天没完成的任务移到明天", prompt: "把今天没完成的任务移到明天" },
          ]
        : [
            { id: "default-1", kind: "prompt", label: "Plan my three priorities for today", prompt: "Plan my three priorities for today" },
            { id: "default-2", kind: "prompt", label: "Block 90 minutes of deep focus", prompt: "Block 90 minutes of deep focus" },
            { id: "default-3", kind: "prompt", label: "Move unfinished tasks to tomorrow", prompt: "Move unfinished tasks to tomorrow" },
          ],
    };
  }

  const todayIso = today || toLocalIsoDate(new Date());
  const summary = data.aiProfile?.userSummary || summarizeUserHabits(data, installedPlugins, lang);
  const suggestions: AdaptiveSuggestion[] = [];
  const timetableEnabled = isPluginEnabled(installedPlugins, "class-timetable");
  const hasCourses = hasImportedCourses(data);
  const todayCourses = getCoursesForDate(data, todayIso);
  const tomorrowCourses = getCoursesForDate(data, addDaysIso(todayIso, 1));
  const { topTask, overdueCount } = pickTopOpenTask(data, todayIso);
  const activeHabit = (data.habits || []).find((habit) => !habit.archived);

  if (summary.persona === "student") {
    if (!timetableEnabled && !hasCourses) {
      suggestions.push({
        id: "guide-timetable",
        kind: "plugin-guide",
        pluginId: "class-timetable",
        badge: zh ? "推荐插件" : "Plugin",
        label: zh ? "启用「课表」插件并导入课表" : "Enable Class Timetable & import schedule",
        prompt: zh
          ? "请指导我导入本学期课表到「课表」插件，并把空余时段留给作业和复习。"
          : "Guide me through importing my semester timetable into Class Timetable and leaving gaps for homework and review.",
      });
    } else if (timetableEnabled && !hasCourses) {
      suggestions.push({
        id: "import-timetable",
        kind: "plugin-guide",
        pluginId: "class-timetable",
        badge: zh ? "课表引导" : "Timetable",
        label: zh ? "导入本学期课表到时间轴" : "Import your semester timetable",
        prompt: zh
          ? "我已启用课表插件，请帮我引导导入本学期课程表（支持课表截图或文字）。"
          : "Help me import my semester timetable into the Class Timetable plugin.",
      });
    }
    if (todayCourses.length > 0) {
      suggestions.push({
        id: "student-study",
        kind: "prompt",
        label: zh ? `避开今天 ${todayCourses.length} 节课程，排出复习与作业时段` : `Schedule study around today's ${todayCourses.length} class${todayCourses.length === 1 ? "" : "es"}`,
        prompt: zh
          ? `避开今天课表上的 ${todayCourses.length} 节课，把空余时段优先安排给复习和紧急待办。`
          : `Find open gaps around today's ${todayCourses.length} classes and schedule study and urgent tasks.`,
      });
    } else if (hasCourses) {
      suggestions.push({
        id: "student-free-day",
        kind: "prompt",
        label: zh ? "今天无课程冲突，把重点复习排成连续专注块" : "No classes today — block deep study sessions",
        prompt: zh
          ? "今天课表空闲，请帮我把重点学习任务和复习排成高效的连续专注时段。"
          : "I have no classes today. Schedule my key study tasks into focused blocks.",
      });
    } else {
      suggestions.push({
        id: "student-study",
        kind: "prompt",
        label: zh ? "避开课程与固定安排，排出今天的复习时段" : "Schedule study blocks around classes today",
        prompt: zh ? "避开今天的课程和已排程时段，帮我安排复习和作业时间。" : "Find open slots around my classes today and schedule study and assignments.",
      });
    }
  } else if (summary.persona === "researcher" && !isPluginEnabled(installedPlugins, "reading")) {
    suggestions.push({
      id: "guide-reading",
      kind: "plugin-guide",
      pluginId: "reading",
      badge: zh ? "推荐插件" : "Plugin",
      label: zh ? "启用「阅读」插件管理书单与进度" : "Enable Reading plugin for books & notes",
      prompt: zh ? "帮我整理当前阅读计划，并安排每天固定阅读时段。" : "Organize my reading list and schedule a daily reading block.",
    });
  } else if (summary.persona === "developer" && !isPluginEnabled(installedPlugins, "kanban")) {
    suggestions.push({
      id: "guide-kanban",
      kind: "plugin-guide",
      pluginId: "kanban",
      badge: zh ? "推荐插件" : "Plugin",
      label: zh ? "启用「看板」视图推进开发任务" : "Enable Kanban view for engineering tasks",
      prompt: zh ? "按优先级梳理我当前的开发任务，并安排今天的首个深度开发时段。" : "Triage my active engineering tasks and block a deep coding session today.",
    });
  } else if (summary.recommendedPluginId && !isPluginEnabled(installedPlugins, summary.recommendedPluginId)) {
    suggestions.push({
      id: `guide-${summary.recommendedPluginId}`,
      kind: "plugin-guide",
      pluginId: summary.recommendedPluginId,
      badge: zh ? "推荐插件" : "Plugin",
      label: zh ? "启用「番茄钟」配合专注执行" : "Enable Pomodoro for focused sessions",
      prompt: zh ? "帮我挑选今天最关键的一项任务，并安排一轮专注番茄钟。" : "Pick my top task today and schedule a focused session.",
    });
  }

  if (topTask) {
    suggestions.push({
      id: `task-${topTask.id}`,
      kind: "prompt",
      label: zh ? `拆解并安排「${topTask.title.slice(0, 18)}」` : `Break down & schedule “${topTask.title.slice(0, 24)}”`,
      prompt: zh ? `请帮我把「${topTask.title}」拆成可执行步骤，并安排到今天合适的时间段。` : `Break "${topTask.title}" into actionable steps and schedule it today.`,
    });
  }

  if (overdueCount > 0 && suggestions.length < 3) {
    suggestions.push({
      id: "triage-overdue",
      kind: "prompt",
      label: zh ? `重排 ${overdueCount} 项临期或延期任务` : `Reschedule ${overdueCount} overdue task${overdueCount === 1 ? "" : "s"}`,
      prompt: zh ? `帮我梳理这 ${overdueCount} 项逾期或紧迫任务，重新安排进近期空闲时段。` : `Help me triage and reschedule these ${overdueCount} overdue tasks into upcoming free slots.`,
    });
  } else if (summary.persona === "student" && hasCourses && tomorrowCourses.length > 0 && suggestions.length < 3) {
    suggestions.push({
      id: "preview-tomorrow-course",
      kind: "prompt",
      label: zh ? `提前准备明天「${tomorrowCourses[0]!.title.slice(0, 14)}」` : `Prep for tomorrow's “${tomorrowCourses[0]!.title.slice(0, 20)}”`,
      prompt: zh
        ? `明天有「${tomorrowCourses[0]!.title}」等 ${tomorrowCourses.length} 节课，今晚帮我预留预习和作业检查时间。`
        : `Tomorrow includes ${tomorrowCourses.length} class(es) starting with "${tomorrowCourses[0]!.title}". Schedule prep time tonight.`,
    });
  }

  if (activeHabit && suggestions.length < 3) {
    suggestions.push({
      id: `habit-${activeHabit.id}`,
      kind: "prompt",
      label: zh ? `把习惯「${activeHabit.title.slice(0, 16)}」稳妥排进今天` : `Fit “${activeHabit.title.slice(0, 22)}” into today`,
      prompt: zh ? `结合今天的日程，帮我给习惯「${activeHabit.title}」找一个最不容易被打断的时间段。` : `Find an uninterrupted slot today for my "${activeHabit.title}" habit.`,
    });
  }

  const defaults = zh
    ? [
        { id: "fallback-1", kind: "prompt" as const, label: "梳理今天待办并自动排程", prompt: "梳理今天所有待办，结合我的习惯帮我合理排程。" },
        { id: "fallback-2", kind: "prompt" as const, label: "复盘本周进度与延期任务", prompt: "检查我本周的任务完成情况，把积压任务重新梳理一遍。" },
      ]
    : [
        { id: "fallback-1", kind: "prompt" as const, label: "Plan today around my open tasks", prompt: "Review my open tasks and habits and build a realistic schedule for today." },
        { id: "fallback-2", kind: "prompt" as const, label: "Review overdue & unfinished tasks", prompt: "Review my unfinished tasks this week and help me reschedule what matters." },
      ];
  for (const item of defaults) {
    if (suggestions.length >= 3) break;
    if (!suggestions.some((existing) => existing.id === item.id || existing.label === item.label)) {
      suggestions.push(item);
    }
  }

  const headingByPersona = {
    student: zh ? "今天要安排哪些学习或课程？" : "What are we studying today?",
    developer: zh ? "我们要构建什么？" : "What should we build today?",
    researcher: zh ? "今天想深入读点什么？" : "What are we researching today?",
    creator: zh ? "今天要推进哪项创作？" : "What are we creating today?",
    general: zh ? "今天想先推进什么？" : "What should we work on?",
  };

  return {
    heading: headingByPersona[summary.persona],
    suggestions: suggestions.slice(0, 3),
    summary,
  };
}

export function buildSafetyMenuItems(
  safetyLevel: Settings["aiSafetyLevel"],
  lang: Language,
  onSelect: (level: Settings["aiSafetyLevel"]) => void,
): ContextMenuItem[] {
  const zh = lang === "zh";
  const current = safetyLevel || "approve";
  return [
    { type: "header", label: zh ? "AI 权限级别" : "Access level" },
    { type: "action", label: zh ? "完全访问 · 自动执行工作区操作" : "Full access · Auto-run workspace actions", checked: current === "full", action: () => onSelect("full") },
    { type: "action", label: zh ? "智能批准 · 仅高风险操作确认" : "Approve · Ask on risky actions", checked: current === "approve", action: () => onSelect("approve") },
    { type: "action", label: zh ? "每次询问 · 写入前逐项确认" : "Ask first · Confirm every change", checked: current === "ask", action: () => onSelect("ask") },
  ];
}

export function buildModelMenuItems(
  models: readonly string[],
  activeModel: string,
  lang: Language,
  onSelect: (model: string) => void,
  labels?: Record<string, string>,
): ContextMenuItem[] {
  const zh = lang === "zh";
  const current = new Set(["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"]);
  const older = models.some(id => current.has(id)) ? models.filter(id => /^gpt-[1-6](?:[.\-]|$)/i.test(id) && !current.has(id) && !/^gpt-6\.[3-9]/i.test(id)) : [];
  const item = (option: string): ContextMenuItem => ({
    type: "action", label: modelDisplayName(option, labels?.[option]),
    checked: option === activeModel, action: () => onSelect(option),
  });
  const items: ContextMenuItem[] = [
    { type: "header", label: zh ? "选择模型" : "Choose model" },
    ...models.filter(id => !older.includes(id)).map(item),
  ];
  if (older.length) items.push({ type: "separator" }, { type: "submenu", label: zh ? "旧版模型" : "Older models", submenu: older.map(item) });
  return items;
}

export function formatMentionContextBlock(mentions: AiMention[], lang: Language): string {
  if (mentions.length === 0) return "";
  const zh = lang === "zh";
  const lines = mentions.map((mention) => `- [${mention.kind}] ${mention.title} (id: ${mention.id})${mention.detail ? ` — ${mention.detail}` : ""}`);
  return `\n\n${zh ? "已引用工作区对象（请直接基于以下对象读取或操作）：" : "Referenced workspace entities:"}\n${lines.join("\n")}`;
}

type MentionSource = Pick<AiMention, "id" | "title">;

export function buildAiMentions(
  tasks: MentionSource[],
  projects: MentionSource[],
  habits: MentionSource[],
  notes: { id: string; content: string }[],
  plugins: (MentionSource & { enabled: boolean })[],
  lang: Language,
): AiMention[] {
  const zh = lang === "zh";
  return [
    ...tasks.slice(0, 40).map((item) => ({ kind: "task" as const, id: item.id, title: item.title })),
    ...projects.slice(0, 24).map((item) => ({ kind: "project" as const, id: item.id, title: item.title })),
    ...habits.slice(0, 20).map((item) => ({ kind: "habit" as const, id: item.id, title: item.title })),
    ...notes.slice(-12).reverse().map((item) => ({ kind: "note" as const, id: item.id, title: item.content.replace(/\s+/g, " ").trim().slice(0, 36) || (zh ? "笔记" : "Note") })),
    ...plugins.map((item) => ({ kind: "plugin" as const, id: item.id, title: item.title, detail: item.enabled ? (zh ? "已启用" : "Enabled") : (zh ? "未启用" : "Available") })),
  ];
}

export function filterAiMentions(items: AiMention[], query: string, limit = 16): AiMention[] {
  const q = query.trim().toLowerCase();
  const matched = q
    ? items.filter((item) => item.title.toLowerCase().includes(q) || item.id.toLowerCase().includes(q) || (item.detail || "").toLowerCase().includes(q))
    : items;
  return matched.slice(0, limit);
}

export async function enableWorkspacePlugin(params: {
  pluginId: string;
  extensionService: {
    getSnapshot: () => { preferences: { installed: Record<string, { enabled?: boolean } | undefined> } };
    toggle: (key: string, enabled: boolean) => Promise<unknown>;
    install: (entry: any) => Promise<unknown>;
  };
  lang: Language;
  showToast: (msg: string) => void;
  openPluginMarket: () => void;
}) {
  const { pluginId, extensionService, lang, showToast, openPluginMarket } = params;
  const key = pluginId.includes(":") ? pluginId : `official:${pluginId}`;
  try {
    const existing = extensionService.getSnapshot().preferences.installed[key];
    if (existing?.enabled) return;
    if (existing) {
      await extensionService.toggle(key, true);
    } else {
      const { getBundledExtension } = await import("./extensions/officialCatalog");
      const entry = getBundledExtension(pluginId.replace(/^official:/, ""));
      if (entry) await extensionService.install(entry);
      else {
        openPluginMarket();
        return;
      }
    }
    showToast(
      pluginId === "class-timetable" || key === "official:class-timetable"
        ? (lang === "zh" ? "已启用「课表」插件，上传或粘贴课表即可导入" : "Class Timetable enabled — upload or paste your schedule to import")
        : (lang === "zh" ? "已启用推荐插件" : "Recommended plugin enabled"),
    );
  } catch {
    openPluginMarket();
  }
}

export async function prepareSendAiRequest(params: {
  msg: string;
  mentions: AiMention[];
  cloud: boolean;
  data: PlannerData;
  date: string;
  mode: "execute" | "planning";
  lang: Language;
  settingLanguage: Language;
  timerStatus: { taskId: string; running: boolean; elapsedSeconds: number };
  installed: Record<string, { enabled?: boolean } | undefined>;
  adaptiveEnabled: boolean;
}) {
  const { msg, mentions, cloud, data, date, mode, lang, settingLanguage, timerStatus, installed, adaptiveEnabled } = params;
  const plugins = Object.entries(installed).map(([id, item]) => ({
    id: id.replace(/^official:/, ""),
    enabled: Boolean(item?.enabled),
  }));
  const userSummary = adaptiveEnabled ? data.aiProfile?.userSummary?.summaryText : undefined;
  const requestMessage = mentions.length > 0 ? `${msg}${formatMentionContextBlock(mentions, lang)}` : msg;
  if (cloud) {
    return {
      requestMessage,
      context: {
        currentViewDate: date,
        page: mode,
        language: settingLanguage,
        timerStatus,
        plugins,
        ...(mentions.length > 0 ? { mentions } : {}),
        ...(userSummary ? { userSummary } : {}),
      },
    };
  }
  const { buildAiContext } = await import("./aiContext");
  return {
    requestMessage,
    context: {
      ...buildAiContext(data, { date, mode, plugins, mentions, userSummary }),
      language: settingLanguage,
      timerStatus,
    },
  };
}
import type { AiAction, AiAssistantResponse } from "./aiAssistantApi";
import { isValidAiAction } from "./utils/aiActionValidation";

export function normalizeAiActions(actions: AiAction[] = []) {
  return actions.map(action => action.type === "import_schedule_item" ? { ...action, kind: "task" as const } : action)
    .filter(isValidAiAction);
}

export function normalizeAiResponse(result: AiAssistantResponse) {
  const actions = normalizeAiActions(result.actions);
  const agent = result.agent ? {
    ...result.agent,
    decisionState: result.agent.pending.length ? "pending" as const : result.agent.decisionState,
  } : undefined;
  return {
    actions, agent,
    selectedActions: Object.fromEntries(actions.map((_, index) => [index, true])),
    actionState: actions.length ? "pending" as const : undefined,
  };
}

export function streamingAiMessage(result: AiAssistantResponse, lang: Language, normalized: ReturnType<typeof normalizeAiResponse>) {
  return {
    status: "thinking" as const, streaming: true, content: "",
    steps: [...(result.steps?.length ? result.steps : [{ label: lang === "zh" ? "已读取工作区" : "Workspace read", status: "done" as const }]),
      { label: lang === "zh" ? "正在生成答案" : "Generating answer", status: "running" as const }],
    ...normalized, intent: result.intent, plan: result.plan, clarifications: result.clarifications,
    format: result.format || "markdown" as const,
  };
}

export async function streamAiReply(
  messageId: string, reply: string,
  update: (transform: (messages: import("./WorkspacePresentation").AiSessionMessage[]) => import("./WorkspacePresentation").AiSessionMessage[]) => void,
  signal?: AbortSignal,
) {
  const checkCancelled = () => {
    if (signal?.aborted) throw signal.reason || new Error("Request cancelled");
  };
  const chunkSize = 12;
  for (let end = chunkSize; end < reply.length; end += chunkSize) {
    checkCancelled();
    const visible = reply.slice(0, end);
    update(current => current.map(message => message.id === messageId ? { ...message, streaming: true, content: visible } : message));
    await new Promise(resolve => window.setTimeout(resolve, 16));
  }
  checkCancelled();
  update(current => current.map(message => message.id === messageId ? {
    ...message, status: "done", streaming: false, content: reply,
    steps: message.steps?.map(step => step.status === "running" ? { ...step, status: "done" as const } : step),
  } : message));
}
