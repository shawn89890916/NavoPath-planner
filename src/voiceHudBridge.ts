import { callAiAssistant, decideAgentRun, type AiAction, type AiClarification } from "./aiAssistantApi";
import { completeAiConversationTurn, completeAiMemoryUpdate, toAiHistory } from "./aiContext";
import type { AgentAppliedAction, AgentCommand, AgentRunState, AiConversation, Language, PlannerData, Settings } from "./types";
import { readLocalAiProviderConfig } from "./aiProviderConfig";
import { normalizeAiReply } from "./utils/aiReply";
import { setTaskCompletion } from "./utils/taskCompletion";
import { matchInstantUniversalSkill, type ActiveUniversalContext, type InstantSkillMatch } from "./utils/universalCommandSkills";

export type VoiceHudThemePayload = {
  dark: boolean;
  lang: Language;
  tokens?: Record<string, string>;
  contextLabel?: string;
  safetyLevel?: string;
};

export type VoiceHudStatusPayload = {
  phase: "transcribing" | "thinking" | "done" | "confirm" | "clarify" | "undone" | "partial-undone" | "fallback-text" | "error";
  transcript?: string;
  summary?: string;
  reply?: string;
  markdownReply?: string;
  source?: "local" | "agent" | "chat";
  conversationId?: string;
  runId?: string;
  localUndoId?: string;
  undoable?: boolean;
  undoneCommandId?: string;
  remainingUndoCount?: number;
  applied?: AgentAppliedAction[];
  clarifications?: AiClarification[];
  pending?: AgentCommand[];
  error?: string;
  errorCode?: string;
  placeholder?: string;
  contextLabel?: string;
};

const localUndoStore = new Map<string, () => Promise<void> | void>();
let stickyVoiceConversationId = "";
const voiceConversationHistory = new Map<string, Array<{ role: "user" | "assistant"; content: string }>>();
let pendingVoiceRemoteSync: Promise<void> | null = null;
let activeVoiceController: AbortController | null = null;
let activeVoiceRunSeq = 0;

export function cancelActiveVoiceCommand(): void {
  activeVoiceRunSeq += 1;
  if (activeVoiceController) {
    try { activeVoiceController.abort(); } catch { /* noop */ }
    activeVoiceController = null;
  }
}

function beginVoiceRun() {
  cancelActiveVoiceCommand();
  const controller = new AbortController();
  const seq = ++activeVoiceRunSeq;
  activeVoiceController = controller;
  return {
    controller,
    seq,
    isStale: () => controller.signal.aborted || seq !== activeVoiceRunSeq,
    finish: () => { if (activeVoiceController === controller) activeVoiceController = null; },
  };
}

async function syncBeforeServerMutation(host: Pick<VoiceHudHost, "flushPendingSync">): Promise<void> {
  if (pendingVoiceRemoteSync) await pendingVoiceRemoteSync.catch(() => undefined);
  await host.flushPendingSync?.().catch(() => undefined);
}

export function collectVoiceVocabulary(data: PlannerData | null): string[] {
  if (!data) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw?: string) => {
    const clean = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
    if (!clean || clean.length < 2 || clean.length > 24 || seen.has(clean.toLowerCase())) return;
    seen.add(clean.toLowerCase());
    out.push(clean);
  };
  const { currentDate } = localNowClock();
  const tasks = data.tasks || [];
  for (const t of tasks) if (!t.completed) add(t.title);
  for (const t of tasks) {
    if ((t.timelineRecords || []).some((r) => r.scheduledDate === currentDate) || t.scheduledDate === currentDate) {
      add(t.title);
    }
  }
  for (const h of data.habits || []) if (!h.archived) add(h.title);
  for (const p of data.projects || []) if (!p.archivedAt && !p.completed) add(p.title);
  return out.slice(0, 24);
}

export function getStickyVoiceConversationId(): string {
  if (!stickyVoiceConversationId) stickyVoiceConversationId = makeVoiceUid("conversation");
  return stickyVoiceConversationId;
}

export function setStickyVoiceConversationId(id: string): void {
  if (id && typeof id === "string") stickyVoiceConversationId = id;
}

export function resetStickyVoiceConversation(): string {
  stickyVoiceConversationId = makeVoiceUid("conversation");
  return stickyVoiceConversationId;
}

function recordVoiceTurn(conversationId: string, userText: string, assistantText: string): void {
  if (!conversationId) return;
  const prev = voiceConversationHistory.get(conversationId) || [];
  const next = [...prev];
  if (userText.trim()) next.push({ role: "user", content: userText.trim().slice(0, 2000) });
  if (assistantText.trim()) next.push({ role: "assistant", content: assistantText.trim().slice(0, 2000) });
  voiceConversationHistory.set(conversationId, next.slice(-20));
}

function mergedVoiceHistory(data: PlannerData | null, conversationId: string): Array<{ role: "user" | "assistant"; content: string }> {
  const existingConv = (data?.aiConversations || []).find((item) => item.id === conversationId);
  const stored = existingConv?.messages?.length
    ? toAiHistory([], [], existingConv.messages)
        .filter((m): m is { role: "user" | "assistant"; content: string } => m.role === "user" || m.role === "assistant")
        .map((m) => ({ role: m.role, content: m.content }))
    : [];
  const cached = voiceConversationHistory.get(conversationId) || [];
  if (!cached.length) return stored.slice(-20);
  if (cached.length >= stored.length) return cached.slice(-20);
  return [
    ...stored,
    ...cached.filter((c) => !stored.some((s) => s.role === c.role && s.content === c.content)),
  ].slice(-20);
}

function localNowClock(): { currentDate: string; currentTime: string; timezone: string } {
  const d = new Date();
  const timezone = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"; } catch { return "Asia/Shanghai"; }
  })();
  const currentDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const currentTime = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return { currentDate, currentTime, timezone };
}

function clockToMins(clock?: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(String(clock || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

function findCurrentTaskNow(data: PlannerData | null, ui: VoiceUiState | undefined, currentDate: string, currentTime: string) {
  const tasks = data?.tasks || [];
  if (!tasks.length) return null;
  const nowMin = clockToMins(currentTime);
  const slotOf = (t: PlannerData["tasks"][number]) => {
    const rec = (t.timelineRecords || []).find((r) => (!r.executionStatus || r.executionStatus === "scheduled") && r.scheduledDate === currentDate)
      || (t.timelineRecords || []).find((r) => !r.executionStatus || r.executionStatus === "scheduled");
    if (rec?.scheduledDate && rec.scheduledStart && rec.scheduledEnd) {
      let dur = clockToMins(rec.scheduledEnd) - clockToMins(rec.scheduledStart);
      if (dur <= 0) dur += 24 * 60;
      return { date: rec.scheduledDate, start: rec.scheduledStart, end: rec.scheduledEnd, durationMinutes: dur };
    }
    if (t.scheduledDate && t.scheduledStart && t.scheduledEnd) {
      let dur = clockToMins(t.scheduledEnd) - clockToMins(t.scheduledStart);
      if (dur <= 0) dur += 24 * 60;
      return { date: t.scheduledDate, start: t.scheduledStart, end: t.scheduledEnd, durationMinutes: dur };
    }
    return {};
  };
  if (ui?.timerRunning && ui.timerTaskId) {
    const t = tasks.find((x) => x.id === ui.timerTaskId);
    if (t) return { id: t.id, title: t.title, projectId: t.projectId, ...slotOf(t), source: "running_timer" as const };
  }
  const todayBlocks: Array<{ task: PlannerData["tasks"][number]; start: string; end: string; startMin: number; endMin: number; durationMinutes: number }> = [];
  for (const t of tasks) {
    if (t.completed) continue;
    for (const r of t.timelineRecords || []) {
      if (r.scheduledDate === currentDate && (!r.executionStatus || r.executionStatus === "scheduled") && r.scheduledStart && r.scheduledEnd) {
        const sm = clockToMins(r.scheduledStart);
        let em = clockToMins(r.scheduledEnd);
        if (em <= sm) em += 24 * 60;
        if (sm >= 0) todayBlocks.push({ task: t, start: r.scheduledStart, end: r.scheduledEnd, startMin: sm, endMin: em, durationMinutes: em - sm });
      }
    }
    if (t.scheduledDate === currentDate && t.scheduledStart && t.scheduledEnd) {
      const sm = clockToMins(t.scheduledStart);
      let em = clockToMins(t.scheduledEnd);
      if (em <= sm) em += 24 * 60;
      if (sm >= 0) todayBlocks.push({ task: t, start: t.scheduledStart, end: t.scheduledEnd, startMin: sm, endMin: em, durationMinutes: em - sm });
    }
  }
  todayBlocks.sort((a, b) => a.startMin - b.startMin);
  if (nowMin >= 0) {
    const activeNow = todayBlocks.find((b) => b.startMin <= nowMin && nowMin < b.endMin);
    if (activeNow) {
      return { id: activeNow.task.id, title: activeNow.task.title, projectId: activeNow.task.projectId, date: currentDate, start: activeNow.start, end: activeNow.end, durationMinutes: activeNow.durationMinutes, source: "scheduled_now" as const };
    }
  }
  if (ui?.focusedId) {
    const t = tasks.find((x) => x.id === ui.focusedId);
    if (t) return { id: t.id, title: t.title, projectId: t.projectId, ...slotOf(t), source: "ui_focused" as const };
  }
  if (nowMin >= 0 && todayBlocks.length) {
    const recent = [...todayBlocks].reverse().find((b) => b.endMin <= nowMin && nowMin - b.endMin <= 45);
    if (recent) return { id: recent.task.id, title: recent.task.title, projectId: recent.task.projectId, date: currentDate, start: recent.start, end: recent.end, durationMinutes: recent.durationMinutes, source: "recently_ended" as const };
    const next = todayBlocks.find((b) => b.startMin >= nowMin);
    if (next) return { id: next.task.id, title: next.task.title, projectId: next.task.projectId, date: currentDate, start: next.start, end: next.end, durationMinutes: next.durationMinutes, source: "next_upcoming" as const };
  }
  return null;
}

function findRecentlyEndedTask(data: PlannerData | null, currentDate: string, currentTime: string) {
  const tasks = data?.tasks || [];
  const nowMin = clockToMins(currentTime);
  if (!tasks.length || nowMin < 0) return null;
  const ended: Array<{ task: PlannerData["tasks"][number]; start: string; end: string; endMin: number; durationMinutes: number; completed: boolean }> = [];
  for (const t of tasks) {
    for (const r of t.timelineRecords || []) {
      if (r.scheduledDate === currentDate && (!r.executionStatus || r.executionStatus === "scheduled" || r.executionStatus === "completed") && r.scheduledStart && r.scheduledEnd) {
        const sm = clockToMins(r.scheduledStart);
        let em = clockToMins(r.scheduledEnd);
        if (em <= sm) em += 24 * 60;
        if (sm >= 0 && em <= nowMin && nowMin - em <= 120) {
          ended.push({ task: t, start: r.scheduledStart, end: r.scheduledEnd, endMin: em, durationMinutes: em - sm, completed: Boolean(t.completed || r.executionStatus === "completed") });
        }
      }
    }
    if (t.scheduledDate === currentDate && t.scheduledStart && t.scheduledEnd) {
      const sm = clockToMins(t.scheduledStart);
      let em = clockToMins(t.scheduledEnd);
      if (em <= sm) em += 24 * 60;
      if (sm >= 0 && em <= nowMin && nowMin - em <= 120) {
        ended.push({ task: t, start: t.scheduledStart, end: t.scheduledEnd, endMin: em, durationMinutes: em - sm, completed: Boolean(t.completed) });
      }
    }
  }
  ended.sort((a, b) => b.endMin - a.endMin);
  const hit = ended[0];
  if (!hit) return null;
  return { id: hit.task.id, title: hit.task.title, projectId: hit.task.projectId, date: currentDate, start: hit.start, end: hit.end, durationMinutes: hit.durationMinutes, ...(hit.completed ? { completed: true } : {}) };
}

export function registerLocalVoiceUndo(fn: () => Promise<void> | void): string {
  const id = `lu_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`;
  localUndoStore.set(id, fn);
  return id;
}

export async function runLocalVoiceUndo(id: string): Promise<boolean> {
  const fn = localUndoStore.get(id);
  if (!fn) return false;
  localUndoStore.delete(id);
  await Promise.resolve(fn());
  return true;
}

export type VoiceUiState = {
  treeView: boolean;
  timelineView: "daily" | "3day" | "weekly" | "month";
  selectedDate: string;
  focusedId?: string;
  timerTaskId?: string | null;
  timerRunning: boolean;
  timerElapsed: number;
};

function deriveActiveContext(host: VoiceHudHost): ActiveUniversalContext {
  const ui = host.getUiState?.();
  const data = host.getData();
  const { currentDate, currentTime } = localNowClock();
  const currentTaskNow = findCurrentTaskNow(data, ui, currentDate, currentTime);
  const recentlyEndedTask = findRecentlyEndedTask(data, currentDate, currentTime);
  if (host.getActiveContext) {
    const provided = host.getActiveContext();
    return {
      ...provided,
      currentTaskId: provided.currentTaskId || currentTaskNow?.id,
      currentTaskTitle: provided.currentTaskTitle || currentTaskNow?.title,
      recentlyEndedTaskId: provided.recentlyEndedTaskId || recentlyEndedTask?.id,
      recentlyEndedTaskTitle: provided.recentlyEndedTaskTitle || recentlyEndedTask?.title,
      currentTime: provided.currentTime || currentTime,
    };
  }
  if (!ui) {
    return {
      currentTaskId: currentTaskNow?.id,
      currentTaskTitle: currentTaskNow?.title,
      recentlyEndedTaskId: recentlyEndedTask?.id,
      recentlyEndedTaskTitle: recentlyEndedTask?.title,
      currentTime,
    };
  }
  const focused = ui.focusedId ? data?.tasks.find((t) => t.id === ui.focusedId) : undefined;
  return {
    page: ui.treeView ? "planning" : "execute",
    timelineView: ui.timelineView,
    currentViewDate: ui.selectedDate,
    focusedTaskId: focused?.id,
    focusedTaskTitle: focused?.title,
    currentTaskId: currentTaskNow?.id,
    currentTaskTitle: currentTaskNow?.title,
    recentlyEndedTaskId: recentlyEndedTask?.id,
    recentlyEndedTaskTitle: recentlyEndedTask?.title,
    currentTime,
    timerRunning: Boolean(ui.timerRunning),
  };
}

function deriveAmbientContext(host: VoiceHudHost): Record<string, unknown> {
  if (host.getContext) return host.getContext();
  const ui = host.getUiState?.();
  const data = host.getData();
  const { currentDate, currentTime, timezone } = localNowClock();
  const active = deriveActiveContext(host);
  const currentTaskNow = findCurrentTaskNow(data, ui, currentDate, currentTime);
  const recentlyEndedTask = findRecentlyEndedTask(data, currentDate, currentTime);
  const focused = active.focusedTaskId ? data?.tasks.find((t) => t.id === active.focusedTaskId) : undefined;
  const viewDate = active.currentViewDate || currentDate;
  const base: Record<string, unknown> = {
    currentDate,
    currentTime,
    timezone,
    page: active.page || "execute",
    timelineView: active.timelineView || "daily",
    currentViewDate: viewDate,
    ...(ui ? {
      timerStatus: {
        taskId: ui.timerTaskId || "",
        running: Boolean(ui.timerRunning),
        elapsedSeconds: ui.timerElapsed || 0,
      },
    } : {}),
    ...(currentTaskNow ? { currentTaskNow } : {}),
    ...(recentlyEndedTask && recentlyEndedTask.id !== currentTaskNow?.id ? { recentlyEndedTask } : {}),
    ...(focused ? { focusTask: { id: focused.id, title: focused.title, projectId: focused.projectId } } : (currentTaskNow ? { focusTask: { id: currentTaskNow.id, title: currentTaskNow.title, projectId: currentTaskNow.projectId } } : {})),
  };
  if (!host.isCloud() && data) {
    base.projects = (data.projects || []).filter((p) => !p.archivedAt && !p.completed).slice(0, 25).map((p) => ({ id: p.id, title: p.title }));
    base.scheduledToday = (data.tasks || []).flatMap((t) => {
      const recs = (t.timelineRecords || []).filter((r) => r.scheduledDate === viewDate && (!r.executionStatus || r.executionStatus === "scheduled")).map((r) => ({ id: t.id, title: t.title, start: r.scheduledStart, end: r.scheduledEnd }));
      if (t.scheduledDate === viewDate && t.scheduledStart && t.scheduledEnd) recs.push({ id: t.id, title: t.title, start: t.scheduledStart, end: t.scheduledEnd });
      return recs;
    }).sort((a, b) => String(a.start).localeCompare(String(b.start))).slice(0, 25);
    base.activeTasks = (data.tasks || []).filter((t) => !t.completed).slice(0, 30).map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate, projectId: t.projectId }));
  }
  return base;
}

export type VoiceHudLocalOps = {
  openPlanning: () => void;
  openExecute: () => void;
  setTimelineView: (view: "daily" | "3day" | "weekly" | "month") => void;
  setSelectedDate: (date: string) => void;
  goToNow: () => void;
  openSettings: (category: string, anchor?: string) => void;
  openPanel: (panel: "ai" | "history" | "shortcuts" | "command") => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  pauseTimer: () => void;
  startTimer: (taskId: string) => void;
  autoPlanToday: () => void;
  saveTaskOp: (next: PlannerData, kind: "create" | "edit") => Promise<void>;
  saveData: (next: PlannerData) => Promise<void>;
  makeTask: (title: string, dueDate: string, extra?: { projectId?: string; durationMinutes?: number }) => PlannerData["tasks"][number];
  normalizeDuration: (minutes: number) => number;
  normalizeStart: (start: string) => string;
  createScheduledRecord: (task: PlannerData["tasks"][number], date: string, start: string, duration: number) => NonNullable<PlannerData["tasks"][number]["timelineRecords"]>[number];
  focusTimeline: (date: string, start: string, taskId?: string, flight?: VoiceJumpFlightPayload, options?: { recordId?: string; placement?: "timeline" | "allDay" | "candidate" }) => void;
  todayIso: () => string;
  nowIso: () => string;
  registerUndo?: (fn: () => Promise<void> | void) => string;
  runUndo?: (id: string) => Promise<boolean>;
};

export function createVoiceLocalSkillExecutor(
  getData: () => PlannerData | null,
  getSettings: () => Settings | null,
  ops: VoiceHudLocalOps,
) {
  const regUndo = ops.registerUndo || registerLocalVoiceUndo;
  return async (skill: InstantSkillMatch): Promise<{
    summary: string;
    detail?: string;
    applied?: AgentAppliedAction[];
    localUndoId?: string;
  } | null> => {
    if (skill.kind === "navigate") {
      if (skill.mode === "planning") ops.openPlanning();
      if (skill.mode === "execute") ops.openExecute();
      if (skill.view) ops.setTimelineView(skill.view);
      if (skill.jumpNow) ops.goToNow();
      else if (skill.date) ops.setSelectedDate(skill.date);
      if (skill.settingsCategory) ops.openSettings(skill.settingsCategory);
      if (skill.openPanel) ops.openPanel(skill.openPanel);
      return {
        summary: skill.label,
        applied: [{ commandId: "local_nav", entity: "app", operation: "navigate", title: skill.label }],
      };
    }
    if (skill.kind === "set_theme") {
      const prevBase = getSettings()?.baseMode || "light";
      const prevTheme = getSettings()?.theme || "light";
      await ops.saveSettings({ baseMode: skill.theme, ...(skill.theme === "system" ? {} : { theme: skill.theme }) });
      const localUndoId = regUndo(() => ops.saveSettings({ baseMode: prevBase, theme: prevTheme }));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_theme", entity: "app", operation: "ui_action", title: skill.label }],
      };
    }
    if (skill.kind === "set_language") {
      const prevLang = getSettings()?.language || "zh";
      await ops.saveSettings({ language: skill.language });
      const localUndoId = regUndo(() => ops.saveSettings({ language: prevLang }));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_lang", entity: "app", operation: "ui_action", title: skill.label }],
      };
    }
    if (skill.kind === "timer_pause") {
      ops.pauseTimer();
      return {
        summary: skill.label,
        applied: [{ commandId: "local_pause", entity: "timer", operation: "pause", title: skill.label }],
      };
    }
    if (skill.kind === "timer_start" && skill.taskId) {
      ops.startTimer(skill.taskId);
      return {
        summary: skill.label,
        applied: [{ commandId: "local_start", entity: "timer", operation: "start", targetId: skill.taskId, title: skill.taskTitle || skill.label }],
      };
    }
    if (skill.kind === "auto_plan_today") {
      ops.autoPlanToday();
      return {
        summary: skill.label,
        applied: [{ commandId: "local_autoplan", entity: "app", operation: "ui_action", title: skill.label }],
      };
    }
    const cur = getData();
    if (!cur) return null;
    if (skill.kind === "quick_task") {
      const prev = cur;
      const newTask = ops.makeTask(skill.title, ops.todayIso());
      await ops.saveTaskOp({ ...cur, tasks: [...cur.tasks, newTask] }, "create");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_task", entity: "task", operation: "create", targetId: newTask.id, title: newTask.title, date: newTask.dueDate }],
      };
    }
    if (skill.kind === "quick_note") {
      const prev = cur;
      const note = { id: makeVoiceUid("note"), content: skill.content, tags: [], createdAt: ops.nowIso() };
      await ops.saveData({ ...cur, notes: [...(cur.notes || []), note] });
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_note", entity: "note", operation: "create", targetId: note.id, title: skill.content.slice(0, 40) }],
      };
    }
    if (skill.kind === "quick_habit") {
      const prev = cur;
      const nowIso = ops.nowIso();
      const habit = { id: makeVoiceUid("habit"), title: skill.title, defaultDurationMinutes: 30, notes: "", frequencyRule: "daily" as const, activeWeekdays: [0, 1, 2, 3, 4, 5, 6], archived: false, order: Date.now(), createdAt: nowIso, updatedAt: nowIso };
      await ops.saveData({ ...cur, habits: [...(cur.habits || []), habit] });
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_habit", entity: "habit", operation: "create", targetId: habit.id, title: habit.title }],
      };
    }
    if (skill.kind === "complete_task") {
      const prev = cur;
      const nowIso = ops.nowIso();
      const completed = skill.completed !== false;
      const next = setTaskCompletion(cur, skill.taskId, completed, nowIso);
      const updatedTask = next.tasks.find((t) => t.id === skill.taskId);
      const doneRec = (updatedTask?.timelineRecords || []).slice().reverse().find((r) => r.executionStatus === (completed ? "completed" : "scheduled")) || updatedTask?.timelineRecords?.slice(-1)[0];
      await ops.saveTaskOp(next, "edit");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{
          commandId: "local_complete",
          entity: "task",
          operation: "complete",
          targetId: skill.taskId,
          title: skill.taskTitle,
          ...(doneRec ? { date: doneRec.scheduledDate, start: doneRec.scheduledStart, end: doneRec.scheduledEnd } : {}),
        }],
      };
    }
    if (skill.kind === "schedule_task") {
      const prev = cur;
      const nowIso = ops.nowIso();
      const dur = ops.normalizeDuration(skill.durationMinutes || 30);
      const baseTask = ops.makeTask(skill.title, skill.date, { durationMinutes: dur });
      let end = skill.end;
      if (skill.allDay) {
        baseTask.plannedForDate = skill.date;
        baseTask.executionLane = undefined;
        baseTask.scheduledDate = skill.date;
        baseTask.scheduledStart = undefined;
        baseTask.scheduledEnd = undefined;
      } else if (skill.start) {
        const start = ops.normalizeStart(skill.start);
        const rec = ops.createScheduledRecord(baseTask, skill.date, start, dur);
        end = rec.scheduledEnd;
        baseTask.timelineRecords = [rec];
      }
      baseTask.updatedAt = nowIso;
      await ops.saveTaskOp({ ...cur, tasks: [...cur.tasks, baseTask] }, "create");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{
          commandId: "local_schedule",
          entity: "task",
          operation: "create",
          targetId: baseTask.id,
          title: baseTask.title,
          date: skill.date,
          ...(skill.allDay ? { detail: "allDay" } : skill.start ? { start: ops.normalizeStart(skill.start), end } : {}),
        }],
      };
    }
    if (skill.kind === "set_all_day") {
      const idx = cur.tasks.findIndex((t) => t.id === skill.taskId);
      if (idx < 0) return null;
      const prev = cur;
      const nowIso = ops.nowIso();
      const existing = cur.tasks[idx];
      const kept = (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled");
      const nextTasks = [...cur.tasks];
      nextTasks[idx] = {
        ...existing,
        dueDate: existing.dueDate || skill.date,
        plannedForDate: skill.date,
        executionLane: undefined,
        scheduledDate: skill.date,
        scheduledStart: undefined,
        scheduledEnd: undefined,
        executionStatus: existing.completed ? "completed" : undefined,
        timelineRecords: kept,
        updatedAt: nowIso,
      };
      await ops.saveTaskOp({ ...cur, tasks: nextTasks }, "edit");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{
          commandId: "local_all_day",
          entity: "task",
          operation: "schedule",
          targetId: skill.taskId,
          title: skill.taskTitle,
          date: skill.date,
          detail: "allDay",
        }],
      };
    }
    if (skill.kind === "reschedule_task") {
      const idx = cur.tasks.findIndex((t) => t.id === skill.taskId);
      if (idx < 0) return null;
      const prev = cur;
      const nowIso = ops.nowIso();
      const existing = cur.tasks[idx];
      const oldRec = (existing.timelineRecords || []).filter((r) => !r.executionStatus || r.executionStatus === "scheduled").slice(-1)[0];
      const dur = ops.normalizeDuration(skill.durationMinutes || 30);
      const start = ops.normalizeStart(skill.start);
      const rec = ops.createScheduledRecord(existing, skill.date, start, dur);
      const kept = (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled");
      const nextTasks = [...cur.tasks];
      nextTasks[idx] = {
        ...existing,
        scheduledDate: undefined,
        scheduledStart: undefined,
        scheduledEnd: undefined,
        dueDate: !existing.dueDate || existing.dueDate === oldRec?.scheduledDate ? skill.date : existing.dueDate,
        timelineRecords: [...kept, rec],
        updatedAt: nowIso,
      };
      await ops.saveTaskOp({ ...cur, tasks: nextTasks }, "edit");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{
          commandId: "local_reschedule",
          entity: "task",
          operation: "reschedule",
          targetId: existing.id,
          title: existing.title,
          date: skill.date,
          start,
          end: rec.scheduledEnd,
        }],
      };
    }
    if (skill.kind === "unschedule_task") {
      const idx = cur.tasks.findIndex((t) => t.id === skill.taskId);
      if (idx < 0) return null;
      const prev = cur;
      const nowIso = ops.nowIso();
      const existing = cur.tasks[idx];
      const nextTasks = [...cur.tasks];
      nextTasks[idx] = {
        ...existing,
        scheduledDate: undefined,
        scheduledStart: undefined,
        scheduledEnd: undefined,
        timelineRecords: (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled"),
        updatedAt: nowIso,
      };
      await ops.saveTaskOp({ ...cur, tasks: nextTasks }, "edit");
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{
          commandId: "local_unschedule",
          entity: "task",
          operation: "unschedule",
          targetId: existing.id,
          title: existing.title,
        }],
      };
    }
    if (skill.kind === "checkin_habit") {
      const prev = cur;
      const nowIso = ops.nowIso();
      const states = [...(cur.habitDailyStates || [])];
      const idx = states.findIndex((s) => s.habitId === skill.habitId && s.date === skill.date);
      const nextState = { ...(idx >= 0 ? states[idx] : {}), id: idx >= 0 ? states[idx].id : makeVoiceUid("habit_state"), habitId: skill.habitId, date: skill.date, completed: true, completedAt: nowIso, createdAt: idx >= 0 ? states[idx].createdAt : nowIso, updatedAt: nowIso };
      if (idx >= 0) states[idx] = nextState; else states.push(nextState);
      await ops.saveData({ ...cur, habitDailyStates: states });
      const localUndoId = regUndo(() => ops.saveData(prev));
      return {
        summary: skill.label,
        localUndoId,
        applied: [{ commandId: "local_checkin", entity: "habit", operation: "checkin", targetId: skill.habitId, title: skill.habitTitle, date: skill.date }],
      };
    }
    return null;
  };
}

export function createLocalChatActionsApplier(
  getData: () => PlannerData | null,
  ops: VoiceHudLocalOps,
) {
  return async (actions: AiAction[], userText = ""): Promise<{ applied: AgentAppliedAction[]; localUndoId?: string }> => {
    const cur = getData();
    if (!cur || !actions.length) return { applied: [] };
    const prev = cur;
    const nowIso = ops.nowIso();
    let nextTasks = [...cur.tasks];
    const applied: AgentAppliedAction[] = [];
    const isMoveUtterance = /(?:放到|移到|改到|挪到|推迟|延后|换到|调到|顺延|搬到|\bmove\b|\breschedule\b|\bpostpone\b|\bshift\b)/i.test(userText)
      && !/(?:新建|创建|再建|添加|复制|克隆|copy|duplicate|create\s+new)/i.test(userText);

    for (const action of actions) {
      const a = action as Record<string, any>;
      if (a.type === "reschedule_task" || a.type === "schedule_task") {
        const targetTitleNorm = typeof a.title === "string" ? a.title.trim().toLowerCase() : "";
        const targetIdx = nextTasks.findIndex((t) => (typeof a.taskId === "string" && a.taskId && t.id === a.taskId) || (targetTitleNorm && t.title.trim().toLowerCase() === targetTitleNorm && !t.completed));
        if (targetIdx >= 0) {
          const existing = nextTasks[targetIdx];
          const oldRec = (existing.timelineRecords || []).filter((r) => !r.executionStatus || r.executionStatus === "scheduled").slice(-1)[0];
          const date = typeof a.date === "string" ? a.date : oldRec?.scheduledDate || existing.scheduledDate || ops.todayIso();
          const kept = (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled");
          if (a.allDay === true) {
            nextTasks[targetIdx] = { ...existing, plannedForDate: date, executionLane: undefined, scheduledDate: date, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: existing.completed ? "completed" : undefined, dueDate: existing.dueDate === oldRec?.scheduledDate ? date : existing.dueDate, timelineRecords: kept, updatedAt: nowIso };
            applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: a.type === "schedule_task" ? "schedule" : "reschedule", targetId: existing.id, title: existing.title, date, detail: "allDay" });
            continue;
          }
          const oldDur = oldRec?.scheduledStart && oldRec?.scheduledEnd ? Math.max(15, clockToMins(oldRec.scheduledEnd) - clockToMins(oldRec.scheduledStart)) : 0;
          const dur = ops.normalizeDuration(Number(a.durationMinutes) || oldDur || Math.round((existing.estimatedHours || 0.5) * 60));
          const start = typeof a.start === "string" ? ops.normalizeStart(a.start) : oldRec?.scheduledStart || "14:00";
          const rec = ops.createScheduledRecord(existing, date, start, dur);
          nextTasks[targetIdx] = { ...existing, scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, dueDate: existing.dueDate === oldRec?.scheduledDate ? date : existing.dueDate, timelineRecords: [...kept, rec], updatedAt: nowIso };
          applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: "reschedule", targetId: existing.id, title: existing.title, date, start, end: rec.scheduledEnd });
          continue;
        }
      }
      if (a.type === "unschedule_task") {
        const targetIdx = nextTasks.findIndex((t) => typeof a.taskId === "string" && t.id === a.taskId);
        if (targetIdx >= 0) {
          const existing = nextTasks[targetIdx];
          nextTasks[targetIdx] = { ...existing, scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, timelineRecords: (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled"), updatedAt: nowIso };
          applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: "unschedule", targetId: existing.id, title: existing.title });
          continue;
        }
      }
      if (a.type === "complete_task") {
        const targetIdx = nextTasks.findIndex((t) => typeof a.taskId === "string" && t.id === a.taskId);
        if (targetIdx >= 0) {
          const existing = nextTasks[targetIdx];
          const completed = a.completed !== false;
          const nextData = setTaskCompletion({ ...cur, tasks: nextTasks }, existing.id, completed, nowIso);
          nextTasks = nextData.tasks;
          const updatedTask = nextTasks.find((t) => t.id === existing.id);
          const rec = (updatedTask?.timelineRecords || []).slice().reverse().find((r) => r.executionStatus === (completed ? "completed" : "scheduled")) || updatedTask?.timelineRecords?.slice(-1)[0];
          applied.push({
            commandId: `local_${applied.length}`,
            entity: "task",
            operation: "complete",
            targetId: existing.id,
            title: existing.title,
            ...(rec ? { date: rec.scheduledDate, start: rec.scheduledStart, end: rec.scheduledEnd } : {}),
          });
          continue;
        }
      }
      if (a.type === "delete_task") {
        const targetIdx = nextTasks.findIndex((t) => typeof a.taskId === "string" && t.id === a.taskId);
        if (targetIdx >= 0) {
          const existing = nextTasks[targetIdx];
          nextTasks = nextTasks.filter((t) => t.id !== existing.id);
          applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: "delete", targetId: existing.id, title: existing.title });
          continue;
        }
      }
      if ((action.type === "create_scheduled_task" || action.type === "create_task") && action.title) {
        // Duplicate-move guard for local chat mode: move existing task in-place instead of duplicating
        if (isMoveUtterance) {
          const dupIdx = nextTasks.findIndex((t) => !t.completed && t.title.trim().toLowerCase() === action.title!.trim().toLowerCase());
          if (dupIdx >= 0) {
            const existing = nextTasks[dupIdx];
            const dur = ops.normalizeDuration(Number(a.durationMinutes) || Math.round((existing.estimatedHours || 0.5) * 60));
            const date = typeof a.date === "string" ? a.date : ops.todayIso();
            const start = typeof a.start === "string" ? ops.normalizeStart(a.start) : "14:00";
            const rec = ops.createScheduledRecord(existing, date, start, dur);
            const kept = (existing.timelineRecords || []).filter((r) => r.executionStatus && r.executionStatus !== "scheduled");
            nextTasks[dupIdx] = { ...existing, scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, timelineRecords: [...kept, rec], updatedAt: nowIso };
            applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: "reschedule", targetId: existing.id, title: existing.title, date, start, end: rec.scheduledEnd });
            continue;
          }
        }
        const dur = ops.normalizeDuration(Number(a.durationMinutes) || 30);
        const date = typeof a.date === "string" ? a.date : ops.todayIso();
        const isAllDay = a.allDay === true;
        const start = !isAllDay && typeof a.start === "string" ? ops.normalizeStart(a.start) : undefined;
        let end: string | undefined;
        const baseTask = ops.makeTask(action.title, date, { projectId: typeof a.projectId === "string" ? a.projectId : undefined, durationMinutes: dur });
        if (isAllDay) {
          baseTask.plannedForDate = date;
          baseTask.executionLane = undefined;
          baseTask.scheduledDate = date;
          baseTask.scheduledStart = undefined;
          baseTask.scheduledEnd = undefined;
        } else if (start) {
          const rec = ops.createScheduledRecord(baseTask, date, start, dur);
          end = rec.scheduledEnd;
          baseTask.timelineRecords = [rec];
        }
        baseTask.updatedAt = nowIso;
        nextTasks.push(baseTask);
        applied.push({ commandId: `local_${applied.length}`, entity: "task", operation: "create", targetId: baseTask.id, title: baseTask.title, date, ...(isAllDay ? { detail: "allDay" } : start ? { start, end } : {}) });
      }
    }
    if (!applied.length) return { applied: [] };
    await ops.saveTaskOp({ ...cur, tasks: nextTasks }, "edit");
    const localUndoId = (ops.registerUndo || registerLocalVoiceUndo)(() => ops.saveData(prev));
    return { applied, localUndoId };
  };
}

export type VoiceJumpFlightPayload = {
  title?: string;
  fromRect?: { left: number; top: number; width: number; height: number };
  hudRect?: { left: number; top: number; width: number; height: number };
};

export type VoiceHudHost = {
  lang: Language;
  isCloud: () => boolean;
  getData: () => PlannerData | null;
  getSettings: () => Settings | null;
  getContext?: () => Record<string, unknown>;
  getActiveContext?: () => ActiveUniversalContext;
  getUiState?: () => VoiceUiState;
  localOps?: VoiceHudLocalOps;
  executeLocalSkill?: (skill: InstantSkillMatch) => Promise<{
    summary: string;
    detail?: string;
    applied?: AgentAppliedAction[];
    localUndoId?: string;
  } | null>;
  applyLocalChatActions?: (actions: AiAction[], userText?: string) => Promise<{
    applied: AgentAppliedAction[];
    localUndoId?: string;
  }>;
  undoLocalAction?: (undoId: string) => Promise<boolean>;
  focusEntity?: (target: { entity: string; targetId?: string; date?: string; start?: string; title?: string; flight?: VoiceJumpFlightPayload }) => void;
  flushPendingSync?: () => Promise<void>;
  refreshRemote: () => Promise<void>;
  applyClientActions: (agent?: AgentRunState) => void;
  openAiPanel: (conversationId?: string) => void;
  openSettings?: (target: { category: string; anchor?: string }) => void;
  saveData?: (next: PlannerData) => Promise<void> | void;
  syncConversationIfActive?: (conversationId: string, messages: PlannerData["chat"]) => void;
  sendFallbackText: (text: string) => Promise<void>;
};

function makeVoiceUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
}

function makeVoiceConversation(title: string): AiConversation {
  const now = new Date().toISOString();
  return {
    id: makeVoiceUid("conversation"),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function cleanVoiceReply(reply: string): string {
  const normalized = normalizeAiReply(reply || "");
  if (!normalized) return "";
  return normalized
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function summarizeVoiceResult(lang: Language, reply: string, applied?: Array<{ title: string; operation: string }>): string {
  const zh = lang === "zh";
  if (applied && applied.length > 0) {
    if (applied.length === 1) {
      const item = applied[0];
      const opLabel = item.operation === "create"
        ? (zh ? "已记录" : "Added")
        : item.operation === "complete"
          ? (zh ? "已完成" : "Completed")
          : item.operation === "checkin"
            ? (zh ? "已打卡" : "Checked in")
            : item.operation === "unschedule"
              ? (zh ? "已取消排程" : "Unscheduled")
              : item.operation === "reschedule"
                ? (zh ? "已改期" : "Moved")
                : item.operation === "schedule"
                  ? (zh ? "已排程" : "Scheduled")
                : item.operation === "delete"
                  ? (zh ? "已删除" : "Deleted")
                  : item.operation === "navigate"
                    ? (zh ? "已跳转" : "Opened")
                    : item.operation === "ui_action"
                      ? (zh ? "已切换" : "Updated")
                      : item.operation === "start"
                        ? (zh ? "已开始专注" : "Timer started")
                        : item.operation === "pause"
                          ? (zh ? "已暂停专注" : "Timer paused")
                          : (zh ? "已更新" : "Updated");
      return `${opLabel} · ${item.title}`;
    }
    return zh ? `已执行 ${applied.length} 项操作` : `Applied ${applied.length} actions`;
  }
  const clean = cleanVoiceReply(reply);
  if (!clean) return zh ? "已完成" : "Done";
  const firstLine = clean.split("\n").map((line) => line.trim()).find(Boolean) || clean;
  return firstLine.length > 36 ? `${firstLine.slice(0, 36)}…` : firstLine;
}

export async function runVoiceAudioToCommand(
  params: { audioBase64: string; mimeType: string; durationMs?: number; conversationId?: string },
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
): Promise<VoiceHudStatusPayload> {
  const zh = host.lang === "zh";
  const vocabulary = collectVoiceVocabulary(host.getData());
  const cloud = host.isCloud();
  const conversationId = params.conversationId || getStickyVoiceConversationId();
  setStickyVoiceConversationId(conversationId);

  if (cloud) {
    // Route 1 Phase 1: Single-hop parallel voice_agent (transcribe + workspace load concurrently).
    const run = beginVoiceRun();
    emit({ phase: "thinking", transcript: zh ? "正在听并执行…" : "Listening & running…", conversationId });
    await syncBeforeServerMutation(host);
    if (run.isStale()) return { phase: "fallback-text", conversationId };
    const data = host.getData();
    const settings = host.getSettings();
    const localCfg = readLocalAiProviderConfig();
    const history = mergedVoiceHistory(data, conversationId);
    const userCreatedAt = new Date().toISOString();
    const userId = makeVoiceUid("chat");
    const assistantId = makeVoiceUid("chat");
    const ambientContext = deriveAmbientContext(host);

    const result = await callAiAssistant({
      mode: "voice_agent",
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      model: localCfg.model,
      reasoningMode: "instant",
      history: history.length ? history : undefined,
      lang: host.lang,
      conversationId,
      context: { language: host.lang, source: "voice_hud", ...(vocabulary.length ? { vocabulary } : {}), ...ambientContext },
      signal: run.controller.signal,
      timeoutMs: 60_000,
    });
    if (run.isStale()) return { phase: "fallback-text", conversationId };
    run.finish();

    if (!result.ok) {
      if (result.error.code === "AI_CANCELLED") return { phase: "fallback-text", conversationId };
      if (result.error.code === "STT_NOT_CONFIGURED") {
        const fb: VoiceHudStatusPayload = { phase: "fallback-text", placeholder: zh ? "暂未开启云端语音识别，直接输入…" : "Cloud STT not configured — type here…" };
        emit(fb);
        return fb;
      }
      const failed: VoiceHudStatusPayload = {
        phase: "error",
        conversationId,
        error: result.error.message || (zh ? "执行失败" : "Request failed"),
        errorCode: result.error.code,
      };
      emit(failed);
      return failed;
    }

    const transcript = (result.transcript || "").trim();
    if (!transcript) {
      const fb: VoiceHudStatusPayload = { phase: "fallback-text", placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…" };
      emit(fb);
      return fb;
    }

    const appliedActions: AgentAppliedAction[] = result.agent?.applied || [];
    const needRemoteRefresh = Boolean(result.agent?.applied?.length);
    if (needRemoteRefresh) host.applyClientActions(result.agent);
    recordVoiceTurn(conversationId, transcript, normalizeAiReply(result.reply || "") || summarizeVoiceResult(host.lang, result.reply, appliedActions));
    const markdownReply = normalizeAiReply(result.reply || "");
    const fullReply = cleanVoiceReply(result.reply);
    const payload: VoiceHudStatusPayload = result.clarifications?.length
      ? { phase: "clarify", source: "agent", transcript, conversationId, summary: result.clarifications[0].question, reply: fullReply, markdownReply, clarifications: result.clarifications }
      : result.agent?.pending?.length
        ? { phase: "confirm", source: "agent", transcript, conversationId, runId: result.agent.runId, pending: result.agent.pending, summary: zh ? `待确认 ${result.agent.pending.length} 项操作` : `Confirm ${result.agent.pending.length} action(s)`, reply: fullReply, markdownReply }
        : { phase: "done", source: "agent", transcript, conversationId, summary: summarizeVoiceResult(host.lang, result.reply, appliedActions), reply: fullReply, markdownReply, applied: appliedActions, runId: result.agent?.runId, undoable: Boolean(result.agent?.runId && result.agent.applied?.length) };
    emit(payload);

    const persistConversation = async () => {
      const currentData = host.getData();
      if (!currentData || !host.saveData) return;
      const createdAt = new Date().toISOString();
      const nextConversations = completeAiConversationTurn({
        conversations: currentData.aiConversations,
        conversationId, assistantId, userId, message: transcript, userCreatedAt, createdAt, result, actions: result.actions || [], agent: result.agent, lang: host.lang,
        createConversation: (title) => ({ ...makeVoiceConversation(title), id: conversationId }),
      });
      const { memories: nextMemories } = completeAiMemoryUpdate(currentData, transcript, result, settings?.aiMemoryEnabled !== false, host.lang);
      const savedConv = nextConversations.find((item) => item.id === conversationId);
      await Promise.resolve(host.saveData({ ...currentData, aiConversations: nextConversations, aiMemories: nextMemories })).catch(() => undefined);
      await host.flushPendingSync?.().catch(() => undefined);
      if (savedConv?.messages) host.syncConversationIfActive?.(conversationId, savedConv.messages);
    };
    if (needRemoteRefresh) {
      const syncTask = host.refreshRemote().catch(() => undefined).then(() => persistConversation()).finally(() => { if (pendingVoiceRemoteSync === syncTask) pendingVoiceRemoteSync = null; });
      pendingVoiceRemoteSync = syncTask;
    } else {
      await persistConversation();
    }
    return payload;
  }

  const run = beginVoiceRun();
  emit({ phase: "transcribing" });
  const trans = await callAiAssistant({
    mode: "transcribe",
    audioBase64: params.audioBase64,
    mimeType: params.mimeType,
    lang: host.lang,
    context: { language: host.lang, ...(vocabulary.length ? { vocabulary } : {}) },
    signal: run.controller.signal,
    timeoutMs: 25_000,
  });
  if (run.isStale()) return { phase: "fallback-text" };
  run.finish();
  if (!trans.ok || !trans.transcript?.trim()) {
    const fallback: VoiceHudStatusPayload = {
      phase: "fallback-text",
      placeholder: trans.error?.code === "STT_NOT_CONFIGURED"
        ? (zh ? "暂未开启云端语音识别，直接输入…" : "Cloud STT not configured — type here…")
        : (zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…"),
    };
    emit(fallback);
    return fallback;
  }
  const transcript = trans.transcript.trim();
  return runVoiceTextCommand(transcript, host, emit, { conversationId: params.conversationId });
}

export async function runVoiceTextCommand(
  text: string,
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
  options?: { conversationId?: string; skipLocalSkills?: boolean },
): Promise<VoiceHudStatusPayload> {
  const zh = host.lang === "zh";
  const clean = text.trim();
  if (!clean) {
    const empty: VoiceHudStatusPayload = { phase: "error", error: zh ? "未检测到指令" : "Empty command" };
    emit(empty);
    return empty;
  }
  const conversationId = options?.conversationId || getStickyVoiceConversationId();
  setStickyVoiceConversationId(conversationId);

  // Layer 1: Instant deterministic local skills (<5ms, zero network latency).
  const runLocal = host.executeLocalSkill || (host.localOps ? createVoiceLocalSkillExecutor(host.getData, host.getSettings, host.localOps) : undefined);
  if (!options?.skipLocalSkills && runLocal) {
    const instant = matchInstantUniversalSkill(clean, {
      lang: host.lang,
      data: host.getData(),
      activeContext: deriveActiveContext(host),
    });
    if (instant) {
      const localResult = await runLocal(instant);
      if (localResult) {
        recordVoiceTurn(conversationId, clean, localResult.summary);
        const done: VoiceHudStatusPayload = {
          phase: "done",
          source: "local",
          transcript: clean,
          conversationId,
          summary: localResult.summary,
          reply: localResult.detail || "",
          applied: localResult.applied,
          localUndoId: localResult.localUndoId,
          undoable: Boolean(localResult.localUndoId),
        };
        emit(done);
        return done;
      }
    }
  }

  const run = beginVoiceRun();
  emit({ phase: "thinking", transcript: clean, conversationId });

  const cloud = host.isCloud();
  if (cloud) await syncBeforeServerMutation(host);
  if (run.isStale()) return { phase: "fallback-text", conversationId };
  const data = host.getData();
  const settings = host.getSettings();
  const localCfg = readLocalAiProviderConfig();
  const history = mergedVoiceHistory(data, conversationId);
  const userCreatedAt = new Date().toISOString();
  const userId = makeVoiceUid("chat");
  const assistantId = makeVoiceUid("chat");
  const ambientContext = deriveAmbientContext(host);

  const result = await callAiAssistant({
    mode: cloud ? "agent" : "chat",
    model: localCfg.model,
    reasoningMode: "instant",
    message: clean,
    history: history.length ? history : undefined,
    lang: host.lang,
    conversationId,
    context: { language: host.lang, source: "voice_hud", ...ambientContext },
    signal: run.controller.signal,
    timeoutMs: 60_000,
  });
  if (run.isStale()) return { phase: "fallback-text", conversationId };
  run.finish();

  if (!result.ok) {
    if (result.error.code === "AI_CANCELLED") return { phase: "fallback-text", conversationId };
    const failed: VoiceHudStatusPayload = {
      phase: "error",
      transcript: clean,
      conversationId,
      error: result.error.message || (zh ? "执行失败" : "Request failed"),
      errorCode: result.error.code,
    };
    emit(failed);
    return failed;
  }

  let appliedActions: AgentAppliedAction[] = result.agent?.applied || [];
  let localUndoId: string | undefined;

  const applyChat = host.applyLocalChatActions || (host.localOps ? createLocalChatActionsApplier(host.getData, host.localOps) : undefined);
  const needRemoteRefresh = Boolean(result.agent?.applied?.length);
  if (needRemoteRefresh) {
    host.applyClientActions(result.agent);
  } else if (!cloud && result.actions?.length && applyChat) {
    const localApplied = await applyChat(result.actions, clean).catch(() => null);
    if (run.isStale()) return { phase: "fallback-text", conversationId };
    if (localApplied && localApplied.applied.length > 0) {
      appliedActions = localApplied.applied;
      localUndoId = localApplied.localUndoId;
    }
  }

  recordVoiceTurn(conversationId, clean, normalizeAiReply(result.reply || "") || summarizeVoiceResult(host.lang, result.reply, appliedActions));

  const markdownReply = normalizeAiReply(result.reply || "");
  const fullReply = cleanVoiceReply(result.reply);

  let payload: VoiceHudStatusPayload;
  if (result.clarifications && result.clarifications.length > 0) {
    payload = {
      phase: "clarify",
      source: cloud ? "agent" : "chat",
      transcript: clean,
      conversationId,
      summary: result.clarifications[0].question,
      reply: fullReply,
      markdownReply,
      clarifications: result.clarifications,
    };
  } else if (result.agent?.pending?.length) {
    payload = {
      phase: "confirm",
      source: "agent",
      transcript: clean,
      conversationId,
      runId: result.agent.runId,
      pending: result.agent.pending,
      summary: zh ? `待确认 ${result.agent.pending.length} 项操作` : `Confirm ${result.agent.pending.length} action(s)`,
      reply: fullReply,
      markdownReply,
    };
  } else {
    const summary = summarizeVoiceResult(host.lang, result.reply, appliedActions);
    payload = {
      phase: "done",
      source: cloud ? "agent" : "chat",
      transcript: clean,
      conversationId,
      summary,
      reply: fullReply,
      markdownReply,
      applied: appliedActions,
      runId: result.agent?.runId,
      localUndoId,
      undoable: Boolean((result.agent?.runId && result.agent.applied?.length) || localUndoId),
    };
  }

  // Emit final HUD state immediately so the overlay never lingers on "Working…"
  // while remote workspace sync and conversation persistence settle in background.
  emit(payload);

  const persistConversation = async () => {
    const currentData = host.getData();
    if (!currentData || !host.saveData) return;
    const createdAt = new Date().toISOString();
    const nextConversations = completeAiConversationTurn({
      conversations: currentData.aiConversations,
      conversationId,
      assistantId,
      userId,
      message: clean,
      userCreatedAt,
      createdAt,
      result,
      actions: localUndoId ? [] : (result.actions || []),
      agent: result.agent,
      lang: host.lang,
      createConversation: (title) => ({ ...makeVoiceConversation(title), id: conversationId }),
    });
    const { memories: nextMemories } = completeAiMemoryUpdate(
      currentData,
      clean,
      result,
      settings?.aiMemoryEnabled !== false,
      host.lang,
    );
    const savedConv = nextConversations.find((item) => item.id === conversationId);
    const nextData: PlannerData = {
      ...currentData,
      aiConversations: nextConversations,
      aiMemories: nextMemories,
    };
    await Promise.resolve(host.saveData(nextData)).catch(() => undefined);
    await host.flushPendingSync?.().catch(() => undefined);
    if (savedConv?.messages) {
      host.syncConversationIfActive?.(conversationId, savedConv.messages);
    }
  };

  if (needRemoteRefresh) {
    const syncTask = host.refreshRemote()
      .catch(() => undefined)
      .then(() => persistConversation())
      .finally(() => { if (pendingVoiceRemoteSync === syncTask) pendingVoiceRemoteSync = null; });
    pendingVoiceRemoteSync = syncTask;
  } else {
    await persistConversation();
  }

  return payload;
}

export async function runVoiceHudAction(
  payload: {
    type: string;
    runId?: string;
    commandId?: string;
    localUndoId?: string;
    text?: string;
    conversationId?: string;
    entity?: string;
    targetId?: string;
    date?: string;
    start?: string;
    detail?: string;
    title?: string;
    category?: string;
    anchor?: string;
    flight?: VoiceJumpFlightPayload;
    target?: { entity?: string; targetId?: string; date?: string; start?: string; detail?: string; title?: string; flight?: VoiceJumpFlightPayload };
  },
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
): Promise<void> {
  const zh = host.lang === "zh";
  if (payload.type === "cancel") {
    cancelActiveVoiceCommand();
    return;
  }
  const resolveFlight = (
    target: { title?: string; flight?: VoiceJumpFlightPayload },
    fallbackFlight?: VoiceJumpFlightPayload,
    fallbackTitle?: string,
  ): VoiceJumpFlightPayload | undefined => {
    const base = target.flight || fallbackFlight;
    if (!base) return undefined;
    const title = base.title || target.title || fallbackTitle;
    return { ...base, ...(title ? { title } : {}) };
  };
  const jumpToTarget = (
    target: { entity?: string; targetId?: string; date?: string; start?: string; detail?: string; title?: string; flight?: VoiceJumpFlightPayload },
    extraFlight?: VoiceJumpFlightPayload,
  ): boolean => {
    const flight = resolveFlight(target, extraFlight);
    if (host.focusEntity && (target.entity || target.date)) {
      host.focusEntity({
        entity: target.entity || "task",
        targetId: target.targetId,
        date: target.date,
        start: target.start,
        ...(target.title ? { title: target.title } : {}),
        ...(flight ? { flight } : {}),
      });
      return true;
    }
    if (!host.localOps) return false;
    if (target.entity === "project") {
      host.localOps.openPlanning();
      return true;
    }
    if (target.entity === "task" && target.targetId) {
      const task = host.getData()?.tasks.find((t) => t.id === target.targetId);
      const recs = task?.timelineRecords || [];
      const exactRec = (target.date && target.start)
        ? recs.find((r) => r.scheduledDate === target.date && r.scheduledStart === target.start)
        : undefined;
      const dateRec = target.date
        ? [...recs].reverse().find((r) => r.scheduledDate === target.date)
        : undefined;
      const anyRec = [...recs].reverse().find((r) => r.executionStatus === "scheduled" || r.executionStatus === "completed") || recs[recs.length - 1];
      const rec = exactRec || dateRec || anyRec;
      const hasTimed = Boolean(target.start || rec?.scheduledStart || task?.scheduledStart);
      const isAllDay = target.detail === "allDay"
        || Boolean(rec && !rec.scheduledStart && !rec.scheduledEnd)
        || Boolean(task?.scheduledDate && !task.scheduledStart && !task.scheduledEnd);
      const d = target.date || rec?.scheduledDate || task?.scheduledDate || task?.plannedForDate || task?.dueDate || host.localOps.todayIso();
      const s = hasTimed ? (target.start || rec?.scheduledStart || task?.scheduledStart || "") : "";
      const placement: "timeline" | "allDay" | "candidate" = hasTimed ? "timeline" : isAllDay ? "allDay" : "candidate";
      const resolvedFlight = resolveFlight(target, extraFlight, task?.title);
      host.localOps.openExecute();
      if (d) host.localOps.setSelectedDate(d);
      host.localOps.focusTimeline(d, s, task?.id || target.targetId, resolvedFlight, {
        ...(rec?.id ? { recordId: rec.id } : {}),
        placement,
      });
      return true;
    }
    if (target.date && /^\d{4}-\d{2}-\d{2}$/.test(target.date)) {
      host.localOps.openExecute();
      host.localOps.setSelectedDate(target.date);
      host.localOps.focusTimeline(target.date, target.start || "", target.targetId, flight, {
        placement: target.detail === "allDay" ? "allDay" : target.start ? "timeline" : "allDay",
      });
      return true;
    }
    return false;
  };
  if (payload.type === "new-conversation") {
    const nextId = resetStickyVoiceConversation();
    emit({ phase: "fallback-text", conversationId: nextId });
    return;
  }
  if (payload.type === "open-settings") {
    const category = payload.category || "plugins";
    if (host.openSettings) host.openSettings({ category, ...(payload.anchor ? { anchor: payload.anchor } : {}) });
    else host.localOps?.openSettings(category, payload.anchor);
    return;
  }
  if (payload.type === "open-app") {
    if (payload.target && (payload.target.entity || payload.target.targetId || payload.target.date)) {
      if (pendingVoiceRemoteSync) {
        await Promise.race([pendingVoiceRemoteSync, new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
      if (jumpToTarget(payload.target, payload.flight)) {
        return;
      }
    }
    host.openAiPanel(payload.conversationId || getStickyVoiceConversationId());
    return;
  }
  if (payload.type === "focus-entity" && payload.entity) {
    if (pendingVoiceRemoteSync) {
      await Promise.race([pendingVoiceRemoteSync, new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 16));
    const target = { entity: payload.entity, targetId: payload.targetId, date: payload.date, start: payload.start, detail: payload.detail, title: payload.title };
    jumpToTarget(target, payload.flight);
    return;
  }
  if (payload.type === "clarify" && payload.text) {
    await runVoiceTextCommand(payload.text, host, emit, { conversationId: payload.conversationId });
    return;
  }
  if (payload.type === "undo" && payload.localUndoId) {
    const undoFn = host.undoLocalAction || host.localOps?.runUndo || runLocalVoiceUndo;
    const ok = await undoFn(payload.localUndoId);
    if (ok) emit({ phase: "undone", conversationId: payload.conversationId, summary: zh ? "已撤回" : "Undone" });
    else emit({ phase: "error", conversationId: payload.conversationId, error: zh ? "无法撤回此操作" : "Could not undo action" });
    return;
  }
  if (!payload.runId) return;
  if (payload.type === "undo") {
    const run = beginVoiceRun();
    if (!payload.commandId) {
      emit({ phase: "thinking", transcript: zh ? "正在撤回…" : "Undoing…", conversationId: payload.conversationId });
    }
    await syncBeforeServerMutation(host);
    if (run.isStale()) return;
    const res = await decideAgentRun("agent_undo", payload.runId, run.controller.signal, payload.commandId);
    if (run.isStale()) return;
    run.finish();
    if (res.ok) {
      const syncTask = Promise.resolve(host.refreshRemote()).catch(() => undefined)
        .finally(() => { if (pendingVoiceRemoteSync === syncTask) pendingVoiceRemoteSync = null; });
      pendingVoiceRemoteSync = syncTask;
      await syncTask;
      if (run.isStale()) return;
      const agentData = res.agent as (AgentRunState & { undoneCommandId?: string; remainingUndoCount?: number }) | undefined;
      if (payload.commandId) {
        const remaining = typeof agentData?.remainingUndoCount === "number" ? agentData.remainingUndoCount : 1;
        emit({
          phase: remaining === 0 ? "undone" : "partial-undone",
          runId: payload.runId,
          undoneCommandId: payload.commandId,
          remainingUndoCount: remaining,
          conversationId: payload.conversationId,
          summary: zh ? "已撤回该项" : "Item undone",
        });
      } else {
        const undoneNames = (res.agent?.applied || []).map((a) => a.title).filter(Boolean).slice(0, 3).join(zh ? "、" : ", ");
        emit({
          phase: "undone",
          conversationId: payload.conversationId,
          summary: zh ? "已撤回" : "Undone",
          ...(undoneNames ? { transcript: undoneNames } : {}),
        });
      }
    } else if (res.error.code !== "AI_CANCELLED") {
      emit({ phase: "error", conversationId: payload.conversationId, error: res.error.message });
    }
    return;
  }
  if (payload.type === "confirm") {
    const run = beginVoiceRun();
    await syncBeforeServerMutation(host);
    if (run.isStale()) return;
    const res = await decideAgentRun("agent_confirm", payload.runId, run.controller.signal);
    if (run.isStale()) return;
    run.finish();
    if (res.ok) {
      host.applyClientActions(res.agent);
      const syncTask = Promise.resolve(host.refreshRemote()).catch(() => undefined)
        .finally(() => { if (pendingVoiceRemoteSync === syncTask) pendingVoiceRemoteSync = null; });
      pendingVoiceRemoteSync = syncTask;
      await syncTask;
      if (run.isStale()) return;
      emit({
        phase: "done",
        source: "agent",
        conversationId: payload.conversationId,
        runId: payload.runId,
        undoable: true,
        applied: res.agent?.applied,
        summary: summarizeVoiceResult(host.lang, res.reply, res.agent?.applied),
        reply: cleanVoiceReply(res.reply),
        markdownReply: normalizeAiReply(res.reply || ""),
      });
    } else if (res.error.code !== "AI_CANCELLED") {
      emit({ phase: "error", conversationId: payload.conversationId, error: res.error.message });
    }
    return;
  }
  if (payload.type === "reject") {
    await decideAgentRun("agent_reject", payload.runId).catch(() => undefined);
  }
}

export function encodeBufferToWavBase64(audioBuffer: AudioBuffer): string {
  const targetRate = 16000;
  const source = audioBuffer.getChannelData(0);
  const pad = Math.floor(audioBuffer.sampleRate * 0.15);
  const minKeep = Math.floor(audioBuffer.sampleRate * 0.2);
  let first = -1;
  let last = -1;
  for (let i = 0; i < source.length; i += 1) {
    if (Math.abs(source[i]) >= 0.008) {
      if (first === -1) first = i;
      last = i;
    }
  }
  let trimStart = 0;
  let trimEnd = source.length;
  if (first !== -1 && last !== -1) {
    trimStart = Math.max(0, first - pad);
    trimEnd = Math.min(source.length, last + pad);
    if (trimEnd - trimStart < minKeep) {
      const mid = Math.floor((first + last) / 2);
      trimStart = Math.max(0, mid - Math.floor(minKeep / 2));
      trimEnd = Math.min(source.length, trimStart + minKeep);
    }
  }
  const trimmed = trimStart > 0 || trimEnd < source.length ? source.subarray(trimStart, trimEnd) : source;
  const ratio = audioBuffer.sampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(trimmed.length / ratio));
  const wav = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(wav);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + outLength * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, outLength * 2, true);
  for (let i = 0; i < outLength; i += 1) {
    const idx = Math.min(trimmed.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, trimmed[idx]));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  const bytes = new Uint8Array(wav);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export async function recordBlobToWavBase64(blob: Blob): Promise<string> {
  const ctx = new AudioContext();
  try {
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    return encodeBufferToWavBase64(decoded);
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

const HUD_THEME_TOKENS = [
  "--bg-app", "--surface-main", "--surface-card", "--surface-raised", "--surface-tint",
  "--text-main", "--text-muted", "--text-faint", "--border-subtle", "--border-soft",
  "--accent-active", "--accent-on", "--navo-coral", "--coral-on", "--color-success",
  "--danger-ink", "--paper-sans", "--paper-mono", "--np-corner", "--corner-shape",
];

export function syncElectronVoiceHudTheme(params: { dark: boolean; lang: Language; contextLabel: string; safetyLevel: string }) {
  const syncFn = window.desktopApi?.voiceHud?.syncTheme;
  if (!syncFn) return;
  const computed = getComputedStyle(document.querySelector(".df-app") || document.documentElement);
  const tokens: Record<string, string> = {};
  for (const name of HUD_THEME_TOKENS) {
    const value = computed.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  syncFn({ dark: params.dark, lang: params.lang, tokens, contextLabel: params.contextLabel, safetyLevel: params.safetyLevel });
}

export function applyVoiceAgentClientActions(agent: AgentRunState | undefined, data: PlannerData | null, ops: Pick<VoiceHudLocalOps, "pauseTimer" | "startTimer" | "saveSettings" | "goToNow" | "autoPlanToday" | "openPlanning" | "openExecute" | "setTimelineView" | "setSelectedDate" | "openSettings" | "openPanel" | "focusTimeline" | "todayIso">) {
  for (const command of agent?.clientActions || []) {
    if (command.entity === "timer") {
      if (command.operation === "pause") ops.pauseTimer();
      else if (command.operation === "start" && command.targetId && data?.tasks.some((item) => item.id === command.targetId)) ops.startTimer(command.targetId);
      continue;
    }
    if (command.entity === "app" && command.operation === "ui_action") {
      const vals = command.values || {};
      if (vals.action === "set_theme" && (vals.theme === "light" || vals.theme === "dark" || vals.theme === "system")) {
        void ops.saveSettings({ baseMode: vals.theme, ...(vals.theme === "system" ? {} : { theme: vals.theme }) });
      } else if (vals.action === "set_language" && (vals.language === "zh" || vals.language === "en")) {
        void ops.saveSettings({ language: vals.language });
      } else if (vals.action === "jump_now") ops.goToNow();
      else if (vals.action === "auto_plan_today") ops.autoPlanToday();
      continue;
    }
    if (command.entity !== "app" || command.operation !== "navigate") continue;
    const values = command.values || {};
    if (values.mode === "planning") ops.openPlanning();
    if (values.mode === "execute") ops.openExecute();
    if (values.view === "daily" || values.view === "3day" || values.view === "weekly" || values.view === "month") ops.setTimelineView(values.view);
    if (typeof values.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(values.date)) ops.setSelectedDate(values.date);
    if (typeof values.settingsCategory === "string" && values.settingsCategory) ops.openSettings(values.settingsCategory);
    if (values.openPanel === "ai" || values.openPanel === "history" || values.openPanel === "shortcuts" || values.openPanel === "command") ops.openPanel(values.openPanel);
    if (command.targetId && data?.tasks.some((item) => item.id === command.targetId)) {
      const target = data.tasks.find((item) => item.id === command.targetId)!;
      const date = target.scheduledDate || target.dueDate || ops.todayIso();
      ops.setSelectedDate(date);
      ops.focusTimeline(date, target.scheduledStart || "09:00", target.id);
    }
  }
}

export function attachWebVoiceShortcut(
  shortcut: string,
  isOpen: () => boolean,
  onPress: (pressedAt: number) => void,
  onRelease: () => void,
): () => void {
  const parts = (shortcut || "Alt+N").split("+").map((p) => p.trim().toLowerCase()).filter(Boolean);
  const needAlt = parts.includes("alt") || parts.includes("option");
  const needCtrl = parts.includes("ctrl") || parts.includes("control");
  const needShift = parts.includes("shift");
  const needMeta = parts.includes("meta") || parts.includes("cmd") || parts.includes("command") || parts.includes("super");
  const key = parts.find((p) => !["alt", "option", "ctrl", "control", "shift", "meta", "cmd", "command", "super"].includes(p)) || "n";
  const expectedCode = key === "space" ? "Space" : key.length === 1 ? `Key${key.toUpperCase()}` : "";
  let suppressUntil = 0;
  let holdActive = false;
  const onKeyDown = (e: KeyboardEvent) => {
    const isTargetKey = e.key.toLowerCase() === key || (Boolean(expectedCode) && e.code === expectedCode);
    if (isTargetKey && !e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && (holdActive || Date.now() < suppressUntil)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.repeat || e.isComposing || e.altKey !== needAlt || e.ctrlKey !== needCtrl || e.shiftKey !== needShift || e.metaKey !== needMeta) return;
    if (!isTargetKey) return;
    holdActive = true;
    suppressUntil = Date.now() + 260;
    e.preventDefault();
    e.stopPropagation();
    onPress(Date.now());
  };
  const onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const c = e.code;
    const isTargetKey = k === key || (Boolean(expectedCode) && c === expectedCode);
    if (isTargetKey) {
      holdActive = false;
      suppressUntil = 0;
    }
    const modifierMatch = (needAlt && (k === "alt" || k === "altgraph" || c === "AltLeft" || c === "AltRight"))
      || (needCtrl && (k === "control" || c === "ControlLeft" || c === "ControlRight"))
      || (needShift && (k === "shift" || c === "ShiftLeft" || c === "ShiftRight"))
      || (needMeta && (k === "meta" || c === "MetaLeft" || c === "MetaRight"));
    if (modifierMatch && holdActive) {
      holdActive = false;
      suppressUntil = Date.now() + 200;
    }
    if (!isOpen()) return;
    if (modifierMatch || isTargetKey) onRelease();
  };
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", onRelease);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", onRelease);
  };
}

export function attachElectronVoiceHud(hostOrGetter: VoiceHudHost | (() => VoiceHudHost | null)): () => void {
  const api = window.desktopApi?.voiceHud;
  if (!api) return () => {};
  const emit = (status: VoiceHudStatusPayload) => api.sendStatus(status);
  const getHost = () => (typeof hostOrGetter === "function" ? hostOrGetter() : hostOrGetter);
  const offAudio = api.onAudioCommand((payload) => { const h = getHost(); if (h) void runVoiceAudioToCommand(payload, h, emit); });
  const offText = api.onTextCommand((payload) => { const h = getHost(); if (h) void runVoiceTextCommand(payload.text, h, emit, { conversationId: payload.conversationId }); });
  const offAction = api.onAction((payload) => { const h = getHost(); if (h) void runVoiceHudAction(payload, h, emit); });
  return () => {
    offAudio();
    offText();
    offAction();
  };
}
