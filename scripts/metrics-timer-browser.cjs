const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, what) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (await test()) return;
    await sleep(150);
  }
  throw Error("Timed out: " + what);
}
async function run() {
  const { app, BrowserWindow, session } = require("electron");
  const profile = process.env.NAVOPATH_TIMER_SMOKE_PROFILE;
  assert(path.basename(profile).startsWith("navopath-timer-smoke-"));
  app.setPath("userData", profile);
  app.setPath("sessionData", profile);
  app.setAsDefaultProtocolClient = () => false;
  app.commandLine.appendSwitch("disable-background-networking");
  const loadFile = BrowserWindow.prototype.loadFile;
  BrowserWindow.prototype.loadFile = function(file, options = {}) {
    return loadFile.call(this, file, {...options, query: {...options.query, preview:"local"}});
  };
  app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest({urls:["https://*/*", "http://*/*"]}, (_, done) => done({cancel:true})));
  delete process.env.VITE_DEV_SERVER_URL;
  require(path.join(root, "electron", "main.cjs"));
  await app.whenReady();
  let win;
  await until(() => (win = BrowserWindow.getAllWindows().find(w => !w.getParentWindow())), "window");
  const js = script => win.webContents.executeJavaScript(script).catch(e => { throw Error(script, {cause:e}); });
  const ui = "Boolean(document.querySelector('.df-execute'))";
  await until(() => js(ui).catch(() => false), "workspace");
  await js(`(async () => {
    const data = await plannerApi.getData();
    const settings = (await plannerApi.getBootstrap()).settings;
    const now = new Date(), start = new Date(Date.now()-60000), end = new Date(Date.now()+3600000);
    const day = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
    const time = d => [String(d.getHours()).padStart(2,"0"),String(d.getMinutes()).padStart(2,"0")].join(":");
    const task = {id:"timer-smoke-task", title:"Timer test task", dueDate:day(now), category:"work", priority:"medium", notes:"", completed:false, createdAt:now.toISOString(),
      timelineRecords:[{id:"timer-smoke-record",taskId:"timer-smoke-task",scheduledDate:day(start),scheduledStart:time(start),scheduledEndDate:day(end),scheduledEnd:time(end),executionStatus:"scheduled",createdAt:now.toISOString()}]};
    await plannerApi.saveData({...data, tasks:[task]});
    await plannerApi.saveSettings({...settings, enabledPlugins:["pomodoro"], focusModeDefault:"flowtime", widgetTimerPreferences:{...settings.widgetTimerPreferences,mode:"countdown"}});
    localStorage.setItem("navopath.analytics.v1.preview", JSON.stringify({enabled:true,generation:"timer-native",since:now.toISOString(),lastEnabledAt:now.toISOString()}));
  })()`);
  const reloaded = new Promise(resolve => win.webContents.once("did-finish-load", resolve));
  win.reload();
  await reloaded;
  await until(() => js(ui), "seeded workspace");
  await sleep(1500);
  const action = (type, details = {}) => js(`new Promise((resolve, reject) => {
    const channel = new BroadcastChannel("navopath-timer:preview"), actionId = crypto.randomUUID();
    const time = setTimeout(() => {channel.close(); reject(Error("No owner ACK"));}, 4000);
    channel.onmessage = event => { if (event.data.type === "ack" && event.data.actionId === actionId) {clearTimeout(time);channel.close();resolve(true);} };
    channel.postMessage({type:"action", from:"native-test", actionId, action:${JSON.stringify({type, ...details})}});
  })`);
  const storedMode = mode => js(`JSON.parse(localStorage.getItem("navopath-widget-timer-runtime") || "{}").mode === ${JSON.stringify(mode)}`);
  for (const mode of ["stopwatch", "countdown", "pomodoro"]) {
    await action("setTimerMode", {mode});
    await until(() => storedMode(mode), "timer mode " + mode);
    for (const type of ["toggleWidgetTimer","toggleWidgetTimer","toggleWidgetTimer","timerStop"]) {
      await action(type);
      await sleep(1100);
    }
  }
  const events = await js(`new Promise((resolve,reject) => {
    const req=indexedDB.open("navopath-local-analytics-v1");req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{const db=req.result;const read=db.transaction("events").objectStore("events").getAll();
      read.onerror=()=>reject(read.error);read.onsuccess=()=>{db.close();resolve(read.result.filter(event=>event.entityType==="timer").sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)).map(({taskId,after})=>({taskId,...after})));};};
  })`);
  for (const mode of ["stopwatch", "countdown", "pomodoro"]) {
    const modeEvents = events.filter(event => event.mode === mode);
    assert.deepEqual(modeEvents.map(event => event.transition), ["start","pause","resume","stop"]);
    assert(modeEvents.every(event => event.taskId === "timer-smoke-task" && event.timelineRecordId === "timer-smoke-record"));
  }
  const entries = await js("plannerApi.getData().then(data => data.timeEntries.filter(entry => entry.taskId === 'timer-smoke-task'))");
  assert.equal(entries.length, 3);
  assert(entries.every(entry => entry.timelineRecordId === "timer-smoke-record"));
  console.log("Native Metrics timers: " + JSON.stringify({ modes: ["stopwatch","countdown","pomodoro"], linkedEvents: events.length, linkedTimeEntries: entries.length }));
  app.exit(0);
}
async function runIsolated() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "navopath-timer-smoke-"));
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(require("electron"), [__filename], {
        env: { ...process.env, NAVOPATH_TIMER_SMOKE_PROFILE: profile },
        windowsHide: true,
        stdio: "inherit",
      });
      const timeout = setTimeout(() => child.kill(), 100_000);
      child.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once("close", (code) => {
        clearTimeout(timeout);
        if (code === 0) resolve();
        else reject(Error("Native timer fixture exited with " + code));
      });
    });
  } finally {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

if (process.versions.electron) {
  run().catch((error) => {
    console.error(error);
    require("electron").app.exit(1);
  });
} else {
  runIsolated().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
