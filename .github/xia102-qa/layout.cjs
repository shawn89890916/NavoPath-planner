const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {fs,out,temp,seed,launchElectron,details}=require("./explore.cjs");
const mode=process.argv[2];
const cursor=(p)=>JSON.parse(execFileSync("pwsh.exe",["-NoProfile","-File",temp+"/cursor.ps1",...(p?["-Move","-X",String(p.x),"-Y",String(p.y)]:[])],{encoding:"utf8",windowsHide:true}));
async function scan(p) {
 return p.evaluate(()=>{
   const q=(s)=>document.querySelector(s);
   const visible=(e)=>e&&!!e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
   const dim=(e)=>{
      if(!visible(e))return null;
      const cs=getComputedStyle(e), b=e.getBoundingClientRect(), round=x=>Math.round(10*x)/10;
      const right=b.right,bottom=b.bottom;
      const pt=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
      return {left:round(b.left),top:round(b.top),right:round(right),bottom:round(bottom),width:round(b.width),height:round(b.height),cw:e.clientWidth,sw:e.scrollWidth,ch:e.clientHeight,sh:e.scrollHeight,scrollTop:e.scrollTop,centerHit:!!pt&&e.contains(pt),border:cs.borderTopWidth,shadow:cs.boxShadow,outline:cs.outlineWidth,radius:cs.borderTopLeftRadius};
   };
   const list=q(".df-candidate-list"), clip=dim(list), controls={
      select:dim(q(".reading-composer-select")), submit:dim(q(".reading-composer-submit")), wrapper:dim(q(".reading-composer-picker")),
      composer:dim(q(".reading-composer")), quick:dim(q(".df-quick-add")), quickSubmit:dim(q(".df-quick-add-submit")),
      candidateFab:dim(q(".df-mobile-candidates-trigger")), quickFab:dim(q(".df-mobile-quick-add-fab")), panel:dim(q(".df-candidate-panel"))
   };
   const group=[...document.querySelectorAll(".df-project-group")].map(g=>({
      header:dim(g.querySelector(".df-project-group-header")),
      label:dim(g.querySelector(".df-project-group-name")),
      actions:[...g.querySelectorAll(".df-project-group-action")].map(dim),
      rows:[...g.querySelectorAll(".df-candidate-task-row")].map(r=>({rect:dim(r),checkbox:dim(r.querySelector('button[aria-pressed]')),buttons:[...r.querySelectorAll("button")].filter(visible).map(b=>({label:b.getAttribute("aria-label"),rect:dim(b)})),title:dim(r.querySelector(".df-task-block-title"))}))
   })).map((g,i,all)=>({...g,headingToRow:g.rows[0]?.rect?.top-g.header?.bottom,groupGap:i?g.header?.top-all[i-1].rows.at(-1)?.rect?.bottom:null}));
   const readingTop=controls.composer?.top??Infinity;
   const control=[...document.querySelectorAll(".df-time-block")].find(e=>e.textContent.includes("已排程 · 对照样例"));
   return {mode:q(".df-app")?.dataset.workspaceLayout, size:[innerWidth,innerHeight],docWidth:document.documentElement.scrollWidth, clip, controls, group,
     visibleTasks:group.flatMap(g=>g.rows).filter(r=>r.rect&&clip&&r.rect.top>=clip.top-.5&&r.rect.bottom<=Math.min(clip.bottom,innerHeight)+.5).length,
     readingClear:!!controls.select?.centerHit&&!!controls.submit?.centerHit&&!!clip&&readingTop>=clip.top-.5&&controls.composer.bottom<=Math.min(clip.bottom,innerHeight)+.5,
     control:{top:control?.style.top,height:control?.style.height,transform:control?.style.transform}};
 });
}
(async()=>{
 let app,page,original;
 const result={surface:mode};
 try{
   app=await launchElectron();
   page=await app.firstWindow();
   page.setDefaultTimeout(11000);
   await page.waitForLoadState("domcontentloaded");
   await seed(page,mode==="dock"?"dark":"light");
   if(mode==="dock"){
     await page.getByRole("button",{name:"选择贴边方向"}).focus();
     await page.keyboard.press("Enter");
     await page.getByRole("button",{name:"贴到屏幕右侧"}).click();
     await page.waitForTimeout(600);
     const handle=app.windows().find(p=>p.url().includes("dock-handle.html"));
     assert(handle,"native edge handle missing");
     original=cursor();
     const point=await app.evaluate(({screen,BrowserWindow})=>{
       const h=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes("dock-handle.html"));
       const d=screen.getDisplayMatching(h.getBounds());
       return screen.dipToScreenPoint({x:d.bounds.x+d.bounds.width-16,y:d.workArea.y+Math.round(d.workArea.height*.22)});
     });
     cursor(point);
     await handle.getByRole("button").click();
     await page.waitForFunction(()=>document.querySelector(".df-app")?.dataset.workspaceLayout==="dock-right");
     const trigger=page.locator(".df-mobile-candidates-trigger");
     if(await trigger.getAttribute("aria-expanded")!=="true")await trigger.click();
   }
   const select=page.getByRole("combobox",{name:"选择书籍"});
   await select.waitFor({state:"visible"});
   const list=page.locator(".df-candidate-list");
   await list.evaluate(e=>{e.scrollTop=0;});
   await page.waitForTimeout(400);
   result.top=await scan(page);
   assert(result.top.group.length>=3,"nested Tasks fixture failed to render");
   await page.screenshot({path:out+"/"+mode+"-01-tasks.png",timeout:4000});
   await list.evaluate(e=>e.scrollTop=e.scrollHeight);
   await page.waitForTimeout(300);
   result.bottom=await scan(page);
   assert(result.bottom.controls.select&&result.bottom.controls.submit,"Reading composer missing");
   await page.screenshot({path:out+"/"+mode+"-02-bottom.png",timeout:4000});
   const submit=page.getByRole("button",{name:"添加阅读任务",exact:true});
   await submit.focus();
   await page.keyboard.press("Shift+Tab");
   result.focused={active:await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")),layout:await scan(page)};
   await page.screenshot({path:out+"/"+mode+"-03-keyboard.png",timeout:4000});
   const r=result.bottom.controls;
   console.log("Layout baseline "+JSON.stringify({mode,size:result.top.size,docWidth:result.top.docWidth,visible:result.top.visibleTasks,headingGaps:result.top.group.map(g=>g.headingToRow),groupGaps:result.top.group.map(g=>g.groupGap),readingClear:result.bottom.readingClear,reading:r,focused:result.focused.active,focusBorder:result.focused.layout.controls.wrapper.outline}));
 }catch(e){
   result.error=e.stack;
   if(page)try{console.log("debug "+JSON.stringify(await details(page)));await page.screenshot({path:out+"/"+mode+"-debug.png",timeout:3000});}catch{}
   throw e;
 }finally{
   fs.writeFileSync(out+"/"+mode+"-layout.json",JSON.stringify(result,null,2));
   if(app)await app.close();
   if(original)cursor(original);
 }
})().catch(e=>{console.error(e);process.exitCode=1;});