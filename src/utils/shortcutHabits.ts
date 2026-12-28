import { SHORTCUTS, getShortcutById, type ShortcutDefinition } from "./shortcuts";

export const SHORTCUT_HABITS_STORAGE_KEY = "navopath:shortcut-habits-v1";
export const SHORTCUT_HABIT_CHANGE_EVENT = "navopath:shortcut-habit-change";
export const NUDGE_CLICK_THRESHOLD = 2;
export const MASTERY_KEY_THRESHOLD = 2;
export const NUDGE_PER_SHORTCUT_COOLDOWN_MS = 600_000;
export const NUDGE_GLOBAL_COOLDOWN_MS = 180_000;
export const NUDGE_DAILY_CAP = 3;

export type ShortcutHabitEntry = {
  mouseCount: number;
  keyCount: number;
  lastNudgedAt?: number;
};

export type ShortcutHabitsState = {
  entries: Record<string, ShortcutHabitEntry>;
  muted: boolean;
  dailyCount: number;
  dailyDate: string;
  lastGlobalNudgeAt: number;
};

function todayKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function createEmptyShortcutHabits(now = Date.now()): ShortcutHabitsState {
  return {
    entries: {},
    muted: false,
    dailyCount: 0,
    dailyDate: todayKey(now),
    lastGlobalNudgeAt: 0,
  };
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readShortcutHabits(now = Date.now()): ShortcutHabitsState {
  const storage = getStorage();
  if (!storage) return createEmptyShortcutHabits(now);
  try {
    const raw = storage.getItem(SHORTCUT_HABITS_STORAGE_KEY);
    if (!raw) return createEmptyShortcutHabits(now);
    const parsed = JSON.parse(raw) as Partial<ShortcutHabitsState>;
    const today = todayKey(now);
    return {
      entries: parsed?.entries && typeof parsed.entries === "object" && !Array.isArray(parsed.entries) ? parsed.entries : {},
      muted: parsed?.muted === true,
      dailyCount: parsed?.dailyDate === today && typeof parsed.dailyCount === "number" ? parsed.dailyCount : 0,
      dailyDate: today,
      lastGlobalNudgeAt: typeof parsed?.lastGlobalNudgeAt === "number" ? parsed.lastGlobalNudgeAt : 0,
    };
  } catch {
    return createEmptyShortcutHabits(now);
  }
}

function writeShortcutHabits(state: ShortcutHabitsState): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(SHORTCUT_HABITS_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota/security failures.
    }
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent(SHORTCUT_HABIT_CHANGE_EVENT));
    } catch {
      // Ignore environments without CustomEvent.
    }
  }
}

export function isShortcutMastered(state: ShortcutHabitsState, id: string): boolean {
  return (state.entries[id]?.keyCount || 0) >= MASTERY_KEY_THRESHOLD;
}

export function applyShortcutKeyUsed(state: ShortcutHabitsState, id: string): ShortcutHabitsState {
  const prev = state.entries[id] || { mouseCount: 0, keyCount: 0 };
  return {
    ...state,
    entries: {
      ...state.entries,
      [id]: { ...prev, keyCount: prev.keyCount + 1 },
    },
  };
}

export function applyShortcutPointerClick(
  state: ShortcutHabitsState,
  id: string,
  now = Date.now(),
): { state: ShortcutHabitsState; nudge: ShortcutDefinition | null } {
  const shortcut = getShortcutById(id);
  if (!shortcut) return { state, nudge: null };
  const today = todayKey(now);
  const dailyCount = state.dailyDate === today ? state.dailyCount : 0;
  const prev = state.entries[id] || { mouseCount: 0, keyCount: 0 };
  const nextEntry: ShortcutHabitEntry = { ...prev, mouseCount: prev.mouseCount + 1 };

  const eligible = !state.muted
    && prev.keyCount < MASTERY_KEY_THRESHOLD
    && nextEntry.mouseCount >= NUDGE_CLICK_THRESHOLD
    && dailyCount < NUDGE_DAILY_CAP
    && (now - state.lastGlobalNudgeAt >= NUDGE_GLOBAL_COOLDOWN_MS)
    && (now - (prev.lastNudgedAt || 0) >= NUDGE_PER_SHORTCUT_COOLDOWN_MS);

  if (eligible) {
    nextEntry.lastNudgedAt = now;
    return {
      state: {
        ...state,
        dailyDate: today,
        dailyCount: dailyCount + 1,
        lastGlobalNudgeAt: now,
        entries: { ...state.entries, [id]: nextEntry },
      },
      nudge: shortcut,
    };
  }
  return {
    state: {
      ...state,
      dailyDate: today,
      dailyCount,
      entries: { ...state.entries, [id]: nextEntry },
    },
    nudge: null,
  };
}

export function recordShortcutKeyUsed(id: string): void {
  const next = applyShortcutKeyUsed(readShortcutHabits(), id);
  writeShortcutHabits(next);
}

export function recordShortcutPointerClick(id: string, now = Date.now()): ShortcutDefinition | null {
  const result = applyShortcutPointerClick(readShortcutHabits(now), id, now);
  writeShortcutHabits(result.state);
  return result.nudge;
}

export function getShortcutHabitProgress(state = readShortcutHabits()) {
  const total = SHORTCUTS.length;
  const usedIds = SHORTCUTS.filter((s) => (state.entries[s.id]?.keyCount || 0) >= 1).map((s) => s.id);
  const masteredIds = SHORTCUTS.filter((s) => isShortcutMastered(state, s.id)).map((s) => s.id);
  return { masteredIds, usedIds, total, muted: state.muted };
}

export function setShortcutNudgesMuted(muted: boolean): void {
  const state = readShortcutHabits();
  writeShortcutHabits({ ...state, muted });
}

export function subscribeShortcutHabits(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SHORTCUT_HABIT_CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(SHORTCUT_HABIT_CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
