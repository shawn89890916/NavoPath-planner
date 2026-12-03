// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { withMcpPropsNamespace } from "./mcpNamespace.ts";

test("MCP namespace wrapper skips setName RPC and persists the initialize request after fetch", async () => {
  const props = { userId: "owner-1", displayName: "测试用户" };
  const initializeRequest = { method: "initialize", params: { protocolVersion: "2025-03-26" } };
  const calls = [];
  const stubs = [];
  let fetchRequest;

  function createStub() {
    const stub = {
      async setName() {
        calls.push("setName");
      },
      async setInitializeRequest(request) {
        calls.push(["setInitializeRequest", request]);
      },
      async getInitializeRequest() {
        calls.push("getInitializeRequest");
        return undefined;
      },
      async fetch(request) {
        calls.push("fetch");
        assert.equal(calls.some((call) => Array.isArray(call) && call[0] === "setInitializeRequest"), false);
        fetchRequest = request;
        return new Response("ok");
      },
    };
    stubs.push(stub);
    return stub;
  }

  const namespace = {
    idFromName(name) {
      return `id:${name}`;
    },
    newUniqueId() {
      return "unique-id";
    },
    get(id) {
      assert.equal(id, "id:streamable-http:session-1");
      return createStub();
    },
  };
  const env = { MCP_OBJECT: namespace, KEEP: "existing-binding" };
  const wrappedEnv = withMcpPropsNamespace(env, props);

  // Mirror the verified call order in the pinned Agents getAgentByName:
  // PartyServer requests one stub for setName(), then returns a second stub
  // to McpAgent.serve(). The Agents package itself imports cloudflare:workers,
  // so this Node test exercises the namespace adapter without importing it.
  const sessionId = wrappedEnv.MCP_OBJECT.idFromName("streamable-http:session-1");
  const initializeStub = wrappedEnv.MCP_OBJECT.get(sessionId);
  await initializeStub.setName("streamable-http:session-1", props);
  const agent = wrappedEnv.MCP_OBJECT.get(sessionId);

  await agent.getInitializeRequest();
  await agent.setInitializeRequest(initializeRequest);
  assert.equal(calls.some((call) => call === "setName"), false);
  assert.equal(calls.some((call) => Array.isArray(call) && call[0] === "setInitializeRequest"), false);

  const response = await agent.fetch(new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "x-existing-header": "preserved" },
    body: "{}",
  }));

  assert.equal(response.status, 200);
  assert.equal(wrappedEnv.KEEP, "existing-binding");
  assert.equal(stubs.length, 2);
  assert.deepEqual(calls.filter((call) => typeof call === "string"), ["getInitializeRequest", "fetch"]);
  assert.deepEqual(calls.find((call) => Array.isArray(call) && call[0] === "setInitializeRequest"), ["setInitializeRequest", initializeRequest]);
  assert.equal(calls.findIndex((call) => call === "fetch") < calls.findIndex((call) => Array.isArray(call) && call[0] === "setInitializeRequest"), true);
  assert.equal(fetchRequest.headers.get("x-existing-header"), "preserved");
  assert.equal(await fetchRequest.text(), "{}");

  const encodedProps = fetchRequest.headers.get("x-partykit-props");
  assert.ok(encodedProps);
  const binary = atob(encodedProps);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)), props);
});

test("MCP namespace wrapper does not persist a new initialize request when fetch fails", async () => {
  let setInitializeCalls = 0;
  const stub = {
    async setName() {},
    async setInitializeRequest() { setInitializeCalls += 1; },
    async fetch() { throw new Error("DO fetch failed"); },
  };
  const namespace = {
    idFromName: () => "session",
    newUniqueId: () => "unique",
    get: () => stub,
  };
  const wrapped = withMcpPropsNamespace({ MCP_OBJECT: namespace }, { userId: "owner-1" });
  const agent = wrapped.MCP_OBJECT.get("session");
  await agent.setInitializeRequest({ method: "initialize" });
  await assert.rejects(agent.fetch(new Request("https://example.test/mcp")), /DO fetch failed/);
  assert.equal(setInitializeCalls, 0);
});
