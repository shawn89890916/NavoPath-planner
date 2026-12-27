import { expect, it } from "vitest";
import { areaDefaults, taskPaneVisibilityItems, timelineVisibilityItems, normalizeTaskPane, normalizeTimeline, reorder, toggleHidden } from "./workspaceCustomizeModel";

it("allows hiding ordinary, removes duplicates and retains plugin order", () => {
  const pane = normalizeTaskPane({ version: 1, sectionOrder: ["habits", "habits", "plugin-group:books"],
    hiddenSections: ["ordinary", "reading"], actionOrder: ["ai-plan", "ai-plan"] });
  expect(pane.sectionOrder).toEqual(["intent", "habits", "plugin-group:books", "ordinary", "reading"]);
  expect(toggleHidden(pane.hiddenSections, "ordinary")).toEqual(["reading"]);
  expect(toggleHidden(pane.hiddenSections, "reading")).toEqual(["ordinary"]);
  expect(reorder(pane.actionOrder, 0, 1)[1]).toBe("ai-plan");
  expect(toggleHidden(pane.hiddenActions, "ai-plan")).toEqual(["ai-plan"]);
  expect(reorder(pane.sectionOrder, 4, 0)[0]).toBe("reading");
});

it("sanitizes untrusted controls and restores fresh defaults", () => {
  const raw = JSON.parse('{"version":1,"hiddenControls":["unknown","ai-fab",null,"ai-fab"],"sectionOrder":42}');
  expect(normalizeTaskPane(raw).sectionOrder).toEqual(["intent", "ordinary", "reading", "habits"]);
  expect(toggleHidden(normalizeTimeline(raw).hiddenControls, "add-fab")).toEqual(["ai-fab", "add-fab"]);
  expect(areaDefaults("tasks", undefined)).toEqual({ taskPaneLayout: normalizeTaskPane(), showIntentFilterBar: false });
  expect(areaDefaults("timeline", undefined)).toEqual({ timelineLayout: normalizeTimeline() });
  expect(areaDefaults("toolbar", { version: 1, items: [] })).toEqual({ toolbarLayout: { version: 1, items: [] } });
});

it("composes multiple keep-open changes and excludes pane placement", () => {
  const patches: unknown[] = [];
  const args = { lang: "en" as const, onUpdate: (patch: unknown) => patches.push(patch) };
  const items = [...taskPaneVisibilityItems(args), ...timelineVisibilityItems(args)];
  expect(items.some(item => item.id === "task-pane-side")).toBe(false);
  for (const id of ["more-options", "show-scheduled", "quick-add", "date-arrows", "all-day-bar"])
    items.find(item => item.id === id)!.toggle();
  expect(patches[2]).toMatchObject({ taskPaneLayout: { hiddenActions: ["more-options", "show-scheduled"], hideQuickAdd: true } });
  expect(patches[4]).toMatchObject({ timelineLayout: { hiddenControls: ["date-arrows", "all-day-bar"] } });
});
