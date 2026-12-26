import type { PortablePluginData, RestoredExtension } from "./backup";
import { replaceTimerModeDuring } from "./timerModeReplacement";
import { nativeFeatureIds } from "./nativeFeatures";
import type { CatalogEntry, Dispose, ExtensionContribution, ExtensionTaskGroup, ExtensionHost, ExtensionKind, ExtensionUpdateBatch, ExtensionCatalogStatus, ExtensionPackage, ExtensionPlatform, ExtensionPreferences, ExtensionSnapshot, InstalledExtension, Mount, NativeShelfViewMode, PluginLauncherStatus } from "./types";
import { compatibility, compareVersions, defaultExtensionPreferences, isRecord, MAX_PACKAGE_BYTES, normalizeExtensionPreferences, readExtensionResponse, readPackage, publicHttps, sha256 } from "./packages";
import { cacheDelete, cacheEntries, cacheGet, cachePut } from "./cache";
import { emitPluginEvent, subscribePluginEvent, loadPlugin, type LoadedPlugin, type RuntimeBridge } from "./runtime";
import { fetchExtensionBytes, getExtensionValue, getPrivatePackage, putPrivatePackage, removeExtensionValue, setExtensionValue, subscribeExtensionValues, versionedBackend } from "./transport";
import { applyExtensionTheme, type ThemeCleanup } from "./theme";
import { getAppHeaderPlugins, moveCompactPlugin } from "./compactDock";
import type { CompactPluginPlacement } from "./model";

type PendingValue = { owner: string; key: string; value: unknown; remove: boolean; id: string };
const retiredCoreIds = new Set(["tree", "activity-history", "countdown", "flowtime"]);
const toolPageMigrations = new Set(["list", "weather", "pomodoro", "schedule-templates", "daily-overview", "quick-capture", "class-timetable"]);
const OFFICIAL_RAW_REPO = "https://raw.githubusercontent.com/shawn89890916/NavoPath-planner/";
const OFFICIAL_RAW = OFFICIAL_RAW_REPO + "main/public/extensions/";
const OFFICIAL_MIRROR = "https://navopath.com/extensions/";
// Current published official catalogs also use desktop-beta and pinned commits.
function approvedPagesPackageMirror(address: string): string | undefined {
  if (!address.startsWith(OFFICIAL_RAW_REPO)) return undefined;
  const suffix = new URL(address).pathname.split("/").slice(3).join("/");
  const match = /^(?:main|desktop-beta|[a-f0-9]{40})\/public\/extensions\/packages\/([a-zA-Z0-9._-]+\.navopackage(?:\.json)?)$/.exec(suffix);
  return match ? OFFICIAL_MIRROR + "packages/" + match[1] : undefined;
}
const SYNC_PLUGIN_ID = "super-productivity-sync";
const DAILY_UPDATE_CHECK = 86_400_000;
const UPGRADE_UPDATE_RETRY = 300_000;
const RUNTIME_V2_PREVIEW_KEY = "account:preview:plugin-runtime-v2";
// Only exact hashes of previously published official packages are eligible for
// cross-source adoption. Manifest author/repository strings alone are not proof.
const trustedSyncHashes = new Set([
  "1f7a4ca92bd42f9f053c9f2a96307757c43390364dfee78201fd5114c96977e6",
  "0faed8855de1529929b5bc5e4dedf6f7b0cb8473396dc92159a6d9e06ead60e5",
  "9dfc5a9fa767994eab19d32c43e2539b8efb1400eceb31a74af6a75657676fed",
]);
// These packages preserve their identity and account-scoped preferences across protocols.
const canMigrateCompatibleTool = (sourceId: string, id: string) =>
  sourceId === "official" && (id === "quick-capture" || id === "daily-overview" || id === "list" || id === "kanban" || id === "matrix" || id === "schedule-templates" || id === "habits" || id === "pomodoro");
const canUseOfficialUpdate = (item: InstalledExtension, entry: CatalogEntry) =>
  (item.manifest.apiVersion === entry.manifest.apiVersion ||
    (entry.manifest.apiVersion === 2 && canMigrateCompatibleTool(item.sourceId, item.manifest.id) && entry.sourceId === "official")) && (entry.sourceId === item.sourceId ||
  (entry.sourceId === "official" && (item.sourceId === "imported" || item.sourceId.startsWith("direct-")) &&
    item.manifest.id === SYNC_PLUGIN_ID && trustedSyncHashes.has(item.sha256)));
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const platform = (): ExtensionPlatform => window.desktopApi?.isDesktop?.() ? "desktop" : /^(capacitor|ionic):/.test(location.protocol) || !!(window as any).Capacitor?.isNativePlatform?.() ? "mobile" : "web";
export class ExtensionService {
  private host: ExtensionHost | null = null;
  private account = "";
  private generation = 0;
  private listeners = new Set<() => void>();
  private loaded = new Map<string, { hash: string; plugin: Pick<LoadedPlugin, "iconUrl" | "dispose" | "configChanged">; config: string }>();
  private failed = new Set<string>();
  private backupPackageRetries = new Map<string, string>();
  private backupPackageRetryInFlight = false;
  private commands = new Map<string, { name: string; run: () => void | Promise<void>; shortcut?: string; launcherOwner?: string }>();
  private themeCleanup: ThemeCleanup = () => {};
  private themeSignature = "";
  private themePackageSignature = "";
  private reconcileTail: Promise<void> = Promise.resolve();
  private operationTail: Promise<unknown> = Promise.resolve();
  private unbindStorage: Dispose = () => {};
  private ready = false;
  private bridgeDiscoveryChecked = false;
  private lastCheck = 0;
  private catalogRequest?: { signature: string; promise: Promise<void> };
  private updateRequest?: Promise<void>;
  private automaticCheckRequest?: Promise<void>;
  private desktopRunningRelease?: string;
  private freshCatalogSources = new Set<string>();
  private batchRequest?: Promise<void>;
  private snapshot: ExtensionSnapshot = { preferences: defaultExtensionPreferences(), catalog: [], updates: {}, status: {}, busy: false, error: "", safeMode: false, catalogStatus: "idle", settingsPages: [], views: [], launcherStatus: {} };
  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => { void this.flushQueue(); void this.restorePackages(); this.queueAutomaticCheck(true); });
      window.addEventListener("storage", (event: StorageEvent) => {
        if (event.key === RUNTIME_V2_PREVIEW_KEY) void this.syncRuntimeV2Preview().catch(() => {});
      });
      window.addEventListener("keydown", e => {
        if (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable=true]")) return;
        const key = [e.ctrlKey || e.metaKey ? "mod" : "", e.altKey ? "alt" : "", e.shiftKey ? "shift" : "", e.key.toLowerCase()].filter(Boolean).join("+");
        for (const command of this.commands.values()) if (command.shortcut?.toLowerCase() === key) { e.preventDefault(); void Promise.resolve(command.run()).catch(error => this.setSnapshot({ error: errorText(error) })); break; }
      });
      window.addEventListener("focus", () => { void this.flushQueue(); this.queueAutomaticCheck(); });
      window.setInterval?.(() => {
        if (!this.host || document.visibilityState === "hidden") return;
        void this.flushQueue();
        if ((this.failed.size || this.backupPackageRetries.size) && navigator.onLine) void this.restorePackages();
        this.queueAutomaticCheck();
      }, 30_000);
    }
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  /**
   * Check the version actually running (never a downloaded/announced version).
   * Keep the successful check receipt on this device and workspace. On an
   * offline launch or partial failure the new version remains pending.
   */
  private queueAutomaticCheck(reconnected = false) {
    if (!this.host || !this.ready || this.snapshot.safeMode || !this.snapshot.preferences.autoCheckUpdates || this.automaticCheckRequest) return;
    const generation = this.generation;
    const request = Promise.resolve().then(async () => {
      const desktop = window.desktopApi;
      let release = this.desktopRunningRelease;
      if (!release && desktop?.isDesktop?.()) {
        try {
          const version = (await desktop.getUpdateState()).currentVersion;
          if (/^v?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(version) && version.length < 100) release = version;
        } catch { /* Older host or transient IPC: keep ordinary update checks. */ }
      }
      const active = () => generation === this.generation && this.host && !this.snapshot.safeMode && this.snapshot.preferences.autoCheckUpdates;
      if (!active()) return;
      this.desktopRunningRelease = release;
      const receiptKey = this.scope() + "desktop-plugin-update-check";
      let receipt: string | null = null;
      try { if (release) receipt = localStorage.getItem(receiptKey); } catch { /* use session throttling */ }
      const [checkedRelease, lastSuccess] = (receipt || "").split("|");
      const upgradePending = !!release && checkedRelease !== release;
      const latestCheck = Math.max(this.lastCheck, upgradePending ? 0 : Number(lastSuccess) || 0);
      const interval = upgradePending ? UPGRADE_UPDATE_RETRY : DAILY_UPDATE_CHECK;
      if (latestCheck && Date.now() - latestCheck < interval && !(upgradePending && reconnected)) return;
      // A foreground batch is not an update check; wait for it rather than
      // stamping this new release with evidence from an older catalog refresh.
      if (this.batchRequest) await this.batchRequest.catch(() => {});
      if (!active()) return;
      await this.checkUpdates();
      if (release && generation === this.generation && this.snapshot.catalogStatus === "fresh") {
        try { localStorage.setItem(receiptKey, release + "|" + Date.now()); } catch { /* storage unavailable */ }
      }
    }).catch(() => { /* The update service has already recorded the error; retry later. */ }).finally(() => {
      if (this.automaticCheckRequest === request) this.automaticCheckRequest = undefined;
    });
    this.automaticCheckRequest = request;
  }
  getPluginIcon = (key: string) => this.loaded.get(key)?.plugin.iconUrl;
  isReady = () => this.ready;
  private setSnapshot(patch: Partial<ExtensionSnapshot>) { this.snapshot = { ...this.snapshot, ...patch }; for (const listener of this.listeners) listener(); }
  private scope() { return `account:${this.account}:`; }
  private readCatalogLastSuccessAt(): string | undefined {
    try {
      const value = localStorage.getItem(this.scope() + "catalog-last-success");
      return value && Number.isFinite(Date.parse(value)) ? value : undefined;
    } catch { return undefined; }
  }
  private saveCatalogLastSuccessAt(value: string) {
    try { localStorage.setItem(this.scope() + "catalog-last-success", value); } catch { /* Status remains available for this session. */ }
  }
  private allowsV2Preview() {
    if (this.account !== "preview") return false;
    try {
      const value = localStorage.getItem(RUNTIME_V2_PREVIEW_KEY);
      if (value !== null) return value === "on";
    } catch { /* The explicit preview URL remains usable in ephemeral sessions. */ }
    return typeof location !== "undefined" && new URLSearchParams(location.search).get("plugin-runtime-v2") === "1";
  }
  private async syncRuntimeV2Preview() {
    if (this.account !== "preview") return;
    const enabled = this.allowsV2Preview();
    if (this.snapshot.runtimeV2Preview === enabled) return;
    const generation = this.generation, hadCatalog = this.snapshot.catalog.length > 0;
    this.lastCheck = 0;
    for (const key of this.failed) {
      if (this.snapshot.preferences.installed[key]?.manifest.apiVersion === 2) this.failed.delete(key);
    }
    this.setSnapshot({
      runtimeV2Preview: enabled,
      ...(!enabled ? {
        catalog: this.snapshot.catalog.filter(entry => entry.manifest.apiVersion !== 2),
        updates: Object.fromEntries(Object.entries(this.snapshot.updates).filter(([, entry]) => entry.manifest.apiVersion !== 2)),
      } : {}),
    });
    this.reconcileTail = this.reconcileTail.catch(() => {}).then(() => this.reconcile(generation));
    await this.reconcileTail;
    if (hadCatalog && generation === this.generation && enabled === this.allowsV2Preview()) await this.refreshCatalogImpl();
  }
  setRuntimeV2Preview = (enabled: boolean) => this.operation(async () => {
    if (this.account !== "preview") throw new Error("Runtime 2 preview requires a local workspace");
    localStorage.setItem(RUNTIME_V2_PREVIEW_KEY, enabled ? "on" : "off");
    await this.syncRuntimeV2Preview();
  });
  private ensureHost() { if (!this.host) throw new Error("Open a workspace first / 请先打开工作区"); return this.host; }
  async configure(host: ExtensionHost | null): Promise<void> {
    const account = host ? host.getAccountId() || "preview" : "";
    if (account !== this.account) {
      const generation = ++this.generation;
      this.ready = false; this.bridgeDiscoveryChecked = false; this.account = account;
      this.catalogRequest = undefined; this.updateRequest = undefined; this.automaticCheckRequest = undefined; this.desktopRunningRelease = undefined; this.batchRequest = undefined; this.lastCheck = 0; this.freshCatalogSources.clear();
      for (const { plugin } of this.loaded.values()) await plugin.dispose(); this.loaded.clear();
      await this.themeCleanup(); this.themeSignature = ""; this.themePackageSignature = "";
      await this.unbindStorage();
      this.failed.clear(); this.backupPackageRetries.clear(); this.commands.clear();
      this.host = host;
      let safeMode = false;
      try { safeMode = new URLSearchParams(location.search).has("safe-mode") || localStorage.getItem(this.scope() + "safe-mode") === "true" || localStorage.getItem(this.scope() + "booting") === "true"; } catch { /* ephemeral sessions */ }
      this.setSnapshot({ preferences: normalizeExtensionPreferences(host?.getSettings().extensions), safeMode,
        runtimeV2Preview: account === "preview" ? this.allowsV2Preview() : undefined, status: {}, settingsPages: [], views: [], taskGroups: [], metricsProviders: [], nativeFeatures: [], habitRecurrence: undefined, launcherStatus: {}, catalog: [], updates: {}, catalogLoading: false, checkingUpdates: false, updateBatch: undefined, catalogStatus: "idle", catalogLastAttemptAt: undefined, catalogLastSuccessAt: this.readCatalogLastSuccessAt(), error: "" });
      if (generation !== this.generation) return;
      if (account && account !== "preview") this.unbindStorage = subscribeExtensionValues((owner, key, value) => {
        if (owner.startsWith("v2:")) {
          if (account === this.account && generation === this.generation) emitPluginEvent("v2-storage:" + JSON.stringify([account, owner.slice(3), key]));
          return;
        }
        const pendingKey = this.scope() + `pending:${owner}:${key}`;
        void cacheGet(pendingKey).then(pending => { if (!pending && account === this.account) { void cachePut(this.scope() + `value:${owner}:${key}`, value); emitPluginEvent(`storage:${owner}`, { key, value }); } });
      });
    }
    this.host = host;
    if (!host) return;
    const preferences = normalizeExtensionPreferences(host.getSettings().extensions);
    if (JSON.stringify(preferences) !== JSON.stringify(this.snapshot.preferences)) this.setSnapshot({ preferences });
    const generation = this.generation;
    this.reconcileTail = this.reconcileTail.catch(() => {}).then(() => this.reconcile(generation));
    await this.reconcileTail;
    void this.flushQueue();
  }
  private async savePreferences(next: ExtensionPreferences) {
    const host = this.ensureHost(); next.updatedAt = new Date().toISOString();
    this.setSnapshot({ preferences: normalizeExtensionPreferences(next) });
    await host.saveSettings({ extensions: this.snapshot.preferences });
    const generation = this.generation;
    this.reconcileTail = this.reconcileTail.catch(() => {}).then(() => this.reconcile(generation));
    await this.reconcileTail;
  }
  private operation<T>(action: () => Promise<T>): Promise<T> {
    const result = this.operationTail.catch(() => {}).then(async () => {
      this.setSnapshot({ busy: true, error: "" });
      try { return await action(); } catch (error) { this.setSnapshot({ error: errorText(error) }); throw error; }
      finally { this.setSnapshot({ busy: false }); }
    }); this.operationTail = result; return result;
  }
  setPreference = (patch: Partial<ExtensionPreferences>) => this.operation(async () => { await this.savePreferences({ ...this.snapshot.preferences, ...patch }); });
  setCompactPlacement = (key: string, placement: CompactPluginPlacement, replaceKey?: string) => this.operation(async () => {
    const { preferences, safeMode } = this.snapshot;
    if (safeMode) return;
    const compactPlacements = moveCompactPlugin(preferences, getAppHeaderPlugins(this.snapshot).owners, key, placement, replaceKey);
    if (compactPlacements) await this.savePreferences({ ...preferences, compactPlacements });
  });
  setSafeMode = async (safeMode: boolean) => {
    try { localStorage.setItem(this.scope() + "safe-mode", String(safeMode)); localStorage.removeItem(this.scope() + "booting"); } catch { /* local override only */ }
    this.failed.clear(); this.setSnapshot({ safeMode }); await this.reconcile(this.generation);
  };
  // The renderer can clear its live settings before it detaches the previous host.
  getConfig = (key: string): Record<string, unknown> => this.host?.getSettings()?.extensionConfigs?.[key] ?? {};
  saveConfig = async (key: string, patch: Record<string, unknown>) => {
    if (!this.snapshot.preferences.installed[key]) throw new Error("Extension is not installed");
    const host = this.ensureHost();
    const settings = host.getSettings();
    if (!settings) throw new Error("Open a workspace first / 请先打开工作区");
    const config = JSON.parse(JSON.stringify({ ...settings.extensionConfigs?.[key], ...patch }));
    if (JSON.stringify(config).length > 64 * 1024) throw new Error("Use plugin storage for data larger than 64 KiB");
    await host.saveSettings({ extensionConfigs: { ...settings.extensionConfigs, [key]: config }, extensionConfigUpdatedAt: { ...settings.extensionConfigUpdatedAt, [key]: new Date().toISOString() } });
    const active = this.loaded.get(key); if (active) { active.config = JSON.stringify(config); await active.plugin.configChanged(config); }
    this.setSnapshot({});
    if (key === this.snapshot.preferences.activeTheme) await this.reconcile(this.generation);
  };
  addSource = (url: string, name?: string) => this.operation(async () => {
    url = publicHttps(url);
    const id = "source-" + (await sha256(new TextEncoder().encode(url))).slice(0, 16);
    if (this.snapshot.preferences.sources.some(s => s.url === url)) return;
    await this.readCatalog(url, id);
    await this.savePreferences({ ...this.snapshot.preferences, sources: [...this.snapshot.preferences.sources, { id, url, name: name || new URL(url).hostname }] });
    await this.refreshCatalogImpl();
  });
  removeSource = (id: string) => this.operation(async () => {
    if (id === "official") throw new Error("The official source is built in / 官方来源随应用提供");
    await this.savePreferences({ ...this.snapshot.preferences, sources: this.snapshot.preferences.sources.filter(s => s.id !== id) });
    this.setSnapshot({ catalog: this.snapshot.catalog.filter(e => e.sourceId !== id) });
  });
  private async download(url: string, fresh = false): Promise<Uint8Array> {
    publicHttps(url);
    if (!window.desktopApi?.extensions) {
      try {
        return await readExtensionResponse(await fetch(url, { credentials: "omit", ...(fresh ? { cache: "no-store" } : {}), signal: AbortSignal.timeout(20_000) }));
      } catch { /* Authenticated downloader handles source CORS restrictions. */ }
    }
    return fetchExtensionBytes(url);
  }
  private async readCatalog(url: string, sourceId: string): Promise<{ entries: CatalogEntry[]; offline: boolean; warning?: string }> {
    let raw: any;
    let offline = false;
    let warning: string | undefined;
    if (sourceId === "official") {
      const load = async (address: string) => {
        const fresh = new URL(address);
        fresh.searchParams.set("_nvp", String(Date.now()));
        const value = JSON.parse(new TextDecoder().decode(await this.download(fresh.href, true)));
        if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.packages)) throw new Error("Invalid extension catalog");
        return value;
      };
      try { raw = await load(OFFICIAL_MIRROR + "catalog.json"); }
      catch {
        try {
          raw = await load(OFFICIAL_RAW + "catalog.json");
          warning = "官网插件目录暂不可用，备用目录可能不是最新版。 / The official site is unavailable; its backup catalog may be older.";
        } catch { raw = (await import("./officialCatalog")).officialCatalog; offline = true; warning = "无法访问在线插件市场，当前显示离线目录，可能不是最新版。 / Online plugin catalog unavailable; showing bundled versions."; }
      }
    } else raw = JSON.parse(new TextDecoder().decode(await this.download(url, true)));
    if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.packages) || raw.packages.length > 1000) throw new Error("Invalid extension catalog");
    const { validateManifest } = await import("./packages");
    const entries: CatalogEntry[] = raw.packages.map((entry: any) => {
      if (!isRecord(entry) || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error("Catalog requires SHA-256 hashes");
      const previewUrls = entry.previewUrls === undefined ? undefined : { light: publicHttps(entry.previewUrls.light), dark: publicHttps(entry.previewUrls.dark) };
      if (entry.downloads !== undefined && (!Number.isSafeInteger(entry.downloads) || entry.downloads < 0)) throw new Error("Catalog download count must be a non-negative integer");
      if (entry.publishedAt !== undefined && (typeof entry.publishedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(entry.publishedAt) || !Number.isFinite(Date.parse(entry.publishedAt)))) throw new Error("Catalog publish date must be an ISO timestamp");
      return { manifest: validateManifest(entry.manifest), downloadUrl: publicHttps(entry.downloadUrl), sha256: entry.sha256, sourceId, ...(entry.previewUrl ? { previewUrl: publicHttps(entry.previewUrl) } : {}), ...(previewUrls ? { previewUrls } : {}), ...(entry.iconUrl ? { iconUrl: publicHttps(entry.iconUrl) } : {}), ...(entry.downloads !== undefined ? { downloads: entry.downloads } : {}), ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}) };
    });
    // Protocol 2 is never discovered via the legacy catalog or an external source.
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].manifest.apiVersion !== 1) entries.splice(i, 1);
    if (sourceId === "official") {
      for (let i = entries.length - 1; i >= 0; i--) if (retiredCoreIds.has(entries[i].manifest.id)) entries.splice(i, 1);
      const { officialCatalog } = await import("./officialCatalog");
      for (const bundled of officialCatalog.packages) {
        if (!toolPageMigrations.has(bundled.manifest.id) && !nativeFeatureIds.includes(bundled.manifest.id)) continue;
        const index = entries.findIndex((entry) => entry.manifest.id === bundled.manifest.id);
        const current = entries[index];
        if (!current) entries.push({ ...bundled, sourceId });
        else if (compareVersions(bundled.manifest.version, current.manifest.version) > 0) entries[index] = { ...bundled, sourceId };
      }
    }
    if (sourceId === "official" && this.allowsV2Preview()) {
      try {
        const { EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL, PREVIEW_CATALOG_URL, readV2PreviewCatalog, readV2CompatibilityCatalogs } = await import("./previewCatalogV2");
        const read = async (source: string) => {
          const address = new URL(source);
          address.searchParams.set("_nvp", String(Date.now()));
          const raw = JSON.parse(new TextDecoder().decode(await this.download(address.href, true)));
          const entries = readV2PreviewCatalog(raw, source);
          if (source === EXTENDED_PLUGIN_RELEASE_CATALOG_URL) {
            entries.push(...readV2CompatibilityCatalogs(raw));
          }
          return entries;
        };
        const catalogs = await Promise.allSettled([
          read(PLUGIN_RELEASE_CATALOG_URL).catch(() => read(PREVIEW_CATALOG_URL)),
          read(EXTENDED_PLUGIN_RELEASE_CATALOG_URL),
        ]);
        if (catalogs.every(result => result.status === "rejected")) throw Error("No official V2 catalog is available");
        if (catalogs.some(result => result.status === "rejected")) {
          warning = [warning, "Some Protocol 2 preview sources are unavailable / 部分 V2 预览来源不可用"].filter(Boolean).join("\n");
        }
        const preview = new Map<string, CatalogEntry>();
        for (const result of catalogs) {
          if (result.status !== "fulfilled") continue;
          for (const entry of result.value) {
            if (compatibility(entry.manifest, platform())) continue;
            const previous = preview.get(entry.manifest.id);
            if (!previous || compareVersions(entry.manifest.version, previous.manifest.version) > 0) {
              preview.set(entry.manifest.id, entry);
            }
          }
        }
        for (const entry of preview.values()) {
          if (retiredCoreIds.has(entry.manifest.id) ||
              (this.snapshot.preferences.installed["official:" + entry.manifest.id]?.manifest.apiVersion === 1 &&
              !canMigrateCompatibleTool("official", entry.manifest.id))) continue;
          const index = entries.findIndex(item => item.manifest.id === entry.manifest.id);
          if (index < 0) entries.push(entry); else entries[index] = entry;
        }
      } catch { warning = [warning, "Protocol 2 preview catalog unavailable / V2 预览目录不可用"].filter(Boolean).join("\n"); }
    }
    return { entries, offline, warning };
  }
  private availableUpdates(catalog: CatalogEntry[]): Record<string, CatalogEntry> {
    const updates: Record<string, CatalogEntry> = {};
    for (const item of Object.values(this.snapshot.preferences.installed)) {
      const candidates = catalog.filter(e => canUseOfficialUpdate(item, e) && e.manifest.id === item.manifest.id && e.manifest.kind === item.manifest.kind && !compatibility(e.manifest, platform()) && compareVersions(e.manifest.version, item.manifest.version) > 0);
      candidates.sort((a, b) => compareVersions(b.manifest.version, a.manifest.version));
      if (candidates[0]) updates[item.key] = candidates[0];
    }
    return updates;
  }
  private refreshCatalogImpl(): Promise<void> {
    const generation = this.generation, sources = this.snapshot.preferences.sources;
    const allowV2 = this.allowsV2Preview();
    const signature = `${generation}:${allowV2}:${JSON.stringify(sources)}`;
    if (this.catalogRequest?.signature === signature) return this.catalogRequest.promise;
    const request = { signature, promise: Promise.resolve().then(async () => {
      const catalog: CatalogEntry[] = [], errors: string[] = [], warnings: string[] = [];
      const results = await Promise.allSettled(sources.map(s => this.readCatalog(s.url, s.id)));
      const onlineSources = new Set<string>();
      let offlineFallback = false;
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          if (result.value.offline) offlineFallback = true;
          else onlineSources.add(sources[index].id);
          catalog.push(...result.value.entries);
          if (result.value.warning) warnings.push(`${sources[index].name}: ${result.value.warning}`);
        } else errors.push(`${sources[index].name}: ${errorText(result.reason)}`);
      });
      const status: ExtensionCatalogStatus = onlineSources.size === 0
        ? offlineFallback ? "offline" : "error"
        : errors.length || warnings.length ? "partial" : "fresh";
      const fullySuccessful = sources.length > 0 && onlineSources.size === sources.length && errors.length === 0 && warnings.length === 0;
      if (generation === this.generation && allowV2 === this.allowsV2Preview() &&
          JSON.stringify(sources) === JSON.stringify(this.snapshot.preferences.sources)) {
        const checkedAt = new Date().toISOString();
        this.freshCatalogSources = onlineSources;
        if (fullySuccessful) this.saveCatalogLastSuccessAt(checkedAt);
        // Only validated entries may replace the last usable catalog. A bundled
        // fallback is useful on first launch but must not replace a known catalog.
        const usableCatalog = onlineSources.size > 0 || !this.snapshot.catalog.length ? catalog : this.snapshot.catalog;
        this.setSnapshot({
          catalog: usableCatalog,
          // Publish availability with freshness; opening the market refreshes
          // catalogs but must neither claim an unchecked result nor auto-install.
          updates: this.availableUpdates(usableCatalog),
          catalogStatus: status,
          catalogLastAttemptAt: checkedAt,
          ...(fullySuccessful ? { catalogLastSuccessAt: checkedAt } : {}),
          error: [...errors, ...warnings].join("\n"),
        });
      }
    }).finally(() => {
      if (this.catalogRequest === request) { this.catalogRequest = undefined; this.setSnapshot({ catalogLoading: false }); }
    }) };
    this.catalogRequest = request;
    this.setSnapshot({ catalogLoading: true, catalogStatus: "loading" });
    return request.promise;
  }
  refreshCatalog = () => this.refreshCatalogImpl();
  private async packageBytes(item: Pick<InstalledExtension, "sha256" | "sourceId" | "manifest" | "downloadUrl">): Promise<Uint8Array> {
    const account = this.account;
    const cacheKey = this.scope() + "package:" + item.sha256;
    let bytes = await cacheGet<Uint8Array>(cacheKey);
    if (!bytes && (item.sourceId === "official" || (item.sourceId === "imported" && toolPageMigrations.has(item.manifest.id)))) {
      const { getBundledExtension, readBundledExtension } = await import("./officialCatalog");
      const id = item.manifest.id;
      if (getBundledExtension(id)?.sha256 === item.sha256) {
        try {
          const candidate = await readBundledExtension(id);
          if (candidate && await sha256(candidate) === item.sha256) bytes = candidate;
        } catch { /* Private storage and the public source may still restore the package. */ }
      }
    }
    if (!bytes && account !== "preview" && navigator.onLine) { try { bytes = await getPrivatePackage(item.sha256, account); } catch { /* Public sources remain available offline after caching. */ } }
    if (!bytes && item.downloadUrl) {
      const address = item.downloadUrl;
      const mirror = approvedPagesPackageMirror(address);
      if (mirror) {
        try {
          const candidate = await this.download(mirror, true);
          if (await sha256(candidate) === item.sha256) bytes = candidate;
        } catch { /* The exact official URL is also a valid fallback. */ }
      }
      if (!bytes) bytes = await this.download(address, true);
    }
    if (!bytes) throw new Error("Package unavailable; connect the device to restore it / 联网后重试恢复插件包");
    if (await sha256(bytes) !== item.sha256) throw new Error("Package integrity check failed / 插件包完整性校验失败");
    await cachePut(cacheKey, bytes); return bytes;
  }
  private async publishPackage(hash: string, bytes: Uint8Array) {
    const scope = this.scope(), account = this.account;
    await cachePut(scope + "package:" + hash, bytes);
    if (account === "preview") return;
    await cachePut(scope + "upload:" + hash, bytes);
    if (scope !== this.scope()) throw new Error("Account changed during installation");
    void this.flushQueue();
  }
  private async installBytes(bytes: Uint8Array, sourceId: string, downloadUrl?: string, expectedHash?: string, expectedKind?: ExtensionKind) {
    const account = this.account, pkg = await readPackage(bytes), hash = await sha256(bytes);
    if (expectedHash && hash !== expectedHash) throw new Error("Package integrity check failed");
    if (pkg.manifest.apiVersion === 2 && (sourceId !== "official" || !expectedHash || !this.allowsV2Preview())) throw new Error("Protocol 2 preview is restricted to the approved catalog in an opted-in local workspace / V2 预览仅支持本地预览工作区审核目录");
    if (expectedKind && pkg.manifest.kind !== expectedKind) throw new Error(expectedKind === "theme" ? "请在插件页导入插件 / Import plugins from Plugins" : "请在外观页导入主题 / Import themes from Appearance");
    if (sourceId === "official" && retiredCoreIds.has(pkg.manifest.id)) throw new Error("This feature is built in / 此功能已内置");
    const key = `${sourceId}:${pkg.manifest.id}`, previous = this.snapshot.preferences.installed[key];
    if (previous && previous.manifest.apiVersion !== pkg.manifest.apiVersion) {
      const allowed = expectedHash && canMigrateCompatibleTool(sourceId, pkg.manifest.id) &&
        (pkg.manifest.apiVersion === 2 ? this.allowsV2Preview() : previous.previous?.sha256 === expectedHash);
      if (!allowed) throw new Error("Cross-protocol migration is not yet available / 暂不支持跨协议迁移");
    }
    const incompatibility = compatibility(pkg.manifest, platform());
    if (incompatibility) throw new Error(incompatibility);
    if (account !== this.account) throw new Error("Account changed during installation");
    await this.publishPackage(hash, bytes);
    if (account !== this.account) throw new Error("Account changed during installation");
    const now = new Date().toISOString();
    const installed: InstalledExtension = { key, sourceId, manifest: pkg.manifest, sha256: hash, downloadUrl, enabled: previous?.enabled ?? false, installedAt: previous?.installedAt || now, updatedAt: now, previous: previous && previous.sha256 !== hash ? { manifest: previous.manifest, sha256: previous.sha256, downloadUrl: previous.downloadUrl } : previous?.previous };
    // First load is part of the install transaction. Failed updates keep the old descriptor.
    if (previous?.enabled && pkg.manifest.kind === "plugin" && !this.snapshot.safeMode) {
      const replace = async () => {
        await this.unload(key);
        try { const plugin = await this.loadInstalledPlugin(pkg, key); this.loaded.set(key, { hash, plugin, config: JSON.stringify(this.getConfig(key)) }); }
        catch (error) { await this.activate(previous); throw error; }
      };
      if (key === "official:pomodoro") await replaceTimerModeDuring(["pomodoro", "countdown", "flowtime"], replace);
      else await replace();
    }
    const removed = { ...this.snapshot.preferences.removed }; delete removed[key];
    this.failed.delete(key);
    await this.savePreferences({ ...this.snapshot.preferences, removed, installed: { ...this.snapshot.preferences.installed, [key]: installed } });
  }
  install = (entry: CatalogEntry) => this.operation(async () => {
    if (entry.manifest.apiVersion === 2 && (!this.allowsV2Preview() || entry.sourceId !== "official" || !this.snapshot.catalog.some(candidate => candidate.sourceId === "official" && candidate.manifest.id === entry.manifest.id && candidate.sha256 === entry.sha256))) throw new Error("Protocol 2 preview requires a verified official catalog entry");
    const bytes = await this.packageBytes(entry); const pkg = await readPackage(bytes);
    if (pkg.manifest.apiVersion !== entry.manifest.apiVersion || pkg.manifest.id !== entry.manifest.id || pkg.manifest.version !== entry.manifest.version || pkg.manifest.kind !== entry.manifest.kind) throw new Error("Catalog manifest does not match package");
    await this.installBytes(bytes, entry.sourceId, entry.downloadUrl, entry.sha256);
  });
  importFile = (file: File, expectedKind?: ExtensionKind) => this.operation(async () => {
    if (file.size > MAX_PACKAGE_BYTES) throw new Error("Package exceeds 20 MiB");
    await this.installBytes(new Uint8Array(await file.arrayBuffer()), "imported", undefined, undefined, expectedKind);
  });
  installFromUrl = (url: string, expectedKind?: ExtensionKind) => this.operation(async () => {
    const parsed = new URL(publicHttps(url));
    const repo = parsed.hostname === "github.com" && parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
    if (repo) {
      const release = JSON.parse(new TextDecoder().decode(await this.download(`https://api.github.com/repos/${repo[1]}/${repo[2]}/releases/latest`)));
      const assets = (release.assets || []).filter((asset: any) => /\.navopackage\.json$/i.test(asset.name));
      const zipAssets = (release.assets || []).filter((asset: any) => /\.zip$/i.test(asset.name));
      const asset = assets.length === 1 ? assets[0] : assets.length === 0 && zipAssets.length === 1 ? zipAssets[0] : null;
      if (!asset) throw new Error("Paste the exact release package URL / 请粘贴具体发布包地址"); url = asset.browser_download_url;
    }
    const sourceId = "direct-" + (await sha256(new TextEncoder().encode(parsed.origin + parsed.pathname))).slice(0, 16);
    await this.installBytes(await this.download(url), sourceId, url, undefined, expectedKind);
  });
  toggle = (key: string, enabled: boolean) => this.operation(async () => {
    const item = this.snapshot.preferences.installed[key]; if (!item) return;
    if (enabled) this.failed.delete(key);
    await this.savePreferences({ ...this.snapshot.preferences, installed: { ...this.snapshot.preferences.installed, [key]: { ...item, enabled, updatedAt: new Date().toISOString() } } });
  });
  uninstall = (key: string) => this.operation(async () => {
    await this.unload(key);
    const installed = { ...this.snapshot.preferences.installed }; delete installed[key];
    await this.savePreferences({ ...this.snapshot.preferences, installed, activeTheme: this.snapshot.preferences.activeTheme === key ? null : this.snapshot.preferences.activeTheme, removed: { ...this.snapshot.preferences.removed, [key]: new Date().toISOString() } });
    this.ensureHost().toast("已卸载；直接修改内部对象的插件可能需要重新加载。 / Uninstalled. Reload if the plugin changed internal objects directly.");
  });
  rollback = (key: string) => this.operation(async () => {
    const item = this.snapshot.preferences.installed[key]; if (!item?.previous) return;
    const previous = item.previous; await this.installBytes(await this.packageBytes({ ...item, ...previous }), item.sourceId, previous.downloadUrl, previous.sha256);
  });
  selectTheme = (key: string | null) => this.operation(async () => {
    if (key && this.snapshot.preferences.installed[key]?.manifest.kind !== "theme") throw new Error("Theme is not installed");
    await this.savePreferences({ ...this.snapshot.preferences, activeTheme: key });
  });
  checkUpdates = (): Promise<void> => {
    if (this.updateRequest) return this.updateRequest;
    if (this.batchRequest) return this.batchRequest;
    const generation = this.generation;
    this.setSnapshot({ checkingUpdates: true });
    const request = Promise.resolve().then(async () => {
      if (generation !== this.generation) return;
      await this.refreshCatalogImpl();
      if (generation !== this.generation) return;
      this.lastCheck = Date.now();
      // Offline fallback/previous results remain useful for display, but are
      // not proof that a package is still advertised by its source.
      if (this.snapshot.catalogStatus !== "fresh" && this.snapshot.catalogStatus !== "partial") return;
      const failures: string[] = [];
      for (const [key, entry] of Object.entries(this.snapshot.updates)) {
        if (generation !== this.generation || this.snapshot.safeMode || !this.snapshot.preferences.autoUpdate) return;
        if (!this.freshCatalogSources.has(entry.sourceId)) continue;
        try {
          await this.operation(async () => {
            if (generation === this.generation && !this.snapshot.safeMode && this.snapshot.preferences.autoUpdate && this.freshCatalogSources.has(entry.sourceId)) {
              await this.applyUpdate(key, entry, generation);
            }
          });
        } catch (error) { failures.push(errorText(error)); }
      }
      if (failures.length) throw new Error(failures.join("\n"));
    }).catch(error => { if (generation === this.generation) this.setSnapshot({ error: errorText(error) }); throw error; }).finally(() => {
      if (this.updateRequest === request) { this.updateRequest = undefined; this.setSnapshot({ checkingUpdates: false }); }
    });
    this.updateRequest = request;
    return request;
  };
  // All installs/updates share the existing operation queue. Keep a single
  // batch alive in the service, independent of the market component's lifetime.
  updateAll = (kind: ExtensionKind = "plugin", retryFailed = false): Promise<void> => {
    if (this.batchRequest) return this.batchRequest;
    const generation = this.generation;
    const previous = this.snapshot.updateBatch;
    const retryKeys = retryFailed && previous?.kind === kind ? new Set(previous.failures.map(f => f.key)) : undefined;
    const entries = Object.entries(this.snapshot.updates).filter(([key, entry]) =>
      this.snapshot.preferences.installed[key]?.manifest.kind === kind && entry.manifest.kind === kind && (!retryKeys || retryKeys.has(key)));
    if (!entries.length) return Promise.resolve();
    let batch: ExtensionUpdateBatch = { kind, total: entries.length, processed: 0, updated: 0, skipped: 0, running: true, failures: [] };
    const publish = (patch: Partial<ExtensionUpdateBatch>) => {
      batch = { ...batch, ...patch };
      if (generation === this.generation) this.setSnapshot({ updateBatch: batch });
    };
    const request = this.operation(async () => {
      try {
        for (const [key, entry] of entries) {
          if (generation !== this.generation) return;
          publish({ current: key });
          try {
            const applied = await this.applyUpdate(key, entry, generation);
            if (generation !== this.generation) return;
            publish({ processed: batch.processed + 1, updated: batch.updated + Number(applied), skipped: batch.skipped + Number(!applied) });
          } catch (error) {
            if (generation !== this.generation) return;
            publish({ processed: batch.processed + 1, failures: [...batch.failures, { key, name: entry.manifest.name, error: errorText(error) }] });
          }
        }
      } finally { publish({ current: undefined, running: false }); }
    }).finally(() => { if (this.batchRequest === request) this.batchRequest = undefined; });
    this.batchRequest = request;
    publish({});
    return request;
  };
  update = (key: string) => {
    const generation = this.generation;
    return this.operation(async () => { await this.applyUpdate(key, this.snapshot.updates[key], generation); });
  };
  private async applyUpdate(key: string, entry: CatalogEntry | undefined, generation: number): Promise<boolean> {
    if (generation !== this.generation) return false;
    const item = this.snapshot.preferences.installed[key];
    if (!entry || !item || !canUseOfficialUpdate(item, entry) || entry.manifest.id !== item.manifest.id || entry.manifest.kind !== item.manifest.kind || compatibility(entry.manifest, platform()) || compareVersions(entry.manifest.version, item.manifest.version) <= 0) return false;
    const bytes = await this.packageBytes(entry);
    if (generation !== this.generation) return false;
    const pkg = await readPackage(bytes);
    if (generation !== this.generation) return false;
    if (pkg.manifest.id !== item.manifest.id || pkg.manifest.kind !== item.manifest.kind || pkg.manifest.version !== entry.manifest.version) throw new Error("Catalog manifest does not match package");
    // Keep the original key and therefore its settings, storage and enabled state.
    await this.installBytes(bytes, item.sourceId, entry.downloadUrl, entry.sha256);
    if (generation !== this.generation) return false;
    const updates = { ...this.snapshot.updates };
    if (updates[key] && compareVersions(updates[key].manifest.version, entry.manifest.version) <= 0) delete updates[key];
    this.setSnapshot({ updates });
    return true;
  }
  private registerContribution(kind: "settingsPages" | "views", contribution: ExtensionContribution): Dispose {
    if (this.snapshot[kind].some(item => item.id === contribution.id)) throw new Error("Duplicate plugin contribution");
    this.setSnapshot({ [kind]: [...this.snapshot[kind], contribution] });
    // Use object identity: a stale disposer cannot remove a replacement with the same stable ID.
    return () => { this.setSnapshot({ [kind]: this.snapshot[kind].filter(item => item !== contribution) }); };
  }
  private async loadInstalledPlugin(pkg: ExtensionPackage, key: string): Promise<Pick<LoadedPlugin, "iconUrl" | "dispose" | "configChanged">> {
    if (pkg.manifest.apiVersion !== 2) return loadPlugin(pkg, this.bridge(key));
    if (!this.allowsV2Preview()) throw new Error("Protocol 2 requires an opted-in local preview workspace");
    const generation = this.generation, account = this.account, host = this.ensureHost();
    const sameWorkspace = () => generation === this.generation && account === this.account && !!this.host && (host.getAccountId() || "preview") === account;
    const isCurrent = () => sameWorkspace() && this.allowsV2Preview() && !this.snapshot.safeMode && this.snapshot.preferences.installed[key]?.enabled === true;
    const { loadV2Preview } = await import("./runtimeV2Host");
    if (!isCurrent()) throw new Error("Extension account changed");
    const storage = pkg.manifest.permissions?.some(permission => permission === "storage.read" || permission === "storage.write")
      ? (await import("./versionedStorage")).createVersionedStorage({
        account, owner: key, current: isCurrent, backend: versionedBackend,
        notify: (owner, name) => emitPluginEvent("v2-storage:" + JSON.stringify([account, owner, name])),
        subscribe: (name, listener) => subscribePluginEvent("v2-storage:" + JSON.stringify([account, key, name]), listener),
      }) : undefined;
    if (storage) storage.readLegacy = async (name, signal) => {
      const check = () => { if (!isCurrent() || signal.aborted) throw new Error("Extension account changed"); };
      check();
      const scope = "account:" + account + ":";
      const pendingKey = scope + `pending:${key}:${name}`;
      if (await cacheGet(pendingKey)) throw new Error("Legacy edits are pending; sync them before migration");
      check();
      const value = account === "preview" ? await cacheGet(scope + `value:${key}:${name}`) : await getExtensionValue(key, name, account);
      if (await cacheGet(pendingKey)) throw new Error("Legacy edits are pending; sync them before migration");
      check();
      return value as import("./sdkV2").V2Json;
    };
    if (!isCurrent()) throw new Error("Extension account changed");
    type WeReadRequest = import("./sdkV2").V2WeReadRequest;
    type WeReadReply = import("./sdkV2").V2WeReadReply;
    const weReadApi = (window.desktopApi as {
      readingWeReadV2?: (scope: string, command: WeReadRequest) => Promise<WeReadReply>;
    } | undefined)?.readingWeReadV2;
    const setLauncherStatus = (status?: PluginLauncherStatus) => { if (sameWorkspace()) this.setLauncherStatus(key, status); };
    return loadV2Preview(pkg, {
      key, host, platform: platform(), isCurrent, storage, setLauncherStatus,
      timer: (key === "official:pomodoro") ? {
        canSettle: () => sameWorkspace() && !!host.getSettings(),
        readConfig: () => sameWorkspace() ? this.getConfig(key) : {},
        setLauncherStatus,
      } : undefined,
      settings: {
        read: (name) => {
          if (!isCurrent()) throw new Error("Extension account changed");
          const config = this.getConfig(key);
          return Object.hasOwn(config, name) ? config[name] as import("./sdkV2").V2Json : null;
        },
        write: async (name, value) => {
          if (!isCurrent()) throw new Error("Extension account changed");
          await this.saveConfig(key, { [name]: value });
        },
        update: async (patch) => {
          if (!isCurrent()) throw new Error("Extension account changed");
          await this.saveConfig(key, patch);
        },
      },
      subscribeWorkspace: listener => subscribePluginEvent("data:changed", () => { if (isCurrent()) listener(); }),
      registerCommand: command => {
        if (!isCurrent()) throw new Error("Extension account changed");
        return this.registerCommand(key + ":" + command.id, command.name, command.run, undefined, command.launcherMenu === true ? key : undefined);
      },
      subscribeProjects: (listener) => {
        let projects = host.getData().projects;
        return subscribePluginEvent("data:changed", () => {
          if (!isCurrent()) return;
          const next = host.getData().projects;
          if (next !== projects) { projects = next; listener(); }
        });
      },
      engagementEnabled: () => this.snapshot.nativeFeatures?.includes("engagement") === true,
      weread: key === "official:reading" ? {
        available: typeof weReadApi === "function",
        async request(command, signal) {
          if (!isCurrent() || signal.aborted) throw new Error("Reading is inactive");
          if (typeof weReadApi !== "function") return { ok: false, code: "desktop-only" };
          try { return await weReadApi(account, command); }
          catch { return { ok: false, code: "unavailable" }; }
        },
      } : undefined,
      registerTaskGroup: (group: ExtensionTaskGroup) => {
        if (!isCurrent()) throw new Error("Extension account changed");
        const groups = this.snapshot.taskGroups ?? [];
        if (groups.some(item => item.id === group.id)) throw new Error("Duplicate task group");
        this.setSnapshot({ taskGroups: [...groups, group] });
        return () => { this.setSnapshot({ taskGroups: (this.snapshot.taskGroups ?? []).filter(item => item !== group) }); };
      },
      registerHabitRecurrence: rules => {
        if (!isCurrent() || this.snapshot.habitRecurrence) throw new Error("Habit recurrence is not available");
        this.setSnapshot({ habitRecurrence: rules });
        return () => { if (this.snapshot.habitRecurrence === rules) this.setSnapshot({ habitRecurrence: undefined }); };
      },
      registerMetricsProvider: provider => {
        if (!isCurrent()) throw new Error("Extension account changed");
        const providers = this.snapshot.metricsProviders ?? [];
        if (providers.some(item => item.id === provider.id)) throw new Error("Duplicate metrics provider");
        this.setSnapshot({ metricsProviders: [...providers, provider] });
        return () => { this.setSnapshot({ metricsProviders: (this.snapshot.metricsProviders ?? []).filter(item => item !== provider) }); };
      },
      register: (kind, contribution) => {
        if (!isCurrent()) throw new Error("Extension account changed");
        return this.registerContribution(kind, contribution);
      },
    });
  }
  private bridge(key: string): RuntimeBridge {
    const host = this.ensureHost(), generation = this.generation, account = this.account;
    const guard = () => { if (generation !== this.generation || account !== this.account) throw new Error("Extension account changed"); };
    const scopedHost: ExtensionHost = {
      getData: () => { guard(); return host.getData(); }, saveData: data => { guard(); return host.saveData(data); },
      getSettings: () => {
        guard();
        const { extensionMcpAccess: _grants, ...settings } = host.getSettings();
        return settings;
      },
      saveSettings: ({ extensionMcpAccess: _grants, ...patch }) => { guard(); return host.saveSettings(patch); },
      getAccountId: () => { guard(); return host.getAccountId(); }, toast: message => { guard(); host.toast(message); }, internal: host.internal,
      superProductivity: host.superProductivity ? { createPairingCode: () => { guard(); return host.superProductivity!.createPairingCode(); }, request: (path, method, body) => { guard(); return host.superProductivity!.request(path, method, body); }, commitBatch: key === "official:super-productivity-sync" && host.superProductivity.commitBatch ? (pairId, before, after) => { guard(); return host.superProductivity!.commitBatch!(pairId, before, after); } : undefined } : undefined,
    };
    return { host: scopedHost, key, platform: platform(),
      canSettleTimer: () => generation === this.generation && account === this.account && (host.getAccountId() || "preview") === account && !!host.getSettings(),
      config: () => { guard(); return this.getConfig(key); }, saveConfig: async (patch: Record<string, unknown>) => { guard(); await this.saveConfig(key, patch); },
      getValue: async <T>(name: string): Promise<T | null> => { guard(); return this.getValue(key, name) as Promise<T | null>; },
      setValue: async (name: string, value: unknown) => { guard(); await this.writeValue(key, name, value, false); },
      removeValue: async (name: string) => { guard(); await this.writeValue(key, name, null, true); },
      contribute: (kind: "settingsPages" | "views", name: string, mount: Mount, options?: Pick<ExtensionContribution, "iconUrl" | "planningView" | "nativeMode" | "timerMode" | "timelinePresets">): Dispose => {
        guard(); const contribution: ExtensionContribution = { id: crypto.randomUUID(), owner: key, name, mount, ...options };
        return this.registerContribution(kind, contribution);
      }, executeCommand: this.executeCommand,
      setLauncherStatus: (status?: PluginLauncherStatus) => {
        if (generation === this.generation) this.setLauncherStatus(key, status);
      },
      registerNativeFeature: (id: string): Dispose => {
        guard();
        if (!nativeFeatureIds.includes(id) || key !== `official:${id}`) throw new Error("Unknown native feature");
        if (this.snapshot.nativeFeatures?.includes(id)) throw new Error("Native feature already registered");
        this.setSnapshot({ nativeFeatures: [...(this.snapshot.nativeFeatures ?? []), id] });
        // The Reading shelf is host-rendered to reuse native task controls.
        const closeView = id === "reading" ? this.bridge(key).contribute("views", "Reading", () => {}, { planningView: true }) : undefined;
        return () => {
          if (generation !== this.generation) return;
          void closeView?.();
          this.setSnapshot({ nativeFeatures: (this.snapshot.nativeFeatures ?? []).filter(feature => feature !== id) });
        };
      },
      registerNativePlanningView: (mode: NativeShelfViewMode, name: string, iconUrl?: string): Dispose => {
        guard();
        const nativeModes: Record<string, NativeShelfViewMode> = { list: "list", kanban: "kanban", matrix: "eisenhower", metrics: "metrics" };
        if (!key.startsWith("official:") || nativeModes[key.slice("official:".length)] !== mode) throw new Error("Native planning views are reserved for matching official packages");
        return this.bridge(key).contribute("views", name, () => {}, { iconUrl, planningView: true, nativeMode: mode });
      },
      addCommand: (id, name, run, shortcut, options): Dispose => {
        guard();
        return this.registerCommand(id, name, run, shortcut, options?.launcherMenu === true ? key : undefined);
      },
    };
  }
  private setLauncherStatus(key: string, status?: PluginLauncherStatus) {
    const previous = this.snapshot.launcherStatus[key];
    if (previous?.label === status?.label && previous?.weather === status?.weather && previous?.active === status?.active) return;
    const launcherStatus = { ...this.snapshot.launcherStatus };
    if (status) launcherStatus[key] = status;
    else delete launcherStatus[key];
    this.setSnapshot({ launcherStatus });
  }
  private registerCommand(id: string, name: string, run: () => void | Promise<void>, shortcut?: string, launcherOwner?: string): Dispose {
    if (this.commands.has(id)) throw new Error("Duplicate plugin command");
    const command = { name, run, shortcut, launcherOwner };
    this.commands.set(id, command);
    this.setSnapshot({});
    emitPluginEvent("commands:changed");
    return () => {
      if (this.commands.get(id) !== command) return;
      this.commands.delete(id);
      this.setSnapshot({});
      emitPluginEvent("commands:changed");
    };
  }
  getLauncherCommands(owner: string) {
    const isEnabled = () => !this.snapshot.safeMode && this.snapshot.preferences.installed[owner]?.enabled === true;
    if (!isEnabled()) return [];
    return [...this.commands.entries()]
      .filter(([, command]) => command.launcherOwner === owner && typeof command.name === "string" && command.name.trim())
      .slice(0, 8)
      .map(([id, command]) => ({
        name: command.name.trim().slice(0, 120),
        run: async () => {
          if (!isEnabled() || this.commands.get(id) !== command) return;
          await command.run();
        },
      }));
  }
  executeCommand = async (id: string) => { const command = this.commands.get(id); if (!command) throw new Error("Unknown plugin command"); await command.run(); };
  getActiveThemeDescriptor = () => {
    const key = this.snapshot.preferences.activeTheme;
    const item = key && this.snapshot.preferences.installed[key];
    return item && this.themeSignature && !this.snapshot.safeMode ? { accountId: this.account, sha256: item.sha256, config: this.getConfig(item.key) } : undefined;
  };
  private requireReadingAccount(account: string) {
    if (!this.host || this.account !== account || this.snapshot.safeMode ||
      !this.snapshot.preferences.installed["official:reading"]?.enabled ||
      !this.snapshot.nativeFeatures?.includes("reading")) throw new Error("Reading is inactive or the account changed");
  }
  async readingWeRead(action: import("../reading/wereadConnection").WeReadAction, candidate?: string, expectedAccount?: string) {
    const account=this.account, generation=this.generation;
    if(expectedAccount!==undefined&&account!==expectedAccount)throw Error("Reading account changed");
    this.requireReadingAccount(account);
    const { requestWeRead }=await import("../reading/wereadConnection");
    this.requireReadingAccount(account);
    if(generation!==this.generation)throw Error("Reading account changed");
    const result=await requestWeRead(account,action,candidate);
    this.requireReadingAccount(account);
    if(generation!==this.generation)throw Error("Reading account changed");
    return result;
  }
  async readReadingLibrary(account: string): Promise<unknown | null> {
    this.requireReadingAccount(account);
    const generation = this.generation;
    const result = await this.getValue("official:reading", "library-v1", true);
    this.requireReadingAccount(account);
    if (generation !== this.generation) throw new Error("Reading account changed");
    return result;
  }
  async writeReadingLibrary(account: string, value: unknown): Promise<void> {
    this.requireReadingAccount(account);
    const generation = this.generation;
    await this.writeValue("official:reading", "library-v1", value, false);
    this.requireReadingAccount(account);
    if (generation !== this.generation) throw new Error("Reading account changed");
  }
  private async getValue(owner: string, key: string, requireKnown = false): Promise<unknown | null> {
    const scope = this.scope(), account = this.account;
    const pendingKey = scope + `pending:${owner}:${key}`, valueKey = scope + `value:${owner}:${key}`;
    const knownKey = scope + `known:${owner}:${key}`;
    const pending = await cacheGet<PendingValue>(pendingKey);
    if (scope !== this.scope()) throw new Error("Extension account changed");
    if (pending) return pending.remove ? null : pending.value;
    if (account !== "preview") {
      try {
        const value = await getExtensionValue(owner, key, account);
        if (scope !== this.scope()) throw new Error("Extension account changed");
        const queued = await cacheGet<PendingValue>(pendingKey);
        if (queued) return queued.remove ? null : queued.value;
        await cachePut(valueKey, value);
        if (requireKnown) await cachePut(knownKey, true);
        return value;
      } catch {
        if (scope !== this.scope()) throw new Error("Extension account changed");
        // A failed first read must not be mistaken for an empty cloud library.
        const cached = await cacheGet(valueKey);
        if (requireKnown && cached === null && !await cacheGet<boolean>(knownKey)) throw new Error("Connect once to load the existing library");
        return cached;
      }
    }
    return cacheGet(valueKey);
  }
  private async writeValue(owner: string, key: string, value: unknown, remove: boolean) {
    if (!key || key.length > 200 || /[\x00-\x1f]/.test(key)) throw new Error("Invalid storage key");
    const serialized = JSON.stringify(value); if (serialized === undefined || serialized.length > 1024 * 1024) throw new Error("Store JSON values smaller than 1 MiB per key");
    const scope = this.scope(), account = this.account;
    const pending: PendingValue = { owner, key, value: JSON.parse(serialized), remove, id: crypto.randomUUID() };
    await cachePut(scope + `value:${owner}:${key}`, remove ? null : pending.value);
    if (account !== "preview") await cachePut(scope + `pending:${owner}:${key}`, pending);
    if (scope !== this.scope() || account !== this.account) return;
    if (account !== "preview") void this.flushQueue();
    emitPluginEvent(`storage:${owner}`, { key, value: remove ? null : pending.value });
  }
  private flushing = false;
  private async flushQueue() {
    if (this.flushing || !this.account || this.account === "preview" || !navigator.onLine) return;
    this.flushing = true; const scope = this.scope();
    try {
      const account = this.account, generation = this.generation;
      if ((await cacheEntries(scope + "v2-storage:")).length) {
        const { flushVersionedStorage } = await import("./versionedStorage");
        await flushVersionedStorage(versionedBackend, account, () => scope === this.scope() && generation === this.generation,
          (owner, key) => emitPluginEvent("v2-storage:" + JSON.stringify([account, owner, key])));
      }
      for (const [key, bytes] of await cacheEntries<Uint8Array>(scope + "upload:")) { if (scope !== this.scope()) return; await putPrivatePackage(key.slice((scope + "upload:").length), bytes, account); await cacheDelete(key); }
      for (const [key, pending] of await cacheEntries<PendingValue>(scope + "pending:")) {
        if (scope !== this.scope()) return;
        if (pending.remove) await removeExtensionValue(pending.owner, pending.key, account); else await setExtensionValue(pending.owner, pending.key, pending.value, account);
        const current = await cacheGet<PendingValue>(key); if (current?.id === pending.id) await cacheDelete(key);
      }
    } catch (error) { console.warn("[extensions] cloud writes queued", error); this.setSnapshot({ error: "扩展同步暂未完成，本机修改已保留，将自动重试。 / Extension sync pending; local changes are saved and will retry." }); }
    finally { this.flushing = false; }
  }
  private async unload(key: string) { const active = this.loaded.get(key); if (active) { this.loaded.delete(key); await active.plugin.dispose(); } }
  private assertInstalledManifest(item: InstalledExtension, actual: ExtensionPackage["manifest"]) {
    if (actual.id !== item.manifest.id || actual.version !== item.manifest.version ||
      actual.kind !== item.manifest.kind || actual.apiVersion !== item.manifest.apiVersion) throw new Error("Package metadata mismatch");
    const incompatible = compatibility(actual, platform());
    if (incompatible) throw new Error(incompatible);
  }

  private async readInstalledPackage(item: InstalledExtension) {
    if (item.manifest.apiVersion === 2) {
      const { EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL, PREVIEW_CATALOG_URL } = await import("./previewCatalogV2");
      const name = `packages-v2/${item.manifest.id}-${item.manifest.version}-${item.sha256}.navopackage.json`;
      const official = [EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL, PREVIEW_CATALOG_URL];
      if (item.sourceId !== "official" || !this.allowsV2Preview() ||
        !official.some(url => new URL(name, url).href === item.downloadUrl)) throw new Error("Protocol 2 requires its official immutable source");
    }
    const pkg = await readPackage(await this.packageBytes(item));
    this.assertInstalledManifest(item, pkg.manifest);
    return pkg;
  }

  private async activate(item: InstalledExtension) {
    const generation = this.generation;
    const pkg = await this.readInstalledPackage(item);
    if (generation !== this.generation) return;
    const plugin = await this.loadInstalledPlugin(pkg, item.key);
    if (generation !== this.generation) { await plugin.dispose(); return; }
    this.loaded.set(item.key, { hash: item.sha256, plugin, config: JSON.stringify(this.getConfig(item.key)) });
  }
  async importLocalWorkspaceExtensions(targetAccountId: string, localPreferences?: ExtensionPreferences) {
    if (!targetAccountId || targetAccountId === "preview" || !localPreferences) return;
    const prefs = normalizeExtensionPreferences(localPreferences);
    for (const item of Object.values(prefs.installed)) {
      const targetKey = `account:${targetAccountId}:package:${item.sha256}`;
      const existing = await cacheGet<Uint8Array>(targetKey);
      if (!existing) {
        const localBytes = await cacheGet<Uint8Array>(`account:preview:package:${item.sha256}`);
        if (localBytes instanceof Uint8Array && await sha256(localBytes) === item.sha256) {
          await cachePut(targetKey, localBytes);
          if (!item.downloadUrl) {
            await cachePut(`account:${targetAccountId}:upload:${item.sha256}`, localBytes);
          }
        }
      }
      this.failed.delete(item.key);
    }
  }

  async captureBackupData(settings: import("../types").Settings) {
    const account = this.ensureHost().getAccountId() || "preview";
    const { capturePortablePluginData } = await import("./backup");
    return capturePortablePluginData(account, settings);
  }

  async restoreBackupData(data: PortablePluginData) {
    const account = this.ensureHost().getAccountId() || "preview";
    const generation = this.generation;
    const current = () => this.account === account && this.generation === generation && !!this.host && (this.host.getAccountId() || "preview") === account;
    if (!current()) throw new Error("Workspace changed during restore");
    if (data.readingV1 === undefined && data.readingV2 === undefined) return;
    // V2 libraries are currently preview-only. Do not replace the V1 library
    // with an older copy from a mixed backup when restoring to a V1 host.
    const readingV1 = data.readingV2 !== undefined && !this.allowsV2Preview() ? data.readingV2 : data.readingV1;
    if (this.allowsV2Preview() && data.readingV2 !== undefined) {
      const { createVersionedStorage } = await import("./versionedStorage");
      const { legacyFingerprint } = await import("../../plugin-previews/reading/model");
      const key = "library-v2", owner = "official:reading";
      const notify = (id: string, name: string) => emitPluginEvent("v2-storage:" + JSON.stringify([account, id, name]));
      const storage = createVersionedStorage({ account, owner, current, backend: versionedBackend, notify, subscribe: () => () => {} });
      const signal = new AbortController().signal;
      const existing = await storage.read(key, signal);
      if (existing.status !== "value" && existing.status !== "absent") throw new Error("Reading library changed or is unavailable");
      const previousLegacy = readingV1 === undefined ? await this.getValue(owner, "library-v1", true) : readingV1;
      const value = data.readingV2 === null ? null : { ...data.readingV2, legacyFingerprint: await legacyFingerprint(previousLegacy) };
      if (!current()) throw new Error("Workspace changed during restore");
      const command = { expectedRevision: existing.revision, operationId: crypto.randomUUID() };
      const result = await storage.write(key, value === null ? { kind: "remove", ...command } :
        { kind: "set", value: JSON.parse(JSON.stringify(value)), ...command }, signal);
      if (result.status !== "committed" && result.status !== "pending") throw new Error("Reading library could not be restored");
    }
    if (readingV1 !== undefined) {
      if (!current()) throw new Error("Workspace changed during restore");
      await this.writeValue("official:reading", "library-v1", readingV1, readingV1 === null);
      if (!current()) throw new Error("Workspace changed during restore");
      await cachePut(this.scope() + "known:official:reading:library-v1", true);
    }
  }

  async prefetchBackupPackages(preferences: ExtensionPreferences, embedded?: Record<string, string>) {
    const account = this.ensureHost().getAccountId() || "preview", generation = this.generation;
    const current = () => this.account === account && this.generation === generation && !!this.host && (this.host.getAccountId() || "preview") === account;
    const missing: string[] = [];
    const items = Object.values(preferences.installed);
    for (let i = 0; i < items.length; i += 4) {
      await Promise.all(items.slice(i, i + 4).map(async item => {
        if (!current()) return;
        if (compatibility(item.manifest, platform()) || (item.manifest.apiVersion === 2 && !this.allowsV2Preview())) {
          this.backupPackageRetries.delete(item.key);
          missing.push(item.manifest.name);
          return;
        }
        try {
          if (embedded?.[item.sha256] && item.manifest.apiVersion === 1) {
            const bytes = Uint8Array.from(atob(embedded[item.sha256]), value => value.charCodeAt(0));
            if (await sha256(bytes) !== item.sha256) throw new Error("Package integrity check failed");
            this.assertInstalledManifest(item, (await readPackage(bytes)).manifest);
            if (!current()) return;
            await cachePut(`account:${account}:package:${item.sha256}`, bytes);
          } else await this.readInstalledPackage(item);
          if (current()) { this.backupPackageRetries.delete(item.key); this.failed.delete(item.key); }
        } catch {
          if (current()) {
            this.backupPackageRetries.set(item.key, item.sha256);
            missing.push(item.manifest.name);
          }
        }
      }));
    }
    if (!current()) throw new Error("Workspace changed during restore");
    return missing;
  }

  async retryBackupPackage(key: string) {
    const preferences = this.snapshot.preferences;
    const item = preferences.installed[key];
    if (!item) return;
    const missing = await this.prefetchBackupPackages({ ...preferences, installed: { [key]: item } });
    if (missing.length) throw new Error("Plugin package unavailable / 暂时无法取得对应版本的插件包");
    await this.restorePackages();
  }

  private async resumeBackupDownloads(generation: number, preferences: ExtensionPreferences) {
    const scope = this.scope();
    for (const item of Object.values(preferences.installed)) {
      if (!(item as RestoredExtension).restoredFromBackup || compatibility(item.manifest, platform()) ||
        (item.manifest.apiVersion === 2 && !this.allowsV2Preview())) continue;
      const hasPackage = await cacheGet(scope + "package:" + item.sha256);
      if (generation !== this.generation) return;
      if (!hasPackage && this.snapshot.preferences.installed[item.key]?.sha256 === item.sha256) {
        this.backupPackageRetries.set(item.key, item.sha256);
      }
    }
    if (generation !== this.generation || !this.backupPackageRetries.size) return;
    if (navigator.onLine) await this.restorePackages();
    else this.setSnapshot({ status: { ...this.snapshot.status, ...Object.fromEntries(
      [...this.backupPackageRetries.keys()].map(key => [key, "插件包待下载 / Package download pending"]),
    ) } });
  }

  private async restorePackages() {
    const generation = this.generation;
    if (!this.host) return;
    this.reconcileTail = this.reconcileTail.catch(() => {}).then(async () => {
      if (generation !== this.generation || !this.host) return;
      const preferences = this.snapshot.preferences;
      const installed = Object.fromEntries(Object.entries(preferences.installed).filter(([key, item]) => this.backupPackageRetries.get(key) === item.sha256));
      for (const key of this.backupPackageRetries.keys()) if (!installed[key]) this.backupPackageRetries.delete(key);
      if (Object.keys(installed).length && !this.backupPackageRetryInFlight) {
        this.backupPackageRetryInFlight = true;
        try { await this.prefetchBackupPackages({ ...preferences, installed }); }
        catch { if (generation !== this.generation) return; }
        finally { this.backupPackageRetryInFlight = false; }
      }
      this.failed.clear(); await this.reconcile(generation);
    });
    await this.reconcileTail;
  }
  private async publishBundledMigration(entry: CatalogEntry, generation: number) {
    try {
      const bytes = await this.packageBytes(entry);
      if (generation !== this.generation) return false;
      await this.publishPackage(entry.sha256, bytes);
      return generation === this.generation;
    } catch (error) {
      if (generation === this.generation) this.setSnapshot({ error: errorText(error) });
      return false;
    }
  }
  private async migrateLegacy() {
    const host = this.ensureHost(), preferences = this.snapshot.preferences, settings = host.getSettings();
    const generation = this.generation;
    const { getBundledExtension } = await import("./officialCatalog");
    if (generation !== this.generation) return;
    const next = { ...preferences, installed: { ...preferences.installed } };
    let changed = false;
    const addDefault = (entry: CatalogEntry, enabled: boolean, downloadUrl?: string) => {
      const key = `official:${entry.manifest.id}`, now = new Date().toISOString();
      next.installed[key] = { key, sourceId: "official", manifest: entry.manifest, sha256: entry.sha256, downloadUrl, enabled, installedAt: now, updatedAt: now };
      changed = true;
    };
    const legacyTimer = next.installed["official:countdown"] || next.installed["official:flowtime"];
    if (legacyTimer || !next.migratedTimers) {
      const key = "official:pomodoro";
      if (legacyTimer || settings.focusModeDefault === "flowtime" || settings.widgetTimerPreferences?.mode === "countdown") {
        const existing = next.installed[key];
        if (existing && (existing.manifest.apiVersion === 1 || this.allowsV2Preview())) {
          next.installed[key] = { ...existing, enabled: true };
        } else {
          const entry = getBundledExtension("pomodoro");
          if (!entry || !await this.publishBundledMigration(entry, generation)) return;
          addDefault(entry, true);
        }
        next.removed = { ...next.removed };
        delete next.removed[key];
      }
      next.migratedTimers = true;
      changed = true;
    }
    for (const id of retiredCoreIds) {
      const key = `official:${id}`;
      if (!next.installed[key]) continue;
      delete next.installed[key];
      next.removed = { ...next.removed, [key]: new Date().toISOString() };
      changed = true;
    }
    if (!preferences.migratedLegacy) {
      const needed = settings.enabledPlugins?.includes("pomodoro") || settings.focusModeDefault === "pomodoro" || settings.widgetTimerPreferences?.mode === "pomodoro";
      if (needed && !next.installed["official:pomodoro"] && !next.removed["official:pomodoro"]) {
        const entry = getBundledExtension("pomodoro")!;
        if (await this.publishBundledMigration(entry, generation)) {
          addDefault(entry, true);
          const config = { ...settings.pluginConfigs?.pomodoro, ...settings.widgetTimerPreferences };
          await host.saveSettings({ extensionConfigs: { ...settings.extensionConfigs, "official:pomodoro": config } });
        } else if (generation !== this.generation) return;
      }
      if (!needed || next.installed["official:pomodoro"] || next.removed["official:pomodoro"]) { next.migratedLegacy = true; changed = true; }
    }
    if (!preferences.migratedPlanningViews || !preferences.migratedShelfViews) {
      let complete = true;
      const builtins: Array<{ id: string; enabled: boolean }> = [
        { id: "kanban", enabled: settings.featureKanbanViewEnabled === true },
        { id: "matrix", enabled: settings.featureQuadrantViewEnabled === true },
        { id: "metrics", enabled: settings.featureMetricsEnabled !== false },
      ];
      for (const { id, enabled } of builtins) {
        if (!enabled && id !== "metrics") continue;
        const key = `official:${id}`;
        if (next.installed[key] || next.removed[key]) continue;
        const entry = getBundledExtension(id);
        if (!entry || !await this.publishBundledMigration(entry, generation)) {
          if (generation !== this.generation) return;
          complete = false; continue;
        }
        addDefault(entry, enabled);
      }
      if (complete) { next.migratedPlanningViews = true; next.migratedShelfViews = true; changed = true; }
    }
    if (!preferences.migratedNativeFeatures) {
      let complete = true;
      const seeds = [
        { id: "habits", install: true, enabled: settings.featureHabitsEnabled !== false },
        { id: "navo-ai", install: true, enabled: settings.hideAi !== true },
        { id: "engagement", install: settings.featureEngagementEnabled === true, enabled: true },
      ];
      for (const { id, install, enabled } of seeds) {
        const key = `official:${id}`;
        if (!install || next.installed[key] || next.removed[key]) continue;
        const entry = getBundledExtension(id);
        if (!entry || !await this.publishBundledMigration(entry, generation)) {
          if (generation !== this.generation) return;
          complete = false; continue;
        }
        addDefault(entry, enabled, entry.downloadUrl);
      }
      if (complete) { next.migratedNativeFeatures = true; changed = true; }
    }
    if (platform() === "desktop" && !preferences.migratedDesktopWidget) {
      const key = "official:desktop-widget";
      if (!next.installed[key] && !next.removed[key]) {
        const entry = getBundledExtension("desktop-widget");
        if (entry && await this.publishBundledMigration(entry, generation)) addDefault(entry, settings.featureWidgetEnabled !== false, entry.downloadUrl);
        else if (generation !== this.generation) return;
      }
      if (next.installed[key] || next.removed[key]) { next.migratedDesktopWidget = true; changed = true; }
    }
    const bridgeKey = "official:cloud-drive-sync";
    if (host.getAccountId() && !this.bridgeDiscoveryChecked && !next.installed[bridgeKey] && !next.removed[bridgeKey] && window.plannerApi?.listSyncBridgeStatuses) {
      // Status is account-wide. Stopped means a registered bridge, not an uninstall.
      // Revisit Beta 132's empty migration marker once per account/session.
      const statuses = await window.plannerApi.listSyncBridgeStatuses().catch(() => undefined);
      if (generation !== this.generation) return;
      if (statuses) {
        if (statuses.length) {
          const entry = getBundledExtension("cloud-drive-sync");
          if (entry && await this.publishBundledMigration(entry, generation)) {
            addDefault(entry, true, entry.downloadUrl);
            next.migratedCloudDriveSync = true;
            this.bridgeDiscoveryChecked = true;
          } else if (generation !== this.generation) return;
        } else this.bridgeDiscoveryChecked = true;
      }
    }
    if (settings.featureTemplatesEnabled === true && !next.installed["official:schedule-templates"] && !next.removed["official:schedule-templates"]) {
      const entry = getBundledExtension("schedule-templates")!;
      if (await this.publishBundledMigration(entry, generation)) addDefault(entry, true);
      else if (generation !== this.generation) return;
    }
    // A new Class Timetable package is a user-visible update, not a legacy
    // conversion. Surface it through the ordinary manual/opt-in update flow.
    const legacyTools = Object.values(next.installed).filter((item) =>
      !(item as RestoredExtension).restoredFromBackup && item.manifest.id !== "class-timetable" && toolPageMigrations.has(item.manifest.id) && (item.sourceId === "official" ||
        (item.sourceId === "imported" && item.manifest.author === "NavoPath" && item.manifest.repository === "https://github.com/shawn89890916/NavoPath-planner")));
    for (const item of legacyTools) {
      const entry = getBundledExtension(item.manifest.id);
      if (!entry || compareVersions(entry.manifest.version, item.manifest.version) <= 0) continue;
      if (!await this.publishBundledMigration(entry, generation)) { if (generation !== this.generation) return; continue; }
      next.installed[item.key] = { ...item, manifest: entry.manifest, sha256: entry.sha256, downloadUrl: entry.downloadUrl, updatedAt: new Date().toISOString(), previous: undefined };
      this.failed.delete(item.key);
      changed = true;
    }
    if (generation !== this.generation || !changed) return;
    // An explicit install/uninstall or fresher account settings arriving during
    // migration win; the already queued reconciliation retries the migration.
    if (this.snapshot.preferences !== preferences) { this.bridgeDiscoveryChecked = false; return; }
    next.updatedAt = new Date().toISOString(); this.setSnapshot({ preferences: next }); await host.saveSettings({ extensions: next });
  }
  private async reconcile(generation: number) {
    if (!this.host || generation !== this.generation) return;
    await this.migrateLegacy();
    if (generation !== this.generation) return;
    const prefs = this.snapshot.preferences, statuses: Record<string,string> = {};
    for (const [key, active] of this.loaded) if (this.snapshot.safeMode || !prefs.installed[key]?.enabled || prefs.installed[key]?.sha256 !== active.hash || (prefs.installed[key]?.manifest.apiVersion === 2 && !this.allowsV2Preview())) await this.unload(key);
    try { localStorage.setItem(this.scope() + "booting", "true"); } catch { /* recovery remains available via URL */ }
    try {
      for (const item of Object.values(prefs.installed)) {
        if (generation !== this.generation) return;
        if (item.manifest.apiVersion === 2 && !this.allowsV2Preview()) { statuses[item.key] = "V2 local preview only / V2 仅本地预览"; continue; }
        const incompatible = compatibility(item.manifest, platform());
        if (incompatible) { statuses[item.key] = incompatible; continue; }
        if (this.snapshot.safeMode) { statuses[item.key] = "受限模式 / Restricted mode"; continue; }
        if (item.manifest.kind === "theme") continue;
        if (!item.enabled) { statuses[item.key] = "已停用 / Disabled"; continue; }
        if (!this.loaded.has(item.key) && !this.failed.has(item.key)) {
          try { await this.activate(item); } catch (error) { this.failed.add(item.key); statuses[item.key] = errorText(error); }
        }
        const active = this.loaded.get(item.key);
        if (active) { const config = JSON.stringify(this.getConfig(item.key)); if (config !== active.config) { active.config = config; try { await active.plugin.configChanged(this.getConfig(item.key)); } catch (error) { statuses[item.key] = errorText(error); } } }
        statuses[item.key] ||= active ? "运行中 / Running" : this.snapshot.status[item.key] || "加载失败，请重新启用 / Load failed; re-enable to retry";
      }
      const selected = !this.snapshot.safeMode && prefs.activeTheme ? prefs.installed[prefs.activeTheme] : undefined;
      const packageSignature = selected && !compatibility(selected.manifest, platform()) ? `${selected.key}:${selected.sha256}` : "";
      const options = selected ? this.getConfig(selected.key) : {};
      const signature = packageSignature ? `${packageSignature}:${JSON.stringify(options)}` : "";
      if (signature !== this.themeSignature) {
        if (packageSignature && packageSignature === this.themePackageSignature && this.themeCleanup.updateOptions) {
          this.themeCleanup.updateOptions(options);
          this.themeSignature = signature;
          statuses[selected!.key] = "当前主题 / Active theme";
        } else {
          await this.themeCleanup(); this.themeCleanup = () => {}; this.themeSignature = ""; this.themePackageSignature = "";
          if (selected && signature) { try { this.themeCleanup = applyExtensionTheme(await this.readInstalledPackage(selected), options); this.themeSignature = signature; this.themePackageSignature = packageSignature; statuses[selected.key] = "当前主题 / Active theme"; } catch (error) { statuses[selected.key] = errorText(error); } }
        }
      }
      for (const [key, hash] of this.backupPackageRetries) {
        if (prefs.installed[key]?.sha256 === hash) statuses[key] = "插件包待下载 / Package download pending";
      }
      this.setSnapshot({ status: statuses });
    } finally {
      try { localStorage.removeItem(this.scope() + "booting"); } catch { /* no persistence */ }
      if (generation === this.generation) {
        const firstReady = !this.ready; this.ready = true;
        window.dispatchEvent(new CustomEvent("navopath:extensions-ready"));
        if (firstReady) {
          void this.resumeBackupDownloads(generation, prefs).catch(() => {});
          this.queueAutomaticCheck();
        }
      }
    }
  }
}
