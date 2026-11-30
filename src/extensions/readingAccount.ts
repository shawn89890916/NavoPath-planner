import { cacheGet, cachePut } from "./cache";
import type { InstalledExtension } from "./model";
import { isRecord, readPackage, sha256 } from "./packages";
import { PLUGIN_RELEASE_CATALOG_URL } from "./previewCatalogV2";
import { authenticatedClient, hasLocalExtensionEndpoint, versionedBackend } from "./transport";

import { getVersionedStorageDraft, versionedOwner } from "./versionedStorage";

export const READING_ACCOUNT_KEY = "official:reading";

export type ReadingPackagePin = { version: string; sha256: string };
export type ReadingInstallation = "uninstalled" | "disabled" | "enabled";
export type ReadingAccount = {
  mode: "legacy" | "eligible" | "rolled_back";
} | {
  mode: "migrated"; installation: ReadingInstallation; revision: number;
  package: ReadingPackagePin | null; previous: ReadingPackagePin | null;
};

function packagePin(input: unknown): ReadingPackagePin | null {
  if (input === null) return null;
  if (!isRecord(input) || typeof input.version !== "string" || typeof input.sha256 !== "string"
    || !/^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$/.test(input.version) || !/^[a-f0-9]{64}$/.test(input.sha256)) {
    throw new Error("Invalid Reading package reference");
  }
  return { version: input.version, sha256: input.sha256 };
}

function decodeAccount(input: unknown): ReadingAccount {
  if (!isRecord(input)) throw new Error("Invalid Reading account state");
  if (input.mode === "legacy" || input.mode === "eligible" || input.mode === "rolled_back") return { mode: input.mode };
  const revision = Number(input.revision);
  const installation = input.installation;
  if (input.mode !== "migrated" || !Number.isSafeInteger(revision) || revision < 0
    || (installation !== "enabled" && installation !== "disabled" && installation !== "uninstalled")) {
    throw new Error("Invalid Reading account state");
  }
  const pin = packagePin(input.package), previous = packagePin(input.previous_package);
  if ((installation === "uninstalled") !== (pin === null) || (!pin && previous)) throw new Error("Inconsistent Reading package state");
  return { mode: input.mode, installation, revision, package: pin, previous };
}

async function localReadingClient(account: string) {
  if (!hasLocalExtensionEndpoint()) throw Error("Reading account preview requires local storage");
  const client = await authenticatedClient(account);
  if (!hasLocalExtensionEndpoint()) throw Error("Reading account service changed");
  return client;
}

export async function readReadingAccount(id: string): Promise<ReadingAccount> {
  const { current } = await localReadingClient(id);
  const { data, error } = await current.rpc("reading_v2_account").single();
  if (error) throw new Error("Reading account state could not be loaded");
  await authenticatedClient(id);
  return decodeAccount(data);
}

export async function writeReadingInstallation(
  id: string, revision: number, installation: ReadingInstallation, pin: ReadingPackagePin | null,
) {
  const { current } = await localReadingClient(id);
  const { data, error } = await current.rpc("set_reading_v2_installation", {
    p_operation: crypto.randomUUID(), p_expected_revision: revision, p_installation: installation, p_package: pin,
  });
  if (error) throw new Error("Reading account installation could not be saved");
  await authenticatedClient(id);
  return data === "committed";
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

export async function migrateReadingLibrary(account: string) {
  if (!hasLocalExtensionEndpoint()) throw Error("Reading account preview requires local storage");
  const key = "pending:" + READING_ACCOUNT_KEY + ":library-v1";
  async function requireSyncedLegacy() {
    if (await cacheGet("account:" + account + ":" + key)) throw Error("Sync pending Reading V1 edits before migrating");
  }
  await requireSyncedLegacy();
  const row = await versionedBackend.read(READING_ACCOUNT_KEY, "library-v1", account);
  const fingerprint = await sha256(new TextEncoder().encode(JSON.stringify(canonical(row?.value ?? null))));
  await requireSyncedLegacy();
  const { current } = await localReadingClient(account);
  const { data, error } = await current.rpc("cutover_reading_v2", {
    p_operation: crypto.randomUUID(), p_expected_revision: row?.revision ?? null,
    p_expected_legacy: row?.value ?? null, p_fingerprint: fingerprint,
  });
  if (error) throw Error("Reading account migration failed");
  await authenticatedClient(account);
  if (data !== "committed" && data !== "already_migrated") throw Error("Reading changed before migration. Refresh and try again.");
}

export async function restoreReadingLibrary(account: string) {
  if (!hasLocalExtensionEndpoint()) throw Error("Reading account preview requires local storage");
  async function requireSyncedV2() {
    if (await getVersionedStorageDraft(account, READING_ACCOUNT_KEY, "library-v2")) throw Error("Resolve pending or conflicting Reading edits before restoring V1");
  }
  await requireSyncedV2();
  const row = await versionedBackend.read(versionedOwner(READING_ACCOUNT_KEY), "library-v2", account);
  await requireSyncedV2();
  if (!row) throw Error("Reading V2 library is unavailable");
  const { current } = await localReadingClient(account);
  const { data, error } = await current.rpc("rollback_reading_v2", {
    p_operation: crypto.randomUUID(), p_expected_revision: row.revision,
  });
  if (error) throw Error("Reading account rollback failed");
  await authenticatedClient(account);
  if (data !== "committed" && data !== "already_rolled_back") throw Error("Reading changed before rollback. Refresh and try again.");
}

async function resolvePinnedPackage(
  scope: string, pin: ReadingPackagePin, download: (url: string) => Promise<Uint8Array>,
): Promise<NonNullable<InstalledExtension["previous"]>> {
  const downloadUrl = new URL("packages-v2/reading-" + pin.version + "-" + pin.sha256 + ".navopackage.json", PLUGIN_RELEASE_CATALOG_URL).href;
  const verifiedKey = scope + "verified-reading:" + pin.sha256;
  // Only bytes previously checked at the official URL can stand in for it.
  // The generic package cache also contains manually imported and cloud blobs.
  const cached = await cacheGet<Uint8Array>(verifiedKey);
  const bytes = cached && await sha256(cached) === pin.sha256 ? cached : await download(downloadUrl);
  if (await sha256(bytes) !== pin.sha256) throw new Error("Reading package integrity check failed");
  const { manifest } = await readPackage(bytes);
  if (manifest.id !== "reading" || manifest.kind !== "plugin" || manifest.apiVersion !== 2 || manifest.version !== pin.version) {
    throw new Error("Reading package does not match the account reference");
  }
  await cachePut(verifiedKey, bytes);
  await cachePut(scope + "package:" + pin.sha256, bytes);
  return { manifest, sha256: pin.sha256, downloadUrl };
}

export async function resolveReadingInstallation(
  scope: string, state: ReadingAccount, prior: InstalledExtension | undefined, download: (url: string) => Promise<Uint8Array>,
): Promise<InstalledExtension | undefined> {
  if (state.mode !== "migrated" || !state.package) return;
  const pin = state.package;
  const matching = prior?.sha256 === pin.sha256 && prior.manifest.version === pin.version && prior.manifest.apiVersion === 2;
  const candidate = matching ? prior : await resolvePinnedPackage(scope, pin, download);
  const savedPrevious = prior?.previous;
  const previous = state.previous
    ? savedPrevious?.sha256 === state.previous.sha256 && savedPrevious.manifest.version === state.previous.version
      ? savedPrevious : await resolvePinnedPackage(scope, state.previous, download).catch(() => undefined)
    : undefined;
  return { key: READING_ACCOUNT_KEY, sourceId: "official", manifest: candidate.manifest, sha256: candidate.sha256,
    downloadUrl: candidate.downloadUrl, enabled: state.installation === "enabled", installedAt: prior?.installedAt || new Date().toISOString(), previous };
}
