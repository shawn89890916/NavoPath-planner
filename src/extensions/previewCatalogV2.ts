import { compareVersions, isRecord, validateManifest } from "./packages.ts";
import type { CatalogEntry } from "./types";

/** Independent, official, content-addressed preview catalog. Not a sandbox. */
export const PREVIEW_CATALOG_URL = "https://navopath.com/extensions-preview/catalog-v2.json";
export const PLUGIN_RELEASE_CATALOG_URL = "https://raw.githubusercontent.com/shawn89890916/NavoPath-planner/plugin-v2-catalog/catalog-v2.json";
export const EXTENDED_PLUGIN_RELEASE_CATALOG_URL = new URL("catalog-v2-beta150.json", PLUGIN_RELEASE_CATALOG_URL).href;
export const EXTENDED_PLUGIN_MIN_APP = "1.7.0-beta.150";
export const PROJECT_SETTINGS_MIN_APP = "1.7.0-beta.152";
export const DAILY_OVERVIEW_MIN_APP = "1.7.0-beta.153";
export const TASK_LIST_MIN_APP = "2.0.0-beta.2";
export const TASK_BOARDS_MIN_APP = "2.0.0-beta.19";
export const TIMELINE_PRESETS_MIN_APP = "2.0.0-beta.20";
export const TIMER_MODE_MIN_APP = "2.0.0-beta.23";
export const FOCUS_AND_DEADLINE_MIN_APP = "2.0.0-beta.25";
export const HABIT_RECURRENCE_MIN_APP = "2.0.0-beta.30";
export const HABIT_EDITOR_MIN_APP = "2.0.0-beta.32";
/** Separate field so older hosts can continue reading the compatible packages array. */
export function readV2CompatibilityCatalogs(raw: unknown): CatalogEntry[] {
  if (!isRecord(raw) || raw.version !== 2) return [];
  const variants = [
    ["packagesBeta152", PROJECT_SETTINGS_MIN_APP],
    ["packagesBeta153", DAILY_OVERVIEW_MIN_APP],
    ["packagesV2Beta2", TASK_LIST_MIN_APP],
    ["packagesV2Beta19", TASK_BOARDS_MIN_APP],
    ["packagesV2Beta20", TIMELINE_PRESETS_MIN_APP],
    ["packagesV2Beta23", TIMER_MODE_MIN_APP],
    ["packagesV2Beta25", FOCUS_AND_DEADLINE_MIN_APP],
    ["packagesV2Beta30", HABIT_RECURRENCE_MIN_APP],
    ["packagesV2Beta32", HABIT_EDITOR_MIN_APP],
  ] as const;
  return variants.flatMap(([field, minApp]) => {
    if (raw[field] === undefined) return [];
    try {
      return readV2PreviewCatalog({ version: 2, packages: raw[field] }, EXTENDED_PLUGIN_RELEASE_CATALOG_URL)
        .filter(entry => compareVersions(entry.manifest.minAppVersion, minApp) >= 0);
    } catch { return []; }
  });
}
export function readV2PreviewCatalog(raw: unknown, catalogUrl = PREVIEW_CATALOG_URL): CatalogEntry[] {
  if (catalogUrl !== PREVIEW_CATALOG_URL && catalogUrl !== PLUGIN_RELEASE_CATALOG_URL && catalogUrl !== EXTENDED_PLUGIN_RELEASE_CATALOG_URL) throw Error("Untrusted protocol 2 catalog");
  if(!isRecord(raw)||raw.version!==2||!Array.isArray(raw.packages)||raw.packages.length>100)throw Error("Invalid protocol 2 catalog");
  const ids=new Set<string>();
  return raw.packages.map(entry=>{
    if(!isRecord(entry)||typeof entry.sha256!=="string"||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error("Invalid protocol 2 package hash");
    const manifest=validateManifest(entry.manifest);
    if(manifest.apiVersion!==2||ids.has(manifest.id))throw Error("Invalid or duplicate protocol 2 package");
    ids.add(manifest.id);
    const downloadUrl=new URL("packages-v2/"+manifest.id+"-"+manifest.version+"-"+entry.sha256+".navopackage.json",catalogUrl).href;
    if(entry.downloadUrl!==downloadUrl)throw Error("Protocol 2 package must use its official immutable URL");
    return {manifest,sha256:entry.sha256,downloadUrl,sourceId:"official"};
  });
}
