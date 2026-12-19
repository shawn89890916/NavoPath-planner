import { describe, expect, it } from "vitest";
import type { FormState } from "../main";
import { taskFormChanges } from "./taskFormChanges";

const initial: FormState = {
  title: "Draft", projectId: "project-1", projectColor: "#123456",
  dueDate: "2026-12-20", dueTime: "", endDate: "", endTime: "",
  category: "personal", priority: "medium", importance: null, urgency: null,
  estimatedHours: 0.5, details: "Original",
};

describe("task drawer changes", () => {
  it("does not overwrite independently saved task fields when closing unchanged", () => {
    expect(taskFormChanges(initial, { ...initial })).toEqual({});
  });
  it("only saves fields edited in the drawer", () => {
    expect(taskFormChanges(initial, { ...initial, title: "  Revised  " }))
      .toEqual({ title: "Revised" });
  });
  it("records manual due dates and clears their source when removed", () => {
    expect(taskFormChanges(initial, { ...initial, dueDate: "2026-12-21" }))
      .toEqual({ dueDate: "2026-12-21", dueDateSource: "manual" });
    expect(taskFormChanges(initial, { ...initial, dueDate: "" }))
      .toEqual({ dueDate: undefined, dueDateSource: undefined });
  });
  it("keeps a valid title when the title field is cleared", () => {
    expect(taskFormChanges(initial, { ...initial, title: "  ", details: "" })).toEqual({ notes: "" });
  });
  it("clears optional project and notes without changing other fields", () => {
    expect(taskFormChanges(initial, { ...initial, projectId: "", details: "" }))
      .toEqual({ projectId: undefined, notes: "" });
  });
  it("uses the opening snapshot for each task independently", () => {
    const second = { ...initial, title: "Second", projectId: "" };
    expect(taskFormChanges(second, { ...second, title: "Renamed" })).toEqual({ title: "Renamed" });
    expect(taskFormChanges(second, second)).toEqual({});
  });
});
