import type { ExtensionService } from "./serviceCore";
import type { ExtensionHost, ExtensionSnapshot } from "./types";
import { defaultExtensionPreferences } from "./packages";

// Keep executable loading, cloud transport and package management off the
// product site's and the initial workspace's critical parsing path.
let implementation: ExtensionService | undefined;
let pending: Promise<ExtensionService> | undefined;
let configureRevision = 0;
const listeners = new Set<() => void>();
let snapshot: ExtensionSnapshot = { preferences: defaultExtensionPreferences(), catalog: [], updates: {}, status: {}, busy: false, error: "", safeMode: false, settingsPages: [], views: [], launcherStatus: {} };
export async function engine() {
  return implementation ?? (pending ??= import("./serviceCore").then(({ ExtensionService }) => {
    implementation = new ExtensionService();
    implementation.subscribe(() => { snapshot = implementation!.getSnapshot(); for (const listener of listeners) listener(); });
    snapshot = implementation.getSnapshot();
    return implementation;
  }));
}
type DeferredMethod = { [K in keyof ExtensionService]: ExtensionService[K] extends (...args: any[]) => Promise<unknown> ? K : never }[keyof ExtensionService];
function deferred<K extends DeferredMethod>(name: K): ExtensionService[K] {
  return ((...args: unknown[]) => engine().then(service => Reflect.apply(service[name], service, args))) as ExtensionService[K];
}
const deferredMethods = [
  "captureBackupData", "restoreBackupData", "prefetchBackupPackages", "retryBackupPackage", "importLocalWorkspaceExtensions", "readReadingLibrary", "writeReadingLibrary",
  "saveConfig", "setSafeMode", "setRuntimeV2Preview", "setPreference", "setCompactPlacement", "refreshCatalog",
  "checkUpdates", "install", "importFile", "installFromUrl", "toggle", "uninstall",
  "rollback", "update", "updateAll", "selectTheme", "addSource", "removeSource",
  "executeCommand",
] as const satisfies readonly DeferredMethod[];
export const extensionService = {
  ...Object.fromEntries(deferredMethods.map(name => [name, deferred(name)])) as Pick<ExtensionService, typeof deferredMethods[number]>,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot: () => snapshot,
  getPluginIcon: (key: string) => implementation?.getPluginIcon(key),
  getLauncherCommands: (owner: string) => implementation?.getLauncherCommands(owner) ?? [],
  isReady: () => implementation?.isReady() ?? false,
  configure: async (host: ExtensionHost | null) => {
    const revision = ++configureRevision;
    if (!host && !implementation && !pending) return;
    const current = await engine();
    if (revision === configureRevision) await current.configure(host);
  },
  getConfig: (key: string) => implementation?.getConfig(key) ?? {},
  getActiveThemeDescriptor: () => implementation?.getActiveThemeDescriptor(),
};
export const areExtensionsReady = () => extensionService.isReady();
