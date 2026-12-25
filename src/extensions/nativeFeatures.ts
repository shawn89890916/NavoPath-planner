import type { ExtensionSnapshot } from "./types";

/** Host-backed contributions use the same activation and disposal as other plugins. */
export const nativeFeatureIds: readonly string[] = ["habits", "engagement", "navo-ai", "desktop-widget", "cloud-drive-sync", "reading"];
export function nativeFeatureActive(snapshot: ExtensionSnapshot, id: string): boolean {
  return !snapshot.safeMode && snapshot.preferences.installed[`official:${id}`]?.enabled === true && snapshot.nativeFeatures?.includes(id) === true;
}

/** Keep the launcher in place during startup without enabling an unloaded plugin. */
export function aiLauncherPending(snapshot: ExtensionSnapshot, ready: boolean, saved?: ExtensionSnapshot["preferences"]): boolean {
  if (ready || snapshot.safeMode) return false;
  const key = "official:navo-ai";
  const prefs = snapshot.preferences;
  if (prefs.removed[key] || saved?.removed[key]) return false;
  const installed = prefs.installed[key] ?? saved?.installed[key];
  return installed ? installed.enabled : !prefs.migratedNativeFeatures && !saved?.migratedNativeFeatures;
}

export function metricsPluginActive(snapshot: ExtensionSnapshot): boolean {
  return !snapshot.safeMode && snapshot.preferences.installed["official:metrics"]?.enabled === true && snapshot.views.some(view => view.owner === "official:metrics" && view.nativeMode === "metrics");
}

/** Keep timetable loading state visible until the plugin finishes booting so the timeline does not flash empty. */
export function courseBackgroundsPending(snapshot: ExtensionSnapshot, ready: boolean, saved?: ExtensionSnapshot["preferences"]): boolean {
  if (ready || snapshot.safeMode) return false;
  const key = "official:class-timetable";
  const prefs = snapshot.preferences;
  if (prefs.removed[key] || saved?.removed[key]) return false;
  const installed = prefs.installed[key] ?? saved?.installed[key];
  return Boolean(installed?.enabled);
}
