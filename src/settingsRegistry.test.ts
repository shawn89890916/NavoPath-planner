import { describe, expect, it } from "vitest";
import { getDefaultSettings } from "./defaultSettings";
import { getModifiedPreferences, resetRegisteredPreferences, SETTINGS_REGISTRY, recordPreferenceUndo, canUndoPreference, registeredPreferenceValue } from "./settingsRegistry";

describe("settings registry", () => {
  it("does not report canonical defaults as modified", () => {
    expect(getModifiedPreferences(getDefaultSettings())).toEqual([]);
  });
  it("detects modified preferences and resets only the selected keys", () => {
    const settings = { ...getDefaultSettings(), themeCornerRadii: { flat: 48 }, scheduleBufferMinutes: 15, apiKeyPreview: "private", displayName: "Test" };
    const modified = getModifiedPreferences(settings);
    expect(modified.map(pref => pref.search.id).sort()).toEqual(["corner-radius", "schedule-buffer"]);
    expect(resetRegisteredPreferences(modified)).toEqual({ themeCornerRadii: {}, scheduleBufferMinutes: 5 });
    expect(resetRegisteredPreferences(modified.filter(pref => pref.search.id === "corner-radius"))).toEqual({ themeCornerRadii: {} });
  });
  it("preserves system mode as a deliberate customization and resets both theme fields", () => {
    const modified = getModifiedPreferences({ ...getDefaultSettings(), baseMode: "system", theme: "dark" });
    expect(modified.map(pref => pref.search.id)).toEqual(["theme"]);
    expect(resetRegisteredPreferences(modified)).toEqual({ baseMode: "light", theme: "light" });
  });
  it("coalesces continuous preference changes and refuses stale or sensitive undo", () => {
    const settings = getDefaultSettings();
    const a = recordPreferenceUndo([], settings, { themeCornerRadii: { flat: 24 } }, 1000);
    const b = recordPreferenceUndo(a, { ...settings, themeCornerRadii: { flat: 24 } }, { themeCornerRadii: { flat: 18 } }, 1200);
    expect(b).toHaveLength(1);
    expect(b[0].before).toEqual({ themeCornerRadii: {} });
    expect(canUndoPreference(b[0], { ...settings, themeCornerRadii: { flat: 18 } })).toBe(true);
    expect(canUndoPreference(b[0], settings)).toBe(false);
    expect(recordPreferenceUndo(b, settings, { apiKeyPreview: "secret" }, 1300)).toEqual(b);
    expect(registeredPreferenceValue(SETTINGS_REGISTRY.find(p => p.search.id === "corner-radius")!, settings, "en")).toBe("32 px");
  });
  it("resets only registered assistant choices, even with extra fields in a descriptor", () => {
    const defaults = getDefaultSettings();
    const prefs = getModifiedPreferences({ ...defaults, proactiveAssistantGapThresholdMinutes: 90, aiBriefsEnabled: false });
    expect(prefs.map(p => p.search.id)).toEqual(["ai-briefs", "ai-gap-threshold"]);
    const forged = prefs.map(p => ({ ...p, defaultPatch: { displayName: "ignored" } }));
    expect(resetRegisteredPreferences(forged)).toEqual({ aiBriefsEnabled: true, proactiveAssistantGapThresholdMinutes: 60 });
  });
  it("excludes device controls, secrets and operational fields", () => {
    const all = resetRegisteredPreferences(SETTINGS_REGISTRY);
    for (const key of ["acceptBetaUpdates", "hasApiKey", "apiKeyPreview", "extensionConfigs", "extensionMcpAccess", "lastSyncedAt", "widgetAlwaysOnTop", "displayName", "proactiveAssistantIntroSeen", "proactiveAssistantLocation", "widgetTimerPreferences", "model", "baseUrl"]) {
      expect(all).not.toHaveProperty(key);
    }
  });
});
