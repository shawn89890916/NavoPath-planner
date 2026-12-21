import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  AuthorizationError,
  OAuthAuthorizationServer,
  OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider";
import { z } from "zod";

const SUPABASE_URL = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const SUPABASE_AUTH_URL = `${SUPABASE_URL}/auth/v1`;
const USER_PREFIX = "qbfqiruwgyaxbzdyshdf_";
const CANONICAL_ISSUER = "https://mcp-beta.navopath.com/mcp-connect";
const CANONICAL_RESOURCE = "https://connect.navopath.com/mcp";
const CHATGPT_CLIENT_ID = "https://chatgpt.com/oauth/client.json";
const PLANNER_SCOPE = "planner:tasks-schedule";
const COMPATIBLE_SCOPES = new Set([PLANNER_SCOPE, "openid", "email", "profile", "offline_access"]);
const DISALLOWED_REDIRECT_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "blob:", "file:"]);

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SafeId = z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/);
const Title = z.string().trim().min(1).max(300);
const Notes = z.string().max(10_000);
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9._:-]{8,220}$/);
const QuarterHourTime = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/);

export const PlannerOperationSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("list_tasks"),
    completed: z.boolean().optional(),
    projectId: SafeId.optional(),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).max(5000).default(0),
  }),
  z.strictObject({
    type: z.literal("list_calendar"),
    from: IsoDate,
    to: IsoDate,
    limit: z.number().int().min(1).max(200).default(100),
  }),
  z.strictObject({
    type: z.literal("get_task"),
    taskId: SafeId,
  }),
  z.strictObject({
    type: z.literal("list_projects"),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  z.strictObject({
    type: z.literal("create_project"),
    title: z.string().trim().min(1).max(200),
    notes: z.string().max(5000).optional(),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("create_task"),
    title: Title,
    projectId: SafeId.optional(),
    dueDate: IsoDate.optional(),
    date: IsoDate.optional(),
    startTime: QuarterHourTime.optional(),
    durationMinutes: z.number().int().min(15).max(1440).multipleOf(15).optional(),
    notes: Notes.optional(),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("update_task"),
    taskId: SafeId,
    patch: z.strictObject({
      title: Title.optional(),
      dueDate: IsoDate.optional(),
      completed: z.boolean().optional(),
      notes: Notes.optional(),
      projectId: SafeId.nullable().optional(),
    }).refine((value) => Object.keys(value).length > 0),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("reschedule_task"),
    taskId: SafeId,
    date: IsoDate,
    startTime: QuarterHourTime,
    durationMinutes: z.number().int().min(15).max(1440).multipleOf(15),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("delete_task"),
    taskId: SafeId,
    idempotencyKey: IdempotencyKey,
  }),
]);

type PlannerTaskService = {
  execute(grant: unknown, operation: unknown, mode: "fresh" | "reconcile"): Promise<unknown>;
};

export interface Env {
  OAUTH_KV: KVNamespace;
  RECEIPTS: DurableObjectNamespace;
  MCP_TASK_SERVICE?: PlannerTaskService;
  LIMIT?: { limit(input: { key: string }): Promise<{ success: boolean }> };
  CANONICAL_TASKS?: string;
  PUBLIC_SELF_SERVICE?: string;
  ISSUER: string;
  RESOURCE: string;
  MODE?: string;
  SUPABASE_PUBLISHABLE_KEY: string;
}

type TokenFamily = {
  access: string;
  refresh: string;
  expires: number;
  pending?: string;
  revoked?: boolean;
};

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version",
  "Access-Control-Expose-Headers": "WWW-Authenticate, MCP-Session-Id",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function textResponse(body: string, status: number, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      ...CORS_HEADERS,
      ...extra,
    },
  });
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonicalJson((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function tokenFamilyPrefix(token: string): string | null {
  const parts = token.split(":");
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]{1,200}$/.test(part))) {
    return null;
  }
  return parts.slice(0, 2).join(":");
}

function normalizeResource(raw: string | null, expected: string): string | null {
  if (!raw) return expected;
  const trimmed = raw.endsWith("/") ? raw.slice(0, -1) : raw;
  const canonical = expected.endsWith("/") ? expected.slice(0, -1) : expected;
  return trimmed === canonical ? expected : null;
}

function normalizeScopeParam(raw: string | null): string | null {
  if (!raw || !raw.trim()) return PLANNER_SCOPE;
  const requested = raw.trim().split(/\s+/).filter(Boolean);
  if (!requested.length) return PLANNER_SCOPE;
  if (requested.every((scope) => COMPATIBLE_SCOPES.has(scope))) return PLANNER_SCOPE;
  return null;
}

function redirectSummary(redirectUri: string): { host: string; display: string; prefix: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return null;
  }
  if (DISALLOWED_REDIRECT_SCHEMES.has(parsed.protocol) || parsed.username || parsed.password) {
    return null;
  }
  if (parsed.protocol === "https:" || parsed.protocol === "http:") {
    return {
      host: parsed.host,
      display: parsed.host,
      prefix: parsed.origin + parsed.pathname,
    };
  }
  return {
    host: parsed.host || parsed.protocol.slice(0, -1),
    display: `${parsed.protocol}//${parsed.host}${parsed.pathname}`,
    prefix: `${parsed.protocol}//${parsed.host}${parsed.pathname}`,
  };
}

function clientDisplayName(clientInfo: { clientName?: string; clientId: string } | null, clientId: string): string {
  if (clientInfo?.clientName?.trim()) return clientInfo.clientName.trim().slice(0, 120);
  if (clientId === CHATGPT_CLIENT_ID) return "ChatGPT";
  try {
    const parsed = new URL(clientId);
    if (parsed.hostname) return parsed.hostname;
  } catch {
    // Non-URL client IDs (DCR)
  }
  return "MCP 应用";
}

function extractClientIdFromTokenRequest(request: Request, form: FormData): string | null {
  const formIds = form.getAll("client_id").filter((value): value is string => typeof value === "string");
  if (formIds.length > 1) return null;
  const authHeader = request.headers.get("authorization");
  if (authHeader) {
    const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authHeader.trim());
    if (!match) return null;
    try {
      const decoded = atob(match[1]);
      const colon = decoded.indexOf(":");
      if (colon <= 0) return null;
      const basicId = decodeURIComponent(decoded.slice(0, colon));
      if (formIds.length === 1 && formIds[0] !== basicId) return null;
      return basicId;
    } catch {
      return null;
    }
  }
  return formIds[0] || null;
}

export async function defaultVerifyUser(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get("authorization");
  if (!env.SUPABASE_PUBLISHABLE_KEY || !auth || auth.length > 16_384 || !/^Bearer [A-Za-z0-9_.-]+$/.test(auth)) {
    return null;
  }
  const response = await fetch(`${SUPABASE_AUTH_URL}/user`, {
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: auth,
      Accept: "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(7_000),
  });
  if (response.status !== 200) return null;
  const user = await response.json() as { id?: unknown; is_anonymous?: unknown; role?: unknown };
  if (
    typeof user.id !== "string"
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(user.id)
    || user.is_anonymous === true
  ) {
    return null;
  }
  return `${USER_PREFIX}${user.id}`;
}

export class Receipt {
  private readonly state: DurableObjectState;
  private readonly env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (request.method !== "POST") return new Response(null, { status: 404 });

    if (pathname === "/planner-call") {
      if (!this.env.MCP_TASK_SERVICE || this.env.CANONICAL_TASKS !== "enabled") {
        return new Response(null, { status: 503 });
      }
      const service = this.env.MCP_TASK_SERVICE;
      const body = await request.json() as {
        grant: { expiresAt: number };
        family: string;
        generation: string;
        accessDigest: string;
        operation: unknown;
      };
      return this.state.blockConcurrencyWhile(async () => {
        try {
          const op = PlannerOperationSchema.parse(body.operation);
          const active = await this.state.storage.get<{ family: string; until: number }>("public_active");
          const generation = await this.state.storage.get<string>("public_generation");
          if (
            !active
            || active.until <= Date.now()
            || active.family !== body.family
            || generation !== body.generation
            || body.grant.expiresAt <= Math.floor(Date.now() / 1000)
          ) {
            return new Response(null, { status: 403 });
          }
          const checkFamily = async () => {
            if (!/^[a-f0-9]{64}$/.test(body.family) || !/^[a-f0-9]{64}$/.test(body.accessDigest)) return false;
            const res = await this.env.RECEIPTS.get(this.env.RECEIPTS.idFromName(body.family)).fetch("https://private/family", {
              method: "POST",
              body: JSON.stringify({ op: "check", presented: body.accessDigest }),
            });
            return res.ok;
          };
          if (!await checkFamily()) return new Response(null, { status: 403 });

          if (!("idempotencyKey" in op)) {
            const output = await service.execute(body.grant, op, "fresh");
            return Response.json(output, { headers: { "Cache-Control": "no-store" } });
          }
          const reqKey = "planner-request:" + await sha256Hex(op.idempotencyKey);
          const reqHash = await sha256Hex(JSON.stringify(canonicalJson(op)));
          const isFresh = await this.state.storage.transaction(async (tx) => {
            const existing = await tx.get<string>(reqKey);
            if (existing && existing !== reqHash) throw new Error("Request already used");
            if (existing) return false;
            await tx.put(reqKey, reqHash);
            return true;
          });
          const output = await service.execute(body.grant, op, isFresh ? "fresh" : "reconcile");
          return Response.json(output, { headers: { "Cache-Control": "no-store" } });
        } catch {
          return new Response(null, { status: 409 });
        }
      });
    }

    if (pathname === "/family") {
      const msg = await request.json() as {
        op: string;
        operation?: string;
        presented?: string;
        prior?: string;
        access?: string;
        refresh?: string;
      };
      const ok = await this.state.storage.transaction(async (tx) => {
        const family = await tx.get<TokenFamily>("family");
        if (msg.op === "start" && !family && msg.access && msg.refresh) {
          const expires = Date.now() + 14 * 86_400_000;
          await tx.put("family", { access: msg.access, refresh: msg.refresh, expires });
          await tx.setAlarm(expires + 60_000);
          return true;
        }
        if (!family || family.revoked || family.expires < Date.now()) return false;
        if (msg.op === "health") return true;
        if (msg.op === "claim" && msg.presented && msg.operation) {
          if (await tx.get(`spent:${msg.presented}`) || (msg.presented === family.refresh && family.pending)) {
            await tx.put("family", { ...family, revoked: true });
            return false;
          }
          if (msg.presented !== family.refresh) return false;
          await tx.put("family", { ...family, pending: msg.operation });
          return true;
        }
        if (msg.op === "abort" && msg.operation && family.pending === msg.operation) {
          const { pending: _unused, ...rest } = family;
          await tx.put("family", rest);
          return true;
        }
        if (msg.op === "rotate" && msg.operation && family.pending === msg.operation && msg.prior === family.refresh && msg.access && msg.refresh) {
          await tx.put(`spent:${msg.prior}`, true);
          const { pending: _unused, ...rest } = family;
          await tx.put("family", { ...rest, access: msg.access, refresh: msg.refresh });
          return true;
        }
        if (msg.op === "check") return msg.presented === family.access;
        if (msg.op === "replay" && msg.presented) {
          if (await tx.get(`spent:${msg.presented}`)) {
            await tx.put("family", { ...family, revoked: true });
            return true;
          }
          return false;
        }
        if (msg.op === "revoke" && msg.presented && (msg.presented === family.refresh || msg.presented === family.access || await tx.get(`spent:${msg.presented}`))) {
          await tx.put("family", { ...family, revoked: true });
          return true;
        }
        return false;
      });
      return new Response(null, { status: ok ? 204 : 409 });
    }

    if (pathname === "/clients") {
      const msg = await request.json() as { op: "list" | "add" | "clear"; clientId?: string; name?: string };
      const clients = await this.state.storage.transaction(async (tx) => {
        const list = (await tx.get<Array<{ clientId: string; name: string }>>("clients")) || [];
        if (msg.op === "list") return list;
        if (msg.op === "clear") {
          await tx.delete("clients");
          return list;
        }
        if (msg.clientId) {
          const next = list.filter((item) => item.clientId !== msg.clientId);
          next.push({ clientId: msg.clientId, name: msg.name || msg.clientId });
          await tx.put("clients", next.slice(-50));
          return next.slice(-50);
        }
        return list;
      });
      return Response.json(clients, { headers: { "Cache-Control": "no-store" } });
    }

    if (["/generation", "/disconnect", "/status", "/activate", "/deactivate"].includes(pathname)) {
      const payload = pathname === "/activate" || pathname === "/deactivate"
        ? await request.json() as { generation?: string; family?: string; replace?: boolean }
        : null;
      const value = await this.state.storage.transaction(async (tx) => {
        let generation = await tx.get<string>("public_generation");
        const active = await tx.get<{ family: string; until: number }>("public_active");
        if (pathname === "/status") {
          return generation && active && active.until > Date.now() ? active.family : "";
        }
        if (pathname === "/activate") {
          if (!generation || payload?.generation !== generation || !payload.family || (!payload.replace && active?.family !== payload.family)) {
            return false;
          }
          await tx.put("public_active", { family: payload.family, until: Date.now() + 7 * 86_400_000 });
          return true;
        }
        if (pathname === "/deactivate") {
          if (active?.family !== payload?.family) return false;
          await tx.delete("public_active");
          return true;
        }
        if (!generation || pathname === "/disconnect") {
          generation = crypto.randomUUID();
          await tx.put("public_generation", generation);
          if (pathname === "/disconnect") await tx.delete("public_active");
        }
        return generation;
      });
      return new Response(String(value), { headers: { "Cache-Control": "no-store" } });
    }

    if (["/issue", "/use", "/check"].includes(pathname)) {
      const proof = await request.text();
      const ok = await this.state.storage.transaction(async (tx) => {
        const expires = await tx.get<number>("expires");
        if (pathname === "/issue") {
          if (expires !== undefined) return false;
          const nextExpires = Date.now() + 300_000;
          await tx.put("expires", nextExpires);
          await tx.put("proof", proof);
          await tx.setAlarm(nextExpires + 60_000);
          return true;
        }
        if (!expires || expires < Date.now() || (await tx.get<string>("proof")) !== proof) {
          return false;
        }
        if (pathname !== "/check") await tx.put("expires", 0);
        return true;
      });
      return new Response(null, { status: ok ? 204 : 409 });
    }

    return new Response(null, { status: 404 });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}

async function receiptOp(env: Env, namespace: string, key: string, op: string, body = ""): Promise<boolean> {
  const digest = await sha256Hex(`${namespace}:${key}`);
  const res = await env.RECEIPTS.get(env.RECEIPTS.idFromName(digest)).fetch(`https://private/${op}`, {
    method: "POST",
    body,
  });
  return res.ok;
}

async function familyOp(
  env: Env,
  clientId: string,
  token: string,
  op: string,
  tokens?: { access_token: string; refresh_token: string },
  operation?: string,
): Promise<boolean> {
  const prefix = tokenFamilyPrefix(token);
  if (!prefix || (tokens && (tokenFamilyPrefix(tokens.access_token) !== prefix || tokenFamilyPrefix(tokens.refresh_token) !== prefix))) {
    return false;
  }
  const familyKey = await sha256Hex(`family:${clientId}:${env.RESOURCE}:${prefix}`);
  const presented = await sha256Hex(token);
  const res = await env.RECEIPTS.get(env.RECEIPTS.idFromName(familyKey)).fetch("https://private/family", {
    method: "POST",
    body: JSON.stringify({
      op,
      operation,
      presented,
      prior: presented,
      access: tokens ? await sha256Hex(tokens.access_token) : undefined,
      refresh: tokens ? await sha256Hex(tokens.refresh_token) : undefined,
    }),
  });
  return res.ok;
}

async function userClientOp(env: Env, clientId: string, userId: string, op: string, body?: unknown): Promise<string | null> {
  const key = await sha256Hex(`self-service:${env.ISSUER}:${env.RESOURCE}:${clientId}:${userId}`);
  const res = await env.RECEIPTS.get(env.RECEIPTS.idFromName(key)).fetch(`https://private/${op}`, {
    method: "POST",
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.ok ? res.text() : null;
}

async function clientIndexOp(
  env: Env,
  userId: string,
  op: "list" | "add" | "clear",
  entry?: { clientId: string; name: string },
): Promise<Array<{ clientId: string; name: string }>> {
  const key = await sha256Hex(`client-index:${env.ISSUER}:${env.RESOURCE}:${userId}`);
  const res = await env.RECEIPTS.get(env.RECEIPTS.idFromName(key)).fetch("https://private/clients", {
    method: "POST",
    body: JSON.stringify({ op, ...entry }),
  });
  return res.ok ? (await res.json() as Array<{ clientId: string; name: string }>) : [];
}

async function activateFamily(
  env: Env,
  clientId: string,
  accessToken: string,
  validated: { clientId: string; userId: string; props?: { generation?: string } },
  replace = false,
): Promise<boolean> {
  const prefix = tokenFamilyPrefix(accessToken);
  if (!prefix || validated.clientId !== clientId || typeof validated.props?.generation !== "string") return false;
  const familyKey = await sha256Hex(`family:${clientId}:${env.RESOURCE}:${prefix}`);
  return (await userClientOp(env, clientId, validated.userId, "activate", {
    family: familyKey,
    generation: validated.props.generation,
    replace,
  })) === "true";
}

async function isFamilyActive(
  env: Env,
  clientId: string,
  validated: { clientId: string; userId: string; props?: { generation?: string } },
  accessToken: string,
): Promise<boolean> {
  const prefix = tokenFamilyPrefix(accessToken);
  if (!prefix || validated.clientId !== clientId || typeof validated.props?.generation !== "string") return false;
  const [generation, status] = await Promise.all([
    userClientOp(env, clientId, validated.userId, "generation"),
    userClientOp(env, clientId, validated.userId, "status"),
  ]);
  return validated.props.generation === generation
    && status === await sha256Hex(`family:${clientId}:${env.RESOURCE}:${prefix}`);
}

async function deactivateIfUnhealthy(env: Env, clientId: string, token: string): Promise<void> {
  const prefix = tokenFamilyPrefix(token);
  if (!prefix) return;
  const familyKey = await sha256Hex(`family:${clientId}:${env.RESOURCE}:${prefix}`);
  const health = await env.RECEIPTS.get(env.RECEIPTS.idFromName(familyKey)).fetch("https://private/family", {
    method: "POST",
    body: JSON.stringify({ op: "health" }),
  });
  if (health.status === 409) {
    await userClientOp(env, clientId, prefix.split(":")[0], "deactivate", { family: familyKey });
  }
}

export function makeAuthorizationServer(env: Env) {
  const issuerPath = new URL(env.ISSUER).pathname.replace(/\/$/, "");
  return new OAuthAuthorizationServer<Env>({
    issuer: env.ISSUER,
    resources: [env.RESOURCE],
    defaultResource: env.RESOURCE,
    clientRegistrationEndpoint: `${issuerPath}/register`,
    scopesSupported: [PLANNER_SCOPE],
    accessTokenTTL: 600,
    refreshTokenTTL: 14 * 86_400,
    refreshTokenIdleTTL: 7 * 86_400,
    allowTokenExchangeGrant: false,
    allowPrivateUseRedirectUris: true,
    clientIdMetadataDocumentEnabled: true,
    clientIdMetadataDocumentFallback: false,
  });
}

async function handleMcpRequest(
  request: Request,
  scopes: string[],
  execute?: (operation: unknown) => Promise<unknown>,
): Promise<Response> {
  const server = new McpServer({ name: "NavoPath", version: "2.0.0" });
  const securitySchemes = [{ type: "oauth2", scopes }];

  server.registerTool(
    "check_connection",
    {
      description: "Check your authenticated NavoPath connection. No workspace data is accessed.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { securitySchemes },
      inputSchema: {},
    },
    async () => ({ content: [{ type: "text", text: "NavoPath connected" }] }),
  );

  if (execute) {
    const descriptions: Record<string, string> = {
      list_tasks: "List your own tasks with optional project and completion filters.",
      list_calendar: "List your own scheduled task blocks within an inclusive range of up to 31 days.",
      get_task: "Read one task's details, schedule blocks, and subtasks.",
      list_projects: "List your projects in display order.",
      create_project: "Create one project idempotently.",
      create_task: "Create one task and optionally schedule it on a 15-minute grid.",
      update_task: "Change one task's title, due date, completion, notes, or project.",
      reschedule_task: "Add or move one ordinary task schedule block; conflicts and protected dates are not overridden.",
      delete_task: "Delete one task and record a sync deletion tombstone.",
    };
    for (const option of PlannerOperationSchema.options) {
      const { type, ...inputSchema } = option.shape;
      const toolName = type.value;
      const readOnly = toolName.startsWith("list_") || toolName.startsWith("get_");
      const destructive = toolName === "delete_task";
      server.registerTool(
        toolName,
        {
          description: descriptions[toolName] || toolName,
          inputSchema,
          annotations: { readOnlyHint: readOnly, destructiveHint: destructive, openWorldHint: false },
          _meta: { securitySchemes },
        },
        async (args: Record<string, unknown>) => {
          try {
            const output = await execute({ ...args, type: toolName });
            return { content: [{ type: "text" as const, text: JSON.stringify(output) }] };
          } catch {
            return {
              isError: true,
              content: [{ type: "text" as const, text: "NavoPath could not apply or read that operation. Check authorization, task, dates or schedule conflicts." }],
            };
          }
        },
      );
    }
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export function makeBroker(verifyUser: (request: Request, env: Env) => Promise<string | null> = defaultVerifyUser) {
  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      try {
        const url = new URL(request.url);
        const as = makeAuthorizationServer(env);
        const oauthApi = as.getOAuthApi(env);
        const issuerOrigin = new URL(env.ISSUER).origin;
        const resourceOrigin = new URL(env.RESOURCE).origin;
        const issuerPath = new URL(env.ISSUER).pathname.replace(/\/$/, "");

        if (request.method === "OPTIONS") {
          return new Response(null, { status: 204, headers: CORS_HEADERS });
        }

        if (env.CANONICAL_TASKS === "enabled" && (!env.MCP_TASK_SERVICE || env.RESOURCE !== CANONICAL_RESOURCE || env.ISSUER !== CANONICAL_ISSUER || env.PUBLIC_SELF_SERVICE !== "enabled")) {
          return textResponse("Scoped service unavailable", 503);
        }

        if (url.origin !== issuerOrigin && url.origin !== resourceOrigin) {
          return textResponse("Unknown host", 404);
        }
        if (url.origin !== issuerOrigin && !(url.pathname === new URL(env.RESOURCE).pathname || url.pathname.startsWith("/.well-known/oauth-protected-resource"))) {
          return textResponse("Unknown endpoint", 404);
        }

        // Rate limit sensitive OAuth endpoints
        if ([`${issuerPath}/register`, `${issuerPath}/authorize`, `${issuerPath}/oauth/token`, `${issuerPath}/disconnect`, `${issuerPath}/status`].includes(url.pathname)) {
          const ip = request.headers.get("CF-Connecting-IP") || "local";
          if (env.LIMIT) {
            const verdict = await env.LIMIT.limit({ key: `${url.pathname}:${ip}` });
            if (!verdict.success) return textResponse("Too many attempts", 429);
          }
        }

        // Dynamic Client Registration (RFC 7591) for Muse and all OAuth 2.1 MCP clients
        if (url.pathname === `${issuerPath}/register` && url.origin === issuerOrigin) {
          const regResponse = await as.fetch(request, env, ctx);
          return withCors(regResponse);
        }

        // Authorization server metadata
        if (url.pathname === `/.well-known/oauth-authorization-server${issuerPath}` && request.method === "GET") {
          const metaRes = await as.fetch(request, env, ctx);
          if (!metaRes.ok) return withCors(metaRes);
          const meta = await metaRes.json() as Record<string, unknown>;
          meta.registration_endpoint = `${issuerOrigin}${issuerPath}/register`;
          meta.client_id_metadata_document_supported = true;
          meta.token_endpoint_auth_methods_supported = ["none", "client_secret_post", "client_secret_basic"];
          meta.revocation_endpoint_auth_methods_supported = ["none", "client_secret_post", "client_secret_basic"];
          meta.scopes_supported = [PLANNER_SCOPE];
          return withCors(Response.json(meta, { headers: { "Cache-Control": "no-store" } }));
        }

        // Status and disconnect across all connected OAuth clients for this user
        if ([`${issuerPath}/disconnect`, `${issuerPath}/status`].includes(url.pathname) && url.origin === issuerOrigin) {
          const isStatus = url.pathname.endsWith("/status");
          if (isStatus ? request.method !== "GET" : request.method !== "POST" || request.headers.get("origin") !== url.origin) {
            return textResponse("Forbidden", 403);
          }
          const userId = await verifyUser(request, env);
          if (!userId) return textResponse("Sign in to NavoPath", 401);
          const indexed = await clientIndexOp(env, userId, isStatus ? "list" : "clear");
          const candidateMap = new Map<string, string>();
          candidateMap.set(CHATGPT_CLIENT_ID, "ChatGPT");
          for (const item of indexed) candidateMap.set(item.clientId, item.name);

          if (isStatus) {
            const activeClients: Array<{ clientId: string; name: string }> = [];
            for (const [cid, name] of candidateMap) {
              const familyId = await userClientOp(env, cid, userId, "status");
              if (!familyId) continue;
              const health = await env.RECEIPTS.get(env.RECEIPTS.idFromName(familyId)).fetch("https://private/family", {
                method: "POST",
                body: JSON.stringify({ op: "health" }),
              });
              if (health.ok) activeClients.push({ clientId: cid, name });
            }
            return withCors(Response.json({
              enabled: true,
              authorized: activeClients.length > 0,
              clients: activeClients,
            }, { headers: { "Cache-Control": "no-store" } }));
          }

          let allOk = true;
          for (const cid of candidateMap.keys()) {
            const ok = await userClientOp(env, cid, userId, "disconnect");
            if (ok === null) allOk = false;
          }
          return allOk ? textResponse("", 200) : textResponse("Unavailable", 503);
        }

        // Authorization endpoint (GET starts consent; POST approves or denies)
        if (url.pathname === `${issuerPath}/authorize` && url.origin === issuerOrigin) {
          if (request.method === "GET") {
            const clientId = url.searchParams.get("client_id");
            const redirectUri = url.searchParams.get("redirect_uri");
            const codeChallenge = url.searchParams.get("code_challenge");
            const method = url.searchParams.get("code_challenge_method");
            const resource = normalizeResource(url.searchParams.get("resource"), env.RESOURCE);
            const scope = normalizeScopeParam(url.searchParams.get("scope"));

            if (
              url.searchParams.getAll("client_id").length !== 1 || !clientId
              || url.searchParams.getAll("redirect_uri").length !== 1 || !redirectUri
              || !redirectSummary(redirectUri)
              || method !== "S256" || !codeChallenge
              || url.searchParams.getAll("resource").length > 1 || !resource
              || !scope
            ) {
              return textResponse("Unrecognized OAuth client or unsupported authorization parameters", 400);
            }

            const normalizedUrl = new URL(url.href);
            normalizedUrl.searchParams.set("resource", resource);
            normalizedUrl.searchParams.set("scope", scope);
            const authReq = await oauthApi.parseAuthRequest(new Request(normalizedUrl.href, { headers: request.headers }));
            if (
              authReq.clientId !== clientId
              || authReq.redirectUri !== redirectUri
              || authReq.codeChallengeMethod !== "S256"
              || !authReq.codeChallenge
            ) {
              return textResponse("Unsupported authorization request", 400);
            }

            if (!request.headers.has("Authorization")) {
              const consentUrl = new URL("/app/mcp/consent", issuerOrigin);
              consentUrl.search = normalizedUrl.search;
              return new Response(null, {
                status: 303,
                headers: { Location: consentUrl.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
              });
            }

            const userId = await verifyUser(request, env);
            if (!userId) return textResponse("Sign in to NavoPath to continue.", 401);

            const clientInfo = await oauthApi.lookupClient(authReq.clientId);
            const summary = redirectSummary(authReq.redirectUri);
            if (!summary) return textResponse("Unsupported callback URI", 400);

            const consent = await oauthApi.beginConsent(authReq);
            if (!await receiptOp(env, `consent:${userId}`, consent.handle, "issue")) {
              return textResponse("Unavailable", 503);
            }
            consent.headers.set("Content-Type", "application/json");
            consent.headers.set("Cache-Control", "no-store");
            consent.headers.set("Referrer-Policy", "no-referrer");
            return new Response(JSON.stringify({
              handle: consent.handle,
              client: clientDisplayName(clientInfo, authReq.clientId),
              clientId: authReq.clientId,
              callbackHost: summary.host,
              callbackDisplay: summary.display,
              redirectPrefix: summary.prefix,
              scope: PLANNER_SCOPE,
            }), { headers: consent.headers });
          }

          if (request.method !== "POST" || request.headers.get("origin") !== url.origin) {
            return textResponse("Forbidden", 403);
          }
          const userId = await verifyUser(request, env);
          if (!userId) return textResponse("Sign in to NavoPath to continue.", 401);
          const form = await request.formData();
          const handle = form.get("handle");
          const decision = form.get("decision");
          if (typeof handle !== "string" || handle.length > 256 || !["allow", "deny"].includes(String(decision))) {
            return textResponse("Invalid decision", 400);
          }
          if (decision === "deny") {
            const denied = await oauthApi.denyConsent(request, handle);
            if (!await receiptOp(env, `consent:${userId}`, handle, "use")) {
              return textResponse("Expired grant", 400);
            }
            denied.headers.delete("location");
            denied.headers.set("Cache-Control", "no-store");
            return Response.json({ redirect: denied.redirectTo }, { headers: denied.headers });
          }

          const approved = await oauthApi.approveConsent(request, handle, { scope: [PLANNER_SCOPE] });
          if (!await receiptOp(env, `consent:${userId}`, handle, "use")) {
            return textResponse("Expired grant", 400);
          }
          const clientId = approved.request.clientId;
          const clientInfo = await oauthApi.lookupClient(clientId);
          const generation = await userClientOp(env, clientId, userId, "generation");
          if (!generation) return textResponse("Unavailable", 503);
          await clientIndexOp(env, userId, "add", {
            clientId,
            name: clientDisplayName(clientInfo, clientId),
          });
          const completed = await oauthApi.completeAuthorization({
            request: approved.request,
            userId,
            metadata: {},
            scope: [PLANNER_SCOPE],
            props: { generation, clientId },
          });
          const redirectUrl = new URL(completed.redirectTo);
          const code = redirectUrl.searchParams.get("code");
          if (!code || !await receiptOp(env, "code", code, "issue", approved.request.codeChallenge)) {
            return textResponse("Unavailable", 503);
          }
          approved.headers.delete("Location");
          approved.headers.set("Cache-Control", "no-store");
          approved.headers.set("Referrer-Policy", "no-referrer");
          return Response.json({ redirect: redirectUrl.href }, { headers: approved.headers });
        }

        // Token & revocation endpoint supporting none, client_secret_post, client_secret_basic
        if (url.pathname === `${issuerPath}/oauth/token` && request.method === "POST") {
          if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
            return textResponse("Unsupported encoding", 415);
          }
          const form = await request.clone().formData();
          if ([...new Set(form.keys())].some((key) => form.getAll(key).length > 1)) {
            return textResponse("Duplicate OAuth parameter", 400);
          }
          const clientId = extractClientIdFromTokenRequest(request, form);
          if (!clientId) return textResponse("Unrecognized OAuth client", 400);

          const rawResource = form.get("resource");
          const resource = normalizeResource(typeof rawResource === "string" ? rawResource : null, env.RESOURCE);
          if (!resource) return textResponse("Invalid resource", 400);

          // Revocation (no grant_type)
          if (!form.has("grant_type") && form.has("token")) {
            const token = form.get("token");
            if (typeof token !== "string" || token.length > 512) return textResponse("Invalid token", 400);
            const res = await as.fetch(request, env, ctx);
            if (res.ok) {
              await familyOp(env, clientId, token, "revoke");
              await deactivateIfUnhealthy(env, clientId, token);
            }
            return withCors(res);
          }

          const buildNormalizedTokenRequest = (includeDefaultResource: boolean): Request => {
            const params = new URLSearchParams();
            for (const [key, value] of form.entries()) {
              if (typeof value === "string") params.append(key, value);
            }
            if (includeDefaultResource && !params.has("resource")) {
              params.set("resource", resource);
            } else if (params.has("resource")) {
              params.set("resource", resource);
            }
            if (params.has("scope")) {
              const normalized = normalizeScopeParam(params.get("scope"));
              if (normalized) params.set("scope", normalized);
            }
            const headers = new Headers(request.headers);
            headers.set("content-type", "application/x-www-form-urlencoded");
            headers.delete("content-length");
            return new Request(request.url, { method: "POST", headers, body: params.toString() });
          };

          if (form.get("grant_type") === "refresh_token") {
            const refreshToken = form.get("refresh_token");
            if (typeof refreshToken !== "string" || refreshToken.length > 512 || !tokenFamilyPrefix(refreshToken)) {
              return textResponse("Invalid refresh parameters", 400);
            }
            if (form.has("scope") && !normalizeScopeParam(String(form.get("scope") || ""))) {
              return textResponse("Invalid refresh scope", 400);
            }
            const operationId = crypto.randomUUID();
            if (!await familyOp(env, clientId, refreshToken, "claim", undefined, operationId)) {
              await deactivateIfUnhealthy(env, clientId, refreshToken);
              return textResponse("Invalid or previously used refresh token", 400);
            }
            let tokenRes: Response;
            try {
              tokenRes = await as.fetch(buildNormalizedTokenRequest(true), env, ctx);
            } catch (error) {
              await familyOp(env, clientId, refreshToken, "abort", undefined, operationId);
              throw error;
            }
            if (!tokenRes.ok) {
              const errJson = await tokenRes.clone().json().catch(() => null) as { error?: string } | null;
              if (errJson?.error === "invalid_grant") {
                await familyOp(env, clientId, refreshToken, "revoke");
                await deactivateIfUnhealthy(env, clientId, refreshToken);
              } else {
                await familyOp(env, clientId, refreshToken, "abort", undefined, operationId);
              }
              return withCors(tokenRes);
            }
            const issued = await tokenRes.clone().json() as { access_token?: string; refresh_token?: string };
            const validated = issued.access_token
              ? await as.validateToken<{ generation?: string; clientId?: string }>(env.RESOURCE, issued.access_token, env)
              : null;
            if (
              !issued.access_token
              || !issued.refresh_token
              || !validated
              || !await isFamilyActive(env, clientId, validated, issued.access_token)
              || !await familyOp(env, clientId, refreshToken, "rotate", { access_token: issued.access_token, refresh_token: issued.refresh_token }, operationId)
            ) {
              await familyOp(env, clientId, refreshToken, "revoke");
              await deactivateIfUnhealthy(env, clientId, refreshToken);
              return textResponse("Invalid or previously used refresh token", 400);
            }
            if (!await activateFamily(env, clientId, issued.access_token, validated)) {
              return textResponse("Authorization revoked", 403);
            }
            return withCors(tokenRes);
          }

          if (form.get("grant_type") !== "authorization_code") {
            return textResponse("Invalid grant type", 400);
          }
          const code = form.get("code");
          const verifier = form.get("code_verifier");
          if (typeof code !== "string" || code.length > 512 || typeof verifier !== "string" || !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier)) {
            return textResponse("Invalid grant", 400);
          }
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
          const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
          if (!await receiptOp(env, "code", code, "use", challenge)) {
            return textResponse("Invalid or already used grant", 400);
          }
          const tokenRes = await as.fetch(buildNormalizedTokenRequest(true), env, ctx);
          if (tokenRes.ok) {
            const issued = await tokenRes.clone().json() as { access_token?: string; refresh_token?: string };
            if (!issued.access_token || !issued.refresh_token || !await familyOp(env, clientId, code, "start", { access_token: issued.access_token, refresh_token: issued.refresh_token })) {
              return textResponse("Unavailable", 503);
            }
            const validated = await as.validateToken<{ generation?: string; clientId?: string }>(env.RESOURCE, issued.access_token, env);
            if (!validated || !await activateFamily(env, clientId, issued.access_token, validated, true)) {
              return textResponse("Authorization revoked", 403);
            }
          }
          return withCors(tokenRes);
        }

        // Protected resource endpoint & PRM metadata
        if (url.origin === resourceOrigin && (url.pathname === new URL(env.RESOURCE).pathname || url.pathname.startsWith("/.well-known/oauth-protected-resource"))) {
          const resourceServer = new OAuthResourceServer<Env, { generation?: string; clientId?: string }>({
            resourceMetadata: {
              resource: env.RESOURCE,
              authorization_servers: [env.ISSUER],
            },
            requiredScopes: [PLANNER_SCOPE],
            validateToken: () => async (resource, token) => {
              const validated = await as.validateToken<{ generation?: string; clientId?: string }>(resource, token, env);
              if (!validated || !validated.clientId) return null;
              if (!await isFamilyActive(env, validated.clientId, validated, token)) return null;
              if (!await familyOp(env, validated.clientId, token, "check")) return null;
              return validated;
            },
            handler: {
              fetch: async (req, _env, authCtx) => {
                const { auth, props } = authCtx;
                if (!auth.clientId || !auth.scope.includes(PLANNER_SCOPE)) {
                  return textResponse("Forbidden", 403);
                }
                if (env.CANONICAL_TASKS !== "enabled") {
                  return handleMcpRequest(req, [PLANNER_SCOPE]);
                }
                const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
                const prefix = tokenFamilyPrefix(bearer);
                const userId = auth.userId;
                const expiresAt = auth.expiresAt;
                const generation = props?.generation;
                if (!prefix || !userId || !expiresAt || typeof generation !== "string") {
                  return textResponse("Forbidden", 403);
                }
                const familyKey = await sha256Hex(`family:${auth.clientId}:${env.RESOURCE}:${prefix}`);
                const userClientKey = await sha256Hex(`self-service:${env.ISSUER}:${env.RESOURCE}:${auth.clientId}:${userId}`);
                const receiptStub = env.RECEIPTS.get(env.RECEIPTS.idFromName(userClientKey));
                return handleMcpRequest(req, [PLANNER_SCOPE], async (operation) => {
                  const res = await receiptStub.fetch("https://private/planner-call", {
                    method: "POST",
                    body: JSON.stringify({
                      grant: {
                        issuer: env.ISSUER,
                        audience: auth.audience,
                        clientId: auth.clientId,
                        userId,
                        expiresAt,
                        scope: auth.scope,
                      },
                      family: familyKey,
                      generation,
                      accessDigest: await sha256Hex(bearer),
                      operation,
                    }),
                  });
                  if (!res.ok) throw new Error("Operation unavailable");
                  return res.json();
                });
              },
            },
          });
          return withCors(await resourceServer.fetch(request, env, ctx));
        }

        return withCors(await as.fetch(request, env, ctx));
      } catch (error) {
        if (error instanceof AuthorizationError && error.redirectTo && request.method === "GET" && !request.headers.has("Authorization")) {
          const target = new URL(error.redirectTo);
          if (redirectSummary(target.href)) {
            return new Response(null, {
              status: 303,
              headers: { Location: target.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
            });
          }
        }
        return textResponse(
          error instanceof AuthorizationError ? "Invalid or expired authorization request" : "Authorization unavailable",
          error instanceof AuthorizationError ? 400 : 503,
        );
      }
    },
  };
}

export default makeBroker(defaultVerifyUser);
