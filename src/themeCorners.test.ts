import { describe, expect, it } from "vitest";
import { normalizeSettings } from "./defaultSettings";
import { normalizeThemeCorners, selectedThemePreset, themeCorners } from "./themeCorners";
import { defaultExtensionPreferences } from "./extensions/packages";
import type { ExtensionManifest } from "./extensions/model";

const glass: ExtensionManifest = {
  id: "liquid-glass", name: "Liquid Glass", author: "NavoPath", description: "Theme", version: "1.1.0",
  kind: "theme", apiVersion: 1, minAppVersion: "2.0.0", platforms: ["desktop"], styles: "theme.css",
  surfaceEngine: "liquid-glass",
  options: [{ key: "preset", label: "Preset", variable: "--preset", type: "select", default: "paper", choices: [{ label: "Paper", value: "paper" }, { label: "Frost", value: "frost" }] }],
};
const extensions = { ...defaultExtensionPreferences(), activeTheme: "official:liquid-glass", installed: {
  "official:liquid-glass": { key: "official:liquid-glass", sourceId: "official", enabled: true, installedAt: "2026-01-01", sha256: "a".repeat(64), manifest: glass },
} };
describe("theme preset corners", () => {
  it("defaults the standard and Liquid Glass themes to 32 px", () => {
    expect(themeCorners()).toEqual({ id: "flat", max: 64, value: 32 });
    expect(themeCorners(normalizeSettings({}))).toEqual({ id: "flat", max: 64, value: 32 });
    expect(themeCorners(normalizeSettings({ surfaceStyle: "liquid-glass" }))).toEqual({ id: "liquid-glass", max: 80, value: 32 });
  });
  it("defaults installed themes and all their presets to 32 px", () => {
    const key = "community:aqua";
    const manifest: ExtensionManifest = {
      ...glass, id: "aqua", name: "Aqua", surfaceEngine: undefined,
      options: [{ key: "preset", label: "Preset", variable: "--preset", type: "select", default: "paper", choices: [{ label: "Paper", value: "paper" }, { label: "Blue", value: "blue" }] }],
    };
    const installed = { ...extensions.installed, [key]: { ...extensions.installed["official:liquid-glass"], key, sourceId: "community", manifest } };
    const prefs = { ...extensions, activeTheme: key, installed };
    for (const preset of ["paper", "blue"]) {
      const settings = normalizeSettings({ extensions: prefs, extensionConfigs: { [key]: { preset } } });
      expect(themeCorners(settings)).toEqual({ id: `theme/${key}/${preset}`, max: 64, value: 32 });
    }
  });
  it("migrates old 64 px overrides only once and keeps new explicit 64 px choices", () => {
    const old = { flat: 64, "liquid-glass": 64, "theme/official:neumorphic": 64,
      "theme/official:liquid-glass/paper": 64, "theme/official:liquid-glass/frost": 80,
      "theme/community:aqua/blue": 48, "theme/official:retro-98": 0 };
    const migrated = normalizeSettings({ extensions, workspaceCornerRadius: 64, themeCornerRadii: old });
    expect(migrated.themeCornerRadii).toEqual({ ...old, flat: 32, "liquid-glass": 32,
      "theme/official:neumorphic": 32, "theme/official:liquid-glass/paper": 32 });
    expect(migrated.workspaceCornerRadius).toBe(32);
    expect(normalizeSettings(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
    expect(themeCorners(normalizeSettings({ workspaceCornerRadius: 64 })).value).toBe(32);
    const newChoice = normalizeSettings({ ...migrated, themeCornerRadii: old });
    expect(themeCorners(newChoice).value).toBe(64);
    expect(themeCorners(normalizeSettings(JSON.parse(JSON.stringify(newChoice)))).value).toBe(64);
  });
  it("preserves saved custom values other than the legacy 64 px value", () => {
    for (const value of [0, 48]) {
      expect(themeCorners(normalizeSettings({ themeCornerRadii: { flat: value } })).value).toBe(value);
    }
  });
  it("defaults installed Neumorphism to 32 px without touching explicitly saved radii", () => {
    const key = "official:neumorphic";
    const manifest: ExtensionManifest = { ...glass, id: "neumorphic", name: "Neumorphism", options: undefined, surfaceEngine: undefined };
    const installed = { ...extensions.installed, [key]: { ...extensions.installed["official:liquid-glass"], key, manifest } };
    const base = normalizeSettings({ extensions: { ...extensions, installed, activeTheme: key } });
    expect(themeCorners(base)).toEqual({ id: "theme/official:neumorphic", max: 64, value: 32 });
    for (const value of [0, 46, 64]) {
      const configured = normalizeSettings({ ...base, themeCornerRadii: { "theme/official:neumorphic": value } });
      expect(themeCorners(configured).value).toBe(value);
    }
    expect(themeCorners({ ...base, extensions: { ...base.extensions!, activeTheme: null } }).value).toBe(32);
  });
  it("defaults Retro 98 to square corners without rewriting a custom value", () => {
    const key = "official:retro-98";
    const manifest: ExtensionManifest = { ...glass, id: "retro-98", name: "Retro 98", options: undefined, surfaceEngine: undefined };
    const installed = { ...extensions.installed, [key]: { ...extensions.installed["official:liquid-glass"], key, manifest } };
    const base = normalizeSettings({ extensions: { ...extensions, installed, activeTheme: key }, workspaceCornerRadius: 32 });
    expect(themeCorners(base)).toEqual({ id: "theme/official:retro-98", max: 64, value: 0 });
    const customized = normalizeSettings({ ...base, themeCornerRadii: { "theme/official:retro-98": 24 } });
    expect(themeCorners(customized).value).toBe(24);
  });
  it("keeps the saved Paper radius and hides the retired Frost preset", () => {
    const old = normalizeSettings({ extensions, extensionConfigs: { "official:liquid-glass": { preset: "frost", accent: "#123456" } }, themeCornerRadii: { "theme/official:liquid-glass/paper": 80, "theme/official:liquid-glass/frost": 0 } });
    expect(selectedThemePreset(old).options.map(option => option.value)).toEqual(["paper"]);
    expect(selectedThemePreset(old).value).toBe("paper");
    expect(themeCorners(old)).toEqual({ id: "theme/official:liquid-glass/paper", max: 80, value: 80 });
    expect(old.extensionConfigs?.["official:liquid-glass"]).toEqual({ preset: "frost", accent: "#123456" });
  });
  it("preserves legacy Frost or built-in Glass corner settings when Paper has no value", () => {
    const legacy = normalizeSettings({ extensions, extensionConfigs: { "official:liquid-glass": { preset: "frost" } }, themeCornerRadii: { flat: 22, "liquid-glass": 25, "theme/official:liquid-glass/frost": 0 } });
    expect(themeCorners(legacy).value).toBe(0);
    expect(themeCorners({ ...legacy, extensionConfigs: {} }).value).toBe(25);
    const next = normalizeSettings({ ...legacy, themeCornerRadii: { ...legacy.themeCornerRadii, [themeCorners(legacy).id]: 56 } });
    expect(themeCorners(JSON.parse(JSON.stringify(next))).value).toBe(56);
    expect(themeCorners({ ...next, extensions: defaultExtensionPreferences() }).value).toBe(22);
  });
  it("migrates a non-default legacy value only to the old active preset and respects explicit resets", () => {
    expect(normalizeSettings({ extensions, workspaceCornerRadius: 43 }).themeCornerRadii).toEqual({ "theme/official:liquid-glass/paper": 43 });
    expect(normalizeSettings({ workspaceCornerRadius: 32 }).themeCornerRadii).toEqual({});
    expect(normalizeSettings({ workspaceCornerRadius: 43, themeCornerRadii: {} }).themeCornerRadii).toEqual({});
  });
  it("sanitizes radius data", () => {
    expect(normalizeThemeCorners({ flat: -5, "liquid-glass": 999, "theme/a:b/paper": 4.8, "__proto__": 3, foo: 12, "theme/a:b/frost": "12" }))
      .toEqual({ flat: 0, "liquid-glass": 80, "theme/a:b/paper": 5 });
  });
});
