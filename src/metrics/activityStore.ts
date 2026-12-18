import type { PlannerData } from "../types";
import { diffAnalyticsEvents, makeTimerAnalyticsEvent, type AnalyticsEvent, type AnalyticsOperationLink, type AnalyticsSource, type TimerTransition } from "./activityEvents";
import { analyticsPreference, analyticsPreferenceKey as key, registerAnalyticsRecorder } from "./activityBridge";
import { createObservedPlanAccumulator, type ObservedPlanEvent } from "./historyAnalysis";
import {
  executionProjectionBlockSize, executionProjectionVersion, extendExecutionProjection, packExecutionEvent, parseExecutionBlock, serializeExecutionBlock,
  readProjectionBlocks, readProjectionMetadata, replaceExecutionProjection, visitParsedExecutionBlock,
  type PackedExecutionBlock,
} from "./activityProjection";
export { analyticsPreference } from "./activityBridge";

const DB = "navopath-local-analytics-v1";
const STORE = "events";
const PLANS = "dailyPlans";
import type { PlanBaseline } from "./planBaseline";
const CHANGE = "navopath-analytics-change";
type StoredEvent = AnalyticsEvent & { scope: string };
const errors = new Map<string,Set<string>>();
function setError(scope:string,kind:string,failed:boolean){const current=errors.get(scope)||new Set<string>();if(failed)current.add(kind);else current.delete(kind);if(current.size)errors.set(scope,current);else errors.delete(scope);}
let changes: BroadcastChannel | undefined;
function analyticsChannel() {
  if (typeof BroadcastChannel !== "undefined") changes ??= new BroadcastChannel(CHANGE);
  return changes;
}
function signal(scope: string) {
  window.dispatchEvent(new CustomEvent(CHANGE, { detail: scope }));
  analyticsChannel()?.postMessage(scope);
}
export function subscribeAnalytics(scope: string, listener: () => void) {
  const event = (e: Event) => { if ((e as CustomEvent).detail === scope) listener(); };
  const storage = (e: StorageEvent) => { if (e.key === key(scope)) listener(); };
  const message = (e: MessageEvent) => { if (e.data === scope) listener(); };
  const channel = analyticsChannel();
  window.addEventListener(CHANGE, event);
  window.addEventListener("storage", storage);
  channel?.addEventListener("message", message);
  return () => {
    window.removeEventListener(CHANGE, event);
    window.removeEventListener("storage", storage);
    channel?.removeEventListener("message", message);
  };
}
export function analyticsError(scope:string) { return Boolean(errors.get(scope)?.size); }
export function setAnalyticsEnabled(scope:string,enabled:boolean) {
  const old=analyticsPreference(scope);
  if(old.purgePending||purges.has(scope))throw Error("History clear must finish before recording can resume");
  const now=new Date().toISOString();
  const next={enabled,since:old.since || (enabled?now:undefined),generation:old.generation || crypto.randomUUID(),lastEnabledAt:enabled?now:old.lastEnabledAt,pausedAt:enabled?undefined:now,hasGaps:Boolean(old.hasGaps||old.pausedAt||(!enabled&&old.since))};
  window.localStorage.setItem(key(scope),JSON.stringify(next)); signal(scope);
}
function open():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    let blocked=false;
    const req=indexedDB.open(DB,2);
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE)){const store=db.createObjectStore(STORE,{keyPath:"id"});store.createIndex("scopeDate",["scope","occurredAt"]);}if(!db.objectStoreNames.contains(PLANS)){const plans=db.createObjectStore(PLANS,{keyPath:"id"});plans.createIndex("scopeDate",["scope","capturedAt"]);}};
    req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();if(blocked){req.result.close();return;}resolve(req.result);};
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>{blocked=true;reject(new Error("Analytics database is blocked"));};
  });
}
function finished(tx:IDBTransaction):Promise<void> {
  return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error || Error("Analytics transaction aborted"));});
}
async function append(scope:string, generation:string, events:AnalyticsEvent[]) {
  const db=await open();
  try {
    const p=analyticsPreference(scope);
    if (p.generation!==generation) return;
    const unique = new Map<string, AnalyticsEvent>();
    for (const event of events) if (!unique.has(event.id)) unique.set(event.id, event);
    let attemptedProjection = false;
    async function write(includeProjection: boolean) {
      const tx = db.transaction(STORE, "readwrite"), done = finished(tx), store = tx.objectStore(STORE);
      const added: AnalyticsEvent[] = [];
      let remaining = unique.size;
      function finishRow() {
        if (--remaining || !includeProjection || !added.length) return;
        const metadata = readProjectionMetadata(store, scope);
        metadata.onsuccess = () => {
          const meta = metadata.result;
          if (meta?.version !== executionProjectionVersion || meta.generation !== generation || !meta.earliest || !meta.latest) return;
          attemptedProjection = true;
          extendExecutionProjection(store, scope, meta, added.map(packExecutionEvent));
        };
      }
      for (const event of unique.values()) {
        const id = scope + ":" + event.id;
        const existing = store.get(id);
        existing.onsuccess = () => {
          if (existing.result) { finishRow(); return; }
          const add = (reversesEventId?: string) => {
            store.add({ ...event, scope, id, reversesEventId } satisfies StoredEvent);
            if (includeProjection) added.push(event);
            finishRow();
          };
          if (!event.reversesOperationId) { add(); return; }
          const priorId = event.reversesOperationId + ":" + event.entityType + ":" + event.entityId;
          const prior = store.get(scope + ":" + priorId);
          prior.onsuccess = () => add(prior.result ? priorId : undefined);
        };
      }
      await done;
    }
    try { await write(true); }
    catch (error) {
      if (!attemptedProjection) throw error;
      // A quota or projection failure must not prevent raw journal persistence.
      const current = analyticsPreference(scope);
      if (current.generation === generation && !current.purgePending) await write(false);
    }
  } finally { db.close(); }
}
const queues=new Map<string,Promise<void>>();
async function withAnalyticsLock<T>(scope: string, work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  return locks ? await locks.request("navopath-analytics:" + scope, work) : work();
}
function markStorageGap(scope: string, generation: string) {
  const p = analyticsPreference(scope);
  if (p.generation !== generation || p.purgePending || p.hasGaps) return;
  try { localStorage.setItem(key(scope), JSON.stringify({ ...p, hasGaps: true })); }
  catch { /* The write failure still surfaces in the originating renderer. */ }
}
const journalPrefix=(scope:string)=>"navopath.analytics.pending."+encodeURIComponent(scope)+".";
type Journal={generation:string;events:AnalyticsEvent[]};
function queue(scope:string,work:()=>Promise<void|boolean>,kind="write"){
  const pending=(queues.get(scope)||Promise.resolve()).then(()=>withAnalyticsLock(scope,work)).then(changed=>{const failed=errors.get(scope)?.has(kind);setError(scope,kind,false);if(changed!==false||failed)signal(scope);},()=>{setError(scope,kind,true);signal(scope);});
  queues.set(scope,pending);void pending.finally(()=>{if(queues.get(scope)===pending)queues.delete(scope);});return pending;
}
/** Prepare a minimized journal before yielding; IndexedDB writes remain asynchronous. */
function captureEvents(scope:string,generation:string,make:()=>AnalyticsEvent[]){
  if(!generation||analyticsPreference(scope).generation!==generation)return;
  try{
    const batch=make();
    if(!batch.length)return;
    // Each capture owns its journal key, including captures of the same operation in different windows.
    const journalKey=journalPrefix(scope)+batch[0].operationId+"."+crypto.randomUUID();
    let raw:string|undefined;
    try{const serialized=JSON.stringify({generation,events:batch} satisfies Journal);localStorage.setItem(journalKey,serialized);raw=serialized;}catch{/* IndexedDB can still succeed */}
    return queue(scope,async()=>{
      try { await append(scope,generation,batch); }
      catch (error) {
        if (raw === undefined) markStorageGap(scope, generation);
        throw error;
      }
      if(raw!==undefined&&localStorage.getItem(journalKey)===raw)localStorage.removeItem(journalKey);
      if(pendingKeys(scope).length)throw Error("Earlier analytics writes are pending");
    });
  }catch{
    // Recording must never throw into the workspace mutation path.
    markStorageGap(scope, generation);setError(scope,"capture",true);signal(scope);
  }
}
function parseJournal(raw:string):Journal{
  const j=JSON.parse(raw) as Journal;
  if(typeof j?.generation!=="string"||!Array.isArray(j.events)||!j.events.every(e=>e?.schemaVersion===1&&typeof e.id==="string"&&typeof e.operationId==="string"&&typeof e.occurredAt==="string"))throw Error("Invalid pending analytics record");
  return j;
}
function pendingKeys(scope:string){return Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter((k):k is string=>Boolean(k?.startsWith(journalPrefix(scope))));}
export function recoverAnalytics(scope:string){
  if(analyticsPreference(scope).purgePending)return clearAnalytics(scope).catch(()=>undefined);
  return queue(scope,async()=>{
    const p=analyticsPreference(scope);if(!p.generation)return false;
    const keys=pendingKeys(scope);let failed=false;
    for(const k of keys){
      try{const raw=localStorage.getItem(k);if(!raw)continue;const j=parseJournal(raw);
        if(j.generation!==p.generation){if(localStorage.getItem(k)===raw)localStorage.removeItem(k);continue;}
        await append(scope,j.generation,j.events);if(localStorage.getItem(k)===raw)localStorage.removeItem(k);
      }catch{failed=true;}
    }
    if(failed||pendingKeys(scope).length)throw Error("Analytics recovery incomplete");return Boolean(keys.length);
  });
}
/** Observe accepted renderer mutations, not remote replay. Recording never blocks planning. */
export function recordLocalAnalyticsChange(scope:string,previous:PlannerData,next:PlannerData,occurredAt:string,source:AnalyticsSource="client",operationId:string=crypto.randomUUID(),generation=analyticsPreference(scope).generation, link?: AnalyticsOperationLink) {
  return captureEvents(scope,generation,()=>diffAnalyticsEvents(previous,next,occurredAt,operationId,source,link));
}
export function recordTimerTransition(scope:string,taskId:string|undefined,transition:TimerTransition,at:string,elapsedSeconds:number,projectId:string|undefined,generation:string,timelineRecordId?:string,mode?:string){
  return captureEvents(scope,generation,()=>[makeTimerAnalyticsEvent(taskId,transition,at,elapsedSeconds,crypto.randomUUID(),projectId,timelineRecordId,mode)]);
}
export type AnalyticsPageCursor={occurredAt:string;id:string};
/** One account-scoped snapshot transaction. Consume rows without materializing the entire log. */
export async function scanAnalyticsEvents(
  scope:string, start:Date, end:Date, visit:(event:AnalyticsEvent)=>boolean|void,
  options:{signal?:AbortSignal;before?:AnalyticsPageCursor;orderIndependent?:boolean}={},
):Promise<void>{
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return;
  const {signal,before,orderIndependent}=options;
  const from=start.toISOString(),until=end.toISOString(),prefix=scope+":";
  if(signal?.aborted||analyticsPreference(scope).purgePending)return;
  if(before&&(!Number.isFinite(Date.parse(before.occurredAt))||before.occurredAt<from||before.occurredAt>=until))return;
  const db=await open();
  try{
    if(signal?.aborted)return;
    const tx=db.transaction(STORE,"readonly"),store=tx.objectStore(STORE),idx=store.index("scopeDate");
    const bounds=IDBKeyRange.bound([scope,from],[scope,before?.occurredAt||until],false,!before);
    await new Promise<void>((resolve,reject)=>{
      const stop=()=>{try{tx.abort();}catch{/* already completed */}};
      signal?.addEventListener("abort",stop,{once:true});
      const cleanup=()=>signal?.removeEventListener("abort",stop);
      tx.oncomplete=()=>{cleanup();resolve();};
      tx.onabort=()=>{cleanup();if(signal?.aborted)resolve();else reject(tx.error||Error("Analytics read aborted"));};
      function accept(row:StoredEvent){
        const {scope:_,...event}=row;
        try {
          if(event.id.startsWith(prefix))event.id=event.id.slice(prefix.length);
          return visit(event)!==false&&!signal?.aborted;
        }
        catch(error){cleanup();reject(error);stop();return false;}
      }
      function scanInDateOrder(){
        const req=idx.openCursor(bounds,"prev");
        req.onsuccess=()=>{
          const c=req.result;if(!c||signal?.aborted)return;
          const event=c.value as StoredEvent;
          if(before&&event.occurredAt===before.occurredAt){const cmp=indexedDB.cmp(c.primaryKey,prefix+before.id);if(cmp>0){c.continuePrimaryKey([scope,before.occurredAt],prefix+before.id);return;}if(cmp===0){c.continue();return;}}
          if(accept(event))c.continue();
        };
      }
      if(!orderIndependent||before){scanInDateOrder();return;}
      const scopeEnd=scope+";",scopeBounds=IDBKeyRange.bound(prefix,scopeEnd,false,true);
      const dated=idx.count(bounds),all=store.count(scopeBounds);
      all.onsuccess=()=>{
        // Keep narrow queries on the date index. Dense ranges can use bounded
        // primary key reads without an IndexedDB schema change.
        if(dated.result<2048||dated.result*2<all.result){scanInDateOrder();return;}
        const count=512;
        function readBatch(after?:string){
          const range=after?IDBKeyRange.bound(after,scopeEnd,true,true):scopeBounds;
          const request=store.getAll(range,count);
          request.onsuccess=()=>{
            const rows=request.result as StoredEvent[];
            for(const row of rows){
              if(signal?.aborted||(row.scope===scope&&row.occurredAt>=from&&row.occurredAt<until&&!accept(row)))return;
            }
            if(rows.length===count)readBatch(rows[count-1].id);
          };
        }
        readBatch();
      };
    });
  }finally{db.close();}
}
const projectionThreshold = 2048;
const projectionBuilds = new Map<string, Promise<void>>();
function rawHistoryCount(store: IDBObjectStore, scope: string, expected: number, check: (matches: boolean) => void) {
  const raw = store.count(IDBKeyRange.bound(scope + ":", scope + ";", false, true));
  raw.onsuccess = () => {
    if (raw.result <= expected) { check(raw.result === expected); return; }
    // Primary keys for a scope containing a colon may overlap this prefix.
    const exact = store.index("scopeDate").count(IDBKeyRange.bound([scope, "\0"], [scope, "\uffff"]));
    exact.onsuccess = () => check(exact.result === expected);
  };
}

async function rebuildExecutionProjection(scope: string, generation: string) {
  const blocks: string[] = [];
  let buffer: ReturnType<typeof packExecutionEvent>[] = [];
  let count = 0, earliest = "", latest = "";
  await scanAnalyticsEvents(scope, new Date("0000-01-01T00:00:00Z"), new Date("9999-12-31T23:59:59Z"), event => {
    buffer.push(packExecutionEvent(event));
    if (!earliest || event.occurredAt < earliest) earliest = event.occurredAt;
    if (event.occurredAt > latest) latest = event.occurredAt;
    count++;
    if (buffer.length === executionProjectionBlockSize) {
      blocks.push(serializeExecutionBlock(buffer));
      buffer = [];
    }
  }, { orderIndependent: true });
  if (count < projectionThreshold) return;
  if (buffer.length) blocks.push(serializeExecutionBlock(buffer));
  const db = await open();
  try {
    const tx = db.transaction(STORE, "readwrite"), done = finished(tx), store = tx.objectStore(STORE);
    rawHistoryCount(store, scope, count, matches => {
      const current = analyticsPreference(scope);
      if (matches && current.generation === generation && !current.purgePending) {
        replaceExecutionProjection(store, scope, generation, count, blocks, { earliest, latest });
      }
    });
    await done;
  } finally { db.close(); }
}

export function prepareExecutionProjection(scope: string) {
  const generation = analyticsPreference(scope).generation;
  const active = projectionBuilds.get(scope);
  if (active) return active;
  const pending = rebuildExecutionProjection(scope, generation).finally(() => projectionBuilds.delete(scope));
  projectionBuilds.set(scope, pending);
  return pending;
}

async function readExecutionProjection<T>(
  scope: string, from: string, until: string, prepare: (blocks: PackedExecutionBlock[]) => () => T, signal?: AbortSignal,
): Promise<{ read?: () => T; rebuild: boolean }> {
  const preference = analyticsPreference(scope);
  if (preference.purgePending || signal?.aborted) return { rebuild: false };
  const db = await open();
  try {
    if (signal?.aborted) return { rebuild: false };
    const tx = db.transaction(STORE, "readonly"), done = finished(tx), store = tx.objectStore(STORE);
    const metadata = readProjectionMetadata(store, scope);
    let read: (() => T) | undefined, countMatches = false, rebuild = false;
    metadata.onsuccess = () => {
      if (signal?.aborted) return;
      const meta = metadata.result;
      if (!meta || meta.version !== executionProjectionVersion || meta.generation !== preference.generation || !meta.earliest || !meta.latest) {
        rebuild = true;
        return;
      }
      const first = Date.parse(meta.earliest), last = Date.parse(meta.latest);
      const queryStart = Date.parse(from), queryEnd = Date.parse(until);
      if (queryEnd <= first || queryStart > last ||
          Math.min(last, queryEnd) - Math.max(first, queryStart) < (last - first) / 2) return;

      const expectedBlocks = Math.ceil(meta.events / executionProjectionBlockSize);
      // Overlap preparation with the raw-key count on the same snapshot. The
      // prepared result is released only after both requests have succeeded.
      const rows = readProjectionBlocks(store, scope);
      rows.onsuccess = () => {
        if (rebuild || signal?.aborted) return;
        if (rows.result.length !== expectedBlocks) {
          rebuild = true;
          return;
        }
        try {
          read = prepare(rows.result.map(row => parseExecutionBlock(row.packed)));
        } catch {
          rebuild = true;
        }
      };

      rawHistoryCount(store, scope, meta.events, matches => {
        countMatches = matches;
        rebuild ||= !matches;
      });
    };
    await done;
    const current = analyticsPreference(scope);
    if (current.generation !== preference.generation || current.purgePending || signal?.aborted) return { rebuild: false };
    return { read: countMatches && !rebuild ? read : undefined, rebuild };
  } finally { db.close(); }
}

type ExecutionAccumulator<T> = { add: (event: ObservedPlanEvent) => void; finish: () => T };
async function queryExecution<T>(
  scope: string, start: Date, end: Date,
  createAccumulator: () => ExecutionAccumulator<T>,
  signal?: AbortSignal, aggregateWhileCounting = false,
): Promise<T> {
  if (signal?.aborted || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    return createAccumulator().finish();
  }
  const from = start.toISOString(), until = end.toISOString();
  const prepare = (blocks: PackedExecutionBlock[]) => {
    const aggregate = () => {
      const accumulator = createAccumulator();
      for (const block of blocks) {
        visitParsedExecutionBlock(block, from, until, accumulator.add, signal);
      }
      return accumulator.finish();
    };
    if (!aggregateWhileCounting) return aggregate;
    const result = aggregate();
    return () => result;
  };
  const projection = await readExecutionProjection(scope, from, until, prepare, signal)
    .catch(() => ({ read: undefined, rebuild: false }));
  let rebuild = projection.rebuild;
  if (projection.read && !signal?.aborted) {
    try { return projection.read(); }
    catch { rebuild = true; }
  }
  const accumulator = createAccumulator();
  let rawRows = 0;
  await scanAnalyticsEvents(scope, start, end, event => { rawRows++; accumulator.add(event); }, { signal, orderIndependent: true });
  if (rebuild && rawRows >= projectionThreshold && !signal?.aborted) {
    void prepareExecutionProjection(scope).catch(() => undefined);
  }
  return accumulator.finish();
}

export function queryObservedExecution<T>(
  scope: string, start: Date, end: Date, createAccumulator: () => ExecutionAccumulator<T>, signal?: AbortSignal,
) {
  return queryExecution(scope, start, end, createAccumulator, signal);
}

export function queryObservedPlanHistory(
  scope: string, history: { start: Date; end: Date }, data: PlannerData,
  allocation: { start: Date; end: Date }, projectIds: string[], signal?: AbortSignal,
) {
  // This accumulator has no external effects. Only the validated result is
  // returned, and a stale projection is discarded before the raw scan.
  return queryExecution(scope, history.start, history.end,
    () => createObservedPlanAccumulator(data, allocation, projectIds), signal, true);
}

export async function readAnalyticsEvents(scope:string,start:Date,end:Date,limit=501,projectIds:string[]=[],filters?:{source?:string;entity?:string},options:{signal?:AbortSignal;before?:AnalyticsPageCursor}={}):Promise<AnalyticsEvent[]>{
  const projects=new Set(projectIds),out:AnalyticsEvent[]=[];
  if(limit<=0)return out;
  await scanAnalyticsEvents(scope,start,end,event=>{
    if((!projects.size||projects.has(event.projectId||"__unassigned__"))&&(!filters?.source||filters.source===event.source)&&(!filters?.entity||filters.entity===event.entityType))out.push(event);
    return out.length<limit;
  },options);
  return out;
}
type StoredPlan=PlanBaseline & {scope:string};
const captured=new Set<string>();
export function captureDailyPlan(scope:string,data:PlannerData,at:string,dayStartTime:string|undefined,generation:string){
  return queue(scope,async()=>{
    const p=analyticsPreference(scope);if(!p.enabled||p.generation!==generation)return;
    const {baselineIdentity,buildPlanBaseline}=await import("./planBaseline");const time=new Date(at);if(!Number.isFinite(time.getTime()))return;
    const identity=baselineIdentity(time,dayStartTime),id=scope+":"+identity.id,cacheKey=id+":"+generation;
    if(captured.has(cacheKey))return false;
    const db=await open();
    try{
      const tx=db.transaction(PLANS,"readwrite"),done=finished(tx),store=tx.objectStore(PLANS);
      const req=store.get(id);req.onsuccess=()=>{const current=analyticsPreference(scope);if(!req.result&&current.enabled&&current.generation===generation)store.add({...buildPlanBaseline(data,time,dayStartTime),scope,id} satisfies StoredPlan);};
      await done;captured.add(cacheKey);if(captured.size>400)captured.delete(captured.values().next().value!);
    }finally{db.close();}
  },"snapshot");
}
export async function readDailyPlans(scope:string,start:Date,end:Date):Promise<PlanBaseline[]>{
  if(analyticsPreference(scope).purgePending)return [];
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return [];
  const db=await open();try{
    const tx=db.transaction(PLANS,"readonly"),idx=tx.objectStore(PLANS).index("scopeDate"),bounds=IDBKeyRange.bound([scope,start.toISOString()],[scope,end.toISOString()],false,true);
    return await new Promise((resolve,reject)=>{const out:PlanBaseline[]=[];const req=idx.openCursor(bounds,"prev");req.onerror=()=>reject(req.error);req.onsuccess=()=>{const c=req.result;if(!c||out.length>=366){resolve(out);return;}const {scope:_,...plan}=c.value as StoredPlan;out.push(plan);c.continue();};});
  }finally{db.close();}
}
const purges=new Map<string,Promise<void>>();
/** A confirmed purge remains pending until IndexedDB and the journal are cleared. */
export function clearAnalytics(scope:string):Promise<void>{
  const active=purges.get(scope);if(active)return active;
  const { generation } = analyticsPreference(scope);
  const work = Promise.resolve(queues.get(scope))
    .then(() => withAnalyticsLock(scope, () => performPurge(scope, generation)))
    .finally(() => { if (purges.get(scope) === work) purges.delete(scope); });
  purges.set(scope,work);return work;
}
async function performPurge(scope:string, requestedGeneration: string){
  try{
    const old=analyticsPreference(scope);
    if (!old.purgePending && old.generation !== requestedGeneration) return;
    const generation=old.purgePending?old.generation:crypto.randomUUID();
    localStorage.setItem(key(scope),JSON.stringify({enabled:false,generation,purgePending:true}));
    signal(scope);
    const pending=pendingKeys(scope);
    const db=await open();
    try{
      const current=analyticsPreference(scope);
      if(!current.purgePending||current.generation!==generation)return;
      const tx=db.transaction([STORE,PLANS],"readwrite"),done=finished(tx);
      for(const name of [STORE,PLANS]){
        const req=tx.objectStore(name).index("scopeDate").openCursor(IDBKeyRange.bound([scope,""],[scope,"\uffff"]));
        req.onsuccess=()=>{const c=req.result;if(c){c.delete();c.continue();}};
      }
      await done;
      const after=analyticsPreference(scope);
      if(after.purgePending&&after.generation===generation){
        for(const k of pending.concat(pendingKeys(scope)))localStorage.removeItem(k);
        localStorage.setItem(key(scope),JSON.stringify({enabled:false,generation}));
        errors.delete(scope);
      }
    }finally{db.close();}
  }catch(error){setError(scope,"purge",true);throw error;}
  finally{signal(scope);}
}

registerAnalyticsRecorder({recordLocalAnalyticsChange,recordTimerTransition,recoverAnalytics,captureDailyPlan});
