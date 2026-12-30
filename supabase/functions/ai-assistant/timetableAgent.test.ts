import test from "node:test";
import assert from "node:assert/strict";
import { classifyAgentCommands, executeAgentCommands, executeReadTool } from "./agent.ts";

test("AI can create, skip, reschedule, mark holidays, swap days, and undo all timetable mutations", () => {
  const created = executeAgentCommands({ events: [], tasks: [] }, {}, [
    {
      id: "c1",
      entity: "course",
      operation: "create",
      values: { title: "Linear Algebra", date: "2026-10-07", startTime: "08:05", endTime: "09:45", details: "A203", repeat: "weekly", timetableId: "fall", timetableName: "Fall" },
    },
  ]);
  assert.equal(created.data.events.length, 1);
  const courseId = created.data.events[0].id;
  assert.equal(created.data.events[0].startTime, "08:05"); // exact clock time, not snapped to 15m grid

  // Classification: creating a weekly course is low-risk auto under approve mode
  assert.equal(classifyAgentCommands([{ id: "c_cls", entity: "course", operation: "create", values: { title: "Math", date: "2026-10-07", startTime: "08:00", endTime: "09:40", recurrence: { frequency: "weekly" } } }])[0].risk, "auto");
  assert.equal(classifyAgentCommands([{ id: "c_del", entity: "timetable", operation: "delete_group", targetId: "fall" }])[0].risk, "confirm");

  // Skip one occurrence + verify list_calendar omits it
  const skipped = executeAgentCommands(created.data, {}, [
    { id: "c2", entity: "course", operation: "skip_occurrence", targetId: courseId, values: { date: "2026-10-14" } },
  ]);
  const calAfterSkip = executeReadTool({ id: "r1", name: "list_calendar", arguments: { from: "2026-10-07", to: "2026-10-21" } }, skipped.data, {}) as Array<Record<string, any>>;
  assert.deepEqual(calAfterSkip.map(item => item.date), ["2026-10-07", "2026-10-21"]);

  // Undo skip
  const unskipped = executeAgentCommands(skipped.data, {}, skipped.inverseCommands, { allowInternalRestore: true });
  assert.deepEqual(unskipped.data.events[0].excludedDates, undefined);

  // Reschedule one occurrence and verify undo restores original & removes makeup
  const moved = executeAgentCommands(created.data, {}, [
    { id: "c3", entity: "course", operation: "reschedule_occurrence", targetId: courseId, values: { fromDate: "2026-10-14", toDate: "2026-10-16", startTime: "10:10", endTime: "11:50", details: "B204" } },
  ]);
  assert.equal(moved.data.events.length, 2);
  const calAfterMove = executeReadTool({ id: "r2", name: "list_calendar", arguments: { from: "2026-10-14", to: "2026-10-16" } }, moved.data, {}) as Array<Record<string, any>>;
  assert.equal(calAfterMove.length, 1);
  assert.equal(calAfterMove[0].date, "2026-10-16");
  const unmoved = executeAgentCommands(moved.data, {}, moved.inverseCommands, { allowInternalRestore: true });
  assert.equal(unmoved.data.events.length, 1);
  assert.deepEqual(unmoved.data.events[0].excludedDates, undefined);

  // Holiday range + undo
  const holiday = executeAgentCommands(created.data, {}, [
    { id: "c4", entity: "timetable", operation: "set_holidays", values: { from: "2026-10-01", to: "2026-10-07", enabled: true, label: "National Day" } },
  ]);
  assert.equal(holiday.data.timetableOverrides.holidays.length, 7);
  const calHoliday = executeReadTool({ id: "r3", name: "list_calendar", arguments: { from: "2026-10-07", to: "2026-10-14" } }, holiday.data, {}) as Array<Record<string, any>>;
  assert.deepEqual(calHoliday.map(item => item.date), ["2026-10-14"]);
  const unholiday = executeAgentCommands(holiday.data, {}, holiday.inverseCommands, { allowInternalRestore: true });
  assert.equal(unholiday.data.timetableOverrides.holidays.length, 0);

  // Day swap (Sunday 2026-10-11 follows Wednesday = 3)
  const swapped = executeAgentCommands(holiday.data, {}, [
    { id: "c5", entity: "timetable", operation: "set_day_swap", values: { date: "2026-10-11", sourceWeekday: 3 } },
  ]);
  const calSwap = executeReadTool({ id: "r4", name: "list_calendar", arguments: { from: "2026-10-11", to: "2026-10-11" } }, swapped.data, {}) as Array<Record<string, any>>;
  assert.equal(calSwap.length, 1);
  assert.equal(calSwap[0].swappedFromWeekday, 3);

  // list_timetable returns structured groups, courses, and overrides
  const snap = executeReadTool({ id: "r5", name: "list_timetable", arguments: {} }, swapped.data, {}) as Record<string, any>;
  assert.equal(snap.groups.length, 1);
  assert.equal(snap.courses.length, 1);
  assert.equal(snap.overrides.daySwaps.length, 1);
});
