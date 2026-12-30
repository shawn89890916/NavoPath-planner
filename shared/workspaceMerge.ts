/** Pure workspace merge used by the app and the remote sync bridge. */
export const SYNC_COLLECTIONS = [
  "goals", "projects", "tasks", "events", "habits", "habitDailyStates",
  "timeEntries", "longTasks", "notes", "drafts", "aiConversations",
  "aiMemories", "scheduleTemplates", "projectProgressBlocks",
] as const;

export type SyncCollection = typeof SYNC_COLLECTIONS[number];
export type SyncItem = { id?: string; updatedAt?: string; createdAt?: string; savedAt?: string };
export type WorkspaceShape = { sync?: { deleted?: Record<string, string> } };
const COLLECTION_NAMES = new Set<string>(SYNC_COLLECTIONS);
const MAX_CLOCK_SKEW_MS = 7 * 24 * 60 * 60 * 1_000;
const MAX_TIMESTAMP_MS = Date.parse("9999-12-31T23:59:59.999Z");
export const TOMBSTONE_TTL_MS = 180 * 24 * 60 * 60 * 1_000;

export function syncItems(data: WorkspaceShape, collection: SyncCollection): SyncItem[] {
  const value = (data as Record<string, unknown>)[collection];
  return Array.isArray(value) ? value as SyncItem[] : [];
}

export function syncItemTime(item: SyncItem) {
  return Date.parse(item.updatedAt || item.createdAt || item.savedAt || "") || 0;
}

export function syncReferenceTime(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed <= MAX_TIMESTAMP_MS ? parsed : Date.now();
}

export function tombstoneTime(value: unknown, referenceTime: number) {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed <= MAX_TIMESTAMP_MS && parsed <= referenceTime + MAX_CLOCK_SKEW_MS ? parsed : null;
}

export function mergeDeleted(remote: unknown, local: unknown, referenceTime: number) {
  const merged: Record<string, string> = {};
  for (const source of [remote, local]) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    for (const [key, deletedAt] of Object.entries(source)) {
      const separator = key.indexOf(":");
      if (separator <= 0 || separator === key.length - 1 || !COLLECTION_NAMES.has(key.slice(0, separator))) continue;
      const candidateTime = tombstoneTime(deletedAt, referenceTime);
      if (candidateTime === null) continue;
      const currentTime = tombstoneTime(merged[key], referenceTime);
      if (currentTime === null || candidateTime >= currentTime) merged[key] = deletedAt as string;
    }
  }
  return merged;
}

export function pruneSupersededTombstones(data: WorkspaceShape, deleted: Record<string, string>, referenceTime: number) {
  for (const collection of SYNC_COLLECTIONS) {
    for (const item of syncItems(data, collection)) {
      if (!item.id) continue;
      const key = `${collection}:${item.id}`;
      const deletedAt = tombstoneTime(deleted[key], referenceTime);
      if (deletedAt !== null && deletedAt < syncItemTime(item)) delete deleted[key];
    }
  }
}

export function pruneExpiredTombstones(deleted: Record<string, string>, referenceTime: number) {
  const cutoff = referenceTime - TOMBSTONE_TTL_MS;
  for (const [key, value] of Object.entries(deleted)) {
    const time = tombstoneTime(value, referenceTime);
    if (time === null || time < cutoff) delete deleted[key];
  }
}

type ExternalCounterItem = SyncItem & {
  source?: string; taskId?: string; projectId?: string; startAt?: string; endAt?: string;
  durationMinutes?: number;
  external?: { provider?: string; streamId?: string; fromSeconds?: number; toSeconds?: number; estimated?: boolean };
};
function isWeReadCounter(item: SyncItem): item is ExternalCounterItem {
  const value=item as ExternalCounterItem, external=value.external;
  return value.source==="external"&&external?.provider==="weread"&&typeof external.streamId==="string"&&
    Number.isSafeInteger(external.fromSeconds)&&Number.isSafeInteger(external.toSeconds)&&
    (external.toSeconds as number)>(external.fromSeconds as number);
}
function mergeExternalCounterPair(a:ExternalCounterItem,b:ExternalCounterItem,taskIds:Set<string>):ExternalCounterItem {
  const ax=a.external!,bx=b.external!;
  const from=Math.min(ax.fromSeconds!,bx.fromSeconds!),to=Math.max(ax.toSeconds!,bx.toSeconds!);
  const start=Math.min(Date.parse(a.startAt||""),Date.parse(b.startAt||""));
  const end=Math.max(Date.parse(a.endAt||""),Date.parse(b.endAt||""));
  const validA=!!a.taskId&&taskIds.has(a.taskId),validB=!!b.taskId&&taskIds.has(b.taskId);
  const taskSource=validA!==validB?(validA?a:b):(syncItemTime(a)>=syncItemTime(b)?a:b);
  const idSource=ax.fromSeconds!<=bx.fromSeconds!?a:b;
  const updated=syncItemTime(a)>=syncItemTime(b)?a:b;
  const createdA=Date.parse(a.createdAt||""),createdB=Date.parse(b.createdAt||"");
  const created=Number.isFinite(createdA)&&Number.isFinite(createdB)?(createdA<=createdB?a.createdAt:b.createdAt):(a.createdAt||b.createdAt);
  return {...idSource,taskId:taskSource.taskId,projectId:taskSource.projectId,
    startAt:Number.isFinite(start)?new Date(start).toISOString():idSource.startAt,
    endAt:Number.isFinite(end)?new Date(end).toISOString():idSource.endAt,
    durationMinutes:(to-from)/60,createdAt:created,updatedAt:updated.updatedAt||updated.createdAt,
    external:{...idSource.external,fromSeconds:from,toSeconds:to,estimated:true}};
}
/** Cross-device cumulative-counter overlap is unioned once; adjacent sessions stay separate. */
function dedupeExternalCounters(items:SyncItem[],taskIds:Set<string>):SyncItem[] {
  const ordinary:SyncItem[]=[],groups=new Map<string,ExternalCounterItem[]>();
  for(const item of items){
    if(!isWeReadCounter(item)){ordinary.push(item);continue;}
    const key=item.external!.provider+"|"+item.external!.streamId;
    const group=groups.get(key)||[];group.push(item);groups.set(key,group);
  }
  const output:ExternalCounterItem[]=[];
  for(const group of groups.values()){
    group.sort((a,b)=>a.external!.fromSeconds!-b.external!.fromSeconds!||syncItemTime(a)-syncItemTime(b));
    const merged:ExternalCounterItem[]=[];
    for(const candidate of group){
      let current=candidate,changed=true;
      while(changed){
        changed=false;
        for(let i=0;i<merged.length;i++){
          const other=merged[i];
          const overlap=other.external!.fromSeconds!<current.external!.toSeconds!&&current.external!.fromSeconds!<other.external!.toSeconds!;
          const a=Date.parse(other.startAt||""),b=Date.parse(current.startAt||"");
          if(!overlap||!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>24*60*60_000)continue;
          current=mergeExternalCounterPair(other,current,taskIds);
          merged.splice(i,1);changed=true;break;
        }
      }
      merged.push(current);
    }
    output.push(...merged);
  }
  return [...ordinary,...output];
}

export function mergeWorkspaceData<T extends WorkspaceShape>(remote: T, local: T, mergedAt: string): T {
  const referenceTime = syncReferenceTime(mergedAt);
  const deleted = mergeDeleted(remote.sync?.deleted, local.sync?.deleted, referenceTime);
  const merged = { ...remote, ...local, sync: { deleted } } as Record<string, unknown> & WorkspaceShape;
  for (const collection of SYNC_COLLECTIONS) {
    const byId = new Map<string, SyncItem>();
    for (const item of syncItems(remote, collection)) if (item.id) byId.set(item.id, item);
    const taskIds = collection === "timeEntries"
      ? new Set(syncItems(merged, "tasks").map(task => task.id).filter((id): id is string => typeof id === "string"))
      : null;
    for (const item of syncItems(local, collection)) {
      if (!item.id) continue;
      const current = byId.get(item.id);
      if (taskIds && current && isWeReadCounter(current) && isWeReadCounter(item) &&
          current.external!.provider === item.external!.provider && current.external!.streamId === item.external!.streamId &&
          current.external!.fromSeconds === item.external!.fromSeconds) {
        byId.set(item.id, mergeExternalCounterPair(current, item, taskIds));
      } else if (!current || syncItemTime(item) >= syncItemTime(current)) byId.set(item.id, item);
    }
    let values = Array.from(byId.values()).filter((item) => {
      const deletedAt = tombstoneTime(deleted[`${collection}:${item.id}`], referenceTime);
      return deletedAt === null || deletedAt < syncItemTime(item);
    });
    if (taskIds) values = dedupeExternalCounters(values, taskIds);
    merged[collection] = values;
  }
  pruneSupersededTombstones(merged, deleted, referenceTime);
  pruneExpiredTombstones(deleted, referenceTime);
  const localRecord = local as Record<string, unknown>;
  const remoteRecord = remote as Record<string, unknown>;
  const localOverrides = localRecord.timetableOverrides as { updatedAt?: string } | undefined;
  const remoteOverrides = remoteRecord.timetableOverrides as { updatedAt?: string } | undefined;
  if (localOverrides || remoteOverrides) {
    const localTime = Date.parse(localOverrides?.updatedAt || "") || 0;
    const remoteTime = Date.parse(remoteOverrides?.updatedAt || "") || 0;
    merged.timetableOverrides = localTime >= remoteTime ? (localOverrides ?? remoteOverrides) : remoteOverrides;
  }
  merged.chat = localRecord.chat || remoteRecord.chat || [];
  merged.savedAt = mergedAt;
  return merged as T;
}
