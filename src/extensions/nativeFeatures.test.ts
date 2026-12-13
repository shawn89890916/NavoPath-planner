import { describe, expect, it } from "vitest";
import { getBundledExtension } from "./officialCatalog";
import { defaultExtensionPreferences } from "./packages";
import { aiLauncherPending, nativeFeatureActive, metricsPluginActive } from "./nativeFeatures";
import type { ExtensionSnapshot } from "./types";
describe("native contribution lifecycle", () => {
  it("reserves the AI launcher only during startup for an expected installation", () => {
    const preferences = defaultExtensionPreferences();
    const snapshot = { safeMode: false, preferences } as ExtensionSnapshot;
    const key = "official:navo-ai";
    expect(aiLauncherPending(snapshot, false)).toBe(true);
    expect(aiLauncherPending(snapshot, true)).toBe(false);
    expect(aiLauncherPending({ ...snapshot, safeMode: true }, false)).toBe(false);
    expect(aiLauncherPending(snapshot, false, { ...preferences, removed: { [key]: "2026-12-14" } })).toBe(false);
    expect(aiLauncherPending(snapshot, false, { ...preferences, migratedNativeFeatures: true })).toBe(false);
    const { manifest, sha256 } = getBundledExtension("navo-ai")!;
    for (const enabled of [true, false]) {
      const plugin = { key, sourceId: "official", manifest, sha256, enabled, installedAt: "2026-12-14" };
      const saved = { ...preferences, installed: { [key]: plugin } };
      expect(aiLauncherPending(snapshot, false, saved)).toBe(enabled);
      expect(aiLauncherPending({ ...snapshot, preferences: saved }, false)).toBe(enabled);
    }
  });

  it("requires both an enabled installation and a loaded contribution", () => {
    const snapshot = { safeMode: false, preferences: { installed: { "official:habits": { enabled: true } } }, nativeFeatures: ["habits"] } as unknown as ExtensionSnapshot;
    expect(nativeFeatureActive(snapshot, "habits")).toBe(true);
    expect(nativeFeatureActive({ ...snapshot, safeMode: true }, "habits")).toBe(false);
    expect(nativeFeatureActive({ ...snapshot, nativeFeatures: [] }, "habits")).toBe(false);
    expect(nativeFeatureActive({ ...snapshot, preferences: { ...snapshot.preferences, installed: {} } }, "habits")).toBe(false);
    expect(nativeFeatureActive(snapshot, "engagement")).toBe(false);
  });
});

it("stops Metrics recording when its view is unloaded or safe mode is enabled", () => {
  const snapshot = { safeMode: false, preferences: { installed: { "official:metrics": { enabled: true } } }, views: [{ owner: "official:metrics", nativeMode: "metrics" }] } as unknown as ExtensionSnapshot;
  expect(metricsPluginActive(snapshot)).toBe(true);
  expect(metricsPluginActive({ ...snapshot, views: [] })).toBe(false);
  expect(metricsPluginActive({ ...snapshot, safeMode: true })).toBe(false);
});
