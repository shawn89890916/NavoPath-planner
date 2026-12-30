import { describe, expect, it } from "vitest";
import type { CalendarEvent, PlannerData } from "../types";
import { expandCourseBackgrounds } from "./courseBackground";
import {
  createCourseEvent,
  rescheduleCourseOccurrence,
  restoreCourseOccurrence,
  setTimetableDaySwap,
  setTimetableHolidays,
  skipCourseOccurrence,
} from "./timetableOperations";

function baseData(events: CalendarEvent[] = []): PlannerData {
  return {
    version: 1,
    importedSeedVersion: "test",
    generatedAt: "2026-10-01T00:00:00Z",
    goals: [],
    projects: [],
    tasks: [],
    longTasks: [],
    events,
    notes: [],
    drafts: [],
    chat: [],
    aiMemories: [],
  };
}

const wedMath: CalendarEvent = {
  id: "math",
  title: "Calculus",
  date: "2026-10-07", // Wednesday
  startDate: "2026-10-07",
  endDate: "2026-10-07",
  startTime: "08:00",
  endTime: "09:40",
  category: "personal",
  details: "A203",
  fixedCourse: true,
  timetableId: "fall",
  timetableName: "Fall",
  timetableColor: "#8faee8",
  recurrence: { mode: "scheduled", frequency: "weekly", startDate: "2026-10-07", startTime: "08:00", durationMinutes: 100 },
  createdAt: "2026-10-01T00:00:00Z",
};

const sunSeminar: CalendarEvent = {
  id: "seminar",
  title: "Seminar",
  date: "2026-10-11", // Sunday
  startDate: "2026-10-11",
  endDate: "2026-10-11",
  startTime: "14:00",
  endTime: "15:30",
  category: "personal",
  details: "B101",
  fixedCourse: true,
  timetableId: "lab",
  timetableName: "Lab",
  timetableColor: "#8ec08c",
  recurrence: { mode: "scheduled", frequency: "weekly", startDate: "2026-10-11", startTime: "14:00", durationMinutes: 90 },
  createdAt: "2026-10-01T00:00:00Z",
};

describe("timetable overrides & operations", () => {
  it("hides classes on global holidays and preserves recurrence rules", () => {
    const data = setTimetableHolidays(baseData([wedMath]), ["2026-10-14"], true);
    expect(expandCourseBackgrounds(data.events, ["2026-10-07", "2026-10-14", "2026-10-21"], data.timetableOverrides)
      .map(s => s.scheduledDate)).toEqual(["2026-10-07", "2026-10-21"]);
  });

  it("supports per-timetable scoped holidays", () => {
    const data = setTimetableHolidays(baseData([wedMath, sunSeminar]), ["2026-10-11"], true, { timetableIds: ["fall"] });
    // sunSeminar belongs to "lab", so it stays visible even when "fall" is on holiday.
    const slices = expandCourseBackgrounds(data.events, ["2026-10-11"], data.timetableOverrides);
    expect(slices.map(s => s.sourceEventId)).toEqual(["seminar"]);
  });

  it("replaces normal classes during day swap even if the source weekday was a holiday", () => {
    let data = baseData([wedMath, sunSeminar]);
    data = setTimetableHolidays(data, ["2026-10-07"], true);
    data = setTimetableDaySwap(data, "2026-10-11", 3); // Sunday follows Wednesday
    const sunSlices = expandCourseBackgrounds(data.events, ["2026-10-11"], data.timetableOverrides);
    expect(sunSlices.map(s => ({ id: s.sourceEventId, swapped: s.swappedFromWeekday })))
      .toEqual([{ id: "math", swapped: 3 }]);
  });

  it("skips and restores a single recurring occurrence without affecting other weeks", () => {
    const skipped = skipCourseOccurrence(baseData([wedMath]), "math", "2026-10-14");
    expect(expandCourseBackgrounds(skipped.events, ["2026-10-07", "2026-10-14", "2026-10-21"]).map(s => s.scheduledDate))
      .toEqual(["2026-10-07", "2026-10-21"]);
    const restored = restoreCourseOccurrence(skipped, "math", "2026-10-14");
    expect(expandCourseBackgrounds(restored.events, ["2026-10-07", "2026-10-14", "2026-10-21"]).map(s => s.scheduledDate))
      .toEqual(["2026-10-07", "2026-10-14", "2026-10-21"]);
  });

  it("reschedules a single occurrence and creates a linked makeup class", () => {
    const moved = rescheduleCourseOccurrence(baseData([wedMath]), "math", "2026-10-14", {
      date: "2026-10-16",
      startTime: "10:00",
      endTime: "11:40",
      details: "C305",
      scope: "single",
    });
    const slices = expandCourseBackgrounds(moved.events, ["2026-10-07", "2026-10-14", "2026-10-16", "2026-10-21"]);
    expect(slices.map(s => ({ d: s.scheduledDate, s: s.scheduledStart, loc: s.details, moved: s.isRescheduled }))).toEqual([
      { d: "2026-10-07", s: "08:00", loc: "A203", moved: false },
      { d: "2026-10-16", s: "10:00", loc: "C305", moved: true },
      { d: "2026-10-21", s: "08:00", loc: "A203", moved: false },
    ]);
    const restored = restoreCourseOccurrence(moved, "math", "2026-10-14", { removeMakeup: true });
    expect(expandCourseBackgrounds(restored.events, ["2026-10-14", "2026-10-16"]).map(s => s.scheduledDate))
      .toEqual(["2026-10-14"]);
  });

  it("reschedules a series and shifts weekday cleanly", () => {
    const moved = rescheduleCourseOccurrence(baseData([wedMath]), "math", "2026-10-14", {
      date: "2026-10-15", // Thursday
      startTime: "13:30",
      endTime: "15:10",
      scope: "series",
    });
    const slices = expandCourseBackgrounds(moved.events, ["2026-10-14", "2026-10-15", "2026-10-22"]);
    expect(slices.map(s => ({ d: s.scheduledDate, s: s.scheduledStart, e: s.scheduledEnd }))).toEqual([
      { d: "2026-10-15", s: "13:30", e: "15:10" },
      { d: "2026-10-22", s: "13:30", e: "15:10" },
    ]);
  });

  it("supports biweekly courses created via createCourseEvent", () => {
    const { next } = createCourseEvent(baseData(), {
      title: "Physics Lab",
      date: "2026-10-05",
      startTime: "14:00",
      endTime: "16:30",
      repeat: "biweekly",
    });
    const slices = expandCourseBackgrounds(next.events, ["2026-10-05", "2026-10-12", "2026-10-19"]);
    expect(slices.map(s => s.scheduledDate)).toEqual(["2026-10-05", "2026-10-19"]);
  });
});
