import type { AnalyticsEvent, AnalyticsSnapshot, AnalyticsValue } from "./activityEvents";
import type { ObservedPlanEvent } from "./historyAnalysis";

type PackedSnapshot = { d?: AnalyticsValue; s?: AnalyticsValue; e?: AnalyticsValue; f?: AnalyticsValue; x?: AnalyticsValue; c?: AnalyticsValue };
type PackedEvent = [
  string, string, string | null | undefined, string, string | null | undefined,
  AnalyticsEvent["entityType"], AnalyticsEvent["action"], AnalyticsEvent["source"], number | null | undefined,
  PackedSnapshot | null | undefined, PackedSnapshot | null | undefined,
];
type ProjectionRow = { id: string; scope: string; occurredAt: "" };
type TimeBounds = { earliest: string; latest: string };
export type ExecutionProjection = ProjectionRow & TimeBounds & { version: 2; generation: string; events: number };
export const executionProjectionBlockSize = 512;
export const executionProjectionVersion = 2;

const prefix = (scope: string) => "\0observed-plan:" + JSON.stringify(scope) + ":";
const blocks = (scope: string) => prefix(scope) + "chunk:";
const idOf = (scope: string, index: number) => blocks(scope) + String(index).padStart(12, "0");
const blockRange = (scope: string) => IDBKeyRange.bound(blocks(scope), blocks(scope) + "\uffff");
const metadataKey = (scope: string) => prefix(scope) + "metadata";

function packSnapshot(snapshot: AnalyticsSnapshot | undefined): PackedSnapshot | undefined {
  if (!snapshot) return undefined;
  const { scheduledDate, scheduledStart, scheduledEndDate, scheduledEnd, executionStatus, completed } = snapshot;
  return { d: scheduledDate, s: scheduledStart, e: scheduledEndDate, f: scheduledEnd, x: executionStatus, c: completed };
}

function unpackSnapshot(snapshot: PackedSnapshot | null | undefined): AnalyticsSnapshot | undefined {
  if (!snapshot) return undefined;
  const value: AnalyticsSnapshot = {};
  if (snapshot.d !== undefined) value.scheduledDate = snapshot.d;
  if (snapshot.s !== undefined) value.scheduledStart = snapshot.s;
  if (snapshot.e !== undefined) value.scheduledEndDate = snapshot.e;
  if (snapshot.f !== undefined) value.scheduledEnd = snapshot.f;
  if (snapshot.x !== undefined) value.executionStatus = snapshot.x;
  if (snapshot.c !== undefined) value.completed = snapshot.c;
  return value;
}

export function packExecutionEvent(event: ObservedPlanEvent): PackedEvent {
  const keepSnapshots = event.entityType === "execution" || (event.entityType === "task" && event.action === "changed");
  return [
    event.id, event.occurredAt, event.taskId, event.entityId, event.projectId, event.entityType, event.action,
    event.source, event.estimateMinutes, keepSnapshots ? packSnapshot(event.before) : undefined,
    keepSnapshots ? packSnapshot(event.after) : undefined,
  ];
}

function decodeExecutionRow([id, occurredAt, taskId, entityId, projectId, entityType, action, source, estimateMinutes, before, after]: PackedEvent): ObservedPlanEvent {
  return {
    id, occurredAt, taskId: taskId ?? undefined, entityId, projectId: projectId ?? undefined, entityType, action, source,
    estimateMinutes: estimateMinutes ?? undefined, before: unpackSnapshot(before), after: unpackSnapshot(after),
  };
}

export type PackedExecutionBlock = PackedEvent[];

type IndexedEvent = PackedEvent extends [...infer Head, unknown, unknown] ? [...Head, number | null, number | null] : never;

export function serializeExecutionBlock(rows: PackedExecutionBlock): string {
  const snapshots: PackedSnapshot[] = [];
  const indexes = new Map<string, number>();
  function intern(snapshot: PackedSnapshot | null | undefined): number | null {
    if (snapshot == null) return null;
    const key = JSON.stringify(snapshot);
    const index = indexes.get(key);
    if (index !== undefined) return index;
    indexes.set(key, snapshots.length);
    snapshots.push(snapshot);
    return snapshots.length - 1;
  }
  const encoded: IndexedEvent[] = rows.map(([a,b,c,d,e,f,g,h,i,j,k]) => [a,b,c,d,e,f,g,h,i,intern(j),intern(k)]);
  return JSON.stringify([snapshots, encoded]);
}

export function parseExecutionBlock(packed: string): PackedExecutionBlock {
  const decoded = JSON.parse(packed);
  if (!Array.isArray(decoded) || decoded.length !== 2 || !Array.isArray(decoded[0]) || !Array.isArray(decoded[1])) {
    throw Error("Invalid execution projection block");
  }
  const [snapshots, rows] = decoded as [PackedSnapshot[], IndexedEvent[]];
  const unpack = (index: number | null) => {
    if (index === null) return undefined;
    if (!Number.isInteger(index) || index < 0 || index >= snapshots.length) throw Error("Invalid snapshot reference");
    const found = snapshots[index];
    if (!found || typeof found !== "object" || Array.isArray(found)) throw Error("Invalid projection snapshot");
    return found;
  };
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 11) throw Error("Invalid execution projection entry");
    const unpacked = row as unknown as PackedEvent;
    unpacked[9] = unpack(row[9]);
    unpacked[10] = unpack(row[10]);
  }
  return rows as unknown as PackedExecutionBlock;
}

export function visitParsedExecutionBlock(
  rows: PackedExecutionBlock, from: string, until: string, visit: (event: ObservedPlanEvent) => void, signal?: AbortSignal,
) {
  for (let i = 0; i < rows.length; i++) {
    if (signal?.aborted) return;
    const row = rows[i];
    if (!Array.isArray(row) || row.length < 11) throw Error("Invalid execution projection entry");
    const occurredAt = row[1];
    if (occurredAt < from || occurredAt >= until) continue;
    visit(decodeExecutionRow(row));
  }
}

export function visitExecutionBlock(
  packed: string, from: string, until: string, visit: (event: ObservedPlanEvent) => void, signal?: AbortSignal,
) {
  visitParsedExecutionBlock(parseExecutionBlock(packed), from, until, visit, signal);
}

export function readProjectionMetadata(store: IDBObjectStore, scope: string) {
  return store.get(metadataKey(scope)) as IDBRequest<ExecutionProjection | undefined>;
}

export function readProjectionBlocks(store: IDBObjectStore, scope: string) {
  return store.getAll(blockRange(scope)) as IDBRequest<(ProjectionRow & { packed: string })[]>;
}

function storeBlock(store: IDBObjectStore, scope: string, index: number, packed: string) {
  // The empty date is outside every history query and inside the existing
  // account purge range, including when purged from an older client.
  store.put({ id: idOf(scope, index), scope, occurredAt: "", packed });
}

function storeMetadata(store: IDBObjectStore, scope: string, generation: string, events: number, bounds: TimeBounds) {
  store.put({ id: metadataKey(scope), scope, occurredAt: "", version: executionProjectionVersion, generation, events, ...bounds } satisfies ExecutionProjection);
}

export function replaceExecutionProjection(
  store: IDBObjectStore, scope: string, generation: string, events: number, packed: string[], bounds: TimeBounds,
) {
  store.delete(blockRange(scope));
  packed.forEach((block, index) => storeBlock(store, scope, index, block));
  storeMetadata(store, scope, generation, events, bounds);
}

export function extendExecutionProjection(
  store: IDBObjectStore, scope: string, meta: ExecutionProjection, additions: PackedEvent[],
) {
  const offset = meta.events % executionProjectionBlockSize;
  const blockIndex = Math.floor(meta.events / executionProjectionBlockSize);
  const put = (events: PackedEvent[]) => {
    for (let i = 0; i < events.length; i += executionProjectionBlockSize) {
      storeBlock(store, scope, blockIndex + i / executionProjectionBlockSize,
        serializeExecutionBlock(events.slice(i, i + executionProjectionBlockSize)));
    }
    let { earliest, latest } = meta;
    for (const [, occurredAt] of additions) {
      if (occurredAt < earliest) earliest = occurredAt;
      if (occurredAt > latest) latest = occurredAt;
    }
    storeMetadata(store, scope, meta.generation, meta.events + additions.length, { earliest, latest });
  };
  if (!offset) {
    put(additions);
    return;
  }
  const tail = store.get(idOf(scope, blockIndex));
  tail.onsuccess = () => {
    let previous: PackedEvent[];
    try { previous = parseExecutionBlock(tail.result.packed); }
    catch { return; }
    if (previous.length === offset) put(previous.concat(additions));
  };
}
