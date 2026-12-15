import { readFileSync } from "node:fs";
import { pinnedHttpRequest } from "../extension-download/pinned-http.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { buildCorsHeaders, parseAllowedOrigins, resolveAdminActor } from "./auth.ts";
import type { AdminActor } from "./auth.ts";
import { handleAdminAction, readProbeBody } from "./handlers.ts";
import type { AdminDeps } from "./handlers.ts";

const userId = "55555555-5555-4555-8555-555555555555";
const admin: AdminActor = { userId, email: "admin@example.org", role: "admin", source: "db" };
const reviewer: AdminActor = { ...admin, role: "reviewer" };
const privateFields = {
  token_hash: "secret", url_ciphertext: "secret", url_iv: "secret", url_hash: "secret",
  data: "secret", settings: "secret", state: { data: "secret" }, failure_reason: "secret",
};
type Row = Record<string, unknown>;
function fixture() {
  const writes: Row[] = [];
  const deps: AdminDeps = {
    now: () => new Date("2027-01-03T16:00:00Z"),
    defaultLimit: 35, mcpEndpoint: "https://mcp.example.org/mcp",
    list: async ({ fields }) => {
      for (const field of fields.split(",")) assert.ok(!(field in privateFields));
      return { rows: [{ id: userId, status: "failed", ...privateFields }], total: 1 };
    },
    overview: async week => {
      assert.equal(week, "2027-01-04");
      return { failedEvents: 1, activeMcpTokens: 2, errorCalendars: 3, errorBridges: 4, activeOverrides: 5, weeklyAiChats: 6 };
    },
    users: async () => [{ user_id: userId, total: 1, ...privateFields }],
    write: async params => { writes.push(params); },
    resolve: async () => ["1.1.1.1"],
    request: async () => assert.fail("Unexpected network call"),
  };
  const run = (action: string, params: Row = {}, actor = admin) => handleAdminAction(actor, { action, ...params }, deps);
  return { run, deps, writes };
}

test("CORS matches exact origins and optionally permits loopback origins", () => {
  const origins = parseAllowedOrigins();
  assert.deepEqual(origins, ["https://admin.navopath.com"]);
  assert.deepEqual(parseAllowedOrigins(" *, https://a.com, https://b.com "), ["https://a.com", "https://b.com"]);
  for (const origin of [origins[0], "http://localhost:5173", "https://127.0.0.1"]) {
    const headers = buildCorsHeaders(origin, origins);
    assert.equal(headers["Access-Control-Allow-Origin"], origin);
    assert.equal(headers.Vary, "Origin");
    assert.equal(headers["Cache-Control"], "no-store");
  }
  for (const origin of [null, "*", "null", "https://admin.navopath.com.evil.org", "http://localhost.evil.org"]) {
    assert.equal(buildCorsHeaders(origin, origins)["Access-Control-Allow-Origin"], undefined);
  }
  assert.equal(buildCorsHeaders("http://localhost", origins, false)["Access-Control-Allow-Origin"], undefined);
});

test("explicit roles win over env and only confirmed email can bootstrap an owner", () => {
  const user = { id: userId, email: "Admin@Example.Org", email_confirmed_at: "2026-12-01" };
  const emails = "other@example.org, admin@example.org ";
  assert.deepEqual(resolveAdminActor(user, null, emails), { ...admin, role: "owner", source: "env" });
  assert.deepEqual(resolveAdminActor(user, { role: "reviewer" }, emails), reviewer);
  assert.equal(resolveAdminActor({ ...user, email_confirmed_at: null }, null, emails), null);
  assert.equal(resolveAdminActor(user, null, "xadmin@example.org"), null);
  assert.equal(resolveAdminActor(user, { role: "unknown" }, emails), null);
});

test("reviewers cannot mutate users, config, tokens or events", async () => {
  const { run, writes } = fixture();
  for (const action of ["users.set_ai_quota_override", "users.reset_ai_usage", "ops.upsert_config",
    "diagnostics.revoke_mcp_token", "diagnostics.retry_workspace_event"]) {
    await assert.rejects(run(action, { role: "owner" }, reviewer), { status: 403 });
  }
  assert.deepEqual(writes, []);
});

test("quota changes, removal and Shanghai week reset carry audit metadata", async () => {
  const { run, writes } = fixture();
  const action = "users.set_ai_quota_override";
  for (const weeklyLimit of [0, 10000, null]) {
    await run(action, { userId, weeklyLimit, expiresAt: "2027-01-04T08:00:00+08:00", reason: "test" });
    assert.deepEqual(writes.at(-1)?.p_audit, { weekly_limit: weeklyLimit, expires_at: "2027-01-04T00:00:00.000Z" });
  }
  for (const params of [{ userId: "bad" }, { weeklyLimit: 1.1 }, { weeklyLimit: -1 }, { weeklyLimit: 10001 },
    { weeklyLimit: "2" }, { expiresAt: "2026-02-30T00:00:00Z" }, { expiresAt: "tomorrow" }]) {
    await assert.rejects(run(action, { userId, weeklyLimit: 2, ...params }), { status: 400 });
  }
  await run("users.reset_ai_usage", { userId, weekStart: "1999-01-01" });
  assert.equal(writes.length, 4);
  assert.deepEqual(writes[3], { p_actor: userId, p_email: admin.email, p_action: "users.reset_ai_usage",
    p_type: "user", p_id: userId, p_values: { week_start: "2027-01-04" }, p_audit: { week_start: "2027-01-04" } });
});

test("reviewer submits and reviews a validated extension", async () => {
  const { run, writes } = fixture();
  const submission = { extensionId: "example.plugin", kind: "plugin", name: "Example", version: "1.2.0-beta.1",
    apiVersion: 2, author: "A", packageUrl: "https://example.org/plugin.zip", sha256: "a".repeat(64), manifest: {} };
  for (const bad of [{ extensionId: "../bad" }, { version: "v2" }, { apiVersion: 3 }, { sha256: "a".repeat(63) },
    { packageUrl: "http://example.org/" }, { kind: "widget" }, { manifest: null }]) {
    await assert.rejects(run("extensions.create_submission", { ...submission, ...bad }, reviewer), { status: 400 });
  }
  const { id } = await run("extensions.create_submission", submission, reviewer);
  await assert.rejects(run("extensions.review_submission", { submissionId: id, status: "published" }, reviewer), { status: 403 });
  await run("extensions.review_submission", { submissionId: id, status: "approved", reviewNote: "OK" }, reviewer);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].p_id, writes[1].p_id);
  assert.deepEqual(writes[1].p_values, { status: "approved", actor_role: "reviewer", review_note: "OK" });
  assert.deepEqual(writes[1].p_audit, { status: "approved" });
  assert.equal(writes[1].p_actor, userId);
});

test("diagnostics and user pages project allowed fields even with overbroad dependencies", async () => {
  const { run, deps, writes } = fixture();
  const result = await run("diagnostics.mcp_and_cloud", { userId }, reviewer);
  assert.deepEqual(Object.keys(result), ["tokens", "jobs", "events", "runs", "calendars", "bridges", "spSync"]);
  deps.users = async params => {
    assert.equal(params.p_search, "alice");
    assert.equal(params.p_per_page, 50);
    assert.equal(params.p_page, 2);
    return [{ user_id: userId, total: 51, ...privateFields }];
  };
  const users = await run("users.list", { page: 2, perPage: 50, search: " alice " });
  assert.equal(users.total, 51);
  const json = JSON.stringify([result, users]);
  for (const field of [...Object.keys(privateFields), "secret"]) assert.ok(!json.includes(field));
  for (const perPage of [0, 51, 1.5]) await assert.rejects(run("users.list", { perPage }), { status: 400 });
  assert.equal(writes.length, 0);
  await run("diagnostics.revoke_mcp_token", { tokenId: userId });
  await run("diagnostics.retry_workspace_event", { eventId: userId });
  assert.deepEqual(writes.map(w => w.p_type), ["mcp_token", "workspace_event"]);
});

test("config checks category, key, UTF-8 size and integer limits before auditing", async () => {
  const { run, writes } = fixture();
  const config = { key: "ai_managed_weekly_limit", category: "ai_quota", value: { limit: 0 } };
  const action = "ops.upsert_config";
  for (const bad of [{ key: "BAD" }, { category: "invalid" }, { category: "release" },
    { value: { limit: 0, text: "测".repeat(11000) } }, ...[-1, 1.2, 10001, "0", null].map(limit => ({ value: { limit } }))]) {
    await assert.rejects(run(action, { ...config, ...bad }), { status: 400 });
  }
  await run(action, config, { ...admin, role: "owner" });
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].p_audit, { category: "ai_quota", limit: 0 });
});

test("session, overview and read-only lists", async () => {
  const { run, writes } = fixture();
  assert.deepEqual(await run("session.me"), { actor: admin, env: { mcpEndpoint: "https://mcp.example.org/mcp", defaultLimit: 35,
    weekStart: "2027-01-04", resetAt: "2027-01-11T00:00:00+08:00" } });
  assert.equal((await run("overview.summary")).failedEvents, 1);
  for (const action of ["ops.get_config", "ops.list_audit_logs", "extensions.list_submissions"]) {
    assert.equal((await run(action)).total, 1);
  }
  await assert.rejects(run("unknown"), { status: 400 });
  assert.deepEqual(writes, []);
});

test("probe blocks non-public destinations before connecting, including mixed DNS answers", async () => {
  const { run, deps } = fixture();
  for (const endpoint of ["http://example.org", "https://a:b@example.org", "https://localhost", "https://127.1",
    "https://2130706433", "https://[::1]", "https://8.8.8.8", "https://x.local", "https://x.internal",
    "https://x.test", "https://x.invalid", "https://example.org:8080"]) {
    await assert.rejects(run("devtools.probe_mcp", { endpoint }), { status: 400 });
  }
  for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "fc00::1", "::ffff:127.0.0.1"]) {
    deps.resolve = async () => ["1.1.1.1", ip];
    await assert.rejects(run("devtools.probe_mcp"), { status: 400 });
  }
});

test("probe pins the address and never returns or persists credentials, including on errors", async () => {
  const { run, deps, writes } = fixture();
  const bearerToken = "secret-token";
  for (const mode of ["metadata", "initialize", "tools_list"]) {
    deps.request = async (url, address, token, body, signal) => {
      assert.equal(address, "1.1.1.1");
      assert.equal(signal.aborted, false);
      assert.equal(token, mode === "metadata" ? "" : bearerToken);
      if (mode === "metadata") assert.equal(url.pathname, "/.well-known/oauth-protected-resource");
      else assert.equal(JSON.parse(body).method, mode === "initialize" ? "initialize" : "tools/list");
      return { status: 200 };
    };
    const result = await run("devtools.probe_mcp", { mode, bearerToken });
    assert.equal(result.ok, true);
    assert.equal(result.status, 200);
    assert.ok(Number.isFinite(result.latencyMs));
  }
  deps.request = async () => { throw new Error(bearerToken); };
  await assert.rejects(run("devtools.probe_mcp", { mode: "initialize", bearerToken }), { status: 502, message: "Probe failed" });
  assert.deepEqual(writes, []);
});

test("optional package URL, role-bound transitions and conflict propagation", async () => {
  const { run, deps, writes } = fixture();
  const input = { extensionId: "abc", kind: "theme", name: "A", version: "1.0.0", apiVersion: 1,
    author: "A", sha256: "a".repeat(64), manifest: {} };
  for (const packageUrl of [undefined, ""]) {
    await run("extensions.create_submission", { ...input, packageUrl });
    assert.equal((writes.at(-1)?.p_values as Row).package_url, "");
  }
  for (const packageUrl of ["https://127.0.0.1", "https://a.local", "https://a.test", "https://user@example.org"]) {
    await assert.rejects(run("extensions.create_submission", { ...input, packageUrl }), { status: 400 });
  }
  for (const status of ["pending", "approved", "rejected", "published", "archived"]) {
    const params = { submissionId: userId, status, actor_role: "owner" };
    await run("extensions.review_submission", params);
    assert.equal((writes.at(-1)?.p_values as Row).actor_role, "admin");
    if (!["approved", "rejected"].includes(status)) {
      await assert.rejects(run("extensions.review_submission", params, reviewer), { status: 403 });
    }
  }
  deps.write = async () => { throw Object.assign(new Error(), { status: 409 }); };
  await assert.rejects(run("extensions.review_submission", { submissionId: userId, status: "rejected" }, reviewer), { status: 409 });
});

test("overview aggregates, diagnostic display columns and override reason", async () => {
  const { run, deps } = fixture();
  assert.deepEqual(await run("overview.summary"), { weekStart: "2027-01-04", resetAt: "2027-01-11T00:00:00+08:00",
    failedEvents: 1, activeMcpTokens: 2, errorCalendars: 3, errorBridges: 4, activeOverrides: 5, weeklyAiChats: 6 });
  deps.users = async () => [{ reason: "temporary" }];
  assert.equal(((await run("users.list")).users as Row[])[0].reason, "temporary");
  const snap = await run("diagnostics.mcp_and_cloud");
  for (const [name, fields] of Object.entries({ tokens: ["name", "token_prefix"], calendars: ["name", "display_url"],
    bridges: ["device_id", "device_name"] })) {
    for (const field of fields) assert.ok(field in (snap[name] as { rows: Row[] }).rows[0]);
  }
});

test("only trusted paths expose bounded probe summaries without secrets", async () => {
  const { run, deps } = fixture();
  const bearerToken = "never-share";
  for (const mode of ["metadata", "initialize", "tools_list"]) {
    for (const endpoint of [deps.mcpEndpoint, "https://other.example.org/mcp", "https://mcp.example.org/mcp/other"]) {
      const trusted = endpoint === deps.mcpEndpoint || (mode === "metadata" && endpoint.startsWith(deps.mcpEndpoint));
      deps.request = async (_url, _ip, _token, _body, _signal, readJson) => {
        assert.equal(readJson, trusted);
        return { status: 200, json: { resource: "r", authorization_servers: ["a", bearerToken],
          result: { protocolVersion: "1", serverInfo: { name: "N", version: "1", secret: bearerToken },
            tools: [{ name: "list" }, { name: bearerToken }] } } };
      };
      const result = await run("devtools.probe_mcp", { mode, endpoint, bearerToken });
      const { latencyMs, status, ok, ...extra } = result;
      assert.ok(Number.isFinite(latencyMs) && status === 200 && ok);
      assert.deepEqual(extra, !trusted ? {} : mode === "metadata" ? { resource: "r", authorizationServers: ["a"] }
        : mode === "initialize" ? { protocolVersion: "1", serverInfo: { name: "N", version: "1" } }
        : { toolCount: 1, toolNames: ["list"] });
      assert.ok(!JSON.stringify(result).includes(bearerToken));
    }
  }
});

test("Edge entry verifies JWT and admin membership before consuming the request", () => {
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  const jwt = source.indexOf("service.auth.getUser(jwt)");
  const actor = source.indexOf("resolveAdminActor(user");
  const reject = source.indexOf("if (!actor)");
  const parse = source.indexOf("await readBody(req)");
  assert.ok(jwt >= 0 && jwt < actor && actor < reject && reject < parse);
});

test("status-only transport stops at the first line and bounded mode rejects an oversized chunk", async () => {
  const line = "HTTP/1.1 200 OK\r\n";
  const bytes = new TextEncoder().encode(line + "Transfer-Encoding: chunked\r\n\r\n4001\r\n");
  for (const statusOnly of [true, false]) {
    let offset = 0;
    const conn = {
      async read(buf: Uint8Array) {
        const part = bytes.subarray(offset, offset + buf.length);
        buf.set(part);
        offset += part.length;
        return part.length || null;
      },
      async write(buf: Uint8Array) { return buf.length; },
      close() {},
    };
    const result = await pinnedHttpRequest(new URL("https://example.org"), "1.1.1.1", new AbortController().signal,
      { connect: async () => conn, startTls: async () => conn },
      { statusOnly, maxBodyBytes: 16384, request: new Uint8Array([1]) });
    if (statusOnly) assert.equal(offset, line.length);
    else await assert.rejects(result[Symbol.asyncIterator]().next(), /too large/);
    result.destroy();
  }
});

test("probe reads only the first SSE data line, including split UTF-8, and fails closed", async () => {
  async function* parts(text: string) {
    for (const byte of new TextEncoder().encode(text)) yield Uint8Array.of(byte);
    throw new Error("stream still open");
  }
  const type = "text/event-stream; charset=utf-8";
  assert.deepEqual(await readProbeBody(200, type, parts(': ping\r\nevent: message\r\ndata: {"result":"测试"}\r\n')),
    { status: 200, json: { result: "测试" } });
  assert.deepEqual(await readProbeBody(200, type, parts("data: invalid\ndata: {}\n")), { status: 200 });
  assert.deepEqual(await readProbeBody(200, type, parts("data: " + " ".repeat(16384) + "{}\n")), { status: 200 });
});
