import type { Language, PlannerData, Settings } from "../types";
import { buildCommandSearchIndex, searchCommands, type CommandSearchResult } from "./commandSearch";
import { localIsoDate } from "./localDate";
import { addDays } from "./recurrence";

export type InstantSkillMatch =
  | { kind: "navigate"; mode?: "execute" | "planning"; view?: "daily" | "3day" | "weekly" | "month"; date?: string; jumpNow?: boolean; settingsCategory?: string; openPanel?: "ai" | "history" | "shortcuts" | "command"; label: string }
  | { kind: "set_theme"; theme: "light" | "dark" | "system"; label: string }
  | { kind: "set_language"; language: "zh" | "en"; label: string }
  | { kind: "timer_pause"; label: string }
  | { kind: "timer_start"; taskId?: string; taskTitle?: string; label: string }
  | { kind: "auto_plan_today"; label: string }
  | { kind: "quick_task"; title: string; label: string }
  | { kind: "quick_note"; content: string; label: string }
  | { kind: "quick_habit"; title: string; label: string }
  | { kind: "complete_task"; taskId: string; taskTitle: string; label: string }
  | { kind: "checkin_habit"; habitId: string; habitTitle: string; date: string; label: string };

export type UniversalSuggestionItem = {
  id: string;
  kind: "skill" | "action" | "task" | "project" | "habit" | "course" | "setting" | "ai";
  title: string;
  subtitle?: string;
  badge?: string;
  commandText?: string;
  shortcut?: string;
  searchResult?: CommandSearchResult;
  skill?: InstantSkillMatch;
};

export type ActiveUniversalContext = {
  page?: "execute" | "planning";
  timelineView?: "daily" | "3day" | "weekly" | "month";
  currentViewDate?: string;
  focusedTaskId?: string;
  focusedTaskTitle?: string;
  timerRunning?: boolean;
};

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
const isCompound = (s: string) => /(并且|然后|顺便|同时|再把|再帮|并把|并开始|并安排|\band then\b|\bthen\b|\bplus\b)/i.test(s);

type Rule = [RegExp, (today: string, zh: boolean) => InstantSkillMatch];

const RULES: Rule[] = [
  [/^(?:打开|进入|切换到|去|查看)?(?:规划页|规划工作区|长期规划|规划)$|^(?:open )?planning(?: view)?$/i, (_, zh) => ({ kind: "navigate", mode: "planning", label: zh ? "已打开规划页" : "Opened Planning" })],
  [/^(?:打开|进入|切换到|回到|去)?(?:执行页|时间轴|主界面|执行工作区)$|^(?:open execute|execute view|timeline)$/i, (_, zh) => ({ kind: "navigate", mode: "execute", label: zh ? "已回到执行页" : "Opened Execute" })],
  [/^(?:切换|打开|查看|看)?(?:日视图|单日视图)$|^(?:daily|day)(?: view)?$/i, (_, zh) => ({ kind: "navigate", mode: "execute", view: "daily", label: zh ? "日视图" : "Daily view" })],
  [/^(?:切换|打开|查看|看)?(?:三日视图|3日视图)$|^3[- ]?day(?: view)?$/i, (_, zh) => ({ kind: "navigate", mode: "execute", view: "3day", label: zh ? "三日视图" : "3-day view" })],
  [/^(?:切换|打开|查看|看)?(?:周视图|本周视图)$|^(?:weekly|week)(?: view)?$/i, (_, zh) => ({ kind: "navigate", mode: "execute", view: "weekly", label: zh ? "周视图" : "Weekly view" })],
  [/^(?:切换|打开|查看|看)?(?:月视图|本月视图)$|^(?:monthly|month)(?: view)?$/i, (_, zh) => ({ kind: "navigate", mode: "execute", view: "month", label: zh ? "月视图" : "Monthly view" })],
  [/^(?:回到现在|回到今天|跳到现在|跳到今天|定位现在|今天)$|^(?:today|go to today|jump to now|back to now|now)$/i, (d, zh) => ({ kind: "navigate", mode: "execute", date: d, jumpNow: true, label: zh ? "已回到现在" : "Jumped to now" })],
  [/^(?:看|打开|跳到|切换到)明天$|^(?:go to )?tomorrow$/i, (d, zh) => ({ kind: "navigate", mode: "execute", date: addDays(d, 1), label: zh ? "明天" : "Tomorrow" })],
  [/^(?:看|打开|跳到|切换到)后天$|^day after tomorrow$/i, (d, zh) => ({ kind: "navigate", mode: "execute", date: addDays(d, 2), label: zh ? "后天" : "Day after tomorrow" })],
  [/^(?:看|打开|跳到|切换到)昨天$|^(?:go to )?yesterday$/i, (d, zh) => ({ kind: "navigate", mode: "execute", date: addDays(d, -1), label: zh ? "昨天" : "Yesterday" })],
  [/^(?:打开|显示)?(?:navo\s*ai|ai面板|ai对话|ai助手)$|^open ai$/i, (_, zh) => ({ kind: "navigate", openPanel: "ai", label: zh ? "Navo AI" : "Navo AI" })],
  [/^(?:打开|查看)?(?:活动历史|历史记录)$|^(?:open |activity )?history$/i, (_, zh) => ({ kind: "navigate", openPanel: "history", label: zh ? "活动历史" : "Activity history" })],
  [/^(?:打开|查看)?(?:快捷键|快捷键列表|快捷键帮助)$|^(?:keyboard )?shortcuts$/i, (_, zh) => ({ kind: "navigate", openPanel: "shortcuts", label: zh ? "快捷键" : "Shortcuts" })],
  [/^(?:打开)?(?:插件市场|插件页|插件设置|扩展市场)$|^(?:open )?(?:plugins|extensions)$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "plugins", label: zh ? "插件市场" : "Plugins" })],
  [/^(?:打开)?(?:外观设置|主题设置)$|^appearance settings$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "appearance", label: zh ? "外观设置" : "Appearance" })],
  [/^(?:打开)?(?:ai设置|模型设置)$|^ai settings$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "ai", label: zh ? "AI 设置" : "AI settings" })],
  [/^(?:打开)?(?:课表设置|课程表设置)$|^timetable settings$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "timetable", label: zh ? "课表设置" : "Timetable" })],
  [/^(?:打开)?(?:备份|备份恢复|备份与恢复|数据备份)$|^(?:open )?backup$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "account-data", label: zh ? "备份与恢复" : "Backup" })],
  [/^(?:打开)?设置$|^(?:open )?settings$/i, (_, zh) => ({ kind: "navigate", settingsCategory: "general", label: zh ? "设置" : "Settings" })],
  [/^(?:切换|开启|打开|调成|设为|换到)?(?:深色模式|暗黑模式|夜间模式|深色主题|暗色模式)$|^(?:switch to |enable )?dark(?: mode)?$/i, (_, zh) => ({ kind: "set_theme", theme: "dark", label: zh ? "已切换深色模式" : "Dark mode" })],
  [/^(?:切换|开启|打开|调成|设为|换到)?(?:浅色模式|日间模式|亮色模式|浅色主题|白天模式)$|^(?:switch to |enable )?light(?: mode)?$/i, (_, zh) => ({ kind: "set_theme", theme: "light", label: zh ? "已切换浅色模式" : "Light mode" })],
  [/^(?:切换|调成|设为)?(?:跟随系统|跟随系统主题|自动主题)$|^(?:system theme|follow system)$/i, (_, zh) => ({ kind: "set_theme", theme: "system", label: zh ? "跟随系统" : "System theme" })],
  [/^(?:切换|换成|设为)(?:英文|英语)$|^(?:switch to )?english(?: mode)?$/i, () => ({ kind: "set_language", language: "en", label: "Switched to English" })],
  [/^(?:切换|换成|设为)(?:中文|汉语)$|^(?:switch to )?chinese(?: mode)?$/i, () => ({ kind: "set_language", language: "zh", label: "已切换为中文" })],
  [/^(?:暂停|停止)(?:计时|专注)$|^(?:pause|stop) (?:timer|focus)$|^暂停$/i, (_, zh) => ({ kind: "timer_pause", label: zh ? "已暂停计时" : "Timer paused" })],
  [/^(?:智能|自动)(?:排程|安排)今天$|^auto[- ]?plan today$/i, (_, zh) => ({ kind: "auto_plan_today", label: zh ? "已启动智能排程" : "Auto-planning today" })],
];

const SLASH: Array<[string, string, string, string]> = [
  ["/task", "新建任务", "New task", "/task "],
  ["/note", "快速笔记", "Quick note", "/note "],
  ["/habit", "新建习惯", "New habit", "/habit "],
  ["/plan", "规划页", "Planning", "/plan"],
  ["/today", "回到现在", "Jump to now", "/today"],
  ["/week", "周视图", "Weekly view", "/week"],
  ["/month", "月视图", "Monthly view", "/month"],
  ["/timer", "开始专注", "Start timer", "/timer"],
  ["/pause", "暂停计时", "Pause timer", "/pause"],
  ["/autoplan", "智能排程今天", "Auto-plan today", "/autoplan"],
  ["/dark", "深色模式", "Dark mode", "/dark"],
  ["/light", "浅色模式", "Light mode", "/light"],
  ["/settings", "设置", "Settings", "/settings"],
  ["/plugins", "插件市场", "Plugins", "/plugins"],
  ["/ai", "打开 AI", "Open AI", "/ai"],
];

export function matchInstantUniversalSkill(
  rawInput: string,
  options: { lang: Language; data?: PlannerData | null; today?: string; activeContext?: ActiveUniversalContext },
): InstantSkillMatch | null {
  const { lang, data, activeContext } = options;
  const zh = lang === "zh";
  const today = options.today || localIsoDate();
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/")) {
    const i = trimmed.indexOf(" ");
    const cmd = (i === -1 ? trimmed : trimmed.slice(0, i)).toLowerCase();
    const arg = i === -1 ? "" : trimmed.slice(i + 1).trim();
    const map: Record<string, () => InstantSkillMatch | null> = {
      "/plan": () => ({ kind: "navigate", mode: "planning", label: zh ? "已打开规划页" : "Opened Planning" }),
      "/execute": () => ({ kind: "navigate", mode: "execute", label: zh ? "已回到执行页" : "Opened Execute" }),
      "/today": () => ({ kind: "navigate", mode: "execute", date: today, jumpNow: true, label: zh ? "已回到现在" : "Jumped to now" }),
      "/now": () => ({ kind: "navigate", mode: "execute", date: today, jumpNow: true, label: zh ? "已回到现在" : "Jumped to now" }),
      "/day": () => ({ kind: "navigate", mode: "execute", view: "daily", label: zh ? "日视图" : "Daily view" }),
      "/3day": () => ({ kind: "navigate", mode: "execute", view: "3day", label: zh ? "三日视图" : "3-day view" }),
      "/week": () => ({ kind: "navigate", mode: "execute", view: "weekly", label: zh ? "周视图" : "Weekly view" }),
      "/month": () => ({ kind: "navigate", mode: "execute", view: "month", label: zh ? "月视图" : "Monthly view" }),
      "/dark": () => ({ kind: "set_theme", theme: "dark", label: zh ? "已切换深色模式" : "Dark mode" }),
      "/light": () => ({ kind: "set_theme", theme: "light", label: zh ? "已切换浅色模式" : "Light mode" }),
      "/system": () => ({ kind: "set_theme", theme: "system", label: zh ? "跟随系统" : "System theme" }),
      "/zh": () => ({ kind: "set_language", language: "zh", label: "已切换为中文" }),
      "/en": () => ({ kind: "set_language", language: "en", label: "Switched to English" }),
      "/pause": () => ({ kind: "timer_pause", label: zh ? "已暂停计时" : "Timer paused" }),
      "/autoplan": () => ({ kind: "auto_plan_today", label: zh ? "已启动智能排程" : "Auto-planning today" }),
      "/ai": () => ({ kind: "navigate", openPanel: "ai", label: "Navo AI" }),
      "/history": () => ({ kind: "navigate", openPanel: "history", label: zh ? "活动历史" : "History" }),
      "/shortcuts": () => ({ kind: "navigate", openPanel: "shortcuts", label: zh ? "快捷键" : "Shortcuts" }),
      "/settings": () => ({ kind: "navigate", settingsCategory: arg || "general", label: zh ? "设置" : "Settings" }),
      "/plugins": () => ({ kind: "navigate", settingsCategory: "plugins", label: zh ? "插件市场" : "Plugins" }),
      "/timer": () => {
        const hit = arg ? data?.tasks?.find((t) => !t.completed && norm(t.title) === norm(arg)) : undefined;
        const id = hit?.id || (!arg ? activeContext?.focusedTaskId : undefined);
        const title = hit?.title || activeContext?.focusedTaskTitle || "";
        return id ? { kind: "timer_start", taskId: id, taskTitle: title, label: zh ? `专注 · ${title}` : `Focus · ${title}` } : null;
      },
      "/task": () => (arg && !isCompound(arg) && !/(\d{1,2}[:：点]|明天|后天|下周|今天|下午|上午|晚上|小时|分钟|min|pm|am)/i.test(arg)
        ? { kind: "quick_task", title: arg, label: zh ? `已创建 · ${arg}` : `Created · ${arg}` } : null),
      "/note": () => (arg ? { kind: "quick_note", content: arg, label: zh ? "已保存笔记" : "Note saved" } : null),
      "/habit": () => (arg ? { kind: "quick_habit", title: arg, label: zh ? `已创建习惯 · ${arg}` : `Created · ${arg}` } : null),
    };
    return map[cmd]?.() || null;
  }

  if (isCompound(trimmed)) return null;
  const clean = trimmed.replace(/[。.!！,，；;？?]+$/g, "").trim();
  for (const [re, build] of RULES) if (re.test(clean)) return build(today, zh);

  if (/^(?:开始专注|继续计时|恢复计时|开始计时|start timer|resume timer|start focus)$/i.test(clean) && activeContext?.focusedTaskId) {
    return { kind: "timer_start", taskId: activeContext.focusedTaskId, taskTitle: activeContext.focusedTaskTitle, label: zh ? `专注 · ${activeContext.focusedTaskTitle || ""}` : `Focus · ${activeContext.focusedTaskTitle || ""}` };
  }
  const hMatch = /^(?:打卡|完成习惯|check[- ]?in)\s+(.+)$/i.exec(clean);
  if (hMatch && data?.habits?.length) {
    const hits = data.habits.filter((h) => !h.archived && norm(h.title) === norm(hMatch[1]));
    if (hits.length === 1) return { kind: "checkin_habit", habitId: hits[0].id, habitTitle: hits[0].title, date: today, label: zh ? `已打卡 · ${hits[0].title}` : `Checked in · ${hits[0].title}` };
  }
  const tMatch = /^(?:完成任务|完成|勾选完成|complete|done)\s+(.+)$/i.exec(clean);
  if (tMatch && data?.tasks?.length) {
    const hits = data.tasks.filter((t) => !t.completed && norm(t.title) === norm(tMatch[1]));
    if (hits.length === 1) return { kind: "complete_task", taskId: hits[0].id, taskTitle: hits[0].title, label: zh ? `已完成 · ${hits[0].title}` : `Completed · ${hits[0].title}` };
  }
  return null;
}

export function buildUniversalSuggestions(
  query: string,
  data: PlannerData | null | undefined,
  settings: Settings | null | undefined,
  lang: Language,
  ctx?: ActiveUniversalContext,
): UniversalSuggestionItem[] {
  const zh = lang === "zh";
  const trimmed = query.trim();
  if (!trimmed) {
    const out: UniversalSuggestionItem[] = [];
    if (ctx?.timerRunning) out.push({ id: "s-pause", kind: "skill", title: zh ? "暂停当前计时" : "Pause timer", badge: zh ? "立即" : "Instant", commandText: zh ? "暂停计时" : "pause timer", skill: { kind: "timer_pause", label: zh ? "已暂停计时" : "Timer paused" } });
    else if (ctx?.focusedTaskTitle) out.push({ id: "s-focus", kind: "skill", title: zh ? `专注「${ctx.focusedTaskTitle.slice(0, 18)}」` : `Focus “${ctx.focusedTaskTitle.slice(0, 20)}”`, badge: zh ? "立即" : "Instant", commandText: zh ? "开始专注" : "start focus", skill: { kind: "timer_start", taskId: ctx.focusedTaskId, taskTitle: ctx.focusedTaskTitle, label: ctx.focusedTaskTitle } });
    const dark = settings?.baseMode === "dark";
    out.push(
      { id: "s-plan", kind: "ai", title: zh ? "安排今天空档时间" : "Plan free slots today", badge: "AI", commandText: zh ? "帮我看看今天的空档并把待办任务合理安排好" : "Check today's free slots and schedule my open tasks" },
      { id: "s-cls", kind: "ai", title: zh ? "今天还有哪些课和任务？" : "What's left today?", badge: "AI", commandText: zh ? "总结我今天剩下的课程和任务安排" : "Summarize my remaining classes and tasks today" },
      { id: "s-nav", kind: "skill", title: ctx?.page === "planning" ? (zh ? "回到执行页" : "Open Execute") : (zh ? "打开规划页" : "Open Planning"), badge: zh ? "立即" : "Instant", commandText: ctx?.page === "planning" ? "打开执行页" : "打开规划页", skill: { kind: "navigate", mode: ctx?.page === "planning" ? "execute" : "planning", label: ctx?.page === "planning" ? (zh ? "执行页" : "Execute") : (zh ? "规划页" : "Planning") } },
      { id: "s-theme", kind: "skill", title: dark ? (zh ? "切换浅色模式" : "Light mode") : (zh ? "切换深色模式" : "Dark mode"), badge: zh ? "立即" : "Instant", commandText: dark ? "浅色模式" : "深色模式", skill: { kind: "set_theme", theme: dark ? "light" : "dark", label: dark ? (zh ? "浅色模式" : "Light mode") : (zh ? "深色模式" : "Dark mode") } },
    );
    return out.slice(0, 5);
  }
  if (trimmed.startsWith("/")) {
    const tok = trimmed.split(/\s+/)[0].toLowerCase();
    return SLASH.filter(([c, z, e]) => c.startsWith(tok) || z.includes(tok.slice(1)) || e.toLowerCase().includes(tok.slice(1))).slice(0, 7)
      .map(([c, z, e, sample]) => ({ id: c, kind: "skill", title: `${c}  ${zh ? z : e}`, badge: zh ? "技能" : "Skill", commandText: sample }));
  }
  const instant = matchInstantUniversalSkill(trimmed, { lang, data, activeContext: ctx });
  const items: UniversalSuggestionItem[] = [instant
    ? { id: "instant", kind: "skill", title: instant.label, subtitle: zh ? "本地直接执行" : "Runs locally", badge: zh ? "立即" : "Instant", commandText: trimmed, skill: instant }
    : { id: "ai", kind: "ai", title: zh ? `执行：「${trimmed.slice(0, 32)}」` : `Run: “${trimmed.slice(0, 36)}”`, subtitle: zh ? "NavoPath AI 直接执行" : "Run with AI", badge: "↵", commandText: trimmed }];
  if (data && settings) {
    for (const hit of searchCommands(buildCommandSearchIndex(data, settings), trimmed).slice(0, 5)) {
      if (hit.kind !== "book" && hit.kind !== "note") items.push({ id: `s:${hit.id}`, kind: hit.kind, title: hit.title, subtitle: hit.subtitle, shortcut: hit.shortcut, searchResult: hit });
    }
  }
  return items.slice(0, 6);
}
