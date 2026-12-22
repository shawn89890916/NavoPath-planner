/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareTask, normalizeTask, remote } from "./connectorTasks.ts";
import worker from "./connections.ts";

const env = {
  GATEWAY_KEY: "test",
  TOKEN_KEY: "mock",
  ORIGIN: "https://test.invalid",
  SUPABASE_URL: "https://db.invalid",
  SUPABASE_KEY: "key",
  VERIFIED_PROVIDERS: "",
};
const send = (path: string, body: unknown, token = "nvw_" + "a".repeat(64)) =>
  worker.fetch(
    new Request(env.ORIGIN + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    env,
  );

test("imports cannot schedule or edit tasks", () => {
  const extra = {
    date: "2026-12-17",
    startTime: "09:00",
    projectId: "other",
    completed: true,
    id: "overwrite",
  };
  const { task }: { task: Record<string, any> } = prepareTask({
    externalId: "1",
    title: "Check",
    source: "Mail",
    notes: "message",
    url: "https://example.com",
    dueDate: "2026-12-18",
    ...extra,
  });
  assert.equal(task.dueDate, "2026-12-18");
  assert.equal(task.timelineRecords, undefined);
  assert.equal(task.projectId, undefined);
  assert.equal(task.completed, false);
  assert.notEqual(task.id, "overwrite");
  assert.match(task.notes, /Mail\nhttps:\/\/example.com\nmessage/);
  for (const bad of [
    { externalId: "" },
    { dueDate: "2026-02-30" },
    { title: " " },
    { url: "javascript:void(0)" },
  ])
    assert.throws(() =>
      prepareTask({ externalId: "x", title: "test", ...bad }),
    );
});
test("native adapters map both date formats", () => {
  assert.equal(
    normalizeTask("todoist", {
      id: "1",
      content: "a",
      due: { date: "2026-12-18" },
    }).dueDate,
    "2026-12-18",
  );
  assert.equal(
    normalizeTask("feishu", {
      guid: "1",
      summary: "a",
      due: { timestamp: Date.parse("2026-12-17T16:00Z") },
    }).dueDate,
    "2026-12-18",
  );
});
test("reject unauthorized, oversized and out of scope inputs", async (t) => {
  assert.equal((await send("/inbox", {}, "other")).status, 401);
  assert.equal((await send("/inbox", { x: "x".repeat(33000) })).status, 413);
  t.mock.method(globalThis, "fetch", async () => Response.json(null));
  assert.equal((await send("/inbox", {})).status, 401);
});
test("webhook identity comes exclusively from token lookup and only task creation is possible", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const { op, args } = JSON.parse(String(init.body));
      if (op === "hook")
        return Response.json({ uid: "owner", generation: "v1" });
      assert.equal(op, "import");
      assert.equal(args.uid, "owner");
      assert.equal(args.generation, "v1");
      assert.equal(args.items[0].task.title, "Message");
      return Response.json({ added: 1 });
    },
  );
  assert.equal(
    (
      await send("/inbox", {
        uid: "wrong",
        action: "disconnect",
        title: "Message",
        externalId: "1",
      })
    ).status,
    200,
  );
});
test("unverified services cannot start OAuth and expired callbacks fail", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) =>
    Response.json(url.endsWith("/user") ? { id: "owner" } : null),
  );
  assert.equal(
    (
      await send(
        "/manage",
        { provider: "todoist", action: "authorize" },
        "session",
      )
    ).status,
    404,
  );
  const ready = {
    ...env,
    TODOIST_ID: "a",
    TODOIST_SECRET: "b",
    VERIFIED_PROVIDERS: "todoist",
  };
  assert.equal(
    (
      await worker.fetch(
        new Request(env.ORIGIN + "/callback/todoist?state=x&code=y"),
        ready,
      )
    ).status,
    400,
  );
});
for (const provider of ["todoist", "feishu"]) {
  test(
    provider +
      " OAuth, encrypted token rotation, changed preview and confirmed import",
    async (t) => {
      const config = {
        ...env,
        VERIFIED_PROVIDERS: provider,
        TODOIST_ID: "app",
        TODOIST_SECRET: "test",
        FEISHU_ID: "app",
        FEISHU_SECRET: "test",
      };
      let credential = "",
        taskTitle = "Open",
        imports = 0,
        exchanges = 0;
      const call = (action: string, fingerprint?: string) =>
        worker.fetch(
          new Request(env.ORIGIN + "/manage", {
            method: "POST",
            headers: {
              authorization: "Bearer session",
              "content-type": "application/json",
            },
            body: JSON.stringify({
              provider,
              action,
              scope: "all",
              fingerprint,
            }),
          }),
          config,
        );
      t.mock.method(
        globalThis,
        "fetch",
        async (url: string, init: RequestInit) => {
          if (url.endsWith("/auth/v1/user"))
            return Response.json({ id: "user" });
          if (url.startsWith(env.SUPABASE_URL)) {
            const { op, args } = JSON.parse(String(init.body));
            if (op === "check") return Response.json({ uid: "user" });
            if (op === "authorize" || op === "saveToken") {
              credential = args.credential;
              assert.ok(credential && !credential.includes("test-token"));
            }
            if (op === "get" || op === "claim")
              return Response.json({
                provider,
                uid: "user",
                generation: "g",
                mapping: [],
                lease: "l",
                credential,
              });
            if (op === "finish") {
              imports++;
              assert.equal(args.items[0].task.title, taskTitle);
              return Response.json({ added: 1 });
            }
            return Response.json({ ok: true });
          }
          if (url.endsWith("token"))
            return Response.json({
              access_token: "test-token",
              refresh_token: "rotate",
              expires_in: ++exchanges === 1 ? 1 : 3600,
            });
          if (url.includes("/tasks?"))
            return Response.json({
              results: [{ id: "1", content: taskTitle }],
              data: { items: [{ guid: "1", summary: taskTitle }] },
            });
          return Response.json({ id: "account", data: { open_id: "account" } });
        },
      );
      const start = (await (await call("authorize")).json()) as { url: string };
      const state = new URL(start.url).searchParams.get("state");
      assert.ok(state);
      assert.equal(
        (
          await worker.fetch(
            new Request(
              env.ORIGIN +
                "/callback/" +
                provider +
                "?state=" +
                state +
                "&code=x",
            ),
            config,
          )
        ).status,
        200,
      );
      const preview = async () =>
        ((await (await call("preview")).json()) as { fingerprint: string })
          .fingerprint;
      const before = await preview();
      assert.ok(before);
      assert.equal(exchanges, 2);
      taskTitle = "Changed";
      assert.equal((await call("confirm", before)).status, 409);
      assert.equal(imports, 0);
      assert.equal((await call("confirm", await preview())).status, 200);
      assert.equal(imports, 1);
    },
  );
}

test("Workers rejects provider redirects without forwarding bearer credentials", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, "manual");
    return Response.redirect("https://unexpected.invalid/", 302);
  });
  const endpoint = "https://api.todoist.com/api/v1/tasks";
  await assert.rejects(
    remote(endpoint, { headers: { authorization: "Bearer fixture" } }),
    /Provider unavailable/,
  );
  assert.deepEqual(calls, [endpoint]);
});

test("Todoist imports retain user notes, priority and separate plan and deadline",()=>{
  for(const [priority,expected] of [[1,null],[2,"low"],[3,"medium"],[4,"high"]]){
    const {task}=prepareTask(normalizeTask("todoist",{id:"a",content:"Read 📚",description:"Chapter 3\n  Questions",priority,
      due:{date:"2026-12-25"},deadline:{date:"2026-12-31"}}));
    assert.equal(task.notes,"Chapter 3\n  Questions");
    assert.equal(task.title,"Read 📚");
    assert.equal(task.priority,expected);
    assert.equal(task.dueDate,"2026-12-31");
    assert.equal(task.plannedForDate,"2026-12-25");
  }
  assert.equal(prepareTask(normalizeTask("todoist",{id:"b",content:"Test"})).task.notes,"");
});
