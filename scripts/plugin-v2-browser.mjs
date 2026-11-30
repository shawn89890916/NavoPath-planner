import { ExtensionService } from "../src/extensions/serviceCore.ts";
import { defaultExtensionPreferences, sha256 } from "../src/extensions/packages.ts";
import { executePluginTask } from "../src/extensions/pluginTaskCommands.ts";
import { cachePut, cacheGet } from "../src/extensions/cache.ts";
import { commitExternalCounter } from "../src/utils/externalActivityHistory.ts";
import { undoReadingActivity } from "../src/reading/readingActivityHost.ts";
import { updateSavedTaskOperations } from "../src/utils/taskOperationHistory.ts";
import { queryPluginActivity } from "../src/metrics/pluginActivityFacts.ts";
import { createTimerOwner } from "../src/extensions/timerOwner.ts";
import { forceLocalPreviewMode } from "../src/browserFallback.ts";
import { EXTENDED_PLUGIN_RELEASE_CATALOG_URL, PLUGIN_RELEASE_CATALOG_URL } from "../src/extensions/previewCatalogV2.ts";

const assert=(value,message)=>{if(!value)throw Error(message);};
const wait=async(fn,message)=>{for(let i=0;i<200;i++){const result=await fn();if(result)return result;await new Promise(r=>setTimeout(r,25));}throw Error(message);};
const key="official:reading", legacyKey="account:preview:value:official:reading:library-v1";
const now="2026-11-28T09:00:00.000Z";
const book={id:"old-book",title:"Existing book",author:"",status:"reading",progress:{unit:"percent",current:20},createdAt:now,updatedAt:now};
const legacy={version:1,books:[book],taskLinks:[]};
const scope = "reading-counter-fixture";

function makeFixtureClock() {
  return createTimerOwner({ accountId: scope, onOwnershipChange() {}, onAction() {}, onSnapshot() {} });
}

export async function exerciseReadingClock() {
  const clock = makeFixtureClock();
  await wait(() => clock.isOwner(), "Clock browser window did not acquire the device lease");
  return { ownsClock: true };
}
export async function exercisePluginV2(){
  const restart = new URLSearchParams(location.search).get("restart");
  if (restart) forceLocalPreviewMode();
  const disk = restart ? window.plannerApi : undefined;
  const fixture=await (await fetch("/__plugin_v2_fixture")).json();
  const entry=fixture.catalog.packages[0];
  const original=fixture.artifacts[0].data;
  const originalVersion=entry.manifest.version;
  const [major,minor,patch]=originalVersion.split(".").map(Number);
  const nextVersion=[major,minor,patch+1].join(".");
  const brokenVersion=[major,minor,patch+2].join(".");
  const nativeFetch=window.fetch.bind(window);
  const packages=new Map([[entry.downloadUrl,original]]);
  let catalog=fixture.catalog;
  // Only the test's isolated loopback artifact simulates the remote official endpoint.
  window.fetch=async(input,options)=>{
    const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href);
    if(url.origin+url.pathname===EXTENDED_PLUGIN_RELEASE_CATALOG_URL)return new Response(JSON.stringify(catalog));
    if(url.origin+url.pathname===PLUGIN_RELEASE_CATALOG_URL)return new Response(JSON.stringify({version:2,packages:[]}));
    if(packages.has(url.href))return new Response(packages.get(url.href));
    if(url.origin==="https://navopath.com"&&url.pathname==="/extensions/catalog.json")return new Response(JSON.stringify({version:1,packages:[]}));
    if(url.origin===location.origin)return nativeFetch(input,options);
    throw Error("External request disabled in plugin fixture");
  };
  let settings={language:"en",dayStartTime:"00:00",extensions:{...defaultExtensionPreferences(),autoCheckUpdates:false,migratedLegacy:true,migratedPlanningViews:true,migratedShelfViews:true,migratedNativeFeatures:true,migratedDesktopWidget:true,migratedCloudDriveSync:true},extensionConfigs:{}};
  let data={version:1,importedSeedVersion:"",generatedAt:"",goals:[],projects:[],tasks:[],longTasks:[],events:[],notes:[],drafts:[],chat:[],aiMemories:[],timeEntries:[]};
  if (disk) {
    const bootstrap = await disk.getBootstrap();
    if (restart === "stage") {
      data = await disk.saveData({ ...data, importedSeedVersion: bootstrap.data.importedSeedVersion });
      settings = await disk.saveSettings(settings);
    } else {
      data = bootstrap.data;
      settings = bootstrap.settings;
    }
  }
  const persist = async next => { data = disk ? await disk.saveData(next) : next; };
  let account=null, clockOwner, failCounter = false, failedAttempts = 0, undo, history = [];

  const pendingKey = 'account:preview:v2-device:' + JSON.stringify([key, "weread-observed-sessions"]);
  const fixtureDriver = {
    getWorkspaceKey: () => scope,
    getData: () => data,
    workspaceNow: () => new Date(),
    saveData: async next => {
      if (failCounter) { failedAttempts++; throw Error("Simulated interrupted Core save"); }
      await persist(next);
    },
    setTaskOperations: entries => { history = entries; },
    showUndoToast: (_message, _action, event) => { undo = event; },
    undoTaskOperation: operation => undoReadingActivity(operation, {
      getWorkspaceKey: () => scope,
      getData: () => data,
      saveData: async next => {
        data = { ...next, sync: { deleted: { ...next.sync?.deleted, ["timeEntries:" + operation.externalActivity.id]: new Date().toISOString() } } };
      },
      preserveTimelineViewport: () => {},
      markUndone: (_scope, id) => updateSavedTaskOperations(scope, entries => entries.map(entry => entry.id === id ? { ...entry, undone: true } : entry), Date.now()),
      showToast: () => {},
      lang: "en",
    }),
    lang: "en",
  };
  const host={getData:()=>data,saveData:persist,getSettings:()=>settings,saveSettings:async patch=>{
    settings = disk ? await disk.saveSettings(patch) : { ...settings, ...patch };
  },toast:()=>{},getAccountId:()=>account,internal:{},
    counterActivity: {
      ownsBackground: () => clockOwner?.isOwner() === true,
      async record(command, isCurrent) {

        return commitExternalCounter({ ...command, estimated: true }, undefined, { ...fixtureDriver, isCurrent });
      },
    },
    executePluginTask:(owner,command,active)=>executePluginTask(owner,command,{active,current:()=>data,now:()=>now,today:()=>"2026-11-28",save:persist})};
  const service=new ExtensionService(),container=document.createElement("div");
  document.body.append(container);
  const snap=()=>service.getSnapshot();
  const view=()=>snap().views.find(v=>v.owner===key);
  const group=()=>snap().taskGroups?.find(v=>v.owner===key);
  const connectorSettings=()=>snap().settingsPages.find(page=>page.owner===key);
  const metrics=()=>snap().metricsProviders?.find(v=>v.owner===key);
  const button=text=>[...container.querySelectorAll("button")].find(b=>b.textContent===text&&!b.disabled);
  let cleanup, readingBackground = false;
  async function mount(){cleanup=await view().mount(container);}
  async function unmount(){await cleanup?.();cleanup=undefined;}
  async function packageVersion(version,broken=false){
    const pkg=JSON.parse(original);pkg.manifest.version=version;
    if(broken)pkg.files[pkg.manifest.main].data="export default {onload(){throw Error('Fixture activation failure')}};";
    const bytes=JSON.stringify(pkg,null,2)+"\n",hash=await sha256(new TextEncoder().encode(bytes));
    const url=new URL("packages-v2/reading-"+version+"-"+hash+".navopackage.json",PLUGIN_RELEASE_CATALOG_URL).href;
    packages.set(url,bytes);catalog={version:2,packages:[{manifest:pkg.manifest,sha256:hash,downloadUrl:url}]};
  }
  try{
    if (restart === "recover" || restart === "verify") {
      const cold = await disk.getData();
      assert(cold.tasks.some(task => task.id.startsWith("plugin-task-") && task.title.includes("Fixture WeRead book")), "The real preview store lost the linked task across restart");
      assert(settings.extensions.installed[key]?.enabled, "Restart lost installed Reading settings");
      const pending = await cacheGet(pendingKey);
      if (restart === "recover") {
        assert(cold.timeEntries.length === 0 && pending?.length === 1 && pending[0].toSeconds === 1801, "The first process did not retain an uncommitted observed interval");
        clockOwner = makeFixtureClock();
        await wait(() => clockOwner.isOwner(), "The restarted process did not acquire the clock lease");
        await service.configure(host);
        await wait(() => data.timeEntries.length === 1, "The restarted process did not recover the interval");
        await wait(async () => !(await cacheGet(pendingKey)), "The restarted process did not acknowledge the committed interval");
      } else {
        await service.configure(host);
      }
      const reloaded = await disk.getData();
      assert(reloaded.timeEntries.length === 1 && reloaded.timeEntries[0].external?.fromSeconds === 1800 &&
        reloaded.timeEntries[0].external?.toSeconds === 1801 && !await cacheGet(pendingKey), "Reading time was lost or duplicated after process restart");
      const operations = await updateSavedTaskOperations(scope, entries => entries, Date.now());
      assert(operations.length === 1 && operations[0].externalActivity?.id === reloaded.timeEntries[0].id, "The restored entry did not retain its Activity History operation");
      return { restart, persistedEntry: true, activityHistory: true, duplicate: false };
    }
    await cachePut(legacyKey,legacy);
    await service.configure(host);await service.refreshCatalog();
    const candidate=snap().catalog.find(e=>e.manifest.id==="reading");
    assert(candidate?.manifest.apiVersion===2&&candidate.sha256===entry.sha256,"Independent package missing");
    await service.install(candidate);assert(!view(),"Install must not implicitly enable");
    await service.toggle(key,true);
    assert(view()&&group()&&metrics(),"Actual package must register all contributions: "+snap().status[key]);
    assert(!snap().nativeFeatures?.includes("reading"),"V2 must not enable native Reading");
    await mount();
    (await wait(()=>button("Import legacy library (keep original)"),"Import action missing")).click();
    await wait(async()=> (await group().choices("create")).some(o=>o.value===book.id),"Legacy book not imported");
    assert(JSON.stringify(await cacheGet(legacyKey))===JSON.stringify(legacy),"V1 source modified");
    (await wait(()=>button("Add book"),"Add book disabled")).click();
    const title=container.querySelector("input");title.value="New book";
    container.querySelector("form").requestSubmit();
    const newChoice=await wait(async()=> (await group().choices("create")).find(o=>o.label==="New book"),"Book edit did not persist");
    await group().invoke("create",newChoice.value);
    assert(data.tasks.length===1&&data.tasks[0].title==="Read New book","Core task creation failed");
    assert((await group().resolve(data.tasks.map(t=>t.id))).length===1,"Task association missing");
    const taskId=data.tasks[0].id;
    const actual=[{id:"record",taskId,start:now,end:"2026-11-28T09:30:00.000Z",minutes:30,weightedMinutes:24}];
    assert((await metrics().query({planned:[],actual})).some(r=>r.label==="Actual reading"&&r.value===30),"Metrics contribution did not attribute time");
    let weRead = false;
    if (window.desktopApi?.readingWeReadV2) {
      const settings = document.createElement("div");
      document.body.append(settings);
      const dispose = await connectorSettings().mount(settings);
      try {
        const find = (root, text) => [...root.querySelectorAll("button")].find(node => node.textContent === text && !node.matches(":disabled"));
        const keyInput = settings.querySelector('input[type="password"]');
        keyInput.value = "wrk-fixture-r3";
        const connect = await wait(() => find(settings, "Connect or replace key"), "Connection settings never became ready");
        connect.click();
        await wait(() => settings.textContent.includes("Protocol update available"), "Connection failed or upgrade blocked it");
        assert(keyInput.value === "" && !settings.textContent.includes("wrk-fixture-r3"), "Settings retained the credential");

        (await wait(() => find(container, "Preview WeRead import"), "Shelf import action missing")).click();
        await wait(() => container.textContent.includes("Fixture private book") && container.textContent.includes("· Private"), "Private WeRead row missing in explicit import");
        const choice = [...container.querySelectorAll("label")].find(node => node.textContent.includes("Fixture WeRead book"));
        const check = choice.querySelector('input[type="checkbox"]');
        check.checked = true;
        check.dispatchEvent(new Event("change"));
        const search = container.querySelector('input[type="search"]');
        if (search) {
          const finalTitle = "Fixture additional book 62";
          assert(!container.textContent.includes(finalTitle), "The import preview rendered the entire library");
          const showMore = [...container.querySelectorAll("button")].find(node => node.textContent === "Show more" && !node.hidden);
          assert(showMore, "Large WeRead shelves need a paging action");
          showMore.click();
          assert(container.textContent.includes(finalTitle), "WeRead paging did not expand the results");
          search.value = "private";
          search.dispatchEvent(new Event("input"));
          assert(![...container.querySelectorAll("label")].some(node => node.textContent.includes("Fixture WeRead book")), "WeRead search did not filter the preview");
          search.value = "";
          search.dispatchEvent(new Event("input"));
          const restored = [...container.querySelectorAll("label")].find(node => node.textContent.includes("Fixture WeRead book"));
          assert(restored.querySelector('input[type="checkbox"]').checked, "WeRead search lost an explicit selection");
        }
        (await wait(() => find(container, "Import selected books"), "WeRead import selection missing")).click();
        const imported = await wait(async () => (await group().choices("create")).find(row => row.label === "Fixture WeRead book"), "WeRead import did not persist");
        assert((await group().choices("create")).every(row => row.label !== "Fixture private book"), "Private book imported without selection");
        (await wait(() => find(container, "Sync WeRead progress"), "WeRead sync action missing")).click();
        await wait(() => container.textContent.includes("42%") && container.textContent.includes("WeRead 30 min"), "WeRead progress or duration missing");
        assert(imported.value.startsWith("weread:"), "WeRead book identity was not assigned");

        (await wait(() => find(settings, "View WeRead statistics"), "Statistics action missing")).click();
        await wait(() => settings.textContent.includes("WeRead total 30 min"), "WeRead duration not shown in Settings");
        if (window.desktopApi.readingFixture) {
          await window.desktopApi.readingFixture("open-clock-window");
          clockOwner = makeFixtureClock();
          await window.desktopApi.readingFixture("baseline");
          window.dispatchEvent(new Event("online"));
          await new Promise(resolve => setTimeout(resolve, 200));
          assert(await window.desktopApi.readingFixture("reads") === 0, "A non-owner issued a background network request");
          await window.desktopApi.readingFixture("close-clock-window");
          await wait(() => clockOwner.isOwner(), "Fixture clock handoff did not finish");

          const auto = [...settings.querySelectorAll("label")].find(node => node.textContent === "Automatically import new public books")?.querySelector("input");
          await wait(() => auto && !auto.matches(":disabled"), "Auto-import preference missing");
          auto.click();
          await wait(() => settings.textContent.includes("WeRead settings saved."), "Auto-import preference did not persist");
          await wait(async () => (await window.desktopApi.readingFixture("reads")) > 0, "Background baseline did not run");
          await new Promise(resolve => setTimeout(resolve, 2200));
          failCounter = true;
          await window.desktopApi.readingFixture("increment");
          window.dispatchEvent(new Event("online"));
          await wait(async () => failedAttempts > 0 &&
            (await updateSavedTaskOperations(scope, entries => entries, Date.now())).length === 0,
            "Interrupted save did not roll back its history entry");
          assert(Array.isArray(await cacheGet(pendingKey)) && data.timeEntries.length === 0, "Interrupted counter was not durably staged");
          if (restart === "stage") {
            assert((await disk.getData()).timeEntries.length === 0 && (await disk.getSettings()).extensions.installed[key]?.enabled,
              "The real preview store did not retain the staged workspace and plugin settings");
            return { restart, staged: true, savedEntry: false };
          }

          await dispose?.();
          await unmount();
          await service.toggle(key, false);
          await window.desktopApi.readingFixture("new-books");
          failCounter = false;
          await service.toggle(key, true);
          await wait(() => data.timeEntries.length === 1, "Plugin activation did not replay its staged activity");
          const timeEntry = data.timeEntries[0];
          assert(timeEntry.external?.fromSeconds === 1800 && timeEntry.external?.toSeconds === 1801 && history[0]?.externalActivity?.id === timeEntry.id,
            "Core did not retain the Reading interval and undo operation");
          await wait(async () => (await group().choices("create")).some(row => row.label === "Fixture newly published book"), "New public book was not auto-imported");
          assert((await group().choices("create")).every(row => !row.label.includes("private book")), "Auto-import included a private book");
          const facts = queryPluginActivity(data, { range: "all" }, 0, false);
          assert((await metrics().query(facts)).some(row => row.label === "Actual reading" && row.value === 1 / 60), "Metrics missed the recorded Reading time");
          assert((await cacheGet(pendingKey)) === null, "The staged interval was not acknowledged after commit");

          await commitExternalCounter({
            taskId: timeEntry.taskId, startAt: timeEntry.startAt, endAt: timeEntry.endAt, ...timeEntry.external,
          }, undefined, { ...fixtureDriver, isCurrent: () => true });
          assert(data.timeEntries.length === 1 && history.length === 1, "Replay duplicated the Reading interval or history");
          await undo?.();
          assert(data.timeEntries.length === 0, "The Activity History undo did not remove the Reading interval");
          const replay = await commitExternalCounter({
            taskId: timeEntry.taskId, startAt: timeEntry.startAt, endAt: timeEntry.endAt, ...timeEntry.external,
          }, undefined, { ...fixtureDriver, isCurrent: () => true });
          assert(replay === "duplicate" && data.timeEntries.length === 0, "Replay restored an undone Reading interval");

          clockOwner.dispose();
          clockOwner = undefined;
          await mount();
          const offAfter = await connectorSettings().mount(settings);
          (await wait(() => find(settings, "Disconnect"), "Disconnect action missing")).click();
          await wait(() => settings.textContent.includes("WeRead disconnected"), "Disconnect did not clear the connection");
          await offAfter?.();
          readingBackground = true;
        } else {
          (await wait(() => find(settings, "Disconnect"), "Disconnect action missing")).click();
          await wait(() => settings.textContent.includes("WeRead disconnected"), "Disconnect did not clear the connection");
        }
        (await wait(() => find(container, "Preview WeRead import"), "Preview action missing after disconnect")).click();
        await wait(() => container.textContent.includes("Connect WeRead in the plugin settings first."), "Disconnected connector remains callable");
        weRead = true;
      } finally { await dispose?.(); settings.remove(); }
    }
    await unmount();
    // A synthetic later manifest packages the same built code. Exercise actual update and rollback mechanics.
    await packageVersion(nextVersion);await service.checkUpdates();
    assert(snap().updates[key]?.manifest.version===nextVersion,"Independent update not discovered");
    await service.update(key);
    assert(snap().preferences.installed[key].manifest.version===nextVersion&&view(),"Update failed");
    await wait(async()=> (await group().choices("create")).some(o=>o.value===newChoice.value),"Update lost library");
    await packageVersion(brokenVersion,true);await service.checkUpdates();
    let failed=false;try{await service.update(key);}catch{failed=true;}
    assert(failed&&snap().preferences.installed[key].manifest.version===nextVersion&&view(),"Failed update must restore previous package");
    await service.rollback(key);
    assert(snap().preferences.installed[key].manifest.version===originalVersion&&view(),"Rollback failed");
    await mount();await service.toggle(key,false);
    assert(!view()&&!group()&&!metrics()&&!container.children.length,"Disable leaked contributions or mounted DOM");
    cleanup=undefined;
    await service.toggle(key,true);await wait(async()=> (await group().choices("create")).some(o=>o.value===newChoice.value),"Re-enable lost data");
    await service.uninstall(key);assert(!view()&&!snap().preferences.installed[key]&&data.tasks.some(task=>task.id===taskId),"Uninstall lost core task or leaked contribution");
    catalog=fixture.catalog;await service.refreshCatalog();await service.install(snap().catalog.find(e=>e.manifest.id==="reading"));await service.toggle(key,true);
    await wait(async()=> (await group().choices("create")).some(o=>o.value===newChoice.value),"Reinstall lost data");
    assert((await group().resolve([taskId]))[0]===taskId,"Reinstall lost task association");
    await service.configure(null);
    assert(!view()&&!group()&&!metrics(),"Workspace shutdown leaked contributions");
    return {actualBundle:true,weRead,readingBackground,legacyImport:true,bookEdit:true,coreTask:true,metrics:true,update:true,failedUpdateRecovery:true,rollback:true,disable:true,uninstall:true,reinstall:true};
  }finally{clockOwner?.dispose();await unmount();await service.configure(null);container.remove();window.fetch=nativeFetch;}
}
