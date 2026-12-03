import type { V2TimerMode, V2TimerPreferences, V2TimerState } from "../../integrations/navopath-plugin-api/v2";

const id = "countdown";
const validTarget = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export const countdownMode = {
  id,
  name: "Countdown",
  label: { zh: "倒计时", en: "Countdown" },
  description: { zh: "倒计时至任务结束，随后记录超时。", en: "Counts down to the deadline, then records overtime." },
  launcher: false,
  normalizePreferences(value) {
    return { ...value, mode: id, countdownSeconds: value.countdownSeconds ?? 1500 };
  },
  createRuntime(now, _preferences, deadlineAt) {
    const hasDeadline = validTarget(deadlineAt);
    return {
      mode: id, phase: id, running: hasDeadline, round: 1, phaseStartedAt: now,
      ...(hasDeadline ? { phaseEndsAt: deadlineAt, countdownTargetAt: deadlineAt } : {}),
    };
  },
  normalizeRuntime(value, _preferences, now): V2TimerState {
    if (value?.mode !== id) return { ...countdownMode.createRuntime(now, _preferences, undefined), pausedAt: now };
    const target = value.countdownTargetAt;
    const phase = value.phase === "overrun" ? "overrun" : id;
    const phaseStartedAt = typeof value.phaseStartedAt === "number" && value.phaseStartedAt >= 0 && value.phaseStartedAt <= now
      ? value.phaseStartedAt : now;
    const pausedAt = typeof value.pausedAt === "number" && Number.isFinite(value.pausedAt) && value.pausedAt >= phaseStartedAt
      ? value.pausedAt : undefined;
    const running = validTarget(target) && value.running === true;
    return {
      mode: id, phase, running, round: 1, phaseStartedAt,
      ...(validTarget(target) ? {
        countdownTargetAt: target,
        ...(phase === id ? { phaseEndsAt: target } : {}),
        ...(typeof value.countdownTaskId === "string" ? { countdownTaskId: value.countdownTaskId } : {}),
        ...(typeof value.countdownRecordId === "string" ? { countdownRecordId: value.countdownRecordId } : {}),
      } : {}),
      ...(!running || pausedAt !== undefined ? { pausedAt: pausedAt ?? now } : {}),
    };
  },
  advance(value: V2TimerState, _preferences: V2TimerPreferences, now: number) {
    const runtime = { ...value };
    if (runtime.pausedAt !== undefined) {
      if (!runtime.running) now = runtime.pausedAt;
      else {
        runtime.phaseStartedAt += Math.max(0, now - runtime.pausedAt);
        delete runtime.pausedAt;
      }
    }
    const transitions: string[] = [];
    const deadline = runtime.countdownTargetAt;
    if (runtime.running && runtime.phase === id && validTarget(deadline) && now >= deadline) {
      runtime.phase = "overrun";
      runtime.phaseStartedAt = deadline;
      delete runtime.phaseEndsAt;
      transitions.push("countdownComplete");
    }
    const displaySeconds = runtime.phase === "overrun"
      ? Math.max(0, Math.floor((now - runtime.phaseStartedAt) / 1000))
      : Math.max(0, Math.ceil(((validTarget(deadline) ? deadline : now) - now) / 1000));
    return { ...runtime, runtime, displaySeconds, transitions, countsAsWork: true };
  },
  workMilliseconds(value, _preferences, from, now) {
    return value.running && value.pausedAt === undefined ? Math.max(0, now - from) : 0;
  },
  notification(transition, lang) {
    if (transition !== "countdownComplete") return undefined;
    return lang === "zh" ? { title: "倒计时结束", body: "已开始超时计时。" }
      : { title: "Countdown complete", body: "Overrun timing has started." };
  },
} satisfies V2TimerMode;
