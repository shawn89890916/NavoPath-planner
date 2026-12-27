import { describe, expect, it } from "vitest";
import type { SavedTaskFilter, Task } from "../types";
import { defaultsForSavedTaskFilter, matchesSavedTaskFilter, normalizeSavedTaskFilters } from "./taskFilters";

const today = "2026-12-31", tomorrow = "2027-01-01";
const base: SavedTaskFilter = { id: "work", name: "Work", dateScope: "all" };
const match = (patch: Partial<Task>, filter: Partial<SavedTaskFilter>) =>
  matchesSavedTaskFilter(patch as Task, { ...base, ...filter }, today, tomorrow, new Date(today + "T12:00").getTime());

describe("saved task filters", () => {
  it("follows local calendar intent independently of deadlines", () => {
    expect(match({ plannedForDate: today }, { dateScope: "today" })).toBe(true);
    expect(match({ plannedForDate: tomorrow }, { dateScope: "tomorrow" })).toBe(true);
    expect(match({ plannedForDate: "2026-12-30", dueDate: today }, { dateScope: "later" })).toBe(true);
    expect(match({ dueDate: today }, { dateScope: "today" })).toBe(false);
  });
  it("uses seven calendar days and ignores automatic dates", () => {
    for (const dueDate of [today, "2027-01-06"]) expect(match({ dueDate }, { dateScope: "due7d" })).toBe(true);
    for (const dueDate of ["", "2026-12-30", "2027-01-07"]) expect(match({ dueDate }, { dateScope: "due7d" })).toBe(false);
    expect(match({ dueDate: today, dueDateSource: "automatic" }, { dateScope: "due7d" })).toBe(false);
    const dueDate = "2026-12-30";
    expect(match({ dueDate }, { dateScope: "overdue" })).toBe(true);
    expect(match({ dueDate, dueDateSource: "automatic" }, { dateScope: "overdue" })).toBe(false);
    expect(match({ dueDate, completed: true }, { dateScope: "overdue" })).toBe(false);
  });
  it("combines project, priority, estimate and pending reservations", () => {
    const task: Partial<Task> = { projectId: "p", priority: "high", estimatedHours: 0.25 };
    const f: Partial<SavedTaskFilter> = { projectIds: ["p", "q"], priorities: ["high"], maxMinutes: 15 };
    expect(match(task, f)).toBe(true);
    for (const patch of [{ projectId: "x" }, { priority: null }, { estimatedHours: 0.5 }, { scheduledDate: tomorrow }])
      expect(match({ ...task, ...patch }, f)).toBe(false);
    expect(match({ ...task, scheduledDate: tomorrow }, { ...f, includeScheduled: true })).toBe(true);
  });
  it("inherits only unambiguous defaults", () => {
    expect(defaultsForSavedTaskFilter({ ...base, dateScope: "tomorrow", projectIds: ["p"], priorities: ["low"] }, today))
      .toEqual({ plannedForDate: tomorrow, projectId: "p", priority: "low" });
    expect(defaultsForSavedTaskFilter({ ...base, projectIds: ["p", "q"], priorities: ["low", "high"] }, today)).toEqual({});
  });
  it("sanitizes records before counting the limit", () => {
    expect(normalizeSavedTaskFilters(null)).toEqual([]);
    const result = normalizeSavedTaskFilters([null, {}, { ...base, dateScope: "bad" }, { ...base, name: " " },
      { ...base, name: "a".repeat(50), priorities: ["low", "bad"], projectIds: ["p", 2, "p"], maxMinutes: -1, includeScheduled: "true" },
      base, ...Array.from({ length: 25 }, (_, i) => ({ ...base, id: String(i) }))]);
    expect(result).toHaveLength(20);
    expect(result[0]).toEqual({ ...base, name: "a".repeat(40), priorities: ["low"], projectIds: ["p"] });
    expect(result[1].id).toBe("0");
  });
});
