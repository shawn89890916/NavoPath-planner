import test from "node:test";
import assert from "node:assert/strict";
import { authorizeAi, constantTimeEqual, quotaWeek } from "./quota.ts";

const auth = async () => "user";
const usage = { used: 35, remaining: 0, allowed: true };
const never = async () => assert.fail("Unexpected lookup");
test("last chat or agent request is allowed", async () => {
  for (const mode of ["chat", "agent"]) {
    const result = await authorizeAi(mode, "", 35, auth, async (rpc, args) => {
      assert.equal(rpc, "consume_ai_managed_chat_quota");
      assert.equal(args.p_user_id, "user");
      return usage;
    });
    assert.equal(result.error, undefined);
  }
});
test("helpers only read usage even when exhausted", async () => {
  for (const mode of ["enrich_task", "parse_task", "suggest_subtasks", "plan_day", "plan_schedule",
    "import_schedule", "summarize_memory", "agent_confirm", "agent_reject", "agent_undo", "agent_audit",
    "health", "list_models", "quota", "cloud_decision"]) {
    const result = await authorizeAi(mode, "", 35, auth, async rpc => {
      assert.equal(rpc, "get_ai_managed_chat_quota");
      return { ...usage, allowed: false };
    });
    assert.equal(result.error, undefined);
  }
});
test("quota exceeded", async () => {
  const result = await authorizeAi("chat", "", 35, auth, async () => ({ ...usage, allowed: false }));
  assert.equal(result.status, 429);
  assert.equal(result.error?.code, "AI_QUOTA_EXCEEDED");
});
test("signed out", async () => {
  const result = await authorizeAi("agent", "", 35, async () => undefined, never);
  assert.equal(result.status, 401);
  assert.equal(result.error?.code, "AI_AUTH");
});
test("own key bypasses quota", async () => {
  assert.deepEqual(await authorizeAi("chat", "own", 35, never, never), { quota: { source: "byok" } });
});
test("Monday reset in Shanghai", () => {
  assert.equal(quotaWeek(new Date("2027-01-03T15:59:59Z")).weekStart, "2026-12-28");
  assert.deepEqual(quotaWeek(new Date("2027-01-03T16:00:00Z")), { weekStart: "2027-01-04", resetAt: "2027-01-11T00:00:00+08:00" });
});

for (const limit of [100, 0]) {
  test(`RPC limit ${limit} controls quota and exhaustion message`, async () => {
    const read = async () => ({ used: limit, remaining: 0, allowed: false, limit });
    const result = await authorizeAi("chat", "", 35, auth, read);
    assert.equal(result.status, 429);
    assert.equal(result.quota?.limit, limit);
    assert.ok(result.error?.message.includes(`${limit}/${limit}`));
    assert.equal((await authorizeAi("quota", "", 35, auth, read)).quota?.limit, limit);
  });
}

test("constantTimeEqual compares full strings without early exit", () => {
  assert.equal(constantTimeEqual("secret-token", "secret-token"), true);
  assert.equal(constantTimeEqual("", ""), true);
  assert.equal(constantTimeEqual("secret-token", "secret-tokeN"), false);
  assert.equal(constantTimeEqual("short", "much-longer"), false);
  assert.equal(constantTimeEqual("密钥", "密钥"), true);
  assert.equal(constantTimeEqual("密钥", "密匙"), false);
});
