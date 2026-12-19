import { describe, expect, it } from "vitest";
import { createDemoData } from "../productDemoData";
import { applyRecurringOccurrenceOutcome, cancelOccurrence } from "./recurringOccurrenceOutcome";
import { captureTaskUndo } from "./taskUndo";
import { undoTaskChanges } from "./taskUndoRestore";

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
    expect(result.data.tasks.at(-1)).toMatchObject({ parentTaskId: data.tasks[0].id, executionLane: "candidate" });
    expect(result.data.tasks.at(-1)?.recurrence).toBeUndefined();
    expect(applyRecurringOccurrenceOutcome(result.data, data.tasks[0].id, occurrence, "unfinished-return", date, now)).toBeUndefined();
  });
  it("keeps an unfinished occurrence in place and rejects a missing task", () => {
    const data = recurringData();
    expect(applyRecurringOccurrenceOutcome(data, data.tasks[0].id, occurrence, "unfinished-stay", date, now)).toBeUndefined();
    expect(applyRecurringOccurrenceOutcome(data, "missing", occurrence, "skipped-return", date, now)).toBeUndefined();
  });
  it("creates an independent candidate without connector or linked subtask identities and safely undoes it", () => {
    const data = recurringData();
    const source = data.tasks[0];
    source.caldav = { file: "remote.ics", uid: "remote", ics: "calendar", projection: "original" };
    source.fixedCourse = true;
    source.projectProgressBlockId = "block";
    source.subtasks = [{
      id: "sub", title: "Step", completed: false, createdAt: now, plannedTaskId: "existing",
      treeTaskSnapshot: source,
      subtasks: [{ id: "nested", title: "Nested", completed: true, createdAt: now, plannedTaskId: "other" }],
    }];
    const result = applyRecurringOccurrenceOutcome(data, source.id, occurrence, "skipped-return", date, now)!;
    const candidate = result.data.tasks.at(-1)!;
    expect(candidate).toMatchObject({ parentTaskId: source.id, completed: false, executionLane: "candidate" });
    expect(candidate.caldav).toBeUndefined();
    expect(candidate.fixedCourse).toBeUndefined();
    expect(candidate.projectProgressBlockId).toBeUndefined();
    expect(candidate.subtasks?.[0].id).not.toBe("sub");
    expect(candidate.subtasks?.[0].plannedTaskId).toBeUndefined();
    expect(candidate.subtasks?.[0].treeTaskSnapshot).toBeUndefined();
    expect(candidate.subtasks?.[0].subtasks?.[0].id).not.toBe("nested");
    expect(candidate.subtasks?.[0].subtasks?.[0].plannedTaskId).toBeUndefined();
    expect(applyRecurringOccurrenceOutcome(result.data, source.id, occurrence, "skipped-return", date, now)).toBeUndefined();
    const undo = captureTaskUndo(data, result.data);
    const restored = undoTaskChanges(result.data, undo, now);
    expect(restored.tasks.map(task => task.id)).toEqual(data.tasks.map(task => task.id));
    expect(restored.tasks[0].subtasks).toEqual(source.subtasks);
    const child = { ...candidate, id: "new-child", parentTaskId: candidate.id };
    const edited = { ...result.data, tasks: [...result.data.tasks, child] };
    expect(undoTaskChanges(edited, undo, now)).toBe(edited);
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
