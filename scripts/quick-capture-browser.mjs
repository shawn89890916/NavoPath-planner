import { ExtensionService } from "../src/extensions/serviceCore.ts";
import { defaultExtensionPreferences } from "../src/extensions/packages.ts";
import { getBundledExtension } from "../src/extensions/officialCatalog.ts";
import { EXTENDED_PLUGIN_RELEASE_CATALOG_URL } from "../src/extensions/previewCatalogV2.ts";
import { executePluginTask } from "../src/extensions/pluginTaskCommands.ts";
import { captureTaskUndo } from "../src/utils/taskUndo.ts";
import { undoTaskChanges } from "../src/utils/taskUndoRestore.ts";
import { emitPluginEvent } from "../src/extensions/runtime.ts";
import { cachePut } from "../src/extensions/cache.ts";

const assert = (condition, message) => { if (!condition) throw Error(message); };
async function waitFor(check, message) {
  for (let i = 0; i < 100; i++) {
    const result = check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error(message);
}

export async function exerciseQuickCapture() {
  const nativeFetch = window.fetch.bind(window);
  const { catalog, artifacts } = await (await nativeFetch("/__quick_capture_fixture")).json();
  const entry = catalog.packages[0], key = "official:quick-capture", date = "2026-12-01", now = date + "T09:00:00.000Z";
  const bundled = getBundledExtension("quick-capture");
  const legacy = new Uint8Array(await (await nativeFetch("/extensions/packages/quick-capture.navopackage.json")).arrayBuffer());
  await cachePut("account:preview:package:" + bundled.sha256, legacy);
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    if (url.href === entry.downloadUrl) return new Response(artifacts[0].data);
    if (url.origin + url.pathname === EXTENDED_PLUGIN_RELEASE_CATALOG_URL) {
      return Response.json({ ...catalog, packages: [], packagesBeta152: catalog.packages });
    }
    if (url.pathname.endsWith("/catalog.json")) return Response.json({ version: 1, packages: [] });
    if (url.origin === location.origin) return nativeFetch(input, options);
    return new Response(null, { status: 404 });
  };

  const project = { id: "default", title: "Existing project", category: "exam", completed: false, notes: "", createdAt: now, updatedAt: now };
  let data = { tasks: [], projects: [project, { ...project, id: "archived", title: "Archived", completed: true }, { ...project, id: "other", title: "Other project" }], timeEntries: [] };
  const installed = { ...bundled, key, sourceId: "official", enabled: true, installedAt: now };
  let settings = {
    language: "en",
    extensionConfigs: { [key]: { defaultProjectId: project.id } },
    extensions: {
      ...defaultExtensionPreferences(), installed: { [key]: installed }, autoCheckUpdates: false,
      migratedLegacy: true, migratedPlanningViews: true, migratedShelfViews: true, migratedNativeFeatures: true,
      migratedDesktopWidget: true, migratedCloudDriveSync: true,
    },
  };
  let undo;
  const saveData = async next => { data = next; emitPluginEvent("data:changed", data); };
  const host = {
    getData: () => data, saveData,
    getSettings: () => settings, saveSettings: async patch => { settings = { ...settings, ...patch }; },
    getAccountId: () => null, toast() {}, internal: {},
    executePluginTask: (owner, command, active) => executePluginTask(owner, command, {
      active, current: () => data, now: () => now, today: () => date,
      save: async next => { undo = captureTaskUndo(data, next); await saveData(next); },
    }),
  };
  const service = new ExtensionService();
  const panel = document.body.appendChild(document.createElement("section"));
  const preferences = document.body.appendChild(document.createElement("section"));
  const view = () => service.getSnapshot().views.find(item => item.owner === key);
  const settingsPage = () => service.getSnapshot().settingsPages.find(item => item.owner === key);
  const ready = root => waitFor(() => root.querySelector("select:enabled"), "Project picker did not load");

  try {
    await service.configure(host);
    assert(view() && settingsPage(), "Existing V1 package did not activate");
    await service.checkUpdates();
    assert(service.getSnapshot().updates[key]?.sha256 === entry.sha256, "Official V2 update not found");
    await service.update(key);
    assert(service.getSnapshot().preferences.installed[key].manifest.apiVersion === 2, "V2 update did not install");
    await view().mount(panel);
    const picker = await ready(panel);
    assert(picker.value === "default" && !picker.querySelector('[value="archived"]'), "Existing default or archived project filtering failed");
    panel.querySelector("input").value = "Quick Capture fixture";
    panel.querySelector("form").requestSubmit();
    panel.querySelector("form").requestSubmit();
    await waitFor(() => panel.textContent.includes("Added to today"), "Capture did not acknowledge success");
    assert(data.tasks.length === 1, "Double submission made duplicate tasks");
    const task = data.tasks[0];
    assert(task.projectId === "default" && task.category === "exam" && task.plannedForDate === date &&
      task.workflowStatus === "backlog" && task.executionLane === "candidate" && task.estimatedHours === undefined,
    "Core candidate fields changed");
    await saveData(undoTaskChanges(data, undo));
    assert(data.tasks.length === 0, "Core undo did not remove the capture");

    await saveData({ ...data, projects: data.projects.map(item => item.id === "default" ? { ...item, completed: true } : item) });
    await waitFor(() => !picker.querySelector('[value="default"]'), "Archived project remained in mounted picker");
    assert(picker.value === "", "Archived default was still selected");
    await settingsPage().mount(preferences);
    const setting = await ready(preferences);
    setting.value = "other";
    setting.dispatchEvent(new Event("change"));
    await waitFor(() => !setting.disabled && settings.extensionConfigs[key].defaultProjectId === "other", "New default did not save");
    await service.rollback(key);
    assert(panel.childElementCount === 0 && preferences.childElementCount === 0, "V2 contributed DOM survived rollback");
    assert(service.getSnapshot().preferences.installed[key].manifest.apiVersion === 1, "Rollback did not restore V1");
    await view().mount(panel);
    assert(panel.querySelector("select")?.value === "other", "V1 did not read the saved V2 setting");
    await service.toggle(key, false);
    assert(!view() && !settingsPage(), "Disable left plugin contributions registered");
    await service.uninstall(key);
    assert(settings.extensionConfigs[key].defaultProjectId === "other", "Uninstall removed the default setting");
    return { migration: true, candidate: true, undo: true, archiveFilter: true, rollback: true, cleanup: true, width: window.innerWidth };
  } finally {
    await service.configure(null);
    window.fetch = nativeFetch;
    panel.remove();
    preferences.remove();
  }
}
