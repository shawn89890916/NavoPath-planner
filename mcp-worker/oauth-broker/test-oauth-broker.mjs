import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kCurrentWorker, Miniflare, Response } from "../node_modules/miniflare/dist/src/index.js";

const cfg = JSON.parse(readFileSync(new URL("./wrangler.oauth-broker.jsonc", import.meta.url), "utf8"));
const userId = "33b995cd-fb50-4536-8cd2-e5bde9cc261f";
const prefixedUserId = `qbfqiruwgyaxbzdyshdf_${userId}`;

// Append a mock McpTaskDataEntrypoint onto the bundled test script so we can bind
// MCP_TASK_SERVICE to kCurrentWorker in single-worker Miniflare mode.
const mockTaskServiceCode = `
import { WorkerEntrypoint as __MockWorkerEntrypoint } from "cloudflare:workers";
export class McpTaskDataEntrypoint extends __MockWorkerEntrypoint {
  async execute(grant, operation, mode) {
    if (!grant || !grant.clientId || !grant.userId.startsWith("qbfqiruwgyaxbzdyshdf_")) {
      throw new Error("Invalid grant");
    }
    return { applied: true, clientId: grant.clientId, mode, operation };
  }
}
`;

const mf = new Miniflare({
  name: "navopath-mcp-selfserve",
  modules: true,
  script: readFileSync(process.argv[2], "utf8") + "\n" + mockTaskServiceCode,
  compatibilityDate: "2026-06-24",
  compatibilityFlags: cfg.compatibility_flags,
  kvNamespaces: ["OAUTH_KV"],
  durableObjects: { RECEIPTS: { className: "Receipt", useSQLite: true } },
  serviceBindings: {
    MCP_TASK_SERVICE: { name: kCurrentWorker, entrypoint: "McpTaskDataEntrypoint" },
  },
  bindings: {
    ...cfg.vars,
  },
  outboundService: async (req) => {
    const url = new URL(req.url);
    if (url.origin === "https://qbfqiruwgyaxbzdyshdf.supabase.co" && url.pathname === "/auth/v1/user") {
      if (req.headers.get("authorization") === "Bearer user-jwt") {
        return Response.json({ id: userId, is_anonymous: false, role: "authenticated" });
      }
      return new Response(null, { status: 401 });
    }
    if (url.href === "https://chatgpt.com/oauth/client.json") {
      return Response.json({
        client_id: "https://chatgpt.com/oauth/client.json",
        client_name: "ChatGPT",
        redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      });
    }
    return new Response("blocked", { status: 503 });
  },
});

async function pkce() {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { verifier, challenge };
}

try {
  // 1. Metadata advertises both DCR and CIMD
  const metaRes = await mf.dispatchFetch("https://mcp-beta.navopath.com/.well-known/oauth-authorization-server/mcp-connect");
  assert.equal(metaRes.status, 200);
  const meta = await metaRes.json();
  assert.equal(meta.registration_endpoint, "https://mcp-beta.navopath.com/mcp-connect/register");
  assert.equal(meta.client_id_metadata_document_supported, true);
  assert.deepEqual(meta.token_endpoint_auth_methods_supported, ["none", "client_secret_post", "client_secret_basic"]);

  // 2. Dynamic Client Registration for Muse custom scheme
  const regRes = await mf.dispatchFetch("https://mcp-beta.navopath.com/mcp-connect/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Muse",
      redirect_uris: ["muse://oauth/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  assert.equal(regRes.status, 201, await regRes.clone().text());
  const client = await regRes.json();
  assert.ok(client.client_id);

  // 3. Muse GET /authorize without scope or resource -> 303 to consent page
  const { verifier, challenge } = await pkce();
  const authQuery = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: "muse://oauth/callback",
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "muse-state-1",
  });
  const redirectRes = await mf.dispatchFetch(`https://mcp-beta.navopath.com/mcp-connect/authorize?${authQuery}`, { redirect: "manual" });
  assert.equal(redirectRes.status, 303, await redirectRes.clone().text());
  assert.match(redirectRes.headers.get("location") || "", /^https:\/\/mcp-beta\.navopath\.com\/app\/mcp\/consent\?/);

  // 4. Signed-in user fetches consent details
  const consentRes = await mf.dispatchFetch(`https://mcp-beta.navopath.com/mcp-connect/authorize?${authQuery}`, {
    headers: { authorization: "Bearer user-jwt" },
  });
  assert.equal(consentRes.status, 200, await consentRes.clone().text());
  const consent = await consentRes.json();
  assert.equal(consent.client, "Muse");
  assert.equal(consent.redirectPrefix, "muse://oauth/callback");

  // 5. User approves consent (forwarding the CSRF cookie issued by beginConsent)
  const consentCookie = (consentRes.headers.get("set-cookie") || "").split(";")[0];
  const approveRes = await mf.dispatchFetch(`https://mcp-beta.navopath.com/mcp-connect/authorize?${authQuery}`, {
    method: "POST",
    headers: {
      authorization: "Bearer user-jwt",
      origin: "https://mcp-beta.navopath.com",
      ...(consentCookie ? { cookie: consentCookie } : {}),
    },
    body: new URLSearchParams({ handle: consent.handle, decision: "allow" }),
  });
  assert.equal(approveRes.status, 200, await approveRes.clone().text());
  const approved = await approveRes.json();
  const code = new URL(approved.redirect).searchParams.get("code");
  assert.ok(code);

  // 6. Token exchange without explicit resource parameter
  const tokenRes = await mf.dispatchFetch("https://mcp-beta.navopath.com/mcp-connect/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.client_id,
      redirect_uri: "muse://oauth/callback",
      code,
      code_verifier: verifier,
    }),
  });
  assert.equal(tokenRes.status, 200, await tokenRes.clone().text());
  const tokens = await tokenRes.json();
  assert.ok(tokens.access_token.startsWith(prefixedUserId + ":"));

  // 7. MCP bidirectional tools/list and create_task via service binding
  const mcpCall = async (method, params = {}) => {
    const res = await mf.dispatchFetch("https://connect.navopath.com/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()).result;
  };
  const listed = await mcpCall("tools/list");
  const toolNames = new Set(listed.tools.map((t) => t.name));
  for (const name of ["check_connection", "list_tasks", "list_calendar", "get_task", "list_projects", "create_project", "create_task", "update_task", "reschedule_task", "delete_task"]) {
    assert(toolNames.has(name), `Missing OAuth MCP tool ${name}`);
  }
  const createOut = await mcpCall("tools/call", {
    name: "create_task",
    arguments: { title: "Muse task", date: "2026-12-22", startTime: "09:00", durationMinutes: 30, idempotencyKey: "muse-oauth-create-1" },
  });
  assert.equal(createOut.isError, undefined, JSON.stringify(createOut));
  const payload = JSON.parse(createOut.content[0].text);
  assert.equal(payload.clientId, client.client_id);

  // 8. ChatGPT CIMD check (redirect to consent)
  const chatGptQuery = new URLSearchParams({
    client_id: "https://chatgpt.com/oauth/client.json",
    redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: "https://connect.navopath.com/mcp",
    scope: "planner:tasks-schedule",
  });
  const chatGptRes = await mf.dispatchFetch(`https://mcp-beta.navopath.com/mcp-connect/authorize?${chatGptQuery}`, { redirect: "manual" });
  assert.equal(chatGptRes.status, 303, await chatGptRes.clone().text());

  // 9. Status lists Muse; disconnect revokes Muse
  const statusBefore = await (await mf.dispatchFetch("https://mcp-beta.navopath.com/mcp-connect/status", {
    headers: { authorization: "Bearer user-jwt" },
  })).json();
  assert.equal(statusBefore.authorized, true);
  assert.equal(statusBefore.clients[0].name, "Muse");

  const disconnectRes = await mf.dispatchFetch("https://mcp-beta.navopath.com/mcp-connect/disconnect", {
    method: "POST",
    headers: { authorization: "Bearer user-jwt", origin: "https://mcp-beta.navopath.com" },
  });
  assert.equal(disconnectRes.status, 200);

  const afterRevoke = await mf.dispatchFetch("https://connect.navopath.com/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${tokens.access_token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  assert.equal(afterRevoke.status, 401);
  console.log("PASS oauth-broker metadata, Muse DCR, custom-scheme redirect, bidirectional MCP, ChatGPT CIMD, disconnect");
} finally {
  await mf.dispose();
}
