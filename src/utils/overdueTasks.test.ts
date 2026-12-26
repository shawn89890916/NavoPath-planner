import { describe, expect, it } from "vitest";
import type { Task } from "../types";
import { hasPendingReservation } from "./overdueTasks";

const baseTask = (patch: Partial<Task> = {}): Task => ({
  id: "task-1", title: "Read", dueDate: "", category: "exam", priority: "medium", notes: "", goalId: "", completed: false,
  createdAt: "now", updatedAt: "now", ...patch,
});

describe("shelf reservation visibility", () => {
  it.each([true, false])("keeps overnight reservations until the end (legacy %s)", legacy => {
    const slot = { scheduledDate: "2026-10-22", scheduledStart: "23:00", scheduledEnd: "01:00" };
    const task = baseTask(legacy ? slot : { timelineRecords: [{
      ...slot, id: "record", taskId: "task-1", executionStatus: "scheduled", createdAt: "now",
    }] });
    expect(hasPendingReservation(task, "2026-10-23", +new Date(2026, 9, 23, 0, 59))).toBe(true);
    expect(hasPendingReservation(task, "2026-10-23", +new Date(2026, 9, 23, 1))).toBe(false);
    expect(task.timelineRecords?.[0]?.executionStatus).toBe(legacy ? undefined : "scheduled");
  });

  it("respects a multi-day reservation even alongside a past one", () => {
    const task = baseTask({ timelineRecords: ["2026-10-22", "2026-10-24"].map(end => ({
      id: end, taskId: "task-1", scheduledDate: "2026-10-22", scheduledStart: "09:00",
      scheduledEnd: "18:00", scheduledEndDate: end, executionStatus: "scheduled", createdAt: "now",
    })) });
    expect(hasPendingReservation(task, "2026-10-23", +new Date(2026, 9, 23))).toBe(true);
  });
});
