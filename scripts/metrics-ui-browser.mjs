import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {MetricsInsights} from "../src/metrics/MetricsInsights.tsx";
import {analyticsPreference,setAnalyticsEnabled,recordLocalAnalyticsChange,captureDailyPlan,scanAnalyticsEvents,prepareExecutionProjection,queryObservedExecution,queryObservedPlanHistory,recoverAnalytics,clearAnalytics} from "../src/metrics/activityStore.ts";
import {createObservedPlanAccumulator} from "../src/metrics/historyAnalysis.ts";
import {readSavedViews} from "../src/metrics/savedViews.ts";
import "../src/app.css";
import "../src/ui-primitives.css";

const assert=(condition,message)=>{if(!condition)throw Error(message);};
const wait=async (condition,message)=>{for(let i=0;i<250;i++){const value=condition();if(value)return value;await new Promise(resolve=>setTimeout(resolve,20));}throw Error(message);};
const iso=(d,h)=>new Date(2026,10,d,h).toISOString();
const created=iso(25,8),scope="metrics-ui-a",other="metrics-ui-b";
const taskName="FixtureTask_"+"VeryLongLabel".repeat(12),projectName="FixtureProject_"+"LongLabel".repeat(12);
const record=(id,date,start,end,status="completed")=>({id,taskId:"t",scheduledDate:date,scheduledStart:start,scheduledEnd:end,executionStatus:status,createdAt:created,engagement:70});
const task={id:"t",title:taskName,notes:"",dueDate:"",category:"personal",priority:null,goalId:"",projectId:"p",completed:true,createdAt:created,updatedAt:created,timelineRecords:[record("r","2026-11-25","09:00","10:00"),record("r2","2026-11-26","10:00","11:00")]};
const data={version:1,importedSeedVersion:"",generatedAt:"",goals:[],projects:[{id:"p",title:projectName,category:"personal",notes:"",completed:false,color:"#557799",createdAt:created,updatedAt:created}],tasks:[task],longTasks:[],events:[],notes:[],drafts:[],chat:[],aiMemories:[],timeEntries:[{id:"te",taskId:"t",timelineRecordId:"r",startAt:iso(25,9),endAt:iso(25,10),durationMinutes:45,source:"manual",createdAt:created,updatedAt:created}]};
const query={range:"custom",customStart:"2026-11-25",customEnd:"2026-11-26",group:"project",display:"duration",habit:"include",completion:"all",projects:[]};
const button=(name,root=document)=>[...root.querySelectorAll("button")].find(el=>el.textContent.trim()===name);
const heading=name=>[...document.querySelectorAll("h3")].find(el=>el.textContent.includes(name));
const click=async(name,root=document)=>(await wait(()=>button(name,root),"Missing button: "+name)).click();
const tick=()=>new Promise(resolve=>setTimeout(resolve,60));

export async function exerciseUi(){
  localStorage.removeItem("navopath.metrics.views.v1."+encodeURIComponent(scope));
  localStorage.removeItem("navopath.metrics.views.v1."+encodeURIComponent(other));
  if(!analyticsPreference(scope).enabled)setAnalyticsEnabled(scope,true);
  const gen=analyticsPreference(scope).generation;
  const scheduled={...data,tasks:[{...task,completed:false,timelineRecords:[record("r","2026-11-25","09:00","10:00","scheduled")]}],timeEntries:[]};
  await recordLocalAnalyticsChange(scope,{...data,tasks:[],timeEntries:[]},scheduled,iso(25,8),"client","ui-create",gen);
  await recordLocalAnalyticsChange(scope,scheduled,data,iso(25,11),"client","ui-complete",gen);
  await captureDailyPlan(scope,scheduled,iso(25,8),"00:00",gen);
  document.body.innerHTML='<div id="root"></div>';
  // Use the real stylesheet and the production component; keep the fixture independent of authentication.
  const style=document.createElement("style");style.textContent="html,body,#root{margin:0;width:100%;min-width:0;height:100%;overflow:auto;} #fixture{box-sizing:border-box;width:100%;min-width:0;padding:8px;--paper-bg:#fff;--paper-rule:#ddd;--paper-rule-strong:#aaa;--text-main:#222;--text-muted:#666;--accent-active:#3266ad;background:var(--paper-bg);color:var(--text-main);font:14px system-ui;} #fixture.theme-dark{--paper-bg:#202124;--paper-rule:#444;--paper-rule-strong:#777;--text-main:#eee;--text-muted:#aaa;--accent-active:#8eb6ff;}";document.head.append(style);
  function Fixture(){
    const [q,setQ]=useState(query),[account,setAccount]=useState(scope),[theme,setTheme]=useState("light");
    window.metricsFixture={setAccount,setTheme};
    return React.createElement("main",{id:"fixture",className:theme==="dark"?"df-app theme-dark":"df-app theme-light"},React.createElement(MetricsInsights,{scope:account,data,referenceDate:"2026-11-26",dayStartTime:"00:00",weekStartsOn:1,engagementEnabled:true,projectIds:q.projects,habitMode:q.habit,completion:q.completion,lang:"en",query:q,onApplyQuery:setQ}));
  }
  const root=createRoot(document.getElementById("root"));root.render(React.createElement(Fixture));
  await wait(()=>document.querySelector("[role=tablist][data-np-segmented]"),"Metrics tabs not mounted");
  const selectView=async(name,title)=>{await click(name,document.querySelector("[role=tablist][data-np-segmented]"));await wait(()=>heading(title),"View did not load: "+title);};
  const checkGeometry=()=>{
    const shell=document.getElementById("fixture"),outer=shell.getBoundingClientRect();
    assert(shell.scrollWidth<=shell.clientWidth+2,"Metrics panel escaped horizontal bounds "+shell.scrollWidth+"/"+shell.clientWidth);
    for(const el of shell.querySelectorAll(".df-metric-insight-table,.df-metric-insight-trend,.df-metric-hour-grid,.df-metric-group-row")){
      const r=el.getBoundingClientRect();assert(r.left>=outer.left-2&&r.right<=outer.right+2,"Overflow container escaped panel: "+el.className);
    }
  };
  await selectView("Projects","Project comparison");
  (await wait(()=>document.querySelector(".df-metric-group-row"),"Project row missing")).click();
  await wait(()=>heading("Tasks and independent executions"),"Project details not loaded");
  await click(taskName);await wait(()=>heading("Execution details"),"Task execution details not loaded");
  assert(document.querySelectorAll(".df-metric-insight-table[tabindex='0']").length>0,"Tables need keyboard scroll entry");
  const trend=await wait(()=>document.querySelector(".df-metric-insight-trend button"),"Project trend missing");
  trend.click();await wait(()=>button("Clear date filter"),"Date selection did not show clear action");
  await wait(()=>button(taskName),"Date selection lost project task");
  let exported;
  const makeUrl=URL.createObjectURL,anchorClick=HTMLAnchorElement.prototype.click;
  URL.createObjectURL=blob=>{exported=blob;return makeUrl.call(URL,blob);};
  HTMLAnchorElement.prototype.click=function(){if(!this.download)return anchorClick.call(this);};
  try{await click("Export all executions in scope");await wait(()=>exported,"CSV not created");const csv=await exported.text();assert(csv.includes("Record ID")&&csv.includes('"r"')&&!csv.includes('"r2"'),"Date CSV must contain selected day only");}
  finally{URL.createObjectURL=makeUrl;HTMLAnchorElement.prototype.click=anchorClick;}
  await click("Clear date filter");await tick();checkGeometry();
  window.metricsFixture.setTheme("dark");await tick();checkGeometry();
  await selectView("Time","Time trend");await click("Completed schedule heatmap");await wait(()=>document.querySelector(".df-metric-calendar-grid"),"Completed schedule heatmap not loaded");checkGeometry();
  await selectView("Engagement","Daily rating trend");checkGeometry();
  await selectView("Overview","Weekly rhythm");checkGeometry();
  const rhythmMode=document.querySelector("select.df-rhythm-mode");
  assert([...rhythmMode?.options||[]].some(option=>option.value==="tracked"),"Weekly rhythm must offer measured time for the fixture");
  rhythmMode.value="tracked";
  rhythmMode.dispatchEvent(new Event("change",{bubbles:true}));
  const rhythmDay=await wait(()=>[...document.querySelectorAll("button.df-rhythm-day")].find(day=>day.querySelector("[data-series]")),"No populated rhythm day");
  rhythmDay.click();
  const rhythmDetailId=rhythmDay.getAttribute("aria-controls");
  await wait(()=>rhythmDay.getAttribute("aria-expanded")==="true"&&document.getElementById(rhythmDetailId)?.textContent.includes(taskName),"Rhythm day details did not show the task");
  await selectView("Execution","First observed daily plan");await wait(()=>document.querySelector(".df-metric-insight-scatter circle"),"Observed execution scatter missing");
  const circle=document.querySelector(".df-metric-insight-scatter circle"),cx=circle.getAttribute("cx");
  await click("Last observed schedule");await wait(()=>button("Last observed schedule")?.getAttribute("aria-checked")==="true","Scatter reference did not switch");assert(cx===document.querySelector(".df-metric-insight-scatter circle").getAttribute("cx"),"Unchanged schedule should have identical point");checkGeometry();
  await selectView("History","Local detailed history");await wait(()=>document.querySelector(".df-metric-insight-history details"),"Recorded history not visible");
  const saved=document.querySelector(".df-metric-saved-views");saved.open=true;const input=saved.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"Fixture only");input.dispatchEvent(new Event("input",{bubbles:true}));
  await wait(()=>!button("Save as new",saved).disabled,"Saved-view input not accepted");await click("Save as new",saved);await wait(()=>readSavedViews(scope).some(v=>v.name==="Fixture only"),"Saved view not persisted");
  await selectView("Time","Time trend");await click("Completed schedule heatmap");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"Calendar preset");input.dispatchEvent(new Event("input",{bubbles:true}));
  await click("Save as new",saved);
  const preset=await wait(()=>readSavedViews(scope).find(v=>v.name==="Calendar preset"),"Calendar preset not persisted");
  await click("Table");await selectView("Overview","Weekly rhythm");
  const picker=saved.querySelector("select");
  picker.value="";picker.dispatchEvent(new Event("change",{bubbles:true}));
  picker.value=preset.id;picker.dispatchEvent(new Event("change",{bubbles:true}));
  await wait(()=>button("Time")?.getAttribute("aria-selected")==="true"&&button("Completed schedule heatmap")?.getAttribute("aria-checked")==="true","Restored view/chart selections did not follow the preset");
  window.metricsFixture.setAccount(other);await wait(()=>document.querySelector(".df-metric-saved-views select")?.options.length===1,"Account switch leaked saved view");
  await selectView("Projects","Project comparison");
  const keyButton=await wait(()=>button("Time",document.querySelector("[role=tablist][data-np-segmented]")),"Keyboard target missing");keyButton.focus();
  window.verifyMetricsKeyboard=async()=>{await wait(()=>heading("Time trend"),"Keyboard did not activate Time tab");checkGeometry();return true;};
  return {width:innerWidth,height:innerHeight,projectDrilldown:true,csv:true,history:true,accountIsolation:true,themeGeometry:true,views:6};
}

export async function exerciseMetricsBenchmark() {
  async function waitForBenchmark(condition, message) {
    const deadline = performance.now() + 60_000;
    while (performance.now() < deadline) {
      const found = condition();
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw Error(message);
  }
  const count = 100_000;
  const benchScope = "metrics-indexeddb-benchmark";
  const tracked = [];
  const tasks = Array.from({ length: count / 4 }, (_, index) => {
    const id = "bench-task-" + index;
    const recordId = "bench-execution-" + index;
    tracked.push({ id: "bench-time-" + index, taskId: id, timelineRecordId: recordId,
      startAt: iso(25, 10), endAt: iso(25, 11), durationMinutes: 60, source: "manual", createdAt: created, updatedAt: created });
    return { ...task, id, title: id, timelineRecords: [{ ...record(recordId, "2026-11-25", "10:00", "11:00"), taskId: id }] };
  });
  const fixtureData = { ...data, tasks, timeEntries: tracked };
  const moments = [8, 9, 10, 11].map(hour => iso(25, hour));
  const scheduled = { scheduledDate: "2026-11-25", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" };
  const moved = { ...scheduled, scheduledStart: "10:00", scheduledEnd: "11:00" };
  const completed = { ...moved, executionStatus: "completed" };
  const snapshots = [scheduled, moved, completed, completed];
  const range = { start: new Date(iso(25, 0)), end: new Date(iso(27, 0)) };
  setAnalyticsEnabled(benchScope, true);
  const { generation } = analyticsPreference(benchScope);
  const journalPrefix = "navopath.analytics.pending." + encodeURIComponent(benchScope) + ".";
  const longTasks = [];
  const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries()));
  observer.observe({ type: "longtask" });
  const root = createRoot(document.body.appendChild(document.createElement("main")));
  try {
    const appendStart = performance.now();
    for (let offset = 0; offset < count; offset += 1000) {
      const events = Array.from({ length: 1000 }, (_, index) => {
        const position = offset + index;
        const taskIndex = Math.floor(position / 4), step = position % 4;
        const id = "bench-event-" + position;
        return {
          id, schemaVersion: 1, operationId: id, entityType: "execution", entityId: "bench-execution-" + taskIndex,
          taskId: tasks[taskIndex].id, projectId: "p", occurredAt: moments[step], source: "client",
          action: step === 0 ? "created" : "changed", before: snapshots[step - 1], after: snapshots[step],
        };
      });
      // Recover one bounded batch through the same journal and IndexedDB append path as the app.
      const batchKey = journalPrefix + offset;
      localStorage.setItem(batchKey, JSON.stringify({ generation, events }));
      await recoverAnalytics(benchScope);
      assert(!localStorage.getItem(batchKey), "Metrics benchmark journal did not commit");
    }
    const appendMs = performance.now() - appendStart;
    const queryParameters = new URLSearchParams(location.search);
    const compare = queryParameters.has("compareScan");
    async function measureScan(orderIndependent) {
      const started = performance.now();
      const accumulator = createObservedPlanAccumulator(fixtureData, range);
      let decoded = 0;
      await scanAnalyticsEvents(benchScope, range.start, range.end, event => { decoded++; accumulator.add(event); }, { orderIndependent });
      const aggregate = accumulator.finish();
      const duration = performance.now() - started;
      assert(decoded === count && aggregate.moveCount === tasks.length && aggregate.comparisons.length === tasks.length, "IndexedDB benchmark totals do not match the fixture");
      return { duration, decoded, comparisons: aggregate.comparisons.length, aggregate };
    }

    let cursorScan;
    if (compare && Number(queryParameters.get("compareScan")) % 2 === 0) cursorScan = await measureScan(false);
    const batchedScan = await measureScan(true);
    if (compare && !cursorScan) cursorScan = await measureScan(false);
    const { duration: scanAggregateMs, decoded, comparisons } = batchedScan;
    const buildStart = performance.now();
    await prepareExecutionProjection(benchScope);
    const projectionBuildMs = performance.now() - buildStart;
    let productQueryMs = 0;
    const measureProduct = async () => {
      const started = performance.now();
      const result = await queryObservedPlanHistory(benchScope, range, fixtureData, range, []);
      productQueryMs = performance.now() - started;
      assert(JSON.stringify(result) === JSON.stringify(batchedScan.aggregate), "Product execution history changed the entire aggregate");
    };
    const productFirst = Number(queryParameters.get("productOrder")) % 2 === 0;
    if (productFirst) await measureProduct();
    const projectedStart = performance.now();
    let aggregateStarted = 0, projectionAggregateMs = 0;
    const projected = await queryObservedExecution(benchScope, range.start, range.end, () => {
      aggregateStarted = performance.now();
      const accumulator = createObservedPlanAccumulator(fixtureData, range);
      return {
        add: accumulator.add,
        finish() {
          const result = accumulator.finish();
          projectionAggregateMs = performance.now() - aggregateStarted;
          return result;
        },
      };
    });
    const projectedQueryMs = performance.now() - projectedStart;
    const projectionReadMs = aggregateStarted ? aggregateStarted - projectedStart : projectedQueryMs;
    assert(JSON.stringify(projected) === JSON.stringify(batchedScan.aggregate), "Stored execution projection changed the entire aggregate");
    if (!productFirst) await measureProduct();
    root.render(React.createElement(MetricsInsights, { scope: benchScope, data: fixtureData, referenceDate: "2026-11-26",
      dayStartTime: "00:00", weekStartsOn: 1, engagementEnabled: false, projectIds: [], habitMode: query.habit,
      completion: query.completion, lang: "en", query, onApplyQuery() {} }));
    const execution = await waitForBenchmark(() => button("Execution"), "Benchmark Execution tab did not mount");
    const updateStart = performance.now();
    const domReady = new Promise((resolve, reject) => {
      const targetText = "Total comparison samples: " + tasks.length;
      const checkDom = () => {
        if (button("Retry read")) { cleanup(); reject(Error("Metrics Execution reported a history read failure")); return true; }
        if (document.body.textContent.includes(targetText)) { cleanup(); resolve(performance.now() - updateStart); return true; }
        return false;
      };
      const domObserver = new MutationObserver(() => { checkDom(); });
      const timer = setTimeout(() => { cleanup(); reject(Error("IndexedDB history did not render the expected sample count")); }, 60_000);
      function cleanup() { domObserver.disconnect(); clearTimeout(timer); }
      domObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
      execution.click();
      checkDom();
    });
    const domVisibleMs = await domReady;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const viewUpdateMs = performance.now() - updateStart;
    longTasks.push(...observer.takeRecords());
    let compatibilityChecks;
    if (queryParameters.has("compactCompatibility")) {
      async function dbProbe(mode, work) {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open("navopath-local-analytics-v1", 2);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        try {
          return await new Promise((resolve, reject) => {
            const tx = db.transaction("events", mode);
            let result;
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || Error("Probe transaction aborted"));
            tx.oncomplete = () => resolve(result);
            work(tx.objectStore("events"), value => { result = value; });
          });
        } finally { db.close(); }
      }
      const prefix = "\0observed-plan:" + JSON.stringify(benchScope) + ":";
      const metaKey = prefix + "metadata";
      const blockPrefix = prefix + "chunk:";
      await dbProbe("readwrite", store => {
        const meta = store.get(metaKey);
        meta.onsuccess = () => {
          if (meta.result?.version !== 2) { store.transaction.abort(); return; }
          store.put({ ...meta.result, version: 1 });
        };
        const rows = store.getAll(IDBKeyRange.bound(blockPrefix, blockPrefix + "\uffff"));
        rows.onsuccess = () => {
          for (const row of rows.result) {
            const [dictionary, payload] = JSON.parse(row.packed);
            for (const event of payload) {
              if (event[9] !== null) event[9] = dictionary[event[9]];
              if (event[10] !== null) event[10] = dictionary[event[10]];
            }
            store.put({ ...row, packed: JSON.stringify(payload) });
          }
        };
      });
      const result = await queryObservedPlanHistory(benchScope, range, fixtureData, range, []);
      assert(JSON.stringify(result) === JSON.stringify(batchedScan.aggregate), "Legacy projection fallback lost history");
      await prepareExecutionProjection(benchScope);
      const v2 = await dbProbe("readonly", (store, finish) => {
        const meta = store.get(metaKey);
        meta.onsuccess = () => finish(meta.result?.version === 2 && meta.result.events === count);
      });
      assert(v2, "Legacy projection was not rebuilt as compact format");
      let testedWindows = 0;
      for (const [start, end, ids] of [[8,11,[]],[8,12,["p"]],[8,12,["missing"]],[9,11,[]],[9,10,[]],[12,13,[]]]) {
        const window = {start:new Date(iso(25,start)),end:new Date(iso(25,end))};
        const raw = createObservedPlanAccumulator(fixtureData, range, ids);
        await scanAnalyticsEvents(benchScope, window.start, window.end, raw.add, {orderIndependent:true});
        const optimized = await queryObservedPlanHistory(benchScope,window,fixtureData,range,ids);
        assert(JSON.stringify(optimized) === JSON.stringify(raw.finish()), "Compact projection changed a filtered/windowed result");
        testedWindows++;
      }
      compatibilityChecks = { legacyFallback: true, rebuilt: true, testedWindows };
    }
    return { count, compatibilityChecks, decoded, comparisons, appendMs, scanAggregateMs, projectionBuildMs, projectionReadMs, projectionAggregateMs, projectedQueryMs, productQueryMs, domVisibleMs, viewUpdateMs,
      ...(cursorScan ? { cursorScanAggregateMs: cursorScan.duration } : {}),
      totalMs: appendMs + scanAggregateMs + viewUpdateMs, longTasks: longTasks.length,
      maxLongTaskMs: Math.max(0, ...longTasks.map(entry => entry.duration)) };
  } finally {
    observer.disconnect();
    root.unmount();
    await clearAnalytics(benchScope);
  }
}
