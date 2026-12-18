const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

if (process.versions.electron) {
  runRenderer().catch(error => { console.error(error); require("electron").app.exit(1); });
} else {
  runServer().catch(error => { console.error(error); process.exitCode = 1; });
}
async function runServer() {
  const { createServer } = await import("vite");
  const { buildPreviewCatalog } = await import("./build-plugin-preview.mjs");
  const { PLUGIN_RELEASE_CATALOG_URL } = await import("../src/extensions/previewCatalogV2.ts");
  const pluginBase = new URL(".", PLUGIN_RELEASE_CATALOG_URL).href;
  const preview = await buildPreviewCatalog(pluginBase, ["reading"]);
  const quickCapture = process.env.NAVOPATH_QUICK_CAPTURE_ONLY === "1" || process.env.NAVOPATH_INTENT_ONLY === "1"
    ? await buildPreviewCatalog(pluginBase, ["quick-capture"]) : null;
  const dailyOverview = process.env.NAVOPATH_DAILY_OVERVIEW_ONLY === "1" || process.env.NAVOPATH_INTENT_ONLY === "1"
    ? await buildPreviewCatalog(pluginBase, ["daily-overview"]) : null;
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "navopath-metrics-test-"));
  const freePort = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
  const server = await createServer({
    root: path.resolve(__dirname, ".."), configFile: false, logLevel: "error",
    server: { host: "127.0.0.1", port: freePort, strictPort: true, hmr: false },
    plugins: [{ name: "isolated-metrics-test", configureServer(server) {
      server.middlewares.use("/__plugin_v2_fixture", (_req,res)=>{
        res.setHeader("Content-Type","application/json");res.end(JSON.stringify(preview));
      });
      server.middlewares.use("/__daily_overview_fixture", (_req, res) => {
        res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(dailyOverview));
      });
      server.middlewares.use("/__quick_capture_fixture", (_req, res) => {
        res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(quickCapture));
      });
      server.middlewares.use("/__metrics_test", (_req, res) => {
        res.setHeader("Content-Type", "text/html");
        res.end(`<!doctype html><html><body>Isolated Metrics storage test<script type="module">
          const phase=new URL(location.href).searchParams.get("phase");
          window.metricsResult=(phase==="exerciseDailyOverview"?import("/scripts/daily-overview-browser.mjs"):phase==="exerciseQuickCapture"?import("/scripts/quick-capture-browser.mjs"):(phase==="exerciseUi"||phase==="exerciseMetricsBenchmark")?import("/scripts/metrics-ui-browser.mjs"):phase==="exerciseConnections"?import("/scripts/connections-ui-browser.mjs"):phase==="exerciseMotion"?import("/scripts/stability-motion-browser.mjs"):phase==="exerciseSettings"?import("/scripts/settings-ui-browser.mjs"):phase==="exerciseIntent"?import("/scripts/intent-ui-browser.mjs"):phase==="exerciseDragProjection"?import("/scripts/drag-projection-browser.mjs"):phase==="exerciseSideWorkspace"?import("/scripts/side-workspace-browser.mjs"):(phase==="exercisePluginV2"||phase==="exerciseReadingClock")?import("/scripts/plugin-v2-browser.mjs"):import("/scripts/metrics-storage-browser.mjs")).then(tests=>tests[phase]()).then(value=>({value}),error=>({error:String(error?.stack||error)}));
        </script></body></html>`);
      });
    } }]
  });
  try {
    await server.listen();
    const port = server.httpServer.address().port;
    const restartPhases = ["stage", "recover", "verify"];
    const phases = process.env.NAVOPATH_READING_RESTART === "1" ? restartPhases
      : (process.env.NAVOPATH_INTENT_ONLY === "1" || process.env.NAVOPATH_READING_CONNECTOR_ONLY === "1") ? ["", ...restartPhases] : [""];
    const restartProfile = path.join(profile, "reading-restart");
    if (phases.some(Boolean)) await fs.mkdir(restartProfile);
    for (const phase of phases) await new Promise((resolve, reject) => {
      const child = spawn(require("electron"), [__filename], {
        env: { ...process.env, NAVOPATH_METRICS_TEST_PROFILE: phase ? restartProfile : profile, NAVOPATH_METRICS_TEST_URL: "http://127.0.0.1:"+port+"/__metrics_test",
          NAVOPATH_READING_RESTART_PHASE: phase },
        stdio: "inherit", windowsHide: process.env.NAVOPATH_METRICS_SHOW !== "1"
      });
      const timeout = setTimeout(() => child.kill(), process.env.NAVOPATH_METRICS_BENCHMARK === "1" ? 900000 : process.env.NAVOPATH_INTENT_ONLY === "1" ? 240000 : 120000);
      child.once("error", error => { clearTimeout(timeout); reject(error); });
      child.once("close", code => { clearTimeout(timeout); code === 0 ? resolve() : reject(Error("Metrics Chromium test exited with "+code)); });
    });
  } finally {
    await server.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}
async function runRenderer() {
  const { app, BrowserWindow } = require("electron");
  const profile = process.env.NAVOPATH_METRICS_TEST_PROFILE;
  const url = process.env.NAVOPATH_METRICS_TEST_URL;
  if (!profile || !url || !url.startsWith("http://127.0.0.1:")) throw Error("Isolated test profile and loopback origin required");
  app.setPath("userData", profile);
  app.commandLine.appendSwitch("disable-gpu");
  await app.whenReady();
  const windowOptions = { show: process.env.NAVOPATH_METRICS_SHOW === "1", webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } };
  const win = new BrowserWindow(windowOptions);
  try {
    if (process.env.NAVOPATH_READING_RESTART_PHASE || process.env.NAVOPATH_READING_CONNECTOR_ONLY === "1") {
      await exerciseReadingConnector(BrowserWindow, profile, url, windowOptions, process.env.NAVOPATH_READING_RESTART_PHASE);
    } else if (process.env.NAVOPATH_METRICS_BENCHMARK === "1") {
      await exerciseMetricsBenchmark(win, app, url);
    } else if (process.env.NAVOPATH_QUICK_CAPTURE_ONLY === "1") {
      await exerciseRuntimeTool(win, url, "exerciseQuickCapture");
    } else if (process.env.NAVOPATH_DAILY_OVERVIEW_ONLY === "1") {
      await exerciseRuntimeTool(win, url, "exerciseDailyOverview");
    } else if (process.env.NAVOPATH_INTENT_ONLY === "1") {
      await exerciseRuntimeTool(win, url, "exerciseQuickCapture");
      await exerciseRuntimeTool(win, url, "exerciseDailyOverview");
      for (const [width,height] of [[1280,900],[420,840]]) {
        win.setContentSize(width,height);
        for (const phase of ["exerciseDragProjection","exerciseIntent"]) {
          console.log("Starting Chromium "+phase+" at "+width+"x"+height);
          await win.loadURL(url+"?phase="+phase);
          const result = await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await Promise.race([window.metricsResult,new Promise((_,reject)=>setTimeout(()=>reject(Error('Fixture timed out')),55000))]);await new Promise(r=>setTimeout(r,20));}throw Error('Fixture missing');})()");
          if (!result || result.error) throw Error(result?.error || phase+" failed");
          console.log("Chromium "+phase+": "+JSON.stringify(result.value));
        }
      }
      for (const [width,height] of [[420,840],[300,640],[620,440]]) {
        win.setContentSize(width,height);
        const touch = width < height;
        const debuggerSession = win.webContents.debugger;
        if (touch) {
          debuggerSession.attach("1.3");
          await debuggerSession.sendCommand("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
          await debuggerSession.sendCommand("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" });
        }
        try {
          await win.loadURL(url+"?phase=exerciseSideWorkspace");
          const result=await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await Promise.race([window.metricsResult,new Promise((_,reject)=>setTimeout(()=>reject(Error('Side workspace fixture timed out')),55000))]);await new Promise(r=>setTimeout(r,20));}throw Error('Side workspace fixture missing');})()");
          if (!result || result.error) throw Error(result?.error || "Side workspace fixture failed");
          if (touch && !result.value.coarsePointer) throw Error("Side workspace fixture needs a coarse pointer");
          console.log("Side workspace Chromium: "+JSON.stringify(result.value));
        } finally {
          if (touch && debuggerSession.isAttached()) {
            await debuggerSession.sendCommand("Emulation.setEmitTouchEventsForMouse", { enabled: false });
            await debuggerSession.sendCommand("Emulation.setTouchEmulationEnabled", { enabled: false });
            debuggerSession.detach();
          }
        }
      }
      win.setContentSize(420,840);
      await exerciseReadingConnector(BrowserWindow, profile, url, windowOptions);
    } else {
    for (const phase of ["seedInterrupted", "recoverAndExercise", "recoverPurge"]) {
      await win.loadURL(url+"?phase="+phase);
      const result = await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Metrics test bootstrap missing');})()");
      if (!result || result.error) throw Error(result?.error || "Metrics test module failed to initialize");
      console.log("Metrics Chromium: "+JSON.stringify(result.value));
    }
    await exerciseSharedRenderers(BrowserWindow, win, url, windowOptions);
    for (const [width,height] of [[1280,900],[420,840],[300,640]]) {
      win.setContentSize(width,height);
      await win.loadURL(url+"?phase=exerciseUi");
      const result=await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Metrics test bootstrap missing');})()");
      if(!result||result.error)throw Error(result?.error||"Metrics UI fixture did not initialize");
      // CDP keyboard events use Chromium's native activation path even with a hidden window.
      win.webContents.debugger.attach("1.3");
      try{
        await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent",{type:"rawKeyDown",key:" ",code:"Space",windowsVirtualKeyCode:32});
        await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
      }finally{win.webContents.debugger.detach();}
      const keyboard=await win.webContents.executeJavaScript("window.verifyMetricsKeyboard()");
      if(!keyboard)throw Error("Native keyboard activation did not change the selected metric view");
      console.log("Metrics Chromium UI: "+JSON.stringify({...result.value,keyboard}));
    }
    for (const [width,height] of [[1280,900],[420,840],[300,640]]) {
      win.setContentSize(width,height);
      await win.loadURL(url+"?phase=exerciseConnections");
      const result=await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Connections test bootstrap missing');})()");
      if(!result||result.error)throw Error(result?.error||"Connections UI fixture did not initialize");
      const nativeAdd=await exerciseNativeConnectionAdd(win,width<height);
      console.log("Connections Chromium UI: "+JSON.stringify({...result.value,nativeAdd}));
    }
    for (const [width,height] of [[1440,900],[620,840],[420,840],[300,640]]) {
      win.setContentSize(width,height);
      await win.loadURL(url+"?phase=exerciseSettings");
      const settings=await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Settings fixture missing');})()");
      if(!settings||settings.error)throw Error(settings?.error||"Settings UI fixture failed");
      win.webContents.debugger.attach("1.3");
      try {
        for (const [key,code,windowsVirtualKeyCode,expanded] of [["Enter","Enter",13,"true"],[" ","Space",32,"false"]]) {
          for (const type of ["keyDown","keyUp"]) {
            const text = type === "keyDown" && code === "Enter" ? "\r" : "";
            await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode,text});
          }
          const state=await win.webContents.executeJavaScript('document.activeElement.getAttribute("aria-expanded")');
          if (state!==expanded) throw Error("Disclosure keyboard activation failed: "+code);
        }
      } finally { win.webContents.debugger.detach(); }
      console.log("Settings Chromium UI: "+JSON.stringify(settings.value));
    }
    win.webContents.debugger.attach("1.3");
    try {
      for (const value of ["no-preference", "reduce"]) {
        await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
        await win.loadURL(url+"?phase=exerciseMotion&motion="+value);
        const motion = await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Motion fixture missing');})()");
        if (!motion || motion.error) throw Error(motion?.error || "Motion fixture failed");
        if (value === "no-preference" ? motion.value?.cycles !== 100 : motion.value?.systemReducedMotion !== true) throw Error("Motion fixture did not exercise "+value);
        console.log("Stability Chromium motion: "+JSON.stringify(motion.value));
      }
    } finally {
      await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [] });
      win.webContents.debugger.detach();
    }
    // Exercise the actual shared controls in Chromium at all five radius points.
    for (const [width,height] of [[1280,900],[420,840],[300,640]]) {
      win.setContentSize(width,height);
      await win.loadURL(new URL("/dev/ui-review.html",url).href);
      const result = await win.webContents.executeJavaScript(`(async()=>{
        const wait=async(fn)=>{for(let i=0;i<250;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,20));}throw Error("Settings review did not load")};
        const input=await wait(()=>document.querySelector('[aria-label="Review radius"]'));
        const nativeSet=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
        const group=document.querySelector(".df-settings-group--grouped > .df-settings-group-body");
        const select=group.querySelector("select"), nav=document.querySelector(".df-settings-nav > .ui-choice-item");
        const knob=group.querySelector(".df-settings-toggle-knob");
        const toggle=knob.closest("[role=switch]");
        const outline=()=>getComputedStyle(toggle,"::before");
        const round=el=>parseFloat(getComputedStyle(el).borderTopLeftRadius);
        const assert=(v,m)=>{if(!v)throw Error(m)};
        let results=[];
        for(const dark of [false,true]){
          if(dark){[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="深色")?.click();await wait(()=>document.querySelector(".theme-dark"));}
          const baseline=group.getBoundingClientRect();
          const switchBox=toggle.getBoundingClientRect();
          const thumbBox=knob.getBoundingClientRect();
          for(const r of [0,16,32,48,64]){
            nativeSet.call(input,String(r));input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));
            await wait(()=>document.documentElement.style.getPropertyValue("--workspace-corner-radius")===r+"px");
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            assert(Math.abs(round(group)-Math.min(r,22))<.1,"Group radius "+round(group)+" at "+r);
            assert(Math.abs(round(select)-r)<.1,"Control radius "+round(select)+" at "+r);
            assert(Math.abs(round(nav)-r)<.1,"Navigation radius "+round(nav)+" at "+r);
            const trackRadius=Math.min(r,parseFloat(outline().height)/2);
            assert(Math.abs(parseFloat(outline().borderTopLeftRadius)-trackRadius)<.1,"Switch track radius at "+r);
            assert(Math.abs(round(knob)-Math.max(0,trackRadius-2))<.1,"Switch thumb radius at "+r);
            const hit=toggle.getBoundingClientRect(), thumb=knob.getBoundingClientRect();
            assert(hit.height>=44 && Math.abs(hit.width-switchBox.width)<1 && Math.abs(hit.height-switchBox.height)<1,"Switch hit geometry changed");
            assert(Math.abs(thumb.width-thumbBox.width)<1 && Math.abs(thumb.height-thumbBox.height)<1,"Switch thumb geometry changed");
            const box=group.getBoundingClientRect();
            assert(Math.abs(box.width-baseline.width)<1 && Math.abs(box.height-baseline.height)<1,"Radius changed layout");
            assert(group.scrollWidth<=group.clientWidth+2,"Grouped settings overflow");
            results.push({dark,r,group:round(group),control:round(select),navigation:round(nav)});
          }
        }
        return {width:innerWidth,results};
      })()`);
      console.log("Settings Chromium UI: "+JSON.stringify(result));
    }
    }
  } finally { win.destroy(); }
  app.exit(0);
}

async function exerciseNativeConnectionAdd(win, touch) {
  const cdp=win.webContents.debugger;
  const js=source=>win.webContents.executeJavaScript(source);
  const wait=expression=>js(`(async()=>{for(let i=0;i<100;i++){if(${expression})return true;await new Promise(r=>setTimeout(r,20));}return false;})()`);
  cdp.attach("1.3");
  try {
    const {result}=await cdp.sendCommand("Runtime.evaluate",{expression:"document.querySelector(window.connectionNative.addSelector)"});
    if(!result.objectId)throw Error("Connections Add summary is missing");
    const {nodes}=await cdp.sendCommand("Accessibility.getPartialAXTree",{objectId:result.objectId,fetchRelatives:false});
    const accessible=nodes[0];
    if(accessible?.ignored||accessible?.name?.value!=="Add"||!["DisclosureTriangle","button"].includes(accessible?.role?.value))throw Error("Connections Add is not exposed as a named disclosure: "+JSON.stringify(accessible));
    if(touch){
      await cdp.sendCommand("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
      const tap=async(selectorKey)=>{
        const point=await js(`(()=>{const r=document.querySelector(window.connectionNative.${selectorKey})?.getBoundingClientRect();return r&&{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
        if(!point)throw Error("Connections Add touch target missing: "+selectorKey);
        await cdp.sendCommand("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
        await cdp.sendCommand("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      };
      await tap("addSelector");
      if(!await wait('window.connectionNative.expanded()==="true"'))throw Error("Touch could not open Connections Add");
      await tap("addOptionSelector");
      if(!await wait("window.connectionNative.mcpOpen()"))throw Error("Touch could not select MCP from Connections Add");
    }else{
      const key=async(key,code,windowsVirtualKeyCode)=>{
        for(const type of ["keyDown","keyUp"]){
          const text=type==="keyDown"&&code==="Enter"?"\r":"";
          await cdp.sendCommand("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode,text});
        }
      };
      await key("Enter","Enter",13);
      if(!await wait('window.connectionNative.expanded()==="true"'))throw Error("Enter could not open Connections Add");
      await key("Escape","Escape",27);
      if(!await wait('window.connectionNative.expanded()==="false"&&window.connectionNative.focused()'))throw Error("Escape did not close Connections Add and restore focus");
    }
    if(await js("window.connectionNative.credentialWrites()")!==0)throw Error("Connections native input must not create or revoke links");
    return {mode:touch?"touch":"keyboard",accessibleName:accessible.name.value,role:accessible.role.value,credentialWrites:0};
  }finally{
    if(cdp.isAttached()){
      if(touch)await cdp.sendCommand("Emulation.setTouchEmulationEnabled",{enabled:false});
      cdp.detach();
    }
  }
}

async function exerciseSharedRenderers(BrowserWindow, primary, url, options) {
  const secondary = new BrowserWindow(options);
  const invoke = (win, command) => win.webContents.executeJavaScript(command);
  const assert = (condition, message) => { if (!condition) throw Error(message); };
  const fixtureUrl = url+"?phase=exerciseSharedRenderer";
  async function load(win) {
    await win.loadURL(fixtureUrl);
    const result = await invoke(win, "(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Shared Metrics fixture missing');})()");
    assert(result?.value, result?.error || "Shared Metrics fixture failed");
  }
  try {
    await load(primary);
    await invoke(primary, "window.sharedMetrics.enable(true)");
    await load(secondary);
    const before = await invoke(secondary, "window.sharedMetrics.count()");
    await invoke(primary, "window.sharedMetrics.write('from-primary')");
    const notified = await invoke(secondary, "(async()=>{for(let i=0;i<100;i++){if(window.sharedMetrics.count()>"+before+")return true;await new Promise(r=>setTimeout(r,20));}return false;})()");
    assert(notified, "A committed Metrics write did not notify the other renderer");
    await Promise.all([
      invoke(primary, "Promise.all([window.sharedMetrics.write('shared'),window.sharedMetrics.write('only-primary')])"),
      invoke(secondary, "Promise.all([window.sharedMetrics.write('shared'),window.sharedMetrics.write('only-secondary')])"),
    ]);
    await load(secondary);
    await Promise.all([invoke(primary, "window.sharedMetrics.replay()"), invoke(secondary, "window.sharedMetrics.replay()")]);
    const rows = await invoke(secondary, "window.sharedMetrics.read()");
    assert(rows.length === 4 && new Set(rows.map(row=>row.entityId)).size === 4, "Parallel writes or duplicate replay changed the expected history");
    const oldGeneration = await invoke(primary, "window.sharedMetrics.generation()");
    await invoke(secondary, "window.sharedMetrics.enable(false)");
    assert(await invoke(primary, "window.sharedMetrics.paused()"), "Pause was invisible to the other renderer");
    await Promise.all([invoke(primary, "window.sharedMetrics.clear()"), invoke(secondary, "window.sharedMetrics.clear()")]);
    await invoke(secondary, "window.sharedMetrics.enable(true)");
    await invoke(primary, "window.sharedMetrics.write('old-generation',"+JSON.stringify(oldGeneration)+")");
    await invoke(secondary, "window.sharedMetrics.write('after-clear')");
    const afterClear = await invoke(primary, "window.sharedMetrics.read()");
    assert(afterClear.length === 1 && afterClear[0].entityId === "after-clear", "Clear or re-enable admitted stale history");
    await invoke(secondary, "window.sharedMetrics.holdLock()");
    await Promise.all([
      invoke(primary, "window.pendingMetricsWrite=window.sharedMetrics.write('live-writer',undefined,'overlapping-operation');true"),
      invoke(secondary, "window.pendingMetricsWrite=window.sharedMetrics.write('closed-writer',undefined,'overlapping-operation');true"),
    ]);
    assert((await invoke(primary,"window.sharedMetrics.read()")).length === 1, "Concurrent history write bypassed the account lock");
    secondary.destroy();
    await invoke(primary, "window.pendingMetricsWrite");
    await invoke(primary, "window.sharedMetrics.replay()");
    const recovered = await invoke(primary, "window.sharedMetrics.read()");
    assert(recovered.some(event => event.entityId === "live-writer") && recovered.some(event => event.entityId === "closed-writer"),
      "Renderer shutdown lost a pending batch or failed to release the account lock");
    console.log("Metrics two live renderers: "+JSON.stringify({ notified, simultaneousWrites: rows.length, duplicateReplay: true, reload: true, concurrentClear: true, staleGenerationRejected: true, closedRendererReleasedLock: true }));
  } finally {
    if (!secondary.isDestroyed()) secondary.destroy();
  }
}

async function exerciseMetricsBenchmark(win, app, url) {
  const samples = [];
  let peakRendererWorkingSetKiB = 0;
  const measure = () => {
    const renderer = app.getAppMetrics().find(process => process.pid === win.webContents.getOSProcessId());
    peakRendererWorkingSetKiB = Math.max(peakRendererWorkingSetKiB, renderer?.memory.workingSetSize || 0);
  };
  const timer = setInterval(measure, 200);
  const sampleCount = Math.max(1, Number(process.env.NAVOPATH_METRICS_SAMPLES || 5));
  try {
    for (let sample = 0; sample < sampleCount; sample++) {
      const compare = process.env.NAVOPATH_METRICS_COMPARE_SCAN === "1" ? "&compareScan="+sample : "";
      await win.loadURL(url+"?phase=exerciseMetricsBenchmark&productOrder="+sample+compare);
      const result = await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Metrics benchmark missing');})()");
      if (!result?.value || result.error) throw Error(result?.error || "Metrics benchmark failed");
      samples.push(result.value);
      console.log("Metrics IndexedDB sample "+(sample+1)+": "+JSON.stringify(result.value));
    }
  } finally { clearInterval(timer); }
  const stats = {};
  const measurements = ["appendMs", "scanAggregateMs", "projectionBuildMs", "projectionReadMs", "projectionAggregateMs", "projectedQueryMs", "productQueryMs", "domVisibleMs", "viewUpdateMs", "totalMs", "longTasks", "maxLongTaskMs"];
  if (samples[0].cursorScanAggregateMs !== undefined) measurements.push("cursorScanAggregateMs");
  for (const name of measurements) {
    const sorted = samples.map(sample => sample[name]).sort((a,b) => a-b);
    stats[name] = { p50: sorted[Math.ceil(sorted.length * .5)-1], p95: sorted[Math.ceil(sorted.length * .95)-1] };
  }
  console.log("Metrics IndexedDB benchmark: "+JSON.stringify({ electron: process.versions.electron, samples: samples.length, events: samples[0].count, peakRendererWorkingSetKiB, ...stats }));
}

async function exerciseRuntimeTool(win, url, phase) {
  for (const [width, height] of [[1280, 900], [420, 840]]) {
    win.setContentSize(width, height);
    await win.loadURL(url + "?phase=" + phase + "&plugin-runtime-v2=1");
    const result = await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Runtime plugin fixture missing');})()");
    if (!result?.value?.cleanup || result.error) throw Error(result?.error || phase + " failed");
    console.log(phase + " Chromium: " + JSON.stringify(result.value));
  }
}

async function exerciseReadingConnector(BrowserWindow, profile, url, windowOptions, restart = "") {
  const { ipcMain, safeStorage } = require("electron");
  const { createWeReadConnection } = require("../electron/weread-connection.cjs");
  const fixtureKey = "wrk-fixture-r3";
  let progressReads = 0, publishedNewBooks = false;
  let sample = restart === "recover"
    ? { progress: 43, readingTime: 1801, recordReadingTime: 9, updateTime: Math.floor(Date.now() / 1000) }
    : { progress: 42, readingTime: 1800, recordReadingTime: 9, updateTime: 220 };
  const connection = createWeReadConnection({
    directory: path.join(profile, "weread-fixture"), safeStorage,
    async fetchImpl(gateway, options) {
      if (gateway !== "https://i.weread.qq.com/api/agent/gateway" || options.headers.Authorization !== "Bearer " + fixtureKey) return new Response(null, { status: 401 });
      const request = JSON.parse(options.body);
      if (request.skill_version !== "1.0.6") return new Response(JSON.stringify({ errcode: 1 }));
      if (request.api_name === "/shelf/sync") return new Response(JSON.stringify({
        books: [
          { bookId: "fixture-book", title: "Fixture WeRead book", author: "Reader", readUpdateTime: 200, secret: 0 },
          { bookId: "private-book", title: "Fixture private book", secret: 1 },
          ...(publishedNewBooks ? [
            { bookId: "new-public", title: "Fixture newly published book", secret: 0 },
            { bookId: "new-private", title: "Fixture newly private book", secret: 1 },
          ] : []),
        ],
        albums: [], upgrade_info: { message: fixtureKey }, fakeToken: fixtureKey,
      }));
      if (request.api_name === "/book/getprogress" && request.bookId === "fixture-book") {
        progressReads++;
        return new Response(JSON.stringify({ bookId: "fixture-book", book: sample }));
      }
      if (request.api_name === "/readdata/detail" && request.mode === "weekly") return new Response(JSON.stringify({
        totalReadTime: 1800, baseTime: 100, readTimes: { "100": 1800 }, readDays: 1,
      }));
      return new Response(JSON.stringify({ errcode: 1 }));
    },
  });
  // Keep the catalog fixture on the renderer's existing mocked transport.
  const preload = path.join(profile, "weread-preload.cjs");
  await fs.writeFile(preload, [
    'const { contextBridge, ipcRenderer } = require("electron");',
    'contextBridge.exposeInMainWorld("desktopApi", {',
    '  isDesktop: () => true,',
    '  readingWeReadV2: (scope, command) => ipcRenderer.invoke("reading:weread-v2", scope, command),',
    '  readingFixture: action => ipcRenderer.invoke("fixture:reading", action),',
    '});',
  ].join("\n"));
  const pluginWindow = new BrowserWindow({ ...windowOptions, webPreferences: { ...windowOptions.webPreferences, preload } });
  let clockWindow;
  ipcMain.handle("fixture:reading", async (event, action) => {
    if (event.sender !== pluginWindow.webContents) throw Error("Unexpected fixture sender");
    if (action === "open-clock-window") {
      clockWindow = new BrowserWindow(windowOptions);
      await clockWindow.loadURL(url + "?phase=exerciseReadingClock");
      const result = await clockWindow.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await window.metricsResult;await new Promise(r=>setTimeout(r,20));}throw Error('Clock fixture missing');})()");
      if (!result?.value || result.error) throw Error(result?.error || "Clock window did not acquire ownership");
    } else if (action === "close-clock-window") {
      clockWindow?.destroy();
      clockWindow = undefined;
    } else if (action === "baseline") {
      progressReads = 0;
      sample = { ...sample, updateTime: Math.floor(Date.now() / 1000) };
    } else if (action === "increment") {
      sample = { ...sample, progress: 43, readingTime: 1801, updateTime: Math.floor(Date.now() / 1000) };
    } else if (action === "new-books") {
      publishedNewBooks = true;
    } else if (action !== "reads") throw Error("Unknown Reading fixture action");
    return progressReads;
  });
  ipcMain.handle("reading:weread-v2", (event, scope, command) => {
    if (event.sender !== pluginWindow.webContents || scope !== "preview") return { ok: false, code: "account" };
    return connection.runPlugin(scope, command);
  });
  try {
    await pluginWindow.loadURL(url+"?phase=exercisePluginV2&plugin-runtime-v2=1"+(restart ? "&restart="+restart : ""));
    const plugin=await pluginWindow.webContents.executeJavaScript("(async()=>{for(let i=0;i<250;i++){if(window.metricsResult)return await Promise.race([window.metricsResult,new Promise((_,reject)=>setTimeout(()=>reject(Error('Plugin fixture timed out')),30000))]);await new Promise(r=>setTimeout(r,20));}throw Error('Plugin fixture missing');})()");
    const passed = restart ? plugin?.value?.restart === restart : plugin?.value?.weRead && plugin.value.readingBackground;
    if(!plugin || plugin.error || !passed)throw Error(plugin?.error || "Plugin V2 WeRead fixture failed");
    console.log("Plugin V2 Chromium: "+JSON.stringify({ ...plugin.value, process: process.pid }));
  } finally {
    ipcMain.removeHandler("reading:weread-v2");
    ipcMain.removeHandler("fixture:reading");
    clockWindow?.destroy();
    pluginWindow.destroy();
  }
}
