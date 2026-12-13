import { it, expect } from "vitest";
import { selectTask, contextSelection, emptySelection } from "./taskSelection";

const ids = ["a", "", "b", "c", "b"];
const one = selectTask(emptySelection, "timeline", "a", ids, false);
it("toggles with Ctrl or Cmd and anchors Shift in visible order", () => {
  expect([...one.selectedTaskIds]).toEqual(["a"]);
  expect(selectTask(one, "timeline", "a", ids, false).selectedTaskIds.size).toBe(0);
  expect([...selectTask(one, "timeline", "c", ids, true).selectedTaskIds]).toEqual(["a", "b", "c"]);
  expect([...selectTask(emptySelection, "timeline", "c", ids, true).selectedTaskIds]).toEqual(["c"]);
  expect(selectTask(one, "timeline", "", ids, false)).toBe(one);
  expect(selectTask(one, "timeline", "event_occ_external_1", ids, false)).toBe(one);
});
it("preserves a group only on a selected task in the same view", () => {
  const two = selectTask(one, "timeline", "b", ids, false);
  expect(contextSelection(two, "timeline", "b")).toBe(two);
  expect(contextSelection(two, "timeline", "c")).toBe(emptySelection);
  expect(contextSelection(two, "candidates", "a")).toBe(emptySelection);
  expect([...selectTask(two, "planning", "c", ids, true).selectedTaskIds]).toEqual(["c"]);
});
