import type { Language, PlannerData, Task } from "../types";
import { addDays } from "./recurrence";

export const intents = ["today", "tomorrow", "later"] as const;
export type Intent = typeof intents[number];

export function intentLabel(intent: Intent, lang: Language) {
  return (lang === "zh"
    ? { today: "今天", tomorrow: "明天", later: "以后" }
    : { today: "Today", tomorrow: "Tomorrow", later: "Later" })[intent];
}

export function intentDate(intent: Intent, today: string) {
  return intent === "later" ? undefined : intent === "today" ? today : addDays(today, 1);
}

export function taskIntent(task: Task, today: string, tomorrow = addDays(today, 1)): Intent {
  return task.plannedForDate === today ? "today" : task.plannedForDate === tomorrow ? "tomorrow" : "later";
}

export function setIntentDate(data: PlannerData, id: string, date: string | undefined, now: string) {
  const current = data.tasks.find(task => task.id === id);
  if (!current || current.completed || current.plannedForDate === date) return data;
  return { ...data, tasks: data.tasks.map(task => task === current
    ? { ...task, plannedForDate: date, updatedAt: now } : task) };
}

export function intentTarget(element: Element | null) {
  const value = element?.closest<HTMLElement>("[data-intent]")?.dataset.intent;
  return intents.find(intent => intent === value);
}

// Wake on local minute boundaries (including midnight), and immediately on resume.
export function watchLocalClock(refresh: (now: number) => void) {
  let timer: number;
  const tick = () => {
    window.clearTimeout(timer);
    const now = Date.now();
    refresh(now);
    timer = window.setTimeout(tick, 60000 - now % 60000);
  };
  tick();
  window.addEventListener("focus", tick);
  window.addEventListener("pageshow", tick);
  document.addEventListener("visibilitychange", tick);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", tick);
    window.removeEventListener("pageshow", tick);
    document.removeEventListener("visibilitychange", tick);
  };
}
