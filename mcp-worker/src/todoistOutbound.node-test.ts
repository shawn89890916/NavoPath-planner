import test from "node:test";
import assert from "node:assert/strict";
import worker, { handle } from "./connections.ts";
import { makePrivateTodoist } from "./privateTodoistDb.ts";
import { createTodoistCounterpart, isOutboundEcho, outboundUuid, verifyTodoistDestination } from "./todoistOutbound.ts";
import { reconcile } from "./connectorSync.ts";
const env = {
  SUPABASE_URL: "https://storage.test", SUPABASE_KEY: "public", GATEWAY_KEY: "private",
  TOKEN_KEY: "test key for synthetic fixture", ORIGIN: "https://connector.test",
  VERIFIED_PROVIDERS: "todoist", TODOIST_ID: "client", TODOIST_SECRET: "synthetic",
  TODOIST_OUTBOUND_ENABLED: "1",
  TODOIST_OUTBOUND_DB: { connectionString: "fixture never connects" },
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
  const uid = "11111111-1111-4111-8111-111111111111", generation = "22222222-2222-4222-8222-222222222222", lease = "33333333-3333-4333-8333-333333333333";
  let authenticated = true, mismatchedLink = false, queries = 0, connects = 0, ends = 0;
  const testDb = makePrivateTodoist((binding) => {
    assert.equal(binding, env.TODOIST_OUTBOUND_DB);
    return {
      connect: async () => { connects++; },
      end: async () => { ends++; },
      query: async (sql, params) => {
        queries++;
        assert.equal(sql, "select todoist_worker_private.outbound($1::text, $2::uuid, $3::uuid, $4::uuid, $5::jsonb) as value");
        assert.deepEqual(params.slice(1,4), [uid,generation,lease]);
        const [op,,,,json] = params, args = JSON.parse(json);
        const rows = (value: unknown) => ({rows:[{value}]});
        if (op === "preview") { assert.deepEqual(args, {}); return rows(stored ? [] : [native]); }
        if (op === "reserve") {
          if (stored || JSON.stringify(native) !== JSON.stringify(args.expected) || (reservation && args.snapshot !== reservation))
            return rows({ reservation: "changed" });
          reservation = args.snapshot;
          return rows({ reservation: "ok", allowCreate: true });
        }
        assert.equal(op,"link");
        assert.equal(args.snapshot,reservation);
        assert.deepEqual(Object.keys(args).sort(),["externalId","snapshot","taskId"]);
        if (fails) { fails = false; throw Error("Simulated DB link failure"); }
        const base = { title: task.title, dueDate: task.dueDate, completed: false };
        stored = { key: JSON.stringify(["Todoist",args.externalId]), taskId: args.taskId, local: base, base };
        storedBaseline = base;
        return rows({ linked: true });
      }
    };
  });
  t.mock.method(globalThis, "fetch", async (url: string, req: RequestInit = {}) => {
    if (url.endsWith("/auth/v1/user")) return authenticated ? Response.json({ id: uid }) : Response.json({}, {status:401});
    if (url.endsWith("/rpc/navopath_connect_v2")) {
      const { op, args } = JSON.parse(String(req.body));
      if (op === "list") return Response.json({ links: [{ provider: "todoist", writable, rule: { write: true } }] });
      if (op === "check") return Response.json({ uid });
      if (op === "authorize") {
        credential = args.credential;
        assert.equal(args.granted, scope.includes("data:read_write"));
        return Response.json({ ok: true });
      }
      if (op === "get") return Response.json({ uid: mismatchedLink ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" : uid, provider: "todoist", generation });
      if (op === "claim") return Response.json({ credential, lease, writable, account: "active", scope: "all", rule: { write: true }, mapping: stored ? [stored] : [] });
      if (op === "release") return Response.json({ ok: true });
      throw Error("Unexpected state operation " + op);
    }
    if (url.endsWith("/oauth/access_token")) return Response.json({ access_token: "synthetic", scope });
    if (url.endsWith("/api/v1/user")) return Response.json({ id: "active" });
    if (url.endsWith("/api/v1/sync")) {
      outgoingCalls++;
      const [command] = JSON.parse(new URLSearchParams(req.body as URLSearchParams).get("commands")!);
      assert.equal(command.type, "item_add");
      assert.deepEqual(Object.keys(command.args).sort(), ["content", "due"]);
      const id = seen.get(command.uuid) ?? "created" + ++creates;
      seen.set(command.uuid, id);
      assert.equal(command.temp_id, command.uuid);
      assert.equal(isOutboundEcho({ source:"Todoist", externalId:id, title:task.title, notes:command.args.description }), false);
      return Response.json({ sync_status: { [command.uuid]: "ok" }, temp_id_mapping: { [command.temp_id]: id } });
    }
    throw Error("Unexpected HTTP destination");
  });
  const authorize = async () => worker.fetch(new Request(env.ORIGIN + "/callback/todoist?code=code&state=state"), env);
  const ask = (action: string, request = {}, config = env) => handle(new Request(env.ORIGIN + "/manage", {
    method: "POST", headers: { authorization: "Bearer signed", "x-verified-uid": "attacker", "content-type": "application/json" },
    body: JSON.stringify({ action, provider: "todoist", ...request }),
  }), config, testDb);
  assert.equal((await authorize()).status, 200);
  const forged = { uid: "attacker", lease: "attacker", generation: "attacker" };
  authenticated = false;
  assert.equal((await ask("exportPreview", forged)).status, 401);
  authenticated = true;
  mismatchedLink = true;
  assert.equal((await ask("exportPreview", forged)).status, 403);
  mismatchedLink = false;
  assert.equal((await ask("exportPreview", {}, {...env, TODOIST_OUTBOUND_DB: undefined as any})).status, 503);
  assert.equal(queries,0);
  assert.equal(outgoingCalls,0);
  const page = await (await ask("exportPreview", forged)).json() as {exportTasks: ({ fingerprint: string } & typeof task)[]};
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
  assert.equal(connects,queries);
  assert.equal(ends,queries);
});
test("new Todoist tasks carry only the user's text and priority", async t => {
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const command = JSON.parse((init.body as URLSearchParams).get("commands")!)[0];
    assert.equal(command.args.description, "Chapter 3");
    assert.equal(command.args.content, task.title);
    assert.equal(command.args.priority, 4);
    return Response.json({sync_status:{[uuid]:"ok"},temp_id_mapping:{[uuid]:"created"}});
  });
  assert.equal(await createTodoistCounterpart("fixture",{...task,notes:"Chapter 3",priority:4},{},uuid,true),"created");
});
