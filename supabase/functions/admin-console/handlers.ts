import type { AdminActor } from "./auth.ts";
import { quotaWeek } from "../ai-assistant/quota.ts";
import { isForbiddenExtensionAddress, validateExtensionUrl } from "../extension-download/download.ts";

type Row = Record<string, unknown>;
type Query = { table: string; fields: string; order: string; offset: number; limit: number; filters?: Record<string, string> };
export type AdminDeps = {
  now?: () => Date;
  defaultLimit: number;
  mcpEndpoint: string;
  list: (query: Query) => Promise<{ rows: Row[]; total: number }>;
  resources?: (params: Row) => Promise<Row>;
  overview: (week: string, limit: number) => Promise<Row>;
  users: (params: Row) => Promise<Row[]>;
  write: (params: Row) => Promise<void>;
  resolve: (host: string) => Promise<string[]>;
  request: (url: URL, address: string, token: string, body: string, signal: AbortSignal, readJson: boolean) => Promise<{ status: number; json?: unknown }>;
};

export class AdminError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new AdminError(400, "Invalid parameters");
}
function str(value: unknown, max: number, optional = false) {
  if (optional && value === undefined) return "";
  check(typeof value === "string" && value.length <= max && (optional || value.trim()));
  return value;
}
function uuid(value: unknown) {
  const id = str(value, 36);
  check(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id));
  return id;
}
function object(value: unknown): Row {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function integer(value: unknown, min: number, max: number) {
  check(typeof value === "number" && Number.isInteger(value) && value >= min && value <= max);
  return value;
}
function expiry(value: unknown) {
  if (value == null) return null;
  const iso = str(value, 40);
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(iso)
    && Number.isFinite(Date.parse(iso)) && new Date(iso.slice(0, 10)).toISOString().startsWith(iso.slice(0, 10)));
  return new Date(iso).toISOString();
}
function project(row: Row, fields: string) {
  return Object.fromEntries(fields.split(",").map(field => {
    const key = field.split(":")[0];
    return [key, row[key]];
  }));
}

const keyPattern = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const diagnostics = [
  ["tokens", "navopath_mcp_tokens", "id,user_id,name,token_prefix,created_at,last_used_at,revoked_at", "created_at"],
  ["jobs", "navopath_assistant_jobs", "id,user_id,trigger,status,model_called,started_at,finished_at", "started_at"],
  ["events", "navopath_workspace_events", "id,user_id,status,created_at,processing_started_at,processed_at", "created_at"],
  ["runs", "navopath_agent_runs", "id,user_id,trigger,status,created_at,updated_at", "created_at"],
  ["calendars", "navopath_calendar_sources", "id,user_id,name,display_url,enabled,sync_status,last_synced_at,next_sync_at,updated_at", "updated_at"],
  ["bridges", "navopath_sync_bridge_status", "user_id,device_id,device_name,status,last_success_at,last_seen_at", "last_seen_at"],
  ["spSync", "navopath_sp_sync_state", "user_id,status:state->>status,revision,updated_at", "updated_at"],
];

export const probeByteLimit = 16 * 1024;

// Stop at the first SSE data line. A stream may stay open after the reply.
export async function readProbeBody(status: number, contentType: string, body: AsyncIterable<Uint8Array>) {
  const media = contentType.split(";")[0].trim().toLowerCase();
  const stream = media === "text/event-stream";
  if (!stream && !/^application\/(?:[\w.+-]+\+)?json$/.test(media)) return { status };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for await (const chunk of body) {
      size += chunk.length;
      if (size > probeByteLimit) return { status };
      text += decoder.decode(chunk, { stream: true });
      if (!stream) continue;
      const lines = text.split(/\r\n?|\n/);
      text = lines.pop() ?? "";
      const first = lines.find(line => line.startsWith("data:"));
      if (first) return { status, json: JSON.parse(first.slice(5)) };
    }
    text += decoder.decode();
    if (stream && !text.startsWith("data:")) return { status };
    return { status, json: JSON.parse(stream ? text.slice(5) : text) };
  } catch {
    return { status };
  }
}

function probeSummary(mode: string, json: unknown, token: string): Row {
  const safe = (s: unknown): s is string => typeof s === "string" && !!s && s.length <= 2048
    && (!token || !s.includes(token)) && !/bearer\s/i.test(s);
  const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
  const root = record(json);
  const result = record(root.result);
  if (mode === "metadata" && safe(root.resource)) {
    return { resource: root.resource, authorizationServers: Array.isArray(root.authorization_servers)
      ? root.authorization_servers.filter(safe) : [] };
  }
  if (mode === "initialize" && safe(result.protocolVersion)) {
    const info = record(result.serverInfo);
    return { protocolVersion: result.protocolVersion,
      serverInfo: { name: safe(info.name) ? info.name : "", version: safe(info.version) ? info.version : "" } };
  }
  if (mode === "tools_list" && Array.isArray(result.tools)) {
    const toolNames = result.tools.map(tool => record(tool).name).filter(safe);
    return { toolCount: toolNames.length, toolNames };
  }
  return {};
}

async function probe(body: Row, deps: AdminDeps) {
  const mode = body.mode ?? "metadata";
  check(mode === "metadata" || mode === "initialize" || mode === "tools_list");
  const token = str(body.bearerToken, 8192, true);
  check(/^[A-Za-z0-9._~+/-]*=*$/.test(token));
  let url: URL;
  try {
    url = validateExtensionUrl(str(body.endpoint ?? deps.mcpEndpoint, 2048));
    check(url.hostname.split(".").every(label => /^[a-z0-9-]{1,63}$/i.test(label)));
  } catch {
    throw new AdminError(400, "Public HTTPS endpoint required");
  }
  if (mode === "metadata") url = new URL("/.well-known/oauth-protected-resource", url);
  const payload = mode === "metadata" ? "" : JSON.stringify({
    jsonrpc: "2.0", id: 1, method: mode === "initialize" ? "initialize" : "tools/list",
    params: mode === "initialize" ? {
      protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "navopath-admin", version: "1" },
    } : {},
  });
  const start = performance.now();
  const signal = AbortSignal.timeout(8000);
  const timeout = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error()), { once: true });
  });
  try {
    const addresses = await Promise.race([deps.resolve(url.hostname), timeout]);
    check(addresses.length && !addresses.some(ip => isForbiddenExtensionAddress(ip)
      || /^(?:198\.51\.100\.|203\.0\.113\.|2001:(?:0{0,4}|0?db8):|3fff:)/i.test(ip)));
    // Never forward a token on discovery or relay upstream headers, body or errors.
    const configured = new URL(deps.mcpEndpoint);
    const trusted = url.origin === configured.origin &&
      (url.pathname === configured.pathname || url.pathname === "/.well-known/oauth-protected-resource");
    const { status, json } = await Promise.race([
      deps.request(url, addresses[0], payload ? token : "", payload, signal, trusted), timeout,
    ]);
    const ok = status >= 200 && status < 300;
    const summary = trusted && ok ? probeSummary(mode, json, token) : {};
    return { status, ok, latencyMs: Math.round(performance.now() - start), ...summary };
  } catch (error) {
    if (error instanceof AdminError && error.status === 400) throw new AdminError(400, "Blocked destination");
    throw new AdminError(signal.aborted ? 504 : 502, "Probe failed");
  }
}

export async function handleAdminAction(actor: AdminActor, body: Row, deps: AdminDeps): Promise<Row> {
  const action = str(body.action, 120);
  const elevated = actor.role === "owner" || actor.role === "admin";
  if (!elevated && actor.role !== "reviewer") throw new AdminError(403, "Forbidden");
  function requireAdmin() {
    if (!elevated) throw new AdminError(403, "Forbidden");
  }
  const week = quotaWeek(deps.now?.());
  const page = integer(body.page ?? 1, 1, 2147483647);
  const limit = integer(body.perPage ?? 25, 1, 50);
  async function list(table: string, fields: string, order: string, filters?: Record<string, string>) {
    const result = await deps.list({ table, fields, order, filters, offset: (page - 1) * limit, limit });
    return { total: result.total, rows: result.rows.map(row => project(row, fields)) };
  }
  async function write(type: string, id: string, values: Row, audit: Row = {}) {
    await deps.write({ p_actor: actor.userId, p_email: actor.email, p_action: action, p_type: type,
      p_id: id, p_values: values, p_audit: audit });
    return { ok: true, id };
  }

  switch (action) {
    case "session.me":
      return { actor, env: { mcpEndpoint: deps.mcpEndpoint, defaultLimit: deps.defaultLimit, ...week } };
    case "resources.overview":
    case "resources.limit": {
      requireAdmin();
      if (!deps.resources) throw new AdminError(503, "Meter unavailable");
      if (action === "resources.overview") return deps.resources({p_action:"overview"});
      const subject = body.subject === "global" || body.subject === "default" ? body.subject : uuid(body.subject);
      return deps.resources({p_action:"limit",p_actor:actor.userId,p_subject:subject,p_rpm:integer(body.rpm,1,100000)});
    }
    case "overview.summary":
      return { ...week, ...await deps.overview(week.weekStart, deps.defaultLimit) };
    case "users.list": {
      const rows = await deps.users({ p_search: str(body.search, 320, true).trim(), p_page: page,
        p_per_page: limit, p_week: week.weekStart, p_default_limit: deps.defaultLimit });
      return { ...week, page, perPage: limit, total: rows[0]?.total ?? 0,
        users: rows.map(row => project(row, "user_id,email,created_at,last_sign_in_at,used,effective_limit,weekly_limit,expires_at,reason")) };
    }
    case "users.set_ai_quota_override": {
      requireAdmin();
      const weekly_limit = body.weeklyLimit === null ? null : integer(body.weeklyLimit, 0, 10000);
      const expires_at = expiry(body.expiresAt);
      return write("user", uuid(body.userId), { weekly_limit, expires_at, reason: str(body.reason, 500, true) },
        { weekly_limit, expires_at });
    }
    case "users.reset_ai_usage":
      requireAdmin();
      return write("user", uuid(body.userId), { week_start: week.weekStart }, { week_start: week.weekStart });
    case "extensions.list_submissions": {
      const status = str(body.status, 16, true);
      check(["", "pending", "approved", "rejected", "published", "archived"].includes(status));
      return list("navopath_extension_submissions",
        "id,extension_id,kind,name,version,api_version,author,submitter_user_id,package_url,sha256,manifest,validation_report,status,review_note,reviewed_by,reviewed_at,created_at,updated_at",
        "created_at", status ? { status } : undefined);
    }
    case "extensions.create_submission": {
      const extension_id = str(body.extensionId, 80);
      const version = str(body.version, 200);
      const sha256 = str(body.sha256, 64);
      const package_url = str(body.packageUrl, 2000, true);
      check(keyPattern.test(extension_id) && /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version));
      check(/^[a-f0-9]{64}$/.test(sha256) && (body.kind === "plugin" || body.kind === "theme"));
      if (package_url) {
        try { validateExtensionUrl(package_url); }
        catch { throw new AdminError(400, "Public HTTPS package URL required"); }
      }
      return write("submission", crypto.randomUUID(), { extension_id, version, sha256, package_url,
        kind: body.kind, name: str(body.name, 200), author: str(body.author, 200),
        api_version: integer(body.apiVersion, 1, 2), manifest: object(body.manifest),
        validation_report: object(body.validationReport ?? {}) }, { extension_id, version, sha256 });
    }
    case "extensions.review_submission": {
      const status = str(body.status, 16);
      check(["pending", "approved", "rejected", "published", "archived"].includes(status));
      if (status !== "approved" && status !== "rejected") requireAdmin();
      return write("submission", uuid(body.submissionId), { status, actor_role: actor.role, review_note: str(body.reviewNote, 2000, true) }, { status });
    }
    case "diagnostics.mcp_and_cloud": {
      const filters = body.userId === undefined ? undefined : { user_id: uuid(body.userId) };
      return Object.fromEntries(await Promise.all(diagnostics.map(async ([key, table, fields, order]) => {
        try {
          return [key, await list(table, fields, order, filters)];
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          const optional = key === "jobs" || key === "events" || key === "bridges";
          if (!optional || (code !== "PGRST205" && code !== "42P01")) throw error;
          return [key, { rows: [], total: 0, unavailable: true, reason: "missing_table" }];
        }
      })));
    }
    case "diagnostics.revoke_mcp_token":
      requireAdmin();
      return write("mcp_token", uuid(body.tokenId), {});
    case "diagnostics.retry_workspace_event":
      requireAdmin();
      return write("workspace_event", uuid(body.eventId), {});
    case "ops.get_config":
      return list("navopath_platform_config", "key,category,value,description,updated_by,updated_at", "updated_at");
    case "ops.upsert_config": {
      requireAdmin();
      const key = str(body.key, 80);
      const category = str(body.category, 32);
      check(keyPattern.test(key) && ["feature_flag", "announcement", "release", "ai_quota"].includes(category));
      const value = object(body.value);
      check(new TextEncoder().encode(JSON.stringify(value)).length <= 32768);
      if (key === "ai_managed_weekly_limit") {
        check(category === "ai_quota");
        integer(value.limit, 0, 10000);
      }
      return write("config", key, { category, value, description: str(body.description, 500, true) },
        key === "ai_managed_weekly_limit" ? { category, limit: value.limit } : { category });
    }
    case "ops.list_audit_logs":
      return list("navopath_admin_audit_logs", "id,actor_user_id,actor_email,action,target_type,target_id,payload,created_at", "created_at");
    case "devtools.probe_mcp":
      return probe(body, deps);
    default:
      throw new AdminError(400, "Unknown action");
  }
}
