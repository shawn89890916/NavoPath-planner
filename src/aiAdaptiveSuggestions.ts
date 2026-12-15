import type { AiUserSummary, Language, PlannerData } from "./types";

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
  const hasCourseTasks = (data.tasks || []).some((task) => Boolean(task.fixedCourse));
  const timetableEnabled = isPluginEnabled(installedPlugins, "class-timetable");

  let recommendedPluginId: string | undefined;
  if (winner.persona === "student" && (!timetableEnabled || !hasCourseTasks)) {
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
}): { heading: string; suggestions: AdaptiveSuggestion[]; summary?: AiUserSummary } {
  const { data, installedPlugins = {}, enabled, lang } = params;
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

  const summary = data.aiProfile?.userSummary || summarizeUserHabits(data, installedPlugins, lang);
  const suggestions: AdaptiveSuggestion[] = [];
  const timetableEnabled = isPluginEnabled(installedPlugins, "class-timetable");
  const hasCourseTasks = (data.tasks || []).some((task) => Boolean(task.fixedCourse));
  const openCandidate = (data.tasks || []).find((task) => !task.completed && !task.scheduledStart && !task.fixedCourse);
  const activeHabit = (data.habits || []).find((habit) => !habit.archived);

  if (summary.persona === "student") {
    if (!timetableEnabled) {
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
    } else if (!hasCourseTasks) {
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
    suggestions.push({
      id: "student-study",
      kind: "prompt",
      label: zh ? "避开课程与固定安排，排出今天的复习时段" : "Schedule study blocks around classes today",
      prompt: zh ? "避开今天的课程和已排程时段，帮我安排复习和作业时间。" : "Find open slots around my classes today and schedule study and assignments.",
    });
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

  if (openCandidate) {
    suggestions.push({
      id: `task-${openCandidate.id}`,
      kind: "prompt",
      label: zh ? `拆解并安排「${openCandidate.title.slice(0, 18)}」` : `Break down & schedule “${openCandidate.title.slice(0, 24)}”`,
      prompt: zh ? `请帮我把「${openCandidate.title}」拆成可执行步骤，并安排到今天合适的时间段。` : `Break "${openCandidate.title}" into actionable steps and schedule it today.`,
    });
  }

  if (activeHabit) {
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
    suggestions.push(item);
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

export function formatMentionContextBlock(mentions: AiMention[], lang: Language): string {
  if (mentions.length === 0) return "";
  const zh = lang === "zh";
  const lines = mentions.map((mention) => `- [${mention.kind}] ${mention.title} (id: ${mention.id})${mention.detail ? ` — ${mention.detail}` : ""}`);
  return `\n\n${zh ? "已引用工作区对象（请直接基于以下对象读取或操作）：" : "Referenced workspace entities:"}\n${lines.join("\n")}`;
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
