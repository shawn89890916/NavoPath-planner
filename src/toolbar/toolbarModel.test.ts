import { describe, expect, it } from "vitest";
import {
  createDefaultToolbarLayout,
  createUtilityItemId,
  insertToolbarItem,
  isValidToolbarItemId,
  MAX_TOOLBAR_ITEMS,
  moveToolbarItem,
  reconcileToolbarLayout,
  removeToolbarItem,
} from "./toolbarModel";

describe("toolbarModel", () => {
  it("builds default layout matching desktop header order without task-pane-side", () => {
    const layout = createDefaultToolbarLayout(["official:pomodoro", "official:weather"]);
    expect(layout.version).toBe(1);
    expect(layout.items).toEqual([
      "builtin:brand",
      "builtin:activity-history",
      "plugin:official:pomodoro",
      "plugin:official:weather",
      "builtin:desktop-widget",
      "builtin:add-plugins",
      "spacer:flex:main",
      "builtin:save-status",
      "builtin:update-cta",
      "builtin:search",
      "builtin:notifications",
      "builtin:settings",
    ]);
    expect(layout.items).not.toContain("builtin:task-pane-side");
  });

  it("migrates legacy headerOrder when no saved toolbar layout exists", () => {
    const reconciled = reconcileToolbarLayout(
      undefined,
      ["official:alpha", "official:beta", "official:gamma"],
      ["official:gamma", "official:alpha"],
    );
    const pluginItems = reconciled.items.filter((id) => id.startsWith("plugin:"));
    expect(pluginItems).toEqual([
      "plugin:official:gamma",
      "plugin:official:alpha",
      "plugin:official:beta",
    ]);
  });

  it("drops uninstalled plugins and inserts newly enabled ones before add-plugins", () => {
    const saved = createDefaultToolbarLayout(["official:old", "official:keep"]);
    const reconciled = reconcileToolbarLayout(saved, ["official:keep", "official:new"]);
    expect(reconciled.items).not.toContain("plugin:official:old");
    expect(reconciled.items).toContain("plugin:official:keep");
    const newIndex = reconciled.items.indexOf("plugin:official:new");
    const addIndex = reconciled.items.indexOf("builtin:add-plugins");
    expect(newIndex).toBeGreaterThan(-1);
    expect(newIndex).toBeLessThan(addIndex);
  });

  it("tracks removed plugins in hidden so reconciliation does not re-insert them", () => {
    const initial = createDefaultToolbarLayout(["official:a", "official:b"]);
    const removed = removeToolbarItem(initial, "plugin:official:a");
    expect(removed.items).not.toContain("plugin:official:a");
    expect(removed.hidden).toContain("plugin:official:a");

    const reconciled = reconcileToolbarLayout(removed, ["official:a", "official:b"]);
    expect(reconciled.items).not.toContain("plugin:official:a");
    expect(reconciled.hidden).toContain("plugin:official:a");

    const readded = insertToolbarItem(reconciled, "plugin:official:a", 2);
    expect(readded.items[2]).toBe("plugin:official:a");
    expect(readded.hidden).toBeUndefined();
  });

  it("reorders items immutably and ignores out-of-bounds moves", () => {
    const layout = createDefaultToolbarLayout([]);
    const moved = moveToolbarItem(layout, layout.items.indexOf("builtin:activity-history"), 0);
    expect(moved.items[0]).toBe("builtin:activity-history");
    expect(layout.items[0]).toBe("builtin:brand");
    expect(moveToolbarItem(layout, -1, 2)).toBe(layout);
    expect(moveToolbarItem(layout, 2, 2)).toBe(layout);
  });

  it("generates unique utility ids and validates item identifiers", () => {
    const first = createUtilityItemId("flex", ["spacer:flex:main"]);
    expect(first).toBe("spacer:flex:1");
    expect(createUtilityItemId("flex", [first])).toBe("spacer:flex:2");
    expect(createUtilityItemId("fixed", [])).toBe("spacer:fixed:1");
    expect(createUtilityItemId("divider", ["divider:1"])).toBe("divider:2");
    expect(isValidToolbarItemId("builtin:settings")).toBe(true);
    expect(isValidToolbarItemId("plugin:official:weather")).toBe(true);
    expect(isValidToolbarItemId("invalid:item")).toBe(false);
    expect(isValidToolbarItemId("plugin:../evil")).toBe(false);
  });

  it("caps toolbar length at MAX_TOOLBAR_ITEMS", () => {
    const plugins = Array.from({ length: MAX_TOOLBAR_ITEMS + 20 }, (_, i) => `p${i}`);
    const layout = createDefaultToolbarLayout(plugins);
    expect(layout.items.length).toBeLessThanOrEqual(MAX_TOOLBAR_ITEMS);
  });
});
