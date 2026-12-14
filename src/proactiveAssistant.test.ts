import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyUnfinishedTaskDecisions,
  clearPendingReadNotificationIds,
  configureProactiveAssistantClient,
  ensureDailyReviewConversation,
  listDailyReviewNotifications,
  listProactiveNotifications,
  markProactiveNotificationRead,
  markProactiveNotificationsRead,
  readPendingReadNotificationIds,
  recordGapActivity,
  recordPendingReadNotificationIds,
} from "./proactiveAssistant";
import type { PlannerData, Task } from "./types";

const task: Task = { id: "task-1", title: "Physics", dueDate: "2026-08-31", category: "personal", priority: "medium", notes: "", goalId: "", completed: false, estimatedHours: 1, order: 0, subtasks: [], createdAt: "1", updatedAt: "1" };
const data = (): PlannerData => ({ version: 1, importedSeedVersion: "test", generatedAt: "1", goals: [], projects: [], tasks: [task], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [], timeEntries: [] });

describe("proactive gap activity", () => {
  it("logs an existing task without completing it", () => {
    const result = recordGapActivity(data(), { taskId: "task-1", date: "2026-08-31", startTime: "10:00", endTime: "10:45" });
    expect(result.tasks[0].completed).toBe(false);
    expect(result.tasks[0].timelineRecords?.[0].executionStatus).toBe("completed");
    expect(result.timeEntries?.[0]).toMatchObject({ taskId: "task-1", durationMinutes: 45, source: "manual" });
  });

  it("creates a completed historical task when no task is selected", () => {
    const result = recordGapActivity(data(), { newTaskTitle: "整理笔记", date: "2026-08-31", startTime: "11:00", endTime: "11:30" });
    expect(result.tasks).toHaveLength(2);
    expect(result.tasks[1]).toMatchObject({ title: "整理笔记", completed: true, priority: null });
    expect(result.timeEntries?.[0].taskId).toBe(result.tasks[1].id);
  });
});

describe("proactive daily review and unfinished task actions", () => {
  it("appends a daily review notification to one fixed conversation exactly once", () => {
    const notification = { id: "notification-1", kind: "daily_review" as const, title: "今日收工复盘", body: "完成了物理复习。", created_at: "2026-08-31T14:00:00.000Z", metadata: { date: "2026-08-31" } };
    const first = ensureDailyReviewConversation(data(), notification, "zh");
    const second = ensureDailyReviewConversation(first.data, notification, "zh");
    expect(first.added).toBe(true);
    expect(second.added).toBe(false);
    expect(second.data.aiConversations).toHaveLength(1);
    expect(second.data.aiConversations?.[0].id).toBe("navopath-daily-review");
    expect(second.data.aiConversations?.[0].messages).toHaveLength(1);
    expect(second.data.aiConversations?.[0].messages[0].notificationId).toBe("notification-1");
  });

  it("applies complete, tomorrow, and AI decisions without moving AI-owned tasks", () => {
    const source = data();
    source.tasks.push({ ...task, id: "task-2", title: "Math", timelineRecords: [{ id: "record-2", taskId: "task-2", scheduledDate: "2026-08-31", scheduledStart: "11:00", scheduledEnd: "12:00", executionStatus: "scheduled", createdAt: "1" }] });
    source.tasks.push({ ...task, id: "task-3", title: "Chemistry", timelineRecords: [{ id: "record-3", taskId: "task-3", scheduledDate: "2026-08-31", scheduledStart: "13:00", scheduledEnd: "14:00", executionStatus: "scheduled", createdAt: "1" }] });
    const result = applyUnfinishedTaskDecisions(source, [
      { taskId: "task-1", recordId: "missing", title: "Physics", date: "2026-08-31", startTime: "09:00", endTime: "10:00" },
      { taskId: "task-2", recordId: "record-2", title: "Math", date: "2026-08-31", startTime: "11:00", endTime: "12:00" },
      { taskId: "task-3", recordId: "record-3", title: "Chemistry", date: "2026-08-31", startTime: "13:00", endTime: "14:00" },
    ], { "task-1": "ai", "task-2": "tomorrow", "task-3": "complete" }, "2026-08-31T15:00:00.000Z");
    expect(result.aiTaskIds).toEqual(["task-1"]);
    expect(result.data.tasks.find((item) => item.id === "task-2")?.plannedForDate).toBe("2026-09-01");
    expect(result.data.tasks.find((item) => item.id === "task-2")?.timelineRecords?.[0].executionStatus).toBe("returned_unfinished");
    expect(result.data.tasks.find((item) => item.id === "task-3")?.completed).toBe(true);
    expect(result.data.tasks.find((item) => item.id === "task-3")?.timelineRecords?.[0].executionStatus).toBe("completed");
  });
});

describe("proactive notification auth guard", () => {
  afterEach(() => configureProactiveAssistantClient(null));

  it("skips notification queries when there is no active session", async () => {
    const from = vi.fn();
    configureProactiveAssistantClient({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }) },
      from,
    } as any);
    await expect(listProactiveNotifications()).resolves.toEqual([]);
    await expect(listDailyReviewNotifications()).resolves.toEqual([]);
    expect(from).not.toHaveBeenCalled();
  });

  it("queries notifications through the shared client when a valid session exists", async () => {
    const limit = vi.fn().mockResolvedValue({ data: [{ id: "n1", kind: "summary", title: "Hi", body: "Body", created_at: "2026-12-02T00:00:00Z" }], error: null });
    const order = vi.fn(() => ({ limit }));
    const is = vi.fn(() => ({ order }));
    const neq = vi.fn(() => ({ is }));
    const select = vi.fn(() => ({ neq }));
    const from = vi.fn(() => ({ select }));
    configureProactiveAssistantClient({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "jwt" } }, error: null }) },
      from,
    } as any);
    const items = await listProactiveNotifications();
    expect(items).toHaveLength(1);
    expect(neq).toHaveBeenCalledWith("kind", "task_start");
    expect(from).toHaveBeenCalledWith("navopath_notifications");
  });

  it("batches read updates and refreshes near-expiry sessions before marking read", async () => {
    const inFilter = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ in: inFilter }));
    const from = vi.fn(() => ({ update }));
    const refreshSession = vi.fn().mockResolvedValue({ data: { session: { access_token: "fresh-jwt" } }, error: null });
    configureProactiveAssistantClient({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: "stale-jwt", expires_at: Math.floor(Date.now() / 1000) + 5 } },
          error: null,
        }),
        refreshSession,
      },
      from,
    } as any);

    await markProactiveNotificationsRead(["n1", "n2", "n1"]);
    await markProactiveNotificationRead("n3");
    expect(refreshSession).toHaveBeenCalledTimes(2);
    expect(from).toHaveBeenCalledWith("navopath_notifications");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ read_at: expect.any(String) }));
    expect(inFilter).toHaveBeenNthCalledWith(1, "id", ["n1", "n2"]);
    expect(inFilter).toHaveBeenNthCalledWith(2, "id", ["n3"]);
  });

  it("persists and clears pending-read notification ids per user", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    try {
      expect(recordPendingReadNotificationIds("user-1", ["n1", "n2", "n1"])).toEqual(["n1", "n2"]);
      expect(readPendingReadNotificationIds("user-1")).toEqual(["n1", "n2"]);
      expect(clearPendingReadNotificationIds("user-1", ["n1"])).toEqual(["n2"]);
      expect(clearPendingReadNotificationIds("user-1", ["n2"])).toEqual([]);
      expect(store.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("applies unfinished task decisions per recordId when a task has multiple incomplete blocks", () => {
    const data = {
      tasks: [
        {
          id: "t1",
          title: "Deep work",
          completed: false,
          timelineRecords: [
            { id: "r1", taskId: "t1", scheduledDate: "2026-12-14", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" },
            { id: "r2", taskId: "t1", scheduledDate: "2026-12-14", scheduledStart: "14:00", scheduledEnd: "15:00", executionStatus: "scheduled" },
          ],
        },
      ],
    } as any;
    const items = [
      { taskId: "t1", recordId: "r1", title: "Deep work", date: "2026-12-14", startTime: "09:00", endTime: "10:00" },
      { taskId: "t1", recordId: "r2", title: "Deep work", date: "2026-12-14", startTime: "14:00", endTime: "15:00" },
    ];
    const result = applyUnfinishedTaskDecisions(data, items, { r1: "complete", r2: "tomorrow" }, "2026-12-14T22:00:00Z");
    const updated = result.data.tasks[0];
    expect(updated.completed).toBe(false);
    expect(updated.plannedForDate).toBe("2026-12-15");
    expect(updated.timelineRecords?.find((r: any) => r.id === "r1")?.executionStatus).toBe("completed");
    expect(updated.timelineRecords?.find((r: any) => r.id === "r2")?.executionStatus).toBe("returned_unfinished");
    expect(result.aiTaskIds).toEqual([]);
  });
});
