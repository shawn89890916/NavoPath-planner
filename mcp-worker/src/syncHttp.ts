import type { SyncState } from "./superProductivitySync.ts";
import { cloudDriveSyncAllowed, type SyncProfile } from "./syncSnapshot.ts";

export const TOKEN_LAST_USED_THROTTLE_MS = 15 * 60_000;

export type DbFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function shouldTouchLastUsedAt(
  lastUsedAt: string | null | undefined,
  currentMs = Date.now(),
  throttleMs = TOKEN_LAST_USED_THROTTLE_MS,
): boolean {
  if (!lastUsedAt) return true;
  const parsed = Date.parse(lastUsedAt);
  if (!Number.isFinite(parsed)) return true;
  return currentMs - parsed >= throttleMs;
}

export function parseKnownRevision(value: string | null): number | null {
  if (!value || !/^[0-9]{1,18}$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function isMissingRpcError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (!body || typeof body !== "object") return false;
  const code = "code" in body ? String((body as { code?: unknown }).code || "") : "";
  const message = "message" in body ? String((body as { message?: unknown }).message || "") : "";
  return code === "PGRST202" || /Could not find the function/i.test(message);
}

let spAckRpcSupported = true;
let profileAckRpcSupported = true;

export function resetAckRpcCacheForTests() {
  spAckRpcSupported = true;
  profileAckRpcSupported = true;
}

export type SpStateLookupResult =
  | { kind: "not_found" }
  | { kind: "unavailable" }
  | { kind: "unchanged"; pairId: string; stateRevision: number }
  | { kind: "loaded"; pairId: string; stateRevision: number; state: SyncState | null };

export async function lookupSpSyncState(
  db: DbFetch,
  userId: string,
  pairId: string,
  isSyncToken: boolean,
  knownStateRevision: number | null,
): Promise<SpStateLookupResult> {
  if (knownStateRevision !== null) {
    const lightResponse = await db(
      `navopath_sp_sync_state?select=pair_id,revision&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    if (!lightResponse.ok) return { kind: "unavailable" };
    const lightRows = (await lightResponse.json()) as Array<{ pair_id: string; revision: number }>;
    const light = lightRows[0];
    if (!light || (pairId && light.pair_id !== pairId) || (isSyncToken && light.pair_id !== pairId)) {
      return { kind: "not_found" };
    }
    if (Number(light.revision) === knownStateRevision) {
      return { kind: "unchanged", pairId: light.pair_id, stateRevision: Number(light.revision) };
    }
  }

  const stateResponse = await db(
    `navopath_sp_sync_state?select=pair_id,state,revision&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  );
  if (!stateResponse.ok) return { kind: "unavailable" };
  const rows = (await stateResponse.json()) as Array<{ pair_id: string; state: SyncState; revision: number }>;
  const row = rows[0];
  if (!row || (pairId && row.pair_id !== pairId) || (isSyncToken && row.pair_id !== pairId)) {
    return { kind: "not_found" };
  }
  return {
    kind: "loaded",
    pairId: row.pair_id,
    stateRevision: Number(row.revision),
    state: row.state || null,
  };
}

export async function saveSpSyncState(
  db: DbFetch,
  userId: string,
  expectedRevision: number,
  nextState: SyncState,
): Promise<number> {
  const payload = JSON.stringify({
    target_user_id: userId,
    expected_revision: expectedRevision,
    next_state: nextState,
  });
  if (spAckRpcSupported) {
    const ackResponse = await db("rpc/save_navopath_sp_sync_state_ack", { method: "POST", body: payload });
    const ackRows = await ackResponse.json().catch(() => null);
    if (ackResponse.ok && Array.isArray(ackRows) && ackRows[0]?.revision != null) {
      return Number(ackRows[0].revision);
    }
    if (isMissingRpcError(ackResponse.status, ackRows)) {
      spAckRpcSupported = false;
    } else {
      throw new Error("Connection changed concurrently; retry");
    }
  }
  const result = await db("rpc/save_navopath_sp_sync_state", { method: "POST", body: payload });
  const saved = await result.json().catch(() => []);
  if (!result.ok || !Array.isArray(saved) || !saved[0]) {
    throw new Error("Connection changed concurrently; retry");
  }
  return Number(saved[0].revision);
}

export async function saveProfileAsServiceAck(
  db: DbFetch,
  userId: string,
  profile: SyncProfile,
  patch: Partial<SyncProfile>,
): Promise<SyncProfile> {
  const nextData = patch.data || profile.data;
  const nextSettings = patch.settings || profile.settings;
  const payload = JSON.stringify({
    target_user_id: userId,
    expected_revision: profile.revision,
    next_data: nextData,
    next_settings: nextSettings,
  });
  if (profileAckRpcSupported) {
    const ackResponse = await db("rpc/save_dayflow_profile_as_service_ack", { method: "POST", body: payload });
    const ackRows = await ackResponse.json().catch(() => null);
    if (ackResponse.ok && Array.isArray(ackRows) && ackRows[0]?.revision != null) {
      return { data: nextData, settings: nextSettings, revision: Number(ackRows[0].revision) };
    }
    if (isMissingRpcError(ackResponse.status, ackRows)) {
      profileAckRpcSupported = false;
    } else {
      const msg = !Array.isArray(ackRows) && ackRows && typeof ackRows === "object" && "message" in ackRows
        ? String((ackRows as { message?: unknown }).message || "")
        : "";
      if (ackResponse.status === 409 && msg === "PROFILE_REVISION_CONFLICT") {
        throw new Error("PROFILE_REVISION_CONFLICT");
      }
      throw new Error(msg || "Workspace changed concurrently; retry");
    }
  }
  const response = await db("rpc/save_dayflow_profile_as_service", { method: "POST", body: payload });
  const rows = (await response.json()) as SyncProfile[] | { message?: string };
  if (response.status === 409 && !Array.isArray(rows) && rows.message === "PROFILE_REVISION_CONFLICT") {
    throw new Error("PROFILE_REVISION_CONFLICT");
  }
  if (!response.ok || !Array.isArray(rows) || !rows[0]) {
    throw new Error(!Array.isArray(rows) && rows.message ? rows.message : "Workspace changed concurrently; retry");
  }
  return rows[0];
}

export async function checkSyncBridgeRevision(
  db: DbFetch,
  userId: string,
  knownRevision: number,
): Promise<{ unchanged: true; revision: number } | { unchanged: false }> {
  const response = await db(
    `dayflow_profiles?select=revision,extensions:settings-%3Eextensions&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  );
  if (!response.ok) return { unchanged: false };
  const rows = (await response.json()) as Array<{ revision?: number; extensions?: unknown }>;
  const row = rows[0];
  if (!row) throw new Error("Workspace not found");
  if (!cloudDriveSyncAllowed({ extensions: row.extensions })) throw new Error("SYNC_BRIDGE_DISABLED");
  if (Number(row.revision) === knownRevision) {
    return { unchanged: true, revision: Number(row.revision) };
  }
  return { unchanged: false };
}
