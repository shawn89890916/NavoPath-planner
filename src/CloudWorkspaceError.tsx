import { createLocalWorkspaceApi } from "./browserFallback";
import { getDefaultSettings, normalizeSettings } from "./defaultSettings";
import { hasPlannerContent } from "./desktopCloudSignup";
import type { PortablePluginData } from "./extensions/backup";
import { normalizeExtensionPreferences } from "./extensions/packages";
import type { ExtensionPreferences } from "./extensions/types";
import { mergePlannerData, preparePlannerDataRestore, SYNC_COLLECTIONS, withDeletionTombstones } from "./syncMerge";
import type { PlannerApi, PlannerData, Settings } from "./types";
import { ProductIcon } from "./WorkspacePresentation";
import type { Language } from "./i18n";
import type { DialogChoice } from "./InAppDialog";

export default function CloudWorkspaceError(props: {
  lang: Language;
  message: string;
  busy: boolean;
  onRetry: () => void;
  onUseLocal: () => void;
}) {
  const zh = props.lang === "zh";
  return (
    <main className="df-auth-shell">
      <section className="df-auth-card df-cloud-error-card" role="alert">
        <div className="df-auth-brand"><ProductIcon compact /><div><strong>NavoPath</strong><span>{zh ? "账户数据仍安全保存在云端" : "Your account data is still safe in the cloud"}</span></div></div>
        <h1>{zh ? "暂时无法载入工作区" : "Workspace temporarily unavailable"}</h1>
        <p>{zh ? "网络连接中断时，NavoPath 不会再打开空白账户或启动新手教程，也不会用空数据覆盖原有内容。请恢复网络后重试。" : "When the connection drops, NavoPath will no longer open a blank account or start onboarding, and it will never replace existing content with empty data. Reconnect and try again."}</p>
        {props.message && <p className="df-auth-error">{props.message}</p>}
        <div className="df-cloud-error-actions">
          <button type="button" disabled={props.busy} onClick={props.onRetry}>{props.busy ? (zh ? "正在重试…" : "Retrying…") : (zh ? "重新载入" : "Reload workspace")}</button>
          <button type="button" className="quiet" disabled={props.busy} onClick={props.onUseLocal}>{zh ? "在本机使用" : "Use this device locally"}</button>
        </div>
      </section>
    </main>
  );
}

const AUTO_SEEDED_DEFAULT_PLUGINS = new Set([
  "official:metrics",
  "official:habits",
  "official:navo-ai",
  "official:desktop-widget",
]);

const NON_PORTABLE_SETTING_KEYS = new Set<keyof Settings>([
  "hasApiKey",
  "apiKeyPreview",
  "acceptBetaUpdates",
  "lastSyncedAt",
  "extensionMcpAccess",
  "extensions",
  "extensionConfigs",
  "extensionConfigUpdatedAt",
  "workspaceGuideStep",
  "workspaceGuideTaskId",
  "displayName",
  "avatarDataUrl",
]);

const MAX_CLOCK_SKEW_MS = 7 * 24 * 60 * 60 * 1_000;

function jsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

function parseMs(value: unknown): number {
  if (typeof value !== "string") return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function maxTimestampMs(values: unknown[], baseMs: number): number {
  let max = baseMs;
  const limit = baseMs + MAX_CLOCK_SKEW_MS;
  for (const value of values) {
    const ms = parseMs(value);
    if (ms > max && ms <= limit) max = ms;
  }
  return max;
}

function hasReadingContent(pluginData?: PortablePluginData | null): boolean {
  return Boolean(pluginData?.readingV1?.books?.length || pluginData?.readingV2?.books?.length);
}

export function hasCustomLocalExtensions(settings: Settings): boolean {
  const prefs = normalizeExtensionPreferences(settings.extensions);
  if (prefs.activeTheme) return true;
  if (Object.keys(prefs.installed).some((key) => !AUTO_SEEDED_DEFAULT_PLUGINS.has(key))) return true;
  return Object.values(settings.extensionConfigs || {}).some((config) => config && Object.keys(config).length > 0);
}

export function prepareDeviceOverwriteData(
  cloudData: PlannerData,
  localData: PlannerData,
  nowIso = new Date().toISOString(),
): PlannerData {
  const baseMs = parseMs(nowIso) || Date.now();
  const timestamps: unknown[] = [...Object.values(cloudData.sync?.deleted || {})];
  for (const collection of SYNC_COLLECTIONS) {
    const list = (cloudData as unknown as Record<string, unknown>)[collection];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const record = item as { updatedAt?: string; createdAt?: string; savedAt?: string };
      timestamps.push(record.updatedAt, record.createdAt, record.savedAt);
    }
  }
  const effectiveIso = new Date(Math.max(baseMs, maxTimestampMs(timestamps, baseMs) + 1)).toISOString();
  const { sync: _localDeletions, ...localWithoutSync } = localData;
  const prepared = preparePlannerDataRestore(localWithoutSync, cloudData, effectiveIso);
  return hasPlannerContent(cloudData)
    ? withDeletionTombstones(cloudData, prepared, effectiveIso)
    : prepared;
}

export function mergeDeviceSettingsIntoCloud(
  cloudSettings: Settings,
  localSettings: Settings,
  mode: "overwrite" | "merge",
  options: { hasContent?: boolean; now?: string } = {},
): Settings {
  const defaults = getDefaultSettings();
  const cloud = normalizeSettings(cloudSettings);
  const local = normalizeSettings(localSettings);
  const cloudExt = normalizeExtensionPreferences(cloud.extensions);
  const localExt = normalizeExtensionPreferences(local.extensions);

  const baseMs = parseMs(options.now) || Date.now();
  const extTimestamps: unknown[] = [
    cloudExt.updatedAt,
    localExt.updatedAt,
    ...Object.values(cloudExt.removed),
    ...Object.values(localExt.removed),
    ...Object.values(cloudExt.installed).map((item) => item.updatedAt || item.installedAt),
    ...Object.values(localExt.installed).map((item) => item.updatedAt || item.installedAt),
    ...Object.values(cloud.extensionConfigUpdatedAt || {}),
    ...Object.values(local.extensionConfigUpdatedAt || {}),
  ];
  const effectiveIso = new Date(Math.max(baseMs, maxTimestampMs(extTimestamps, baseMs) + 1)).toISOString();

  let nextExtensions: ExtensionPreferences;
  const nextConfigs: Record<string, Record<string, unknown>> = {};
  const nextConfigUpdatedAt: Record<string, string> = {};

  if (mode === "overwrite") {
    const installed: ExtensionPreferences["installed"] = {};
    const removed: ExtensionPreferences["removed"] = { ...cloudExt.removed };
    for (const [key, item] of Object.entries(localExt.installed)) {
      delete removed[key];
      installed[key] = { ...item, updatedAt: effectiveIso };
    }
    for (const key of Object.keys(cloudExt.installed)) {
      if (!installed[key]) removed[key] = effectiveIso;
    }
    const activeTheme = localExt.activeTheme && installed[localExt.activeTheme]?.manifest.kind === "theme"
      ? localExt.activeTheme
      : null;
    nextExtensions = normalizeExtensionPreferences({
      ...localExt,
      installed,
      removed,
      activeTheme,
      updatedAt: effectiveIso,
    });
    for (const [key, cfg] of Object.entries(local.extensionConfigs || {})) {
      nextConfigs[key] = cfg;
      nextConfigUpdatedAt[key] = effectiveIso;
    }
    for (const key of Object.keys(cloud.extensionConfigs || {})) {
      if (!(key in nextConfigs)) {
        nextConfigs[key] = {};
        nextConfigUpdatedAt[key] = effectiveIso;
      }
    }
  } else {
    const installed: ExtensionPreferences["installed"] = { ...cloudExt.installed };
    const removed: ExtensionPreferences["removed"] = { ...cloudExt.removed };
    for (const [key, item] of Object.entries(localExt.installed)) {
      const existing = installed[key];
      const localTime = parseMs(item.updatedAt || item.installedAt);
      const existingTime = existing ? parseMs(existing.updatedAt || existing.installedAt) : -1;
      const shouldAdopt = !existing || localTime >= existingTime || Boolean(removed[key]);
      if (shouldAdopt) {
        delete removed[key];
        installed[key] = { ...item, updatedAt: effectiveIso };
      }
    }
    const sourcesById = new Map(cloudExt.sources.map((source) => [source.id, source]));
    for (const source of localExt.sources) {
      if (!sourcesById.has(source.id)) sourcesById.set(source.id, source);
    }
    const activeThemeCandidate = cloudExt.activeTheme || localExt.activeTheme || null;
    const activeTheme = activeThemeCandidate && installed[activeThemeCandidate]?.manifest.kind === "theme"
      ? activeThemeCandidate
      : null;
    const headerOrder = Array.from(new Set([...(cloudExt.headerOrder || []), ...(localExt.headerOrder || [])]));
    nextExtensions = normalizeExtensionPreferences({
      ...cloudExt,
      sources: Array.from(sourcesById.values()),
      installed,
      removed,
      activeTheme,
      headerOrder,
      compactPlacements: { ...(localExt.compactPlacements || {}), ...(cloudExt.compactPlacements || {}) },
      compactDockLimit: cloudExt.compactDockLimit ?? localExt.compactDockLimit,
      migratedLegacy: cloudExt.migratedLegacy || localExt.migratedLegacy,
      migratedPlanningViews: cloudExt.migratedPlanningViews || localExt.migratedPlanningViews,
      migratedShelfViews: cloudExt.migratedShelfViews || localExt.migratedShelfViews,
      migratedTimers: cloudExt.migratedTimers || localExt.migratedTimers,
      migratedNativeFeatures: cloudExt.migratedNativeFeatures || localExt.migratedNativeFeatures,
      migratedDesktopWidget: cloudExt.migratedDesktopWidget || localExt.migratedDesktopWidget,
      migratedCloudDriveSync: cloudExt.migratedCloudDriveSync || localExt.migratedCloudDriveSync,
      updatedAt: effectiveIso,
    });
    for (const [key, cfg] of Object.entries(cloud.extensionConfigs || {})) {
      nextConfigs[key] = cfg;
      nextConfigUpdatedAt[key] = cloud.extensionConfigUpdatedAt?.[key] || effectiveIso;
    }
    for (const [key, cfg] of Object.entries(local.extensionConfigs || {})) {
      if (!(key in nextConfigs) || Object.keys(nextConfigs[key] || {}).length === 0) {
        nextConfigs[key] = cfg;
        nextConfigUpdatedAt[key] = effectiveIso;
      }
    }
  }

  const result: Settings = mode === "overwrite" ? { ...local } : { ...cloud };
  if (mode === "merge") {
    const defaultRecord = defaults as unknown as Record<string, unknown>;
    const cloudRecord = cloud as unknown as Record<string, unknown>;
    const localRecord = local as unknown as Record<string, unknown>;
    const resultRecord = result as unknown as Record<string, unknown>;
    for (const key of Object.keys(localRecord) as Array<keyof Settings>) {
      if (NON_PORTABLE_SETTING_KEYS.has(key)) continue;
      if (jsonEqual(cloudRecord[key], defaultRecord[key]) && !jsonEqual(localRecord[key], defaultRecord[key])) {
        resultRecord[key] = localRecord[key];
      }
    }
  }

  result.hasApiKey = cloud.hasApiKey;
  result.apiKeyPreview = cloud.apiKeyPreview;
  result.acceptBetaUpdates = cloud.acceptBetaUpdates;
  result.lastSyncedAt = cloud.lastSyncedAt;
  result.extensionMcpAccess = cloud.extensionMcpAccess;

  if (mode === "overwrite") {
    result.displayName = local.displayName !== defaults.displayName ? local.displayName : cloud.displayName;
    result.avatarDataUrl = local.avatarDataUrl || cloud.avatarDataUrl;
  } else {
    result.displayName = cloud.displayName !== defaults.displayName ? cloud.displayName : local.displayName;
    result.avatarDataUrl = cloud.avatarDataUrl || local.avatarDataUrl;
  }

  const doneGuide = Boolean(options.hasContent)
    || cloud.workspaceGuideStep === "done"
    || local.workspaceGuideStep === "done";
  if (doneGuide) {
    result.workspaceGuideStep = "done";
    result.workspaceGuideTaskId = "";
  } else {
    result.workspaceGuideStep = mode === "overwrite" ? local.workspaceGuideStep : cloud.workspaceGuideStep;
    result.workspaceGuideTaskId = mode === "overwrite" ? local.workspaceGuideTaskId : cloud.workspaceGuideTaskId;
  }

  result.extensions = nextExtensions;
  result.extensionConfigs = nextConfigs;
  result.extensionConfigUpdatedAt = nextConfigUpdatedAt;
  return normalizeSettings(result);
}

export type BootstrapResult = NonNullable<Awaited<ReturnType<NonNullable<PlannerApi["getBootstrap"]>>>>;

export type SignInReconciliationResult = {
  action: "none" | "auto-overwrite" | "merge" | "overwrite" | "cloud-only";
  baseline: BootstrapResult;
  portablePluginData?: PortablePluginData;
  overwritePluginData?: boolean;
  notice?: string;
};

export async function reconcileLocalWorkspaceOnSignIn({
  lang,
  api,
  baseline,
  choose,
  importLocalExtensions,
  captureLocalPluginData,
  onBeforePrompt,
  onAfterPrompt,
}: {
  lang: Language;
  api: PlannerApi;
  baseline: BootstrapResult;
  choose: (title: string, options: { message?: string; choices: DialogChoice[]; cancelLabel?: string }) => Promise<string | null>;
  importLocalExtensions?: (accountId: string, localPreferences?: ExtensionPreferences) => Promise<void>;
  captureLocalPluginData?: (localSettings: Settings) => Promise<PortablePluginData | undefined>;
  onBeforePrompt?: () => void;
  onAfterPrompt?: () => void;
}): Promise<SignInReconciliationResult> {
  const accountId = baseline.auth.user?.id;
  if (!accountId || !baseline.data || !baseline.settings) return { action: "none", baseline };

  const localApi = createLocalWorkspaceApi(true);
  const [localData, localSettings] = await Promise.all([localApi.getData(), localApi.getSettings()]);
  const localHasData = hasPlannerContent(localData);
  const localHasPlugins = hasCustomLocalExtensions(localSettings);
  const cloudHasData = hasPlannerContent(baseline.data);

  if (!localHasData && !localHasPlugins) {
    return { action: "none", baseline };
  }

  const applyToCloud = async (mode: "overwrite" | "merge", action: "auto-overwrite" | "merge" | "overwrite"): Promise<SignInReconciliationResult> => {
    const portablePluginData = captureLocalPluginData
      ? await captureLocalPluginData(localSettings).catch(() => undefined)
      : undefined;
    await importLocalExtensions?.(accountId, localSettings.extensions).catch(() => undefined);

    const { sync: _localDeletions, ...localWithoutSync } = localData;
    const nextData = mode === "overwrite"
      ? prepareDeviceOverwriteData(baseline.data!, localData)
      : mergePlannerData(baseline.data!, localWithoutSync);
    const nextSettings = mergeDeviceSettingsIntoCloud(baseline.settings!, localSettings, mode, {
      hasContent: localHasData || cloudHasData,
    });

    const savedData = await api.saveData(nextData);
    const savedSettings = await api.saveSettings(nextSettings);
    const revision = api.getKnownRemoteRevision?.() ?? baseline.revision;
    const nextBaseline: BootstrapResult = {
      ...baseline,
      data: savedData || nextData,
      settings: savedSettings || nextSettings,
      revision,
    };

    const notice = action === "auto-overwrite"
      ? (lang === "zh" ? "云端暂无任务，已自动同步本机数据、设置与插件。" : "Your cloud account was empty, so local data, settings, and plugins were synced automatically.")
      : action === "overwrite"
        ? (lang === "zh" ? "已用本机数据、设置与插件覆盖云端，本机副本仍保留。" : "Replaced cloud data, settings, and plugins with this device. The local copy stays here.")
        : (lang === "zh" ? "已将本机数据、设置与插件合并到云端，本机副本仍保留。" : "Merged local data, settings, and plugins into the cloud. The local copy stays here.");

    return {
      action,
      baseline: nextBaseline,
      portablePluginData: hasReadingContent(portablePluginData) ? portablePluginData : undefined,
      overwritePluginData: mode === "overwrite",
      notice,
    };
  };

  if (!cloudHasData) {
    return applyToCloud("overwrite", "auto-overwrite");
  }

  const zh = lang === "zh";
  const localTaskCount = localData.tasks.length;
  const localProjectCount = localData.projects.length;
  const cloudTaskCount = baseline.data.tasks.length;
  const cloudProjectCount = baseline.data.projects.length;

  const message = localHasData
    ? (zh
      ? `本机有 ${localTaskCount} 个任务、${localProjectCount} 个项目；云端有 ${cloudTaskCount} 个任务、${cloudProjectCount} 个项目。\n请选择如何处理两份数据（未选覆盖前本机副本会保留）：`
      : `This device has ${localTaskCount} tasks and ${localProjectCount} projects; your cloud account has ${cloudTaskCount} tasks and ${cloudProjectCount} projects.\nChoose how to handle both workspaces (your device copy is kept):`)
    : (zh
      ? `本机配置了自定义插件或外观设置，云端已有 ${cloudTaskCount} 个任务、${cloudProjectCount} 个项目。\n是否将本机插件与设置合并到当前云端账户？`
      : `This device has custom plugins or appearance settings, and your cloud account already has ${cloudTaskCount} tasks and ${cloudProjectCount} projects.\nMerge your local plugins and settings into the cloud account?`);

  const choices: DialogChoice[] = localHasData
    ? [
      {
        value: "merge",
        variant: "primary",
        label: zh ? "合并两边数据（推荐）" : "Merge both (recommended)",
        description: zh ? "保留云端和本机的任务、设置与已安装插件" : "Keep tasks, settings, and installed plugins from both sides",
      },
      {
        value: "overwrite",
        variant: "secondary",
        label: zh ? "用本机覆盖云端" : "Replace cloud with this device",
        description: zh ? "以本机任务、设置与插件为准覆盖云端" : "Use this device's tasks, settings, and plugins on cloud",
      },
      {
        value: "cloud",
        variant: "secondary",
        label: zh ? "仅使用云端数据" : "Use cloud only",
        description: zh ? "不修改云端，本机副本仍保留在当前设备" : "Leave cloud unchanged; your device copy stays local",
      },
    ]
    : [
      {
        value: "merge",
        variant: "primary",
        label: zh ? "合并本机插件与设置（推荐）" : "Merge local plugins & settings (recommended)",
        description: zh ? "保留云端任务，并同步本机已安装插件和默认偏好" : "Keep cloud tasks while bringing over local plugins and settings",
      },
      {
        value: "cloud",
        variant: "secondary",
        label: zh ? "仅使用云端数据" : "Use cloud only",
        description: zh ? "不修改云端，本机副本仍保留在当前设备" : "Leave cloud unchanged; your device copy stays local",
      },
    ];

  onBeforePrompt?.();
  let decision: string | null = null;
  try {
    decision = await choose(
      zh ? "发现本机与云端数据" : "Local and cloud data found",
      {
        message,
        choices,
        cancelLabel: zh ? "暂不修改云端" : "Keep cloud unchanged",
      },
    );
  } finally {
    onAfterPrompt?.();
  }

  if (decision === "merge") return applyToCloud("merge", "merge");
  if (decision === "overwrite" && localHasData) return applyToCloud("overwrite", "overwrite");

  return {
    action: "cloud-only",
    baseline,
    notice: zh
      ? "已打开云端工作区，本机副本仍保留在当前设备。"
      : "Opened your cloud workspace. Your local copy remains on this device.",
  };
}

export async function mergeDeviceIntoAccount({
  lang, getAccount, getData, getSettings, confirm, flush, flushSettings, save, saveSettings,
  importLocalExtensions, captureLocalPluginData, restorePluginData, notify,
}: {
  lang: Language;
  getAccount: () => string | undefined;
  getData: () => PlannerData | null;
  getSettings?: () => Settings | null;
  confirm: (message: string) => Promise<boolean | null>;
  flush: () => Promise<void>;
  flushSettings?: () => Promise<void>;
  save: (data: PlannerData) => Promise<void>;
  saveSettings?: (settings: Settings) => Promise<void>;
  importLocalExtensions?: (accountId: string, localPreferences?: ExtensionPreferences) => Promise<void>;
  captureLocalPluginData?: (localSettings: Settings) => Promise<PortablePluginData | undefined>;
  restorePluginData?: (pluginData: PortablePluginData) => Promise<void>;
  notify: (message: string) => void;
}) {
  const account = getAccount();
  if (!account || !await confirm(lang === "zh"
    ? "将本机规划、设置与已安装插件合并到当前云端账户？不会上传本机删除记录，本机副本会保留。"
    : "Merge this device’s plans, settings, and installed plugins into the current account? Local deletions aren’t uploaded, and the device copy stays here.")) return;
  await flush();
  await flushSettings?.();
  const localApi = createLocalWorkspaceApi(true);
  const [{ sync: _localDeletions, ...device }, localSettings] = await Promise.all([
    localApi.getData(),
    localApi.getSettings(),
  ]);
  const cloud = getData();
  const cloudSettings = getSettings?.();
  if (!cloud || getAccount() !== account) return;
  const portablePluginData = captureLocalPluginData
    ? await captureLocalPluginData(localSettings).catch(() => undefined)
    : undefined;
  await importLocalExtensions?.(account, localSettings.extensions).catch(() => undefined);
  if (getAccount() !== account) return;
  await save(mergePlannerData(cloud, device));
  if (cloudSettings && saveSettings) {
    const mergedSettings = mergeDeviceSettingsIntoCloud(cloudSettings, localSettings, "merge", {
      hasContent: hasPlannerContent(cloud) || hasPlannerContent(device),
    });
    await saveSettings(mergedSettings);
  }
  await flush();
  await flushSettings?.();
  if (hasReadingContent(portablePluginData) && restorePluginData) {
    await restorePluginData(portablePluginData!).catch(() => undefined);
  }
  notify(lang === "zh" ? "本机规划、设置与插件已合并到云端，本机副本仍保留。" : "Device plans, settings, and plugins merged into the cloud. The device copy is unchanged.");
}

export function scheduleReadingRestore(
  portable: PortablePluginData,
  targetAccount: string,
  overwrite: boolean,
  getCurrentAccount: () => string | undefined,
) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener("navopath:extensions-ready", run);
    window.clearTimeout(timer);
    if (getCurrentAccount() !== targetAccount) return;
    void import("./extensions/service").then(async ({ extensionService }) => {
      if (!overwrite) {
        const existing = await extensionService.readReadingLibrary(targetAccount).catch(() => null) as { books?: unknown[] } | null;
        if (Array.isArray(existing?.books) && existing.books.length > 0) return;
      }
      await extensionService.restoreBackupData(portable);
    }).catch(() => undefined);
  };
  const timer = window.setTimeout(run, 3000);
  window.addEventListener("navopath:extensions-ready", run, { once: true });
}

export async function runSignInReconciliation(opts: {
  lang: Language;
  api: PlannerApi;
  baseline: BootstrapResult;
  choose: (title: string, options: { message?: string; choices: DialogChoice[]; cancelLabel?: string }) => Promise<string | null>;
  onBeforePrompt?: () => void;
  onAfterPrompt?: () => void;
}) {
  const [{ extensionService }, { capturePortablePluginData }] = await Promise.all([
    import("./extensions/service"),
    import("./extensions/backup"),
  ]);
  return reconcileLocalWorkspaceOnSignIn({
    ...opts,
    importLocalExtensions: (accountId, prefs) => extensionService.importLocalWorkspaceExtensions(accountId, prefs),
    captureLocalPluginData: (localSettings) => capturePortablePluginData("preview", localSettings),
  });
}

export async function runMergeDeviceWorkspace(opts: {
  lang: Language;
  getAccount: () => string | undefined;
  getData: () => PlannerData | null;
  getSettings: () => Settings | null;
  confirm: (message: string) => Promise<boolean | null>;
  flush: () => Promise<void>;
  flushSettings: () => Promise<void>;
  save: (data: PlannerData) => Promise<void>;
  saveSettings: (settings: Settings) => Promise<void>;
  notify: (message: string) => void;
}) {
  const [{ extensionService }, { capturePortablePluginData }] = await Promise.all([
    import("./extensions/service"),
    import("./extensions/backup"),
  ]);
  return mergeDeviceIntoAccount({
    ...opts,
    importLocalExtensions: (accountId, prefs) => extensionService.importLocalWorkspaceExtensions(accountId, prefs),
    captureLocalPluginData: (localSettings) => capturePortablePluginData("preview", localSettings),
    restorePluginData: async (portable) => {
      const accountId = opts.getAccount();
      if (!accountId) return;
      const existing = await extensionService.readReadingLibrary(accountId).catch(() => null) as { books?: unknown[] } | null;
      if (Array.isArray(existing?.books) && existing.books.length > 0) return;
      await extensionService.restoreBackupData(portable);
    },
  });
}

export async function syncLocalSettingsAfterDesktopSignup(
  accountId: string,
  api: PlannerApi,
  getCurrentAccount: () => string | undefined,
) {
  const [{ extensionService }, { capturePortablePluginData }] = await Promise.all([
    import("./extensions/service"),
    import("./extensions/backup"),
  ]);
  const localSettings = await createLocalWorkspaceApi(true).getSettings();
  const cloudSettings = await api.getSettings();
  const portable = await capturePortablePluginData("preview", localSettings).catch(() => undefined);
  await extensionService.importLocalWorkspaceExtensions(accountId, localSettings.extensions).catch(() => undefined);
  await api.saveSettings(mergeDeviceSettingsIntoCloud(cloudSettings, localSettings, "overwrite", { hasContent: true }));
  return { portable: hasReadingContent(portable) ? portable : undefined, restore: () => {
    if (hasReadingContent(portable)) scheduleReadingRestore(portable!, accountId, true, getCurrentAccount);
  } };
}

export async function runContinueAfterConfirm(opts: {
  email: string;
  lang: Language;
  getApi: () => Promise<PlannerApi>;
  fromLocalDevice: () => boolean;
  enter: (api: PlannerApi, fromLocalDevice?: boolean) => Promise<void>;
  setBusy: (busy: boolean) => void;
  setError: (error: string) => void;
  setNotice: (notice: { type: "confirm-email"; email: string } | null) => void;
  formatError: (error: unknown, lang: Language) => string;
}) {
  opts.setBusy(true);
  opts.setError("");
  try {
    const api = await opts.getApi();
    const confirmation = await api.completeEmailConfirmation?.();
    if (confirmation?.confirmed) {
      opts.setNotice(null);
      await opts.enter(api, opts.fromLocalDevice());
      return;
    }
    opts.setNotice({ type: "confirm-email", email: opts.email });
    opts.setError(confirmation?.message || (opts.lang === "zh"
      ? "尚未检测到邮箱验证。请点击最新确认邮件中的链接，或验证后直接使用邮箱与密码登录。"
      : "Email confirmation not detected yet. Please click the link in your latest confirmation email, or sign in after confirming."));
  } catch (error) {
    opts.setNotice({ type: "confirm-email", email: opts.email });
    opts.setError(opts.formatError(error, opts.lang));
  } finally {
    opts.setBusy(false);
  }
}

export async function runDeleteAccount(opts: {
  lang: Language;
  confirm: (message: string) => Promise<boolean | null>;
  flush: () => Promise<void>;
  flushSettings: () => Promise<void>;
  getApi: () => Promise<PlannerApi>;
  clearHistory: () => Promise<unknown>;
  onDeleted: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const confirmed = await opts.confirm(opts.lang === "zh"
    ? "确定永久删除账户和全部 NavoPath 数据吗？此操作无法撤销。"
    : "Permanently delete your account and all NavoPath data? This cannot be undone.");
  if (!confirmed) return;
  try {
    await opts.flush();
    await opts.flushSettings();
    const api = await opts.getApi();
    await api.deleteAccount?.();
    await opts.clearHistory().catch((error) => console.warn("Activity history could not be cleared:", error));
    await opts.onDeleted();
  } catch (error) {
    opts.notify(error instanceof Error ? error.message : String(error));
  }
}
