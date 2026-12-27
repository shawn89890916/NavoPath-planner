import { describe, expect, it } from "vitest";
import { ACCOUNT_LEVEL_SETTING_KEYS, pickAccountLevelSettings } from "./accountSettingsScope";
import { getDefaultSettings } from "./defaultSettings";

describe("accountSettingsScope", () => {
  it("includes taskPaneSide and toolbarLayout as account-level settings", () => {
    expect(ACCOUNT_LEVEL_SETTING_KEYS).toContain("taskPaneSide");
    expect(ACCOUNT_LEVEL_SETTING_KEYS).toContain("toolbarLayout");
    expect(ACCOUNT_LEVEL_SETTING_KEYS).toEqual(expect.arrayContaining(["taskPaneLayout", "timelineLayout", "showIntentFilterBar"]));

    const picked = pickAccountLevelSettings({
      ...getDefaultSettings(),
      taskPaneSide: "right",
      toolbarLayout: { version: 1, items: ["builtin:brand", "builtin:settings"] },
    });
    expect(picked.taskPaneSide).toBe("right");
    expect(picked.toolbarLayout).toEqual({ version: 1, items: ["builtin:brand", "builtin:settings"] });
  });
});

it("shares saved filters across workspaces", () => {
  const savedTaskFilters = [{ id: "1", name: "Soon", dateScope: "due7d" as const }];
  expect(pickAccountLevelSettings({ ...getDefaultSettings(), savedTaskFilters }).savedTaskFilters).toEqual(savedTaskFilters);
});
