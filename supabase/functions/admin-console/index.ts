import { createClient } from "npm:@supabase/supabase-js@2.107.0";
import { buildCorsHeaders, parseAllowedOrigins, resolveAdminActor } from "./auth.ts";
import { AdminError, handleAdminAction } from "./handlers.ts";
import type { AdminDeps } from "./handlers.ts";

const maxBytes = 256 * 1024;
const allowed = parseAllowedOrigins(Deno.env.get("ADMIN_ALLOWED_ORIGINS"));
const allowLocal = /^(true|1)$/i.test(Deno.env.get("ALLOW_LOCAL_ADMIN_ORIGIN") ?? "true");
const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Use the verified IP directly. TLS still authenticates the original host.
// Read only the status line and never follow redirects or buffer a response body.
const request: AdminDeps["request"] = async (url, address, token, body, signal) => {
  const tcp = await Deno.connect({ hostname: address, port: 443 });
  let conn: Deno.Conn = tcp;
  const close = () => {
    try { conn.close(); } catch { /* already closed */ }
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    signal.throwIfAborted();
    conn = await Deno.startTls(tcp, { hostname: url.hostname });
    signal.throwIfAborted();
    const encoder = new TextEncoder();
    const headers = [
      `${body ? "POST" : "GET"} ${url.pathname}${url.search} HTTP/1.1`,
      `Host: ${url.host}`, "Accept: application/json, text/event-stream", "Connection: close",
    ];
    if (token) headers.push(`Authorization: Bearer ${token}`);
    if (body) headers.push("Content-Type: application/json", `Content-Length: ${encoder.encode(body).length}`);
    const bytes = encoder.encode([...headers, "", body].join("\r\n"));
    for (let offset = 0; offset < bytes.length;) {
      const count = await conn.write(bytes.subarray(offset));
      if (!count) throw new Error();
      offset += count;
    }
    const buf = new Uint8Array(4096);
    let size = 0;
    while (size < buf.length) {
      const n = await conn.read(buf.subarray(size));
      if (!n) break;
      size += n;
      if (buf.subarray(0, size).includes(10)) {
        const match = /^HTTP\/1\.[01] ([1-5]\d\d)[ \r]/.exec(new TextDecoder().decode(buf.subarray(0, size)));
        if (match) return Number(match[1]);
        break;
      }
    }
    throw new Error();
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
};

const configuredLimit = Number(Deno.env.get("AI_MANAGED_WEEKLY_CHAT_LIMIT") || "35");
const deps: AdminDeps = {
  defaultLimit: Number.isInteger(configuredLimit) && configuredLimit >= 0 ? configuredLimit : 35,
  mcpEndpoint: Deno.env.get("MCP_ENDPOINT") || "https://navopath-mcp.shawn89890916.workers.dev/mcp",
  request,
  async resolve(host) {
    const answers = await Promise.allSettled([Deno.resolveDns(host, "A"), Deno.resolveDns(host, "AAAA")]);
    return answers.flatMap(answer => answer.status === "fulfilled" ? answer.value : []);
  },
  async users(params) {
    const { data, error } = await service.rpc("navopath_admin_list_users", params);
    if (error) throw error;
    return data;
  },
  async list({ table, fields, order, offset, limit, filters }) {
    let query = service.from(table).select(fields, { count: "exact" });
    if (filters) query = query.match(filters);
    const { data, count, error } = await query.order(order, { ascending: false }).range(offset, offset + limit - 1);
    if (error) throw error;
    return { rows: data as unknown as Record<string, unknown>[], total: count ?? 0 };
  },
  async write(params) {
    const { error } = await service.rpc("navopath_admin_write", params);
    if (error?.code === "PT409") throw new AdminError(409, "Target unavailable or state changed");
    if (error) throw error;
  },
};

async function readBody(req: Request) {
  const reader = req.body?.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  if (reader) while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      await reader.cancel();
      throw new AdminError(413, "Request too large");
    }
    bytes.set(value, size);
    size += value.length;
  }
  try {
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* Return a fixed message even if the input contains secrets. */ }
  throw new AdminError(400, "Invalid JSON object");
}

Deno.serve(async req => {
  const origin = req.headers.get("origin");
  const headers = buildCorsHeaders(origin, allowed, allowLocal);
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  if (origin && !headers["Access-Control-Allow-Origin"]) return fail("Forbidden", 403);
  if (Number(req.headers.get("content-length")) > maxBytes) return fail("Request too large", 413);
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!jwt) return fail("Authentication required", 401);
  try {
    const body = await readBody(req);
    const { data: { user }, error } = await service.auth.getUser(jwt);
    if (error || !user) return fail("Authentication required", 401);
    const result = await service.from("navopath_admin_users").select("user_id,role").eq("user_id", user.id).maybeSingle();
    if (result.error) throw result.error;
    const actor = resolveAdminActor(user, result.data, Deno.env.get("NAVOPATH_ADMIN_EMAILS"));
    if (!actor) return fail("Forbidden", 403);
    return Response.json(await handleAdminAction(actor, body, deps), { headers });
  } catch (error) {
    if (error instanceof AdminError) return fail(error.message, error.status);
    return fail("Admin request failed", 500);
  }
});
