import test from "node:test";
import assert from "node:assert/strict";
import { expandTimetableRange, listTimetableSnapshot, manageGroup, rescheduleCourse, setDaySwap, setHolidays, skipCourse, upsertCourse } from "./timetable.ts";

test("MCP timetable helpers support CRUD, holidays, day swap, skip, and reschedule", () => {
  const { nextData, course } = upsertCourse({ events: [] }, {
    title: "Algorithms",
    date: "2026-10-07",
    startTime: "08:00",
    endTime: "09:40",
    details: "D101",
    repeat: "weekly",
    timetableId: "cs",
    timetableName: "CS",
  });
  const holidayData = setHolidays(nextData, ["2026-10-07"], true, undefined, "Break");
  assert.equal(expandTimetableRange(holidayData, "2026-10-07", "2026-10-07").length, 0);

  const swapData = setDaySwap(holidayData, "2026-10-11", 3);
  const expandedSwap = expandTimetableRange(swapData, "2026-10-11", "2026-10-11");
  assert.equal(expandedSwap.length, 1);
  assert.equal(expandedSwap[0].swappedFromWeekday, 3);

  const skippedData = skipCourse(nextData, course.id, "2026-10-14");
  assert.deepEqual(expandTimetableRange(skippedData, "2026-10-07", "2026-10-21").map(c => c.date), ["2026-10-07", "2026-10-21"]);

  const movedData = rescheduleCourse(nextData, course.id, "2026-10-14", "2026-10-15", "10:00", "11:40", "Lab 2");
  assert.deepEqual(expandTimetableRange(movedData, "2026-10-14", "2026-10-15").map(c => c.date), ["2026-10-15"]);

  const snap = listTimetableSnapshot(movedData);
  assert.equal(snap.groups.length, 1);
  const updatedGroup = manageGroup(movedData, "cs", "update", { name: "Computer Science", hidden: true });
  assert.equal(expandTimetableRange(updatedGroup, "2026-10-07", "2026-10-21").length, 0);
  const deletedGroup = manageGroup(updatedGroup, "cs", "delete");
  assert.equal(deletedGroup.events.length, 0);
});
