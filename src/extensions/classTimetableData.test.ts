import { describe, expect, it } from "vitest";
import { LEGACY_TIMETABLE_ID, findOverlappingCourses, listTimetables, mergeTimetable, parseTimetableJson, removeTimetable, updateTimetable } from "../../community-plugins/class-timetable/parser";
import { normalizeData } from "../browserFallback";
import type { PlannerData } from "../types";

const raw = JSON.stringify([{ title: "Math", date: "2026-12-21", startTime: "08:00", endTime: "08:40" }]);
const school = { id: "school", name: "School", color: "#abcdef" };
const clubs = { id: "clubs", name: "Clubs", color: "#123456" };
const base = () => ({ tasks: [], events: [] }) as unknown as PlannerData;

describe("multi-timetable persistence", () => {
  it("retains legacy rows verbatim and isolates duplicates by timetable", () => {
    const original = mergeTimetable(base(), parseTimetableJson(raw));
    const first = mergeTimetable(original, parseTimetableJson(raw), school);
    const second = mergeTimetable(first, parseTimetableJson(raw), clubs);
    expect(second.events[0]).toBe(original.events[0]);
    expect(second.events).toHaveLength(3);
    expect(new Set(second.events.map(event => event.id)).size).toBe(3);
    expect(mergeTimetable(second, parseTimetableJson(raw), school)).toBe(second);
    expect(listTimetables(second).map(group => group.id)).toEqual([LEGACY_TIMETABLE_ID, school.id, clubs.id]);
  });

  it("changes only one set, retaining course identity and recurrence through stored normalization", () => {
    const course = parseTimetableJson(raw)[0];
    course.recurrence = { mode: "scheduled", frequency: "weekly", startDate: course.date, startTime: course.startTime, durationMinutes: 40 };
    const first = mergeTimetable(mergeTimetable(base(), [course]), [course], clubs);
    const legacy = updateTimetable(first, LEGACY_TIMETABLE_ID, { name: "Original", color: "#facade", hidden: true });
    expect(legacy.events[1]).toBe(first.events[1]);
    const restored = normalizeData(JSON.parse(JSON.stringify(legacy)));
    expect(restored.events[0]).toMatchObject({ id: course.id, recurrence: course.recurrence, timetableName: "Original", timetableColor: "#facade", timetableHidden: true });
    expect(removeTimetable(restored, clubs.id).events).toEqual([restored.events[0]]);
  });

  it("does not collide with a non-course record or accept invalid colors", () => {
    const event = parseTimetableJson(raw)[0];
    const external = { ...event, id: event.id + "_school", fixedCourse: false };
    const before = { ...base(), events: [external] };
    expect(mergeTimetable(before, [event], school).events[1].id).not.toBe(external.id);
    expect(() => mergeTimetable(before, [event], { ...school, color: "bad" })).toThrow();
    expect(before.events).toEqual([external]);
  });

  it("detects same-day and weekly recurring course time overlaps", () => {
    const a = parseTimetableJson(JSON.stringify([{ title: "Spanish", date: "2026-12-24", startTime: "09:30", endTime: "11:00" }]))[0];
    a.recurrence = { mode: "scheduled", frequency: "weekly", startDate: a.date, startTime: a.startTime, durationMinutes: 90 };
    const b = parseTimetableJson(JSON.stringify([{ title: "Lab", date: "2026-12-31", startTime: "10:20", endTime: "11:10" }]))[0];
    const c = parseTimetableJson(JSON.stringify([{ title: "Lunch", date: "2026-12-24", startTime: "11:00", endTime: "12:00" }]))[0];
    expect(findOverlappingCourses([a, b, c])).toHaveLength(1);
    expect(findOverlappingCourses([a, b, c])[0].map(e => e.title)).toEqual(["Spanish", "Lab"]);
  });
});
