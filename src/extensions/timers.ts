import type { V2FocusTimerPreset } from "./sdkV2";
import type { Language, WidgetTimerPreferences, WidgetTimerRuntime, WidgetTimerTick } from "../types";

/** Installed modes are synchronous; only the main window advances their clocks. */
export interface TimerModeProvider {
  id: string;
  label: Record<Language, string>;
  description?: Record<Language, string>;
  normalizePreferences(value: Partial<WidgetTimerPreferences>): WidgetTimerPreferences;
  createRuntime(now: number, preferences: WidgetTimerPreferences, deadlineAt?: number): WidgetTimerRuntime;
  normalizeRuntime(value: Partial<WidgetTimerRuntime> | null | undefined, preferences: WidgetTimerPreferences, now: number): WidgetTimerRuntime;
  advance(runtime: WidgetTimerRuntime, preferences: WidgetTimerPreferences, now: number): WidgetTimerTick & WidgetTimerRuntime;
  workMilliseconds(runtime: WidgetTimerRuntime, preferences: WidgetTimerPreferences, from: number, now: number): number;
  createDeadlineRuntime?(startAt: number, endAt: number, preferences: WidgetTimerPreferences): WidgetTimerRuntime;
  notification?(transition: string, lang: Language): { title: string; body: string } | undefined;
}

const modes = new Map<string, TimerModeProvider>();
const focusPresets = new Map<string, V2FocusTimerPreset>();
const listeners = new Set<() => void>();
const removing = new Set<(id: string, canSettle: boolean) => void>();
export const timerModeReplacement: { id?: string; release?: () => void } = {};
const launchers = new Set<(id: string, owner?: string) => void>();
let revision = 0;
function publishChange() { revision++; listeners.forEach(listener => listener()); }
export const getFocusTimerPreset = (id: string) => focusPresets.get(id);
export function getFocusTimerPresets() {
  return Array.from(focusPresets.values(), preset => ({ mode: preset.id, ...preset.label }));
}
function registerTimerContribution<T extends { id: string }>(registry: Map<string, T>, provider: T, onRemove?: () => void) {
  const { id } = provider;
  const replacing = timerModeReplacement.id === id && timerModeReplacement.release;
  if (registry.has(id) && !replacing) throw new Error("Duplicate timer contribution");
  if (replacing) timerModeReplacement.release = undefined;
  registry.set(id, provider);
  publishChange();
  const current = () => registry.get(id) === provider;
  function remove() {
    if (!current()) return;
    try { onRemove?.(); }
    finally { registry.delete(id); publishChange(); }
  }
  return () => {
    if (!current()) return;
    if (timerModeReplacement.id === id) timerModeReplacement.release = remove;
    else remove();
  };
}
export function registerFocusTimerPreset(preset: V2FocusTimerPreset): () => void {
  if (!preset?.id || typeof preset.label?.zh !== "string" || typeof preset.label?.en !== "string" ||
    typeof preset.note !== "function") throw new Error("Invalid focus preset");
  return registerTimerContribution(focusPresets, preset);
}
export const getTimerMode = (id: string) => modes.get(id);
export const getTimerModeRevision = () => revision;
export const subscribeTimerModes = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const onTimerModeRemoving = (listener: (id: string, canSettle: boolean) => void) => { removing.add(listener); return () => { removing.delete(listener); }; };
/** Opens the host's existing timer controls without starting or duplicating a clock. */
export function openTimerMode(id: string, owner?: string): void {
  if (!modes.has(id) && !focusPresets.has(id)) throw new Error("Timer mode is not enabled");
  if (!launchers.size) throw new Error("Timer controls are not available in this window");
  launchers.forEach((listener) => owner ? listener(id, owner) : listener(id));
}
export const onTimerModeOpening = (listener: (id: string, owner?: string) => void) => { launchers.add(listener); return () => { launchers.delete(listener); }; };
export function registerTimerMode(provider: TimerModeProvider, canSettle = () => true): () => void {
  if (!provider?.id || provider.id === "stopwatch") throw new Error("Invalid timer mode");
  for (const method of ["normalizePreferences", "createRuntime", "normalizeRuntime", "advance", "workMilliseconds"] as const) {
    if (typeof provider[method] !== "function") throw new Error(`Timer mode requires ${method}`);
  }
  return registerTimerContribution(modes, provider, () => {
    removing.forEach(listener => listener(provider.id, canSettle()));
  });
}
export function getTimerModes() {
  return [
    { mode: "stopwatch", zh: "正计时", en: "Stopwatch", description: { zh: "累计实际工作时间。", en: "Counts actual work time." } },
    ...Array.from(modes.values(), provider => ({ mode: provider.id, ...provider.label, description: provider.description }))
      .sort((left, right) => Number(left.mode === "countdown") - Number(right.mode === "countdown")),
  ];
}
