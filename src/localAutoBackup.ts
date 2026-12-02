import type { PlannerData, Settings } from "./types";

export type LocalBackupSummary = {
  id: string;
  exportedAt: string;
  appVersion: string;
  sizeBytes: number;
  taskCount: number;
  projectCount: number;
  isLatest: boolean;
};

export type LocalBackupPayload = {
  exportedAt?: string;
  appVersion?: string;
  data?: PlannerData | null;
  settings?: Partial<Settings> | null;
  authUser?: { id?: string; email?: string } | null;
};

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
const STAMPED_INTERVAL_MS = 5 * 60 * 1000;
const MAX_WEB_SNAPSHOTS = 10;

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
    return await run(store);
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

export async function writeLocalBackupSnapshot(
  input: LocalBackupPayload & { forceStamped?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window !== "undefined" && window.desktopApi?.writeSnapshot) {
    const result = await window.desktopApi.writeSnapshot(input);
    return { ok: Boolean(result?.ok), error: result?.error };
  }
  const nowIso = new Date().toISOString();
  const latestRecord = buildWebLocalBackupRecord(input, LATEST_ID, nowIso);
  return withStore<{ ok: boolean; error?: string }>("readwrite", async (store) => {
    const existing = (await requestResult(store.getAll())) as StoredWebBackupRecord[];
    const stamped = existing
      .filter((entry) => entry.id !== LATEST_ID)
      .sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
    const newestTime = stamped[0] ? Date.parse(stamped[0].exportedAt) : Number.NaN;
    const shouldWriteStamped = Boolean(input.forceStamped)
      || !Number.isFinite(newestTime)
      || Date.now() - newestTime >= STAMPED_INTERVAL_MS;

    await requestResult(store.put(latestRecord));
    if (shouldWriteStamped) {
      const stampId = `navopath-snapshot-${nowIso.replace(/[:.]/g, "-")}.json`;
      await requestResult(store.put(buildWebLocalBackupRecord(input, stampId, nowIso)));
      const stale = [buildWebLocalBackupRecord(input, stampId, nowIso), ...stamped].slice(MAX_WEB_SNAPSHOTS);
      for (const entry of stale) {
        await requestResult(store.delete(entry.id));
      }
    }
    return { ok: true };
  }, { ok: false, error: "Local backup storage unavailable." });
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
  const records = await withStore("readonly", async (store) => {
    return (await requestResult(store.getAll())) as StoredWebBackupRecord[];
  }, [] as StoredWebBackupRecord[]);
  const stamped = records.filter((item) => !item.isLatest);
  const visible = stamped.length > 0 ? stamped : records;
  return {
    snapshots: visible
      .map(summarizeRecord)
      .sort((a, b) => b.exportedAt.localeCompare(a.exportedAt))
      .slice(0, MAX_WEB_SNAPSHOTS),
  };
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

export async function openLocalBackupDirectory(): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined" || !window.desktopApi?.openBackupDirectory) {
    return { ok: false, error: "Unavailable in browser mode." };
  }
  const result = await window.desktopApi.openBackupDirectory();
  return { ok: Boolean(result?.ok), error: result?.error };
}
