import { describe, expect, it } from "vitest";
import type { CalendarEvent, Task, TimelineRecord } from "./types";
import { cancelTaskAppointment, taskAppointments, updateTaskAppointment } from "../mcp-worker/src/caldavTasks";

const stamp = "2026-11-06T00:00:00Z";
const resource = { file: "apple.ics", uid: "apple-uid", ics: "Apple payload", projection: "[]" };
const task = (patch: Partial<Task> = {}): Task => ({
  id: "task", title: "任务", notes: "备注", category: "personal", dueDate: "2026-11-08",
  priority: "high", goalId: "", completed: false, createdAt: "2026-11-01T20:00:00Z", updatedAt: stamp, ...patch,
});
const slot = (id: string, patch: Partial<TimelineRecord> = {}): TimelineRecord => ({
  id, taskId: "task", scheduledDate: "2026-11-06", scheduledStart: "10:00", scheduledEnd: "11:00",
  scheduledEndDate: "2026-11-06", executionStatus: "scheduled", createdAt: stamp, ...patch,
});
const list = (value: Task) => taskAppointments([value], "Asia/Shanghai");
const edit = (value: CalendarEvent, patch: Partial<CalendarEvent> = {}): CalendarEvent => ({
  ...value, caldav: resource, updatedAt: "2026-11-07T00:00:00Z", ...patch,
});

describe("原生任务与 Apple 日历双向映射", () => {
  it("按计划日、截止日或账户时区的创建日展示未排程任务，并排除已完成任务", async () => {
    const events = await taskAppointments([
      task(), task({ id: "planned", plannedForDate: "2026-11-09" }), task({ id: "undated", dueDate: "" }),
      task({ id: "done", completed: true }),
    ], "Asia/Shanghai");
    expect(events.map(event => event.date)).toEqual(["2026-11-08", "2026-11-09", "2026-11-02"]);
    expect(events.every(event => !event.startTime)).toBe(true);
  });

  it("给全天任务添加时间时仍更新原任务，并保留独立截止日", async () => {
    const original = task();
    const [before] = await list(original);
    const updated = updateTaskAppointment(original, before, edit(before, {
      date: "2026-11-06", startDate: "2026-11-06", endDate: "2026-11-06", startTime: "10:00", endTime: "11:00",
    }));
    expect(updated.id).toBe(original.id);
    expect(updated.dueDate).toBe(original.dueDate);
    expect(updated.timelineRecords).toHaveLength(1);
    const [after] = await list(updated);
    expect(after.caldav?.file).toBe(resource.file);
    expect(after.caldav?.uid).toBe(resource.uid);
    expect(after.startTime).toBe("10:00");
  });

  it("独立更新一个时间块，保留其他排程、历史记录与任务字段", async () => {
    const first = slot("first");
    const other = slot("other", { scheduledStart: "14:00", scheduledEnd: "15:00" });
    const history = slot("history", { executionStatus: "completed" });
    const original = task({ timelineRecords: [first, other, history], projectId: "project", estimatedHours: 2 });
    const before = (await list(original)).find(event => event.binding?.recordId === first.id)!;
    const updated = updateTaskAppointment(original, before, edit(before, { title: "新标题", startTime: "09:00" }));
    expect(updated.timelineRecords?.find(record => record.id === first.id)?.scheduledStart).toBe("09:00");
    expect(updated.timelineRecords?.slice(1)).toEqual([other, history]);
    expect(updated.dueDate).toBe(original.dueDate);
    expect(updated.projectId).toBe(original.projectId);
    expect(updated.estimatedHours).toBe(2);
    expect(updated.title).toBe("新标题");
    expect((await list(updated)).map(event => event.title)).toEqual(["新标题", "新标题"]);
  });

  it("取消最后一个时间块后保留任务，且全天回退不会复用被删除的资源", async () => {
    const original = task({ timelineRecords: [slot("first")] });
    const [before] = await list(original);
    const updated = cancelTaskAppointment(original, before, stamp);
    expect(updated.timelineRecords?.[0].executionStatus).toBe("cancelled");
    const [after] = await list(updated);
    expect(after.id).not.toBe(before.id);
    expect(after.startTime).toBeUndefined();
  });

  it("旧版排程取消后不会重新出现于原来的资源地址", async () => {
    const original = task({ scheduledDate: "2026-11-06", scheduledStart: "10:00", scheduledEnd: "11:00" });
    const [before] = await list(original);
    const updated = cancelTaskAppointment(original, before, stamp);
    const [after] = await list(updated);
    expect(after.id).not.toBe(before.id);
    expect(updated.scheduledDate).toBeUndefined();
  });

  it("时间块重排时保持身份，并继续使用已有 Apple 资源", async () => {
    const original = task({ timelineRecords: [slot("first"), slot("other", { caldav: resource })] });
    const before = await list(original);
    const after = await list({ ...original, timelineRecords: [...original.timelineRecords!].reverse() });
    expect(after.map(event => event.id).sort()).toEqual(before.map(event => event.id).sort());
    expect(after.find(event => event.binding?.recordId === "other")?.caldav).toEqual(resource);
  });

  it("保留原 Apple 账户的首个日程资源，同时导出新增时间块", async () => {
    const original = task({ caldav: resource, timelineRecords: [slot("first"), slot("additional")] });
    const events = await list(original);
    expect(events).toHaveLength(2);
    expect(events[0].caldav).toEqual(resource);
    expect(events[1].caldav).toBeUndefined();
    expect(events[0].id).not.toBe(events[1].id);
  });

  it("重复任务导出为一个系列并正确跨日", async () => {
    const events = await list(task({ recurrence: {
      mode: "scheduled", frequency: "weekly", startDate: "2026-11-06", startTime: "23:00", durationMinutes: 120,
    } }));
    expect(events).toHaveLength(1);
    expect(events[0].endDate).toBe("2026-11-07");
    expect(events[0].endTime).toBe("01:00");
    expect(events[0].recurrence?.frequency).toBe("weekly");
  });
});
