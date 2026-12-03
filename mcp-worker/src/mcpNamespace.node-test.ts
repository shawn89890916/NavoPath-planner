// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { withMcpPropsNamespace } from "./mcpNamespace.ts";

test("MCP namespace wrapper skips setName RPC and forwards props through the PartyServer fetch header", async () => {
  const props = { userId: "owner-1", displayName: "测试用户" };
  let setNameCalls = 0;
  let fetchRequest;
  const stub = {
    async setName() {
      setNameCalls += 1;
    },
    async setInitializeRequest() {
      return undefined;
    },
    async getInitializeRequest() {
      return { method: "initialize" };
    },
    async fetch(request) {
      fetchRequest = request;
      return new Response("ok");
    },
  };
  const namespace = {
    idFromName(name) {
      return `id:${name}`;
    },
    newUniqueId() {
      return "unique-id";
    },
    get(id) {
      assert.equal(id, "id:streamable-http:session-1");
      return stub;
    },
  };
  const env = { MCP_OBJECT: namespace, KEEP: "existing-binding" };
  const wrappedEnv = withMcpPropsNamespace(env, props);
  const sessionId = wrappedEnv.MCP_OBJECT.idFromName("streamable-http:session-1");
  const agent = wrappedEnv.MCP_OBJECT.get(sessionId);

  await agent.setName("streamable-http:session-1", props);
  await agent.setInitializeRequest({ method: "initialize" });
  const response = await agent.fetch(new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "x-existing-header": "preserved" },
    body: "{}",
  }));

  assert.equal(setNameCalls, 0);
  assert.equal(response.status, 200);
  assert.equal(wrappedEnv.KEEP, "existing-binding");
  assert.equal(fetchRequest.headers.get("x-existing-header"), "preserved");
  assert.equal(await fetchRequest.text(), "{}");

  const encodedProps = fetchRequest.headers.get("x-partykit-props");
  assert.ok(encodedProps);
  const binary = atob(encodedProps);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)), props);
  assert.equal(wrappedEnv.MCP_OBJECT.newUniqueId(), "unique-id");
});
