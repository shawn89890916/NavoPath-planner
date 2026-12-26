import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ load: vi.fn(), loadV2: vi.fn(), put: vi.fn(), get: vi.fn(), setValue: vi.fn(), getValue: vi.fn(), removeValue: vi.fn(), theme: vi.fn() }));
vi.mock("./runtime", async importOriginal => ({ ...(await importOriginal<typeof import("./runtime")>()), emitPluginEvent: vi.fn(), subscribePluginEvent: () => () => {}, loadPlugin: mocks.load }));
vi.mock("./runtimeV2Host", () => ({ loadV2Preview: mocks.loadV2 }));
vi.mock("./theme", () => ({ applyExtensionTheme: mocks.theme }));
vi.mock("./transport", () => ({ fetchExtensionBytes: vi.fn(() => Promise.reject(new Error("offline"))), getPrivatePackage: mocks.get, putPrivatePackage: mocks.put, getExtensionValue: mocks.getValue, setExtensionValue: mocks.setValue, removeExtensionValue: mocks.removeValue, subscribeExtensionValues: () => () => {} }));
import { ExtensionService } from "./serviceCore";
import { defaultExtensionPreferences, sha256 } from "./packages";
import { getBundledExtension, officialCatalog } from "./officialCatalog";
import type { CatalogEntry, ExtensionHost, InstalledExtension } from "./types";
import { cacheDelete, cacheEntries, cachePut } from "./cache";

const bundledDirectory = new URL("../../public/extensions/packages/", import.meta.url);
const weatherPackageText = readFileSync(new URL("weather.navopackage.json", bundledDirectory), "utf8");
const weatherPackageBytes = new TextEncoder().encode(weatherPackageText);
async function fetchBundled(url: string) {
  const packageFile = /^\/extensions\/packages\/([a-z-]+\.navopackage\.json)$/.exec(url)?.[1];
  if (!packageFile) throw new Error("offline");
  return new Response(new Uint8Array(readFileSync(new URL(packageFile, bundledDirectory))));
}

function fixture(account = "preview", extensions = defaultExtensionPreferences()) {
  let settings: any = { language: "en", featureTemplatesEnabled: false, extensions: { ...extensions, autoCheckUpdates: false, migratedLegacy: true, migratedPlanningViews: extensions.migratedPlanningViews ?? true, migratedShelfViews: extensions.migratedShelfViews ?? true, migratedNativeFeatures: extensions.migratedNativeFeatures ?? true, migratedDesktopWidget: extensions.migratedDesktopWidget ?? true, migratedCloudDriveSync: extensions.migratedCloudDriveSync ?? true }, extensionConfigs: {} };
  let data: any = { tasks: [], projects: [], events: [] };
  const host: ExtensionHost = { getData: () => data, saveData: async next => { data = next; }, getSettings: () => settings, saveSettings: async patch => { settings = { ...settings, ...patch }; }, getAccountId: () => account === "preview" ? null : account, toast: vi.fn(), internal: {} };
  return { host, settings: () => settings };
}
let current: ExtensionService;
beforeEach(() => {
  vi.clearAllMocks();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
  vi.stubGlobal("window", new EventTarget()); vi.stubGlobal("location", new URL("https://navopath.test/app")); vi.stubGlobal("navigator", { onLine: false });
  vi.stubGlobal("fetch", vi.fn(fetchBundled));
  mocks.load.mockImplementation(async () => ({ dispose: vi.fn(), configChanged: vi.fn(), context: {} }));
  mocks.loadV2.mockImplementation(async () => ({ dispose: vi.fn(), configChanged: vi.fn() }));
  mocks.get.mockResolvedValue(null); mocks.put.mockResolvedValue(undefined); mocks.theme.mockReturnValue(vi.fn()); mocks.getValue.mockResolvedValue(null);
  current = new ExtensionService();
});
afterEach(async () => { await current.configure(null); vi.unstubAllGlobals(); });

it("keeps active timer callbacks safe while workspace settings are cleared", async () => {
  const key = "imported:weather";
  const { host } = fixture();
  await host.saveSettings({ extensionConfigs: { [key]: { city: "Shanghai" } } });
  let timerCallbacks: Pick<import("./runtime").RuntimeBridge, "config" | "canSettleTimer"> | undefined;
  mocks.load.mockImplementation(async (pkg, bridge) => {
    if (pkg.manifest.id === "weather" && bridge.key === key) timerCallbacks = bridge;
    return { dispose: vi.fn(), configChanged: vi.fn() };
  });
  await current.configure(host);
  await current.importFile(new File([weatherPackageText], "weather.navopackage.json"));
  await current.toggle(key, true);

  const callbacks = timerCallbacks!;
  expect(callbacks.config()).toEqual({ city: "Shanghai" });
  expect(callbacks.canSettleTimer?.()).toBe(true);

  // The live ref is cleared before React can detach the old plugin host.
  const settings = vi.spyOn(host, "getSettings").mockReturnValue(null!);
  expect(callbacks.config()).toEqual({});
  expect(callbacks.canSettleTimer?.()).toBe(false);
  await expect(current.saveConfig(key, { city: "Do not save" })).rejects.toThrow("Open a workspace first");

  settings.mockRestore();
  expect(callbacks.config()).toEqual({ city: "Shanghai" });
  expect(callbacks.canSettleTimer?.()).toBe(true);
});

it("scopes launcher commands to their owning active plugin and invalidates old menu actions", async () => {
  const key = "imported:weather";
  const run = vi.fn();
  const hidden = vi.fn();
  mocks.load.mockImplementation(async (pkg, bridge) => {
    if (pkg.manifest.id !== "weather" || bridge.key !== key) return { dispose: vi.fn() };
    const off = bridge.addCommand(key + ":refresh", "Refresh forecast", run, undefined, { launcherMenu: true });
    const offHidden = bridge.addCommand(key + ":hidden", "Hidden", hidden);
    return { dispose: () => { off(); offHidden(); }, configChanged: vi.fn() };
  });
  await current.configure(fixture().host);
  await current.importFile(new File([weatherPackageText], "weather.navopackage.json"));
  await current.toggle(key, true);
  const options = current.getLauncherCommands(key);
  expect(options.map(option => option.name)).toEqual(["Refresh forecast"]);
  expect(current.getLauncherCommands("official:weather")).toEqual([]);
  await options[0].run();
  expect(run).toHaveBeenCalledTimes(1);
  await current.toggle(key, false);
  expect(current.getLauncherCommands(key)).toEqual([]);
  await current.toggle(key, true);
  await options[0].run();
  expect(run).toHaveBeenCalledTimes(1);
  expect(hidden).not.toHaveBeenCalled();
});

describe("official plugin update recovery", () => {
  // These tests create packages under the shared preview account. Clear the
  // test-only in-memory cache so the subsequent clean-install test starts cold.
  afterEach(async () => {
    await current.configure(null);
    for (const [key] of await cacheEntries("account:preview:")) await cacheDelete(key);
  });
  it("discovers an update through the website when a verified official sync plugin was imported and keeps its original key", async () => {
    const bundled = getBundledExtension("super-productivity-sync")!;
    const old = { ...bundled, manifest: { ...bundled.manifest, version: "1.0.0" }, sha256: "1f7a4ca92bd42f9f053c9f2a96307757c43390364dfee78201fd5114c96977e6" };
    const key = "imported:super-productivity-sync";
    const pkg = JSON.parse(readFileSync(new URL("super-productivity-sync.navopackage.json", bundledDirectory), "utf8"));
    pkg.manifest.version = "1.0.2";
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const entry = { ...old, manifest: pkg.manifest, sha256: await sha256(bytes), downloadUrl: "https://navopath.com/extensions/packages/super-productivity-sync.navopackage.json" };
    const f = fixture("preview", { ...defaultExtensionPreferences(), installed: { [key]: { ...old, key, sourceId: "imported", enabled: false, installedAt: "2026-11-24T00:00:00Z" } } });
    await current.configure(f.host);
    await f.host.saveSettings({ extensionConfigs: { [key]: { preserved: true } } });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://navopath.com/extensions/catalog.json?")) return new Response(JSON.stringify({ version: 1, packages: [entry] }));
      if (url.startsWith("https://navopath.com/extensions/packages/")) return new Response(bytes);
      throw new Error("GitHub Raw unavailable");
    }));
    await current.checkUpdates();
    expect(current.getSnapshot().updates[key]?.manifest.version).toBe("1.0.2");
    await current.update(key);
    const installed = current.getSnapshot().preferences.installed;
    expect(installed[key].manifest.version).toBe("1.0.2");
    expect(installed[key].enabled).toBe(false);
    expect(installed["official:super-productivity-sync"]).toBeUndefined();
    expect(f.settings().extensionConfigs[key]).toEqual({ preserved: true });
  });
  it("does not adopt a modified imported package solely on its manifest identity", async () => {
    const bundled = getBundledExtension("super-productivity-sync")!;
    const old = { ...bundled, manifest: { ...bundled.manifest, version: "1.0.0" }, sha256: "1f7a4ca92bd42f9f053c9f2a96307757c43390364dfee78201fd5114c96977e6" };
    const key = "imported:super-productivity-sync";
    const f = fixture("preview", { ...defaultExtensionPreferences(), installed: { [key]: { ...old, key, sourceId: "imported", sha256: "a".repeat(64), enabled: false, installedAt: "2026-11-24T00:00:00Z" } } });
    await current.configure(f.host);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: 1, packages: [{ ...old, manifest: { ...old.manifest, version: "1.0.2" } }] }))));
    await current.checkUpdates();
    expect(current.getSnapshot().updates[key]).toBeUndefined();
  });
  it("prefers a newer bundled course package over an older online catalog entry", async () => {
    await current.configure(fixture().host);
    const bundled = getBundledExtension("class-timetable")!;
    const staleEntry = {
      ...bundled,
      manifest: { ...bundled.manifest, version: "0.0.1" },
      downloadUrl: "https://example.com/old-class-timetable.navopackage.json",
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ version: 1, packages: [staleEntry] })));
    await current.refreshCatalog();
    const course = current.getSnapshot().catalog.find(entry => entry.manifest.id === "class-timetable");
    expect(course?.manifest.version).toBe(bundled.manifest.version);
    expect(course?.downloadUrl).toBe(bundled.downloadUrl);
  });

  it("shows an available Class Timetable update on market refresh without auto-installing", async () => {
    const bundled = getBundledExtension("class-timetable")!;
    const key = "official:class-timetable";
    const installed = { ...bundled, key, enabled: false, installedAt: "2026-11-24T00:00:00Z",
      sha256: "a".repeat(64), manifest: { ...bundled.manifest, version: "1.0.4" } };
    const f = fixture("catalog-market", { ...defaultExtensionPreferences(), installed: { [key]: installed }, autoUpdate: true });
    await current.configure(f.host);
    const fetchCatalog = vi.fn(async () => Response.json({ version: 1, packages: [bundled] }));
    vi.stubGlobal("fetch", fetchCatalog);
    const freshVersions: (string | undefined)[] = [];
    const unsubscribe = current.subscribe(() => {
      const snapshot = current.getSnapshot();
      if (snapshot.catalogStatus === "fresh") freshVersions.push(snapshot.updates[key]?.manifest.version);
    });

    await current.refreshCatalog();
    unsubscribe();

    expect(freshVersions.length).toBeGreaterThan(0);
    expect(freshVersions.every(version => version === bundled.manifest.version)).toBe(true);
    expect(current.getSnapshot().preferences.installed[key].manifest.version).toBe("1.0.4");
    expect(fetchCatalog).toHaveBeenCalledOnce();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/") ? fetchBundled(url)
      : Response.json({ version: 1, packages: [bundled] })));

    const classes = [{ id: "old-course", fixedCourse: true }] as ReturnType<typeof f.host.getData>["events"];
    await f.host.saveData({ ...f.host.getData(), events: classes });
    await f.host.saveSettings({ extensionConfigs: { [key]: { overlapTaskOpacity: 90 } } });
    await current.setPreference({ autoUpdate: false });
    await current.checkUpdates();
    expect(current.getSnapshot().preferences.installed[key].manifest.version).toBe("1.0.4");
    await current.update(key);
    expect(current.getSnapshot().preferences.installed[key].manifest.version).toBe(bundled.manifest.version);
    expect(current.getSnapshot().updates[key]).toBeUndefined();
    expect(f.host.getData().events).toEqual(classes);
    expect(f.settings().extensionConfigs[key]).toEqual({ overlapTaskOpacity: 90 });
  });
  it("keeps only previously validated results after a malformed online response", async () => {
    const bundled = getBundledExtension("class-timetable")!;
    const key = "official:class-timetable";
    const installed = { ...bundled, key, enabled: false, installedAt: "2026-11-24T00:00:00Z",
      sha256: "a".repeat(64), manifest: { ...bundled.manifest, version: "1.0.4" } };
    await current.configure(fixture("catalog-malformed", { ...defaultExtensionPreferences(), installed: { [key]: installed } }).host);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ version: 1, packages: [bundled] })));
    await current.checkUpdates();
    const previous = current.getSnapshot();
    expect(previous.catalogStatus).toBe("fresh");
    expect(previous.updates[key]?.manifest.version).toBe(bundled.manifest.version);

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ version: 1, packages: [{ ...bundled, sha256: "bad" }] })));
    await current.checkUpdates();

    const failed = current.getSnapshot();
    expect(failed).toMatchObject({ catalogStatus: "error", catalog: previous.catalog, updates: previous.updates,
      catalogLastSuccessAt: previous.catalogLastSuccessAt });
    expect(failed.error).toContain("Catalog requires SHA-256 hashes");
  });

  it("reports the offline catalog instead of claiming a successful online check", async () => {
    await current.configure(fixture().host);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await current.checkUpdates();
    expect(current.getSnapshot()).toMatchObject({
      catalogStatus: "offline",
      catalogLastAttemptAt: expect.any(String),
      catalogLastSuccessAt: undefined,
      updates: {},
    });
    expect(current.getSnapshot().error).toContain("Online plugin catalog unavailable");
  });

  it("reports a partial catalog when one source is online and the official catalog falls back offline", async () => {
    const defaults = defaultExtensionPreferences();
    const preferences = {
      ...defaults,
      sources: [...defaults.sources, { id: "test-source", name: "Test source", url: "https://example.com/catalog.json" }],
    };
    await current.configure(fixture("partial-catalog", preferences).host);
    const weather = getBundledExtension("weather")!;
    const remoteEntry = { ...weather, manifest: { ...weather.manifest, version: "9.0.0" } };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://example.com/catalog.json")) {
        return Response.json({ version: 1, packages: [remoteEntry] });
      }
      throw new Error("offline");
    }));

    await current.refreshCatalog();

    expect(current.getSnapshot()).toMatchObject({
      catalogStatus: "partial",
      catalogLastSuccessAt: undefined,
    });
    expect(current.getSnapshot().catalog.some(entry => entry.manifest.version === "9.0.0")).toBe(true);
    expect(current.getSnapshot().error).toContain("Online plugin catalog unavailable");
  });

  it("labels the GitHub backup as potentially stale, then propagates the live website update on a manual recheck", async () => {
    const weather = getBundledExtension("weather")!;
    const key = "official:weather";
    const f = fixture("stale-backup", { ...defaultExtensionPreferences(), installed: { [key]: { ...weather, key, enabled: false, installedAt: "2026-12-01T00:00:00Z" } } });
    let pagesOnline = false;
    const newer = { ...weather, manifest: { ...weather.manifest, version: "1.1.0" } };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://navopath.com/extensions/catalog.json?_nvp=")) {
        if (!pagesOnline) throw new Error("website temporarily unavailable");
        return Response.json({ version: 1, packages: [newer] });
      }
      if (url.startsWith("https://raw.githubusercontent.com/") && url.includes("catalog.json")) return Response.json({ version: 1, packages: [weather] });
      throw new Error("unexpected network access");
    }));
    await current.configure(f.host);
    await current.checkUpdates();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "partial", catalogLastSuccessAt: undefined, updates: {} });
    expect(current.getSnapshot().error).toContain("backup catalog may be older");
    pagesOnline = true;
    await current.checkUpdates();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "fresh", catalogLastSuccessAt: expect.any(String) });
    expect(current.getSnapshot().updates[key]?.manifest.version).toBe("1.1.0");
  });

  it("preserves the last successful catalog and timestamp when every online source is unavailable", async () => {
    const defaults = defaultExtensionPreferences();
    const preferences = {
      ...defaults,
      sources: [...defaults.sources, { id: "test-source", name: "Test source", url: "https://example.com/catalog.json" }],
    };
    const f = fixture("catalog-recovery", preferences);
    await current.configure(f.host);
    const weather = getBundledExtension("weather")!;
    const remoteEntry = { ...weather, manifest: { ...weather.manifest, version: "9.0.0" } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ version: 1, packages: [remoteEntry] })));
    await current.refreshCatalog();
    const previousCatalog = current.getSnapshot().catalog;
    const previousSuccessAt = current.getSnapshot().catalogLastSuccessAt;
    expect(current.getSnapshot().catalogStatus).toBe("fresh");
    expect(previousCatalog.some(entry => entry.manifest.version === "9.0.0")).toBe(true);
    expect(previousSuccessAt).toBeTruthy();

    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await current.checkUpdates();
    expect(current.getSnapshot()).toMatchObject({
      catalogStatus: "offline",
      catalog: previousCatalog,
      catalogLastSuccessAt: previousSuccessAt,
      catalogLastAttemptAt: expect.any(String),
    });
    expect(current.getSnapshot().error).toContain("Test source: offline");
  });
});

describe("batch extension updates", () => {
  afterEach(async () => { await current.configure(null); for (const [key] of await cacheEntries("account:batch-update-test:")) await cacheDelete(key); });
  it("serializes updates, continues after a failed package and retries only failures", async () => {
    const ids = ["weather", "metrics", "kanban"];
    const entries = ids.map(id => getBundledExtension(id)!);
    const f = fixture("batch-update-test", { ...defaultExtensionPreferences(), installed: Object.fromEntries(entries.map(entry => [`official:${entry.manifest.id}`, { ...entry, key: `official:${entry.manifest.id}`, manifest: { ...entry.manifest, version: "0.0.1" }, enabled: false, installedAt: "2026-11-24T00:00:00Z" }])) });
    await current.configure(f.host);
    const before = Object.fromEntries(ids.map(id => [id, current.getSnapshot().preferences.installed[`official:${id}`].enabled]));
    const updatedEntries = await Promise.all(entries.map(async entry => {
      const pkg = JSON.parse(readFileSync(new URL(entry.manifest.id + ".navopackage.json", bundledDirectory), "utf8"));
      pkg.manifest.version = "9.0.0";
      const bytes = new TextEncoder().encode(JSON.stringify(pkg));
      return { entry: { ...entry, manifest: pkg.manifest, sha256: await sha256(bytes) }, bytes };
    }));
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("catalog.json")) return new Response(JSON.stringify({ version: 1, packages: updatedEntries.map(x => x.entry) }));
      const target = updatedEntries.find(x => url.includes(x.entry.manifest.id + ".navopackage.json"));
      if (!target || (fail && target.entry.manifest.id === "metrics")) throw new Error("unavailable");
      return new Response(target.bytes);
    }));
    await current.checkUpdates();
    const batch = current.updateAll("plugin");
    expect(current.updateAll("plugin")).toBe(batch);
    await batch;
    expect(current.getSnapshot().updateBatch).toMatchObject({ total: 3, processed: 3, updated: 2, running: false, failures: [{ key: "official:metrics" }] });
    expect(Object.keys(current.getSnapshot().updates)).toEqual(["official:metrics"]);
    fail = false;
    await current.updateAll("plugin", true);
    expect(current.getSnapshot().updateBatch).toMatchObject({ total: 1, updated: 1, failures: [], running: false });
    expect(current.getSnapshot().updates).toEqual({});
    expect(Object.fromEntries(ids.map(id => [id, current.getSnapshot().preferences.installed[`official:${id}`].enabled]))).toEqual(before);
  });
});

describe("extension installation and account reconciliation", () => {
  it("preinstalls only the core-recommended Metrics view on a clean installation", async () => {
    const f = fixture("preview", { ...defaultExtensionPreferences(), migratedPlanningViews: false, migratedShelfViews: false });
    await current.configure(f.host);
    const installed = current.getSnapshot().preferences.installed;
    expect(Object.keys(installed).sort()).toEqual(["official:metrics"]);
    expect(Object.values(installed).every((item) => item.enabled)).toBe(true);
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url).sort()).toEqual(
      ["metrics"].map(id => `/extensions/packages/${id}.navopackage.json`),
    );
  });

  it("migrates habits and enabled engagement once without reinstalling removed packages", async () => {
    const f = fixture("native-migration", { ...defaultExtensionPreferences(), migratedNativeFeatures: false });
    await f.host.saveSettings({ featureHabitsEnabled: true, featureEngagementEnabled: true });
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:habits"]?.enabled).toBe(true);
    expect(current.getSnapshot().preferences.installed["official:engagement"]?.enabled).toBe(true);
    expect(current.getSnapshot().preferences.installed["official:navo-ai"]?.enabled).toBe(true);
    expect(current.getSnapshot().preferences.installed["official:desktop-widget"]).toBeUndefined();
    await current.uninstall("official:habits");
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:habits"]).toBeUndefined();
    expect(f.settings().extensions.migratedNativeFeatures).toBe(true);
  });

  it("consolidates both older installs once and preserves subsequent user choices", async () => {
    const preferences = defaultExtensionPreferences();
    for (const id of ["flowtime", "countdown"]) {
      const key = "official:" + id;
      const { manifest, sha256 } = getBundledExtension("pomodoro")!;
      preferences.installed[key] = { key, sourceId: "official", manifest: { ...manifest, id },
        sha256, enabled: true, installedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    }
    const f = fixture("existing-timers", preferences);
    await current.configure(f.host);
    const installed = current.getSnapshot().preferences.installed;
    expect(installed["official:pomodoro"]?.enabled).toBe(true);
    expect(installed["official:countdown"]).toBeUndefined();
    expect(installed["official:flowtime"]).toBeUndefined();
    await current.toggle("official:pomodoro", false);
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:pomodoro"]?.enabled).toBe(false);
  });

  it("preserves selected legacy timer modes and discovers an existing cloud bridge once", async () => {
    const f = fixture("existing-bridge", { ...defaultExtensionPreferences(), migratedNativeFeatures: false, migratedCloudDriveSync: false });
    await f.host.saveSettings({ focusModeDefault: "flowtime", widgetTimerPreferences: { mode: "countdown", countdownSeconds: 1500 } });
    Object.assign(window, { plannerApi: { listSyncBridgeStatuses: async () => [{ status: "running" }] } });
    await current.configure(f.host);
    for (const id of ["pomodoro", "cloud-drive-sync"]) expect(current.getSnapshot().preferences.installed[`official:${id}`]?.enabled).toBe(true);
    await current.uninstall("official:cloud-drive-sync");
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:cloud-drive-sync"]).toBeUndefined();
  });

  it("recovers a stopped account bridge after Beta 132 migration and respects removal", async () => {
    const f = fixture("stopped-bridge", { ...defaultExtensionPreferences(), migratedCloudDriveSync: true });
    const list = vi.fn(async () => [{ status: "stopped" }]);
    Object.assign(window, { plannerApi: { listSyncBridgeStatuses: list } });
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:cloud-drive-sync"]?.enabled).toBe(true);
    await current.uninstall("official:cloud-drive-sync");
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:cloud-drive-sync"]).toBeUndefined();
    expect(list).toHaveBeenCalledTimes(1);
  });
  it("does not mark an empty bridge account migrated", async () => {
    const f = fixture("empty-bridge", { ...defaultExtensionPreferences(), migratedCloudDriveSync: false });
    Object.assign(window, { plannerApi: { listSyncBridgeStatuses: async () => [] } });
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.migratedCloudDriveSync).toBe(false);
  });
  it("migrates independent native packages despite one unavailable bundle", async () => {
    const f = fixture("partial-native", { ...defaultExtensionPreferences(), migratedNativeFeatures: false });
    vi.stubGlobal("fetch", vi.fn((url: string) => url.includes("habits.navopackage") ? Promise.reject(new Error("offline")) : fetchBundled(url)));
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:navo-ai"]?.enabled).toBe(true);
    expect(current.getSnapshot().preferences.migratedNativeFeatures).toBe(false);
    vi.stubGlobal("fetch", vi.fn(fetchBundled));
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:habits"]?.enabled).toBe(true);
    expect(current.getSnapshot().preferences.migratedNativeFeatures).toBe(true);
  });
  it("seeds the desktop-only widget on desktop without enabling a disabled preference", async () => {
    const f = fixture("desktop-seed", { ...defaultExtensionPreferences(), migratedDesktopWidget: false });
    await f.host.saveSettings({ featureWidgetEnabled: false });
    Object.assign(window, { desktopApi: { isDesktop: () => true, extensions: { readOfficialPackage: async (id: string) => new Uint8Array(readFileSync(new URL(`${id}.navopackage.json`, bundledDirectory))) } } });
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:desktop-widget"]?.enabled).toBe(false);
    await current.uninstall("official:desktop-widget");
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed["official:desktop-widget"]).toBeUndefined();
  });

  it("migrates existing profiles while respecting explicit disabled and removed views", async () => {
    const matrix = officialCatalog.packages.find((entry) => entry.manifest.id === "matrix") as CatalogEntry;
    const now = "2026-11-05T00:00:00.000Z";
    const f = fixture("preview", {
      ...defaultExtensionPreferences(), migratedPlanningViews: true, migratedShelfViews: false,
      installed: { "official:matrix": { ...matrix, key: "official:matrix", sourceId: "official", enabled: false, installedAt: now } },
      removed: { "official:kanban": now },
    });
    await f.host.saveSettings({ featureMetricsEnabled: false });
    await current.configure(f.host);
    const installed = current.getSnapshot().preferences.installed;
    expect(Object.keys(installed).sort()).toEqual(["official:matrix", "official:metrics"]);
    expect(installed["official:metrics"].enabled).toBe(false);
    expect(installed["official:matrix"].enabled).toBe(false);
    expect(f.settings().extensions.migratedShelfViews).toBe(true);
  });

  it("offers List as an optional plugin while respecting a prior removal", async () => {
    const key = "official:list", now = "2026-11-16T00:00:00.000Z";
    const f = fixture("list-tombstone", { ...defaultExtensionPreferences(), removed: { [key]: now } });
    const data = f.host.getData();
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed[key]).toBeUndefined();
    expect(current.getSnapshot().preferences.removed[key]).toBe(now);
    expect(f.host.getData()).toBe(data);
    expect(officialCatalog.packages.some(entry => entry.manifest.id === "list")).toBe(true);
    await current.install(getBundledExtension("list")!);
    expect(current.getSnapshot().preferences.installed[key]?.enabled).toBe(false);
    await current.toggle(key, true);
    expect(current.getSnapshot().preferences.installed[key]?.enabled).toBe(true);
  });

  it("retires the old Tree and Activity history packages without modifying planner data", async () => {
    const matrix = getBundledExtension("matrix")!;
    const ids = ["activity-history", "tree"];
    const f = fixture("retired-core", { ...defaultExtensionPreferences(), installed: Object.fromEntries(ids.map(id => [`official:${id}`, { ...matrix, key: `official:${id}`, manifest: { ...matrix.manifest, id }, enabled: true, installedAt: "2026-11-01T00:00:00Z" }])) });
    const data = f.host.getData();
    await current.configure(f.host);
    for (const id of ids) {
      expect(current.getSnapshot().preferences.installed[`official:${id}`]).toBeUndefined();
      expect(f.settings().extensions.removed[`official:${id}`]).toBeTruthy();
    }
    expect(f.host.getData()).toBe(data);
    await current.configure(null);
    await current.configure(f.host);
    for (const id of ids) expect(current.getSnapshot().preferences.installed[`official:${id}`]).toBeUndefined();
  });
  it("keeps local controls available during a slow update check and shares catalog requests", async () => {
    const f = fixture(); await current.configure(f.host);
    await current.importFile(new File([weatherPackageText], "weather.navopackage.json"));
    let resolve!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
    vi.stubGlobal("fetch", fetch);
    const checking = current.checkUpdates();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const catalog = current.refreshCatalog();
    expect(current.checkUpdates()).toBe(checking);
    expect(current.getSnapshot()).toMatchObject({ checkingUpdates: true, catalogLoading: true, busy: false });
    await current.toggle("imported:weather", true);
    await current.setPreference({ autoCheckUpdates: false });
    await current.setSafeMode(true);
    expect(mocks.load.mock.calls.filter(([pkg]) => pkg.manifest.id === "weather")).toHaveLength(1);
    expect(current.getSnapshot().safeMode).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    resolve(new Response(JSON.stringify(officialCatalog)));
    await Promise.all([checking, catalog]);
    expect(current.getSnapshot()).toMatchObject({ checkingUpdates: false, catalogLoading: false, busy: false });
  });
  it("discards a catalog response from a previous account", async () => {
    await current.configure(fixture("catalog-alice").host);
    let resolve!: (response: Response) => void;
    const fetchCatalog = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
    vi.stubGlobal("fetch", (url: string) => url.startsWith("/") ? fetchBundled(url) : fetchCatalog());
    const catalog = current.refreshCatalog();
    await vi.waitFor(() => expect(fetchCatalog).toHaveBeenCalledOnce());
    await current.configure(fixture("catalog-bob").host);
    resolve(new Response(JSON.stringify(officialCatalog)));
    await catalog;
    expect(current.getSnapshot()).toMatchObject({ catalog: [], catalogLoading: false, checkingUpdates: false });
  });
  it("keeps validated theme preview URLs in the catalog", async () => {
    await current.configure(fixture().host);
    const catalog = { ...officialCatalog, packages: officialCatalog.packages.map(entry => ({ ...entry, previewUrl: "https://example.com/preview.png" })) };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog))));
    await current.refreshCatalog();
    expect(current.getSnapshot().catalog[0].previewUrl).toBe("https://example.com/preview.png");
    const previous = current.getSnapshot().catalog;
    catalog.packages[0].previewUrl = "javascript:alert(1)";
    await current.refreshCatalog();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "error", catalog: previous });
    expect(current.getSnapshot().error).toBeTruthy();
  });
  it("keeps only validated marketplace metrics and icon URLs", async () => {
    await current.configure(fixture().host);
    const entry = officialCatalog.packages[0];
    const catalog = { ...officialCatalog, packages: [{ ...entry, iconUrl: "https://example.com/icon.svg", downloads: 1234, publishedAt: "2026-11-03T12:00:00Z" }] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog))));
    await current.refreshCatalog();
    expect(current.getSnapshot().catalog[0]).toMatchObject({ iconUrl: "https://example.com/icon.svg", downloads: 1234, publishedAt: "2026-11-03T12:00:00Z" });
    const previous = current.getSnapshot().catalog;
    catalog.packages[0].downloads = -1;
    await current.refreshCatalog();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "error", catalog: previous });
    expect(current.getSnapshot().error).toBeTruthy();
    catalog.packages[0].downloads = 1234;
    catalog.packages[0].publishedAt = "Nov 3, 2026";
    await current.refreshCatalog();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "error", catalog: previous });
    expect(current.getSnapshot().error).toBeTruthy();
  });
  it("installs an offline bundled package with verified bytes, then enables and unloads it", async () => {
    const f = fixture(); await current.configure(f.host);
    const entry = officialCatalog.packages.find(e => e.manifest.id === "weather")!;
    await current.install({ ...entry, sourceId: "official" } as CatalogEntry);
    expect(current.getSnapshot().preferences.installed["official:weather"].enabled).toBe(false);
    await current.toggle("official:weather", true);
    expect(mocks.load.mock.calls.filter(([pkg]) => pkg.manifest.id === "weather")).toHaveLength(1);
    const weatherIndex = mocks.load.mock.calls.findIndex(([pkg]) => pkg.manifest.id === "weather");
    const loaded = await mocks.load.mock.results[weatherIndex].value;
    await current.uninstall("official:weather"); expect(loaded.dispose).toHaveBeenCalledTimes(1);
    expect(current.getSnapshot().preferences.removed["official:weather"]).toBeTruthy();
    expect(f.settings().extensions.installed["official:weather"]).toBeUndefined();
  });
  it("reads offline desktop packages through the ID-only bridge", async () => {
    const entry = getBundledExtension("weather")!;
    const readOfficialPackage = vi.fn(async (id: string) =>
      new Uint8Array(readFileSync(new URL(`${id}.navopackage.json`, bundledDirectory))));
    Object.assign(window, { desktopApi: { isDesktop: () => true, extensions: { readOfficialPackage } } });
    await current.configure(fixture("desktop-offline").host);
    await current.install(entry);
    expect(readOfficialPackage.mock.calls).toEqual([["weather"]]);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("uses the verified account cache before requesting the bundled asset", async () => {
    await current.configure(fixture("already-cached").host);
    const entry = getBundledExtension("weather")!;
    await cachePut(`account:already-cached:package:${entry.sha256}`, weatherPackageBytes);
    vi.mocked(fetch).mockClear();
    await current.install(entry);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("falls back from altered bundled bytes to private storage and then the public download", async () => {
    await current.configure(fixture("missing-bundle").host);
    vi.stubGlobal("navigator", { onLine: true });
    const entry = getBundledExtension("weather")!;
    const fetch = vi.fn(async (url: string) =>
      new Response(url === entry.downloadUrl ? weatherPackageBytes : "altered bundled bytes"));
    vi.stubGlobal("fetch", fetch);
    await current.install(entry);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/extensions/packages/weather.navopackage.json",
      "https://navopath.com/extensions/packages/weather.navopackage.json",
      entry.downloadUrl,
    ]);
    expect(mocks.get).toHaveBeenCalledWith(entry.sha256, "missing-bundle");
    expect(mocks.get.mock.invocationCallOrder[0]).toBeGreaterThan(fetch.mock.invocationCallOrder[0]);
    expect(mocks.get.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[1]);
    expect(current.getSnapshot().preferences.installed["official:weather"].sha256).toBe(entry.sha256);
  });
  it("rolls back through private storage when the previous hash is not bundled", async () => {
    const entry = getBundledExtension("kanban")!;
    const oldPackage = JSON.parse(readFileSync(new URL("kanban.navopackage.json", bundledDirectory), "utf8"));
    oldPackage.manifest.version = "0.0.1";
    const previousBytes = new TextEncoder().encode(JSON.stringify(oldPackage));
    const previous = { manifest: oldPackage.manifest, sha256: await sha256(previousBytes), downloadUrl: entry.downloadUrl };
    const key = "official:kanban", account = "rollback";
    const f = fixture(account, {
      ...defaultExtensionPreferences(),
      installed: { [key]: { ...entry, key, enabled: false, installedAt: "2026-11-10T00:00:00Z", previous } },
    });
    await cacheDelete(`account:${account}:package:${previous.sha256}`);
    await current.configure(f.host);
    vi.mocked(fetch).mockClear();
    vi.stubGlobal("navigator", { onLine: true });
    mocks.get.mockResolvedValueOnce(previousBytes);
    await current.rollback(key);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.get).toHaveBeenCalledWith(previous.sha256, account);
    expect(current.getSnapshot().preferences.installed[key]?.manifest.version).toBe(previous.manifest.version);
  });
  it("keeps startup ready and retries a default migration after an asset becomes available", async () => {
    const f = fixture("migration-retry", { ...defaultExtensionPreferences(), migratedPlanningViews: false, migratedShelfViews: false });
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await current.configure(f.host);
    expect(current.isReady()).toBe(true);
    expect(current.getSnapshot().preferences.migratedPlanningViews).toBe(false);
    vi.stubGlobal("fetch", vi.fn(fetchBundled));
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(current.getSnapshot().preferences.migratedPlanningViews).toBe(true));
  });
  it("restores installation, enable state, version and configuration on another device", async () => {
    const a = fixture("alice"); await current.configure(a.host);
    const entry = officialCatalog.packages.find(e => e.manifest.id === "weather")!;
    await current.install({ ...entry, sourceId: "official" } as CatalogEntry); await current.toggle("official:weather", true);
    await current.saveConfig("official:weather", { city: "Shanghai" });
    const b = fixture("alice", structuredClone(a.settings().extensions));
    await b.host.saveSettings({ extensionConfigs: structuredClone(a.settings().extensionConfigs) });
    const second = new ExtensionService(); await second.configure(b.host);
    expect(second.getSnapshot().status["official:weather"]).toContain("Running");
    expect(second.getConfig("official:weather").city).toBe("Shanghai"); await second.configure(null);
  });
  it("queues offline imported packages and values under the initiating account only", async () => {
    const a = fixture("alice-isolation"); await current.configure(a.host); mocks.put.mockRejectedValue(new Error("offline"));
    await current.importFile(new File([weatherPackageText], "weather.navopackage.json"));
    expect((await cacheEntries("account:alice-isolation:upload:")).length).toBe(1);
    const b = fixture("bob-isolation"); await current.configure(b.host);
    expect(current.getSnapshot().preferences.installed["imported:weather"]).toBeUndefined();
    expect(current.getConfig("imported:weather")).toEqual({});
    expect(await cacheEntries("account:bob-isolation:upload:")).toEqual([]);
  });
  it("keeps an unsupported plugin installed and never executes it", async () => {
    const f = fixture(); await current.configure(f.host);
    const entry = officialCatalog.packages.find(e => e.manifest.id === "weather")!;
    await current.install({ ...entry, sourceId: "official" } as CatalogEntry);
    const prefs = structuredClone(current.getSnapshot().preferences); prefs.installed["official:weather"].manifest.platforms = ["desktop"]; prefs.installed["official:weather"].enabled = true;
    await f.host.saveSettings({ extensions: prefs }); await current.configure(f.host);
    expect(current.getSnapshot().status["official:weather"]).toContain("Unsupported");
    expect(mocks.load.mock.calls.some(([pkg]) => pkg.manifest.id === "weather")).toBe(false);
  });
  it("keeps the previous version installed when replacement activation fails", async () => {
    const f = fixture(); await current.configure(f.host);
    await current.importFile(new File([weatherPackageText], "weather.navopackage.json")); await current.toggle("imported:weather", true);
    const pkg = JSON.parse(weatherPackageText); const previousVersion = pkg.manifest.version; pkg.manifest.version = "2.0.0";
    mocks.load.mockRejectedValueOnce(new Error("bad update"));
    await expect(current.importFile(new File([JSON.stringify(pkg)], "weather.navopackage.json"))).rejects.toThrow("bad update");
    expect(current.getSnapshot().preferences.installed["imported:weather"].manifest.version).toBe(previousVersion);
    expect(mocks.load.mock.calls.filter(([pkg]) => pkg.manifest.id === "weather")).toHaveLength(3);
  });
  it("restricted mode unloads local code without changing synced enable preferences", async () => {
    const f = fixture(); await current.configure(f.host);
    await current.importFile(new File([weatherPackageText], "weather.navopackage.json")); await current.toggle("imported:weather", true);
    await current.setSafeMode(true);
    expect(current.getSnapshot().safeMode).toBe(true); expect(f.settings().extensions.installed["imported:weather"].enabled).toBe(true);
    expect(current.getSnapshot().status["imported:weather"]).toContain("Restricted");
  });
});

describe("Reading library lifecycle", () => {
  it("does not overwrite an unknown remote library and retains account-scoped data on uninstall", async () => {
    const account = "reading-storage-fixture";
    const item = getBundledExtension("reading")!;
    mocks.load.mockImplementation(async (_pkg, bridge) => {
      const dispose = bridge.registerNativeFeature("reading");
      return { dispose, configChanged: vi.fn(), context: {} };
    });
    const a = fixture(account);
    await current.configure(a.host);
    await current.install(item);
    await current.toggle("official:reading", true);
    expect(current.getSnapshot().views.filter(view => view.owner === "official:reading")).toHaveLength(1);
    mocks.getValue.mockRejectedValue(new Error("offline"));
    await expect(current.readReadingLibrary(account)).rejects.toThrow("Connect once");
    mocks.getValue.mockResolvedValue(null);
    expect(await current.readReadingLibrary(account)).toBeNull();
    mocks.getValue.mockRejectedValue(new Error("offline"));
    expect(await current.readReadingLibrary(account)).toBeNull();
    const library = { version: 1, books: [], taskLinks: [] };
    await current.writeReadingLibrary(account, library);
    expect(await current.readReadingLibrary(account)).toEqual(library);
    await expect(current.readReadingLibrary("other-account")).rejects.toThrow("account changed");
    await current.toggle("official:reading", false);
    expect(current.getSnapshot().views.filter(view => view.owner === "official:reading")).toHaveLength(0);
    await expect(current.readReadingLibrary(account)).rejects.toThrow("inactive");
    await current.uninstall("official:reading");
    await current.install(item);
    await current.toggle("official:reading", true);
    expect(await current.readReadingLibrary(account)).toEqual(library);
    await current.configure(null);
    for (const [key] of await cacheEntries("account:" + account + ":")) await cacheDelete(key);
  });
});

describe("protocol 2 preview service routing", () => {
  async function previewEntry(id="v2-sample"){
    const pkg=JSON.parse(weatherPackageText);
    pkg.manifest={...pkg.manifest,id,version:"2.0.0",apiVersion:2,permissions:["tasks.read"]};
    delete pkg.manifest.styles;delete pkg.manifest.settingsOptions;delete pkg.manifest.mcp;
    const bytes=new TextEncoder().encode(JSON.stringify(pkg)),hash=await sha256(bytes);
    const entry={manifest:pkg.manifest,sourceId:"official",sha256:hash,downloadUrl:"https://navopath.com/extensions-preview/packages-v2/"+id+"-2.0.0-"+hash+".navopackage.json"};
    return {entry,bytes};
  }
  function serve(entry:CatalogEntry,bytes:Uint8Array,legacy:CatalogEntry[]=[]){
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
      if(url.includes("catalog-v2.json"))return new Response(JSON.stringify({version:2,packages:[entry]}));
      if(url.includes("catalog.json"))return new Response(JSON.stringify({version:1,packages:legacy}));
      if(url===entry.downloadUrl)return new Response(bytes as Uint8Array<ArrayBuffer>);
      return fetchBundled(url);
    }));
  }
  afterEach(async()=>{
    await current.configure(null);
    for(const [key] of await cacheEntries("account:preview:"))await cacheDelete(key);
  });
  it("reports a partial update check if one of the two Runtime 2 catalog feeds fails", async () => {
    vi.stubGlobal("location", new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const { EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL } = await import("./previewCatalogV2");
    await current.configure(fixture().host);
    let failExtended = false;
    vi.stubGlobal("fetch", vi.fn(async (address: string) => {
      const url = address.split("?")[0];
      if (url === EXTENDED_PLUGIN_RELEASE_CATALOG_URL && failExtended) throw new Error("extended unavailable");
      if (url === EXTENDED_PLUGIN_RELEASE_CATALOG_URL || url === PLUGIN_RELEASE_CATALOG_URL) {
        return Response.json({ version: 2, packages: [] });
      }
      return Response.json({ version: 1, packages: [] });
    }));
    await current.checkUpdates();
    const successAt = current.getSnapshot().catalogLastSuccessAt;
    expect(current.getSnapshot().catalogStatus).toBe("fresh");
    expect(successAt).toBeTruthy();

    failExtended = true;
    await current.checkUpdates();
    expect(current.getSnapshot()).toMatchObject({ catalogStatus: "partial", catalogLastSuccessAt: successAt });
    expect(current.getSnapshot().error).toContain("Some Protocol 2 preview sources are unavailable");
  });
  it("selects the newest compatible preview from the separate host catalogs", async () => {
    vi.stubGlobal("location", new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const { EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL } = await import("./previewCatalogV2");
    const { entry } = await previewEntry();
    function hosted(version: string, minAppVersion: string, url: string) {
      return {
        sha256: entry.sha256,
        manifest: { ...entry.manifest, version, minAppVersion },
        downloadUrl: new URL("packages-v2/v2-sample-" + version + "-" + entry.sha256 + ".navopackage.json", url).href,
      };
    }
    let minAppVersion = "1.7.0-beta.150";
    vi.stubGlobal("fetch", vi.fn(async (address: string) => {
      const url = new URL(address);
      if (url.pathname === new URL(EXTENDED_PLUGIN_RELEASE_CATALOG_URL).pathname) {
        return Response.json({ version: 2, packages: [hosted("2.1.0", minAppVersion, EXTENDED_PLUGIN_RELEASE_CATALOG_URL)] });
      }
      if (url.pathname === new URL(PLUGIN_RELEASE_CATALOG_URL).pathname) {
        return Response.json({ version: 2, packages: [hosted("2.0.1", "1.7.0-beta.142", PLUGIN_RELEASE_CATALOG_URL)] });
      }
      return Response.json({ version: 1, packages: [] });
    }));
    await current.configure(fixture().host);
    await current.refreshCatalog();
    const version = () => current.getSnapshot().catalog.find(item => item.manifest.id === "v2-sample")?.manifest.version;
    expect(version()).toBe("2.1.0");
    minAppVersion = "9.0.0";
    await current.refreshCatalog();
    expect(version()).toBe("2.0.1");
  });
  it("never replaces an existing V1 plugin in an opted-in preview",async()=>{
    vi.stubGlobal("location",new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const bundled=getBundledExtension("reading")!,key="official:reading";
    const {entry,bytes}=await previewEntry("reading");
    const f=fixture("preview",{...defaultExtensionPreferences(),installed:{[key]:{...bundled,key,sourceId:"official",enabled:false,installedAt:"2026-11-24T00:00:00Z"}}});
    await current.configure(f.host);serve(entry,bytes,[{...bundled,sourceId:"official"}]);
    await current.checkUpdates();
    expect(current.getSnapshot().updates[key]).toBeUndefined();
    expect(current.getSnapshot().catalog.find(item=>item.manifest.id==="reading")?.manifest.apiVersion).toBe(1);
    await expect(current.install(entry)).rejects.toThrow("verified official catalog");
    expect(current.getSnapshot().preferences.installed[key].manifest.apiVersion).toBe(1);
    expect(mocks.loadV2).not.toHaveBeenCalled();
  });
  it("updates and rolls back Quick Capture with its installed state and default project", async () => {
    vi.stubGlobal("location", new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const bundled = getBundledExtension("quick-capture")!;
    const key = "official:quick-capture", installedAt = "2026-11-24T00:00:00Z";
    const { entry, bytes } = await previewEntry("quick-capture");
    const f = fixture("preview", {
      ...defaultExtensionPreferences(),
      installed: { [key]: { ...bundled, key, sourceId: "official", enabled: true, installedAt } },
    });
    await f.host.saveSettings({ extensionConfigs: { [key]: { defaultProjectId: "existing" } } });
    const legacyPackage = readFileSync(new URL("quick-capture.navopackage.json", bundledDirectory));
    await cachePut("account:preview:package:" + bundled.sha256, new Uint8Array(legacyPackage));
    await current.configure(f.host);
    serve(entry, bytes, [{ ...bundled, sourceId: "official" }]);
    await current.checkUpdates();
    expect(current.getSnapshot().updates[key]?.sha256).toBe(entry.sha256);
    await current.update(key);
    expect(current.getSnapshot().preferences.installed[key]).toMatchObject({ sha256: entry.sha256, enabled: true, installedAt });
    const settings = mocks.loadV2.mock.calls.at(-1)?.[1].settings;
    expect(await settings.read("defaultProjectId")).toBe("existing");
    await settings.write("defaultProjectId", "new-project");
    await current.rollback(key);
    expect(current.getSnapshot().preferences.installed[key]).toMatchObject({ sha256: bundled.sha256, enabled: true, installedAt });
    expect(current.getConfig(key).defaultProjectId).toBe("new-project");
  });
  it("keeps host habit history through V2 disable, V1 rollback and V2 uninstall", async () => {
    vi.stubGlobal("location", new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const key = "official:habits", bundled = getBundledExtension("habits")!;
    const f = fixture("preview", {
      ...defaultExtensionPreferences(),
      installed: { [key]: { ...bundled, key, sourceId: "official", enabled: true, installedAt: "2026-12-01T00:00:00Z" } },
    });
    const { migrateLegacyHabitTracker } = await import("../utils/habits");
    const saved = migrateLegacyHabitTracker(f.host.getData(), {
      "habit-tracker": { habits: "Read", doneByDate: { "2026-12-01": ["Read"] } },
    });
    await f.host.saveData(structuredClone(saved));
    const write = vi.spyOn(f.host, "saveData");
    const manifest = JSON.parse(readFileSync(new URL("../../plugin-previews/habits/manifest.json", import.meta.url), "utf8"));
    const legacy = readFileSync(new URL("habits.navopackage.json", bundledDirectory));
    await cachePut("account:preview:package:" + bundled.sha256, new Uint8Array(legacy));
    const bytes = new TextEncoder().encode(JSON.stringify({ ...JSON.parse(legacy.toString()), manifest }));
    const hash = await sha256(bytes);
    const entry = { manifest, sourceId: "official", sha256: hash,
      downloadUrl: `https://navopath.com/extensions-preview/packages-v2/habits-${manifest.version}-${hash}.navopackage.json` };
    const { loadV2Preview } = await vi.importActual<typeof import("./runtimeV2Host")>("./runtimeV2Host");
    mocks.loadV2.mockImplementation((pkg, bridge) => loadV2Preview(pkg, bridge, () => import("../../plugin-previews/habits/main")));
    await current.configure(f.host);
    serve(entry, bytes, [{ ...bundled, sourceId: "official" }]);
    await current.checkUpdates();
    await current.update(key);
    expect(current.getSnapshot().habitRecurrence?.id).toBe("habits");
    await current.toggle(key, false);
    expect(current.getSnapshot().habitRecurrence).toBeUndefined();
    expect(f.host.getData()).toEqual(saved);
    await current.toggle(key, true);
    await current.rollback(key);
    expect(current.getSnapshot().preferences.installed[key]).toMatchObject({ sha256: bundled.sha256, enabled: true });
    expect(current.getSnapshot().habitRecurrence).toBeUndefined();
    expect(f.host.getData()).toEqual(saved);
    await current.checkUpdates();
    await current.update(key);
    expect(current.getSnapshot().habitRecurrence?.id).toBe("habits");
    await current.uninstall(key);
    expect(current.getSnapshot().preferences.installed[key]).toBeUndefined();
    expect(current.getSnapshot().habitRecurrence).toBeUndefined();
    expect(write).not.toHaveBeenCalled();
    expect(f.host.getData()).toEqual(saved);
  });
  it("does not request the preview catalog or install V2 on signed-in accounts",async()=>{
    vi.stubGlobal("location",new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const {entry,bytes}=await previewEntry();
    await current.configure(fixture("v2-signed-in").host);serve(entry,bytes,[entry]);
    await current.refreshCatalog();
    expect(current.getSnapshot().catalog.some(item=>item.manifest.apiVersion===2)).toBe(false);
    expect(vi.mocked(fetch).mock.calls.some(args=>String(args[0]).includes("catalog-v2.json"))).toBe(false);
    await expect(current.install(entry)).rejects.toThrow("verified official catalog");
  });
  it("opens the Runtime 2 catalog with a local preference and revokes the active plugin when turned off", async () => {
    vi.stubGlobal("location", new URL("https://navopath.test/app"));
    const { entry, bytes } = await previewEntry();
    const f = fixture();
    await current.configure(f.host);
    serve(entry, bytes);
    expect(current.getSnapshot().runtimeV2Preview).toBe(false);
    await current.refreshCatalog();
    expect(current.getSnapshot().catalog).not.toContainEqual(expect.objectContaining({ sha256: entry.sha256 }));
    await current.setRuntimeV2Preview(true);
    await current.refreshCatalog();
    const key = "official:v2-sample";
    await current.install(current.getSnapshot().catalog.find(candidate => candidate.sha256 === entry.sha256)!);
    await current.toggle(key, true);
    const bridge = mocks.loadV2.mock.calls.at(-1)?.[1];
    expect(bridge.isCurrent()).toBe(true);
    await current.configure(null);
    await current.configure(f.host);
    expect(current.getSnapshot().runtimeV2Preview).toBe(true);
    const restored = mocks.loadV2.mock.calls.at(-1)?.[1];
    expect(restored.isCurrent()).toBe(true);
    await current.setRuntimeV2Preview(false);
    expect(restored.isCurrent()).toBe(false);
    expect(current.getSnapshot().preferences.installed[key].enabled).toBe(true);
    expect(current.getSnapshot().catalog).not.toContainEqual(expect.objectContaining({ sha256: entry.sha256 }));
    await current.configure(fixture("signed-in").host);
    expect(current.getSnapshot().runtimeV2Preview).toBeUndefined();
    await expect(current.setRuntimeV2Preview(true)).rejects.toThrow("requires a local workspace");
  });
  it("accepts an approved separate catalog only in the opted-in local workspace",async()=>{
    vi.stubGlobal("location",new URL("https://navopath.test/app?plugin-runtime-v2=1"));
    const {entry,bytes}=await previewEntry();
    await current.configure(fixture().host);
    await expect(current.importFile(new File([bytes as Uint8Array<ArrayBuffer>],"sample.navopackage.json"))).rejects.toThrow("approved catalog");
    await expect(current.install(entry)).rejects.toThrow("verified official catalog");
    serve(entry,bytes);
    await current.refreshCatalog();
    const found=current.getSnapshot().catalog.find(item=>item.manifest.id==="v2-sample")!;
    expect(found).toBeDefined();
    await current.install(found);
    const key="official:v2-sample";
    expect(mocks.loadV2).not.toHaveBeenCalled();
    await current.toggle(key,true);
    expect(mocks.loadV2).toHaveBeenCalledTimes(1);
    const bridge=mocks.loadV2.mock.calls[0][1];
    expect(bridge.key).toBe(key);expect(bridge.isCurrent()).toBe(true);
    await current.toggle(key,false);expect(bridge.isCurrent()).toBe(false);
  });
});

describe("backup package recovery", () => {
  const key = "imported:weather";
  const bundled = getBundledExtension("weather")!;
  const installed = { ...bundled, key, sourceId: "imported", enabled: false, installedAt: "2026-12-01T00:00:00Z" };
  const opts = (item: InstalledExtension = installed) => ({ ...defaultExtensionPreferences(), installed: { [key]: item } });

  it("downloads the exact package for a disabled plugin without activating it", async () => {
    await current.configure(fixture("restore-download").host);
    const pkg = JSON.parse(weatherPackageText);
    pkg.manifest.version = "1.0.9";
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const restored = { ...installed, manifest: pkg.manifest, downloadUrl: "https://example.com/weather.json", sha256: await sha256(bytes) };
    const fetch = vi.fn(async () => new Response(bytes));
    vi.stubGlobal("fetch", fetch);
    expect(await current.prefetchBackupPackages(opts(restored))).toEqual([]);
    expect(fetch).toHaveBeenCalledWith(restored.downloadUrl, expect.objectContaining({ credentials: "omit" }));
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("resumes downloads for disabled restored plugins after opening the workspace again", async () => {
    const pkg = JSON.parse(weatherPackageText);
    pkg.manifest.version = "1.0.7";
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const restored = { ...installed, manifest: pkg.manifest, downloadUrl: "https://example.com/weather.json",
      sha256: await sha256(bytes), restoredFromBackup: true as const };
    const fetch = vi.fn(async () => new Response(bytes));
    vi.stubGlobal("fetch", fetch);
    await current.configure(fixture("restore-resume", opts(restored)).host);
    await vi.waitFor(() => expect(current.getSnapshot().status[key]).toContain("Package download pending"));
    vi.stubGlobal("navigator", { onLine: true });
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(current.getSnapshot().status[key]).toContain("Disabled"));
    expect(fetch).toHaveBeenCalledWith(restored.downloadUrl, expect.objectContaining({ credentials: "omit" }));
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("does not migrate a deliberately restored older official package on startup", async () => {
    const old = { ...installed, key: "official:weather", sourceId: "official",
      restoredFromBackup: true as const, sha256: "e".repeat(64),
      manifest: { ...installed.manifest, version: "0.0.1" },
    };
    const f = fixture("restore-pinned", { ...defaultExtensionPreferences(), installed: { [old.key]: old } });
    await current.configure(f.host);
    expect(current.getSnapshot().preferences.installed[old.key].manifest.version).toBe("0.0.1");
  });

  it("checks an embedded local package's hash before caching it", async () => {
    await current.configure(fixture("restore-embedded").host);
    const bytes = Buffer.from(weatherPackageBytes);
    const item = { ...installed, downloadUrl: undefined, sha256: await sha256(bytes) };
    expect(await current.prefetchBackupPackages(opts(item), { [item.sha256]: "AQID" })).toEqual([installed.manifest.name]);
    expect(await current.prefetchBackupPackages(opts(item), { [item.sha256]: bytes.toString("base64") })).toEqual([]);
    expect(mocks.load).not.toHaveBeenCalled();
  });
});

describe("plugin checks alongside an installed desktop upgrade", () => {
  const key = "official:weather";
  const account = "desktop-plugin-upgrade";
  const receipt = "account:" + account + ":desktop-plugin-update-check";
  const makeEntry = async (version: string, platforms = ["desktop", "web", "mobile"]) => {
    const pkg = JSON.parse(weatherPackageText);
    pkg.manifest = { ...pkg.manifest, version, platforms };
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const entry = { ...getBundledExtension("weather")!, manifest: pkg.manifest, sha256: await sha256(bytes), downloadUrl: "https://navopath.com/extensions/packages/weather.navopackage.json" };
    return { entry, bytes };
  };
  async function setUp(autoCheckUpdates: boolean, autoUpdate: boolean, version = "2.2.3-beta.2") {
    const previous = getBundledExtension("weather")!;
    const installed = { ...previous, key, enabled: false, installedAt: "2026-12-01T00:00:00Z" };
    const f = fixture(account, { ...defaultExtensionPreferences(), autoUpdate, installed: { [key]: installed } });
    await f.host.saveSettings({ extensions: { ...f.settings().extensions, autoCheckUpdates }, extensionConfigs: { [key]: { city: "瑞安" } } });
    const getUpdateState = vi.fn(async () => ({ currentVersion: version, availableVersion: "9.0.0" }));
    Object.assign(window, { desktopApi: { isDesktop: () => true, getUpdateState } });
    return { f, getUpdateState };
  }
  afterEach(async () => {
    await current.configure(null);
    for (const [key] of await cacheEntries("account:" + account + ":")) await cacheDelete(key);
  });
  it("checks a changed installed release even with a recent old receipt; updates only eligible installed plugins", async () => {
    const updated = await makeEntry("5.0.0");
    const incompatible = await makeEntry("6.0.0", ["web"]);
    const older = await makeEntry("0.9.0");
    const { f, getUpdateState } = await setUp(true, true);
    localStorage.setItem(receipt, "2.2.2|" + Date.now());
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith("https://navopath.com/extensions/catalog.json?_nvp=")) return Response.json({ version: 1, packages: [incompatible.entry, updated.entry, older.entry, getBundledExtension("list")] });
      if (url === updated.entry.downloadUrl) return new Response(updated.bytes);
      throw new Error("unexpected address");
    });
    vi.stubGlobal("fetch", fetch);
    await current.configure(f.host);
    await vi.waitFor(() => expect(localStorage.getItem(receipt)).toMatch(/^2\.2\.3-beta\.2\|/));
    expect(getUpdateState).toHaveBeenCalledOnce();
    expect(Object.keys(f.settings().extensions.installed)).toEqual([key]);
    expect(f.settings().extensions.installed[key]).toMatchObject({ enabled: false, manifest: { version: "5.0.0" } });
    expect(f.settings().extensionConfigs[key]).toEqual({ city: "瑞安" });
    expect(fetch.mock.calls.filter(([url]) => url === updated.entry.downloadUrl)).toHaveLength(1);
    // Same running version relaunch respects the receipt; a manual check still runs.
    await current.configure(null);
    await current.configure(f.host);
    await vi.waitFor(() => expect(getUpdateState).toHaveBeenCalledTimes(2));
    expect(fetch.mock.calls.filter(([url]) => url.includes("catalog.json"))).toHaveLength(1);
    await current.checkUpdates();
    expect(fetch.mock.calls.filter(([url]) => url.includes("catalog.json"))).toHaveLength(2);
    expect(fetch.mock.calls.filter(([url]) => url === updated.entry.downloadUrl)).toHaveLength(1);
  });
  it("leaves the new version pending while offline and retries immediately on reconnection", async () => {
    const updated = await makeEntry("5.1.0");
    const { f } = await setUp(true, false);
    const oldReceipt = "2.2.2|" + Date.now();
    localStorage.setItem(receipt, oldReceipt);
    let online = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (online && url.includes("catalog.json")) return Response.json({ version: 1, packages: [updated.entry] });
      throw new Error("offline");
    }));
    await current.configure(f.host);
    await vi.waitFor(() => expect(current.getSnapshot()).toMatchObject({ catalogStatus: "offline", checkingUpdates: false }));
    expect(localStorage.getItem(receipt)).toBe(oldReceipt);
    online = true;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(current.getSnapshot().updates[key]?.manifest.version).toBe("5.1.0"));
    await vi.waitFor(() => expect(localStorage.getItem(receipt)).toMatch(/^2\.2\.3-beta\.2\|/));
    expect(f.settings().extensions.installed[key].manifest.version).not.toBe("5.1.0");
    expect(f.settings().extensions.autoUpdate).toBe(false);
  });
  it("does not mark a failed download complete and safely retries the same release", async () => {
    const updated = await makeEntry("5.4.0");
    const { f } = await setUp(true, true);
    let packageAvailable = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("catalog.json")) return Response.json({ version: 1, packages: [updated.entry] });
      if (url === updated.entry.downloadUrl && packageAvailable) return new Response(updated.bytes);
      throw new Error("Package temporarily inaccessible");
    }));
    await current.configure(f.host);
    await vi.waitFor(() => expect(current.getSnapshot().error.length).toBeGreaterThan(0));
    expect(localStorage.getItem(receipt)).toBeNull();
    expect(f.settings().extensions.installed[key].manifest.version).not.toBe("5.4.0");
    packageAvailable = true;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(localStorage.getItem(receipt)).toMatch(/^2\.2\.3-beta\.2\|/));
    expect(f.settings().extensions.installed[key].manifest.version).toBe("5.4.0");
  });
  it("keeps automatic review disabled while independent manual discovery still shows a fresh update", async () => {
    const updated = await makeEntry("5.2.0");
    const { f, getUpdateState } = await setUp(false, false);
    const fetch = vi.fn(async () => Response.json({ version: 1, packages: [updated.entry] }));
    vi.stubGlobal("fetch", fetch);
    await current.configure(f.host);
    window.dispatchEvent(new Event("focus"));
    expect(getUpdateState).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await current.checkUpdates();
    expect(fetch).toHaveBeenCalledOnce();
    expect(current.getSnapshot().updates[key]?.manifest.version).toBe("5.2.0");
    expect(current.getSnapshot().catalogStatus).toBe("fresh");
    expect(localStorage.getItem(receipt)).toBeNull();
  });
});

describe("official package distribution mirror", () => {
  const key = "official:weather";
  const account = "official-package-mirror";
  const docs = "https://navopath.com/extensions/packages/weather.navopackage.json";
  const raw = (ref: string) => "https://raw.githubusercontent.com/shawn89890916/NavoPath-planner/" + ref + "/public/extensions/packages/weather.navopackage.json";
  afterEach(async () => {
    await current.configure(null);
    for (const [key] of await cacheEntries("account:" + account + ":")) await cacheDelete(key);
  });
  it.each([
    { ref: "desktop-beta", staleMirror: false },
    { ref: "6a6694d9bc6bb4b562ee192cedd6f485343d37db", staleMirror: true },
  ])("validates the Pages download for $ref and falls back if the mirror has stale bytes", async ({ ref, staleMirror }) => {
    const bundled = getBundledExtension("weather")!;
    const pkg = JSON.parse(weatherPackageText);
    pkg.manifest.version = "5.3.0";
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const f = fixture(account, { ...defaultExtensionPreferences(), installed: { [key]: { ...bundled, key, enabled: false, installedAt: "2026-12-01T00:00:00Z" } } });
    const entry = { ...bundled, manifest: pkg.manifest, sha256: await sha256(bytes), downloadUrl: raw(ref) };
    const fetch = vi.fn(async (url: string) => {
      if (url.includes("catalog.json")) return Response.json({ version: 1, packages: [entry] });
      if (url === docs) return new Response(staleMirror ? weatherPackageBytes : bytes);
      if (url === raw(ref) && staleMirror) return new Response(bytes);
      throw new Error("official GitHub download not reachable");
    });
    vi.stubGlobal("fetch", fetch);
    await current.configure(f.host);
    await current.checkUpdates();
    await current.update(key);
    expect(current.getSnapshot().preferences.installed[key].manifest.version).toBe("5.3.0");
    expect(fetch.mock.calls.filter(([url]) => url === docs)).toHaveLength(1);
    expect(fetch.mock.calls.filter(([url]) => url === raw(ref))).toHaveLength(staleMirror ? 1 : 0);
  });
});
