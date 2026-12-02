import { generateDeadlineAlignedPomodoroPlan, type PomodoroPhase } from "./plan";
import type { V2TimerMode, V2TimerPreferences, V2TimerState } from "../../integrations/navopath-plugin-api/v2";

type StoredPhase = Omit<PomodoroPhase, "startAt" | "endAt"> & { startAt: number; endAt: number };
type PomodoroState = V2TimerState & { plan?: StoredPhase[]; phaseIndex?: number };

export const defaults = { focusMinutes: 25, breakMinutes: 5, minWorkMinutes: 15, maxWorkMinutes: 50, longBreakMinutes: 15, minBreakMinutes: 2, minLongBreakMinutes: 5, longBreakEvery: 4, autoStartNextPhase: false, allowWorkAdjustment: true, allowBreakShortening: true };
const numeric = (value: unknown, fallback: number, max = 240) => Number.isFinite(Number(value)) && Number(value) > 0 ? Math.min(max, Math.round(Number(value))) : fallback;
export function normalize(value: Partial<V2TimerPreferences> = {}) {
  const config = Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [
    key, typeof fallback === "boolean" ? value[key] === undefined ? fallback : value[key] === true
      : numeric(key === "longBreakEvery" ? value[key] ?? value.rounds : value[key], fallback),
  ])) as typeof defaults;
  return { countdownSeconds: 1500, ...value, ...config, mode: "pomodoro" };
}
const duration = (phase: string, round: number, p: typeof defaults) => (phase === "focus" ? p.focusMinutes : round % p.longBreakEvery === 0 ? p.longBreakMinutes : p.breakMinutes) * 60000;
const tick = (runtime: PomodoroState, now: number, transitions: string[] = []) => ({ ...runtime, runtime, transitions, displaySeconds: runtime.phaseEndsAt === undefined ? Math.max(0, Math.floor((now - runtime.phaseStartedAt) / 1000)) : Math.max(0, Math.ceil((runtime.phaseEndsAt - now) / 1000)), countsAsWork: runtime.phase !== "break" });

export const provider = {
  id: "pomodoro", name: "Pomodoro", label: { zh: "番茄钟", en: "Pomodoro" },
  description: { zh: "安排专注、短休息与长休息，并对齐任务截止时间。设置位于番茄钟插件页面。", en: "Focus, short and long breaks aligned to your task deadline. Configure in Pomodoro plugin settings." },
  normalizePreferences: normalize,
  createRuntime(now, value) { const p = normalize(value); return { mode: "pomodoro", phase: "focus", running: true, round: 1, phaseStartedAt: now, phaseEndsAt: now + p.focusMinutes * 60000 }; },
  createDeadlineRuntime(startAt, endAt, value) {
    const p = normalize(value);
    const plan = generateDeadlineAlignedPomodoroPlan({ startAt: new Date(startAt), endAt: new Date(endAt), preferredWorkMinutes: p.focusMinutes, minWorkMinutes: p.allowWorkAdjustment ? p.minWorkMinutes : p.focusMinutes, maxWorkMinutes: p.allowWorkAdjustment ? p.maxWorkMinutes : p.focusMinutes, preferredShortBreakMinutes: p.breakMinutes, minShortBreakMinutes: p.allowBreakShortening ? p.minBreakMinutes : p.breakMinutes, preferredLongBreakMinutes: p.longBreakMinutes, minLongBreakMinutes: p.allowBreakShortening ? p.minLongBreakMinutes : p.longBreakMinutes, longBreakEvery: p.longBreakEvery }).map((phase) => ({ ...phase, startAt: phase.startAt.getTime(), endAt: phase.endAt.getTime() }));
    // Keep the deadline exact, including seconds left within the final minute.
    if (plan.length) plan[plan.length - 1].endAt = endAt;
    else if (endAt > startAt) plan.push({ id: `phase-${startAt}`, type: "work", startAt, endAt, durationMinutes: (endAt - startAt) / 60000, index: 0 });
    return { mode: "pomodoro", phase: "focus", running: false, round: 1, phaseStartedAt: startAt, phaseEndsAt: plan[0]?.endAt || endAt, pausedAt: startAt, plan, phaseIndex: 0 };
  },
  normalizeRuntime(value, preferences, now) {
    const p = normalize(preferences);
    if (value?.mode !== "pomodoro") return { ...this.createRuntime(now, p), running: false, pausedAt: now };
    const runtime: PomodoroState = {
      ...value, mode: "pomodoro", running: value.running === true,
      phase: value.phase && ["focus", "break", "overrun"].includes(value.phase) ? value.phase : "focus",
      round: numeric(value.round, 1),
      phaseStartedAt: value.phaseStartedAt !== undefined && Number.isFinite(value.phaseStartedAt) && value.phaseStartedAt <= now ? value.phaseStartedAt : now,
    };
    // One-time persisted legacy state migration; the host never interprets it.
    const plan = value.plan ?? value.pomodoroPlan;
    if (Array.isArray(plan)) runtime.plan = plan as StoredPhase[];
    else delete runtime.plan;
    const index = value.phaseIndex ?? value.currentPomodoroPhaseIndex;
    runtime.phaseIndex = typeof index === "number" ? index : 0;
    delete runtime.pomodoroPlan; delete runtime.currentPomodoroPhaseIndex;
    if (runtime.phase !== "overrun" && !(runtime.phaseEndsAt !== undefined && runtime.phaseEndsAt >= runtime.phaseStartedAt)) runtime.phaseEndsAt = runtime.phaseStartedAt + duration(runtime.phase, runtime.round, p);
    if (!runtime.running && !Number.isFinite(runtime.pausedAt)) runtime.pausedAt = now;
    return runtime;
  },
  advance(value, preferences, now) {
    const p = normalize(preferences); let runtime = { ...value } as PomodoroState; const transitions: string[] = [];
    if (runtime.pausedAt !== undefined) {
      if (!runtime.running) now = runtime.pausedAt;
      else {
        const shift = Math.max(0, now - runtime.pausedAt);
        runtime.phaseStartedAt += shift;
        // An aligned plan retains its absolute task deadline after a pause.
        if (!runtime.plan && runtime.phaseEndsAt !== undefined) runtime.phaseEndsAt += shift;
        delete runtime.pausedAt;
      }
    }
    // Maximum bounded by the minimum supported phase length (one minute).
    for (let i = 0; runtime.running && runtime.phaseEndsAt !== undefined && now >= runtime.phaseEndsAt && i < 100000; i++) {
      const end = runtime.phaseEndsAt;
      transitions.push(runtime.phase === "focus" ? "pomodoro:focusComplete" : "pomodoro:breakComplete");
      const nextIndex = (runtime.phaseIndex || 0) + 1;
      const next = runtime.plan?.[nextIndex];
      if (runtime.plan && !next) { runtime = { ...runtime, phase: "overrun", phaseStartedAt: end }; delete runtime.phaseEndsAt; break; }
      const phase = next ? next.type === "work" ? "focus" : "break" : runtime.phase === "focus" ? "break" : "focus";
      const round = phase === "focus" ? runtime.round + 1 : runtime.round;
      runtime = { ...runtime, phase, round, phaseStartedAt: next?.startAt ?? end, phaseEndsAt: next?.endAt ?? end + duration(phase, round, p), phaseIndex: next ? nextIndex : undefined };
      if (!p.autoStartNextPhase) { runtime.running = false; runtime.pausedAt = end; now = end; break; }
    }
    return tick(runtime, now, transitions);
  },
  workMilliseconds(runtime, preferences, from, now) {
    const value = runtime as PomodoroState;
    if (!value.running || value.pausedAt !== undefined || now <= from) return 0;
    const p = normalize(preferences);
    if (value.plan) {
      const limit = p.autoStartNextPhase ? now : Math.min(now, value.phaseEndsAt ?? now);
      const work = value.plan.filter(phase => phase.type === "work").reduce((sum, phase) => sum + Math.max(0, Math.min(limit, phase.endAt) - Math.max(from, phase.startAt)), 0);
      const finalEnd = value.plan.at(-1)?.endAt;
      return work + (finalEnd && p.autoStartNextPhase ? Math.max(0, now - Math.max(from, finalEnd)) : value.phase === "overrun" ? Math.max(0, now - from) : 0);
    }
    let cursor = Math.max(from, value.phaseStartedAt), phase = value.phase, round = value.round, end = value.phaseEndsAt ?? now, work = 0;
    for (let i = 0; cursor < now && i < 100000; i++) {
      const stop = Math.min(end, now); if (phase !== "break") work += Math.max(0, stop - cursor); cursor = stop;
      if (cursor >= now || !p.autoStartNextPhase) break;
      phase = phase === "focus" ? "break" : "focus"; if (phase === "focus") round++; end += duration(phase, round, p);
    }
    return work;
  },
  notification(transition, lang) {
    const text = lang === "zh" ? { "pomodoro:focusComplete": { title: "专注结束", body: "该休息一下了。" }, "pomodoro:breakComplete": { title: "休息结束", body: "准备开始下一轮专注。" } } : { "pomodoro:focusComplete": { title: "Focus complete", body: "Time for a break." }, "pomodoro:breakComplete": { title: "Break complete", body: "Ready for the next focus round." } };
    return text[transition as keyof typeof text];
  },
  launcherStatus(display, lang) {
    const title = this.label[lang];
    if (display.mode !== "pomodoro") return { label: title };
    const zh = lang === "zh";
    const phase = display.phase === "break" ? (zh ? "休息" : "Break")
      : display.phase === "overrun" ? (zh ? "超时" : "Overtime") : (zh ? "专注" : "Focus");
    const remaining = Math.max(0, Math.floor(display.displaySeconds));
    const clock = Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0");
    return { label: title + " · " + phase + " " + clock, active: display.running };
  },
} satisfies V2TimerMode;
