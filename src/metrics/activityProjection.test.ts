import { expect, test } from "vitest";
import { packExecutionEvent, parseExecutionBlock, serializeExecutionBlock, visitParsedExecutionBlock } from "./activityProjection";
import type { ObservedPlanEvent } from "./historyAnalysis";

test("round-trips repeated snapshots, explicit null, empty, and absent fields", () => {
  const common: ObservedPlanEvent = { id: "event", occurredAt: "2026-12-18T00:00:00.000Z", entityType: "execution", entityId: "record", action: "changed", source: "client" };
  const changed = { ...common, before: {}, after: { scheduledDate: "2026-12-18", scheduledEndDate: null, scheduledStart: "06:00", scheduledEnd: "07:00" } };
  const rows = [changed, { ...changed, id: "duplicate-snapshot" }, { ...common, id: "missing" }];
  const stored = serializeExecutionBlock(rows.map(packExecutionEvent));
  expect(JSON.parse(stored)[0]).toHaveLength(2);
  const actual: ObservedPlanEvent[] = [];
  visitParsedExecutionBlock(parseExecutionBlock(stored), "2026-12-17", "2026-12-19", event => actual.push(event));
  expect(actual.map(({ before, after }) => [before, after])).toStrictEqual(rows.map(({ before, after }) => [before, after]));
});
test("rejects legacy chunks and invalid references instead of misreading history", () => {
  expect(() => parseExecutionBlock("[]")).toThrow();
  expect(() => parseExecutionBlock(JSON.stringify([[], [[0,0,0,0,0,0,0,0,0,1,null]]]))).toThrow();
});
