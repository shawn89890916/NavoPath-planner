// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import {
  checkSyncBridgeRevision,
  lookupSpSyncState,
  parseKnownRevision,
  resetAckRpcCacheForTests,
  saveProfileAsServiceAck,
  saveSpSyncState,
  shouldTouchLastUsedAt,
} from "./syncHttp.ts";

test("shouldTouchLastUsedAt throttles token timestamp updates to 15-minute windows", () => {
  const now = Date.parse("2026-12-02T01:00:00.000Z");
  assert.equal(shouldTouchLastUsedAt(null, now), true);
  assert.equal(shouldTouchLastUsedAt("2026-12-02T00:55:00.000Z", now), false);
  assert.equal(shouldTouchLastUsedAt("2026-12-02T00:44:59.000Z", now), true);
});

test("parseKnownRevision accepts non-negative integers only", () => {
  assert.equal(parseKnownRevision("0"), 0);
  assert.equal(parseKnownRevision("42"), 42);
  assert.equal(parseKnownRevision(null), null);
  assert.equal(parseKnownRevision("abc"), null);
  assert.equal(parseKnownRevision("-1"), null);
});

test("lookupSpSyncState returns unchanged without reading state JSON when revision matches", async () => {
  const calls = [];
  const db = async (path) => {
    calls.push(path);
    return Response.json([{ pair_id: "pair-1", revision: 9 }]);
  };
  const result = await lookupSpSyncState(db, "user-1", "pair-1", false, 9);
  assert.deepEqual(result, { kind: "unchanged", pairId: "pair-1", stateRevision: 9 });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /select=pair_id,revision&/);
});

test("lookupSpSyncState loads full state JSON only when revision differs", async () => {
  const calls = [];
  const db = async (path) => {
    calls.push(path);
    if (calls.length === 1) return Response.json([{ pair_id: "pair-1", revision: 10 }]);
    return Response.json([{ pair_id: "pair-1", revision: 10, state: { status: "active" } }]);
  };
  const result = await lookupSpSyncState(db, "user-1", "pair-1", false, 9);
  assert.equal(result.kind, "loaded");
  assert.equal(result.stateRevision, 10);
  assert.deepEqual(result.state, { status: "active" });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /select=pair_id,state,revision&/);
});

test("saveSpSyncState and saveProfileAsServiceAck fall back to legacy RPCs when ack RPC is absent", async () => {
  resetAckRpcCacheForTests();
  const spCalls = [];
  const spRev = await saveSpSyncState(async (path) => {
    spCalls.push(path);
    if (path.endsWith("_ack")) return Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 });
    return Response.json([{ pair_id: "p", state: {}, revision: 12 }]);
  }, "user-1", 11, { status: "active", latest: {}, canonical: {}, pending: {}, conflicts: [], baseRevision: 1 });
  assert.equal(spRev, 12);
  assert.deepEqual(spCalls, ["rpc/save_navopath_sp_sync_state_ack", "rpc/save_navopath_sp_sync_state"]);

  const profileCalls = [];
  const saved = await saveProfileAsServiceAck(async (path) => {
    profileCalls.push(path);
    if (path.endsWith("_ack")) return Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 });
    return Response.json([{ data: { tasks: [] }, settings: { language: "zh" }, revision: 6 }]);
  }, "user-1", { data: { tasks: [] }, settings: { language: "en" }, revision: 5 }, { settings: { language: "zh" } });
  assert.equal(saved.revision, 6);
  assert.deepEqual(profileCalls, ["rpc/save_dayflow_profile_as_service_ack", "rpc/save_dayflow_profile_as_service"]);
});

test("checkSyncBridgeRevision returns unchanged when revision matches and sync bridge is enabled", async () => {
  const calls = [];
  const res = await checkSyncBridgeRevision(async (path) => {
    calls.push(path);
    return Response.json([{ revision: 7, extensions: {} }]);
  }, "user-1", 7);
  assert.deepEqual(res, { unchanged: true, revision: 7 });
  assert.match(calls[0], /select=revision,extensions:settings-%3Eextensions/);
});


test("saveProfileAsServiceAck preserves revision-conflict semantics", async () => {
  resetAckRpcCacheForTests();
  await assert.rejects(
    saveProfileAsServiceAck(async () => Response.json(
      { code: "PT409", message: "PROFILE_REVISION_CONFLICT" },
      { status: 409 },
    ), "user-1", { data: { tasks: [] }, settings: {}, revision: 5 }, {}),
    /PROFILE_REVISION_CONFLICT/,
  );
});

test("checkSyncBridgeRevision rejects a disabled cloud-drive connector", async () => {
  await assert.rejects(
    checkSyncBridgeRevision(async () => Response.json([{
      revision: 8,
      extensions: { installed: { "official:cloud-drive-sync": { enabled: false } } },
    }]), "user-1", 8),
    /SYNC_BRIDGE_DISABLED/,
  );
});
