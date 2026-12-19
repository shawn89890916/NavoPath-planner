import { describe, expect, it } from "vitest";
import { createDemoData } from "../productDemoData";
import { applyRecurringOccurrenceOutcome, cancelOccurrence } from "./recurringOccurrenceOutcome";

const date = "2026-12-20";
const now = date + "T10:00:00.000Z";
const occurrence = { scheduledDate: date, scheduledStart: "09:00" };

function recurringData() {
  const data = createDemoData("en", "planning", 0);
  const task = { ...data.tasks[0], timelineRecords: [], recurrence: {
    mode: "scheduled" as const, frequency: "daily" as const, startDate: date, startTime: "09:00", durationMinutes: 30,
  } };
  return { ...data, tasks: [task, ...data.tasks.slice(1)] };
}

describe("recurring occurrence outcomes", () => {
  it("returns only the selected occurrence to candidates and preserves the series", () => {
    const data = recurringData();
    const result = applyRecurringOccurrenceOutcome(data, data.tasks[0].id, occurrence, "unfinished-return", date, now)!;
    expect(result.data.tasks[0].recurrence).toEqual(data.tasks[0].recurrence);
    expect(result.data.tasks[0].timelineRecords?.[0]).toMatchObject({ id: result.recordId, executionStatus: "returned_unfinished" });
    expect(result.data.tasks.at(-1)).toMatchObject({ parentTaskId: data.tasks[0].id, recurrence: undefined, executionLane: "candidate" });
    expect(applyRecurringOccurrenceOutcome(result.data, data.tasks[0].id, occurrence, "unfinished-return", date, now)).toBeUndefined();
  });
  it("keeps an unfinished occurrence in place and rejects a missing task", () => {
    const data = recurringData();
    expect(applyRecurringOccurrenceOutcome(data, data.tasks[0].id, occurrence, "unfinished-stay", date, now)).toBeUndefined();
    expect(applyRecurringOccurrenceOutcome(data, "missing", occurrence, "skipped-return", date, now)).toBeUndefined();
  });
  it("cancels only the selected occurrence and reuses its record", () => {
    const data = recurringData();
    const result = cancelOccurrence(data, data.tasks[0].id, occurrence, now)!;
    const again = cancelOccurrence(result.data, data.tasks[0].id, occurrence, now)!;
    expect(again.recordId).toBe(result.recordId);
    expect(again.data.tasks[0].timelineRecords).toHaveLength(1);
    expect(again.data.tasks[0].recurrence).toEqual(data.tasks[0].recurrence);
  });
});
