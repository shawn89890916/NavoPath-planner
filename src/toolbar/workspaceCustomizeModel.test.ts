import { expect, it } from "vitest";
import { defaultWorkspace, normalizeTaskPane, normalizeTimeline, reorder, toggleHidden } from "./workspaceCustomizeModel";

it("keeps ordinary visible, removes duplicates and retains plugin order", () => {
  const pane = normalizeTaskPane({ version: 1, sectionOrder: ["habits", "habits", "plugin-group:books"],
    hiddenSections: ["ordinary", "reading"], actionOrder: ["ai-plan", "ai-plan"] });
  expect(pane.sectionOrder).toEqual(["habits", "plugin-group:books", "ordinary", "reading"]);
  expect(toggleHidden(pane.hiddenSections, "ordinary")).toEqual(["reading"]);
  expect(toggleHidden(pane.hiddenSections, "reading")).toEqual([]);
  expect(reorder(pane.actionOrder, 0, 1)[1]).toBe("ai-plan");
  expect(toggleHidden(pane.hiddenActions, "ai-plan")).toEqual(["ai-plan"]);
  expect(reorder(pane.sectionOrder, 3, 0)[0]).toBe("reading");
});

it("sanitizes untrusted controls and restores fresh defaults", () => {
  const raw = JSON.parse('{"version":1,"hiddenControls":["unknown","ai-fab",null,"ai-fab"],"sectionOrder":42}');
  expect(normalizeTaskPane(raw).sectionOrder).toEqual(["ordinary", "reading", "habits"]);
  expect(toggleHidden(normalizeTimeline(raw).hiddenControls, "add-fab")).toEqual(["ai-fab", "add-fab"]);
  expect(defaultWorkspace()).toMatchObject({ taskPaneLayout: { hiddenActions: [], hiddenSections: [] },
    timelineLayout: { hiddenControls: [] }, taskPaneSide: "left", showIntentFilterBar: false });
});
