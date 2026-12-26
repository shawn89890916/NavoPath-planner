// @ts-nocheck -- Node test dependencies are outside the Worker type environment.
import test from "node:test";
import assert from "node:assert/strict";
import { batchUpdateTasks, previewTaskOperations, undoChange } from "./cloudAssistant.ts";
import { resolveWorkspaceTargetId } from "./workspaces.ts";

const space = "11111111-1111-4111-8111-111111111111";
const original = {
  tasks: [{ id: "parent" }, { id: "t", parentTaskId: "parent", completed: false,
    timelineRecords: [{ id: "run", executionStatus: "completed" }],
    subtasks: [{ id: "old", order: 7, plannedTaskId: "linked", subtasks: [{ id: "deep", done: true }] }] },
    { id: "linked", parentTaskId: "t" }],
  timeEntries: [{ id: "timer", taskId: "t", timelineRecordId: "run", durationMinutes: 11 }],
};
const operation = { type: "split_task", taskId: "t", subtasks: [
  { title: "Plan", estimateMinutes: 20 }, { title: "Skip", selected: false },
  { title: "Dependent", parentIndex: 1 }, { title: "Edit", parentIndex: 0, notes: "Draft", estimateMinutes: 10 },
  { title: "Finish", parentIndex: 3 }, { title: "Publish" },
] };
const params = { workspaceId: space, operations: [operation], dryRun: false, commit: true, idempotencyKey: "review-17", expectedRevision: 4 };
function database(t) {
  const state = { data: structuredClone(original), revision: 4, writes: 0, audit: undefined };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = init.body && JSON.parse(init.body);
    if (url.includes("navopath_cloud_change_sets?")) {
      assert.match(url, /user_id=eq.owner/);
      return Response.json(state.audit ? [state.audit] : []);
    }
    assert.equal(body.target_user_id, "owner");
    assert.equal(body.target_workspace_id, space);
    if (url.endsWith("/read_navopath_space_as_service")) return Response.json([{ data: state.data, revision: state.revision, workspace_id: space }]);
    assert.equal(body.expected_revision, state.revision);
    if (url.endsWith("/apply_navopath_cloud_change_set")) {
      if (state.audit) return Response.json([{ duplicate: true, change_set_id: "receipt" }]);
      assert.equal(body.next_idempotency_key, params.idempotencyKey);
      state.audit = { id: "receipt", workspace_id: space, changes: body.next_changes, status: "applied", applied_revision: 5,
        inverse_operations: body.next_inverse_operations, undo_expires_at: body.next_undo_expires_at, change_cursor: 1 };
    } else {
      assert.ok(url.endsWith("/undo_navopath_cloud_change_set"));
      assert.equal(body.target_change_set_id, "receipt");
      state.audit.status = "undone";
    }
    state.writes++;
    state.data = body.next_data;
    return Response.json([{ change_set_id: "receipt", status: state.audit.status, revision: ++state.revision }]);
  });
  return state;
}
const env = { SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "fixture" };
const run = (patch = {}) => batchUpdateTasks(env, "owner", { ...params, ...patch });

test("dry run reports selected estimates and retained executions without writes", async t => {
  const db = database(t);
  const result = await run({ dryRun: true, commit: false, expectedRevision: undefined });
  assert.equal(result.proposals[0].expected_revision, 4);
  assert.equal(result.proposals[0].workspaceId, space);
  assert.deepEqual(result.changes[0].split, { count: 4, minutes: 90, existingRoots: 1, timelineRecords: 1, timeEntries: 1,
    depths: [0, 0, 1, 1, 2, 0], included: [true, false, false, true, true, true] });
  assert.equal(db.writes, 0);
  assert.deepEqual(db.data, original);
});

test("append selected branches in order, preserve linked tasks, history and original tree, undo exactly", async t => {
  const db = database(t);
  await run();
  const task = db.data.tasks[1];
  assert.deepEqual(task.subtasks.slice(1).map(row => [row.title, row.order]), [["Plan", 8], ["Publish", 9]]);
  const child = task.subtasks[1].subtasks[0];
  assert.equal(child.notes, "Draft");
  assert.equal(child.subtasks[0].title, "Finish");
  assert.equal(JSON.stringify(task.subtasks.slice(1)).includes("timelineRecords"), false);
  const copy = structuredClone(db.data);
  copy.tasks[1].subtasks.length = 1;
  delete copy.tasks[1].updatedAt;
  assert.deepEqual(copy, original);
  assert.deepEqual(db.audit.changes[0].before, original.tasks[1]);
  await undoChange(env, "owner", "receipt", space);
  assert.deepEqual(db.data, original);
  assert.equal((await run()).applied, false);
  assert.equal(db.writes, 2);
});

test("replay returns audited IDs, rejects key reuse with a different selection", async t => {
  const db = database(t);
  const first = await run();
  const again = await run();
  assert.equal(again.changeSet.duplicate, true);
  assert.deepEqual(again.changes, first.changes);
  await assert.rejects(run({ operations: [{ ...operation, subtasks: [{ title: "Other" }] }] }), /KEY_REUSED/);
  assert.equal(db.writes, 1);
});

test("missing and stale revisions fail closed, later edits block undo", async t => {
  const db = database(t);
  await assert.rejects(run({ expectedRevision: undefined }), /expected_revision/);
  await assert.rejects(run({ expectedRevision: 3 }), /PROFILE_REVISION_CONFLICT/);
  assert.equal(db.writes, 0);
  await run();
  db.revision++;
  await assert.rejects(undoChange(env, "owner", "receipt", space), /Later workspace/);
  assert.equal(db.writes, 1);
});

test("token, replay and undo cannot cross workspaces", async t => {
  const db = database(t);
  assert.throws(() => resolveWorkspaceTargetId({ userId: "owner", scopeMode: "workspace", boundWorkspaceId: space }, "default"), /SCOPE_FORBIDDEN/);
  await run();
  await assert.rejects(undoChange(env, "owner", "receipt", null), /SCOPE_FORBIDDEN/);
  db.audit.workspace_id = null;
  await assert.rejects(run(), /WORKSPACE_MISMATCH/);
  assert.equal(db.writes, 1);
});

test("invalid hierarchy, empty selections and excessive proposals fail atomically", () => {
  for (const subtasks of [[{ title: "cycle", parentIndex: 0 }], [{ title: "none", selected: false }], Array(31).fill({ title: "too many" })]) {
    assert.throws(() => previewTaskOperations(original, [{ ...operation, subtasks }]));
  }
});

test("a duplicate detected by the atomic RPC returns the persisted tree, never fresh preview IDs", async t => {
  const db = database(t);
  const first = await run();
  db.revision = 4; // second request read the same snapshot before the first commit
  db.data = structuredClone(original);
  const second = await run();
  assert.equal(second.changeSet.duplicate, true);
  assert.deepEqual(second.changes, first.changes);
  assert.equal(db.writes, 1);
});

test("drawer undo cannot roll back an unrelated change set", async t => {
  const db = database(t);
  await run();
  db.audit.changes = [{ entity: "task" }];
  await assert.rejects(undoChange(env, "owner", "receipt", space, { splitOnly: true }), /Not a split/);
  assert.equal(db.writes, 1);
});
