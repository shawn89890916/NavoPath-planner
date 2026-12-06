const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {chromium,fs,out,temp,title,data,date,seed,launchElectron,portrait,details}=require("./explore.cjs");
const mode=process.argv[2];
const theme=process.argv[3]||"light";
const narrow=mode!=="native",touch=mode==="portrait";
const suffix=theme==="light"?"":"-"+theme;
const shot=(page,step)=>page.screenshot({path:out+"/"+mode+suffix+"-"+step+".png",timeout:3500,scale:"css"});
const selector=".df-candidate-task-row";
const control='.df-time-block';
const stored=(page,t)=>page.evaluate(title=>window.plannerApi.getData().then(d=>d.tasks.find(task=>task.title===title)),t);
async function waitSaved(page,predicate){
  const until=Date.now()+3100;
  do {
    const state=await stored(page,title);
    if(state && predicate(state))return state;
    await page.waitForTimeout(75);
  } while(Date.now()<until);
  throw Error("Fixture state did not persist");
}
const round=n=>Math.round(n*10)/10;
function cursor(move){
  const args=["-NoProfile","-File",temp+"/cursor.ps1"];
  if(move)args.push("-Move","-X",String(move.x),"-Y",String(move.y));
  return JSON.parse(execFileSync("pwsh.exe",args,{encoding:"utf8",windowsHide:true}));
}
async function layout(page){
  return page.evaluate(()=>{
    const q=(s,o=document)=>o.querySelector(s);
    const dim=e=>{
      if(!e) return null;
      const r=e.getBoundingClientRect(), cs=getComputedStyle(e), rd=n=>Math.round(n*10)/10;
      return {x:rd(r.left),y:rd(r.top),w:rd(r.width),h:rd(r.height),cw:e.clientWidth,sw:e.scrollWidth,ch:e.clientHeight,sh:e.scrollHeight,st:e.scrollTop,oy:cs.overflowY,border:cs.borderTopWidth,radius:cs.borderTopLeftRadius,pe:cs.pointerEvents};
    };
    const lr=q(".df-candidate-list");
    const rs=[...document.querySelectorAll(".df-candidate-task-row")];
    const clip=lr?.getBoundingClientRect();
    const visible=rs.filter(r=>{const b=r.getBoundingClientRect();return clip&&b.width&&b.top>=clip.top-.5&&b.bottom<=Math.min(innerHeight,clip.bottom)+.5;}).length;
    const groups=[...document.querySelectorAll(".df-project-group-header")].map(h=>{
      const section=h.closest(".df-project-group")||h.parentElement;
      const hr=h.getBoundingClientRect();
      const first=section.querySelector(".df-candidate-task-row")?.getBoundingClientRect();
      const last=[...section.querySelectorAll(".df-candidate-task-row")].at(-1)?.getBoundingClientRect();
      return {title:h.innerText.trim(),y:hr.top,bottom:hr.bottom,first:first?.top,last:last?.bottom};
    });
    const samples={};
    for(const id of ["parent","english","draft","decisions"]){
      const row=q('[data-candidate-task-id="'+id+'"]');
      if(!row)continue;
      const fields={};
      for(const e of row.querySelectorAll(".df-task-card,.df-candidate-row,button,.df-task-block-title")){
        const b=dim(e);if(b.w&&b.h) fields[e.getAttribute("aria-label")||e.className]=b;
      }
      samples[id]=fields;
    }
    const reading=q("button.reading-quick-add-button")||[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="添加阅读任务");
    const titles=[...document.querySelectorAll(".df-candidate-row .df-task-block-title")].slice(0,2).map(e=>({text:e.textContent,w:e.clientWidth,sw:e.scrollWidth,overflow:getComputedStyle(e).textOverflow}));
    const cntrl=[...document.querySelectorAll(".df-time-block")].find(e=>e.textContent.includes("已排程 · 对照样例"));
    return {size:[innerWidth,innerHeight],layout:q(".df-app")?.dataset.workspaceLayout,pointer:matchMedia("(pointer: coarse)").matches?"coarse":"fine", visible, groups,samples,titles, boxes:{
      panel:dim(q(".df-candidate-panel")),header:dim(q(".df-shelf-title-button")),list:dim(lr),
      composer:dim(q(".df-quick-add")), trigger:dim(q(".df-mobile-candidates-trigger")),add:dim(q(".df-mobile-quick-add-fab")),
      timeline:dim(q(".df-timeline-scroll")), toast:dim(q(".df-toast")), readingButton:dim(reading),readingSelect:dim(q(".reading-composer-select")),
    },body:{w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,scroll:window.scrollY},control:cntrl&&{top:cntrl.style.top,height:cntrl.style.height,transform:cntrl.style.transform,computed:dim(cntrl)}};
  });
}
async function positionTime(page){
  await page.locator(control).filter({hasText:"已排程 · 对照样例"}).waitFor({state:"attached"});
  await page.evaluate(()=>{
    const c=[...document.querySelectorAll(".df-time-block")].find(e=>e.textContent.includes("已排程 · 对照样例"));
    const s=c.closest(".df-timeline-scroll");
    s.scrollTop += c.getBoundingClientRect().top - s.getBoundingClientRect().top - 92;
  });
  await page.waitForTimeout(180);
}
async function timelinePoint(page,x){
  return page.evaluate(x=>{
    const scroll=document.querySelector(".df-timeline-scroll"), box=scroll.getBoundingClientRect();
    const rows=[...scroll.querySelectorAll(".df-slot.hour")];
    const find=h=>rows.find(e=>e.textContent.trim()===h+":00" && e.getBoundingClientRect().top>=box.top-1);
    const h=find(11), next=find(12);
    if(!h||!next)throw Error("Timeline could not locate 11/12: "+rows.slice(0,24).map(e=>e.textContent).join(","));
    const y=(h.getBoundingClientRect().top+next.getBoundingClientRect().top)/2+1;
    return {x:x||Math.min(innerWidth-38,box.left+box.width*.70),y,box:{x:box.left,y:box.top,w:box.width,h:box.height},hit:document.elementFromPoint(x||Math.min(innerWidth-38,box.left+box.width*.70),y)?.className};
  },x);
}
async function main(){
  const app=touch?null:await launchElectron();
  const browser=touch?await chromium.launch({channel:"chrome"}):null;
  let page, originalCursor;
  const result={mode,theme,date};
  try{
    page=app?await app.firstWindow():await portrait(browser);
    page.on("pageerror",e=>console.log("pageerror",e.message));
    page.setDefaultTimeout(10000);
    if(app){await page.waitForLoadState("domcontentloaded");await seed(page,theme);}
    if(touch&&theme!=="light") await seed(page,theme);
    if(theme==="dark") await page.emulateMedia({reducedMotion:"reduce"});
    if(mode==="dock"){
      await page.getByRole("button",{name:"选择贴边方向"}).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button",{name:"贴到屏幕右侧"}).click();
      await page.waitForTimeout(600);
      const handle=app.windows().find(p=>p.url().includes("dock-handle.html"));
      assert(handle,"native edge handle missing");
      originalCursor=cursor();
      const keepInside=await app.evaluate(({screen,BrowserWindow})=>{
        const h=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes("dock-handle.html"));
        const b=h.getBounds(), display=screen.getDisplayMatching(b);
        return screen.dipToScreenPoint({x:display.bounds.x+display.bounds.width-16,y:display.workArea.y+Math.round(display.workArea.height*.22)});
      });
      cursor(keepInside);
      await handle.getByRole("button").click();
      await page.waitForFunction(()=>document.querySelector(".df-app")?.dataset.workspaceLayout==="dock-right");
      await page.waitForTimeout(400);
    }
    const activate=async l=>touch?l.tap():l.click();
    const trigger=page.locator(".df-mobile-candidates-trigger");
    const list=page.locator(".df-candidate-list");
    const getCandidate=()=>page.locator(selector).filter({hasText:title});
    await positionTime(page);
    result.before=await layout(page);
    if(narrow){
      await shot(page,"00-entry");
      await activate(page.getByRole("button",{name:"快速添加任务",exact:true}));
      const sheet=page.locator(".df-mobile-quick-add-sheet");
      await sheet.waitFor();
      await sheet.getByRole("textbox",{name:"名称"}).fill(title);
      await shot(page,"01-add");
      console.log("sheetbuttons",await sheet.getByRole("button").allTextContents());
      await activate(sheet.getByRole("button",{name:/^添加(任务)?$/}));
      await sheet.waitFor({state:"hidden"});
      result.creationToast=await page.locator(".df-toast").allTextContents();
      if(!(await trigger.getAttribute("aria-expanded")==="true"))await activate(trigger);
      await page.waitForTimeout(390);
    }else{
      const form=page.locator(".df-quick-add");
      await form.getByRole("textbox").fill(title);
      await shot(page,"01-add");
      await form.getByRole("button",{name:"添加",exact:true}).click();
      result.creationToast=await page.locator(".df-toast").allTextContents();
    }
    const row=getCandidate();
    await row.waitFor({state:"visible"});
    const created=await waitSaved(page,t=>t.id);
    assert(created?.id,"new task must persist");
    result.created={id:created.id,records:created.timelineRecords||[],plannedForDate:created.plannedForDate,lane:created.executionLane};
    result.shelf=await layout(page);
    await shot(page,"02-tasks");
    const reading=page.getByRole("button",{name:"添加阅读任务",exact:true});
    if(await reading.count()){
      await reading.scrollIntoViewIfNeeded();
      result.reading=await layout(page);
      await shot(page,"02b-reading");
    }
    await list.evaluate(e=>e.scrollTop=0);
    const candidateScrollMetrics=await list.evaluate(e=>({client:e.clientHeight,total:e.scrollHeight}));
    if(candidateScrollMetrics.total>candidateScrollMetrics.client){
      const box=await list.boundingBox();
      if(touch){
        const client=await page.context().newCDPSession(page);
        const start={x:Math.round(box.x+box.width*.5),y:Math.round(box.y+Math.min(360,box.height*.7))};
        await client.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[start]});
        for(let i=1;i<=12;i++){await client.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:start.x,y:start.y-i*11}]});await page.waitForTimeout(16);}
        await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
        await client.detach();
      }else{
        await page.mouse.move(box.x+box.width*.53,box.y+Math.min(150,box.height*.4));
        await page.mouse.wheel(0,230);
      }
      await page.waitForTimeout(440);
      result.scrolled=await layout(page);
    }
    await positionTime(page);
    await row.locator(".df-candidate-row").scrollIntoViewIfNeeded();
    if(touch){
      const schedule=row.getByRole("button",{name:"安排",exact:true});
      await schedule.tap();
      const placement=page.locator(".df-mobile-placement");
      await placement.waitFor();
      await page.waitForTimeout(380);
      await positionTime(page);
      const point=await timelinePoint(page);
      await page.touchscreen.tap(point.x,point.y);
      await page.waitForTimeout(240);
      await shot(page,"03-placement");
      result.preview=await placement.innerText();
      await placement.getByRole("button",{name:"确认安排"}).tap();
    }else{
      const item=row.locator(".df-candidate-row");
      const box=await item.boundingBox();
      result.dragStart={x:round(box.x+box.width*.34),y:round(box.y+box.height*.5)};
      const x=narrow?(await page.evaluate(()=>innerWidth))-28:undefined;
      const point=await timelinePoint(page,x);
      result.dragPoint=point;
      await page.mouse.move(result.dragStart.x,result.dragStart.y);
      await page.mouse.down();
      await page.mouse.move(result.dragStart.x+12,result.dragStart.y,{steps:3});
      await page.mouse.move(point.x,point.y,{steps:20});
      await page.waitForTimeout(360);
      const final=await timelinePoint(page,x);
      await page.mouse.move(final.x-5,final.y,{steps:2});
      await page.mouse.move(final.x,final.y,{steps:2});
      await shot(page,"03-placement");
      result.dragExposure=await page.evaluate(()=>document.documentElement.hasAttribute("data-side-workspace-drag-expanded"));
      await page.mouse.up();
    }
    const scheduled=page.locator(".df-time-block:not(.df-time-block-preview)").filter({hasText:title});
    await scheduled.waitFor({state:"attached"});
    const undo=page.locator(".df-toast").getByRole("button",{name:/撤回|撤销/});
    await undo.waitFor({state:"visible"});
    result.scheduled={toast:await page.locator(".df-toast").innerText(),shown:await scheduled.isVisible()};
    await shot(page,"04-scheduled");
    result.scheduledLayout=await layout(page);
    result.scheduled.task=await waitSaved(page,t=>t.timelineRecords?.length>0);
    await activate(undo);
    await scheduled.waitFor({state:"detached"});
    const restored=await waitSaved(page,t=>!t.timelineRecords?.length);
    assert(restored?.id===created.id&&!(restored.timelineRecords||[]).length,"Undo must restore task and remove just its schedule");
    assert.equal(restored.plannedForDate,created.plannedForDate);
    assert.equal(restored.executionLane,created.executionLane);
    assert.equal(result.scheduled.task.timelineRecords.length,1);
    assert.equal(result.scheduled.task.timelineRecords[0].scheduledStart,"11:30");
    assert.equal(result.scheduled.task.timelineRecords[0].scheduledEnd,"12:00");

    result.undone={task:restored,toast:await page.locator(".df-toast").allTextContents(),control:await stored(page,"已排程 · 对照样例")};
    assert.equal(result.undone.control?.timelineRecords?.[0]?.scheduledStart,"10:00");
    assert.equal(result.undone.control?.timelineRecords?.[0]?.scheduledEnd,"10:45");
    if(narrow&&!(await trigger.getAttribute("aria-expanded")==="true"))await activate(trigger);
    await getCandidate().locator(".df-candidate-row").scrollIntoViewIfNeeded();
    result.after=await layout(page);
    assert(result.before.control?.computed && result.after.control?.computed,"control block geometry missing");
    for(const key of ["top","height","transform"]) assert.equal(result.after.control[key],result.before.control[key],"unrelated timeline geometry "+key);
    for(const key of ["w","h"]) assert.equal(result.after.control.computed[key],result.before.control.computed[key],"unrelated timeline size "+key);
    await shot(page,"05-undone");
    if(app)result.nativeBounds=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>({bounds:w.getBounds(),content:w.getContentBounds(),url:w.webContents.getURL()})));
    console.log(JSON.stringify({mode,date,created:result.created,creation:result.creationToast,schedule:result.scheduled.toast,record:result.scheduled.task.timelineRecords,undone:result.undone.toast,reading:!!result.reading,view:result.shelf.size}));
  }catch(e){
    result.error=e.stack;
    if(page){try{console.log(JSON.stringify(await details(page)));await page.screenshot({path:temp+"/debug-"+mode+suffix+".png"});}catch{}}
    throw e;
  }finally{
    fs.writeFileSync(out+"/"+mode+suffix+"-measurements.json",JSON.stringify(result,null,2));
    if(app)await app.close();else if(browser)await browser.close();
    if(originalCursor)cursor(originalCursor);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
