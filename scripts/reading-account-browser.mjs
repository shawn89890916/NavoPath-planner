import { createClient } from "@supabase/supabase-js";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ExtensionSettings } from "../src/extensions/ExtensionSettings.tsx";
import { engine, extensionService } from "../src/extensions/service.ts";
import { configureExtensionTransport, getExtensionValue } from "../src/extensions/transport.ts";
import { executePluginTask } from "../src/extensions/pluginTaskCommands.ts";
import { defaultExtensionPreferences } from "../src/extensions/packages.ts";
import { PLUGIN_RELEASE_CATALOG_URL } from "../src/extensions/previewCatalogV2.ts";

const key = "official:reading";
const now = "2026-11-30T00:00:00.000Z";

export async function prepareReadingAccount() {
  const originalFetch = window.fetch.bind(window);
  const { token, account, versions } = await (await originalFetch("/__reading_fixture")).json();
  const remote = createClient(location.origin, token, { accessToken: async () => token });
  const unusedChannel = { on() { return this; }, subscribe() { return this; } };
  const client = {
    rpc: remote.rpc.bind(remote), from: remote.from.bind(remote), storage: remote.storage,
    auth: {
      async getUser() { return { data: { user: { id: account } }, error: null }; },
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
    },
    channel() { return unusedChannel; }, async removeChannel() {},
  };
  const cloud = new URLSearchParams(location.search).has("cloud");
  configureExtensionTransport(client, cloud ? "https://example.com" : location.origin);
  window.desktopApi = { isDesktop: () => true };
  let catalog = versions[0].catalog;
  const packages = new Map(versions.map(({ catalog, artifacts }) => [catalog.packages[0].downloadUrl, artifacts[0].data]));
  let offlineV2Write = false;
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin + url.pathname === PLUGIN_RELEASE_CATALOG_URL) return new Response(JSON.stringify(catalog));
    if (packages.has(url.href)) return new Response(packages.get(url.href));
    if (url.href.startsWith("https://navopath.com/extensions/catalog.json")) return new Response(JSON.stringify({ version: 1, packages: [] }));
    if (offlineV2Write && url.pathname === "/rest/v1/navopath_extension_values" &&
      url.searchParams.get("extension_key") === "eq.v2:official:reading" &&
      (options?.method || (input instanceof Request ? input.method : "GET")) === "PATCH") throw TypeError("V2 connection interrupted");
    if (url.origin === location.origin) return originalFetch(input, options);
    throw new Error("Unexpected fixture request");
  };

  const v1 = { key, sourceId: "official", enabled: false, installedAt: now, sha256: "a".repeat(64),
    manifest: { id: "reading", name: "Reading", description: "Reading v1", author: "NavoPath",
      version: "1.0.0", minAppVersion: "1.0.0", apiVersion: 1, platforms: ["desktop"], kind: "plugin", main: "main.js" } };
  let settings = { language: "en", dayStartTime: "00:00", extensionConfigs: {},
    extensions: { ...defaultExtensionPreferences(), installed: { [key]: v1 },
      autoCheckUpdates: false, migratedLegacy: true, migratedPlanningViews: true, migratedShelfViews: true,
      migratedNativeFeatures: true, migratedDesktopWidget: true, migratedCloudDriveSync: true } };
  let data = { version: 1, importedSeedVersion: "", generatedAt: "", goals: [], projects: [], tasks: [], longTasks: [],
    events: [], notes: [], drafts: [], chat: [], aiMemories: [], timeEntries: [] };
  const host = { getAccountId: () => account, getData: () => data, saveData(next) { data = next; }, getSettings: () => settings,
    saveSettings(patch) { settings = { ...settings, ...patch }; }, toast() {}, internal: {},
    executePluginTask: (owner, command, active) => executePluginTask(owner, command, { active, current: () => data,
      now: () => now, today: () => "2026-11-30", save: async next => { data = next; } }) };
  const service = await engine();
  await extensionService.configure(host);
  const settingsRoot = createRoot(document.body.appendChild(document.createElement("div")));
  settingsRoot.render(createElement(ExtensionSettings, { lang: "en", kind: "plugin" }));

  const view = () => service.getSnapshot().views.find(view => view.owner === key);
  let dispose;
  const root = document.createElement("div");
  document.body.append(root);
  async function openShelf() {
    await dispose?.();
    root.replaceChildren();
    dispose = await view()?.mount(root);
    if (!dispose) throw Error("Reading shelf did not mount: " + (service.getSnapshot().status[key] || "missing view"));
  }

  window.readingAccountFixture = {
    state() {
      const item = service.getSnapshot().preferences.installed[key];
      return { accountMode: service.getSnapshot().readingAccount ?? null, version: item?.manifest.version ?? null, enabled: item?.enabled ?? false, running: Boolean(view()),
        currentError: service.getSnapshot().error, runtimeStatus: service.getSnapshot().status[key], previous: item?.previous?.manifest.version ?? null,
        legacyProtocol: settings.extensions.installed[key]?.manifest.apiVersion, text: root.textContent };
    },
    hasSettingButton(label) { return [...document.querySelectorAll(".df-extensions button")].some(button => button.textContent === label && !button.disabled); },
    clickSettingButton(label) {
      const button = [...document.querySelectorAll(".df-extensions button")].find(button => button.textContent === label && !button.disabled);
      if (!button) throw Error("Missing Reading account action " + label);
      button.click();
    },
    async install() {
      await service.refreshCatalog();
      const entry = service.getSnapshot().catalog.find(row => row.manifest.id === "reading" && row.manifest.apiVersion === 2);
      if (!entry) throw Error("Missing Reading V2 catalog entry");
      await service.install(entry);
    },
    toggle(enabled) { return service.toggle(key, enabled); },
    async update() {
      catalog = versions[1].catalog;
      await service.checkUpdates();
      if (!service.getSnapshot().updates[key]) throw Error("Missing managed Reading update");
      await service.update(key);
    },
    rollbackPackage() { return service.rollback(key); },
    uninstall() { return service.uninstall(key); },
    refresh() { return service.configure(host); },
    focus() { window.dispatchEvent(new Event("focus")); },
    saveOtherSettings() { return service.setPreference({ autoCheckUpdates: false }); },
    openShelf,
    clickAddBook() { [...root.querySelectorAll("button")].find(button => button.textContent === "Add book" && !button.disabled)?.click(); },
    saveBook(title) { const form = root.querySelector("form"); form.querySelector("input").value = title; form.requestSubmit(); },
    canAddBook() { return [...root.querySelectorAll("button")].some(button => button.textContent === "Add book" && !button.disabled); },
    editing() { return Boolean(root.querySelector("form")); },
    setOfflineV2Write(value) { offlineV2Write = value; if (!value) window.dispatchEvent(new Event("online")); },
    captureRecovery() {
      const blobUrl = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
      return new Promise(resolve => {
        URL.createObjectURL = function(blob) {
          if (blob.type === "application/json") void blob.text().then(value => resolve(JSON.parse(value)));
          return blobUrl.call(this, blob);
        };
        HTMLAnchorElement.prototype.click = function() {
          if (this.download !== "navopath-reading-v2-local-edits.json") return click.call(this);
          URL.createObjectURL = blobUrl;
          HTMLAnchorElement.prototype.click = click;
        };
        window.readingAccountFixture.clickSettingButton("Export local edits");
      });
    },
    restoredLibrary() { return getExtensionValue(key, "library-v1", account); },
    async shutdown() { await dispose?.(); settingsRoot.unmount(); await extensionService.configure(null); configureExtensionTransport(null); },
  };
}
