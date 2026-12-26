import type { DbFetch } from "./syncHttp.ts";

export type McpScopeMode = "all" | "default" | "workspace";

export type AgentProps = {
  userId: string;
  scopeMode: McpScopeMode;
  boundWorkspaceId: string | null;
};

export type WorkspaceSummary = {
  id: string;
  title: string;
  icon: string;
  isDefault: boolean;
};

export type ResolvedWorkspace = {
  /** Database UUID for custom workspaces, or null for the account's default workspace (dayflow_profiles). */
  workspaceId: string | null;
  /** Public MCP identifier: "default" or the workspace UUID. */
  key: string;
  title: string;
  icon: string;
  isDefault: boolean;
};

export type SpaceProfile = {
  data: Record<string, any>;
  settings: Record<string, any>;
  revision: number;
  updated_at?: string;
};

export type AuthenticatedMcpToken = {
  userId: string;
  scopeMode: McpScopeMode;
  boundWorkspaceId: string | null;
  token: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_TITLE = "Default workspace";
const DEFAULT_ICON = "home";

let spaceRpcsSupported = true;
let tokenScopeColumnsSupported = true;

export function resetWorkspaceRpcCacheForTests() {
  spaceRpcsSupported = true;
  tokenScopeColumnsSupported = true;
}

function isMissingRpcError(status: number, body: unknown): boolean {
  if (status === 404) return true;
  if (!body || typeof body !== "object") return false;
  const code = "code" in body ? String((body as { code?: unknown }).code || "") : "";
  const message = "message" in body ? String((body as { message?: unknown }).message || "") : "";
  return code === "PGRST202" || /Could not find the function/i.test(message);
}

function isMissingTokenScopeColumnError(status: number, body: unknown): boolean {
  if (status !== 400) return false;
  if (!body || typeof body !== "object") return false;
  const code = "code" in body ? String((body as { code?: unknown }).code || "") : "";
  const message = "message" in body ? String((body as { message?: unknown }).message || "") : "";
  return code === "42703" || (/(?:column|schema cache)/i.test(message) && /(?:scope_mode|workspace_id)/i.test(message));
}

export function normalizeScopeMode(value: unknown): McpScopeMode {
  if (value === "default" || value === "workspace") return value;
  return "all";
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export function workspaceMeta(target: ResolvedWorkspace) {
  return {
    workspaceId: target.key,
    workspaceTitle: target.title,
    isDefaultWorkspace: target.isDefault,
  };
}

export function assertNotLockedToCustomWorkspace(props: AgentProps, feature?: string): void {
  if (normalizeScopeMode(props.scopeMode) === "workspace") {
    throw new Error(
      `WORKSPACE_SCOPE_FORBIDDEN: ${feature || "This operation"} currently supports the default workspace only; use an all-workspaces or default-workspace token.`,
    );
  }
}

export function parseRequestedWorkspaceId(raw: string | undefined): { provided: false } | { provided: true; workspaceId: string | null } {
  if (raw === undefined || raw === null) return { provided: false };
  const trimmed = String(raw).trim();
  if (!trimmed) return { provided: false };
  if (trimmed.toLowerCase() === "default") return { provided: true, workspaceId: null };
  if (UUID_PATTERN.test(trimmed)) return { provided: true, workspaceId: trimmed.toLowerCase() };
  throw new Error('Invalid workspaceId. Pass "default" or a workspace UUID from list_workspaces.');
}

/** Pure synchronous validation of requested workspaceId against credential scope (no DB call). */
export function resolveWorkspaceTargetId(props: AgentProps, requestedWorkspaceId?: string): string | null {
  if (!props?.userId) throw new Error("Authentication context missing");
  const scopeMode = normalizeScopeMode(props.scopeMode);
  const boundId = props.boundWorkspaceId ? props.boundWorkspaceId.toLowerCase() : null;
  const parsed = parseRequestedWorkspaceId(requestedWorkspaceId);

  if (scopeMode === "default") {
    if (parsed.provided && parsed.workspaceId !== null) {
      throw new Error("WORKSPACE_SCOPE_FORBIDDEN: This token is restricted to the default workspace.");
    }
    return null;
  }
  if (scopeMode === "workspace") {
    if (!boundId || !UUID_PATTERN.test(boundId)) {
      throw new Error("WORKSPACE_SCOPE_FORBIDDEN: This workspace-scoped token is invalid or revoked.");
    }
    if (parsed.provided && parsed.workspaceId !== boundId) {
      throw new Error(`WORKSPACE_SCOPE_FORBIDDEN: This token is restricted to workspace ${boundId}.`);
    }
    return boundId;
  }
  return parsed.provided ? parsed.workspaceId : null;
}

function normalizeDefaultMeta(settings: unknown): { title: string; icon: string } {
  const meta = (settings && typeof settings === "object" && "defaultWorkspaceMeta" in settings)
    ? (settings as { defaultWorkspaceMeta?: { title?: unknown; icon?: unknown } }).defaultWorkspaceMeta
    : undefined;
  const rawTitle = typeof meta?.title === "string" ? meta.title.trim() : "";
  const rawIcon = typeof meta?.icon === "string" ? meta.icon.trim() : "";
  return {
    title: rawTitle || DEFAULT_TITLE,
    icon: rawIcon || DEFAULT_ICON,
  };
}

export function resolvedFromRow(
  workspaceId: string | null,
  row: Record<string, any>,
): ResolvedWorkspace {
  const isDefault = workspaceId === null || Boolean(row.is_default);
  const fallbackMeta = isDefault ? normalizeDefaultMeta(row.settings) : null;
  const title = (typeof row.title === "string" && row.title.trim())
    || fallbackMeta?.title
    || (isDefault ? DEFAULT_TITLE : "Workspace");
  const icon = (typeof row.icon === "string" && row.icon.trim())
    || fallbackMeta?.icon
    || (isDefault ? DEFAULT_ICON : "folder");
  return {
    workspaceId: isDefault ? null : String(row.workspace_id || row.id || workspaceId),
    key: isDefault ? "default" : String(row.workspace_id || row.id || workspaceId),
    title,
    icon,
    isDefault,
  };
}

/**
 * Authenticates an `nvp_...` device token with zero-downtime fallback when
 * `scope_mode`/`workspace_id` columns have not been migrated yet.
 */
export async function authenticateMcpToken(
  db: DbFetch,
  token: string,
  tokenHash: string,
  nowIso: () => string,
  shouldTouch: (lastUsedAt?: string | null) => boolean,
): Promise<AuthenticatedMcpToken | null | "unavailable"> {
  let query: Response;
  let usedLegacyColumns = !tokenScopeColumnsSupported;
  try {
    const selectCols = tokenScopeColumnsSupported
      ? "id,user_id,scope_mode,workspace_id,last_used_at"
      : "id,user_id,last_used_at";
    query = await db(`navopath_mcp_tokens?select=${selectCols}&token_hash=eq.${tokenHash}&revoked_at=is.null&limit=1`);
  } catch {
    return "unavailable";
  }

  if (!query.ok && tokenScopeColumnsSupported && query.status === 400) {
    const errBody = await query.json().catch(() => null);
    if (isMissingTokenScopeColumnError(query.status, errBody)) {
      tokenScopeColumnsSupported = false;
      usedLegacyColumns = true;
      try {
        query = await db(`navopath_mcp_tokens?select=id,user_id,last_used_at&token_hash=eq.${tokenHash}&revoked_at=is.null&limit=1`);
      } catch {
        return "unavailable";
      }
    } else {
      return "unavailable";
    }
  }

  if (!query.ok) return "unavailable";
  const rows = (await query.json().catch(() => [])) as Array<{
    id: string;
    user_id: string;
    scope_mode?: string | null;
    workspace_id?: string | null;
    last_used_at?: string | null;
  }>;
  const match = rows[0];
  if (!match) return null;

  const scopeMode: McpScopeMode = usedLegacyColumns ? "all" : normalizeScopeMode(match.scope_mode);
  const boundWorkspaceId = scopeMode === "workspace" ? (match.workspace_id || null) : null;
  if (scopeMode === "workspace" && !boundWorkspaceId) {
    return null;
  }

  if (shouldTouch(match.last_used_at)) {
    void db(`navopath_mcp_tokens?id=eq.${match.id}`, { method: "PATCH", body: JSON.stringify({ last_used_at: nowIso() }) });
  }
  return { userId: match.user_id, scopeMode, boundWorkspaceId, token };
}

export async function listUserWorkspaces(db: DbFetch, userId: string): Promise<WorkspaceSummary[]> {
  if (spaceRpcsSupported) {
    const rpcResponse = await db("rpc/list_user_workspaces_as_service", {
      method: "POST",
      body: JSON.stringify({ target_user_id: userId }),
    });
    const payload = await rpcResponse.json().catch(() => null);
    if (rpcResponse.ok && Array.isArray(payload)) {
      return payload.map((row: Record<string, any>) => {
        const isDefault = Boolean(row.is_default) || !row.id;
        return {
          id: isDefault ? "default" : String(row.id),
          title: (typeof row.title === "string" && row.title.trim()) || (isDefault ? DEFAULT_TITLE : "Workspace"),
          icon: (typeof row.icon === "string" && row.icon.trim()) || (isDefault ? DEFAULT_ICON : "folder"),
          isDefault,
        };
      });
    }
    if (!isMissingRpcError(rpcResponse.status, payload)) {
      const msg = payload && typeof payload === "object" && "message" in payload ? String((payload as { message?: unknown }).message || "") : "";
      throw new Error(msg || "Could not list workspaces");
    }
    spaceRpcsSupported = false;
  }

  const [profileRes, spacesRes] = await Promise.all([
    db(`dayflow_profiles?select=settings&user_id=eq.${encodeURIComponent(userId)}&limit=1`),
    db(`navopath_workspaces?select=id,title,icon&user_id=eq.${encodeURIComponent(userId)}&order=created_at.asc`),
  ]);
  const profiles = profileRes.ok ? (await profileRes.json().catch(() => [])) as Array<{ settings?: unknown }> : [];
  const defaultMeta = normalizeDefaultMeta(profiles[0]?.settings);
  const defaultSpace: WorkspaceSummary = {
    id: "default",
    title: defaultMeta.title,
    icon: defaultMeta.icon,
    isDefault: true,
  };
  if (!spacesRes.ok) return [defaultSpace];
  const rows = (await spacesRes.json().catch(() => [])) as Array<{ id: string; title: string; icon?: string }>;
  return [
    defaultSpace,
    ...rows.map((row) => ({
      id: String(row.id),
      title: row.title || "Workspace",
      icon: row.icon || "folder",
      isDefault: false,
    })),
  ];
}

/** Reads profile data, settings, revision AND workspace metadata in a single DB round-trip. */
export async function readWorkspaceWithMeta(
  db: DbFetch,
  userId: string,
  workspaceId: string | null = null,
): Promise<{ target: ResolvedWorkspace; profile: SpaceProfile }> {
  if (spaceRpcsSupported) {
    const rpcResponse = await db("rpc/read_navopath_space_as_service", {
      method: "POST",
      body: JSON.stringify({ target_user_id: userId, target_workspace_id: workspaceId }),
    });
    const payload = await rpcResponse.json().catch(() => null);
    if (rpcResponse.ok && Array.isArray(payload)) {
      const row = payload[0];
      if (!row) throw new Error(workspaceId ? "Workspace not found" : "Default workspace not found");
      return {
        target: resolvedFromRow(workspaceId, row),
        profile: {
          data: row.data || {},
          settings: row.settings || {},
          revision: Number(row.revision || 0),
          updated_at: row.updated_at,
        },
      };
    }
    if (!isMissingRpcError(rpcResponse.status, payload)) {
      const msg = payload && typeof payload === "object" && "message" in payload ? String((payload as { message?: unknown }).message || "") : "";
      throw new Error(msg || "Workspace not found");
    }
    spaceRpcsSupported = false;
  }

  const path = workspaceId
    ? `navopath_workspaces?select=id,title,icon,data,settings,revision,updated_at&user_id=eq.${encodeURIComponent(userId)}&id=eq.${encodeURIComponent(workspaceId)}&limit=1`
    : `dayflow_profiles?select=data,settings,revision,updated_at&user_id=eq.${encodeURIComponent(userId)}&limit=1`;
  const response = await db(path);
  const rows = (await response.json().catch(() => [])) as Array<Record<string, any>>;
  if (!response.ok || !rows[0]) throw new Error(workspaceId ? "Workspace not found" : "Default workspace not found");
  return {
    target: resolvedFromRow(workspaceId, rows[0]),
    profile: {
      data: rows[0].data || {},
      settings: rows[0].settings || {},
      revision: Number(rows[0].revision || 0),
      updated_at: rows[0].updated_at,
    },
  };
}

export async function readWorkspaceProfile(
  db: DbFetch,
  userId: string,
  workspaceId: string | null = null,
): Promise<SpaceProfile> {
  return (await readWorkspaceWithMeta(db, userId, workspaceId)).profile;
}

/** Validates scope synchronously and loads workspace metadata + profile in one DB round-trip. */
export async function resolveAndReadWorkspace(
  db: DbFetch,
  props: AgentProps,
  requestedWorkspaceId?: string,
): Promise<{ target: ResolvedWorkspace; profile: SpaceProfile }> {
  const targetUuid = resolveWorkspaceTargetId(props, requestedWorkspaceId);
  return readWorkspaceWithMeta(db, props.userId, targetUuid);
}

export async function saveWorkspaceProfileAck(
  db: DbFetch,
  userId: string,
  workspaceId: string | null,
  profile: SpaceProfile,
  patch: Partial<SpaceProfile>,
): Promise<SpaceProfile> {
  const nextData = patch.data || profile.data;
  const nextSettings = patch.settings || profile.settings;
  if (spaceRpcsSupported) {
    const rpcResponse = await db("rpc/save_navopath_space_as_service_ack", {
      method: "POST",
      body: JSON.stringify({
        target_user_id: userId,
        target_workspace_id: workspaceId,
        expected_revision: profile.revision,
        next_data: nextData,
        next_settings: nextSettings,
      }),
    });
    const payload = await rpcResponse.json().catch(() => null);
    if (rpcResponse.ok && Array.isArray(payload) && payload[0]?.revision != null) {
      return { data: nextData, settings: nextSettings, revision: Number(payload[0].revision) };
    }
    if (!isMissingRpcError(rpcResponse.status, payload)) {
      const msg = payload && !Array.isArray(payload) && typeof payload === "object" && "message" in payload
        ? String((payload as { message?: unknown }).message || "")
        : "";
      throw new Error(msg || "Workspace changed concurrently; retry");
    }
    spaceRpcsSupported = false;
  }

  if (workspaceId === null) {
    const { saveProfileAsServiceAck } = await import("./syncHttp.ts");
    const saved = await saveProfileAsServiceAck(db, userId, profile, patch);
    return { ...saved, updated_at: saved.updated_at };
  }

  const updateRes = await db(
    `navopath_workspaces?user_id=eq.${encodeURIComponent(userId)}&id=eq.${encodeURIComponent(workspaceId)}&revision=eq.${encodeURIComponent(String(profile.revision))}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ data: nextData, settings: nextSettings }),
    },
  );
  const rows = (await updateRes.json().catch(() => [])) as SpaceProfile[];
  if (!updateRes.ok || !Array.isArray(rows) || !rows[0]) {
    throw new Error("PROFILE_REVISION_CONFLICT");
  }
  return {
    data: rows[0].data || nextData,
    settings: rows[0].settings || nextSettings,
    revision: Number(rows[0].revision),
    updated_at: rows[0].updated_at,
  };
}

export async function resolveTargetWorkspace(
  db: DbFetch,
  props: AgentProps,
  requestedWorkspaceId?: string,
): Promise<ResolvedWorkspace> {
  const targetUuid = resolveWorkspaceTargetId(props, requestedWorkspaceId);
  if (targetUuid === null) {
    const res = await db(`dayflow_profiles?select=settings&user_id=eq.${encodeURIComponent(props.userId)}&limit=1`);
    const rows = res.ok ? (await res.json().catch(() => [])) as Array<{ settings?: unknown }> : [];
    if (!rows[0]) throw new Error("Default workspace not found");
    return resolvedFromRow(null, rows[0]);
  }
  const res = await db(`navopath_workspaces?select=id,title,icon&user_id=eq.${encodeURIComponent(props.userId)}&id=eq.${encodeURIComponent(targetUuid)}&limit=1`);
  const rows = res.ok ? (await res.json().catch(() => [])) as Array<Record<string, any>> : [];
  if (!rows[0]) throw new Error("Workspace not found");
  return resolvedFromRow(targetUuid, rows[0]);
}

export function filterWorkspacesForScope(all: WorkspaceSummary[], props: AgentProps): WorkspaceSummary[] {
  const scopeMode = normalizeScopeMode(props.scopeMode);
  if (scopeMode === "default") return all.filter((item) => item.isDefault);
  if (scopeMode === "workspace") {
    const bound = props.boundWorkspaceId?.toLowerCase();
    return bound ? all.filter((item) => !item.isDefault && item.id.toLowerCase() === bound) : [];
  }
  return all;
}
