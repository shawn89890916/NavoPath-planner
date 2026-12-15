import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersions } from "../src/extensions/packages.ts";
import { EXTENDED_PLUGIN_MIN_APP, EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL, PROJECT_SETTINGS_MIN_APP, DAILY_OVERVIEW_MIN_APP, TASK_LIST_MIN_APP, TASK_BOARDS_MIN_APP, TIMELINE_PRESETS_MIN_APP, TIMER_MODE_MIN_APP, FOCUS_AND_DEADLINE_MIN_APP, HABIT_RECURRENCE_MIN_APP, HABIT_EDITOR_MIN_APP, readV2PreviewCatalog } from "../src/extensions/previewCatalogV2.ts";
import { buildPreviewCatalog, MAX_PREVIEW_PACKAGE_BYTES } from "./build-plugin-preview.mjs";

const base = new URL("./", PLUGIN_RELEASE_CATALOG_URL).href;
const empty = { version: 2, name: "NavoPath Plugin Runtime 2", packages: [] };

function entries(catalog) {
  return readV2PreviewCatalog(catalog, PLUGIN_RELEASE_CATALOG_URL)
    .map(({ manifest, downloadUrl, sha256 }) => ({ manifest, downloadUrl, sha256 }));
}

export function mergePluginRelease(currentCatalog, candidateCatalog) {
  const current = entries(currentCatalog);
  const candidates = entries(candidateCatalog);
  if (candidates.length !== 1) throw Error("Release requires exactly one plugin");
  const [next] = candidates;
  const id = next.manifest.id;
  const previous = current.find(entry => entry.manifest.id === id);
  if (previous) {
    const order = compareVersions(next.manifest.version, previous.manifest.version);
    if (order < 0) throw Error("Plugin version must advance");
    if (order === 0) {
      if (previous.sha256 !== next.sha256) throw Error("Published plugin versions are immutable");
      return currentCatalog;
    }
  }
  const packages = [...current.filter(entry => entry.manifest.id !== id), next];
  packages.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
  return { ...currentCatalog, ...empty, packages };
}

function releaseCatalogFile(manifest) {
  const extendedFile = new URL(EXTENDED_PLUGIN_RELEASE_CATALOG_URL).pathname.split("/").at(-1);
  if (manifest.permissions?.some(permission => permission === "timer.mode" || permission === "timer.focusPreset")) {
    const isMode = manifest.permissions.includes("timer.mode");
    const isPreset = manifest.permissions.includes("timer.focusPreset");
    const pomodoro = isMode && manifest.id === "pomodoro";
    const next = !isPreset && isMode && manifest.id === "countdown" || !isMode && isPreset && manifest.id === "flowtime";
    const minApp = pomodoro && isPreset ? "2.2.0-beta.20" : pomodoro ? TIMER_MODE_MIN_APP : FOCUS_AND_DEADLINE_MIN_APP;
    if ((!pomodoro && !next) || compareVersions(manifest.minAppVersion, minApp) < 0) {
      throw Error("Timer contributions require a matching official plugin and compatible NavoPath host");
    }
    return { file: extendedFile, field: pomodoro ? "packagesV2Beta23" : "packagesV2Beta25" };
  }
  if (manifest.permissions?.some(permission => permission.startsWith("recurrence."))) {
    const editor = manifest.permissions.includes("recurrence.editor");
    const minimum = editor ? HABIT_EDITOR_MIN_APP : HABIT_RECURRENCE_MIN_APP;
    if (manifest.id !== "habits" || !manifest.permissions.includes("recurrence.rule") || compareVersions(manifest.minAppVersion, minimum) < 0) {
      throw Error("Recurrence rules require the official Habits package and a compatible NavoPath host");
    }
    return { file: extendedFile, field: editor ? "packagesV2Beta32" : "packagesV2Beta30" };
  }
  if (manifest.permissions?.includes("ui.timelinePresets")) {
    if (manifest.id !== "schedule-templates" || compareVersions(manifest.minAppVersion, TIMELINE_PRESETS_MIN_APP) < 0) {
      throw Error("Timeline presets require the official Schedule Templates package and a compatible NavoPath host");
    }
    return { file: extendedFile, field: "packagesV2Beta20" };
  }
  if (manifest.permissions?.includes("ui.taskBoard")) {
    if (!["kanban", "matrix"].includes(manifest.id) || compareVersions(manifest.minAppVersion, TASK_BOARDS_MIN_APP) < 0) {
      throw Error("Task board contributions require the official Kanban or Matrix package and NavoPath 2.0.0 Beta 19 or later");
    }
    return { file: extendedFile, field: "packagesV2Beta19" };
  }
  if (manifest.permissions?.includes("ui.taskList")) {
    if (manifest.id !== "list" || compareVersions(manifest.minAppVersion, TASK_LIST_MIN_APP) < 0) {
      throw Error("Task list contributions require the official List package and NavoPath 2.0.0 Beta 2 or later");
    }
    return { file: extendedFile, field: "packagesV2Beta2" };
  }
  if (manifest.permissions?.some(permission => permission === "workspace.today.read" || permission === "ui.command")) {
    if (compareVersions(manifest.minAppVersion, DAILY_OVERVIEW_MIN_APP) < 0) {
      throw Error("The plugin requests capabilities that require NavoPath Beta 153 or later");
    }
    return { file: extendedFile, field: "packagesBeta153" };
  }
  if (manifest.permissions?.some(permission => permission === "projects.read" || permission.startsWith("settings."))) {
    if (compareVersions(manifest.minAppVersion, PROJECT_SETTINGS_MIN_APP) < 0) {
      throw Error("The plugin requests capabilities that require NavoPath Beta 152 or later");
    }
    return { file: extendedFile, field: "packagesBeta152" };
  }
  const legacy = !manifest.permissions?.some(permission => permission === "connections.weread" || permission === "activity.recordCounter");
  if (legacy) return { file: "catalog-v2.json", field: "packages" };
  if (compareVersions(manifest.minAppVersion, EXTENDED_PLUGIN_MIN_APP) < 0) {
    throw Error("The plugin requests capabilities that require a newer NavoPath host");
  }
  return { file: extendedFile, field: "packages" };
}
function releaseEntries(catalog, field) {
  return field === "packages" ? catalog : { ...catalog, packages: catalog[field] ?? [] };
}

async function readCatalog(file) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; return empty; }
}

async function writeImmutable(destination, bytes) {
  await mkdir(dirname(destination), { recursive: true });
  try { await writeFile(destination, bytes, { flag: "wx" }); }
  catch (error) {
    if (error.code !== "EEXIST" || await readFile(destination, "utf8") !== bytes) throw error;
  }
}

export async function stagePluginRelease(id, dir, candidatePath, releaseTag, options = {}) {
  const { catalog, artifacts } = await buildPreviewCatalog(base, [id]);
  const actual = catalog.packages[0].manifest;
  if (releaseTag !== "plugin-v2/" + actual.id + "/v" + actual.version) throw Error("Release tag and manifest do not match");
  const { file, field } = releaseCatalogFile(actual);
  mergePluginRelease(releaseEntries(await readCatalog(resolve(dir, file)), field), catalog);
  const [{ filename, data }] = artifacts;
  const { extractPluginReleaseNotes } = await import("./changelog-maintain.mjs");
  const changelog = await readFile(options.changelogPath ?? new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const notes = extractPluginReleaseNotes(changelog, actual.id, actual.version);
  await writeImmutable(resolve(dir, filename), data);
  await writeImmutable(resolve(dir, "release-notes", id + "-" + actual.version + ".md"), notes);
  await writeFile(candidatePath, JSON.stringify(catalog, null, 2) + "\n");
  return filename;
}

export async function verifyPublishedPlugin(entry, download = fetch) {
  const response = await download(entry.downloadUrl, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw Error("Published plugin is unavailable: " + response.status);
  const size = Number(response.headers.get("content-length") ?? 0);
  if (size > MAX_PREVIEW_PACKAGE_BYTES) throw Error("Published plugin is oversized");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_PREVIEW_PACKAGE_BYTES || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) {
    throw Error("Published plugin bytes do not match their SHA-256");
  }
}

export async function promotePluginRelease(dir, candidatePath, download = fetch) {
  const candidate = JSON.parse(await readFile(candidatePath, "utf8"));
  const [entry] = entries(candidate);
  if (!entry || candidate.packages.length !== 1) throw Error("Release requires exactly one plugin");
  const { file, field } = releaseCatalogFile(entry.manifest);
  const target = resolve(dir, file);
  const current = await readCatalog(target);
  const selected = releaseEntries(current, field);
  const merged = mergePluginRelease(selected, candidate);
  await verifyPublishedPlugin(entry, download);
  if (merged === selected) return;
  const next = field === "packages" ? merged : { ...current, [field]: merged.packages };
  const pending = target + "." + process.pid;
  await writeFile(pending, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
  await rename(pending, target);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [operation, directory, candidate, id, tag] = process.argv.slice(2);
  if (!directory || !candidate) throw Error("Usage: stage <catalog checkout> <candidate file> <plugin id> <release tag> or promote <catalog checkout> <candidate file>");
  if (operation === "stage") {
    if (!id || !tag) throw Error("Missing plugin id or release tag");
    const filename = await stagePluginRelease(id, directory, candidate, tag);
    console.log("Staged " + basename(filename));
  } else if (operation === "promote") await promotePluginRelease(directory, candidate);
  else throw Error("Expected stage or promote");
}
