import { describe, expect, it } from "vitest";
import { registerCalendarBackground } from "./calendarBackgrounds";
import { readDailyOverviewSnapshot } from "./dailyOverviewSnapshot";
import type { CalendarEvent, PlannerData, Project, Task } from "../types";

const now = new Date(2026, 11, 1, 0, 2);
const project = { id: "old-project", title: "Archived project", completed: true, notes: "Private project notes" } as Project;
const task = (id: string, patch: Partial<Task> = {}) =>
  ({ id, title: id, dueDate: "", notes: "Private task notes", completed: false, ...patch }) as Task;
const event = (id: string, patch: Partial<CalendarEvent>) =>
  ({ id, title: id, date: "2026-12-01", description: "Private event details", ...patch }) as CalendarEvent;

describe("Daily Overview workspace snapshot", () => {
  it("filters by local date and exposes only the task and calendar fields the view displays", () => {
    const data = {
      projects: [project],
      tasks: [
        task("planned", { plannedForDate: "2026-12-01", dueDate: "2026-11-30T21:00", projectId: project.id }),
        task("due", { dueDate: "2026-12-01T17:00" }),
        task("complete", { completed: true, plannedForDate: "2026-12-01" }),
        task("future", { plannedForDate: "2026-12-02" }),
      ],
      events: [
        event("late", { startTime: "16:00", endTime: "17:00" }),
        event("past", { date: "2026-11-30" }),
        event("spanning", { startDate: "2026-11-30", endDate: "2026-12-02" }),
      ],
    } as PlannerData;

    const snapshot = readDailyOverviewSnapshot(data, now);
    expect(snapshot.date).toBe("2026-12-01");
    expect(snapshot.today.map(row => row.id)).toEqual(["planned", "due"]);
    expect(snapshot.overdue).toEqual([{ id: "planned", title: "planned", projectTitle: "Archived project", dueDate: "2026-11-30" }]);
    expect(snapshot.calendar.map(row => row.id)).toEqual(["spanning", "late"]);
    expect(JSON.stringify(snapshot)).not.toContain("Private");
    expect(readDailyOverviewSnapshot(data, new Date(2026, 11, 2)).today.map(row => row.id)).toEqual(["future"]);
  });

  it("expands weekly recurring fixed courses and excludes hidden courses", () => {
    const data = {
      projects: [],
      tasks: [],
      events: [
        event("spanish", {
          fixedCourse: true,
          date: "2026-12-01",
          startDate: "2026-12-01",
          endDate: "2026-12-01",
          startTime: "09:30",
          endTime: "11:00",
          recurrence: { mode: "scheduled", frequency: "weekly", startDate: "2026-12-01", startTime: "09:30", durationMinutes: 90 },
        }),
        event("hidden", {
          fixedCourse: true,
          timetableHidden: true,
          date: "2026-12-08",
          startTime: "10:00",
          endTime: "11:00",
        }),
      ],
    } as unknown as PlannerData;
    const dispose = registerCalendarBackground(() => true);
    try {
      const nextWeek = readDailyOverviewSnapshot(data, new Date(2026, 11, 8, 9, 0));
      expect(nextWeek.calendar.map(row => row.title)).toEqual(["spanish"]);
    } finally {
      dispose();
    }
  });
});
