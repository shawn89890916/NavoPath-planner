import { listHabits } from "./listHabits.ts";
import { handleTranscribeRequest } from "./transcribe.ts";
import { deleteCourse, expandTimetableRange, listTimetableSnapshot, manageGroup, rescheduleCourse, setDaySwap, setHolidays, skipCourse, upsertCourse } from "./timetable.ts";
import {admit, limited, reportSupabaseQuota, sendResourceAlerts} from "./resourceMeter.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { McpAgent } from "agents/mcp";
import { fromSupabaseUrl, withOAuthProtectedResource, withSupabase } from "@supabase/server";
import { z } from "zod";
import { withMcpPropsNamespace } from "./mcpNamespace";
import { cloudDriveSyncAllowed, combineSyncSnapshot } from "./syncSnapshot";
import { buildCalendarFeed, buildSuperProductivityHistoryFeed } from "./calendarFeed";
import { createHistoryToken, parseHistoryToken, verifyHistoryToken } from "./calendarHistoryToken";
import { handleCalDav } from "./caldav";
import { listEngagement } from "./engagement";
import { PLUGIN_OWNER_PATTERN } from "../../shared/pluginMcp";
import { listPluginMcpCapabilities, readPluginSettings, writePluginSettings } from "./pluginMcp";
import { createScheduleTemplate, listScheduleTemplates, templateId, templateSlots, templateTitle, updateScheduleTemplate } from "./scheduleTemplates";
import { validatePluginPreferences } from "./extensions";
import { applySyncSnapshot, buildActions, confirmInitialSync, createInitialPreview, emptySyncState, normalizeSyncSnapshot, resolveSyncConflict, restoreSyncEntity, type SyncSide, type SyncState } from "./superProductivitySync";
import { checkSyncBridgeRevision, lookupSpSyncState, parseKnownRevision, saveProfileAsServiceAck, saveSpSyncState, shouldTouchLastUsedAt } from "./syncHttp";
import { loadCachedProfile, loadProfileMeta, type ProfileMeta } from "./profileCache";
import {
  assertNotLockedToCustomWorkspace,
  authenticateMcpToken,
  filterWorkspacesForScope,
  listUserWorkspaces,
  normalizeScopeMode,
  readWorkspaceProfile,
  resolveAndReadWorkspace,
  resolveTargetWorkspace,
  resolveWorkspaceTargetId,
  saveWorkspaceProfileAck,
  workspaceMeta,
  type AgentProps,
  type ResolvedWorkspace,
} from "./workspaces";
import {
  batchUpdateTasks,
  confirmChange,
  configureCloudAssistant,
  getActivityHistory,
  getChangesSince,
  getWorkspaceEvents,
  ingestWorkspaceEvent,
  isNonRetryableAssistantError,
  processAssistantMessage,
  processNotificationTicks,
  isQuarterHourTime,
  sendNotification,
  undoChange,
  verifyWebhookSignature,
  type AssistantMessage,
  type CloudAssistantEnv,
} from "./cloudAssistant";

export interface Env extends CloudAssistantEnv {
  CONNECTIONS_ONLY?: string;
  SCOPED_OAUTH_DATA_ENABLED?: string;
  OAUTH_ISSUER?: string;
  RESOURCE_MONITOR?: string;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  MCP_SERVER_NAME: string;
  MCP_OBJECT: DurableObjectNamespace<NavoPathMCP>;
  AI?: Ai;
}

type Json = Record<string, any>;
type Profile = { data: Json; settings: Json; revision: number; updated_at?: string };

const oauthSecuritySchemes = [{ type: "oauth2", scopes: ["email"] }];
const oauthProtectedResourcePath = "/.well-known/oauth-protected-resource";

const allowedSettings = ["language", "defaultTimelineView", "planningView", "theme", "typographyStyle", "executeAccentColor", "planningAccentColor", "hideCompleted", "taskNoteDisplay", "featureEngagementEnabled", "aiTone", "aiMemoryEnabled", "hideAi", "model", "reasoningMode", "extensions"];
const result = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const now = () => new Date().toISOString();
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
const tokenLookupUnavailable = Symbol("tokenLookupUnavailable");
const tokenLookupUnavailableResponse = () => new Response(JSON.stringify({ error: "MCP token validation is temporarily unavailable. Please retry shortly." }), {
  status: 503,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
});

export async function db(env: Env, path: string, init?: RequestInit) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      ...(env.SUPABASE_SERVICE_ROLE_KEY.startsWith("sb_secret_") ? {} : { authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }),
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
}

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function authenticate(request: Request, env: Env) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token?.startsWith("nvp_")) return null;
  const auth = await authenticateMcpToken(
    (path, init) => db(env, path, init),
    token,
    await sha256(token),
    now,
    shouldTouchLastUsedAt,
  );
  if (auth === "unavailable") return tokenLookupUnavailable;
  return auth;
}

async function authenticateCalendarToken(token: string, env: Env, ctx: ExecutionContext) {
  if (!/^nvc_[a-f0-9]{64}$/.test(token)) return null;
  const query = await db(env, `navopath_calendar_tokens?select=id,user_id,last_used_at&token_hash=eq.${await sha256(token)}&revoked_at=is.null&limit=1`);
  if (!query.ok) return null;
  const match = (await query.json() as Array<{ id: string; user_id: string; last_used_at?: string | null }>)[0];
  if (!match) return null;
  if (shouldTouchLastUsedAt(match.last_used_at)) {
    ctx.waitUntil(db(env, `navopath_calendar_tokens?id=eq.${match.id}`, { method: "PATCH", body: JSON.stringify({ last_used_at: now() }) }));
  }
  return match.user_id;
}

type CalendarHistoryRow = { id: string; user_id: string; token_hash: string; last_used_at?: string | null };

async function authenticateCalendarHistoryToken(token: string, env: Env, ctx: ExecutionContext) {
  const parsed = parseHistoryToken(token);
  if (!parsed) return null;
  const query = await db(env, `navopath_calendar_tokens?select=id,user_id,token_hash,last_used_at&id=eq.${parsed.id}&revoked_at=is.null&limit=1`);
  if (!query.ok) return null;
  const [row] = await query.json() as CalendarHistoryRow[];
  if (!row || !await verifyHistoryToken(token, row.token_hash, env.SUPABASE_SERVICE_ROLE_KEY)) return null;
  if (shouldTouchLastUsedAt(row.last_used_at)) {
    ctx.waitUntil(db(env, `navopath_calendar_tokens?id=eq.${row.id}`, { method: "PATCH", body: JSON.stringify({ last_used_at: now() }) }));
  }
  return row.user_id;
}

const splitRows = z.array(z.object({
  title: z.string().trim().min(1).max(240),
  notes: z.string().max(2000).optional(),
  estimateMinutes: z.number().int().min(1).max(720).optional(),
  parentIndex: z.number().int().nonnegative().optional().describe("Zero-based earlier row index. Omit for roots. Array order sets sibling order."),
  selected: z.boolean().optional().describe("False excludes this row and its descendants."),
}).strict()).min(1).max(30);

const splitRequest = z.union([
  z.object({ workspaceId: z.string().min(1), taskId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/),
    subtasks: splitRows, expected_revision: z.number().int().nonnegative(), idempotency_key: z.string().min(8).max(240) }).strict(),
  z.object({ workspaceId: z.string().min(1), changeSetId: z.string().uuid() }).strict(),
]);

async function splitReviewApi(request: Request, env: Env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: syncCors });
  if (request.method !== "POST") return syncResponse({ error: "Method not allowed" }, 405);
  const account = await authenticateAccountBearer(request, env);
  if (!account) return syncResponse({ error: "Sign in to NavoPath" }, 401);
  try {
    if (!await admit(env, account.userId, "mcp")) return syncResponse({ error: "Too many requests" }, 429);
    const raw = await request.text();
    if (raw.length > 150000) return syncResponse({ error: "Payload too large" }, 413);
    const body = splitRequest.parse(JSON.parse(raw));
    const { userId } = account;
    const workspaceId = resolveWorkspaceTargetId({ userId, scopeMode: "all", boundWorkspaceId: null }, body.workspaceId);
    if ("changeSetId" in body) {
      await undoChange(env, userId, body.changeSetId, workspaceId, { splitOnly: true });
      return syncResponse({ undone: true });
    }
    const outcome = await batchUpdateTasks(env, userId, {
      workspaceId, operations: [{ type: "split_task", taskId: body.taskId, subtasks: body.subtasks }],
      expectedRevision: body.expected_revision, idempotencyKey: body.idempotency_key, source: "manual", dryRun: false, commit: true,
      summary: "Reviewed external task split",
    });
    if (!outcome.applied || !outcome.changeSet?.change_set_id) return syncResponse({ error: "Change no longer active" }, 409);
    return syncResponse({ changeSetId: outcome.changeSet?.change_set_id });
  } catch (error) {
    const conflict = error instanceof Error && error.message.includes("PROFILE_REVISION_CONFLICT");
    return syncResponse({ error: conflict ? "PROFILE_REVISION_CONFLICT" : "Cannot apply or undo this proposal" }, conflict ? 409 : 400);
  }
}

async function calendarHistoryLinkApi(request: Request, env: Env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: syncCors });
  if (request.method !== "POST") return syncResponse({ error: "Method not allowed" }, 405);
  const account = await authenticateAccountBearer(request, env);
  if (!account) return syncResponse({ error: "Sign in to NavoPath" }, 401);
  const query = await db(env, `navopath_calendar_tokens?select=id,user_id,token_hash&user_id=eq.${encodeURIComponent(account.userId)}&revoked_at=is.null&limit=1`);
  if (!query.ok) return syncResponse({ error: "Calendar service temporarily unavailable" }, 503);
  const [row] = await query.json() as CalendarHistoryRow[];
  if (!row || row.user_id !== account.userId) return syncResponse({ error: "Create a calendar subscription first" }, 404);
  const token = await createHistoryToken(row.id, row.token_hash, env.SUPABASE_SERVICE_ROLE_KEY);
  return syncResponse({ token });
}

async function authenticateSuperProductivityToken(token: string, env: Env, ctx: ExecutionContext) {
  if (!(env.CONNECTIONS_ONLY === "true" ? /^nvs_v2_[a-f0-9]{64}$/ : /^nvs_[a-f0-9]{64}$/).test(token)) return null;
  const response = await db(env, `navopath_sp_sync_tokens?select=id,user_id,last_used_at&token_hash=eq.${await sha256(token)}&revoked_at=is.null&limit=1`);
  if (!response.ok) return null;
  const match = (await response.json() as Array<{ id: string; user_id: string; last_used_at?: string | null }>)[0];
  if (!match) return null;
  if (shouldTouchLastUsedAt(match.last_used_at)) {
    ctx.waitUntil(db(env, `navopath_sp_sync_tokens?id=eq.${match.id}`, { method: "PATCH", body: JSON.stringify({ last_used_at: now() }) }));
  }
  return { userId: match.user_id, tokenId: match.id };
}

async function authenticateAccountBearer(request: Request, env: Env) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token.startsWith("nvp_") || token.startsWith("nvs_")) return null;
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const user = await response.json() as { id?: string };
  return user.id ? { userId: user.id, token } : null;
}

const syncCors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "access-control-allow-headers": "authorization, content-type", "cache-control": "no-store", "content-type": "application/json; charset=utf-8" };
const syncResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: syncCors });

async function superProductivitySyncApi(request: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: syncCors });
  const rawBody = request.method === "POST" ? await request.text() : "";
  if (new TextEncoder().encode(rawBody).byteLength > 10 * 1024 * 1024) return syncResponse({ error: "Payload too large" }, 413);
  let body: Json = {};
  try { if (rawBody) body = JSON.parse(rawBody); } catch { return syncResponse({ error: "Invalid JSON" }, 400); }
  if (url.pathname.endsWith("/exchange")) {
    if (request.method !== "POST" || typeof body.code !== "string" || body.code.length < 30 || body.code.length > 100) return syncResponse({ error: "Invalid pairing code" }, 400);
    const token = `nvs_${env.CONNECTIONS_ONLY === "true" ? "v2_" : ""}${Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("")}`;
    let response: Response;
    try {
      response = await db(env, "rpc/exchange_navopath_sp_pairing_code", { method: "POST", body: JSON.stringify({ pairing_code_hash: await sha256(body.code), new_token_hash: await sha256(token), new_token_prefix: token.slice(0, 12) }) });
    } catch {
      return syncResponse({ error: "Pairing service temporarily unavailable; retry with a new pairing code if needed" }, 503);
    }
    const rows = await response.json().catch(() => null);
    if (!response.ok) {
      if (typeof rows === "object" && rows !== null && "code" in rows && "message" in rows && rows.code === "P0001" && rows.message === "Pairing code is invalid or expired") return syncResponse({ error: "Pairing code is invalid, expired, or already used" }, 401);
      return syncResponse({ error: "Pairing service temporarily unavailable; retry with a new pairing code if needed" }, 503);
    }
    if (!Array.isArray(rows) || !rows[0]?.pair_id) return syncResponse({ error: "Pairing service returned an invalid response; retry with a new pairing code" }, 503);
    return syncResponse({ token, pairId: rows[0].pair_id });
  }
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  const isSyncToken = bearer.startsWith("nvs_");
  const auth = isSyncToken ? await authenticateSuperProductivityToken(bearer, env, ctx) : await authenticateAccountBearer(request, env);
  if (!auth) return syncResponse({ error: "Invalid or revoked connection" }, 401);
  const pairId = String(body.pairId || url.searchParams.get("pairId") || "");
  if (url.pathname.endsWith("/revoke")) {
    if (request.method !== "POST" || isSyncToken || !/^[0-9a-f-]{36}$/i.test(pairId)) return syncResponse({ error: "Invalid revoke request" }, 400);
    const result = await db(env, "rpc/revoke_navopath_sp_sync_pair", { method: "POST", body: JSON.stringify({ target_user_id: auth.userId, target_pair_id: pairId }) });
    return result.ok ? syncResponse({ disconnected: true }) : syncResponse({ error: "Could not revoke the connection" }, 400);
  }
  if (url.pathname.endsWith("/state") && request.method === "GET") {
    const side = (url.searchParams.get("platform") || (isSyncToken ? "superproductivity" : "navopath")) as SyncSide;
    if ((isSyncToken ? side !== "superproductivity" : side !== "navopath")) return syncResponse({ error: "Invalid sync side" }, 403);
  }
  const isStateGet = url.pathname.endsWith("/state") && request.method === "GET";
  const knownStateRevision = isStateGet ? parseKnownRevision(url.searchParams.get("knownStateRevision")) : null;
  const lookup = await lookupSpSyncState((path, init) => db(env, path, init), auth.userId, pairId, isSyncToken, knownStateRevision);
  if (lookup.kind === "unavailable") return syncResponse({ error: "Synchronization service temporarily unavailable" }, 503);
  if (lookup.kind === "not_found") return syncResponse({ error: "Connection not found" }, 404);
  if (lookup.kind === "unchanged") {
    return syncResponse({ pairId: lookup.pairId, stateRevision: lookup.stateRevision, unchanged: true });
  }
  const row = { pair_id: lookup.pairId, revision: lookup.stateRevision };
  let state = lookup.state || emptySyncState();
  let stateRevision = lookup.stateRevision;
  const save = async (next: SyncState) => {
    stateRevision = await saveSpSyncState((path, init) => db(env, path, init), auth.userId, row.revision, next);
    row.revision = stateRevision;
    state = next;
  };
  try {
    if (url.pathname.endsWith("/pause") && request.method === "POST") {
      if (isSyncToken || !pairId || row.pair_id !== pairId) return syncResponse({ error: "Only the NavoPath account can pause this connection" }, 403);
      if (state.status !== "paused") { state.status = "paused"; if (body.reason === "history-feedback") state.pauseReason = "history-feedback"; state.baseRevision++; await save(state); }
      return syncResponse({ pairId: row.pair_id, status: state.status, pauseReason: state.pauseReason, revision: state.baseRevision, stateRevision });
    }
    if (state.status === "paused" && request.method === "POST") return syncResponse({ error: state.pauseReason === "history-feedback" ? "Read-only calendar history detected. Sync paused for data repair." : "Sync paused after undo. Disconnect and pair again to resume." }, 409);
    if (url.pathname.endsWith("/snapshot") && request.method === "POST") {
      const side = body.platform as SyncSide;
      if ((side !== "navopath" && side !== "superproductivity") || (isSyncToken ? side !== "superproductivity" : side !== "navopath")) return syncResponse({ error: "Invalid sync side" }, 403);
      const result = applySyncSnapshot(state, side, normalizeSyncSnapshot(body.snapshot), now());
      state = result.state;
      if (state.status === "waiting" && state.latest.navopath && state.latest.superproductivity) state.status = "preview";
      await save(state);
      return syncResponse({ pairId: row.pair_id, status: state.status, pauseReason: state.pauseReason, assignments: result.assignments, actions: state.status === "active" ? result.actions : [], preview: state.status === "preview" ? createInitialPreview(state) : undefined, conflicts: state.conflicts, revision: state.baseRevision, stateRevision });
    }
    if (url.pathname.endsWith("/confirm") && request.method === "POST") {
      if (state.status !== "preview" || !Array.isArray(body.matches) || body.matches.length > 10_000) return syncResponse({ error: "Initial import is not ready" }, 409);
      if (body.expectedRevision !== undefined && body.expectedRevision !== state.baseRevision) return syncResponse({ error: "Initial preview changed; review before confirming" }, 409);
      const mode = body.mode ?? "merge";
      if (!["merge", "overwrite-navopath", "overwrite-superproductivity"].includes(mode)) return syncResponse({ error: "Invalid initial sync mode" }, 400);
      if (mode !== "merge" && (body.confirmOverwrite !== true || body.expectedRevision !== state.baseRevision)) return syncResponse({ error: "Review and confirm the overwrite preview first" }, 409);
      confirmInitialSync(state, body.matches, mode);
      await save(state);
      return syncResponse({ status: state.status, conflicts: state.conflicts, revision: state.baseRevision, stateRevision });
    }
    if (url.pathname.endsWith("/resolve") && request.method === "POST") {
      if (!["navopath", "superproductivity"].includes(body.chosen)) return syncResponse({ error: "Invalid conflict resolution" }, 400);
      resolveSyncConflict(state, String(body.conflictId || ""), body.chosen);
      await save(state);
      return syncResponse({ status: state.status, conflicts: state.conflicts, revision: state.baseRevision, stateRevision });
    }
    if (url.pathname.endsWith("/restore") && request.method === "POST") {
      const side: SyncSide = isSyncToken ? "superproductivity" : "navopath";
      restoreSyncEntity(state, side, String(body.syncId || ""), String(body.localId || ""));
      await save(state);
      return syncResponse({ status: state.status, conflicts: state.conflicts, revision: state.baseRevision, stateRevision });
    }
    if (url.pathname.endsWith("/state") && request.method === "GET") {
      const side = (url.searchParams.get("platform") || (isSyncToken ? "superproductivity" : "navopath")) as SyncSide;
      if ((isSyncToken ? side !== "superproductivity" : side !== "navopath")) return syncResponse({ error: "Invalid sync side" }, 403);
      return syncResponse({ pairId: row.pair_id, status: state.status, pauseReason: state.pauseReason, actions: state.status === "active" ? buildActions(state, side) : [], preview: state.status === "preview" ? createInitialPreview(state) : undefined, conflicts: state.conflicts, revision: state.baseRevision, stateRevision });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Synchronization failed";
    return syncResponse({ error: message }, /concurrently|changed/i.test(message) ? 409 : 400);
  }
  return syncResponse({ error: "Not found" }, 404);
}

class ProfileConflictError extends Error {}

async function getProfile(
  env: Env,
  userId: string,
  workspaceId: string | null = null,
  options?: { knownMeta?: ProfileMeta; waitUntil?: (promise: Promise<unknown>) => void },
): Promise<Profile> {
  if (workspaceId === null && options) {
    return loadCachedProfile<Json, Json>(
      env.SUPABASE_URL,
      (path, init) => db(env, path, init),
      userId,
      options,
    );
  }
  return readWorkspaceProfile((path, init) => db(env, path, init), userId, workspaceId);
}

async function saveProfile(env: Env, userId: string, profile: Profile, patch: Partial<Profile>, workspaceId: string | null = null) {
  try {
    if (workspaceId === null) {
      return await saveProfileAsServiceAck((path, init) => db(env, path, init), userId, profile, patch);
    }
    return await saveWorkspaceProfileAck((path, init) => db(env, path, init), userId, workspaceId, profile, patch);
  } catch (error) {
    if (error instanceof Error && error.message === "PROFILE_REVISION_CONFLICT") {
      throw new ProfileConflictError(error.message);
    }
    throw error;
  }
}

const snapshot = (profile: Profile, userId: string) => ({
  version: 1,
  accountId: userId,
  revision: profile.revision,
  updatedAt: profile.updated_at || profile.data.savedAt || now(),
  data: profile.data,
  settings: profile.settings,
});

async function mergeSyncSnapshot(env: Env, userId: string, input: Json) {
  if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 20 * 1024 * 1024) throw new Error("Sync snapshot exceeds 20 MB");
  const profile = await getProfile(env, userId);
  if (!cloudDriveSyncAllowed(profile.settings)) throw new Error("SYNC_BRIDGE_DISABLED");
  const merged = combineSyncSnapshot(profile, input, userId, now());
  if (!merged.changed) {
    return { ...snapshot(profile, userId), changed: false };
  }
  const saved = await saveProfile(env, userId, profile, { data: merged.data, settings: merged.settings });
  return { ...snapshot({ ...saved, updated_at: now() }, userId), changed: true };
}

async function reportSyncBridgeStatus(env: Env, userId: string, input: Json) {
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(input.deviceId || "")
    || typeof input.deviceName !== "string" || input.deviceName.length > 100
    || typeof input.folderPath !== "string" || input.folderPath.length > 500
    || !["running", "error", "stopped"].includes(input.status)) throw new Error("Invalid sync bridge status");
  const payload = {
    user_id: userId,
    device_id: input.deviceId,
    device_name: input.deviceName,
    folder_path: input.folderPath,
    status: input.status,
    last_seen_at: now(),
    last_success_at: typeof input.lastSuccessAt === "string" && Number.isFinite(Date.parse(input.lastSuccessAt)) ? input.lastSuccessAt : null,
    error: typeof input.error === "string" ? input.error.slice(0, 300) : null,
  };
  const response = await db(env, "navopath_sync_bridge_status?on_conflict=user_id,device_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Could not report sync bridge status");
  return payload;
}

export class NavoPathMCP extends McpAgent<Env, unknown, AgentProps> {
  server = new McpServer({ name: "NavoPath", version: "2.0.0" });

  private userId() {
    if (!this.props?.userId) throw new Error("Authentication context missing");
    return this.props.userId;
  }

  private agentProps(): AgentProps {
    if (!this.props?.userId) throw new Error("Authentication context missing");
    return {
      userId: this.props.userId,
      scopeMode: normalizeScopeMode(this.props.scopeMode),
      boundWorkspaceId: this.props.boundWorkspaceId ?? null,
    };
  }

  private async resolveSpace(requestedWorkspaceId?: string): Promise<ResolvedWorkspace> {
    return resolveTargetWorkspace((path, init) => db(this.env, path, init), this.agentProps(), requestedWorkspaceId);
  }

  private async resolveAndReadSpace(requestedWorkspaceId?: string): Promise<{ target: ResolvedWorkspace; profile: Profile }> {
    const targetId = this.resolveTargetId(requestedWorkspaceId);
    if (targetId === null) {
      const profile = await loadCachedProfile<Json, Json>(
        this.env.SUPABASE_URL,
        (path, init) => db(this.env, path, init),
        this.userId(),
      );
      const rawMeta = profile.settings?.defaultWorkspaceMeta;
      return {
        target: {
          workspaceId: null,
          key: "default",
          title: (typeof rawMeta?.title === "string" && rawMeta.title.trim()) || "Default workspace",
          icon: (typeof rawMeta?.icon === "string" && rawMeta.icon.trim()) || "home",
          isDefault: true,
        },
        profile,
      };
    }
    return resolveAndReadWorkspace((path, init) => db(this.env, path, init), this.agentProps(), requestedWorkspaceId);
  }

  private resolveTargetId(requestedWorkspaceId?: string): string | null {
    return resolveWorkspaceTargetId(this.agentProps(), requestedWorkspaceId);
  }

  async init() {
    const protocolServer = this.server.server;
    const setRequestHandler = protocolServer.setRequestHandler.bind(protocolServer);
    protocolServer.setRequestHandler = ((schema: any, handler: any) => {
      if (schema === ListToolsRequestSchema) {
        return setRequestHandler(schema, async (...args: any[]) => {
          const response = await handler(...args);
          return {
            ...response,
            tools: response.tools.map((tool: Json) => ({
              ...tool,
              securitySchemes: oauthSecuritySchemes,
              _meta: { ...tool._meta, securitySchemes: oauthSecuritySchemes },
            })),
          };
        });
      }
      return setRequestHandler(schema, handler);
    }) as typeof protocolServer.setRequestHandler;

    const workspaceIdParam = z.string().optional().describe('Target workspace ID: "default" or a UUID from list_workspaces. Omit to use the default workspace (or the bound workspace for single-workspace tokens).');

    this.server.registerTool("list_workspaces", { description: "List workspaces available to this NavoPath connection and report whether this credential is locked to a single workspace.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: {} }, async () => {
      const props = this.agentProps();
      const all = await listUserWorkspaces((path, init) => db(this.env, path, init), props.userId);
      const workspaces = filterWorkspacesForScope(all, props);
      return result({
        scope: {
          mode: props.scopeMode,
          locked: props.scopeMode !== "all",
          boundWorkspaceId: props.scopeMode === "workspace" ? props.boundWorkspaceId : props.scopeMode === "default" ? "default" : null,
        },
        workspaces,
      });
    });

    this.server.registerTool("get_workspace_summary", { description: "Return project and task counts for the target workspace.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { workspaceId: workspaceIdParam } }, async ({ workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      const tasks = data.tasks || [];
      return result({ ...workspaceMeta(target), projects: (data.projects || []).length, openTasks: tasks.filter((task: Json) => !task.completed).length, completedTasks: tasks.filter((task: Json) => task.completed).length });
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("sync_get_snapshot", { description: "Read the complete workspace for a user-owned folder sync bridge. The result contains private planner data; keep it in the user's chosen sync folder only.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: {} }, async () => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "sync_get_snapshot");
      const profile = await getProfile(this.env, this.userId());
      if (!cloudDriveSyncAllowed(profile.settings)) throw new Error("SYNC_BRIDGE_DISABLED");
      return result(snapshot(profile, this.userId()));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("sync_merge_snapshot", { description: "Merge a versioned folder snapshot into this workspace by record modification time and deletion tombstones.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: {
      version: z.literal(1), accountId: z.string(), updatedAt: z.string(), data: z.record(z.string(), z.unknown()), settings: z.record(z.string(), z.unknown()),
    } }, async (input) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "sync_merge_snapshot");
      return result(await mergeSyncSnapshot(this.env, this.userId(), input));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("sync_report_status", { description: "Report the health of a local folder sync bridge.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: {
      deviceId: z.string(), deviceName: z.string(), folderPath: z.string(), status: z.enum(["running", "error", "stopped"]), lastSuccessAt: z.string().optional(), error: z.string().optional(),
    } }, async (input) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "sync_report_status");
      return result(await reportSyncBridgeStatus(this.env, this.userId(), input));
    });

    this.server.registerTool("list_projects", { description: "List projects in display order.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { workspaceId: workspaceIdParam } }, async ({ workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), projects: [...(data.projects || [])].sort((a: Json, b: Json) => Number(a.order || 0) - Number(b.order || 0)) });
    });

    this.server.registerTool("list_tasks", { description: "List tasks with optional project and completion filters.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { projectId: z.string().optional(), completed: z.boolean().optional(), workspaceId: workspaceIdParam } }, async ({ projectId, completed, workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), tasks: (data.tasks || []).filter((task: Json) => (!projectId || task.projectId === projectId) && (completed === undefined || Boolean(task.completed) === completed)) });
    });

    this.server.registerTool("list_calendar", { description: "List scheduled task blocks and expanded class timetable sessions in an inclusive date range (honors holidays, day swaps, and skipped classes).", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), workspaceId: workspaceIdParam } }, async ({ from, to, workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      const blocks = (data.tasks || []).flatMap((task: Json) =>
        (task.timelineRecords || [])
          .filter((record: Json) => record.scheduledDate >= from && record.scheduledDate <= to)
          .map((record: Json) => ({ taskId: task.id, title: task.title, projectId: task.projectId, ...record })),
      );
      const courses = expandTimetableRange(data, from, to);
      return result({ ...workspaceMeta(target), blocks, courses });
    });

    this.server.registerTool("list_timetable", { description: "List timetable groups, courses, holidays, and day-swap overrides. Optionally supply from/to to expand occurrences.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), workspaceId: workspaceIdParam } }, async ({ from, to, workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...listTimetableSnapshot(data, from, to) });
    });

    this.server.registerTool("upsert_course", { description: "Create or update a fixed class course. Exact HH:MM clock times are allowed.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { courseId: z.string().optional(), title: z.string().min(1).max(300), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), details: z.string().max(2000).optional(), repeat: z.enum(["none", "weekly", "biweekly"]).default("weekly"), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), timetableId: z.string().optional(), timetableName: z.string().max(120).optional(), timetableColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), workspaceId: workspaceIdParam } }, async ({ workspaceId, ...input }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const { nextData, course } = upsertCourse(profile.data, input);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), course });
    });

    this.server.registerTool("delete_course", { description: "Delete a class course by ID.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { courseId: z.string(), workspaceId: workspaceIdParam } }, async ({ courseId, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = deleteCourse(profile.data, courseId);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), deleted: courseId });
    });

    this.server.registerTool("skip_course_occurrence", { description: "Skip a single occurrence of a recurring class (or remove a one-off class).", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { courseId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), workspaceId: workspaceIdParam } }, async ({ courseId, date, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = skipCourse(profile.data, courseId, date);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), skipped: { courseId, date } });
    });

    this.server.registerTool("reschedule_course_occurrence", { description: "Reschedule one occurrence of a class to a new date/time/location without breaking the recurring series.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { courseId: z.string(), fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), details: z.string().max(2000).optional(), workspaceId: workspaceIdParam } }, async ({ courseId, fromDate, toDate, startTime, endTime, details, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = rescheduleCourse(profile.data, courseId, fromDate, toDate, startTime, endTime, details);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), rescheduled: { courseId, fromDate, toDate, startTime, endTime } });
    });

    this.server.registerTool("set_timetable_holidays", { description: "Mark or clear holiday dates that hide classes (defaults to all timetables).", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(180), enabled: z.boolean().default(true), timetableIds: z.array(z.string()).optional(), label: z.string().max(80).optional(), workspaceId: workspaceIdParam } }, async ({ dates, enabled, timetableIds, label, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = setHolidays(profile.data, dates, enabled, timetableIds, label);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), timetableOverrides: nextData.timetableOverrides });
    });

    this.server.registerTool("set_timetable_day_swap", { description: "Map a date to follow another weekday's schedule (0=Sun..6=Sat), replacing normal classes. Pass null to clear.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sourceWeekday: z.number().int().min(0).max(6).nullable(), timetableIds: z.array(z.string()).optional(), label: z.string().max(80).optional(), workspaceId: workspaceIdParam } }, async ({ date, sourceWeekday, timetableIds, label, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = setDaySwap(profile.data, date, sourceWeekday, timetableIds, label);
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), timetableOverrides: nextData.timetableOverrides });
    });

    this.server.registerTool("manage_timetable_group", { description: "Rename, recolor, hide/show, or delete a timetable group.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { timetableId: z.string(), action: z.enum(["update", "delete"]), name: z.string().max(120).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), hidden: z.boolean().optional(), workspaceId: workspaceIdParam } }, async ({ timetableId, action, name, color, hidden, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const nextData = manageGroup(profile.data, timetableId, action, { name, color, hidden });
      await saveProfile(this.env, this.userId(), profile, { data: nextData }, target.workspaceId);
      return result({ ...workspaceMeta(target), timetableId, action });
    });

    this.server.registerTool("get_task", { description: "Read one task's full details, individual execution records, and recorded timer/manual time entries. Use record IDs from this result when rating engagement.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { taskId: z.string(), workspaceId: workspaceIdParam } }, async ({ taskId, workspaceId }) => {
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      const task = (data.tasks || []).find((item: Json) => item.id === taskId);
      if (!task) throw new Error("Task not found");
      return result({ ...workspaceMeta(target), task, timeEntries: (data.timeEntries || []).filter((entry: Json) => entry.taskId === taskId) });
    });

    this.server.registerTool("list_engagement", { description: "Read engagement ratings (10–100%, default 80%) and duration-weighted totals for all non-cancelled executions, including scheduled and unfinished executions. Date filters select executions by their START date, including a full cross-midnight execution. Undated tasks are excluded when a date filter is supplied. Summary covers all matches, entries are paginated. These are scheduled/estimated durations, not measured focus. statisticsMinutes weights completed executions when enabled; unfinished executions keep raw duration. Disabling uses raw duration for all executions and retains saved ratings.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: {
      taskId: z.string().optional(), projectId: z.string().optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(200).default(100), workspaceId: workspaceIdParam,
    } }, async ({ workspaceId, ...filters }) => {
      const { target, profile: { data, settings } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...listEngagement(data.tasks || [], settings.featureEngagementEnabled === true, filters) });
    });

    this.server.registerTool("set_engagement", { description: "Save a USER-SUPPLIED self-rating for one non-cancelled execution, including scheduled and unfinished executions: 10–100 in steps of 10. Never infer a rating from task content. recordId is required when the task has execution records; only that record changes. Tasks without execution records can also be rated before completion. Does not enable Engagement automatically. Supports audit, idempotency and undo_change.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true }, inputSchema: {
      taskId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/), recordId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/).optional(), engagement: z.number().int().min(10).max(100).multipleOf(10), idempotency_key: z.string().min(8).max(240), workspaceId: workspaceIdParam,
    } }, async ({ taskId, recordId, engagement, idempotency_key, workspaceId }) => {
      const targetId = this.resolveTargetId(workspaceId);
      return result(await batchUpdateTasks(this.env, this.userId(), { operations: [{ type: "set_engagement", taskId, recordId, engagement }], dryRun: false, commit: true, idempotencyKey: idempotency_key, source: "mcp", summary: "Updated execution engagement", workspaceId: targetId }));
    });

    this.server.registerTool("list_habits", { description: "Read habits and their saved daily completion records, without changing task or habit state. Date filters apply to dailyStates; habits without matching records remain visible. Archived habits are excluded by default.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: {
      habitId: z.string().optional(), includeArchived: z.boolean().default(false), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), workspaceId: workspaceIdParam,
    } }, async ({ habitId, includeArchived, from, to, workspaceId }) => {
      if (from && to && from > to) throw new Error("from must be on or before to");
      const { target, profile: { data } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...listHabits(data, { habitId, includeArchived, from, to }) });
    });

    this.server.registerTool("list_plugin_mcp_capabilities", {
      description: "Discover the installed plugin MCP capabilities currently granted in this NavoPath account or workspace. Uses the same NavoPath authorization as the planner tools.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { workspaceId: workspaceIdParam },
    }, async ({ workspaceId }) => {
      const { target, profile: { settings } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), capabilities: listPluginMcpCapabilities(settings) });
    });

    this.server.registerTool("get_plugin_mcp_settings", {
      description: "Read just the declared and approved cloud-settings fields of an installed plugin. Use the owner from list_plugin_mcp_capabilities.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { owner: z.string().regex(PLUGIN_OWNER_PATTERN), workspaceId: workspaceIdParam },
    }, async ({ owner, workspaceId }) => {
      const { target, profile: { settings } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), owner, settings: readPluginSettings(settings, owner) });
    });

    this.server.registerTool("update_plugin_mcp_settings", {
      description: "Set the declared and approved cloud-settings fields of an installed plugin. Use the owner and write fields from list_plugin_mcp_capabilities.",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { owner: z.string().regex(PLUGIN_OWNER_PATTERN), patch: z.record(z.string(), z.json()), workspaceId: workspaceIdParam },
    }, async ({ owner, patch, workspaceId }) => {
      const userId = this.userId();
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      await saveProfile(this.env, userId, profile, { settings: writePluginSettings(profile.settings, owner, patch, now()) }, target.workspaceId);
      return result({ ...workspaceMeta(target), owner, updatedFields: Object.keys(patch) });
    });

    this.server.registerTool("list_schedule_templates", {
      description: "List reusable schedule templates, including built-in templates. Pass templateId to read all blocks and updatedAt for one template.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { templateId: templateId.optional(), offset: z.number().int().min(0).max(10_000).default(0), limit: z.number().int().min(1).max(100).default(50), workspaceId: workspaceIdParam },
    }, async ({ templateId, offset, limit, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...listScheduleTemplates(profile, templateId, offset, limit) });
    });

    this.server.registerTool("create_schedule_template", {
      description: "Save a reusable schedule template. Provide its named blocks with exact local HH:mm clock times. End at or before start means the next day. This does not add dates or tasks to the calendar.",
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: { title: templateTitle, slots: templateSlots, idempotency_key: z.string().min(8).max(240), workspaceId: workspaceIdParam },
    }, async ({ title, slots, idempotency_key, workspaceId }) => {
      const userId = this.userId();
      const id = "template_mcp_" + await sha256(idempotency_key);
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const change = createScheduleTemplate(profile, { id, title, slots }, now(), () => uid("period"));
      if (change.data) await saveProfile(this.env, userId, profile, { data: change.data }, target.workspaceId);
      return result({ ...workspaceMeta(target), template: change.template, created: Boolean(change.data) });
    });

    this.server.registerTool("update_schedule_template", {
      description: "Edit an existing template in place, including an account's built-in template. Supplied slots replace the whole block list. Omitted title or slots remain as saved. Pass expectedUpdatedAt from list_schedule_templates to guard concurrent edits (empty string for an unedited built-in).",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: { templateId, title: templateTitle.optional(), slots: templateSlots.optional(), expectedUpdatedAt: z.string().max(64).optional(), workspaceId: workspaceIdParam },
    }, async ({ templateId, title, slots, expectedUpdatedAt, workspaceId }) => {
      const userId = this.userId();
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const change = updateScheduleTemplate(profile, { id: templateId, title, slots, expectedUpdatedAt }, now(), () => uid("period"));
      await saveProfile(this.env, userId, profile, { data: change.data }, target.workspaceId);
      return result({ ...workspaceMeta(target), template: change.template });
    });

    this.server.registerTool("get_settings", { description: "Read safe display, AI, planning, Engagement, and plugin installation settings.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { workspaceId: workspaceIdParam } }, async ({ workspaceId }) => {
      const { target, profile: { settings } } = await this.resolveAndReadSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...Object.fromEntries(allowedSettings.map((key) => [key, settings[key]])), featureEngagementEnabled: settings.featureEngagementEnabled === true, extensions: validatePluginPreferences(settings.extensions || { version: 1, sources: [], installed: {}, removed: {}, activeTheme: null, autoCheckUpdates: true, autoUpdate: false }) });
    });

    this.server.registerTool("update_settings", { description: "Update allowlisted settings. Set extensions to a complete plugin-preferences object to add and enable a package from a public HTTPS source with its manifest and SHA-256. NavoPath clients verify the package before running it. Installed plugin code runs with the user's NavoPath access, so only install code you trust.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, inputSchema: { patch: z.record(z.string(), z.unknown()), workspaceId: workspaceIdParam } }, async ({ patch, workspaceId }) => {
      if ("featureEngagementEnabled" in patch && typeof patch.featureEngagementEnabled !== "boolean") throw new Error("featureEngagementEnabled must be a boolean");
      if ("extensions" in patch) patch.extensions = validatePluginPreferences(patch.extensions);
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const safePatch = Object.fromEntries(Object.entries(patch).filter(([key]) => allowedSettings.includes(key)));
      const saved = await saveProfile(this.env, this.userId(), profile, { settings: { ...profile.settings, ...safePatch } }, target.workspaceId);
      return result({ ...workspaceMeta(target), ...Object.fromEntries(allowedSettings.map((key) => [key, saved.settings[key]])) });
    });

    this.server.registerTool("create_project", { description: "Create a project.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { title: z.string().trim().min(1).max(200), notes: z.string().max(5000).optional(), workspaceId: workspaceIdParam } }, async ({ title, notes, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const projects = profile.data.projects || [];
      const item = { id: uid("project"), title, category: "project", notes: notes || "", completed: false, order: projects.length, createdAt: now(), updatedAt: now() };
      await saveProfile(this.env, this.userId(), profile, { data: { ...profile.data, projects: [...projects, item], events: [] } }, target.workspaceId);
      return result({ ...workspaceMeta(target), project: item });
    });

    this.server.registerTool("create_task", { description: "Create a task and optionally schedule it. dueDate is a deadline; date is the schedule date. Scheduled times and durations must use 15-minute increments.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { title: z.string().trim().min(1).max(300), projectId: z.string().optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), durationMinutes: z.number().int().min(15).max(1440).default(30), notes: z.string().max(10000).optional(), idempotency_key: z.string().min(8).max(240), workspaceId: workspaceIdParam } }, async ({ title, projectId, dueDate, date, startTime, durationMinutes, notes, idempotency_key, workspaceId }) => {
      if (startTime && !isQuarterHourTime(startTime)) throw new Error("SCHEDULE_TIME_MUST_USE_15_MINUTE_GRID");
      if (durationMinutes % 15 !== 0) throw new Error("SCHEDULE_DURATION_MUST_USE_15_MINUTE_GRID");
      const targetId = this.resolveTargetId(workspaceId);
      const outcome = await batchUpdateTasks(this.env, this.userId(), {
        operations: [{ type: "create_task", title, projectId, dueDate, date: date || (startTime ? today() : undefined), startTime, durationMinutes, notes }],
        dryRun: false,
        commit: true,
        idempotencyKey: idempotency_key,
        source: "mcp",
        summary: `Created task: ${title}`,
        workspaceId: targetId,
      });
      const task = outcome.changes?.find((change: Json) => change.entity === "task")?.after;
      return result(task ? { workspaceId: outcome.workspaceId, workspaceTitle: outcome.workspaceTitle, isDefaultWorkspace: outcome.isDefaultWorkspace, task } : outcome);
    });

    this.server.registerTool("update_task", { description: "Update safe task fields, including user-controlled cloud schedule and hard-deadline locks.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { taskId: z.string(), patch: z.object({ title: z.string().trim().min(1).max(300).optional(), projectId: z.string().nullable().optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), notes: z.string().max(10000).optional(), completed: z.boolean().optional(), scheduleLocked: z.boolean().optional(), hardDeadline: z.boolean().optional() }), workspaceId: workspaceIdParam } }, async ({ taskId, patch, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const tasks = profile.data.tasks || [];
      const index = tasks.findIndex((task: Json) => task.id === taskId);
      if (index < 0) throw new Error("Task not found");
      const next = { ...tasks[index], ...patch, projectId: patch.projectId === null ? undefined : patch.projectId ?? tasks[index].projectId, updatedAt: now() };
      await saveProfile(this.env, this.userId(), profile, { data: { ...profile.data, tasks: tasks.map((task: Json, i: number) => i === index ? next : task), events: [] } }, target.workspaceId);
      return result({ ...workspaceMeta(target), task: next });
    });

    this.server.registerTool("get_changes_since", { description: "Return audited NavoPath changes after a monotonic cursor.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { cursor: z.number().int().nonnegative().default(0), workspaceId: workspaceIdParam } }, async ({ cursor, workspaceId }) => {
      const target = await this.resolveSpace(workspaceId);
      return result({ ...workspaceMeta(target), ...(await getChangesSince(this.env, this.userId(), cursor, target.workspaceId)) });
    });

    this.server.registerTool("reschedule_task", { description: "Move or create the active schedule block for a task with conflict checks, audit, idempotency, and undo. Scheduled times and durations must use 15-minute increments.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { taskId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(1440), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), idempotency_key: z.string().min(8).max(240), reason: z.string().max(500).optional(), workspaceId: workspaceIdParam } }, async ({ taskId, startTime, durationMinutes, date, idempotency_key, reason, workspaceId }) => {
      if (!isQuarterHourTime(startTime) || durationMinutes % 15 !== 0) throw new Error("SCHEDULE_MUST_USE_15_MINUTE_GRID");
      const targetId = this.resolveTargetId(workspaceId);
      return result(await batchUpdateTasks(this.env, this.userId(), { operations: [{ type: "reschedule_task", taskId, startTime, durationMinutes, date, reason }], dryRun: false, commit: true, idempotencyKey: idempotency_key, source: "mcp", summary: "Rescheduled task", reason, workspaceId: targetId }));
    });

    this.server.registerTool("upsert_schedule_block", { description: "Create or update one schedule block with conflict checks, audit, idempotency, and undo. Scheduled times and durations must use 15-minute increments.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { taskId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/), blockId: z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/).optional(), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(1440), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), idempotency_key: z.string().min(8).max(240), reason: z.string().max(500).optional(), workspaceId: workspaceIdParam } }, async ({ taskId, blockId, startTime, durationMinutes, date, idempotency_key, reason, workspaceId }) => {
      if (!isQuarterHourTime(startTime) || durationMinutes % 15 !== 0) throw new Error("SCHEDULE_MUST_USE_15_MINUTE_GRID");
      const targetId = this.resolveTargetId(workspaceId);
      return result(await batchUpdateTasks(this.env, this.userId(), { operations: [{ type: "upsert_schedule_block", taskId, blockId, startTime, durationMinutes, date, reason }], dryRun: false, commit: true, idempotencyKey: idempotency_key, source: "mcp", summary: "Upserted schedule block", reason, workspaceId: targetId }));
    });

    const batchOperation = z.object({
      type: z.enum(["create_task", "update_task", "split_task", "reschedule_task", "upsert_schedule_block", "set_engagement"]),
      recordId: z.string().optional(), engagement: z.number().int().min(10).max(100).multipleOf(10).optional(),
      taskId: z.string().optional(), blockId: z.string().optional(), title: z.string().optional(), projectId: z.string().nullable().optional(), dueDate: z.string().optional(), date: z.string().optional(), startTime: z.string().optional(), durationMinutes: z.number().optional(), notes: z.string().optional(), patch: z.record(z.string(), z.unknown()).optional(), subtasks: splitRows.optional(), reason: z.string().optional(),
    });
    this.server.registerTool("batch_update_tasks", { description: "Preview or atomically commit audited, undoable changes. For split_task send one operation with taskId and subtasks, dry_run=true, commit=false. Give proposals[0] JSON to the user for drawer review OR after approval commit edited rows with the same key, workspace and expected_revision from preview. No scheduling by split.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { expected_revision: z.number().int().nonnegative().optional(), operations: z.array(batchOperation).min(1).max(30), dry_run: z.boolean(), commit: z.boolean(), idempotency_key: z.string().min(8).max(240), summary: z.string().max(1200).optional(), reason: z.string().max(1200).optional(), workspaceId: workspaceIdParam } }, async ({ operations, expected_revision, dry_run, commit, idempotency_key, summary, reason, workspaceId }) => {
      const targetId = this.resolveTargetId(workspaceId);
      return result(await batchUpdateTasks(this.env, this.userId(), { operations, expectedRevision: expected_revision, dryRun: dry_run, commit, idempotencyKey: idempotency_key, source: "mcp", summary, reason, workspaceId: targetId }));
    });

    this.server.registerTool("get_activity_history", { description: "Return recent audited cloud and MCP change sets.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { limit: z.number().int().min(1).max(100).default(30), workspaceId: workspaceIdParam } }, async ({ limit, workspaceId }) => {
      const target = await this.resolveSpace(workspaceId);
      return result({ ...workspaceMeta(target), entries: await getActivityHistory(this.env, this.userId(), limit, target.workspaceId) });
    });

    this.server.registerTool("undo_change", { description: "Undo an eligible change set if no later workspace revision has superseded it.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { changeSetId: z.string().uuid(), workspaceId: workspaceIdParam } }, async ({ changeSetId, workspaceId }) => {
      const targetId = this.resolveTargetId(workspaceId);
      return result(await undoChange(this.env, this.userId(), changeSetId, targetId));
    });

    this.server.registerTool("confirm_change", { description: "Explicitly approve one pending protected schedule or hard-deadline change. Confirmation fails if the workspace changed after the proposal.", annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, inputSchema: { changeSetId: z.string().uuid(), workspaceId: workspaceIdParam } }, async ({ changeSetId, workspaceId }) => {
      const targetId = this.resolveTargetId(workspaceId);
      return result(await confirmChange(this.env, this.userId(), changeSetId, targetId));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("get_workspace_events", { description: "Read this account's uploaded Obsidian/workspace file changes and bounded excerpts. Omit cursor for a recent baseline, then use next_cursor to read only newer events. This does not access live iCloud files or unuploaded note contents.", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { cursor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(), limit: z.number().int().min(1).max(10).default(5) } }, async ({ cursor, limit }) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "get_workspace_events");
      return result(await getWorkspaceEvents(this.env, this.userId(), cursor, limit));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("ingest_workspace_event", { description: "Ingest an incremental workspace change event. Duplicate dedupe_key values are ignored and only bounded excerpts are accepted.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, inputSchema: { changed_files: z.array(z.union([z.string().max(500), z.object({ path: z.string().max(500), change_type: z.string().max(32).optional(), content_hash: z.string().max(128).optional() })])).max(100), fragments: z.array(z.object({ path: z.string().max(500), excerpt: z.string().max(4000), content_hash: z.string().max(128).optional() })).max(20).optional(), summary: z.string().max(4000), schedule_impact: z.string().max(2000), timestamp: z.string().max(64), dedupe_key: z.string().min(8).max(200) } }, async (payload) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "ingest_workspace_event");
      return result(await ingestWorkspaceEvent(this.env, this.userId(), payload));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("send_notification", { description: "Queue an in-app notification, respecting quiet hours except urgent deadline risk.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { kind: z.enum(["summary", "material_change", "deadline_risk", "weather", "needs_input"]), title: z.string().min(1).max(160), body: z.string().min(1).max(2000), urgency: z.enum(["normal", "urgent"]).default("normal"), idempotency_key: z.string().min(8).max(240) } }, async (payload) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "send_notification");
      return result(await sendNotification(this.env, this.userId(), payload));
    });

    if (this.env.CONNECTIONS_ONLY !== "true") this.server.registerTool("configure_cloud_assistant", { description: "Opt the current account into or out of the 08:30/20:30 Asia/Shanghai cloud assistant and optional email delivery.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, inputSchema: { enabled: z.boolean(), email_enabled: z.boolean().default(false) } }, async ({ enabled, email_enabled }) => {
      assertNotLockedToCustomWorkspace(this.agentProps(), "configure_cloud_assistant");
      return result(await configureCloudAssistant(this.env, this.userId(), enabled, email_enabled));
    });

    this.server.registerTool("delete_task", { description: "Delete a task.", annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, inputSchema: { taskId: z.string(), workspaceId: workspaceIdParam } }, async ({ taskId, workspaceId }) => {
      const { target, profile } = await this.resolveAndReadSpace(workspaceId);
      const tasks = profile.data.tasks || [];
      if (!tasks.some((task: Json) => task.id === taskId)) throw new Error("Task not found");
      const deleted = { ...(profile.data.sync?.deleted || {}), [`tasks:${taskId}`]: now() };
      await saveProfile(this.env, this.userId(), profile, { data: { ...profile.data, tasks: tasks.filter((task: Json) => task.id !== taskId), events: [], sync: { deleted } } }, target.workspaceId);
      return result({ ...workspaceMeta(target), deleted: taskId });
    });
  }
}

const mcpHandler = NavoPathMCP.serve("/mcp", { binding: "MCP_OBJECT", transport: "streamable-http" });

function oauthProtectedMcp(request: Request, env: Env, ctx: ExecutionContext) {
  const oauthHandler = withOAuthProtectedResource(
    {
      resourceServer: (req) => new URL(req.url).origin + "/mcp",
      authorizationServer: fromSupabaseUrl(env.SUPABASE_URL),
    },
    withSupabase({
      auth: "user",
      env: {
        url: env.SUPABASE_URL,
        publishableKeys: { default: env.SUPABASE_PUBLISHABLE_KEY },
      },
    }, async (oauthRequest, { userClaims }) => {
      if (!userClaims?.id) return new Response("Unauthorized", { status: 401 });
      if (!await admit(env,userClaims.id,"mcp")) return limited();
      // Existing tools use the NavoPath profile and sync bridge service path.
      // The user ID comes only from the verified Supabase JWT, never tool input.
      const props: AgentProps = { userId: userClaims.id, scopeMode: "all", boundWorkspaceId: null };
      (ctx as ExecutionContext & { props?: AgentProps }).props = props;
      return mcpHandler.fetch(oauthRequest, withMcpPropsNamespace(env, props, request.method), ctx);
    }),
  );
  return oauthHandler(request, env).then((response) => {
    if (response.status !== 401) return response;
    const headers = new Headers(response.headers);
    const currentChallenge = headers.get("www-authenticate") || "Bearer";
    const metadataUrl = new URL(oauthProtectedResourcePath, new URL(request.url).origin).toString();
    const challenge = currentChallenge.includes("resource_metadata=")
      ? currentChallenge.replace(/resource_metadata="[^"]+"/, `resource_metadata="${metadataUrl}"`)
      : `Bearer resource_metadata="${metadataUrl}"`;
    headers.set("www-authenticate", challenge);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
}

function protectedResourceMetadata(request: Request, env: Env) {
  const headers = new Headers({
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
    "access-control-expose-headers": "WWW-Authenticate",
    "cache-control": "public, max-age=300",
  });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "GET") {
    headers.set("allow", "GET, OPTIONS");
    return new Response("Method not allowed", { status: 405, headers });
  }
  const useScopedIssuer = Boolean(env.OAUTH_ISSUER) || env.CONNECTIONS_ONLY === "true";
  const authServer = useScopedIssuer
    ? (env.OAUTH_ISSUER || "https://mcp-beta.navopath.com/mcp-connect")
    : fromSupabaseUrl(env.SUPABASE_URL);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({
    resource: new URL(request.url).origin + "/mcp",
    authorization_servers: [authServer],
    ...(useScopedIssuer ? { scopes_supported: ["planner:tasks-schedule"] } : {}),
    bearer_methods_supported: ["header"],
  }), { headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/super-productivity/")) return superProductivitySyncApi(request, env, ctx);
    if (url.pathname === "/") return new Response(JSON.stringify({ name: env.MCP_SERVER_NAME, endpoint: "/mcp", transport: "streamable-http", version: "2.0.0" }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    if (url.pathname === oauthProtectedResourcePath) return protectedResourceMetadata(request, env);
    if (url.pathname === "/caldav" || url.pathname.startsWith("/caldav/")) {
      if (url.protocol !== "https:") return Response.redirect("https://navopath.com" + url.pathname, 308);
      return handleCalDav(request, {
        async authenticate(username, password) {
          const digest = await sha256(password);
          const lookup = await db(env, "navopath_caldav_credentials?select=user_id,timezone&user_id=eq." + username + "&password_hash=eq." + digest);
          if (!lookup.ok) throw new Error("Calendar authentication unavailable");
          const [row] = await lookup.json() as { user_id: string; timezone: string }[];
          return row ? { userId: row.user_id, timezone: row.timezone } : null;
        },
        load: (userId) => getProfile(env, userId, null, { waitUntil: (promise) => ctx.waitUntil(promise) }),
        async save(userId, profile, data) {
          try {
            await saveProfile(env, userId, profile, { data });
            return true;
          } catch (error) {
            if (error instanceof ProfileConflictError) return false;
            throw error;
          }
        },
      });
    }
    if (url.pathname === "/api/task-split") return splitReviewApi(request, env);
    if (url.pathname === "/api/transcribe") return handleTranscribeRequest(request, env);
    if (url.pathname === "/calendar/history-link") return calendarHistoryLinkApi(request, env);
    const calendarMatch = url.pathname.match(/^\/calendar\/(nvc_[a-f0-9]{64})(-history)?\.ics$/);
    const historyMatch = url.pathname.match(/^\/calendar\/(nvh_[0-9a-f-]{36}_[0-9a-f]{64})-history\.ics$/);
    if (calendarMatch || historyMatch) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
      const userId = historyMatch ? await authenticateCalendarHistoryToken(historyMatch[1], env, ctx) : await authenticateCalendarToken(calendarMatch![1], env, ctx);
      if (!userId) return new Response("Calendar subscription not found", { status: 404, headers: { "cache-control": "no-store" } });
      const meta = await loadProfileMeta((path, init) => db(env, path, init), userId);
      const history = Boolean(historyMatch || calendarMatch?.[2]);
      const etag = `W/"navopath-calendar-${history ? "history-" : ""}${meta.revision}"`;
      const headers = {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": history ? "inline; filename=navopath-history.ics" : "inline; filename=navopath.ics",
        "cache-control": "private, max-age=300, no-transform",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
        etag,
      };
      if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
      if (request.method === "HEAD") return new Response(null, { status: 200, headers });
      const profile = await getProfile(env, userId, null, { knownMeta: meta, waitUntil: (promise) => ctx.waitUntil(promise) });
      return new Response(history ? buildSuperProductivityHistoryFeed(profile.data) : buildCalendarFeed(profile.data), { headers });
    }
    if (url.pathname === "/api/workspace-events") {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
      const contentLength = Number(request.headers.get("content-length") || 0);
      if (contentLength > 64_000) return new Response(JSON.stringify({ error: "Payload too large" }), { status: 413, headers: { "content-type": "application/json" } });
      const auth = await authenticate(request, env);
      if (auth === tokenLookupUnavailable) return tokenLookupUnavailableResponse();
      if (!auth) return new Response(JSON.stringify({ error: "Invalid or revoked bearer token" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      if (auth.scopeMode === "workspace") {
        return new Response(JSON.stringify({ error: "WORKSPACE_SCOPE_FORBIDDEN: This endpoint currently supports the default workspace only." }), { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > 64_000) return new Response(JSON.stringify({ error: "Payload too large" }), { status: 413, headers: { "content-type": "application/json" } });
      if (!await verifyWebhookSignature(request.headers.get("x-navopath-timestamp") || "", request.headers.get("x-navopath-signature") || "", rawBody, auth.token)) return new Response(JSON.stringify({ error: "Invalid or stale webhook signature" }), { status: 401, headers: { "content-type": "application/json" } });
      try {
        return new Response(JSON.stringify(await ingestWorkspaceEvent(env, auth.userId, JSON.parse(rawBody))), { status: 202, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Invalid workspace event" }), { status: 400, headers: { "content-type": "application/json" } });
      }
    }
    if (url.pathname === "/api/notifications") {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
      const auth = await authenticate(request, env);
      if (auth === tokenLookupUnavailable) return tokenLookupUnavailableResponse();
      if (!auth) return new Response(JSON.stringify({ error: "Invalid or revoked bearer token" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      if (auth.scopeMode === "workspace") {
        return new Response(JSON.stringify({ error: "WORKSPACE_SCOPE_FORBIDDEN: This endpoint currently supports the default workspace only." }), { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
      const response = await db(env, `navopath_notifications?select=id,kind,title,body,urgency,status,deliver_after,sent_at,read_at,metadata,created_at&user_id=eq.${auth.userId}&deliver_after=lte.${encodeURIComponent(now())}&order=created_at.desc&limit=50`);
      return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/sync/snapshot" || url.pathname === "/api/sync/status") {
      const syncSnapshot = url.pathname.endsWith("/snapshot");
      if (syncSnapshot ? !["GET", "POST"].includes(request.method) : request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }
      const auth = await authenticate(request, env);
      if (auth === tokenLookupUnavailable) return tokenLookupUnavailableResponse();
      if (!auth) return new Response(JSON.stringify({ error: "Invalid or revoked bearer token" }), { status: 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      if (auth.scopeMode === "workspace") {
        return new Response(JSON.stringify({ error: "Sync bridge currently supports the default workspace only. Use an all-workspaces or default-workspace token." }), { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
      try {
        if (request.method === "GET") {
          const knownRevision = parseKnownRevision(url.searchParams.get("knownRevision"));
          if (knownRevision !== null) {
            const check = await checkSyncBridgeRevision((path, init) => db(env, path, init), auth.userId, knownRevision);
            if (check.unchanged) {
              return new Response(JSON.stringify(check), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
            }
          }
          const profile = await getProfile(env, auth.userId);
          if (!cloudDriveSyncAllowed(profile.settings)) throw new Error("SYNC_BRIDGE_DISABLED");
          return new Response(JSON.stringify(snapshot(profile, auth.userId)), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
        }
        const maxBytes = syncSnapshot ? 20 * 1024 * 1024 : 4_096;
        if (Number(request.headers.get("content-length") || 0) > maxBytes) return new Response(JSON.stringify({ error: "Payload too large" }), { status: 413, headers: { "content-type": "application/json" } });
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > maxBytes) return new Response(JSON.stringify({ error: "Payload too large" }), { status: 413, headers: { "content-type": "application/json" } });
        const input = JSON.parse(raw);
        const output = syncSnapshot
          ? await mergeSyncSnapshot(env, auth.userId, input)
          : await reportSyncBridgeStatus(env, auth.userId, input);
        return new Response(JSON.stringify(output), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Sync failed";
        const status = message === "SYNC_BRIDGE_DISABLED" ? 403 : /revision|concurrent|changed/i.test(message) ? 409 : 400;
        return new Response(JSON.stringify({ error: message }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
    }
    if (url.pathname === "/mcp/oauth-protected-resource") return oauthProtectedMcp(request, env, ctx);
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (bearer.startsWith("nvp_")) {
      if (!/^nvp_[a-f0-9]{64}$/.test(bearer)) {
        return new Response(JSON.stringify({ error: "Invalid NavoPath device token format. Expected nvp_ followed by 64 hexadecimal characters." }), {
          status: 401,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
      const auth = await authenticate(request, env);
      if (auth === tokenLookupUnavailable) return tokenLookupUnavailableResponse();
      if (auth) {
        if (!await admit(env,auth.userId,"mcp")) return limited();
        const props: AgentProps = { userId: auth.userId, scopeMode: auth.scopeMode, boundWorkspaceId: auth.boundWorkspaceId };
        (ctx as ExecutionContext & { props?: AgentProps }).props = props;
        return mcpHandler.fetch(request, withMcpPropsNamespace(env, props, request.method), ctx);
      }
      return new Response(JSON.stringify({ error: "Invalid or revoked NavoPath device token." }), {
        status: 401,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    // Missing or non-NavoPath credentials receive Supabase's user JWT
    // verification and the standard Protected Resource challenge.
    return oauthProtectedMcp(request, env, ctx);
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(reportSupabaseQuota(env).catch(()=>null).then(()=>sendResourceAlerts(env)));
    ctx.waitUntil(processNotificationTicks(env).then((count) => console.log("Processed NavoPath notification ticks", { count })));
  },
  async queue(batch: MessageBatch<AssistantMessage>, env: Env) {
    for (const message of batch.messages) {
      try {
        await processAssistantMessage(env, message.body);
        message.ack();
      } catch (error) {
        console.error("Cloud assistant job failed", { trigger: message.body.trigger, error: error instanceof Error ? error.message : "unknown" });
        if (isNonRetryableAssistantError(error)) {
          // Auth failures repeat identically; drop instead of dead-lettering.
          message.ack();
        } else {
          message.retry({ delaySeconds: 60 });
        }
      }
    }
  },
};
