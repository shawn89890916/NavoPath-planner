import { ExtensionService } from "../src/extensions/serviceCore.ts";
import { defaultExtensionPreferences } from "../src/extensions/packages.ts";
import { getBundledExtension } from "../src/extensions/officialCatalog.ts";
import { EXTENDED_PLUGIN_RELEASE_CATALOG_URL } from "../src/extensions/previewCatalogV2.ts";
import { emitPluginEvent } from "../src/extensions/runtime.ts";
import { cachePut } from "../src/extensions/cache.ts";

const assert = (value, message) => { if (!value) throw Error(message); };
async function waitFor(check, message) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error(message);
}

export async function exerciseDailyOverview() {
  const key = "official:daily-overview";
  const originalFetch = window.fetch.bind(window);
  const { catalog, artifacts } = await (await originalFetch("/__daily_overview_fixture")).json();
  const entry = catalog.packages[0];
  const bundled = getBundledExtension("daily-overview");
  const bytes = await (await originalFetch("/extensions/packages/daily-overview.navopackage.json")).arrayBuffer();
  await cachePut("account:preview:package:" + bundled.sha256, new Uint8Array(bytes));
  window.fetch = (input, options) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    if (url.origin + url.pathname === EXTENDED_PLUGIN_RELEASE_CATALOG_URL) {
      return Promise.resolve(Response.json({ ...catalog, packages: [], packagesBeta153: catalog.packages }));
    }
    if (url.href === entry.downloadUrl) return Promise.resolve(new Response(artifacts[0].data));
    if (url.pathname.endsWith("/catalog.json")) return Promise.resolve(Response.json({ version: 1, packages: [] }));
    if (url.origin === location.origin) return originalFetch(input, options);
    return Promise.resolve(new Response(null, { status: 404 }));
  };
  const now = new Date();
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  let data = {
    tasks: [{ id: "today", title: "Today fixture", plannedForDate: date, projectId: "project", completed: false },
      { id: "overdue", title: "Overdue fixture", dueDate: "2000-01-01", completed: false },
      { id: "hidden", title: "Completed fixture", plannedForDate: date, completed: true }],
    projects: [{ id: "project", title: "Fixture project" }],
    events: [{ id: "event", title: "Calendar fixture", date }],
  };
  let settings = {
    language: "en",
    extensions: {
      ...defaultExtensionPreferences(), autoCheckUpdates: false,
      installed: { [key]: { ...bundled, key, sourceId: "official", enabled: true, installedAt: now.toISOString() } },
      migratedLegacy: true, migratedPlanningViews: true, migratedShelfViews: true, migratedNativeFeatures: true,
      migratedDesktopWidget: true, migratedCloudDriveSync: true,
    },
  };
  const notices = [];
  const host = {
    getData: () => data, saveData() { throw Error("Daily Overview tried to write planner data"); },
    getSettings: () => settings, saveSettings: async patch => { settings = { ...settings, ...patch }; },
    getAccountId: () => null, toast: message => notices.push(message), internal: {},
  };
  const service = new ExtensionService();
  const root = document.body.appendChild(document.createElement("div"));
  const find = () => service.getSnapshot().views.find(view => view.owner === key);
  try {
    await service.configure(host);
    await service.checkUpdates();
    assert(service.getSnapshot().updates[key]?.sha256 === entry.sha256, "Daily Overview update missing");
    await service.update(key);
    assert(service.getSnapshot().preferences.installed[key].manifest.apiVersion === 2, "Daily Overview did not update");
    await find().mount(root);
    await waitFor(() => root.textContent.includes("Calendar fixture"), "Daily Overview did not render");
    assert(root.textContent.includes("Today fixture · Fixture project") && root.textContent.includes("Overdue fixture") &&
      !root.textContent.includes("Completed fixture"), "Daily Overview changed the task selection");
    await service.executeCommand(key + ":summary");
    assert(notices.at(-1) === "1 today · 1 overdue · 1 calendar", "Summary command changed");
    data = { ...data, events: [{ ...data.events[0], title: "Updated calendar fixture" }] };
    emitPluginEvent("data:changed", data);
    await waitFor(() => root.textContent.includes("Updated calendar fixture"), "Mounted view did not update");
    await service.rollback(key);
    assert(root.childElementCount === 0 && service.getSnapshot().preferences.installed[key].manifest.apiVersion === 1,
      "Rollback did not clean up and restore the legacy plugin");
    await service.toggle(key, false);
    assert(!find(), "Disable left an overview page");
    let removed = false;
    try { await service.executeCommand(key + ":summary"); } catch { removed = true; }
    assert(removed, "Disable left a summary command");
    return { cleanup: true, migration: true, readOnly: true, liveRefresh: true, calendar: true, width: window.innerWidth };
  } finally {
    await service.configure(null);
    root.remove();
    window.fetch = originalFetch;
  }
}
