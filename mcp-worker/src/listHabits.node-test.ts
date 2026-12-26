import assert from "node:assert/strict";
import test from "node:test";
import { listHabits } from "./listHabits.ts";

test("list_habits reads host data without plugin settings or leaking unrelated days", () => {
  const active = { id: "a", order: 1 }, empty = { id: "b", order: 0 }, archived = { id: "c", archived: true };
  const day = { habitId: "a", date: "2026-12-01", completed: false, timelineRecordId: "slot" };
  const past = { ...day, date: "2026-11-30" }, hidden = { ...day, habitId: "c" };
  const data = { habits: [active, empty, archived], habitDailyStates: [past, day, hidden, { ...day, habitId: "gone" }] };
  const original = structuredClone(data);
  assert.deepEqual(listHabits(data, { from: day.date, to: day.date }), { habits: [empty, active], dailyStates: [day] });
  assert.deepEqual(listHabits(data, { habitId: "c", includeArchived: true }), { habits: [archived], dailyStates: [hidden] });
  assert.deepEqual(listHabits({}, {}), { habits: [], dailyStates: [] });
  assert.deepEqual(data, original);
});
