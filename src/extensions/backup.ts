import type { Language, Settings } from "../types";
import { decodeReadingLibrary, type ReadingLibrary } from "../../plugin-previews/reading/model";
import { cacheGet } from "./cache";
import { readVersionedBackupValue } from "./versionedStorage";
import { normalizeExtensionPreferences } from "./packages";
import type { InstalledExtension } from "./model";

export type RestoredExtension = InstalledExtension & { restoredFromBackup?: true };

const readingOwner = "official:reading";
// Large packages remain subject to the existing snapshot limits. Prefer
// verified downloads; reserve space for local-only packages first.
const embeddedBytesLimit = 2 * 1024 * 1024;
const maxEncodedBytes = 4 * Math.ceil(embeddedBytesLimit / 3);
export type PortablePluginData = {
  version: 1;
  readingV1?: ReadingLibrary | null;
  readingV2?: ReadingLibrary | null;
  packages?: Record<string, string>;
};

function encodeBytes(bytes: Uint8Array) {
  let str = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    str += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(str);
}

function portableLibrary(value: unknown): ReadingLibrary | null {
  if (value === null) return null;
  const library = decodeReadingLibrary(value);
  // Export the reviewed reading schema, not arbitrary plugin storage or the
  // desktop credential store. Unknown fields must not hitchhike in a backup.
  return {
    version: 1,
    books: library.books.map(({ id, title, author, status, progress, createdAt, updatedAt, weread }) => ({
      id, title, author, status, createdAt, updatedAt,
      progress: progress.unit === "percent" ? { unit: progress.unit, current: progress.current } :
        { unit: progress.unit, current: progress.current, ...(progress.total === undefined ? {} : { total: progress.total }) },
      ...(weread ? { weread: {
        connectionId: weread.connectionId, accountId: weread.accountId, streamId: weread.streamId,
        externalId: weread.externalId, kind: weread.kind, managed: weread.managed,
        private: typeof weread.private === "boolean" ? weread.private : undefined,
        recent: typeof weread.recent === "number" ? weread.recent : undefined,
        progressAt: typeof weread.progressAt === "number" ? weread.progressAt : undefined,
        percent: weread.percent, seconds: weread.seconds, finished: typeof weread.finished === "boolean" ? weread.finished : undefined,
        checkedAt: weread.checkedAt,
        ...Object.fromEntries((["cover", "readerLink"] as const).flatMap(key => {
          try {
            const url = new URL(weread[key] ?? "");
            return url.protocol === "https:" && !url.username && !url.password &&
              /^(?:[a-z0-9-]+\.)*(weread\.qq\.com|qpic\.cn)$/i.test(url.hostname)
              ? [[key, url.origin + url.pathname]] : [];
          } catch { return []; }
        })),
      } } : {}),
    })),
    taskLinks: library.taskLinks.map(({ taskId, bookId }) => ({ taskId, bookId })),
    ...(library.wereadPreferences ? { wereadPreferences: {
      autoImport: library.wereadPreferences.autoImport, autoRecord: library.wereadPreferences.autoRecord,
      connectionId: library.wereadPreferences.connectionId, accountId: library.wereadPreferences.accountId,
      seenKeys: library.wereadPreferences.seenKeys,
    } } : {}),
  };
}

export function parsePortablePluginData(value: unknown): PortablePluginData | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value) || (value as PortablePluginData).version !== 1) {
    throw new Error("Unsupported plugin backup");
  }
  const data = value as PortablePluginData;
  const packages: Record<string, string> = {};
  if (data.packages !== undefined) {
    if (!data.packages || typeof data.packages !== "object" || Array.isArray(data.packages)) throw new Error("Invalid embedded plugin packages");
    let total = 0;
    for (const [hash, bytes] of Object.entries(data.packages)) {
      if (!/^[a-f0-9]{64}$/.test(hash) || typeof bytes !== "string" || bytes.length < 4 || bytes.length % 4 !== 0 ||
        (total += bytes.length) > maxEncodedBytes + 400 || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) throw new Error("Invalid embedded plugin package");
      packages[hash] = bytes;
    }
  }
  return { version: 1,
    ...(Object.keys(packages).length ? { packages } : {}),
    ...(data.readingV1 === undefined ? {} : { readingV1: portableLibrary(data.readingV1) }),
    ...(data.readingV2 === undefined ? {} : { readingV2: portableLibrary(data.readingV2) }),
  };
}

export async function capturePortablePluginData(account: string, settings: Partial<Settings>): Promise<PortablePluginData | undefined> {
  const installed = Object.values(settings.extensions?.installed ?? {});
  if (!installed.length) return undefined;
  const scope = `account:${account}:`;
  const localPackages = installed.filter(item => item.manifest.apiVersion === 1)
    .sort((a, b) => Number(!!a.downloadUrl) - Number(!!b.downloadUrl));
  const packages: Record<string, string> = {};
  let remaining = embeddedBytesLimit;
  for (const item of localPackages) {
    if (packages[item.sha256] || remaining === 0) continue;
    const bytes = await cacheGet<Uint8Array>(scope + "package:" + item.sha256);
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > remaining) continue;
    packages[item.sha256] = encodeBytes(bytes);
    remaining -= bytes.length;
  }
  const [pending, cached, known, v2] = settings.extensions?.installed[readingOwner] ? await Promise.all([
    cacheGet<{ value: unknown; remove: boolean }>(scope + "pending:official:reading:library-v1"),
    cacheGet<unknown>(scope + "value:official:reading:library-v1"),
    cacheGet<boolean>(scope + "known:official:reading:library-v1"),
    readVersionedBackupValue(account, readingOwner, "library-v2"),
  ]) : [null, null, false, undefined] as const;
  return parsePortablePluginData({
    version: 1, packages,
    readingV1: pending ? (pending.remove ? null : pending.value) : cached ?? (known ? null : undefined),
    readingV2: v2,
  });
}

export function restoredExtensionSettings(backup: Settings, current: Settings, hasExtensions: boolean, now = new Date().toISOString()): Settings {
  const { extensionMcpAccess: _grants, ...snapshot } = backup;
  // Preserve only permissions already granted on this device for the exact same package.
  if (!hasExtensions) return { ...snapshot, extensions: current.extensions, extensionConfigs: current.extensionConfigs,
    extensionConfigUpdatedAt: current.extensionConfigUpdatedAt, extensionMcpAccess: current.extensionMcpAccess };
  const old = normalizeExtensionPreferences(current.extensions);
  const next = normalizeExtensionPreferences(backup.extensions);
  const removed = { ...next.removed };
  for (const key of Object.keys(old.installed)) if (!next.installed[key]) removed[key] = now;
  for (const key of Object.keys(next.installed)) {
    delete removed[key];
    const restored: RestoredExtension = { ...next.installed[key], updatedAt: now, restoredFromBackup: true };
    next.installed[key] = restored;
  }
  const configs = { ...backup.extensionConfigs };
  for (const key of Object.keys(current.extensionConfigs ?? {})) configs[key] ??= {};
  return { ...snapshot, extensions: { ...next, removed, updatedAt: now }, extensionConfigs: configs,
    extensionConfigUpdatedAt: Object.fromEntries(Object.keys(configs).map(key => [key, now])),
    extensionMcpAccess: Object.fromEntries(Object.entries(current.extensionMcpAccess ?? {}).map(([key, grant]) =>
      [key, next.installed[key]?.sha256 && next.installed[key].sha256 === old.installed[key]?.sha256 ? grant : false])),
  };
}

export function describeBackupPlugins(backup: Settings, current: Settings, lang: Language): string {
  const installed = Object.values(backup.extensions?.installed ?? {}).filter(item =>
    current.extensions?.installed[item.key]?.sha256 !== item.sha256);
  if (!installed.length) return "";
  const list = installed.slice(0, 12).map(item => {
    const name = item.manifest.name.replace(/[\p{C}]/gu, " ");
    const site = item.downloadUrl ? new URL(item.downloadUrl).hostname : (lang === "zh" ? "本地或原账户" : "local or original account");
    return `• ${name} ${item.manifest.version} (${site})`;
  });
  if (installed.length > list.length) list.push(lang === "zh" ? `另有 ${installed.length - list.length} 个` : `and ${installed.length - list.length} more`);
  return (lang === "zh" ? "\n\n备份会还原以下插件版本，并可能运行其中已启用的插件。只导入你信任的备份。\n" :
    "\n\nThe following plugin versions will be restored. Enabled plugins may run. Only restore a backup you trust.\n") + list.join("\n");
}
