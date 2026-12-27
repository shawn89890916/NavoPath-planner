import { describe, expect, it } from "vitest";
import { normalizeSettings } from "./defaultSettings";

describe("workspace corner radius", () => {
  it("uses the recurring card radius for older profiles and invalid values", () => {
    for (const value of [undefined, null, "12", NaN, Infinity]) {
      expect(normalizeSettings({ workspaceCornerRadius: value }).workspaceCornerRadius).toBe(32);
    }
  });

  it("keeps zero, normalizes legacy 64 px, and constrains older saved values", () => {
    for (const [input, expected] of [[0, 0], [9.6, 10], [32, 32], [48, 48], [64, 32], [90, 32], [-3, 0]]) {
      expect(normalizeSettings({ workspaceCornerRadius: input }).workspaceCornerRadius).toBe(expected);
    }
  });
});

describe("plugin settings normalization", () => {
  it("defaults Beta updates off and only preserves boolean opt-in values", () => {
    for (const value of [undefined, null, "true", 1, {}]) {
      expect(normalizeSettings({ acceptBetaUpdates: value }).acceptBetaUpdates).toBe(false);
    }
    expect(normalizeSettings({}).acceptBetaUpdates).toBe(false);
    expect(normalizeSettings({ acceptBetaUpdates: true }).acceptBetaUpdates).toBe(true);
    expect(normalizeSettings({ acceptBetaUpdates: false }).acceptBetaUpdates).toBe(false);
  });
  it("defaults automatic local backups on and preserves explicit opt-outs", () => {
    expect(normalizeSettings({}).autoLocalBackupEnabled).toBe(true);
    expect(normalizeSettings({ autoLocalBackupEnabled: "false" }).autoLocalBackupEnabled).toBe(true);
    expect(normalizeSettings({ autoLocalBackupEnabled: false }).autoLocalBackupEnabled).toBe(false);
  });
  it("preserves an extension timer mode and its opaque settings until its provider loads", () => {
    const normalized = normalizeSettings({ widgetTimerPreferences: { mode: "pomodoro", focusMinutes: 42, longBreakEvery: 3 } });
    expect(normalized.widgetTimerPreferences).toMatchObject({ mode: "pomodoro", focusMinutes: 42, longBreakEvery: 3 });
    expect(normalizeSettings({ widgetTimerPreferences: { mode: "../invalid" } }).widgetTimerPreferences?.mode).toBe("stopwatch");
  });
  it("keeps notification badges enabled for existing settings and preserves an explicit opt-out", () => {
    expect(normalizeSettings({}).showInAppNotificationBadge).toBe(true);
    expect(normalizeSettings({ showInAppNotificationBadge: false }).showInAppNotificationBadge).toBe(false);
    expect(normalizeSettings({ showInAppNotificationBadge: "false" }).showInAppNotificationBadge).toBe(true);
  });
  it("enables proactive AI briefs with bounded daily defaults", () => {
    const defaults = normalizeSettings({});
    expect(defaults.aiBriefsEnabled).toBe(true);
    expect(defaults.aiStartBriefTime).toBe("08:00");
    expect(defaults.aiEndBriefTime).toBe("21:30");
    const normalized = normalizeSettings({ aiBriefsEnabled: true, aiStartBriefTime: "99:99", aiEndBriefTime: "18:45", aiLastStartBriefDate: "not-a-date", aiLastEndReviewDate: "2026-08-20" });
    expect(normalized.aiStartBriefTime).toBe("08:00");
    expect(normalized.aiEndBriefTime).toBe("18:45");
    expect(normalized.aiLastStartBriefDate).toBeUndefined();
    expect(normalized.aiLastEndReviewDate).toBe("2026-08-20");
  });

  it("migrates retired AI models to the current default", () => {
    expect(normalizeSettings({ model: "deepseek-ai/DeepSeek-V3.2" }).model).toBe("deepseek-v4.1-flash");
    expect(normalizeSettings({ model: "Qwen/Qwen3.5-397B-A17B" }).model).toBe("deepseek-v4.1-flash");
    expect(normalizeSettings({ model: "deepseek-ai/DeepSeek-V4-Pro" }).model).toBe("deepseek-v4.1-flash");
  });

  it("normalizes the AI permission level and migrates legacy values", () => {
    expect(normalizeSettings({}).aiSafetyLevel).toBe("approve");
    expect(normalizeSettings({ aiSafetyLevel: "ask" }).aiSafetyLevel).toBe("ask");
    expect(normalizeSettings({ aiSafetyLevel: "full" }).aiSafetyLevel).toBe("full");
    expect(normalizeSettings({ aiSafetyLevel: "strict" }).aiSafetyLevel).toBe("ask");
    expect(normalizeSettings({ aiSafetyLevel: "standard" }).aiSafetyLevel).toBe("approve");
    expect(normalizeSettings({ aiSafetyLevel: "unsafe" }).aiSafetyLevel).toBe("approve");
  });

  it("deduplicates and bounds enabled plugin ids", () => {
    const enabledPlugins = [
      "pomodoro",
      "pomodoro",
      "__proto__",
      "constructor",
      "",
      ...Array.from({ length: 150 }, (_, index) => `plugin-${index}`),
    ];

    const normalized = normalizeSettings({ enabledPlugins });
    expect(normalized.enabledPlugins).toHaveLength(100);
    expect(normalized.enabledPlugins?.[0]).toBe("pomodoro");
    expect(new Set(normalized.enabledPlugins).size).toBe(normalized.enabledPlugins?.length);
    expect(normalized.enabledPlugins).not.toContain("__proto__");
    expect(normalized.enabledPlugins).not.toContain("constructor");
  });

  it("preserves valid nested runtime config while filtering unsafe or oversized values", () => {
    const validConfig = JSON.parse(`{
      "habits": "Read",
      "doneByDate": { "2026-07-27": ["Read"] },
      "__proto__": { "polluted": true }
    }`) as Record<string, unknown>;
    validConfig.longText = "x".repeat(12_000);
    validConfig.invalidNumber = Number.POSITIVE_INFINITY;
    validConfig.wideArray = Array.from({ length: 6_000 }, (_, index) => index);

    const normalized = normalizeSettings({
      pluginConfigs: JSON.parse(`{
        "__proto__": { "polluted": true },
        "constructor": { "polluted": true },
        "not-an-object": "invalid"
      }`),
    });
    const withValid = normalizeSettings({
      pluginConfigs: {
        ...(normalized.pluginConfigs ?? {}),
        "habit-tracker": validConfig,
      },
    });
    const config = withValid.pluginConfigs?.["habit-tracker"];

    expect(Object.prototype.hasOwnProperty.call(withValid.pluginConfigs, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(withValid.pluginConfigs, "constructor")).toBe(false);
    expect(withValid.pluginConfigs?.["not-an-object"]).toBeUndefined();
    expect(config?.habits).toBe("Read");
    expect(config?.doneByDate).toEqual({ "2026-07-27": ["Read"] });
    expect(Object.prototype.hasOwnProperty.call(config, "__proto__")).toBe(false);
    expect(String(config?.longText)).toHaveLength(10_000);
    expect(config?.invalidNumber).toBeUndefined();
    expect(config?.wideArray).toHaveLength(5_000);
  });

  it("bounds plugin config count and nesting depth", () => {
    let deeplyNested: unknown = "leaf";
    for (let depth = 0; depth < 12; depth += 1) deeplyNested = { child: deeplyNested };
    const pluginConfigs = {
      "deep-plugin": { deeplyNested },
      ...Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`plugin-${index}`, { enabled: true }])),
    };

    const normalized = normalizeSettings({ pluginConfigs });
    expect(Object.keys(normalized.pluginConfigs ?? {})).toHaveLength(100);
    expect(JSON.stringify(normalized.pluginConfigs?.["deep-plugin"])).not.toContain("leaf");
  });

  it("bounds freeform settings and accepts only compact raster avatar data", () => {
    const normalized = normalizeSettings({
      appTitle: ` ${"A".repeat(200)} `,
      displayName: ` ${"N".repeat(100)} `,
      avatarDataUrl: `data:image/jpeg;base64,${"A".repeat(600_000)}`,
      backgroundImagePath: "p".repeat(5_000),
      model: "m".repeat(500),
      baseUrl: `https://example.com/${"u".repeat(3_000)}`,
      hasApiKey: true,
      apiKeyPreview: "legacy-secret-preview",
      collapsedPanels: ["left", "left", ...Array.from({ length: 150 }, (_, index) => `panel-${index}`)],
      collapsedSections: ["today", "today", ...Array.from({ length: 150 }, (_, index) => `section-${index}`)],
    });

    expect(normalized.appTitle).toHaveLength(120);
    expect(normalized.displayName).toHaveLength(64);
    expect(normalized.avatarDataUrl).toBe("");
    expect(normalized.backgroundImagePath).toHaveLength(4_096);
    expect(normalized.model).toBe("deepseek-v4.1-flash");
    expect(normalized.baseUrl).toHaveLength(2_048);
    expect(normalized.hasApiKey).toBe(false);
    expect(normalized.apiKeyPreview).toBe("");
    expect(normalized.collapsedPanels).toHaveLength(100);
    expect(normalized.collapsedSections).toHaveLength(100);
    expect(new Set(normalized.collapsedPanels).size).toBe(normalized.collapsedPanels.length);

    const validAvatar = "data:image/webp;base64,AAAA";
    expect(normalizeSettings({ avatarDataUrl: validAvatar }).avatarDataUrl).toBe(validAvatar);
    expect(normalizeSettings({ avatarDataUrl: "data:image/svg+xml;base64,AAAA" }).avatarDataUrl).toBe("");
  });

  it("defaults surfaceStyle to flat and preserves liquid-glass", () => {
    expect(normalizeSettings({}).surfaceStyle).toBe("flat");
    expect(normalizeSettings({ surfaceStyle: "liquid-glass" }).surfaceStyle).toBe("liquid-glass");
    expect(normalizeSettings({ surfaceStyle: "neon" }).surfaceStyle).toBe("flat");
  });

  it("normalizes taskPaneSide and lightweight toolbarLayout shape", () => {
    expect(normalizeSettings({}).taskPaneSide).toBe("left");
    expect(normalizeSettings({ taskPaneSide: "right" }).taskPaneSide).toBe("right");
    expect(normalizeSettings({ taskPaneSide: "bottom" }).taskPaneSide).toBe("left");

    const normalized = normalizeSettings({
      toolbarLayout: {
        version: 1,
        items: ["builtin:brand", 123, ...Array.from({ length: 90 }, (_, i) => `divider:${i}`)],
        hidden: ["plugin:official:weather", null],
      },
    });
    expect(normalized.toolbarLayout?.version).toBe(1);
    expect(normalized.toolbarLayout?.items).toHaveLength(80);
    expect(normalized.toolbarLayout?.hidden).toEqual(["plugin:official:weather"]);

    expect(normalizeSettings({ toolbarLayout: { version: 2, items: [] } }).toolbarLayout).toBeUndefined();
  });


});

it("preserves optional workspace preferences without inventing cloud values", () => {
  const patch = { taskPaneLayout: { version: 1, sectionOrder: ["reading"] },
    timelineLayout: { version: 1, hiddenControls: ["ai-fab"] }, showIntentFilterBar: false };
  expect(normalizeSettings(patch)).toMatchObject(patch);
  const invalid = normalizeSettings({ taskPaneLayout: null, timelineLayout: { version: 2 }, showIntentFilterBar: "no" });
  expect(invalid.taskPaneLayout).toBeUndefined();
  expect(invalid.timelineLayout).toBeUndefined();
  expect(invalid.showIntentFilterBar).toBe(false);
});

it("keeps valid saved filters and opts in to the date bar only with true", () => {
  const filter = { id: "1", name: "Soon", dateScope: "due7d" };
  expect(normalizeSettings({ savedTaskFilters: [null, filter], showIntentFilterBar: "true" }))
    .toMatchObject({ savedTaskFilters: [filter], showIntentFilterBar: false });
  expect(normalizeSettings({ showIntentFilterBar: true }).showIntentFilterBar).toBe(true);
});
