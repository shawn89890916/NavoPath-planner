import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionContribution, ExtensionManifest, ExtensionSnapshot } from "./types";

const state = vi.hoisted(() => ({ snapshot: null as unknown as ExtensionSnapshot }));
const service = vi.hoisted(() => ({
  subscribe: () => () => {}, getSnapshot: () => state.snapshot,
  refreshCatalog: vi.fn(async () => {}), importFile: vi.fn(async () => {}), install: vi.fn(async () => {}),
  setSafeMode: vi.fn(async () => {}), setPreference: vi.fn(async () => {}), checkUpdates: vi.fn(async () => {}), updateAll: vi.fn(async () => {}),
  selectTheme: vi.fn(async () => {}), getConfig: vi.fn((_key: string): Record<string, unknown> => ({})), saveConfig: vi.fn(async () => {}),
}));
vi.mock("./service", () => ({ extensionService: service }));
vi.mock("../components/UiPrimitives", async () => {
  const actual = await vi.importActual<typeof import("../components/UiPrimitives")>("../components/UiPrimitives");
  return { ...actual, Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? <section>{children}</section> : null };
});
import { ExtensionSettings } from "./ExtensionSettings";
import { ExtensionMount } from "./ExtensionMount";

const manifest = (kind: "plugin" | "theme"): ExtensionManifest => ({ id: kind, name: `${kind} example`, description: `${kind} description`, author: "Author", version: "1.0.0", kind, apiVersion: 1, minAppVersion: "1.0.0", platforms: ["web"] });
let renderer: ReactTestRenderer | undefined;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  service.getConfig.mockReturnValue({});
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  state.snapshot = { preferences: { version: 1, sources: [], installed: Object.fromEntries((["plugin", "theme"] as const).map((kind) => [`official:${kind}`, { key: `official:${kind}`, sourceId: "official", manifest: manifest(kind), sha256: "a".repeat(64), enabled: true, installedAt: "2026-11-02T00:00:00Z" }])), removed: {}, activeTheme: null, autoCheckUpdates: true, autoUpdate: false }, catalog: (["plugin", "theme"] as const).map((kind) => ({ sourceId: "official", manifest: manifest(kind), downloadUrl: `https://example.com/${kind}.zip`, sha256: "a".repeat(64) })), updates: {}, status: {}, busy: false, error: "", safeMode: false, settingsPages: [], views: [], launcherStatus: {} };
});
afterEach(async () => { if (renderer) await act(async () => renderer!.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

describe("extension settings surfaces", () => {
  it("leaves navigation, imports and recovery available while background checks run", async () => {
    state.snapshot.catalogLoading = true; state.snapshot.checkingUpdates = true;
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    const buttons = renderer!.root.findAllByType("button");
    for (const label of ["Browse market", "Import", "Manage sources"]) {
      expect(buttons.find(button => button.children.includes(label))?.props.disabled).not.toBe(true);
    }
    expect(renderer!.root.findByProps({ "aria-label": "Restricted mode" }).props.disabled).not.toBe(true);
    expect(renderer!.root.findByProps({ "aria-label": "Enable plugin example" }).props.disabled).not.toBe(true);
    const check = buttons.find(button => button.children.includes("Check updates"));
    expect(check?.props.disabled).toBe(true);
    expect(check?.props["aria-busy"]).toBe(true);
  });
  it("renders installed and default-source states as text instead of disabled buttons", async () => {
    state.snapshot.preferences.sources = [{ id: "official", name: "Community", url: "https://example.com/catalog.json" }];
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Manage sources"))!.props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).toContain("Default source");
    expect(renderer!.root.findAllByType("button").some(button => button.children.includes("Default source"))).toBe(false);
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Back to plugins"))!.props.onClick());
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Browse market"))!.props.onClick());
    expect(renderer!.root.findAllByType("button").some(button => button.children.includes("Installed"))).toBe(false);
    expect(renderer!.root.findAllByType("button").some(button => button.children.includes("Manage"))).toBe(true);
  });
  it("shows offline catalog status and the last successful check when no updates are available", async () => {
    state.snapshot.catalogStatus = "offline";
    state.snapshot.catalogLastSuccessAt = "2026-12-03T01:00:00.000Z";
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    const output = JSON.stringify(renderer!.toJSON());
    expect(output).toContain("Using the offline catalog; results may be outdated");
    expect(output).toContain("Last successful check:");
    expect(output).not.toContain("Update all");
  });
  it("keeps plugins and themes in their own installed and market lists", async () => {
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    expect(JSON.stringify(renderer!.toJSON())).toContain("plugin example");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("theme example");
    const browse = renderer!.root.findAllByType("button").find((button) => button.children.includes("Browse market"))!;
    await act(async () => browse.props.onClick());
    expect(service.refreshCatalog).toHaveBeenCalledOnce();
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("theme example");
    await act(async () => renderer!.update(<ExtensionSettings lang="en" kind="theme" />));
    expect(JSON.stringify(renderer!.toJSON())).toContain("theme example");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Restricted mode");
  });
  it("opens Appearance with the existing public catalog inline, defaulting to verified featured IDs", async () => {
    state.snapshot.preferences.installed = {};
    state.snapshot.catalog = [
      ["official", "glass-copy", "A Glass"], ["community", "retro-98", "A Win98 copy"], ["official", "liquid-glass", "Liquid Glass"],
      ["official", "neumorphic", "Neumorphism"], ["official", "retro-98", "Retro 98"],
    ].map(([sourceId, id, name]) => ({ sourceId, downloadUrl: "https://example.com/theme.zip", sha256: "a".repeat(64),
      manifest: { ...manifest("theme"), id, name, ...(id === "liquid-glass" ? { surfaceEngine: "liquid-glass" as const, description: "Frost Glass" } : {}) } }));
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="theme" appearanceCatalog />); });
    const offerings = () => renderer!.root.findAllByProps({ className: "df-extension-market-open" }).map(row => row.props["aria-label"]);
    expect(service.refreshCatalog).toHaveBeenCalledOnce();
    expect(service.install).not.toHaveBeenCalled();
    expect(offerings().slice(0, 3)).toEqual(["View Retro 98", "View Neumorphism", "View Liquid Glass"]);
    const sort = renderer!.root.findAllByType("select").find(node => node.props["aria-label"] === "Sort market")!;
    await act(async () => sort.props.onChange({ target: { value: "name" } }));
    expect(offerings()[0]).toBe("View A Glass");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Frost Glass");
    const current = renderer!.root.findAllByType("select").find(node => node.props["aria-label"] === "Current theme")!;
    expect(current.findAllByType("option").map(option => option.children.join(""))).toEqual(["NavoPath default"]);
  });
  it("shows update all only for available updates and delegates the batch to the host", async () => {
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    const findButtons = (label: string) => renderer!.root.findAllByType("button").filter(button => button.children.includes(label));
    expect(findButtons("Update all")).toHaveLength(0);
    state.snapshot = { ...state.snapshot, updates: { "official:plugin": { ...state.snapshot.catalog[0], manifest: { ...manifest("plugin"), version: "1.1.0" } }, "official:theme": state.snapshot.catalog[1] } };
    await act(async () => renderer!.update(<ExtensionSettings lang="en" kind="plugin" />));
    await act(async () => findButtons("Browse market")[0].props.onClick());
    expect(findButtons("Update all")).toHaveLength(2);
    await act(async () => findButtons("Update all").at(-1)!.props.onClick());
    expect(service.updateAll).toHaveBeenCalledWith("plugin");
    state.snapshot = { ...state.snapshot, updateBatch: { kind: "plugin", total: 1, processed: 0, updated: 0, skipped: 0, failures: [], current: "official:plugin", running: true } };
    await act(async () => renderer!.update(<ExtensionSettings lang="en" kind="plugin" />));
    expect(findButtons("Update all")).toHaveLength(0);
    expect(renderer!.root.findAllByType("progress").length).toBeGreaterThan(0);
  });
  it("keeps search, tier, counts and reset working in the shared market toolbar", async () => {
    state.snapshot.catalog.push({ ...state.snapshot.catalog[0], manifest: { ...manifest("plugin"), id: "habits", name: "Habit journal" } });
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" openMarket />); });
    const view = (name: string) => renderer!.root.findAllByProps({ "aria-label": "View " + name }).length;
    const search = () => renderer!.root.findAll(node => node.type === "input" && node.props["aria-label"] === "Search extensions").at(-1)!;
    const category = () => renderer!.root.findAll(node => node.type === "select" && node.props["aria-label"] === "Plugin category")[0];
    const count = () => renderer!.root.findByProps({ className: "df-extension-market-count" }).children.join("");
    expect(count()).toBe("2 plugins");
    await act(async () => category().props.onChange({ target: { value: "official" } }));
    expect(view("Habit journal")).toBe(1);
    expect(view("plugin example")).toBe(0);
    expect(count()).toBe("1 plugin");
    await act(async () => search().props.onChange({ target: { value: "nothing here" } }));
    expect(count()).toBe("0 plugins");
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Clear filters"))!.props.onClick());
    expect(count()).toBe("2 plugins");
    expect(search().props.value).toBe("");
    expect(category().props.value).toBe("all");
  });
  it("filters the market to installed packages and opens a plugin's details", async () => {
    state.snapshot.catalog.push({ ...state.snapshot.catalog[0], manifest: { ...manifest("plugin"), id: "extra", name: "Extra plugin" } });
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Browse market"))!.props.onClick());
    expect(renderer!.root.findAllByProps({ "aria-label": "View Extra plugin" })).toHaveLength(1);
    await act(async () => renderer!.root.findByProps({ "aria-label": "Installed only", role: "switch" }).props.onClick());
    expect(renderer!.root.findAllByProps({ "aria-label": "View Extra plugin" })).toHaveLength(0);
    await act(async () => renderer!.root.findByProps({ "aria-label": "View plugin example" }).props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).toContain("Requires NavoPath");
  });
  it("opens the setting page selected by the sidebar and returns through its navigation callback", async () => {
    const onSelectPage = vi.fn();
    state.snapshot.settingsPages = [{ id: "weather-options", owner: "official:plugin", name: "Weather options", mount: vi.fn() }];
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" settingsPageId="weather-options" onSelectPage={onSelectPage} />); });
    expect(JSON.stringify(renderer!.toJSON())).toContain("Weather options");
    await act(async () => renderer!.root.findAllByType("button").find(button => button.children.includes("Back to plugins"))!.props.onClick());
    expect(onSelectPage).toHaveBeenCalledWith(null);
  });

  it("exposes and saves overlap opacity for the bundled package with no settings declaration", async () => {
    const { default: installedPackage } = await import("../../public/extensions/packages/class-timetable.navopackage.json");
    const key = "official:class-timetable";
    expect(installedPackage.manifest.id).toBe("class-timetable");
    expect(installedPackage.manifest).not.toHaveProperty("settingsOptions");
    state.snapshot.preferences.installed[key] = {
      ...state.snapshot.preferences.installed["official:plugin"], key,
      manifest: { ...manifest("plugin"), ...installedPackage.manifest } as ExtensionManifest,
    };
    service.getConfig.mockImplementation(owner => owner === key ? { overlapTaskOpacity: 90 } : {});
    await act(async () => { renderer = create(<ExtensionSettings lang="zh" kind="plugin" settingsOwner={key} />); });
    const control = renderer!.root.findAllByType("select").find(node => node.props["aria-label"] === "重叠任务不透明度")!;
    expect(control.props.value).toBe("90");
    await act(async () => control.props.onChange({ target: { value: "80" } }));
    expect(service.saveConfig).toHaveBeenCalledWith(key, { overlapTaskOpacity: 80 });
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("未提供可配置选项");
    expect(renderer!.root.findByProps({ "data-settings-anchor": "plugin-option-overlapTaskOpacity" })).toBeTruthy();
  });

  it("renders declared plugin options using the host controls and saves only their config keys", async () => {
    state.snapshot.preferences.installed["official:plugin"].manifest.settingsOptions = [{ key: "compact", label: "Compact display", type: "boolean", default: false }];
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    await act(async () => renderer!.root.findByProps({ "aria-label": "plugin example settings" }).props.onClick());
    await act(async () => renderer!.root.findByProps({ "aria-label": "Compact display", role: "switch" }).props.onClick());
    expect(service.saveConfig).toHaveBeenCalledWith("official:plugin", { compact: true });
  });
  it("routes management settings directly to the plugin owner when a host supplies navigation", async () => {
    const onSelectOwner = vi.fn();
    state.snapshot.preferences.installed["official:plugin"].manifest.settingsOptions = [{ key: "compact", label: "Compact display", type: "boolean", default: false }];
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" onSelectOwner={onSelectOwner} />); });
    await act(async () => renderer!.root.findByProps({ "aria-label": "plugin example settings" }).props.onClick());
    expect(onSelectOwner).toHaveBeenCalledWith("official:plugin");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Compact display");
    await act(async () => renderer!.update(<ExtensionSettings lang="en" kind="plugin" settingsOwner="official:plugin" />));
    expect(JSON.stringify(renderer!.toJSON())).toContain("Compact display");
    expect(renderer!.root.findByProps({ "data-settings-anchor": "plugin-option-compact" })).toBeTruthy();
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Installed plugins");
  });
  it("shows curated official and community sections without trusting author metadata", async () => {
    const metrics = { ...manifest("plugin"), id: "metrics", name: "Metrics" };
    state.snapshot.catalog.push({ ...state.snapshot.catalog[0], manifest: metrics }, { ...state.snapshot.catalog[0], sourceId: "imported", manifest: { ...metrics, name: "Untrusted Metrics" } });
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" openMarket />); });
    const official = renderer!.root.findByProps({ "aria-label": "Official plugins", className: "df-extension-tier" });
    expect(official.findAllByProps({ "aria-label": "View Metrics" })).toHaveLength(1);
    expect(official.findAllByProps({ "aria-label": "View Untrusted Metrics" })).toHaveLength(0);
    expect(renderer!.root.findAllByProps({ "aria-label": "View Untrusted Metrics" })).toHaveLength(1);
  });
  it("uses translated curated names throughout Chinese settings and keeps original names searchable", async () => {
    const timetable = { ...manifest("plugin"), id: "class-timetable", name: "Class Timetable" };
    const entry = { ...state.snapshot.catalog[0], manifest: timetable };
    state.snapshot.catalog.push(entry, { ...entry, sourceId: "imported", manifest: { ...timetable, name: "Custom Timetable" } });
    state.snapshot.preferences.installed["official:class-timetable"] = {
      ...state.snapshot.preferences.installed["official:plugin"], key: "official:class-timetable", manifest: timetable,
    };
    await act(async () => { renderer = create(<ExtensionSettings lang="zh" kind="plugin" />); });
    expect(renderer!.root.findByProps({ "aria-label": "启用 课表", role: "switch" })).toBeTruthy();
    await act(async () => renderer!.update(<ExtensionSettings lang="zh" kind="plugin" settingsOwner="official:class-timetable" />));
    expect(renderer!.root.findByProps({ "aria-label": "课表", className: "df-extensions" })).toBeTruthy();
    await act(async () => renderer!.update(<ExtensionSettings lang="zh" kind="plugin" openMarket />));
    expect(renderer!.root.findByProps({ "aria-label": "查看 Custom Timetable" })).toBeTruthy();
    expect(renderer!.root.findByProps({ "aria-label": "查看 课表" })).toBeTruthy();
    const search = renderer!.root.findAllByType("input").filter(input => input.props["aria-label"] === "搜索扩展").at(-1)!;
    for (const query of ["Class Timetable", "课表"]) {
      await act(async () => search.props.onChange({ target: { value: query }, currentTarget: { value: query } }));
      expect(renderer!.root.findByProps({ "aria-label": "查看 课表" })).toBeTruthy();
      expect(renderer!.root.findAllByProps({ "aria-label": "查看 Custom Timetable" })).toHaveLength(0);
    }
  });
  it("opens the existing market from a direct navigation target", async () => {
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" openMarket />); });
    expect(service.refreshCatalog).toHaveBeenCalledOnce();
    expect(JSON.stringify(renderer!.toJSON())).toContain("Plugin market");
  });
  it("shows native plugin preferences directly below the installed plugin row", async () => {
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" inlineSettings={{ "official:plugin": <p>Native options</p> }} />); });
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Native options");
    await act(async () => renderer!.root.findByProps({ "aria-label": "plugin example settings" }).props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).toContain("Native options");
    await act(async () => renderer!.root.findByProps({ "aria-label": "plugin example settings" }).props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("Native options");
  });

  it("passes the current package kind to file imports", async () => {
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="theme" />); });
    const file = { name: "paper.navopackage.json" };
    const target = { files: [file], value: "paper.navopackage.json" };
    await act(async () => renderer!.root.findByProps({ type: "file" }).props.onChange({ target }));
    expect(service.importFile).toHaveBeenCalledWith(file, "theme");
    expect(target.value).toBe("");
  });

  it("disables plugin activation while restricted mode is on", async () => {
    state.snapshot.safeMode = true;
    await act(async () => { renderer = create(<ExtensionSettings lang="en" kind="plugin" />); });
    expect(renderer!.root.findByProps({ "aria-label": "Enable plugin example" }).props.disabled).toBe(true);
  });

  it("cleans up a mounted settings contribution exactly once", async () => {
    const dispose = vi.fn();
    const mount = vi.fn(() => dispose);
    const root = { remove: vi.fn() };
    Object.assign(document, { createElement: vi.fn(() => root) });
    const element = { replaceChildren: vi.fn() };
    const contribution: ExtensionContribution = { id: "page", owner: "plugin", name: "Options", mount };
    await act(async () => { renderer = create(<ExtensionMount contribution={contribution} />, { createNodeMock: () => element }); });
    expect(mount).toHaveBeenCalledWith(root);
    expect(element.replaceChildren).toHaveBeenCalledWith(root);
    await act(async () => renderer!.unmount()); renderer = undefined;
    expect(dispose).toHaveBeenCalledOnce();
    expect(element.replaceChildren).toHaveBeenCalledOnce();
    expect(root.remove).toHaveBeenCalledOnce();
  });

  it("matches Chinese localized descriptions and aliases when searching the plugin market", async () => {
    state.snapshot.catalog = [{
      sourceId: "official",
      downloadUrl: "https://example.com/pomodoro.zip",
      sha256: "a".repeat(64),
      manifest: { ...manifest("plugin"), id: "pomodoro", name: "Pomodoro", description: "Focus sessions and breaks" },
    }];
    await act(async () => { renderer = create(<ExtensionSettings lang="zh" kind="plugin" openMarket />); });
    const search = () => renderer!.root.findAll(node => node.type === "input" && node.props["aria-label"] === "搜索扩展").at(-1)!;
    await act(async () => search().props.onChange({ target: { value: "计时" } }));
    expect(renderer!.root.findByProps({ className: "df-extension-market-count" }).children.join("")).toBe("1 个插件");
    await act(async () => search().props.onChange({ target: { value: "专注" } }));
    expect(renderer!.root.findByProps({ className: "df-extension-market-count" }).children.join("")).toBe("1 个插件");
  });
});
