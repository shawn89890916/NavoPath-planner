import { pinnedHttpRequest } from "../extension-download/pinned-http.ts";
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
const request: AdminDeps["request"] = async (url, address, token, body, signal, readJson) => {
  const encoder = new TextEncoder();
  const headers = [
    `${body ? "POST" : "GET"} ${url.pathname}${url.search} HTTP/1.1`,
    `Host: ${url.host}`, "Accept: application/json, text/event-stream", "Connection: close",
  ];
  if (token) headers.push(`Authorization: Bearer ${token}`);
  if (body) headers.push("Content-Type: application/json", `Content-Length: ${encoder.encode(body).length}`);
  const bytes = encoder.encode([...headers, "", body].join("\r\n"));
  const maxBodyBytes = 16 * 1024;
  const response = await pinnedHttpRequest(url, address, signal, {
    connect: hostname => Deno.connect({ hostname, port: 443 }),
    startTls: (conn, hostname) => Deno.startTls(conn as Deno.TcpConn, { hostname }),
  }, { request: bytes, maxBodyBytes, statusOnly: !readJson });
  const status = response.statusCode;
  try {
    if (!readJson || status >= 300 || Number(response.headers["content-length"]) > maxBodyBytes ||
        !/^application\/(?:[\w.+-]+\+)?json(?:;|$)/i.test(response.headers["content-type"] ?? "")) return { status };
    const buffer = new Uint8Array(maxBodyBytes);
    let size = 0;
    for await (const chunk of response) {
      if (size + chunk.length > maxBodyBytes) return { status };
      buffer.set(chunk, size);
      size += chunk.length;
    }
    return { status, json: JSON.parse(new TextDecoder().decode(buffer.subarray(0, size))) };
  } catch {
    return { status };
  } finally {
    response.destroy();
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
  async overview(p_week, p_default_limit) {
    const { data, error } = await service.rpc("navopath_admin_overview", { p_week, p_default_limit });
    if (error) throw error;
    return data;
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
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!jwt) return fail("Authentication required", 401);
  try {
    const { data: { user }, error } = await service.auth.getUser(jwt);
    if (error || !user) return fail("Authentication required", 401);
    const result = await service.from("navopath_admin_users").select("user_id,role").eq("user_id", user.id).maybeSingle();
    if (result.error) throw result.error;
    const actor = resolveAdminActor(user, result.data, Deno.env.get("NAVOPATH_ADMIN_EMAILS"));
    if (!actor) return fail("Forbidden", 403);
    if (Number(req.headers.get("content-length")) > maxBytes) return fail("Request too large", 413);
    const body = await readBody(req);
    return Response.json(await handleAdminAction(actor, body, deps), { headers });
  } catch (error) {
    if (error instanceof AdminError) return fail(error.message, error.status);
    return fail("Admin request failed", 500);
  }
});
