import { subscribePluginEvent } from "./pluginEvents";
import { V2ContractError } from "./runtimeV2";
import { registerTimerMode, type TimerModeProvider } from "./timers";
import type { V2TimerMode, V2TimerDisplay, V2TimerPreferences } from "./sdkV2";
import type { PluginLauncherStatus } from "./types";
import type { V2PreviewBridge } from "./runtimeV2Host";

export interface V2TimerBridge {
  canSettle(): boolean;
  readConfig(): Record<string, unknown>;
  setLauncherStatus(status?: PluginLauncherStatus): void;
}

export function registerV2Timer(mode: V2TimerMode, id: string, bridge: V2PreviewBridge) {
  if ((bridge.key !== "official:pomodoro" || !["pomodoro", "countdown"].includes(mode.id)) ||
    typeof mode.label?.en !== "string" || typeof mode.label?.zh !== "string") {
    throw new V2ContractError("INVALID_INPUT", "Invalid timer mode");
  }
  const timer = bridge.timer!;
  const withConfig = <T extends Partial<V2TimerPreferences>>(preferences: T): T => ({
    ...preferences, ...(mode.id === "pomodoro" ? timer.readConfig() : {}),
  });
  const provider: TimerModeProvider = {
    id: mode.id, label: { ...mode.label }, description: mode.description && { ...mode.description },
    normalizePreferences: preferences => mode.normalizePreferences(withConfig(preferences)),
    createRuntime: (now, preferences, deadlineAt) => mode.createRuntime(now, withConfig(preferences), deadlineAt),
    normalizeRuntime: (runtime, preferences, now) => mode.normalizeRuntime(runtime, withConfig(preferences), now),
    advance(runtime, preferences, now) {
      const tick = mode.advance(runtime, withConfig(preferences), now);
      return { ...tick.runtime, ...tick };
    },
    workMilliseconds(runtime, preferences, from, now) {
      const work = mode.workMilliseconds(runtime, withConfig(preferences), from, now);
      return Number.isFinite(work) ? Math.min(Math.max(0, now - from), Math.max(0, work)) : 0;
    },
    createDeadlineRuntime: mode.createDeadlineRuntime && ((start, end, preferences) =>
      mode.createDeadlineRuntime!(start, end, withConfig(preferences))),
    notification: (transition, language) => mode.notification?.(transition, language),
  };
  const offMode = registerTimerMode(provider, timer.canSettle);
  if (mode.launcher === false) return offMode;
  try {
    const offView = bridge.register("views", { id, owner: bridge.key, name: mode.name, timerMode: mode.id, mount() {} });
    const offStatus = subscribePluginEvent("timer:changed", (payload) => {
      if (!bridge.isCurrent() || !mode.launcherStatus) return;
      const display = payload as V2TimerDisplay;
      if (!display || typeof display.mode !== "string" || typeof display.phase !== "string" ||
        typeof display.running !== "boolean" || !Number.isFinite(display.displaySeconds)) return;
      const status = mode.launcherStatus(display, bridge.host.getSettings().language);
      if (typeof status?.label === "string") timer.setLauncherStatus({ label: status.label.slice(0, 240), active: status.active === true });
    });
    return async () => {
      try { offMode(); }
      finally {
        try { await offStatus(); }
        finally { try { await offView(); } finally { timer.setLauncherStatus(); } }
      }
    };
  } catch (error) { offMode(); throw error; }
}
