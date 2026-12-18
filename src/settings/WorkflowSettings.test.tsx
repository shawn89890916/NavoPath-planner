import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { getDefaultSettings, normalizeSettings } from "../defaultSettings";
import { defaultExtensionPreferences } from "../extensions/packages";
import manifest from "../../community-plugins/engagement/manifest.json";
import { resolveEngagementPreference } from "../metrics/engagementPreference";
import { normalizeSettingsTarget, SETTINGS_SEARCH_ENTRIES } from "../settingsNavigation";
import { parseBootstrapCache, resolveBootstrap } from "../syncBootstrap";
import { WorkflowSettings } from "./WorkflowSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OFFICIAL = "official:engagement";
const OLD = "2026-12-15T01:00:00Z";
const NOW = "2026-12-17T01:00:00Z";
const installed = (enabled: boolean) => ({
  key: OFFICIAL, sourceId: "official", manifest, sha256: "a".repeat(64), enabled,
  installedAt: OLD, updatedAt: OLD,
});
const preferences = (state: "enabled" | "disabled" | "removed" | "reinstalled") => ({
  ...defaultExtensionPreferences(),
  installed: { [OFFICIAL]: state === "reinstalled" ? { ...installed(true), updatedAt: NOW } : installed(state !== "disabled") },
  removed: state === "removed" ? { [OFFICIAL]: NOW } : state === "reinstalled" ? { [OFFICIAL]: OLD } : {},
});

it("shows a searchable built-in switch without a plugin and saves only the account preference", () => {
  const onSave = vi.fn();
  const settings = getDefaultSettings();
  const props = { lang: "zh" as const, settings, onSave, extensionSnapshot: { views: [], preferences: defaultExtensionPreferences(), catalog: [], updates: {}, status: {}, busy: false,
      error: "", safeMode: false, settingsPages: [], launcherStatus: {} },
    pluginDestinations: [], navigateSettings: vi.fn() } as Parameters<typeof WorkflowSettings>[0];
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<WorkflowSettings {...props} />); });
  const toggle = () => tree.root.findByProps({ role: "switch", "aria-label": "投入度" });
  expect(toggle().props["aria-checked"]).toBe(false);
  act(() => toggle().props.onClick());
  expect(onSave).toHaveBeenLastCalledWith({ coreEngagementEnabled: true });
  act(() => tree.update(<WorkflowSettings {...props} settings={normalizeSettings({ coreEngagementEnabled: true })} />));
  expect(toggle().props["aria-checked"]).toBe(true);
  act(() => toggle().props.onClick());
  expect(onSave).toHaveBeenLastCalledWith({ coreEngagementEnabled: false });
  act(() => tree.unmount());

  expect(normalizeSettingsTarget({ category: "plugins", anchor: "engagement" })).toEqual({ category: "workflow", anchor: "engagement" });
  expect(SETTINGS_SEARCH_ENTRIES.find(e => e.id === "engagement")?.target).toEqual({ category: "workflow", anchor: "engagement" });
});

it("roundtrips existing enabled, explicitly disabled, removed, and reinstalled legacy preferences", () => {
  const open = (raw: unknown) => {
    const settings = normalizeSettings(JSON.parse(JSON.stringify(raw)));
    return resolveEngagementPreference(settings);
  };
  expect(open({})).toBe(false);
  expect(open({ coreEngagementEnabled: "true" })).toBe(false);
  expect(open({ featureEngagementEnabled: true })).toBe(true);
  expect(open({ extensions: preferences("enabled") })).toBe(true);
  expect(open({ featureEngagementEnabled: true, extensions: preferences("disabled") })).toBe(false);
  expect(open({ featureEngagementEnabled: true, extensions: preferences("removed") })).toBe(false);
  expect(open({ extensions: preferences("reinstalled") })).toBe(true);
  expect(open({ extensions: preferences("enabled"), coreEngagementEnabled: false })).toBe(false);
  expect(open({ extensions: preferences("removed"), coreEngagementEnabled: true })).toBe(true);
});

it("keeps explicit offline changes and saved ratings; fresh account state stays off", () => {
  const local = parseBootstrapCache(JSON.stringify({ settings: { coreEngagementEnabled: false, extensions: preferences("enabled") },
    settingsDirty: true, data: { tasks: [{ id: "t", title: "Rated", engagement: 80, completed: true }], projects: [] } }))!;
  const offline = resolveBootstrap(local, null, null);
  const fresh = resolveBootstrap(null, null, getDefaultSettings());
  const reconnected = resolveBootstrap(local, local.data, normalizeSettings({ extensions: preferences("enabled") }));
  expect(offline.settings?.coreEngagementEnabled).toBe(false);
  expect(offline.data?.tasks[0].engagement).toBe(80);
  expect(fresh.settings?.coreEngagementEnabled).toBeUndefined();
  expect(reconnected.replaySettings).toBe(true);
  expect(reconnected.settings?.coreEngagementEnabled).toBe(false);
});
