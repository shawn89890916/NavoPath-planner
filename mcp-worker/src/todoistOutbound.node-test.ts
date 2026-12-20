import test from "node:test";
import assert from "node:assert/strict";
import worker from "./connections.ts";
import { createTodoistCounterpart, isOutboundEcho, outboundUuid, verifyTodoistDestination } from "./todoistOutbound.ts";
import { reconcile } from "./connectorSync.ts";
const env = {
  SUPABASE_URL: "https://storage.test", SUPABASE_KEY: "public", GATEWAY_KEY: "private",
  TOKEN_KEY: "test key for synthetic fixture", ORIGIN: "https://connector.test",
  VERIFIED_PROVIDERS: "todoist", TODOIST_ID: "client", TODOIST_SECRET: "synthetic",
};
const task = { id: "native-1", title: "Synthetic task", dueDate: "2026-12-26" };
const uuid = outboundUuid("d".repeat(64));
test("a private target is checked before outgoing task data is sent", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "p1", is_shared: true, name: "Team" }));
  await assert.rejects(verifyTodoistDestination("token", "p1"), /private Todoist/);
  assert.equal(f.mock.calls.length, 1);
  t.mock.method(globalThis, "fetch", async () => Response.json({ id: "p2", is_shared: false, name: "Personal" }));
  assert.equal(await verifyTodoistDestination("token", "p2"), "Personal");
});
test("old uncertain attempts never issue another item_add after the retry window", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async (url: string, req: RequestInit) => {
    assert.match(url, /\/api\/v1\/tasks\?/);
    assert.equal(req.method, undefined);
    return Response.json({ results: [{ id: "remote1", description: "NavoPath sync reference: " + uuid }] });
  });
  assert.equal(await createTodoistCounterpart("x", task, {}, uuid, false), "remote1");
  assert.equal(f.mock.calls.length, 1);
});
test("a retry after partial failure uses the same Todoist UUID, preserves the reverse mapping, and never writes on preview or denial", async (t) => {
  let credential = "", scope = "data:read_write", writable = true, native = { ...task };
  let stored: any = null, storedBaseline: any = null, creates = 0, outgoingCalls = 0;
  let fails = true, reservation: string | undefined;
  const seen = new Map<string, string>();
  t.mock.method(globalThis, "fetch", async (url: string, req: RequestInit = {}) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: "workspace" });
    if (url.endsWith("/rpc/navopath_connect_v2")) {
      const { op, args } = JSON.parse(String(req.body));
      if (op === "list") return Response.json({ links: [{ provider: "todoist", writable, rule: { write: true } }] });
      if (op === "check") return Response.json({ uid: "workspace" });
      if (op === "authorize") {
        credential = args.credential;
        assert.equal(args.granted, scope.includes("data:read_write"));
        return Response.json({ ok: true });
      }
      if (op === "get") return Response.json({ uid: "workspace", provider: "todoist", generation: "generation" });
      if (op === "claim") return Response.json({ credential, lease: "one", writable, account: "active", scope: "all", rule: { write: true }, mapping: stored ? [stored] : [] });
      if (op === "release") return Response.json({ ok: true });
      throw Error("Unexpected state operation " + op);
    }
    if (url.endsWith("/rpc/navopath_todoist_outbound")) {
      const { op, args } = JSON.parse(String(req.body));
      assert.equal(args.lease, "one");
      if (op === "preview") return Response.json(stored ? [] : [native]);
      if (op === "reserve") {
        if (stored || JSON.stringify(native) !== JSON.stringify(args.expected))
          return Response.json({ reservation: "changed" });
        if (reservation && args.snapshot !== reservation)
          return Response.json({ reservation: "changed" });
        reservation = args.snapshot;
        return Response.json({ reservation: "ok", allowCreate: true });
      }
      if (op === "link") {
        assert.equal(args.snapshot, reservation);
        if (fails) { fails = false; return Response.json({}, { status: 500 }); }
        stored = { key: args.key, taskId: args.taskId, local: args.base, base: args.base };
        storedBaseline = args.base;
        return Response.json({ linked: true });
      }
    }
    if (url.endsWith("/oauth/access_token")) return Response.json({ access_token: "synthetic", scope });
    if (url.endsWith("/api/v1/user")) return Response.json({ id: "active" });
    if (url.endsWith("/api/v1/sync")) {
      outgoingCalls++;
      const [command] = JSON.parse(new URLSearchParams(req.body as URLSearchParams).get("commands")!);
      assert.equal(command.type, "item_add");
      assert.deepEqual(Object.keys(command.args).sort(), ["content", "description", "due"]);
      const id = seen.get(command.uuid) ?? "created" + ++creates;
      seen.set(command.uuid, id);
      assert.equal(command.temp_id, command.uuid);
      assert.equal(isOutboundEcho({ source:"Todoist", externalId:id, title:task.title, notes:command.args.description }), true);
      return Response.json({ sync_status: { [command.uuid]: "ok" }, temp_id_mapping: { [command.temp_id]: id } });
    }
    throw Error("Unexpected HTTP destination");
  });
  const authorize = async () => worker.fetch(new Request(env.ORIGIN + "/callback/todoist?code=code&state=state"), env);
  const ask = (action: string, request = {}) => worker.fetch(new Request(env.ORIGIN + "/manage", {
    method: "POST", headers: { authorization: "Bearer signed", "content-type": "application/json" },
    body: JSON.stringify({ action, provider: "todoist", ...request }),
  }), env);
  assert.equal((await authorize()).status, 200);
  const page = await (await ask("exportPreview")).json() as {exportTasks: ({ fingerprint: string } & typeof task)[]};
  assert.equal(page.exportTasks.length, 1);
  assert.equal(outgoingCalls, 0);
  const payload = { exportTask: task, fingerprint: page.exportTasks[0].fingerprint };
  writable = false;
  assert.equal((await ask("exportConfirm", payload)).status, 403);
  writable = true;
  native = { ...task, title: "Newer title" };
  assert.equal((await ask("exportConfirm", payload)).status, 409);
  assert.equal(outgoingCalls, 0);
  native = task;
  assert.equal((await ask("exportConfirm", payload)).status, 502);
  assert.equal((await ask("exportConfirm", payload)).status, 200);
  assert.deepEqual(storedBaseline, { title: task.title, dueDate: task.dueDate, completed: false });
  assert.equal(creates, 1);
  assert.equal(outgoingCalls, 2);
  assert.equal((await ask("exportConfirm", payload)).status, 409);
  assert.equal((await (await ask("exportPreview")).json() as {exportTasks: unknown[]}).exportTasks.length, 0);
  const readback = await (await ask("list")).json() as {links: { writable: boolean; rule: { write: boolean } }[]};
  assert.equal(readback.links[0].writable && readback.links[0].rule.write, true);
  const reverse = reconcile([{ source:"Todoist", externalId:"created1", title:"Edited in Todoist", dueDate:task.dueDate }], [stored], true);
  assert.equal(reverse.items.length, 0);
  assert.equal(reverse.updates[0].after.title, "Edited in Todoist");
  const outbound = reconcile([{ source:"Todoist", externalId:"created1", title:task.title, dueDate:task.dueDate }],
    [{ ...stored, local: { ...stored.local, title: "Edited in NavoPath" } }], true);
  assert.equal(outbound.writes[0].body?.content, "Edited in NavoPath");
  scope = "data:read";
  assert.equal((await authorize()).status, 200);
  assert.equal((await ask("exportConfirm", payload)).status, 403);
  assert.equal(creates, 1);
});
