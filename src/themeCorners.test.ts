import { describe, expect, it } from "vitest";
import { normalizeSettings } from "./defaultSettings";
import { normalizeThemeCorners, themeCorners } from "./themeCorners";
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
  it("defaults Liquid Glass to 32 px without reducing its 80 px range", () => {
    expect(themeCorners(normalizeSettings({}))).toEqual({ id: "flat", max: 64, value: 64 });
    expect(themeCorners(normalizeSettings({ surfaceStyle: "liquid-glass" }))).toEqual({ id: "liquid-glass", max: 80, value: 32 });
  });
  it("keeps 80 px and 0 px when explicitly saved", () => {
    const base = normalizeSettings({ extensions, themeCornerRadii: { "theme/official:liquid-glass/paper": 80, "theme/official:liquid-glass/frost": 0 } });
    expect(themeCorners(base).value).toBe(80);
    expect(themeCorners({ ...base, extensionConfigs: { "official:liquid-glass": { preset: "frost" } } }).value).toBe(0);
  });
  it("preserves different values for defaults and the installed Paper and Frost presets across reload", () => {
    const a = normalizeSettings({ extensions, themeCornerRadii: { flat: 22, "theme/official:liquid-glass/paper": 38 } });
    expect(themeCorners(a).value).toBe(38);
    const b = normalizeSettings(JSON.parse(JSON.stringify(a)));
    const frost = { ...b, extensionConfigs: { "official:liquid-glass": { preset: "frost" } } };
    expect(themeCorners(frost).value).toBe(32);
    const updated = normalizeSettings({ ...frost, themeCornerRadii: { ...b.themeCornerRadii, [themeCorners(frost).id]: 56 } });
    expect(themeCorners(updated).value).toBe(56);
    expect(themeCorners({ ...updated, extensionConfigs: {} }).value).toBe(38);
    expect(themeCorners({ ...updated, extensions: defaultExtensionPreferences() }).value).toBe(22);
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
