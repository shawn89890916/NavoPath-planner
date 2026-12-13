import { scopedWorkspaceSnapshot } from "./legacyWorkspace";
import type { LocalBackupPayload as WorkspaceBackupPayload } from "./types";
import type { PortablePluginData } from "./extensions/backup";
import { createLocalBackupQueue, MAX_AUTOMATIC_LOCAL_BACKUPS } from "./localBackupQueue";

type LocalBackupPayload = WorkspaceBackupPayload & { pluginData?: PortablePluginData };

export type LocalBackupSummary = {
  id: string;
  exportedAt: string;
  appVersion: string;
  sizeBytes: number;
  taskCount: number;
  projectCount: number;
  isLatest: boolean;
};

type StagedWorkspaceBackup = WorkspaceBackupEntry & { capturePluginData?: Promise<LocalBackupPayload["pluginData"]> };

type WorkspaceBackupEntry = LocalBackupPayload & { workspaceScope?: "device" };

type StoredWebBackupRecord = {
  id: string;
  exportedAt: string;
  appVersion: string;
  sizeBytes: number;
  taskCount: number;
  projectCount: number;
  isLatest: boolean;
  payload: LocalBackupPayload;
};

const DB_NAME = "navopath-local-backups";
const STORE_NAME = "snapshots";
const LATEST_ID = "navopath-snapshot-latest.json";
const DEVICE_PREFIX = "navopath-snapshot-device-";
const MANUAL_PREFIX = "navopath-snapshot-manual-";
const STAMPED_PREFIX = "navopath-snapshot-";

function openBackupDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>, fallback: T): Promise<T> {
  const db = await openBackupDb();
  if (!db) return fallback;
  try {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
    const [result] = await Promise.all([run(store), done]);
    return result;
  } catch {
    return fallback;
  } finally {
    db.close();
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function summarizeRecord(record: StoredWebBackupRecord): LocalBackupSummary {
  return {
    id: record.id,
    exportedAt: record.exportedAt,
    appVersion: record.appVersion,
    sizeBytes: record.sizeBytes,
    taskCount: record.taskCount,
    projectCount: record.projectCount,
    isLatest: record.isLatest,
  };
}

export function buildWebLocalBackupRecord(
  input: LocalBackupPayload,
  id: string,
  exportedAt = new Date().toISOString(),
  appVersion = "web",
): StoredWebBackupRecord {
  const payload: LocalBackupPayload = {
    exportedAt,
    appVersion,
    data: input.data ?? null,
    settings: input.settings ?? null,
    authUser: input.authUser ?? null,
    pluginData: input.pluginData,
  };
  const serialized = JSON.stringify(payload);
  return {
    id,
    exportedAt,
    appVersion,
    sizeBytes: new Blob([serialized]).size,
    taskCount: Array.isArray(input.data?.tasks) ? input.data.tasks.length : 0,
    projectCount: Array.isArray(input.data?.projects) ? input.data.projects.length : 0,
    isLatest: id === LATEST_ID,
    payload,
  };
}

function snapshotId(exportedAt: string, manual = false, device = false): string {
  return (manual ? MANUAL_PREFIX : device ? DEVICE_PREFIX : STAMPED_PREFIX) + exportedAt.replace(/[:.]/g, "-") + ".json";
}

async function writeWebBackupBatch(entries: WorkspaceBackupEntry[], manual: boolean) {
  return withStore<{ ok: boolean; error?: string }>("readwrite", async (store) => {
    // Read the legacy rolling slot once so migration cannot discard newer recovery data.
    const wroteAccount = entries.some(item => item.workspaceScope !== "device");
    const wroteDevice = entries.some(item => item.workspaceScope === "device");
    const legacy = !manual && wroteAccount ? await requestResult(store.get(LATEST_ID)) as StoredWebBackupRecord | undefined : undefined;
    if (legacy) {
      const id = snapshotId(legacy.exportedAt);
      if (!await requestResult(store.getKey(id))) {
        await requestResult(store.put({ ...legacy, id, isLatest: false }));
      }
      await requestResult(store.delete(LATEST_ID));
    }
    for (const entry of entries) {
      const date = Date.parse(entry.exportedAt || "");
      const exportedAt = Number.isFinite(date) ? new Date(date).toISOString() : new Date().toISOString();
      const id = snapshotId(exportedAt, manual, entry.workspaceScope === "device");
      await requestResult(store.put(buildWebLocalBackupRecord(entry, id, exportedAt)));
    }
    if (!manual) {
      // Only read keys: loading fifty full planner copies here can exceed memory on mobile.
      const automatic = (await requestResult(store.getAllKeys())).map(String)
        .filter((id) => id.startsWith(STAMPED_PREFIX) && !id.startsWith(MANUAL_PREFIX))
        .sort().reverse();
      for (const device of [false, true]) {
        if (device ? !wroteDevice : !wroteAccount) continue;
        const bucket = automatic.filter(id => id.startsWith(DEVICE_PREFIX) === device);
        for (const id of bucket.slice(MAX_AUTOMATIC_LOCAL_BACKUPS)) await requestResult(store.delete(id));
      }
    }
    return { ok: true };
  }, { ok: false, error: "Local backup storage unavailable." });
}

export async function writeLocalBackupSnapshot(
  input: LocalBackupPayload & { forceStamped?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window !== "undefined" && window.desktopApi?.writeSnapshot) {
    const result = await window.desktopApi.writeSnapshot(input);
    return { ok: Boolean(result?.ok), error: result?.error };
  }
  return writeWebBackupBatch([input], input.forceStamped === true);
}

export async function writeAutomaticLocalBackupBatch(entries: WorkspaceBackupEntry[]): Promise<{ ok: boolean; error?: string }> {
  if (!entries.length) return { ok: true };
  const snapshots = entries.slice(-MAX_AUTOMATIC_LOCAL_BACKUPS);
  if (typeof window !== "undefined" && window.desktopApi?.writeSnapshot) {
    const result = await window.desktopApi.writeSnapshot({ snapshots });
    return { ok: Boolean(result?.ok), error: result?.error };
  }
  return writeWebBackupBatch(snapshots, false);
}

export function createWorkspaceBackupQueue() {
  return createLocalBackupQueue<StagedWorkspaceBackup>(async (entries) => {
    const snapshots = await Promise.all(entries.map(async ({ capturePluginData, ...entry }) => ({
      ...entry, pluginData: await capturePluginData,
    })));
    return (await writeAutomaticLocalBackupBatch(snapshots)).ok;
  });
}

export async function listLocalBackupSnapshots(): Promise<{ directory?: string; snapshots: LocalBackupSummary[] }> {
  if (typeof window !== "undefined" && window.desktopApi?.listSnapshots) {
    const result = await window.desktopApi.listSnapshots();
    if (!result?.ok) return { snapshots: [] };
    return {
      directory: result.directory,
      snapshots: (result.snapshots || []).map((item) => ({
        id: item.fileName,
        exportedAt: item.exportedAt,
        appVersion: item.appVersion,
        sizeBytes: item.sizeBytes,
        taskCount: item.taskCount,
        projectCount: item.projectCount,
        isLatest: item.isLatest,
      })),
    };
  }
  return withStore("readonly", async (store) => {
    const keys = (await requestResult(store.getAllKeys())).map(String);
    const automatic = keys.filter(k => !k.startsWith(MANUAL_PREFIX) && !k.startsWith(DEVICE_PREFIX)).sort().reverse();
    const device = keys.filter(k => k.startsWith(DEVICE_PREFIX)).sort().reverse();
    const manual = keys.filter((k) => k.startsWith(MANUAL_PREFIX)).sort().reverse();
    // While loading summaries, drop the big payload as soon as each record arrives.
    const summaries: LocalBackupSummary[] = [];
    for (const id of [...automatic.slice(0, MAX_AUTOMATIC_LOCAL_BACKUPS), ...device.slice(0, MAX_AUTOMATIC_LOCAL_BACKUPS), ...manual]) {
      const record = (await requestResult(store.get(id))) as StoredWebBackupRecord | undefined;
      if (record) summaries.push({ ...summarizeRecord(record), isLatest: id === automatic[0] || id === device[0] });
    }
    return { snapshots: summaries.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt)) };
  }, { snapshots: [] as LocalBackupSummary[] });
}

export async function readLocalBackupSnapshot(id: string): Promise<LocalBackupPayload | null> {
  if (typeof window !== "undefined" && window.desktopApi?.readSnapshot) {
    const result = await window.desktopApi.readSnapshot(id);
    return result?.ok && result.payload ? result.payload : null;
  }
  const record = await withStore("readonly", async (store) => {
    return (await requestResult(store.get(id))) as StoredWebBackupRecord | undefined;
  }, undefined);
  return record?.payload ?? null;
}

async function readLatestAccountSnapshot(accountId: string): Promise<LocalBackupPayload | null> {
  if (window.desktopApi?.readLatestSnapshot) {
    const result = await window.desktopApi.readLatestSnapshot(accountId);
    return result.ok ? result.payload ?? null : null;
  }
  return withStore("readonly", async (store) => {
    const ids = (await requestResult(store.getAllKeys())).map(String)
      .filter(id => id.startsWith(STAMPED_PREFIX) && !id.startsWith(MANUAL_PREFIX) && !id.startsWith(DEVICE_PREFIX))
      .sort().reverse();
    for (const id of ids) {
      const record = (await requestResult(store.get(id))) as StoredWebBackupRecord | undefined;
      const candidate = record?.payload;
      if (candidate?.authUser?.id === accountId && candidate.settings
        && Array.isArray(candidate.data?.tasks) && Array.isArray(candidate.data?.projects)) return candidate;
    }
    return null;
  }, null);
}

export async function readLatestAccountCopy(accountId: string) {
  return scopedWorkspaceSnapshot(accountId, await readLatestAccountSnapshot(accountId));
}

export async function openLocalBackupDirectory(): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined" || !window.desktopApi?.openBackupDirectory) {
    return { ok: false, error: "Unavailable in browser mode." };
  }
  const result = await window.desktopApi.openBackupDirectory();
  return { ok: Boolean(result?.ok), error: result?.error };
}
