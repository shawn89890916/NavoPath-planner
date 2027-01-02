import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSemanticSearchMessages,
  parseSemanticSearchPayload,
  sanitizeSemanticSearchCandidates,
} from "./semanticSearch.ts";

test("parses valid JSON, filters unknown IDs, and gates promote at 0.85", () => {
  const validIds = new Set(["task:1", "task:2", "setting:theme"]);
  const raw = JSON.stringify({
    matches: [
      { id: "task:1", score: 0.92, promote: true, reason: "直接对应物理模考" },
      { id: "task:2", score: 0.72, promote: true, reason: "相关复习内容" },
      { id: "task:hallucinated", score: 0.99, promote: true, reason: "不存在" },
      { id: "setting:theme", score: 0.3, promote: false, reason: "弱相关" },
    ],
  });
  const parsed = parseSemanticSearchPayload(raw, validIds);
  assert.deepEqual(parsed, [
    { id: "task:1", score: 0.92, promote: true, reason: "直接对应物理模考" },
    { id: "task:2", score: 0.72, promote: false, reason: "相关复习内容" },
  ]);
});

test("handles code-fenced JSON, prose wrappers, deduplication, and malformed input", () => {
  const validIds = new Set(["task:a", "task:b"]);
  const fenced = "Here you go:\n```json\n{\"matches\":[{\"id\":\"task:a\",\"score\":0.6,\"promote\":false,\"reason\":\"first\"},{\"id\":\"task:a\",\"score\":0.88,\"promote\":true,\"reason\":\"better\"},{\"id\":\"task:b\",\"score\":1.5,\"promote\":true,\"reason\":\"clamped\"}]}\n```";
  const parsed = parseSemanticSearchPayload(fenced, validIds);
  assert.deepEqual(parsed, [
    { id: "task:b", score: 1, promote: true, reason: "clamped" },
    { id: "task:a", score: 0.88, promote: true, reason: "better" },
  ]);
  assert.deepEqual(parseSemanticSearchPayload("not json at all", validIds), []);
  assert.deepEqual(parseSemanticSearchPayload('{"matches":"bad"}', validIds), []);
});

test("sanitizes candidates and builds concise reranking messages", () => {
  const candidates = sanitizeSemanticSearchCandidates([
    { id: "task:1", kind: "task", title: "  ESAT\n  practice  ", subtitle: "Exam" },
    { id: "task:1", kind: "task", title: "Duplicate ignored" },
    { id: "", kind: "task", title: "Missing id" },
  ]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, "ESAT practice");
  const messages = buildSemanticSearchMessages("物理模拟", candidates, "zh");
  assert.equal(messages.length, 2);
  assert.match(messages[1].content, /Query: 物理模拟/);
  assert.match(messages[1].content, /task:1 \[task\] ESAT practice/);
});
