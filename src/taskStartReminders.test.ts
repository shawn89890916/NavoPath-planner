import { afterEach, expect, it, vi } from "vitest";
import { normalizeSettings } from "./defaultSettings";
import { dueStarts, watchTaskStarts } from "./taskStartReminders";
import type { Task } from "./types";

const task = { id: "a", title: "Plan", scheduledDate: "2026-12-14", scheduledStart: "10:00" } as Task;
const start = new Date("2026-12-14T10:00:00").getTime();
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("inherits the old opt-out and preserves an explicit independent choice", () => {
  expect(normalizeSettings({ proactiveAssistantEnabled: false }).taskStartRemindersEnabled).toBe(false);
  expect(normalizeSettings({ proactiveAssistantEnabled: false, taskStartRemindersEnabled: true }).taskStartRemindersEnabled).toBe(true);
  expect(normalizeSettings({ taskStartRemindersEnabled: false }).taskStartRemindersEnabled).toBe(false);
});

it("uses the current occurrence and limits catch-up after sleep", () => {
  const record = { ...task, id: "rec", executionStatus: "scheduled" } as unknown as NonNullable<Task["timelineRecords"]>[number];
  const scheduled = { ...task, timelineRecords: [record] };
  expect(dueStarts([task], start - 1)).toEqual([]);
  expect(dueStarts([scheduled], start + 299999)).toHaveLength(1);
  expect(dueStarts([scheduled], start + 300000)).toEqual([]);
  expect(dueStarts([{ ...task, completed: true }], start)).toEqual([]);
  expect(dueStarts([{ ...task, timelineRecords: [{ ...record, executionStatus: "cancelled" }] }], start)).toEqual([]);
  expect(dueStarts([{ ...task, timelineRecords: [{ ...record, scheduledStart: "10:20" }] }], start)).toEqual([]);
});

it("fires at the next minute, suppresses repeat wakeups and cleans up timers", () => {
  vi.useFakeTimers();
  vi.setSystemTime(start - 300);
  const win = Object.assign(new EventTarget(), { setTimeout });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("navigator", {});
  const deliver = vi.fn();
  const stop = watchTaskStarts([task], deliver);
  expect(deliver).not.toHaveBeenCalled();
  vi.advanceTimersByTime(300);
  win.dispatchEvent(new Event("focus"));
  expect(deliver).toHaveBeenCalledExactlyOnceWith("Plan", "10:00");
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
