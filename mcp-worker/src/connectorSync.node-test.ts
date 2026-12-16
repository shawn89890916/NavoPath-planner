/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile, writeTodoist, keyOf } from "./connectorSync.ts";
import { readTasks } from "./connectorTasks.ts";
import { readIssues, identify } from "./providerTasks.ts";
const task = { externalId: "e", source: "Todoist", title: "Start" };
const base = { title: "Start", dueDate: null, completed: false };
const map = {
  taskId: "id",
  key: keyOf(task),
  local: { ...base, title: "Local" },
  base,
};
test("append-only never changes an existing task or resurrects a deleted one", () => {
  for (const plan of [
    reconcile([task], [map], false),
    reconcile([task], [{ ...map, local: null }], true),
    reconcile([], [map], true),
  ]) {
    assert.deepEqual([plan.items, plan.updates, plan.writes], [[], [], []]);
  }
  assert.equal(reconcile([task, task], [], true).items.length, 1);
  assert.equal(
    reconcile([{ ...task, completed: true }], [], true).items.length,
    0,
  );
  assert.equal(
    reconcile([{ ...task, protected: true }], [map], true).blocked,
    1,
  );
});
test("merge independent edits, resolve only an unchanged conflict snapshot", () => {
  const dueDate = "2026-12-20";
  const merge = reconcile([{ ...task, dueDate }], [map], true);
  assert.deepEqual(merge.writes[0].body, { content: "Local" });
  assert.deepEqual(merge.updates[0].after, { ...map.local, dueDate });
  const remote = { ...task, title: "Remote" };
  const plan = reconcile([remote], [map], true);
  assert.equal(plan.writes.length + plan.updates.length, 0);
  const c = plan.conflicts[0];
  assert.deepEqual(c.fields, ["title"]);
  assert.equal(
    reconcile([remote], [map], true, { ...c, prefer: "remote" }).updates[0]
      .after.title,
    "Remote",
  );
  assert.deepEqual(
    reconcile([remote], [map], true, { ...c, prefer: "local" }).writes[0].body,
    { content: "Local" },
  );
  assert.equal(
    reconcile([{ ...remote, dueDate }], [map], true, { ...c, prefer: "local" })
      .resolved,
    false,
  );
  assert.equal(
    reconcile([task], [{ ...map, base: null }], true).conflicts.length,
    1,
  );
});
test("completion is explicit, guard every outbound operation including close and reopen", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, "manual");
    calls.push(url.split("/").pop()!);
    return new Response(null, { status: 204 });
  });
  const plan = reconcile(
    [task],
    [{ ...map, local: { ...map.local, completed: true } }],
    true,
  );
  await writeTodoist("token", plan.writes, async () => {
    calls.push("guard");
  });
  assert.deepEqual(calls, ["guard", "e", "guard", "close"]);
  const reopen = reconcile(
    [{ ...task, completed: true }],
    [{ ...map, base: { ...base, completed: true }, local: base }],
    true,
  );
  assert.equal(reopen.writes[0].action, "reopen");
  await assert.rejects(
    writeTodoist("token", reopen.writes, async () => {
      throw Error("paused");
    }),
  );
  assert.equal(calls.length, 4);
  assert.equal(
    reconcile([{ ...task, completed: true }], [{ ...map, local: base }], true)
      .updates[0].after.completed,
    true,
  );
});
test("Todoist intersects labels and projects before mapping and protects timed tasks", async (t) => {
  const item = {
    id: "1",
    content: "Read",
    project_id: "p",
    labels: ["A"],
    due: { date: "2026-12-16T12:00:00" },
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [item, { ...item, labels: [] }, { ...item, project_id: "q" }],
    }),
  );
  const tasks = await readTasks("todoist", "token", "dated", {
    projectId: "p",
    label: "A",
  });
  assert.equal(tasks.length, 1);
  assert.ok(tasks[0].protected);
});
test("key adapters constrain hosts, omit pull requests and translate data source titles", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://api.github.com/issues?filter=assigned"))
      return Response.json([
        { id: 1, title: "Issue" },
        { id: 2, title: "PR", pull_request: {} },
      ]);
    if (url === "https://api.linear.app/graphql")
      return Response.json({
        data: {
          viewer: {
            id: "1",
            assignedIssues: {
              nodes: [{ id: "x", title: "Issue" }],
              pageInfo: { hasNextPage: false },
            },
          },
        },
      });
    assert.equal(url, "https://api.notion.com/v1/data_sources/1/query");
    assert.equal(init.method, "POST");
    return Response.json({
      results: [
        {
          id: "x",
          properties: {
            Title: { type: "title", title: [{ plain_text: "Issue" }] },
          },
        },
      ],
    });
  });
  for (const provider of ["github", "linear", "notion"])
    assert.deepEqual(
      (await readIssues(provider, "token", "1")).map((x) => x.title),
      ["Issue"],
    );
  await assert.rejects(identify("notion", "mock-token", "../"));
});
