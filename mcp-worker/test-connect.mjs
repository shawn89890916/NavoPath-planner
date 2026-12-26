import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Miniflare, Response } from "miniflare";

const cfg = JSON.parse(readFileSync(new URL("./wrangler.connect.jsonc", import.meta.url), "utf8"));
assert(!cfg.queues && !cfg.triggers && !cfg.routes);
const id = "12345678-1234-4234-a234-123456789abc";
const capsinId = "36260d1b-7671-4d76-9458-34b189d2e224";
const lockedToken = "nvp_" + "c".repeat(64);
const lockedHash = createHash("sha256").update(lockedToken).digest("hex");
const origin = "https://connect.navopath.com";
const fake = "sb_secret_fixture";
const bad = [];
let lookups = 0;
let fullProfileReads = 0;
let metaProfileReads = 0;

let capsinState = {
  workspace_id: capsinId,
  title: "Capsin",
  icon: "briefcase",
  is_default: false,
  data: {
    projects: [{ id: "proj-capsin", title: "Capsin Only", order: 0 }],
    tasks: [{ id: "task-capsin", title: "Capsin Secret Task", projectId: "proj-capsin", completed: false }],
    events: [],
  },
  settings: {},
  revision: 2,
  updated_at: "2026-12-26T00:00:00Z",
};

let profileState = {
  data: {
    tasks: [
      {
        id: "task-native",
        title: "Native Task",
        notes: "",
        dueDate: "2026-12-21",
        category: "personal",
        priority: "medium",
        goalId: "",
        completed: false,
        createdAt: "2026-12-20T00:00:00Z",
        updatedAt: "2026-12-20T00:00:00Z",
      },
    ],
    projects: [],
    events: [
      { id: "fixture", title: "Preview", date: "2026-12-15", startTime: "10:00", endTime: "11:00" },
    ],
  },
  settings: {},
  revision: 7,
  updated_at: "2026-12-21T13:26:26Z",
};

const mf = new Miniflare({
  modules: true,
  script: readFileSync(process.argv[2], "utf8"),
  compatibilityDate: cfg.compatibility_date,
  compatibilityFlags: cfg.compatibility_flags,
  durableObjects: { MCP_OBJECT: { className: "NavoPathMCP", useSQLite: true } },
  bindings: { ...cfg.vars, SUPABASE_SERVICE_ROLE_KEY: fake },
  outboundService: async (r) => {
    const u = new URL(r.url);
    lookups++;
    if (u.origin !== cfg.vars.SUPABASE_URL || r.headers.get("apikey") !== fake || r.headers.has("authorization")) {
      bad.push(`wrong project/headers: ${u.origin} auth=${r.headers.has("authorization")}`);
    }
    const table = u.pathname.slice("/rest/v1/".length);
    if (table === "dayflow_profiles") {
      const select = u.searchParams.get("select") || "";
      if (select.includes("data")) {
        fullProfileReads++;
        return Response.json([profileState]);
      }
      metaProfileReads++;
      return Response.json([{ revision: profileState.revision, updated_at: profileState.updated_at }]);
    }
    if (table === "rpc/save_dayflow_profile_as_service_ack") {
      const body = await r.json();
      if (body.expected_revision !== profileState.revision) {
        return Response.json({ message: "PROFILE_REVISION_CONFLICT" }, { status: 409 });
      }
      profileState = {
        data: body.next_data,
        settings: body.next_settings,
        revision: profileState.revision + 1,
        updated_at: new Date(Date.parse(profileState.updated_at) + 1000).toISOString(),
      };
      return Response.json([{ revision: profileState.revision }]);
    }
    if (table === "rpc/apply_navopath_cloud_change_set") {
      const body = await r.json();
      profileState = {
        ...profileState,
        data: body.next_data,
        revision: profileState.revision + 1,
        updated_at: new Date(Date.parse(profileState.updated_at) + 1000).toISOString(),
      };
      return Response.json([{ id: "change-1", revision: profileState.revision }]);
    }
    if (table === "rpc/list_user_workspaces_as_service") {
      return Response.json([
        { id: null, title: "", icon: "home", is_default: true, revision: profileState.revision },
        { id: capsinId, title: "Capsin", icon: "briefcase", is_default: false, revision: capsinState.revision },
      ]);
    }
    if (table === "rpc/read_navopath_space_as_service") {
      const body = await r.json();
      if (body.target_workspace_id === capsinId) {
        return Response.json([capsinState]);
      }
      if (body.target_workspace_id === null) {
        return Response.json([{ workspace_id: null, title: "", icon: "home", is_default: true, ...profileState }]);
      }
      return Response.json([]);
    }
    if (table === "rpc/save_navopath_space_as_service_ack") {
      const body = await r.json();
      if (body.target_workspace_id === capsinId) {
        capsinState = { ...capsinState, data: body.next_data, settings: body.next_settings, revision: capsinState.revision + 1 };
        return Response.json([{ revision: capsinState.revision }]);
      }
      return Response.json({ message: "Workspace not found" }, { status: 404 });
    }
    if (table === "navopath_calendar_tokens") {
      return Response.json([{ id, user_id: id, last_used_at: new Date().toISOString() }]);
    }
    if (table === "navopath_mcp_tokens") {
      const hashFilter = u.searchParams.get("token_hash") || "";
      if (hashFilter === `eq.${lockedHash}`) {
        return Response.json([{ id: "tok-capsin", user_id: id, scope_mode: "workspace", workspace_id: capsinId, last_used_at: new Date().toISOString() }]);
      }
      return Response.json([{ id, user_id: id, scope_mode: "all", workspace_id: null, last_used_at: new Date().toISOString() }]);
    }
    if (table === "navopath_caldav_credentials") {
      return Response.json([{ user_id: id, timezone: "Asia/Shanghai" }]);
    }
    if (table === "rpc/exchange_navopath_sp_pairing_code") {
      return Response.json([{ pair_id: id }]);
    }
    bad.push(table);
    return new Response(null, { status: 503 });
  },
});

const req = (p, opts) => mf.dispatchFetch(origin + p, opts);

try {
  for (const path of ["/api/sync/status", "/api/notifications", "/api/workspace-events", "/api/super-productivity/unknown", "/api/sync/snapshot", "/other"]) {
    assert.equal((await req(path)).status, 404);
  }
  const meta = await (await req("/.well-known/oauth-protected-resource")).json();
  assert.equal(meta.resource, origin + "/mcp");
  assert.deepEqual(meta.authorization_servers, ["https://mcp-beta.navopath.com/mcp-connect"]);
  assert.deepEqual(meta.scopes_supported, ["planner:tasks-schedule"]);
  assert.equal(lookups, 0);

  const path = "/calendar/nvc_" + "a".repeat(64) + ".ics";
  const feed = await req(path);
  assert.equal(feed.status, 200);
  assert.match(await feed.text(), /SUMMARY:Preview/);
  const fullBeforeHead = fullProfileReads;
  assert.equal((await req(path, { method: "HEAD" })).status, 200);
  assert.equal((await req(path, { headers: { "if-none-match": feed.headers.get("etag") } })).status, 304);
  assert.equal(fullProfileReads, fullBeforeHead, "HEAD and 304 must not fetch full profile data");

  const options = await req("/caldav/", { method: "OPTIONS" });
  assert.equal(options.headers.get("NavoPath-Calendar-Version"), "native-tasks-2");

  const password = "nvd_" + "a".repeat(64);
  const davAuth = "Basic " + btoa(id + ":" + password);
  const dav = await req("/caldav/calendars/" + id + "/navopath/", {
    method: "PROPFIND",
    headers: { depth: "1", authorization: davAuth },
  });
  assert.equal(dav.status, 207);
  const davXml = await dav.text();
  assert.match(davXml, /<cs:getctag>native-tasks-2-7<\/cs:getctag>/);
  assert.match(davXml, /event-navo-[a-f0-9]{64}\.ics/);
  assert.doesNotMatch(davXml, /password_hash|nvd_|sb_secret_/);

  const movedIcs = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple//iPad//EN", "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE", "TZID:GMT+0800", "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800", "TZOFFSETTO:+0800", "TZNAME:GMT+8", "DTSTART:19700101T000000",
    "END:STANDARD", "END:VTIMEZONE",
    "BEGIN:VEVENT", "UID:moved-apple-1", "DTSTAMP:20261221T010000Z",
    "DTSTART;TZID=GMT+0800:20261221T140000", "DTEND;TZID=GMT+0800:20261221T150000",
    "SUMMARY:Moved Apple Event",
    'ORGANIZER;CN="Owner":mailto:owner@icloud.com',
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const movedPut = await req("/caldav/calendars/" + id + "/navopath/moved-apple-1.ics", {
    method: "PUT",
    headers: { authorization: davAuth, "If-None-Match": "*" },
    body: movedIcs,
  });
  assert.equal(movedPut.status, 201);
  assert.ok(profileState.data.tasks.some((t) => t.title === "Moved Apple Event"));

  const sp = await req("/api/super-productivity/exchange", {
    method: "POST",
    body: JSON.stringify({ code: "nvp_sp_v2_" + "a".repeat(64) }),
  });
  assert.match((await sp.json()).token, /^nvs_v2_[a-f0-9]{64}$/);
  console.log("PASS metadata, 404, ICS GET/HEAD/304, CalDAV native-tasks-2 + iCloud move, SP exchange");

  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer nvp_" + "b".repeat(64),
  };
  async function rpc(method, params = {}) {
    const r = await req("/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const body = await r.text();
    assert.equal(r.status, 200, body.slice(0, 250));
    if (r.headers.has("mcp-session-id")) headers["mcp-session-id"] = r.headers.get("mcp-session-id");
    return JSON.parse(body.match(/^data: (.+)$/m)?.[1] ?? body).result;
  }
  await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  const { tools } = await rpc("tools/list");
  const names = new Set(tools.map((t) => t.name));
  for (const required of ["list_tasks", "list_calendar", "create_task", "update_task", "reschedule_task", "delete_task", "create_project"]) {
    assert(names.has(required), `Missing tool ${required}`);
  }
  for (const excluded of ["sync_get_snapshot", "sync_merge_snapshot", "sync_report_status", "get_workspace_events", "ingest_workspace_event", "send_notification", "configure_cloud_assistant"]) {
    assert(!names.has(excluded), `Unexpected infra tool ${excluded}`);
  }
  const fullBeforeSummary = fullProfileReads;
  const summary = await rpc("tools/call", { name: "get_workspace_summary", arguments: {} });
  assert(!summary.isError);
  const fullAfterFirstSummary = fullProfileReads;
  const summaryRepeat = await rpc("tools/call", { name: "get_workspace_summary", arguments: {} });
  assert(!summaryRepeat.isError);
  assert.equal(fullProfileReads, fullAfterFirstSummary, "Repeated MCP read at unchanged revision must hit cache");
  assert.ok(fullAfterFirstSummary <= fullBeforeSummary + 1, "First MCP read should fetch at most once");
  const created = await rpc("tools/call", {
    name: "create_task",
    arguments: { title: "MCP Write Test", date: "2026-12-22", startTime: "10:00", durationMinutes: 30, idempotency_key: "test-connect-create-1" },
  });
  assert(!created.isError, JSON.stringify(created));
  assert.ok(profileState.data.tasks.some((t) => t.title === "MCP Write Test"));
  const summaryAfterWrite = await rpc("tools/call", { name: "get_workspace_summary", arguments: {} });
  assert(!summaryAfterWrite.isError);
  const summaryText = summaryAfterWrite.content?.[0]?.text || "";
  assert.match(summaryText, /"openTasks"\s*:\s*3/, `Expected bumped revision cache miss to show 3 openTasks, got: ${summaryText}`);

  // Verify a workspace-locked token only sees and reads its bound workspace (Capsin)
  const lockedHeaders = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: `Bearer ${lockedToken}`,
  };
  async function lockedRpc(method, params = {}) {
    const r = await req("/mcp", { method: "POST", headers: lockedHeaders, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }) });
    const body = await r.text();
    assert.equal(r.status, 200, body.slice(0, 250));
    if (r.headers.has("mcp-session-id")) lockedHeaders["mcp-session-id"] = r.headers.get("mcp-session-id");
    return JSON.parse(body.match(/^data: (.+)$/m)?.[1] ?? body).result;
  }
  await lockedRpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "capsin-test", version: "1" } });
  const lockedSpaces = await lockedRpc("tools/call", { name: "list_workspaces", arguments: {} });
  assert(!lockedSpaces.isError, JSON.stringify(lockedSpaces));
  const lockedSpacesJson = JSON.parse(lockedSpaces.content[0].text);
  assert.equal(lockedSpacesJson.scope.mode, "workspace");
  assert.equal(lockedSpacesJson.scope.locked, true);
  assert.equal(lockedSpacesJson.workspaces.length, 1);
  assert.equal(lockedSpacesJson.workspaces[0].id, capsinId);
  assert.equal(lockedSpacesJson.workspaces[0].title, "Capsin");

  const lockedProjects = await lockedRpc("tools/call", { name: "list_projects", arguments: {} });
  assert(!lockedProjects.isError, JSON.stringify(lockedProjects));
  const lockedProjectsJson = JSON.parse(lockedProjects.content[0].text);
  assert.equal(lockedProjectsJson.workspaceId, capsinId);
  assert.equal(lockedProjectsJson.projects.length, 1);
  assert.equal(lockedProjectsJson.projects[0].title, "Capsin Only");

  const lockedTasks = await lockedRpc("tools/call", { name: "list_tasks", arguments: {} });
  assert(!lockedTasks.isError, JSON.stringify(lockedTasks));
  const lockedTasksJson = JSON.parse(lockedTasks.content[0].text);
  assert.equal(lockedTasksJson.workspaceId, capsinId);
  assert.equal(lockedTasksJson.tasks.length, 1);
  assert.equal(lockedTasksJson.tasks[0].title, "Capsin Secret Task");

  const forbiddenDefault = await lockedRpc("tools/call", { name: "list_projects", arguments: { workspaceId: "default" } });
  assert.equal(forbiddenDefault.isError, true);
  assert.match(forbiddenDefault.content?.[0]?.text || "", /WORKSPACE_SCOPE_FORBIDDEN/);

  assert.deepEqual(bad, []);
  console.log("PASS MCP bidirectional tools, profile cache hit & invalidation, Capsin locked-workspace isolation, isolated apikey-only fetch", { lookups, fullProfileReads, metaProfileReads });
} finally {
  await mf.dispose();
}
