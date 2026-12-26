import { useSyncExternalStore } from "react";
import type { Preferences } from "./utils/localGentleReminders";
import { getWorkspaceStorage } from "./workspaceEnvironment";

export const gentleLabels = {
  all: ["本地轻提醒", "Local reminders"],
  yesterday: ["昨日计划未见开始记录", "No start recorded for yesterday’s plan"],
  repeated: ["多日安排未见开始记录", "Scheduled on multiple days without a recorded start"],
  deadline: ["今明两天截止", "Due today or tomorrow"],
  quiet: ["项目至少 14 天无计时或完成记录", "No time or completion logged for 14+ days"],
};

const fallback = new Map<string, string>();
const listeners = new Set<() => void>();
function subscribe(refresh: () => void) {
  listeners.add(refresh);
  if (typeof window !== "undefined") window.addEventListener("storage", refresh);
  return () => {
    listeners.delete(refresh);
    if (typeof window !== "undefined") window.removeEventListener("storage", refresh);
  };
}

export function useGentlePreferences(scope: string) {
  const key = "navopath:gentle:v1:" + scope;
  function snapshot() {
    try { return fallback.get(key) ?? getWorkspaceStorage().getItem(key); }
    catch { return fallback.get(key); }
  }
  function parse(raw: ReturnType<typeof snapshot>): Preferences {
    try {
      const value = JSON.parse(raw || "{}");
      return { off: value.off, hidden: value.hidden };
    } catch { return {}; }
  }
  const prefs = parse(useSyncExternalStore(subscribe, snapshot, snapshot));
  function update(change: (current: Preferences) => Preferences) {
    const next = change(parse(snapshot()));
    const raw = JSON.stringify(next);
    try {
      getWorkspaceStorage().setItem(key, raw);
      fallback.delete(key);
    } catch { fallback.set(key, raw); }
    listeners.forEach(refresh => refresh());
  }
  return { prefs, update };
}
