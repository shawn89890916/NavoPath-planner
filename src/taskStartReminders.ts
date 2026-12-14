import type { Task } from "./types";

const GRACE = 5 * 60_000;
const ledgerKey = "navopath.core.task-starts.v1";
const memory = new Map<string, number>();

export function dueStarts(tasks: Task[], now: number) {
  return tasks.flatMap(task => {
    if (task.completed) return [];
    const records = task.timelineRecords?.length ? task.timelineRecords : [{ ...task, id: task.id + "_rec_0", executionStatus: task.executionStatus ?? "scheduled" }];
    return records.flatMap(record => {
      if (record.executionStatus !== "scheduled" || !record.scheduledStart || !record.scheduledDate) return [];
      const at = Date.parse(record.scheduledDate + "T" + record.scheduledStart + ":00");
      if (!Number.isFinite(at) || now < at || now - at >= GRACE) return [];
      return [{ key: JSON.stringify([task.id, record.id, at]), at, title: task.title, time: record.scheduledStart }];
    });
  });
}

export function watchTaskStarts(tasks: Task[], deliver: (title: string, time: string) => void) {
  let active = true;
  let timer = 0;
  function check() {
    clearTimeout(timer);
    const now = Date.now();
    timer = window.setTimeout(check, 60_000 - now % 60_000);
    if (!dueStarts(tasks, now).length) return;
    function claim() {
      if (!active) return;
      const current = Date.now();
      try {
        const stored = JSON.parse(localStorage.getItem(ledgerKey) || "[]");
        for (const [key, at] of stored) if (typeof key === "string" && typeof at === "number") memory.set(key, at);
      } catch { /* Memory also covers unavailable storage. */ }
      for (const [key, at] of memory) if (current - at >= GRACE) memory.delete(key);
      const pending = dueStarts(tasks, current).filter(item => !memory.has(item.key));
      if (!pending.length) return;
      for (const item of pending) memory.set(item.key, item.at);
      try { localStorage.setItem(ledgerKey, JSON.stringify([...memory])); } catch { /* Session-only deduplication. */ }
      for (const item of pending) deliver(item.title, item.time);
    }
    if (navigator.locks) void navigator.locks.request(ledgerKey, claim).catch(claim);
    else claim();
  }
  check();
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    active = false;
    clearTimeout(timer);
    window.removeEventListener("focus", check);
    window.removeEventListener("pageshow", check);
    document.removeEventListener("visibilitychange", check);
  };
}
