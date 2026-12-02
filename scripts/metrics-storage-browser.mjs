import { analyticsPreference, analyticsError, setAnalyticsEnabled, recoverAnalytics, readAnalyticsEvents, scanAnalyticsEvents, prepareExecutionProjection, queryObservedExecution, queryObservedPlanHistory, recordLocalAnalyticsChange, captureDailyPlan, readDailyPlans, clearAnalytics, subscribeAnalytics } from "../src/metrics/activityStore.ts";
import { analyticsPreferenceKey, recordLocalAnalyticsChange as captureChange, recordTimerTransition as captureTimer } from "../src/metrics/activityBridge.ts";
import { createObservedPlanAccumulator } from "../src/metrics/historyAnalysis.ts";
import { readProjectionBlocks, readProjectionMetadata } from "../src/metrics/activityProjection.ts";
import { makeTimerAnalyticsEvent } from "../src/metrics/activityEvents.ts";

const A="metrics-test-account-a", B="metrics-test-account-b";
const at="2026-11-26T09:00:00.000Z", start=new Date("2026-11-26T00:00:00.000Z"), end=new Date("2026-11-27T00:00:00.000Z");
const dbName="navopath-local-analytics-v1";
const journal=(scope,op)=>"navopath.analytics.pending."+encodeURIComponent(scope)+"."+op;
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const task={id:"t",title:"private title",notes:"private notes",dueDate:"",category:"personal",priority:null,goalId:"",completed:false,createdAt:at,updatedAt:at,timelineRecords:[{id:"r",taskId:"t",scheduledDate:"2026-11-26",scheduledStart:"09:00",scheduledEnd:"10:00",executionStatus:"scheduled",createdAt:at}]};
const empty={version:1,importedSeedVersion:"",generatedAt:"",goals:[],projects:[],tasks:[],longTasks:[],events:[],notes:[],drafts:[],chat:[],aiMemories:[]};
const data={...empty,tasks:[task]};
const timer=(n,seconds=10)=>makeTimerAnalyticsEvent("t","stop",at,seconds,"test-"+String(n).padStart(4,"0"),"p");
function putJournal(scope,op,events,generation=analyticsPreference(scope).generation){
  localStorage.setItem(journal(scope,op),JSON.stringify({generation,events}));
}
function openV1(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1);
    req.onupgradeneeded=()=>{req.result.createObjectStore("events",{keyPath:"id"}).createIndex("scopeDate",["scope","occurredAt"]);};
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
  });
}
export async function seedInterrupted(){
  setAnalyticsEnabled(A,true);
  const blocked=await openV1();
  try{
    putJournal(A,"interrupted",[timer(0),timer(0,999),...Array.from({length:619},(_,i)=>timer(i+1))]);
    await recoverAnalytics(A);
    assert(analyticsError(A),"blocked upgrade must surface recovery failure");
    assert(localStorage.getItem(journal(A,"interrupted")),"failed recovery must retain journal");
  }finally{blocked.close();}
  // Recreate renderer/module state in the next phase while keeping real storage.
  return {phase:"blocked upgrade",journalRetained:true};
}
async function withEventsStore(mode, work) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(dbName, 2);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    const transaction = db.transaction("events", mode);
    const result = work(transaction.objectStore("events"));
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    return result?.result;
  } finally {
    db.close();
  }
}

async function verifyDenseAnalyticsScan() {
  const scope = "metrics-dense-test";
  const other = scope + ":other";
  setAnalyticsEnabled(scope, true);
  setAnalyticsEnabled(other, true);
  try {
    for (let offset = 0; offset < 3000; offset += 1000) {
      putJournal(scope, "seed-" + offset, Array.from({ length: 1000 }, (_, i) => timer(offset + i)));
      await recoverAnalytics(scope);
    }
    const [outside, inside] = [{ ...timer(3100), occurredAt: end.toISOString() }, timer(3101)];
    putJournal(scope, "bounds-and-replay", [timer(0, 999), outside, inside]);
    putJournal(other, "foreign", [timer(3102)]);
    await recoverAnalytics(scope);
    await recoverAnalytics(other);

    const rows = [];
    await scanAnalyticsEvents(scope, new Date(at), end, event => { rows.push(event); }, { orderIndependent: true });
    assert(rows.length === 3001 && new Set(rows.map(event => event.id)).size === rows.length, "batched reads lost or duplicated rows");
    assert(!rows.some(event => event.id === outside.id || event.id === timer(3102).id), "batched reads crossed time or account boundaries");
    assert(rows.find(event => event.id === timer(0).id)?.after?.elapsedSeconds === 10, "duplicate replay changed a committed row");
    const controller = new AbortController();
    let count = 0;
    await scanAnalyticsEvents(scope, start, end, () => { if (++count === 700) controller.abort(); }, { orderIndependent: true, signal: controller.signal });
    assert(count === 700, "abort must stop between records in a batched scan");

    const scheduled = { scheduledDate: "2026-11-26", scheduledStart: "09:00", scheduledEnd: "10:00" };
    const lifecycle = [
      { ...inside, id: "projection-created", entityType: "execution", entityId: "r", action: "created", before: undefined, after: scheduled },
      { ...inside, id: "projection-null-end", entityType: "execution", entityId: "r", action: "changed", before: scheduled, after: { ...scheduled, scheduledEndDate: null } },
      { ...inside, id: "projection-task-completed", entityType: "task", entityId: "t", action: "changed", before: { completed: false }, after: { completed: true } },
      { ...inside, id: "projection-task-reopened", entityType: "task", entityId: "t", action: "changed", before: { completed: true }, after: { completed: false } },
      { ...inside, id: "projection-task-remote", entityType: "task", entityId: "t", action: "changed", source: "remote-observed", before: { completed: false }, after: { completed: true } },
    ];
    putJournal(scope, "observed-history", lifecycle);
    await recoverAnalytics(scope);
    await prepareExecutionProjection(scope);
    const expected = 3002 + lifecycle.length;
    const projectedCount = async () => (await withEventsStore("readonly", store => readProjectionMetadata(store, scope)))?.events;
    assert(await projectedCount() === expected, "Legacy account projection was not persisted");
    const makeAccumulator = (projects = []) => () => createObservedPlanAccumulator(data, { start, end }, projects);
    async function assertEqual(projectionCount, projects = [], expectProjection = true) {
      const make = makeAccumulator(projects);
      const raw = make();
      await scanAnalyticsEvents(scope, start, end, raw.add, { orderIndependent: true });
      let accumulatorCalls = 0, usedProjection = false, usedRaw = false;
      const observed = queryObservedExecution(scope, start, end, () => {
        accumulatorCalls++;
        const accumulator = make();
        return {
          add(event) {
            if ("schemaVersion" in event) usedRaw = true;
            else usedProjection = true;
            accumulator.add(event);
          },
          finish: accumulator.finish,
        };
      });
      const range = { start, end };
      const [projected, product] = await Promise.all([
        observed, queryObservedPlanHistory(scope, range, data, range, projects),
      ]);
      assert(accumulatorCalls === 1, "Execution query invoked accumulator factory more than once");
      assert(!(usedProjection && usedRaw), "Execution query mixed projection and raw events");
      assert(usedProjection === expectProjection, "Execution query chose the wrong source");
      assert(JSON.stringify(projected) === JSON.stringify(raw.finish()), "Projection did not preserve observed execution semantics");
      assert(JSON.stringify(product) === JSON.stringify(projected), "Execution view displayed an incorrect projection");
      assert(projected.eventCount === projectionCount, "Projection included an out-of-range or foreign event");
      return projected;
    }
    const initial = await assertEqual(expected - 1, ["p"]);
    assert(initial.taskCompleted === 1 && initial.taskReopened === 1 &&
      initial.comparisons.length === 0, "Mixed event projection produced incorrect lifecycle counts");

    putJournal(scope, "increment", [timer(0, 999), timer(3103)]);
    await recoverAnalytics(scope);
    assert(await projectedCount() === expected + 1, "Projection append did not track one unique new event");
    await assertEqual(expected);

    // Older versions write raw events without updating projection metadata.
    const oldWriter = timer(3104);
    await withEventsStore("readwrite", store => { store.add({ ...oldWriter, id: scope + ":" + oldWriter.id, scope }); });
    assert(await projectedCount() === expected + 1, "Old-client fixture unexpectedly changed projection metadata");
    await assertEqual(expected + 1, [], false);
    await prepareExecutionProjection(scope);
    assert(await projectedCount() === expected + 2, "Projection was not rebuilt after an older writer appended");
    await assertEqual(expected + 1, [], true);

    // Undo compensation and duplicate replay while the projection is active.
    const edited = { ...data, tasks: [{ ...task, estimatedHours: 2 }] };
    const scopeGen = analyticsPreference(scope).generation;
    await recordLocalAnalyticsChange(scope, data, edited, at, "client", "proj-core", scopeGen);
    await recordLocalAnalyticsChange(scope, edited, data, "2026-11-26T09:02:00.000Z", "undo", "proj-undo", scopeGen, { reversesOperationId: "proj-core" });
    await recordLocalAnalyticsChange(scope, data, edited, at, "client", "proj-core", scopeGen);
    assert(await projectedCount() === expected + 4, "Projection did not stay idempotent across undo and duplicate replay");
    const undoLinked = (await readAnalyticsEvents(scope, start, end, 50, [], { source: "undo" })).find(e => e.operationId === "proj-undo");
    assert(undoLinked?.reversesEventId === "proj-core:task:t", "Active projection broke undo event linking");
    await assertEqual(expected + 3, [], true);

    // Corrupt projection chunk fallback and retry rebuild without leaking partial projection records.
    await withEventsStore("readwrite", store => {
      const blocks = readProjectionBlocks(store, scope);
      blocks.onsuccess = () => {
        const firstBlock = blocks.result[0];
        if (firstBlock) store.put({ ...firstBlock, packed: "{corrupt" });
      };
    });
    await assertEqual(expected + 3, [], false);
    await prepareExecutionProjection(scope);
    await assertEqual(expected + 3, [], true);

    assert((await queryObservedExecution(other, start, end, makeAccumulator())).eventCount === 1,
      "A second account received the first account's projection");
    await clearAnalytics(scope);
    assert(await projectedCount() === undefined, "Private projection survived a confirmed history purge");
    assert((await queryObservedExecution(other, start, end, makeAccumulator())).eventCount === 1,
      "History purge removed another account's events");
    setAnalyticsEnabled(scope, true);
    assert((await queryObservedExecution(scope, start, end, makeAccumulator())).eventCount === 0,
      "Re-enabled scope retained cleared history");
  } finally {
    await clearAnalytics(scope);
    await clearAnalytics(other);
  }
}

export async function recoverAndExercise(){
  await verifyDenseAnalyticsScan();
  assert(localStorage.getItem(journal(A,"interrupted")),"journal survives renderer reload");
  setAnalyticsEnabled(A,false);
  await recoverAnalytics(A);
  assert(!analyticsError(A),"recovery after reload and pause must succeed");
  assert(!localStorage.getItem(journal(A,"interrupted")),"replayed journal removed only after commit");
  const all=await readAnalyticsEvents(A,start,end,1000);
  assert(all.length===620,"duplicate ID in one transaction must not abort batch");
  assert(all.find(e=>e.id===timer(0).id)?.after?.elapsedSeconds===10,"first immutable event wins");
  putJournal(A,"replay",[timer(0,999)]);
  await recoverAnalytics(A);
  assert((await readAnalyticsEvents(A,start,end,1000)).length===620,"replay must be idempotent");
  assert((await readAnalyticsEvents(A,start,end,1000)).find(e=>e.id===timer(0).id)?.after?.elapsedSeconds===10,"replay must preserve first payload");
  const visited=[];
  let before;
  for(;;){
    const rows=await readAnalyticsEvents(A,start,end,50,["p"],{entity:"timer"},{before});
    if(!rows.length)break;
    visited.push(...rows.map(e=>e.id));const last=rows[rows.length-1];before={occurredAt:last.occurredAt,id:last.id};
  }
  assert(visited.length===620&&new Set(visited).size===620,"equal-timestamp keyset pages must have no omissions or duplicates");
  assert(visited.join("|")===all.map(e=>e.id).join("|"),"page order must match full range");
  assert((await readAnalyticsEvents(A,start,end,50,["other"])).length===0,"project filter");
  assert((await readAnalyticsEvents(A,new Date(at),new Date(at),50)).length===0,"empty range");
  assert((await readAnalyticsEvents(A,start,new Date(at),50)).length===0,"end boundary exclusive");
  let scanned=0;const controller=new AbortController();
  await scanAnalyticsEvents(A,start,end,()=>{if(++scanned===17)controller.abort();},{signal:controller.signal});
  assert(scanned===17,"abort must stop cursor traversal");
  setAnalyticsEnabled(B,true);
  const gB=analyticsPreference(B).generation;
  await recordLocalAnalyticsChange(B,empty,data,at,"client","local-create",gB);
  await captureDailyPlan(B,data,at,"00:00",gB);
  await captureDailyPlan(B,empty,at,"00:00",gB);
  const other=await readAnalyticsEvents(B,start,end,1000);
  assert(other.length===2,"separate scope must retain task and record only");
  assert(!JSON.stringify(other).includes("private"),"history must omit task text");
  const plans=await readDailyPlans(B,start,end);
  assert(plans.length===1&&plans[0].rows.length===1,"first daily snapshot immutable");
  assert((await readAnalyticsEvents(A,start,end,1000)).length===620,"other scope must not affect A");
  const oldGeneration=analyticsPreference(A).generation;
  // Inject a storage-open interruption while executing the real confirmed purge.
  const original=indexedDB.open;
  indexedDB.open=()=>{throw Error("injected open failure");};
  try{let rejected=false;try{await clearAnalytics(A);}catch{rejected=true;}assert(rejected&&analyticsPreference(A).purgePending,"failed purge must persist retry marker");}
  finally{indexedDB.open=original;}
  assert((await readAnalyticsEvents(A,start,end,1000)).length===0,"pending purge must hide prior history");
  let blockedEnable=false;try{setAnalyticsEnabled(A,true);}catch{blockedEnable=true;}
  assert(blockedEnable,"cannot enable before purge completes");
  putJournal(A,"stale",[timer(700)],oldGeneration);
  return {phase:"recovery, paging, isolation and interrupted purge",events:all.length,pages:Math.ceil(visited.length/50),abortedAfter:scanned,batchedScan:true,executionProjection:true};
}
export async function recoverPurge(){
  assert(analyticsPreference(A).purgePending,"confirmed purge marker survives reload");
  await recoverAnalytics(A);
  assert(!analyticsPreference(A).purgePending&&!analyticsPreference(A).enabled,"purge retry completes and leaves recording paused");
  assert((await readAnalyticsEvents(A,start,end,1000)).length===0,"purge removes old history");
  assert(!localStorage.getItem(journal(A,"stale")),"purge removes stale journal");
  assert((await readAnalyticsEvents(B,start,end,1000)).length===2,"purge must preserve other scope");
  assert((await readDailyPlans(B,start,end)).length===1,"purge must preserve other scope snapshots");
  setAnalyticsEnabled(A,true);
  await recordLocalAnalyticsChange(A,empty,data,at,"client","fresh",analyticsPreference(A).generation);
  await captureDailyPlan(A,data,at,"00:00",analyticsPreference(A).generation);
  assert((await readAnalyticsEvents(A,start,end,1000)).length===2,"fresh opt-in records again");
  const edited={...data,tasks:[{...task,estimatedHours:2}]};
  captureChange(A,data,edited,at,"ai","ai-edit");
  const immediateKey = Object.keys(localStorage).find(key => key.startsWith(journal(A, "ai-edit") + "."));
  const immediate = immediateKey && localStorage.getItem(immediateKey);
  assert(immediate&&JSON.parse(immediate).events[0].source==="ai","warmed bridge must journal before returning");
  assert(!immediate.includes("private"),"synchronous journal must remain allowlisted");
  captureTimer(A,"t","discard",at,35,"p","r");
  const timerPending=Object.keys(localStorage).filter(k=>k.startsWith("navopath.analytics.pending."+encodeURIComponent(A)+".")).map(k=>JSON.parse(localStorage.getItem(k))).flatMap(j=>j.events).find(e=>e.entityType==="timer");
  assert(timerPending?.after?.mode==="stopwatch"&&timerPending.after.timelineRecordId==="r"&&timerPending.after.elapsedSeconds===35,"timer metadata must be journaled before return");
  setAnalyticsEnabled(A,false);
  captureChange(A,edited,data,at,"client","while-paused");
  assert(!Object.keys(localStorage).some(key => key.startsWith(journal(A,"while-paused"))),"paused recorder must not accept new operations");
  await recoverAnalytics(A);
  assert((await readAnalyticsEvents(A,start,end,50,[],{source:"ai"})).length===1,"accepted AI event survives pause and is filterable");
  const persistedTimer=(await readAnalyticsEvents(A,start,end,50,[],{entity:"timer"}))[0];
  assert(persistedTimer?.after?.timelineRecordId==="r","known timer execution persisted");
  const undoAt = "2026-11-26T09:01:00.000Z";
  setAnalyticsEnabled(A, true);
  const scopeGeneration = analyticsPreference(A).generation;
  await recordLocalAnalyticsChange(A, data, edited, at, "client", "core-edit", scopeGeneration);
  await recordLocalAnalyticsChange(A, edited, data, undoAt, "undo", "undo-edit", scopeGeneration, { reversesOperationId: "core-edit" });
  await recordLocalAnalyticsChange(A, data, edited, undoAt, "undo", "undo-before-opt-in", scopeGeneration, { reversesOperationId: "historical-core-edit" });
  const compensations = await readAnalyticsEvents(A,start,end,50,[],{source:"undo"});
  const undoEdit = compensations.find(event => event.operationId === "undo-edit");
  assert(undoEdit?.reversesOperationId === "core-edit" && undoEdit.reversesEventId === "core-edit:task:t","undo must link to the original stored event");
  assert(compensations.find(event => event.operationId === "undo-before-opt-in")?.reversesEventId === undefined,"do not link to unseen original events");
  const gapScope = "metrics-test-capture-gap";
  setAnalyticsEnabled(gapScope, true);
  const { generation: gapGeneration, hasGaps } = analyticsPreference(gapScope);
  assert(!hasGaps, "New scope must start without a coverage gap");
  const realSetItem = Storage.prototype.setItem;
  const realOpen = indexedDB.open;
  Storage.prototype.setItem = function (key, value) {
    if (key.startsWith(journal(gapScope, "injected-lost-write") + ".")) throw Error("injected journal quota failure");
    return realSetItem.call(this, key, value);
  };
  indexedDB.open = () => { throw Error("injected IndexedDB open failure"); };
  try {
    await recordLocalAnalyticsChange(gapScope, data, edited, at, "client", "injected-lost-write", gapGeneration);
    assert(analyticsError(gapScope) && analyticsPreference(gapScope).hasGaps, "Unrecoverable capture loss must expose a persistent coverage gap");
  } finally {
    Storage.prototype.setItem = realSetItem;
    indexedDB.open = realOpen;
  }
  await recoverAnalytics(gapScope);
  assert(analyticsPreference(gapScope).hasGaps, "Recovering other events cannot hide a recorded gap");
  await clearAnalytics(gapScope);
  await clearAnalytics(A);
  assert((await readAnalyticsEvents(A,start,end,1000)).length===0&&(await readDailyPlans(A,start,end)).length===0,"normal clear deletes events and snapshots");
  return {phase:"purge recovery and fresh opt-in",otherScopePreserved:true,synchronousCapture:true,aiAttribution:true,stopwatchLink:true};
}

export function exerciseSharedRenderer() {
  const scope = "metrics-two-live-renderers";
  let notifications = 0;
  subscribeAnalytics(scope, () => { notifications++; });
  window.sharedMetrics = {
    enable: enabled => setAnalyticsEnabled(scope, enabled),
    generation: () => analyticsPreference(scope).generation,
    count: () => notifications,
    write(id, generation = analyticsPreference(scope).generation, operation = id) {
      const item = { ...task, id, timelineRecords: undefined };
      return recordLocalAnalyticsChange(scope, empty, { ...empty, tasks: [item] }, at, "client", operation, generation);
    },
    read: () => readAnalyticsEvents(scope, start, end, 50),
    replay: () => recoverAnalytics(scope),
    clear: () => clearAnalytics(scope),
    paused: () => !analyticsPreference(scope).enabled,
    holdLock() {
      return new Promise(resolve => {
        void navigator.locks.request("navopath-analytics:" + scope, () => {
          resolve(true);
          return new Promise(() => {});
        });
      });
    },
  };
  return true;
}
