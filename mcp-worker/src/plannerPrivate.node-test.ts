import test from "node:test";
import assert from "node:assert/strict";
import { CANONICAL_ISSUER, CANONICAL_RESOURCE, PLANNER_SCOPE, executePrivatePlanner, type PlannerGrant } from "./plannerPrivate.ts";

const userId = "33b995cd-fb50-4536-8cd2-e5bde9cc261f";
const supabaseUrl = "https://qbfqiruwgyaxbzdyshdf.supabase.co";

function makeGrant(clientId: string): PlannerGrant {
  return {
    userId: `qbfqiruwgyaxbzdyshdf_${userId}`,
    issuer: CANONICAL_ISSUER,
    audience: CANONICAL_RESOURCE,
    clientId,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    scope: [PLANNER_SCOPE],
  };
}

function makeMockDb() {
  let state = {
    data: { tasks: [] as Record<string, any>[], projects: [] as Record<string, any>[], events: [] as Record<string, any>[], sync: { deleted: {} as Record<string, string> } },
    settings: {},
    revision: 1,
  };
  const dbFetch = async (path: string, init?: RequestInit) => {
    if (path.startsWith("dayflow_profiles?")) {
      return Response.json([state]);
    }
    if (path === "rpc/save_dayflow_profile_as_service_ack") {
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.expected_revision, state.revision);
      state = { data: body.next_data, settings: body.next_settings, revision: state.revision + 1 };
      return Response.json([{ revision: state.revision }]);
    }
    return new Response(null, { status: 404 });
  };
  return { dbFetch, getState: () => state };
}

test("accepts both ChatGPT CIMD and non-ChatGPT DCR clients for bidirectional task/project operations", async () => {
  const { dbFetch, getState } = makeMockDb();
  const chatGptGrant = makeGrant("https://chatgpt.com/oauth/client.json");
  const museGrant = makeGrant("muse-dcr-client-id-123");

  const projectRes = await executePrivatePlanner(supabaseUrl, dbFetch, museGrant, {
    type: "create_project",
    title: "Muse Project",
    idempotencyKey: "muse-project-001",
  }, "fresh");
  assert.equal(projectRes.applied, true);
  const projectId = (projectRes as any).project.id;

  const created = await executePrivatePlanner(supabaseUrl, dbFetch, museGrant, {
    type: "create_task",
    title: "From Muse",
    projectId,
    date: "2026-12-22",
    startTime: "10:00",
    durationMinutes: 45,
    idempotencyKey: "muse-task-001",
  }, "fresh");
  assert.equal(created.applied, true);
  const taskId = (created as any).changes[0].task.id;

  // ChatGPT can read and update the task created by Muse
  const tasks = await executePrivatePlanner(supabaseUrl, dbFetch, chatGptGrant, {
    type: "list_tasks",
    projectId,
  }, "fresh");
  assert.equal((tasks as any[]).length, 1);
  assert.equal((tasks as any[])[0].title, "From Muse");

  const updated = await executePrivatePlanner(supabaseUrl, dbFetch, chatGptGrant, {
    type: "update_task",
    taskId,
    patch: { title: "Updated by ChatGPT", completed: false },
    idempotencyKey: "chatgpt-update-001",
  }, "fresh");
  assert.equal(updated.applied, true);

  const rescheduled = await executePrivatePlanner(supabaseUrl, dbFetch, museGrant, {
    type: "reschedule_task",
    taskId,
    date: "2026-12-23",
    startTime: "14:00",
    durationMinutes: 60,
    idempotencyKey: "muse-reschedule-001",
  }, "fresh");
  assert.equal(rescheduled.applied, true);

  const deleted = await executePrivatePlanner(supabaseUrl, dbFetch, museGrant, {
    type: "delete_task",
    taskId,
    idempotencyKey: "muse-delete-001",
  }, "fresh");
  assert.equal(deleted.applied, true);
  assert.equal(getState().data.tasks.length, 0);
  assert.ok(getState().data.sync.deleted[`tasks:${taskId}`]);
});
