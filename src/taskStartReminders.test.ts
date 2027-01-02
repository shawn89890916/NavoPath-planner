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

it("accepts whole minutes up to a day and preserves zero for start only", () => {
  for (const minutes of [0, 1, 10, 1440]) {
    expect(normalizeSettings({ taskReminderLeadMinutes: minutes }).taskReminderLeadMinutes).toBe(minutes);
  }
  for (const minutes of [undefined, -1, 1.5, 1441, "10"]) {
    expect(normalizeSettings({ taskReminderLeadMinutes: minutes }).taskReminderLeadMinutes).toBe(5);
  }
  expect(dueStarts([task], start - 1, 0)).toEqual([]);
  expect(dueStarts([task], start - 86400000, 1440)[0].early).toBe(true);
});

it("delivers once before and once at start even across focus and preference changes", () => {
  vi.useFakeTimers();
  vi.setSystemTime(start - 600000);
  const win = Object.assign(new EventTarget(), { setTimeout });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("navigator", {});
  const deliver = vi.fn();
  const scheduled = [{ ...task, id: "advance" }];
  const stop = watchTaskStarts(scheduled, deliver, 10);
  win.dispatchEvent(new Event("focus"));
  expect(deliver).toHaveBeenCalledExactlyOnceWith("Plan", "10:00", true);
  stop();
  vi.setSystemTime(start - 60000);
  const restart = watchTaskStarts(scheduled, deliver, 1);
  vi.advanceTimersByTime(60000);
  expect(deliver.mock.calls).toEqual([["Plan", "10:00", true], ["Plan", "10:00", false]]);
  restart();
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
  expect(deliver).toHaveBeenCalledExactlyOnceWith("Plan", "10:00", false);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
