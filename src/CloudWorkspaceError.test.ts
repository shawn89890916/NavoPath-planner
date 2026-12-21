import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyLocalWorkspace } from "./browserFallback";
import { getDefaultSettings, normalizeSettings } from "./defaultSettings";
import {
  hasCustomLocalExtensions,
  mergeDeviceIntoAccount,
  mergeDeviceSettingsIntoCloud,
  prepareDeviceOverwriteData,
  reconcileLocalWorkspaceOnSignIn,
} from "./CloudWorkspaceError";
import { mergeExtensionSettings, normalizeExtensionPreferences } from "./extensions/packages";
import { mergePlannerData } from "./syncMerge";
import type { InstalledExtension } from "./extensions/types";
import type { PlannerApi, PlannerData, Settings } from "./types";

const makePlugin = (id: string, kind: "plugin" | "theme" = "plugin", updatedAt = "2026-12-20T10:00:00.000Z"): InstalledExtension => ({
  key: `official:${id}`,
  sourceId: "official",
  manifest: {
    id,
    kind,
    apiVersion: 1,
    name: id,
    description: `${id} extension`,
    author: "NavoPath",
    version: "1.0.0",
    minAppVersion: "2.0.0",
    platforms: ["desktop", "web"],
    ...(kind === "plugin" ? { main: "main.js" } : { styles: "theme.css" }),
  },
  sha256: "a".repeat(64),
  enabled: true,
  installedAt: updatedAt,
  updatedAt,
});

const makeTask = (id: string, title: string, updatedAt = "2026-12-20T10:00:00.000Z"): PlannerData["tasks"][number] => ({
  id,
  title,
  createdAt: updatedAt,
  updatedAt,
} as PlannerData["tasks"][number]);

function mockLocalStorage(data: PlannerData, settings: Settings) {
  const map = new Map<string, string>([
    ["navopath-local-workspace-data", JSON.stringify(data)],
    ["navopath-local-workspace-settings", JSON.stringify(settings)],
  ]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  });
  return map;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("local-to-cloud reconciliation and plugin preservation", () => {
  it("detects custom local plugins, active themes, and non-empty configs", () => {
    const base = getDefaultSettings();
    expect(hasCustomLocalExtensions(base)).toBe(false);
    expect(hasCustomLocalExtensions({
      ...base,
      extensions: normalizeExtensionPreferences({ installed: { "official:habits": makePlugin("habits") } }),
    })).toBe(false);
    expect(hasCustomLocalExtensions({
      ...base,
      extensions: normalizeExtensionPreferences({ installed: { "official:reading": makePlugin("reading") } }),
    })).toBe(true);
    expect(hasCustomLocalExtensions({
      ...base,
      extensionConfigs: { "official:weather": { city: "Shanghai" } },
    })).toBe(true);
  });

  it("returns none without touching cloud or prompting when local workspace is empty", async () => {
    mockLocalStorage(emptyLocalWorkspace(), getDefaultSettings());
    const choose = vi.fn();
    const saveData = vi.fn();
    const saveSettings = vi.fn();
    const result = await reconcileLocalWorkspaceOnSignIn({
      lang: "zh",
      api: { saveData, saveSettings } as unknown as PlannerApi,
      baseline: {
        auth: { mode: "cloud", user: { id: "u1" }, configured: true },
        data: { ...emptyLocalWorkspace(), tasks: [makeTask("c1", "Cloud")] },
        settings: getDefaultSettings(),
        revision: 1,
      },
      choose,
    });
    expect(result.action).toBe("none");
    expect(choose).not.toHaveBeenCalled();
    expect(saveData).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("auto-overwrites an empty cloud account (even at revision > 0 with tombstones) using local data, settings, and plugins", async () => {
    const localTask = makeTask("l1", "Local task", "2026-12-18T00:00:00.000Z");
    const readingPlugin = makePlugin("reading", "plugin", "2026-12-18T00:00:00.000Z");
    const localTheme = makePlugin("warm-paper", "theme", "2026-12-18T00:00:00.000Z");
    const localData: PlannerData = { ...emptyLocalWorkspace(), tasks: [localTask] };
    const localSettings = normalizeSettings({
      ...getDefaultSettings(),
      language: "zh",
      theme: "dark",
      workspaceGuideStep: "done",
      extensions: normalizeExtensionPreferences({
        installed: { "official:reading": readingPlugin, "official:warm-paper": localTheme },
        activeTheme: "official:warm-paper",
      }),
      extensionConfigs: { "official:reading": { view: "shelf" } },
    });
    mockLocalStorage(localData, localSettings);

    const cloudData: PlannerData = {
      ...emptyLocalWorkspace(),
      sync: { deleted: { "tasks:l1": "2026-12-19T12:00:00.000Z" } },
    };
    const cloudSettings = normalizeSettings({
      ...getDefaultSettings(),
      language: "en",
      workspaceGuideStep: "setup",
      extensions: normalizeExtensionPreferences({
        installed: { "official:habits": makePlugin("habits", "plugin", "2026-12-19T00:00:00.000Z") },
        removed: { "official:reading": "2026-12-19T12:00:00.000Z" },
      }),
    });

    const importLocalExtensions = vi.fn(async () => {});
    const choose = vi.fn();
    let storedData = cloudData;
    let storedSettings = cloudSettings;
    const api = {
      saveData: vi.fn(async (next: PlannerData) => {
        storedData = mergePlannerData(storedData, next);
        return storedData;
      }),
      saveSettings: vi.fn(async (patch: Partial<Settings>) => {
        storedSettings = normalizeSettings(mergeExtensionSettings(storedSettings, patch));
        return storedSettings;
      }),
      getKnownRemoteRevision: () => 2,
    } as unknown as PlannerApi;

    const result = await reconcileLocalWorkspaceOnSignIn({
      lang: "zh",
      api,
      baseline: {
        auth: { mode: "cloud", user: { id: "u1" }, configured: true },
        data: cloudData,
        settings: cloudSettings,
        revision: 1,
      },
      choose,
      importLocalExtensions,
    });

    expect(result.action).toBe("auto-overwrite");
    expect(choose).not.toHaveBeenCalled();
    expect(importLocalExtensions).toHaveBeenCalledWith("u1", expect.objectContaining({
      activeTheme: "official:warm-paper",
    }));
    expect(storedData.tasks.map((task) => task.id)).toEqual(["l1"]);
    expect(storedSettings.language).toBe("zh");
    expect(storedSettings.theme).toBe("dark");
    expect(storedSettings.workspaceGuideStep).toBe("done");
    expect(storedSettings.extensions?.installed["official:reading"]).toBeTruthy();
    expect(storedSettings.extensions?.installed["official:warm-paper"]).toBeTruthy();
    expect(storedSettings.extensions?.installed["official:habits"]).toBeUndefined();
    expect(storedSettings.extensions?.activeTheme).toBe("official:warm-paper");
    expect(storedSettings.extensionConfigs?.["official:reading"]).toEqual({ view: "shelf" });
  });

  it("prompts when both local and cloud have data and supports merge, overwrite, and cloud-only", async () => {
    const localData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("l1", "Local")] };
    const localSettings = normalizeSettings({
      ...getDefaultSettings(),
      theme: "dark",
      extensions: normalizeExtensionPreferences({
        installed: { "official:reading": makePlugin("reading", "plugin", "2026-12-18T00:00:00.000Z") },
      }),
    });
    const storageMap = mockLocalStorage(localData, localSettings);
    const cloudData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("c1", "Cloud")] };
    const cloudSettings = normalizeSettings({
      ...getDefaultSettings(),
      extensions: normalizeExtensionPreferences({
        installed: { "official:weather": makePlugin("weather", "plugin", "2026-12-19T00:00:00.000Z") },
        removed: { "official:reading": "2026-12-19T10:00:00.000Z" },
      }),
    });

    const run = async (decision: string | null) => {
      let data = cloudData;
      let settings = cloudSettings;
      const importLocalExtensions = vi.fn(async () => {});
      const api = {
        saveData: vi.fn(async (next: PlannerData) => { data = mergePlannerData(data, next); return data; }),
        saveSettings: vi.fn(async (patch: Partial<Settings>) => { settings = normalizeSettings(mergeExtensionSettings(settings, patch)); return settings; }),
        getKnownRemoteRevision: () => 3,
      } as unknown as PlannerApi;
      const choose = vi.fn(async () => decision);
      const res = await reconcileLocalWorkspaceOnSignIn({
        lang: "zh",
        api,
        baseline: {
          auth: { mode: "cloud", user: { id: "u1" }, configured: true },
          data: cloudData,
          settings: cloudSettings,
          revision: 2,
        },
        choose,
        importLocalExtensions,
      });
      return { res, data, settings, choose, importLocalExtensions, api };
    };

    const merged = await run("merge");
    expect(merged.res.action).toBe("merge");
    expect(merged.choose).toHaveBeenCalledOnce();
    expect(merged.data.tasks.map((t) => t.id).sort()).toEqual(["c1", "l1"]);
    expect(merged.settings.theme).toBe("dark");
    expect(merged.settings.extensions?.installed["official:reading"]).toBeTruthy();
    expect(merged.settings.extensions?.installed["official:weather"]).toBeTruthy();
    expect(merged.importLocalExtensions).toHaveBeenCalledOnce();

    const overwritten = await run("overwrite");
    expect(overwritten.res.action).toBe("overwrite");
    expect(overwritten.data.tasks.map((t) => t.id)).toEqual(["l1"]);
    expect(overwritten.settings.extensions?.installed["official:reading"]).toBeTruthy();
    expect(overwritten.settings.extensions?.installed["official:weather"]).toBeUndefined();

    const cloudOnly = await run("cloud");
    expect(cloudOnly.res.action).toBe("cloud-only");
    expect(cloudOnly.api.saveData).not.toHaveBeenCalled();
    expect(cloudOnly.data.tasks.map((t) => t.id)).toEqual(["c1"]);
    expect(JSON.parse(storageMap.get("navopath-local-workspace-data")!).tasks.map((t: { id: string }) => t.id)).toEqual(["l1"]);
  });

  it("tombstones cloud-only items on overwrite and preserves cloud device-only settings", () => {
    const cloudData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("c1", "Cloud", "2026-12-20T12:00:00.000Z")] };
    const localData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("l1", "Local", "2026-12-18T12:00:00.000Z")] };
    const payload = prepareDeviceOverwriteData(cloudData, localData, "2026-12-21T00:00:00.000Z");
    const merged = mergePlannerData(cloudData, payload);
    expect(merged.tasks.map((t) => t.id)).toEqual(["l1"]);

    const cloudSettings = normalizeSettings({ ...getDefaultSettings(), acceptBetaUpdates: true, lastSyncedAt: "2026-12-20T00:00:00.000Z" });
    const localSettings = normalizeSettings({ ...getDefaultSettings(), acceptBetaUpdates: false, language: "zh" });
    const nextSettings = mergeDeviceSettingsIntoCloud(cloudSettings, localSettings, "overwrite", { hasContent: true, now: "2026-12-21T00:00:00.000Z" });
    expect(nextSettings.acceptBetaUpdates).toBe(true);
    expect(nextSettings.lastSyncedAt).toBe("2026-12-20T00:00:00.000Z");
    expect(nextSettings.language).toBe("zh");
    expect(nextSettings.workspaceGuideStep).toBe("done");
  });

  it("merges local settings and plugins during manual mergeDeviceIntoAccount", async () => {
    const localData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("l1", "Local")] };
    const localSettings = normalizeSettings({
      ...getDefaultSettings(),
      extensions: normalizeExtensionPreferences({
        installed: { "official:reading": makePlugin("reading") },
      }),
      extensionConfigs: { "official:reading": { sort: "recent" } },
    });
    mockLocalStorage(localData, localSettings);

    let savedData: PlannerData = { ...emptyLocalWorkspace(), tasks: [makeTask("c1", "Cloud")] };
    let savedSettings: Settings = getDefaultSettings();
    const importLocalExtensions = vi.fn(async () => {});
    const notify = vi.fn();

    await mergeDeviceIntoAccount({
      lang: "zh",
      getAccount: () => "u1",
      getData: () => savedData,
      getSettings: () => savedSettings,
      confirm: async () => true,
      flush: async () => {},
      flushSettings: async () => {},
      save: async (next) => { savedData = next; },
      saveSettings: async (next) => { savedSettings = next; },
      importLocalExtensions,
      notify,
    });

    expect(importLocalExtensions).toHaveBeenCalledWith("u1", expect.objectContaining({
      installed: expect.objectContaining({ "official:reading": expect.anything() }),
    }));
    expect(savedData.tasks.map((t) => t.id).sort()).toEqual(["c1", "l1"]);
    expect(savedSettings.extensions?.installed["official:reading"]).toBeTruthy();
    expect(savedSettings.extensionConfigs?.["official:reading"]).toEqual({ sort: "recent" });
    expect(savedSettings.workspaceGuideStep).toBe("done");
    expect(notify).toHaveBeenCalledOnce();
  });
});
