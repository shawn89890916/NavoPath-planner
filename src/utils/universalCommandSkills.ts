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
  | { kind: "complete_task"; taskId: string; taskTitle: string; completed?: boolean; label: string }
  | { kind: "schedule_task"; title: string; date: string; start?: string; end?: string; durationMinutes?: number; allDay?: boolean; label: string }
  | { kind: "set_all_day"; taskId: string; taskTitle: string; date: string; label: string }
  | { kind: "reschedule_task"; taskId: string; taskTitle: string; date: string; start: string; end: string; durationMinutes: number; label: string }
  | { kind: "unschedule_task"; taskId: string; taskTitle: string; label: string }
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
  currentTaskId?: string;
  currentTaskTitle?: string;
  recentlyEndedTaskId?: string;
  recentlyEndedTaskTitle?: string;
  currentTime?: string;
  timerRunning?: boolean;
};

type PeriodHint = "morning" | "noon" | "afternoon" | "evening";

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
const isCompound = (s: string) => /(并且|然后|顺便|同时|再把|再帮|并把|并开始|并安排|\band then\b|\bthen\b|\bplus\b)/i.test(s);
const BLOCKED_LOCAL_RE = /(?:[?？]|^(?:今天|明天|这周|本周|下周)?\s*(?:还有|有什么|有哪些|帮我看|看看|查|总结|分析|多少|几点|什么时候|能不能|可以|如何|怎么|what|show|list|how|why|summarize|find)\b|(?:删掉|删除|移除|归档|清空|delete|remove|archive)|(?:课表|课程|调休|放假|停课|调课|加一节|一节.{0,8}课|course|class|holiday)|(?:拆解|拆分|拆成|子任务|subtask)|(?:每天|每周|每月|工作日|周末|重复|every|daily|weekly|monthly))/i;
const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function stripVoiceFillers(raw: string): string {
  let s = raw.trim().replace(/[。.!！,，；;]+$/g, "").trim();
  const lead = /^(?:嗯+|呃+|啊+|哦+|那个|就是|麻烦|请|帮我|给我|替我|能不能|可不可以|uh+|um+|like|please|can you|could you)\s*/i;
  for (let i = 0; i < 4; i += 1) {
    const next = s.replace(lead, "").trim();
    if (next === s) break;
    s = next;
  }
  return s.replace(/(?:吧|呀|啊|呢|一下|谢谢|pls|please)$/i, "").trim();
}

const CN_DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function parseChineseNumber(raw: string): number {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s === "十") return 10;
  if (s.includes("十")) {
    const [tens, ones] = s.split("十");
    const t = tens ? (CN_DIGIT[tens] ?? NaN) : 1;
    const o = ones ? (CN_DIGIT[ones] ?? NaN) : 0;
    return Number.isFinite(t) && Number.isFinite(o) ? t * 10 + o : NaN;
  }
  if (s.length === 1 && s in CN_DIGIT) return CN_DIGIT[s];
  if (s.length === 2 && s[0] in CN_DIGIT && s[1] in CN_DIGIT) return CN_DIGIT[s[0]] * 10 + CN_DIGIT[s[1]];
  return NaN;
}

function clockToMinutes(clock?: string): number {
  const m = CLOCK_RE.exec(String(clock || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

function minutesToClock(total: number): string {
  const clamped = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function roundTo15(mins: number): number {
  return Math.round(mins / 15) * 15;
}

function ceilTo15(mins: number): number {
  return Math.ceil(mins / 15) * 15;
}

function parseWeekdayChar(ch: string): number {
  return ({ 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 } as Record<string, number>)[ch] ?? -1;
}

function weekdayDate(today: string, targetWd: number, nextWeek: boolean): string {
  const d = new Date(`${today}T00:00:00Z`);
  const curWd = d.getUTCDay();
  const monCur = (curWd + 6) % 7;
  const monTarget = (targetWd + 6) % 7;
  let offset = monTarget - monCur;
  if (nextWeek) offset += 7;
  else if (offset < 0) offset += 7;
  return addDays(today, offset);
}

function parsePeriodHint(text: string): { period?: PeriodHint; matched: string } {
  const m = /(今早|明早|早上|清晨|早晨|上午|中午|下午|傍晚|今晚|明晚|晚上|夜间|\bmorning\b|\bnoon\b|\bafternoon\b|\bevening\b|\btonight\b)/i.exec(text);
  if (!m) return { matched: "" };
  const tok = m[1].toLowerCase();
  if (tok === "今早" || tok === "明早" || tok === "早上" || tok === "清晨" || tok === "早晨" || tok === "上午" || tok === "morning") return { period: "morning", matched: m[1] };
  if (tok === "中午" || tok === "noon") return { period: "noon", matched: m[1] };
  if (tok === "下午" || tok === "afternoon") return { period: "afternoon", matched: m[1] };
  return { period: "evening", matched: m[1] };
}

function parseRelativeDate(text: string, today: string): { date: string; matched: string; periodHint?: PeriodHint } | null {
  const rules: Array<[RegExp, (m: RegExpExecArray) => { date: string; periodHint?: PeriodHint }]> = [
    [/大后天/, () => ({ date: addDays(today, 3) })],
    [/后天|day after tomorrow/i, () => ({ date: addDays(today, 2) })],
    [/明早/, () => ({ date: addDays(today, 1), periodHint: "morning" })],
    [/明晚/, () => ({ date: addDays(today, 1), periodHint: "evening" })],
    [/明天|明日|\btomorrow\b/i, () => ({ date: addDays(today, 1) })],
    [/今早/, () => ({ date: today, periodHint: "morning" })],
    [/今晚|\btonight\b/i, () => ({ date: today, periodHint: "evening" })],
    [/今天|今日|\btoday\b/i, () => ({ date: today })],
    [/昨天|昨日|\byesterday\b/i, () => ({ date: addDays(today, -1) })],
    [/下(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/, (m) => ({ date: weekdayDate(today, parseWeekdayChar(m[1]), true) })],
    [/(?:这|本)(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/, (m) => ({ date: weekdayDate(today, parseWeekdayChar(m[1]), false) })],
    [/(?:周|星期|礼拜)([一二三四五六日天])/, (m) => ({ date: weekdayDate(today, parseWeekdayChar(m[1]), false) })],
  ];
  for (const [re, build] of rules) {
    const match = re.exec(text);
    if (match) {
      const built = build(match);
      return { date: built.date, matched: match[0], ...(built.periodHint ? { periodHint: built.periodHint } : {}) };
    }
  }
  return null;
}

function parseDurationMinutes(text: string): { minutes: number; matched: string } | null {
  const hm = /([0-9零一二两三四五六七八九十]+)\s*(?:个)?小时\s*(半|[0-9零一二三四五六七八九十]+\s*分钟?)?/.exec(text);
  if (hm) {
    const hours = parseChineseNumber(hm[1]);
    if (Number.isFinite(hours) && hours >= 0 && hours <= 8) {
      const tail = (hm[2] || "").trim();
      const extra = tail === "半" ? 30 : tail ? parseChineseNumber(tail.replace(/分钟?$/, "")) : 0;
      const total = hours * 60 + (Number.isFinite(extra) ? extra : 0);
      if (total >= 15 && total <= 480) return { minutes: roundTo15(total), matched: hm[0] };
    }
  }
  const half = /半(?:个)?小时/.exec(text);
  if (half) return { minutes: 30, matched: half[0] };
  const quarter = /一刻钟/.exec(text);
  if (quarter) return { minutes: 15, matched: quarter[0] };
  const decH = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i.exec(text);
  if (decH) {
    const total = roundTo15(Number(decH[1]) * 60);
    if (total >= 15 && total <= 480) return { minutes: total, matched: decH[0] };
  }
  const minZh = /([0-9零一二两三四五六七八九十]+)\s*分钟/.exec(text);
  if (minZh) {
    const val = parseChineseNumber(minZh[1]);
    if (Number.isFinite(val) && val >= 5 && val <= 480) return { minutes: Math.max(15, roundTo15(val)), matched: minZh[0] };
  }
  const minEn = /(\d+)\s*(?:minutes?|mins?|m)\b/i.exec(text);
  if (minEn) {
    const val = Number(minEn[1]);
    if (val >= 5 && val <= 480) return { minutes: Math.max(15, roundTo15(val)), matched: minEn[0] };
  }
  return null;
}

function parseSingleClock(raw: string, periodHint?: PeriodHint): number {
  const s = raw.trim().toLowerCase();
  const colon = /^(\d{1,2})[:：](\d{2})\s*(am|pm)?$/.exec(s);
  if (colon) {
    let h = Number(colon[1]);
    const min = Number(colon[2]);
    if (colon[3] === "pm" && h < 12) h += 12;
    if (colon[3] === "am" && h === 12) h = 0;
    if (!colon[3] && (periodHint === "afternoon" || periodHint === "evening") && h >= 1 && h <= 11) h += 12;
    if (!colon[3] && periodHint === "noon" && h >= 1 && h <= 6) h += 12;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return roundTo15(h * 60 + min);
    return -1;
  }
  const en = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/.exec(s);
  if (en) {
    let h = Number(en[1]);
    const min = en[2] ? Number(en[2]) : 0;
    if (en[3] === "pm" && h < 12) h += 12;
    if (en[3] === "am" && h === 12) h = 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return roundTo15(h * 60 + min);
    return -1;
  }
  const zh = /^([0-9零一二两三四五六七八九十]+)\s*[点时]\s*(半|三刻|一刻|([0-9零一二三四五六七八九十]+)\s*分?)?$/.exec(s);
  if (zh) {
    let h = parseChineseNumber(zh[1]);
    if (!Number.isFinite(h) || h < 0 || h > 23) return -1;
    let min = 0;
    if (zh[2] === "半") min = 30;
    else if (zh[2] === "一刻") min = 15;
    else if (zh[2] === "三刻") min = 45;
    else if (zh[3]) {
      const mVal = parseChineseNumber(zh[3]);
      if (!Number.isFinite(mVal) || mVal < 0 || mVal > 59) return -1;
      min = mVal;
    }
    if ((periodHint === "afternoon" || periodHint === "evening") && h >= 1 && h <= 11) h += 12;
    else if (periodHint === "noon" && h >= 1 && h <= 6) h += 12;
    return roundTo15(h * 60 + min);
  }
  return -1;
}

function parseClockAndRange(text: string, datePeriodHint?: PeriodHint): {
  start?: string;
  end?: string;
  durationMinutes?: number;
  period?: PeriodHint;
  matchedParts: string[];
} {
  const periodInfo = parsePeriodHint(text);
  const period = periodInfo.period || datePeriodHint;
  const matchedParts: string[] = [];
  if (periodInfo.matched) matchedParts.push(periodInfo.matched);

  const rangeRe = /(?:from\s+)?(\d{1,2}[:：]\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm)|[0-9零一二两三四五六七八九十]+\s*[点时](?:半|一刻|三刻|[0-9零一二三四五六七八九十]+分?)?)\s*(?:到|至|-|~|–|—|\bto\b)\s*(\d{1,2}[:：]\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm)|[0-9零一二两三四五六七八九十]+\s*[点时](?:半|一刻|三刻|[0-9零一二三四五六七八九十]+分?)?)/i;
  const rm = rangeRe.exec(text);
  if (rm) {
    let sm = parseSingleClock(rm[1], period);
    let em = parseSingleClock(rm[2], period);
    if (sm >= 0 && em >= 0) {
      if (sm < 12 * 60 && !period && em < sm) { sm += 12 * 60; em += 12 * 60; }
      else if (em <= sm && em < 12 * 60) em += 12 * 60;
      const dur = em - sm;
      if (dur >= 15 && dur <= 480 && em <= 1440) {
        matchedParts.push(rm[0]);
        return { start: minutesToClock(sm), end: minutesToClock(em), durationMinutes: dur, period, matchedParts };
      }
    }
  }

  const singleRe = /(\d{1,2}[:：]\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm)|[0-9零一二两三四五六七八九十]+\s*[点时](?:半|一刻|三刻|[0-9零一二三四五六七八九十]+分?)?)/i;
  const smMatch = singleRe.exec(text);
  if (smMatch) {
    const sm = parseSingleClock(smMatch[1], period);
    if (sm >= 0 && sm < 1440) {
      matchedParts.push(smMatch[0]);
      return { start: minutesToClock(sm), period, matchedParts };
    }
  }

  return { period, matchedParts };
}

function periodBounds(period?: PeriodHint): [number, number] {
  if (period === "morning") return [9 * 60, 12 * 60];
  if (period === "noon") return [12 * 60, 14 * 60];
  if (period === "afternoon") return [14 * 60, 18 * 60 + 30];
  if (period === "evening") return [19 * 60, 23 * 60];
  return [9 * 60, 22 * 60];
}

function busyIntervalsForDate(data: PlannerData | null | undefined, date: string, ignoreTaskId?: string): Array<[number, number]> {
  const busy: Array<[number, number]> = [];
  if (!data) return busy;
  const pushSlot = (s?: string, e?: string) => {
    const sm = clockToMinutes(s);
    let em = clockToMinutes(e);
    if (sm < 0 || em < 0) return;
    if (em <= sm) em = 1440;
    busy.push([sm, em]);
  };
  for (const t of data.tasks || []) {
    if (ignoreTaskId && t.id === ignoreTaskId) continue;
    for (const r of t.timelineRecords || []) {
      if (r.executionStatus && r.executionStatus !== "scheduled") continue;
      if (r.scheduledDate === date) pushSlot(r.scheduledStart, r.scheduledEnd);
    }
    if (t.scheduledDate === date && t.scheduledStart && t.scheduledEnd) pushSlot(t.scheduledStart, t.scheduledEnd);
  }
  for (const pb of data.projectProgressBlocks || []) {
    if (pb && pb.scheduledDate === date) pushSlot(pb.scheduledStart, pb.scheduledEnd);
  }
  for (const ev of data.events || []) {
    if (!ev || ev.timetableHidden) continue;
    const evDate = ev.startDate || ev.date;
    if (evDate === date && (!ev.excludedDates || !ev.excludedDates.includes(date))) {
      pushSlot(ev.startTime, ev.endTime);
    }
  }
  return busy;
}

export function hasLocalScheduleConflict(
  data: PlannerData | null | undefined,
  date: string,
  start: string,
  end: string,
  ignoreTaskId?: string,
): boolean {
  const sm = clockToMinutes(start);
  let em = clockToMinutes(end);
  if (sm < 0 || em < 0) return false;
  if (em <= sm) em = 1440;
  return busyIntervalsForDate(data, date, ignoreTaskId).some(([bs, be]) => sm < be && em > bs);
}

export function findLocalFreeSlot(
  data: PlannerData | null | undefined,
  date: string,
  durationMinutes: number,
  minStartMin: number,
  maxEndMin: number,
  ignoreTaskId?: string,
): { start: string; end: string } | null {
  const dur = Math.max(15, roundTo15(durationMinutes));
  const busy = busyIntervalsForDate(data, date, ignoreTaskId);
  for (let s = ceilTo15(minStartMin); s + dur <= maxEndMin; s += 15) {
    const e = s + dur;
    if (!busy.some(([bs, be]) => s < be && e > bs)) {
      return { start: minutesToClock(s), end: minutesToClock(e) };
    }
  }
  return null;
}

function resolveLocalTaskTarget(
  refText: string,
  data: PlannerData | null | undefined,
  ctx?: ActiveUniversalContext,
  options?: { includeCompleted?: boolean },
): PlannerData["tasks"][number] | null {
  const tasks = data?.tasks || [];
  if (!tasks.length) return null;
  const r = refText.trim().replace(/(?:这个|那个)?(?:任务|事项|块)$/g, "").trim();
  const findById = (id?: string) => (id ? tasks.find((t) => t.id === id) || null : null);
  if (/^(?:刚才|上一个|刚才那个|上一条|last|previous|just\s+now)$/i.test(r) || /(?:刚才|上一个|刚才那个)/i.test(refText)) {
    return findById(ctx?.recentlyEndedTaskId) || findById(ctx?.currentTaskId) || findById(ctx?.focusedTaskId);
  }
  if (!r || /^(?:现在|当前|这个|手头|正在做|current|this|it)$/i.test(r) || /(?:现在的任务|当前任务|这个任务)/i.test(refText)) {
    return findById(ctx?.currentTaskId) || findById(ctx?.focusedTaskId);
  }
  const n = norm(refText.replace(/^(?:的|把|将)/, ""));
  if (!n) return null;
  const pool = options?.includeCompleted ? tasks : tasks.filter((t) => !t.completed);
  const exact = pool.filter((t) => norm(t.title) === n);
  if (exact.length === 1) return exact[0];
  if (n.length >= 2) {
    const sub = pool.filter((t) => norm(t.title).includes(n));
    if (sub.length === 1) return sub[0];
  }
  return null;
}

function taskDurationMinutes(task: PlannerData["tasks"][number], today: string): { duration: number; oldDate: string; oldStart?: string } {
  const recs = (task.timelineRecords || []).filter((r) => !r.executionStatus || r.executionStatus === "scheduled");
  const latest = recs[recs.length - 1];
  if (latest?.scheduledStart && latest.scheduledEnd) {
    let dur = clockToMinutes(latest.scheduledEnd) - clockToMinutes(latest.scheduledStart);
    if (dur <= 0) dur += 1440;
    return { duration: Math.max(15, roundTo15(dur)), oldDate: latest.scheduledDate || today, oldStart: latest.scheduledStart };
  }
  if (task.scheduledStart && task.scheduledEnd) {
    let dur = clockToMinutes(task.scheduledEnd) - clockToMinutes(task.scheduledStart);
    if (dur <= 0) dur += 1440;
    return { duration: Math.max(15, roundTo15(dur)), oldDate: task.scheduledDate || today, oldStart: task.scheduledStart };
  }
  const est = Math.max(15, roundTo15(Math.round((task.estimatedHours || 0.5) * 60)));
  return { duration: est, oldDate: task.dueDate || today };
}

function cleanTaskTitle(raw: string, matchedParts: string[]): string {
  let out = raw;
  for (const part of matchedParts) {
    if (part) out = out.replace(part, " ");
  }
  return out
    .replace(/^(?:给|在|于|帮我|请|替我|给我)?\s*(?:新建|创建|添加|加个|加一个|加一条|加|安排个|安排|排个|schedule|add\s+(?:a\s+)?task|new\s+task|create\s+task)\s*/i, "")
    .replace(/^(?:任务|待办|事项)\s*[:：]?\s*/i, "")
    .replace(/\s*(?:的)?(?:任务|待办|事项)$/i, "")
    .replace(/^(?:at|on|for|的|把|个|一个|一条)\s*/i, "")
    .replace(/\s+(?:at|on|for|的)$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[,，。:：\s]+|[,，。:：\s]+$/g, "")
    .trim();
}

function parseSimpleTaskCreation(text: string, today: string, zh: boolean, data?: PlannerData | null, requireExplicitVerb = false): InstantSkillMatch | null {
  const hasExplicitVerb = /^(?:给|在|帮我|请|替我|给我)?\s*(?:明天|后天|大后天|今天|今晚|今早|下(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|(?:这|本)(?:个)?(?:周|星期|礼拜)[一二三四五六日天]|(?:周|星期|礼拜)[一二三四五六日天])?\s*(?:新建|创建|添加|加个|加一个|加一条|加|安排个|安排|排个|add(?:\s+a)?\s+task|new\s+task|create\s+task|schedule)\b/i.test(text)
    || /^(?:给)?(?:明天|后天|今天|今晚|今早)(?:新建|创建|添加|加个|加一个|加|安排)/i.test(text);
  const dateInfo = parseRelativeDate(text, today);
  const durInfo = parseDurationMinutes(text);
  const clockInfo = parseClockAndRange(text, dateInfo?.periodHint);
  if (requireExplicitVerb && !hasExplicitVerb) {
    if (!clockInfo.start && !dateInfo && !durInfo) return null;
  }
  if (!hasExplicitVerb && !clockInfo.start) return null;
  if (/(?:放到|移到|改到|挪到|换到|调到|推迟|延后|顺延|提前|move|reschedule|postpone|shift)/i.test(text)) return null;

  const matchedParts = [
    ...(dateInfo ? [dateInfo.matched] : []),
    ...(durInfo ? [durInfo.matched] : []),
    ...clockInfo.matchedParts,
  ];
  const title = cleanTaskTitle(text, matchedParts);
  if (!title || title.length > 60 || /^(?:任务|待办|事项|什么|一下|看看|开)$/i.test(title)) return null;

  const date = dateInfo?.date || today;
  const durationMinutes = clockInfo.durationMinutes || durInfo?.minutes || (clockInfo.start ? 60 : undefined);
  if (clockInfo.start) {
    const startMin = clockToMinutes(clockInfo.start);
    const endMin = startMin + (durationMinutes || 60);
    if (endMin > 1440) return null;
    const end = clockInfo.end || minutesToClock(endMin);
    if (hasLocalScheduleConflict(data, date, clockInfo.start, end)) return null;
    return {
      kind: "schedule_task",
      title,
      date,
      start: clockInfo.start,
      end,
      durationMinutes: endMin - startMin,
      label: zh ? `已排程 · ${title} ${clockInfo.start}` : `Scheduled · ${title} ${clockInfo.start}`,
    };
  }
  if (date === today && !durationMinutes) {
    return { kind: "quick_task", title, label: zh ? `已创建 · ${title}` : `Created · ${title}` };
  }
  return {
    kind: "schedule_task",
    title,
    date,
    ...(durationMinutes ? { durationMinutes } : {}),
    label: zh ? `已添加 · ${title}` : `Added · ${title}`,
  };
}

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
        const hit = arg ? resolveLocalTaskTarget(arg, data, activeContext) : resolveLocalTaskTarget("现在", data, activeContext);
        return hit ? { kind: "timer_start", taskId: hit.id, taskTitle: hit.title, label: zh ? `专注 · ${hit.title}` : `Focus · ${hit.title}` } : null;
      },
      "/task": () => {
        if (!arg || isCompound(arg) || BLOCKED_LOCAL_RE.test(arg)) return null;
        return parseSimpleTaskCreation(arg, today, zh, data, false) || { kind: "quick_task", title: arg, label: zh ? `已创建 · ${arg}` : `Created · ${arg}` };
      },
      "/note": () => (arg ? { kind: "quick_note", content: arg, label: zh ? "已保存笔记" : "Note saved" } : null),
      "/habit": () => (arg ? { kind: "quick_habit", title: arg, label: zh ? `已创建习惯 · ${arg}` : `Created · ${arg}` } : null),
    };
    return map[cmd]?.() || null;
  }

  if (isCompound(trimmed) || BLOCKED_LOCAL_RE.test(trimmed)) return null;
  const clean = stripVoiceFillers(trimmed);
  if (!clean) return null;

  for (const [re, build] of RULES) if (re.test(clean)) return build(today, zh);

  // Natural-language quick note
  const noteMatch = /^(?:记一条|记个|写一条|写个|记录|添加)?(?:笔记|备忘|想法)[:：\s]+(.+)$/.exec(clean)
    || /^(?:帮我?)?记一下[:：\s]+(.+)$/.exec(clean)
    || /^(?:note|memo)[:\s]+(.+)$/i.exec(clean);
  if (noteMatch?.[1]?.trim()) {
    return { kind: "quick_note", content: noteMatch[1].trim(), label: zh ? "已保存笔记" : "Note saved" };
  }

  // Natural-language start timer
  if (/^(?:给)?(?:现在的任务|当前任务|这个任务)?(?:开始专注|继续计时|恢复计时|开始计时|启动计时|start timer|resume timer|start focus)$/i.test(clean)) {
    const hit = resolveLocalTaskTarget("现在", data, activeContext);
    if (hit) return { kind: "timer_start", taskId: hit.id, taskTitle: hit.title, label: zh ? `专注 · ${hit.title}` : `Focus · ${hit.title}` };
  }
  const timerStartMatch = /^(?:给|对)?(.+?)(?:开始专注|开始计时|启动计时)$/.exec(clean)
    || /^(?:开始专注|开始计时|启动计时|start timer(?: for)?|focus on)\s+(.+)$/i.exec(clean);
  if (timerStartMatch?.[1]) {
    const hit = resolveLocalTaskTarget(timerStartMatch[1], data, activeContext);
    if (hit) return { kind: "timer_start", taskId: hit.id, taskTitle: hit.title, label: zh ? `专注 · ${hit.title}` : `Focus · ${hit.title}` };
  }

  // Habit check-in
  const hMatch = /^(?:打卡|完成习惯|check[- ]?in)\s+(.+)$/i.exec(clean);
  if (hMatch && data?.habits?.length) {
    const hits = data.habits.filter((h) => !h.archived && norm(h.title) === norm(hMatch[1]));
    if (hits.length === 1) return { kind: "checkin_habit", habitId: hits[0].id, habitTitle: hits[0].title, date: today, label: zh ? `已打卡 · ${hits[0].title}` : `Checked in · ${hits[0].title}` };
  }

  // Natural-language complete / uncheck
  const uncheckBa = /^(?:把|将)?(.+?)(?:的)?(?:取消打勾|取消勾选|取消完成|撤回完成)$/.exec(clean);
  const uncheckWrap = /^取消\s*(.+?)\s*(?:的)?(?:打勾|勾选|完成|标记完成)$/.exec(clean);
  const uncheckEn = /^(?:uncheck|mark undone)\s+(.+)$/i.exec(clean);
  const uncheckDirect = /^(?:取消打勾|取消勾选|取消完成)\s*(.+)$/.exec(clean);
  if (uncheckBa || uncheckWrap || uncheckEn || uncheckDirect) {
    const ref = (uncheckBa?.[1] || uncheckWrap?.[1] || uncheckEn?.[1] || uncheckDirect?.[1] || "").trim();
    const hit = resolveLocalTaskTarget(ref, data, activeContext, { includeCompleted: true });
    if (hit) return { kind: "complete_task", taskId: hit.id, taskTitle: hit.title, completed: false, label: zh ? `已取消完成 · ${hit.title}` : `Unchecked · ${hit.title}` };
  }

  const completeBa = /^(?:把|将)(.+?)(?:打个勾|打勾|勾选|标为完成|标记完成|设为完成|完成|做完)(?:了)?$/.exec(clean);
  const completeShort = /^(刚才的任务|刚才那个|上一个任务|现在的任务|当前任务|这个任务)(?:已经)?(?:完成了|做完了|打个勾|打勾|搞定了)$/.exec(clean);
  const completeDirect = /^(?:完成任务|勾选完成|完成|勾选|打勾|打个勾|check off|tick|complete|mark done|done)\s+(.+)$/i.exec(clean);
  if (completeBa || completeShort || completeDirect) {
    const ref = (completeBa?.[1] || completeShort?.[1] || completeDirect?.[1] || "").trim();
    const hit = resolveLocalTaskTarget(ref, data, activeContext);
    if (hit) return { kind: "complete_task", taskId: hit.id, taskTitle: hit.title, completed: true, label: zh ? `已完成 · ${hit.title}` : `Completed · ${hit.title}` };
  }

  // Natural-language create all-day task (unlimited, zero conflict, instant <5ms)
  const addAllDayZh = /^(今天|明天|后天|大后天|(?:这|本|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天])?\s*(?:的)?\s*(?:全天任务|全天栏|全天)\s*(?:里|中)?\s*(?:加个|加上|添加|新建|创建|记个|放个|加)\s*(.+)$/.exec(clean)
    || /^(?:加个|加上|添加|新建|创建|记个|放个|加)\s*(今天|明天|后天|大后天|(?:这|本|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天])?\s*(?:的)?\s*(?:全天任务|全天栏|全天)\s*(.+)$/.exec(clean);
  if (addAllDayZh && !isCompound(clean)) {
    const rawDate = addAllDayZh[1] || "";
    const title = (addAllDayZh[2] || "").replace(/^(?:一个|个|任务)\s*/, "").trim();
    if (title && title.length <= 60) {
      const dateInfo = rawDate ? parseRelativeDate(rawDate, today) : null;
      const date = dateInfo?.date || activeContext?.currentViewDate || today;
      return { kind: "schedule_task", title, date, allDay: true, label: zh ? `已加入全天 · ${title}` : `All-day · ${title}` };
    }
  }

  // Natural-language move existing task to all-day
  const toAllDayBa = /^(?:把|将)?(.*?)(?:放到|添加到|移到|挪到|改到|设为|加到|放入)\s*(今天|明天|后天|大后天|(?:这|本|下)?(?:个)?(?:周|星期|礼拜)[一二三四五六日天])?\s*(?:的)?\s*(?:全天任务|全天栏|全天)(?:里|中)?$/.exec(clean);
  if (toAllDayBa && !isCompound(clean)) {
    const ref = (toAllDayBa[1] || "").trim() || "现在";
    const hit = resolveLocalTaskTarget(ref, data, activeContext);
    if (hit) {
      const dateInfo = toAllDayBa[2] ? parseRelativeDate(toAllDayBa[2], today) : null;
      const date = dateInfo?.date || activeContext?.currentViewDate || today;
      return { kind: "set_all_day", taskId: hit.id, taskTitle: hit.title, date, label: zh ? `已设为全天 · ${hit.title}` : `Moved to all-day · ${hit.title}` };
    }
  }

  // Natural-language unschedule
  const unschedMatch = /^(?:把|将)?(.*?)(?:先)?(?:取消排程|移回待办|移回时间轴)$/.exec(clean);
  if (unschedMatch) {
    const hit = resolveLocalTaskTarget(unschedMatch[1] || "现在", data, activeContext);
    if (hit) return { kind: "unschedule_task", taskId: hit.id, taskTitle: hit.title, label: zh ? `已取消排程 · ${hit.title}` : `Unscheduled · ${hit.title}` };
  }

  // Natural-language relative shift (推迟 / 提前)
  const shiftMatch = /^(?:把|将)?(.*?)(?:往后|向后|向前|往前)?(推迟|延后|推后|顺延|往后推|提前|往前移|往前推)(.+)$/.exec(clean);
  if (shiftMatch && !shiftMatch[3].trim().startsWith("到")) {
    const deltaInfo = parseDurationMinutes(shiftMatch[3]);
    const hit = resolveLocalTaskTarget(shiftMatch[1] || "现在", data, activeContext);
    if (deltaInfo && hit) {
      const slot = taskDurationMinutes(hit, today);
      if (slot.oldStart) {
        const sign = /(?:提前|往前)/.test(shiftMatch[2]) ? -1 : 1;
        const newStartMin = roundTo15(clockToMinutes(slot.oldStart) + sign * deltaInfo.minutes);
        const newEndMin = newStartMin + slot.duration;
        if (newStartMin >= 0 && newEndMin <= 1440) {
          const start = minutesToClock(newStartMin);
          const end = minutesToClock(newEndMin);
          if (!hasLocalScheduleConflict(data, slot.oldDate, start, end, hit.id)) {
            return {
              kind: "reschedule_task",
              taskId: hit.id,
              taskTitle: hit.title,
              date: slot.oldDate,
              start,
              end,
              durationMinutes: slot.duration,
              label: zh ? `已改期 · ${hit.title} ${start}` : `Moved · ${hit.title} ${start}`,
            };
          }
        }
      }
      return null;
    }
  }

  // Natural-language move / reschedule to target date/time/period
  const moveZh = /^(?:把|将)?(.*?)(?:放到|移到|改到|挪到|换到|调到|推迟到|延后到|改至)(.+)$/.exec(clean);
  const moveEn = /^(?:move|reschedule|postpone|shift)\s+(.+?)\s+to\s+(.+)$/i.exec(clean);
  if (moveZh || moveEn) {
    const ref = (moveZh?.[1] || moveEn?.[1] || "").trim();
    const targetExpr = (moveZh?.[2] || moveEn?.[2] || "").trim();
    const hit = resolveLocalTaskTarget(ref || "现在", data, activeContext);
    if (hit && targetExpr) {
      const slot = taskDurationMinutes(hit, today);
      const dateInfo = parseRelativeDate(targetExpr, today);
      const clockInfo = parseClockAndRange(targetExpr, dateInfo?.periodHint);
      const targetDate = dateInfo?.date || slot.oldDate;
      const dur = clockInfo.durationMinutes || slot.duration;
      if (clockInfo.start) {
        const sm = clockToMinutes(clockInfo.start);
        const em = sm + dur;
        if (em <= 1440) {
          const end = clockInfo.end || minutesToClock(em);
          if (!hasLocalScheduleConflict(data, targetDate, clockInfo.start, end, hit.id)) {
            return {
              kind: "reschedule_task",
              taskId: hit.id,
              taskTitle: hit.title,
              date: targetDate,
              start: clockInfo.start,
              end,
              durationMinutes: em - sm,
              label: zh ? `已改期 · ${hit.title} ${clockInfo.start}` : `Moved · ${hit.title} ${clockInfo.start}`,
            };
          }
        }
        return null;
      }
      if (dateInfo || clockInfo.period) {
        let [minS, maxE] = periodBounds(clockInfo.period);
        if (targetDate === today && activeContext?.currentTime) {
          const nowMin = clockToMinutes(activeContext.currentTime);
          if (nowMin >= 0) minS = Math.max(minS, ceilTo15(nowMin));
        }
        const free = findLocalFreeSlot(data, targetDate, dur, minS, maxE, hit.id);
        if (free) {
          return {
            kind: "reschedule_task",
            taskId: hit.id,
            taskTitle: hit.title,
            date: targetDate,
            start: free.start,
            end: free.end,
            durationMinutes: dur,
            label: zh ? `已改期 · ${hit.title} ${free.start}` : `Moved · ${hit.title} ${free.start}`,
          };
        }
        return null;
      }
    }
  }

  // Natural-language create / schedule simple task
  return parseSimpleTaskCreation(clean, today, zh, data, true);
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
