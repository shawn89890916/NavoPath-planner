// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import {
  assertNotLockedToCustomWorkspace,
  authenticateMcpToken,
  filterWorkspacesForScope,
  listUserWorkspaces,
  readWorkspaceProfile,
  resetWorkspaceRpcCacheForTests,
  resolveAndReadWorkspace,
  resolveTargetWorkspace,
  saveWorkspaceProfileAck,
} from "./workspaces.ts";
import {
  batchUpdateTasks,
  confirmChange,
  getActivityHistory,
  getChangesSince,
  undoChange,
} from "./cloudAssistant.ts";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const SPACE_A = "11111111-1111-4111-8111-111111111111";
const SPACE_B = "22222222-2222-4222-8222-222222222222";
const FOREIGN_SPACE = "99999999-9999-4999-8999-999999999999";

function mockWorkspacesDb() {
  return async (path: string) => {
    if (path === "rpc/list_user_workspaces_as_service") {
      return Response.json([
        { id: null, title: "Home", icon: "home", is_default: true, revision: 3 },
        { id: SPACE_A, title: "Research", icon: "book", is_default: false, revision: 5 },
        { id: SPACE_B, title: "Studio", icon: "briefcase", is_default: false, revision: 2 },
      ]);
    }
    if (path.startsWith("dayflow_profiles?")) {
      return Response.json([{ settings: { defaultWorkspaceMeta: { title: "Home", icon: "home" } } }]);
    }
    if (path.startsWith(`navopath_workspaces?`) && path.includes(`id=eq.${SPACE_A}`)) {
      return Response.json([{ id: SPACE_A, title: "Research", icon: "book" }]);
    }
    if (path.startsWith(`navopath_workspaces?`)) {
      return Response.json([]);
    }
    return Response.json({ message: `Unexpected path: ${path}` }, { status: 404 });
  };
}

test("listUserWorkspaces returns default and custom spaces", async () => {
  resetWorkspaceRpcCacheForTests();
  const spaces = await listUserWorkspaces(mockWorkspacesDb(), USER_ID);
  assert.deepEqual(spaces, [
    { id: "default", title: "Home", icon: "home", isDefault: true },
    { id: SPACE_A, title: "Research", icon: "book", isDefault: false },
    { id: SPACE_B, title: "Studio", icon: "briefcase", isDefault: false },
  ]);
});

test("resolveTargetWorkspace enforces all, default, and locked-workspace token scopes", async () => {
  resetWorkspaceRpcCacheForTests();
  const db = mockWorkspacesDb();

  // All scope: omitted -> default, "default" -> default, owned UUID -> custom space
  const allProps = { userId: USER_ID, scopeMode: "all" as const, boundWorkspaceId: null };
  assert.equal((await resolveTargetWorkspace(db, allProps)).key, "default");
  assert.equal((await resolveTargetWorkspace(db, allProps, "default")).workspaceId, null);
  const resolvedA = await resolveTargetWorkspace(db, allProps, SPACE_A);
  assert.equal(resolvedA.workspaceId, SPACE_A);
  assert.equal(resolvedA.title, "Research");
  assert.equal(resolvedA.isDefault, false);

  // Foreign UUID -> Workspace not found
  await assert.rejects(resolveTargetWorkspace(db, allProps, FOREIGN_SPACE), /Workspace not found/);
  // Invalid format -> Invalid workspaceId
  await assert.rejects(resolveTargetWorkspace(db, allProps, "not-a-uuid"), /Invalid workspaceId/);

  // Default-only token rejects custom spaces
  const defaultProps = { userId: USER_ID, scopeMode: "default" as const, boundWorkspaceId: null };
  assert.equal((await resolveTargetWorkspace(db, defaultProps)).key, "default");
  await assert.rejects(resolveTargetWorkspace(db, defaultProps, SPACE_A), /WORKSPACE_SCOPE_FORBIDDEN/);

  // Single-workspace token enforces bound workspace
  const wsProps = { userId: USER_ID, scopeMode: "workspace" as const, boundWorkspaceId: SPACE_A };
  assert.equal((await resolveTargetWorkspace(db, wsProps)).workspaceId, SPACE_A);
  assert.equal((await resolveTargetWorkspace(db, wsProps, SPACE_A)).key, SPACE_A);
  await assert.rejects(resolveTargetWorkspace(db, wsProps, "default"), /WORKSPACE_SCOPE_FORBIDDEN/);
  await assert.rejects(resolveTargetWorkspace(db, wsProps, SPACE_B), /WORKSPACE_SCOPE_FORBIDDEN/);

  // Invalid workspace-scoped token missing boundWorkspaceId fails closed
  const brokenProps = { userId: USER_ID, scopeMode: "workspace" as const, boundWorkspaceId: null };
  await assert.rejects(resolveTargetWorkspace(db, brokenProps), /WORKSPACE_SCOPE_FORBIDDEN/);

  // filterWorkspacesForScope hides out-of-scope spaces
  const all = await listUserWorkspaces(db, USER_ID);
  assert.deepEqual(filterWorkspacesForScope(all, defaultProps).map((s) => s.id), ["default"]);
  assert.deepEqual(filterWorkspacesForScope(all, wsProps).map((s) => s.id), [SPACE_A]);
  assert.deepEqual(filterWorkspacesForScope(all, allProps).map((s) => s.id), ["default", SPACE_A, SPACE_B]);
});

test("readWorkspaceProfile and saveWorkspaceProfileAck use unified service RPCs", async () => {
  resetWorkspaceRpcCacheForTests();
  const calls: Array<{ path: string; body: any }> = [];
  const db = async (path: string, init?: RequestInit) => {
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (path === "rpc/read_navopath_space_as_service") {
      return Response.json([{ workspace_id: SPACE_A, data: { tasks: [] }, settings: { language: "zh" }, revision: 5 }]);
    }
    if (path === "rpc/save_navopath_space_as_service_ack") {
      return Response.json([{ revision: 6 }]);
    }
    return Response.json({}, { status: 404 });
  };

  const loaded = await readWorkspaceProfile(db, USER_ID, SPACE_A);
  assert.equal(loaded.revision, 5);
  assert.equal(calls[0].body.target_workspace_id, SPACE_A);

  const saved = await saveWorkspaceProfileAck(db, USER_ID, SPACE_A, loaded, { data: { tasks: [{ id: "t1" }] } });
  assert.equal(saved.revision, 6);
  assert.equal(calls[1].body.target_workspace_id, SPACE_A);
  assert.equal(calls[1].body.expected_revision, 5);
});

test("batchUpdateTasks, undoChange, confirmChange, getChangesSince, getActivityHistory operate on custom workspace", async (t) => {
  resetWorkspaceRpcCacheForTests();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  const env = { SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
  let spaceRevision = 5;
  let storedTask: any = {
    id: "task-sub-1",
    title: "Draft paper",
    dueDate: "2026-12-30",
    completed: false,
    scheduleLocked: true,
    estimatedHours: 1,
    timelineRecords: [],
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  };
  let changeSetRow: any = null;
  const recordedBodies: Array<{ url: string; body: any }> = [];

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    recordedBodies.push({ url, body });

    if (url.endsWith("/rpc/read_navopath_space_as_service")) {
      assert.equal(body.target_workspace_id, SPACE_A);
      return Response.json([{ workspace_id: SPACE_A, data: { tasks: [storedTask] }, settings: {}, revision: spaceRevision }]);
    }
    if (url.endsWith("/rpc/apply_navopath_cloud_change_set")) {
      assert.equal(body.target_workspace_id, SPACE_A);
      spaceRevision += 1;
      changeSetRow = {
        id: "33333333-3333-4333-8333-333333333333",
        workspace_id: SPACE_A,
        change_cursor: 10,
        status: "applied",
        applied_revision: spaceRevision,
        undo_expires_at: new Date(Date.now() + 60_000).toISOString(),
        inverse_operations: body.next_inverse_operations,
      };
      storedTask = body.next_data.tasks[0];
      return Response.json([{ change_set_id: changeSetRow.id, change_cursor: 10, status: "applied", revision: spaceRevision, duplicate: false }]);
    }
    if (url.endsWith("/rpc/record_navopath_pending_change_set")) {
      assert.equal(body.target_workspace_id, SPACE_A);
      changeSetRow = {
        id: "44444444-4444-4444-8444-444444444444",
        workspace_id: SPACE_A,
        change_cursor: 11,
        status: "pending_confirmation",
        base_revision: spaceRevision,
        changes: body.next_changes,
      };
      return Response.json([{ change_set_id: changeSetRow.id, change_cursor: 11, status: "pending_confirmation", duplicate: false }]);
    }
    if (url.endsWith("/rpc/undo_navopath_cloud_change_set")) {
      assert.equal(body.target_workspace_id, SPACE_A);
      spaceRevision += 1;
      changeSetRow.status = "undone";
      return Response.json([{ change_set_id: body.target_change_set_id, status: "undone", revision: spaceRevision }]);
    }
    if (url.endsWith("/rpc/confirm_navopath_cloud_change_set")) {
      assert.equal(body.target_workspace_id, SPACE_A);
      spaceRevision += 1;
      changeSetRow.status = "applied";
      return Response.json([{ change_set_id: body.target_change_set_id, status: "applied", revision: spaceRevision }]);
    }
    if (url.includes("/navopath_cloud_change_sets?")) {
      if (url.includes("id=eq.")) {
        return Response.json(changeSetRow ? [changeSetRow] : []);
      }
      assert.ok(url.includes(`workspace_id=eq.${SPACE_A}`), `Expected workspace filter in ${url}`);
      return Response.json(changeSetRow ? [changeSetRow] : []);
    }
    return Response.json({ message: `Unexpected ${url}` }, { status: 404 });
  };

  // 1. Apply batch update on custom workspace
  const applied = await batchUpdateTasks(env, USER_ID, {
    operations: [{ type: "update_task", taskId: "task-sub-1", patch: { title: "Draft paper v2" } }],
    dryRun: false,
    commit: true,
    idempotencyKey: "subspace-update-1",
    workspaceId: SPACE_A,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.changeSet.revision, 6);

  // 2. Reject undo if caller targets wrong workspace
  await assert.rejects(undoChange(env, USER_ID, changeSetRow.id, SPACE_B), /WORKSPACE_SCOPE_FORBIDDEN/);

  // 3. Undo inside same custom workspace succeeds
  const undone = await undoChange(env, USER_ID, changeSetRow.id, SPACE_A);
  assert.equal(undone.status, "undone");
  assert.equal(undone.revision, 7);

  // 4. Protected change creates pending_confirmation on custom workspace and confirms there
  const pending = await batchUpdateTasks(env, USER_ID, {
    operations: [{ type: "reschedule_task", taskId: "task-sub-1", date: "2026-12-30", startTime: "09:00", durationMinutes: 60 }],
    dryRun: false,
    commit: true,
    idempotencyKey: "subspace-locked-1",
    workspaceId: SPACE_A,
  });
  assert.equal(pending.applied, false);
  assert.equal(pending.confirmationRequired.length, 1);
  const confirmed = await confirmChange(env, USER_ID, pending.changeSet.change_set_id, SPACE_A);
  assert.equal(confirmed.status, "applied");

  // 5. History & changes-since filter by workspace_id
  const since = await getChangesSince(env, USER_ID, 0, SPACE_A);
  assert.equal(since.changes.length, 1);
  const history = await getActivityHistory(env, USER_ID, 10, SPACE_A);
  assert.equal(history.length, 1);
});

test("assertNotLockedToCustomWorkspace blocks sync and default-only tools for workspace-locked tokens", () => {
  const locked = { userId: USER_ID, scopeMode: "workspace" as const, boundWorkspaceId: SPACE_A };
  for (const tool of [
    "sync_get_snapshot",
    "sync_merge_snapshot",
    "sync_report_status",
    "get_workspace_events",
    "ingest_workspace_event",
    "send_notification",
    "configure_cloud_assistant",
  ]) {
    assert.throws(() => assertNotLockedToCustomWorkspace(locked, tool), /WORKSPACE_SCOPE_FORBIDDEN/);
  }
  assert.doesNotThrow(() => assertNotLockedToCustomWorkspace({ userId: USER_ID, scopeMode: "all", boundWorkspaceId: null }, "sync_get_snapshot"));
  assert.doesNotThrow(() => assertNotLockedToCustomWorkspace({ userId: USER_ID, scopeMode: "default", boundWorkspaceId: null }, "sync_merge_snapshot"));
});

test("authenticateMcpToken falls back cleanly when scope_mode/workspace_id columns do not exist yet", async () => {
  resetWorkspaceRpcCacheForTests();
  const seenPaths: string[] = [];
  const db = async (path: string) => {
    seenPaths.push(path);
    if (path.includes("scope_mode")) {
      return Response.json({ code: "42703", message: "column navopath_mcp_tokens.scope_mode does not exist" }, { status: 400 });
    }
    return Response.json([{ id: "tok-1", user_id: USER_ID, last_used_at: new Date().toISOString() }]);
  };

  const auth = await authenticateMcpToken(db, "nvp_legacy", "abc", () => new Date().toISOString(), () => false);
  assert.deepEqual(auth, { userId: USER_ID, scopeMode: "all", boundWorkspaceId: null, token: "nvp_legacy" });
  assert.equal(seenPaths.length, 2);

  // Subsequent lookup uses cached fallback directly without another 400 probe
  const second = await authenticateMcpToken(db, "nvp_legacy", "abc", () => new Date().toISOString(), () => false);
  assert.deepEqual(second, { userId: USER_ID, scopeMode: "all", boundWorkspaceId: null, token: "nvp_legacy" });
  assert.equal(seenPaths.length, 3);
  assert.ok(!seenPaths[2].includes("scope_mode"));
});

test("resolveAndReadWorkspace fetches target metadata and profile in a single DB round-trip", async () => {
  resetWorkspaceRpcCacheForTests();
  const calls: string[] = [];
  const db = async (path: string) => {
    calls.push(path);
    if (path === "rpc/read_navopath_space_as_service") {
      return Response.json([{
        workspace_id: SPACE_A,
        title: "Research",
        icon: "book",
        is_default: false,
        data: { tasks: [{ id: "t1" }] },
        settings: { language: "zh" },
        revision: 9,
      }]);
    }
    return Response.json({}, { status: 404 });
  };

  const res = await resolveAndReadWorkspace(
    db,
    { userId: USER_ID, scopeMode: "all", boundWorkspaceId: null },
    SPACE_A,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0], "rpc/read_navopath_space_as_service");
  assert.deepEqual(res.target, {
    workspaceId: SPACE_A,
    key: SPACE_A,
    title: "Research",
    icon: "book",
    isDefault: false,
  });
  assert.equal(res.profile.revision, 9);
  assert.equal(res.profile.data.tasks.length, 1);
});
