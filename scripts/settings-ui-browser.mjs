import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {SettingSection,SettingRow,SettingToggle,SettingSelect,SettingSegments,SettingTextInput,SettingColorInput,SettingNumberInput,SettingSlider,SettingActionButton,SettingDisclosure,SettingNotice} from "../src/components/SettingsControls.tsx";
import {ActionDisclosure} from "../src/components/UiPrimitives.tsx";
import {SettingsHome} from "../src/settings/SettingsHome.tsx";
import {normalizeSettings} from "../src/defaultSettings.ts";
import {visibleSettingsCategories} from "../src/settingsNavigation.ts";
import {DesktopDockSettings} from "../src/components/DesktopDockControls.tsx";
import ReadingSettings from "../src/reading/ReadingSettings.tsx";
import ReadingShelf from "../src/reading/ReadingShelf.tsx";
import {engine} from "../src/extensions/service.ts";
import {emptyReadingLibrary,createBook,linkReadingTask} from "../src/reading/model.ts";
import "../src/app.css";
import "../src/ui-primitives.css";
import "../src/settings/SettingsPanel.css";
const h=React.createElement;
const assert=(value,message)=>{if(!value)throw Error(message);};
const close=(a,b,message)=>assert(Math.abs(a-b)<=1,message+": "+a+" / "+b);
const box=(root,selector)=>root.querySelector(selector).getBoundingClientRect();
export async function exerciseSettings({layoutOnly=false}={}){
  document.body.innerHTML='<div id="root"></div>';
  const style=document.createElement("style");
  style.textContent="html,body,#root{width:100%;height:100%;margin:0;overflow:auto} #settings-fixture{display:block;width:100%;min-width:0;height:auto;box-sizing:border-box;padding:0} #settings-fixture .fixture-pane{width:100%;min-width:0;box-sizing:border-box;padding:12px;container:settings-content / inline-size;} #settings-fixture .df-settings-content-column{max-width:620px}";
  document.head.append(style);
  const root=createRoot(document.getElementById("root"));
  const noop=()=>{};
  const row=(anchor,title,control,extra={})=>h(SettingRow,{anchor,title,control,...extra});
  function ControlledGroup(props) {
    const [open,onToggle]=React.useState(true);
    return h(SettingDisclosure,{...props,open,onToggle});
  }
  let cases=0;
  for(const dark of [false,true])for(const lang of ["en","zh"])for(const r of [0,16,32,48,64]){
    const tr=(en,zh)=>lang==="en"?en:zh;
    // Match the production useLayoutEffect: root-owned derived radius tokens
    // resolve at documentElement, including overlays mounted through portals.
    document.documentElement.style.setProperty("--workspace-corner-radius",r+"px");
    flushSync(()=>root.render(h("div",{id:"settings-fixture",className:"df-app mode-execute"+(dark?" theme-dark":"")},
      h("main",{className:"fixture-pane df-settings-content df-settings-surface"},
      h("div",{className:"df-settings-content-column"},
        h("h2",{className:"df-settings-content-title"},tr("Appearance","外观")),
        h(SettingSection,{title:tr("Interface","界面"),variant:"grouped"},
          row("select",tr("Color mode","颜色模式"),h(SettingSelect,{value:"system",onChange:noop,ariaLabel:"Mode",options:[{value:"system",label:tr("Follow system","跟随系统")}]})),
          row("text",tr("Display name","显示名称"),h(SettingTextInput,{value:"NavoPath",onChange:noop,ariaLabel:"Name"})),
          row("color",tr("Accent","强调色"),h(SettingColorInput,{value:"#73968a",onChange:noop,ariaLabel:"Accent"})),
          row("radius",tr("Corner radius","界面圆角"),h(React.Fragment,null,h(SettingSlider,{value:r,min:0,max:64,onChange:noop,ariaLabel:"Radius slider"}),h(SettingNumberInput,{value:r,min:0,max:64,onChange:noop,ariaLabel:"Radius number",suffix:"px"}))),
          row("plugin",tr("An installed plugin with a long name","一个拥有较长名称的已安装插件"),h(React.Fragment,null,h(SettingActionButton,null,tr("Manage connection","管理连接")),h(SettingActionButton,null,tr("Update","更新")),h(SettingActionButton,null,tr("Retry","重试"))),{layout:"actions",description:tr("Long supporting metadata and status.","较长的插件描述与状态。"),trailing:h(SettingToggle,{checked:true,onChange:noop,ariaLabel:"Plugin enabled"})}),
          row("switch",tr("Notification","通知"),h(SettingToggle,{checked:false,onChange:noop,ariaLabel:"Notifications"}))
        ),
        h(SettingSection,{title:tr("Installed plugins","已安装插件"),anchor:"installed-plugin-list"},
          row("connection-plugin",tr("Super Productivity Sync","Super Productivity 同步"),
            h(React.Fragment,null,h(SettingActionButton,{onClick:noop},tr("Connection","管理连接")),
              h(ActionDisclosure,{label:"More"},h(SettingActionButton,{onClick:noop},"Uninstall"))),
            {layout:"actions",description:tr("v1.1.2 · Disabled","v1.1.2 · 已停用"),trailing:h(SettingToggle,{checked:false,onChange:noop,ariaLabel:"Sync enabled"})})
        ),
        h(SettingSection,{title:tr("General pilot","通用设置试点"),anchor:"pilot"},
          row("pilot-field",tr("Language","语言"),h(SettingSelect,{value:"en",onChange:noop,ariaLabel:"Pilot language",options:[{value:"en",label:"English"}]}),{controlLayout:"field"}),
          row("pilot-inline",tr("In-app notification badge","应用内通知角标"),h(SettingToggle,{checked:true,onChange:noop,ariaLabel:"Pilot notifications"}),{controlLayout:"inline"}),
          row("pilot-compound",tr("Corner radius","界面圆角"),h(React.Fragment,null,h(SettingSlider,{value:r,min:0,max:64,onChange:noop,ariaLabel:"Pilot radius"}),h(SettingNumberInput,{value:r,min:0,max:64,onChange:noop,ariaLabel:"Pilot number",suffix:"px"})),{controlLayout:"compound"}),
          row("pilot-range",tr("Timeline font size","时间轴字体大小"),h(SettingSlider,{value:1,min:0.85,max:1.3,step:0.05,onChange:noop,ariaLabel:"Pilot font slider",displayValue:"100%"}),{controlLayout:"range"})
        ),
        h(SettingSection,{title:tr("Advanced","高级"),variant:"plain",anchor:"legacy"},row("plain",tr("Name","名称"),h(SettingTextInput,{value:"",onChange:noop,ariaLabel:"Other name"})),
          h("div",null,h(SettingSection,{title:tr("Nested plugin","插件子组"),anchor:"embedded"},row("embedded-row","Nested",null)))),
        h(ControlledGroup,{title:tr("More options","更多选项"),anchor:"disclosure"},
          h(SettingSection,{title:tr("Inner","内部"),anchor:"disclosure-child"},row("disclosure-row","Option",null))),
        h(SettingSection,{title:tr("Danger","危险操作"),tone:"danger",anchor:"danger"},row("danger-row","Reset",null)),
        h("div",{className:"df-settings-home-card df-settings-home-quick-card","data-settings-anchor":"home"},h("div",{className:"df-settings-home-quick-row"},h("span",null,tr("Language","语言")),h(SettingSelect,{value:"en",onChange:noop,ariaLabel:"Language",options:[{value:"en",label:"English"}]})))
      )))));
    const f=document.getElementById("settings-fixture");
    const pick=a=>'[data-settings-anchor="'+a+'"]';
    for(const selector of [pick("select")+" select",pick("text")+" input",pick("color")+" .df-settings-color-field",pick("radius")+" input[type=number]"])close(parseFloat(getComputedStyle(f.querySelector(selector)).borderTopLeftRadius),r,"Shared radius "+selector);
    const groupRadius=r;
    close(parseFloat(getComputedStyle(f.querySelector(".df-settings-group--grouped > .df-settings-group-body")).borderTopLeftRadius),groupRadius,"Grouped surface radius");
    for(const anchor of ["plugin","switch"]){
      const track=f.querySelector(pick(anchor)+" [role=switch]"), face=getComputedStyle(track,"::before");
      const trackRadius=Math.min(r,parseFloat(face.height)/2);
      close(parseFloat(face.borderTopLeftRadius),trackRadius,"Switch track radius "+anchor);
      close(parseFloat(getComputedStyle(track.querySelector(".df-settings-toggle-knob")).borderTopLeftRadius),Math.max(0,trackRadius-2),"Switch thumb radius "+anchor);
    }
    const select=box(f,pick("select")+" select"),input=box(f,pick("text")+" input"),color=box(f,pick("color")+" .df-settings-color-field");
    close(select.left,input.left,"Field left");close(select.right,input.right,"Field right");close(input.right,color.right,"Color right");
    close(box(f,pick("select")+" .df-settings-row-title").left,box(f,pick("plain")+" .df-settings-row-title").left,"Grouped/plain label left");
    close(box(f,pick("select")+" .df-settings-row-title").left,box(f,".df-settings-group-title").left,"Heading left");
    close(box(f,pick("plugin")+" [role=switch]").right,box(f,pick("switch")+" [role=switch]").right,"Switch right");
    for(const el of f.querySelectorAll(".df-settings-row,.df-settings-row-control,.df-settings-group-body"))assert(el.scrollWidth<=el.clientWidth+1,"Overflow "+el.className+" "+el.scrollWidth+"/"+el.clientWidth+" viewport="+innerWidth+" radius="+r);
    const pane=f.querySelector(".fixture-pane");
    const paneWidth=pane.getBoundingClientRect().width-parseFloat(getComputedStyle(pane).paddingLeft)-parseFloat(getComputedStyle(pane).paddingRight);
    for(const [name,threshold] of [["field",360],["inline",0],["compound",0]]){
      const prefix=pick("pilot-"+name);
      const label=box(f,prefix+" .df-settings-row-label");
      const control=box(f,prefix+" .df-settings-row-control"+(name==="compound"&&paneWidth<=360?" .df-settings-number-wrap":""));
      if(paneWidth<=threshold){
        close(label.left,control.left,"Pilot "+name+" stack inset");
        assert(control.top>=label.bottom,"Pilot "+name+" not stacked");
      } else {
        assert(label.right<=control.left+1,"Pilot "+name+" squeezed label: panel "+paneWidth+"; "+label.right+" > "+control.left+"; "+getComputedStyle(f.querySelector(prefix)).gridTemplateColumns);
        assert(control.top<label.bottom&&control.bottom>label.top,"Pilot "+name+" not on the same row");
        close(control.right,box(f,prefix).right,"Pilot "+name+" trailing axis");
      }
    }
    const compactSelect=box(f,pick("pilot-field")+" select");
    const fieldSlot=box(f,pick("pilot-field")+" .df-settings-row-control");
    const pairedControl=box(f,pick("pilot-compound")+" .df-settings-row-control");
    const pairedNumber=box(f,pick("pilot-compound")+" input[type=number]");
    assert(compactSelect.width>=Math.min(fieldSlot.width,119) && compactSelect.width<=Math.min(fieldSlot.width,180),"Short select should not fill a wide control slot");
    if(paneWidth<=360) close(compactSelect.left,fieldSlot.left,"Compact select starts on the label axis");
    else close(compactSelect.right,fieldSlot.right,"Compact select retains the trailing axis");
    assert(pairedControl.width<=221 && pairedNumber.width<=93,"Paired slider and value stretched");
    if(paneWidth<=360){
      const pairedSlider=box(f,pick("pilot-compound")+" .df-settings-range-control");
      const pairedLabel=box(f,pick("pilot-compound")+" .df-settings-row-label");
      assert(pairedSlider.top >= pairedNumber.bottom,"Narrow paired slider should sit below the numeric value");
      close(pairedLabel.left,pairedSlider.left,"Narrow slider starts on the label axis");
      close(pairedSlider.right,pairedNumber.right,"Narrow slider ends on the value axis");
      const track=box(f,pick("pilot-compound")+" input[type=range]");
      close(track.left,pairedSlider.left,"Narrow track starts with the slot");
      close(track.right,pairedSlider.right,"Narrow track ends with the slot");
    }
    const radiusTrack=box(f,pick("pilot-compound")+" input[type=range]");
    const fontTrack=box(f,pick("pilot-range")+" input[type=range]");
    close(fontTrack.left,radiusTrack.left,"Settings tracks share a leading edge");
    close(fontTrack.right,radiusTrack.right,"Settings tracks share a trailing edge");
    const outer=f.querySelector(".df-settings-group--grouped > .df-settings-group-body");
    const disclosure=f.querySelector(pick("disclosure"));
    for(const selector of [pick("legacy")+" > .df-settings-group-body",pick("danger")+" > .df-settings-group-body",pick("disclosure"),pick("home")]){
      const el=f.querySelector(selector), cs=getComputedStyle(el);
      close(parseFloat(cs.borderTopWidth),1,"Outer border "+selector);
      close(parseFloat(cs.borderTopLeftRadius),groupRadius,"Outer radius "+selector);
      close(el.getBoundingClientRect().left,outer.getBoundingClientRect().left,"Outer left "+selector);
      close(el.getBoundingClientRect().right,outer.getBoundingClientRect().right,"Outer right "+selector);
    }
    for(const anchor of ["embedded","disclosure-child"]){
      const cs=getComputedStyle(f.querySelector(pick(anchor)+" > .df-settings-group-body"));
      close(parseFloat(cs.borderTopWidth),0,"Nested border "+anchor);
      close(parseFloat(cs.paddingLeft),0,"Nested inset "+anchor);
    }
    const before=disclosure.getBoundingClientRect();
    const toggle=disclosure.querySelector("button[aria-expanded]");
    const panel=document.getElementById(toggle.getAttribute("aria-controls"));
    const summary=toggle.getBoundingClientRect();
    close(parseFloat(getComputedStyle(toggle).borderLeftWidth),0,"No extra button frame");
    close(summary.left,before.left+1,"Disclosure hover reaches left edge");
    close(summary.right,before.right-1,"Disclosure hover reaches right edge");
    close(box(f,pick("disclosure")+" button .df-settings-row-title").left,box(f,pick("disclosure-row")+" .df-settings-row-title").left,"Disclosure label aligns with its expanded rows");
    const connect=box(f,pick("connection-plugin")+" .df-settings-action");
    const connectSwitch=box(f,pick("connection-plugin")+" [role=switch]");
    close(connect.top+connect.height/2,connectSwitch.top+connectSwitch.height/2,"Connection action shares the switch row");
    assert(connect.right<=connectSwitch.left+1,"Connection overlaps switch");
    flushSync(()=>toggle.click());
    assert(toggle.getAttribute("aria-expanded")==="false" && panel.inert,"Close removes controls from tab order");
    close(disclosure.getBoundingClientRect().left,before.left,"Closed left");
    close(disclosure.getBoundingClientRect().width,before.width,"Closed width");
    flushSync(()=>toggle.click());
    assert(toggle.getAttribute("aria-expanded")==="true" && !panel.inert,"Open restores controls");
    cases++;
  }
  document.documentElement.style.removeProperty("--workspace-corner-radius");
  const opened=[];
  flushSync(()=>root.render(h("div",{id:"settings-fixture",className:"df-app mode-execute"},
    h("main",{className:"fixture-pane df-settings-surface"},
      h(SettingsHome,{settings:normalizeSettings({}),lang:"zh",categories:visibleSettingsCategories(true),
        onSave:noop,saveAccent:noop,selectedAccent:"",accentOptions:[""],defaultAccentLabel:"主题默认",
        navigateSettings:target=>opened.push(target.category),pluginNavRows:()=>null})))));
  const categoryCard=document.querySelector(".df-settings-home-detail-card");
  const categoryRows=[...categoryCard.querySelectorAll("button")];
  assert(categoryRows.length>=5,"Settings category fixture should include the full list");
  for(const row of [categoryRows[0],categoryRows[1],categoryRows.at(-1)]){
    row.scrollIntoView({block:"center"});
    const card=categoryCard.getBoundingClientRect(),entry=row.getBoundingClientRect();
    close(entry.left,card.left+1,"Category reaches the left card edge");
    close(entry.right,card.right-1,"Category reaches the right card edge");
    const style=getComputedStyle(row);
    close(parseFloat(style.paddingInlineStart),16,"Category icon keeps the leading inset");
    close(parseFloat(style.paddingInlineEnd),16,"Category chevron keeps the trailing inset");
    for(const x of [card.left+3,card.right-3]){
      const target=document.elementFromPoint(x,entry.top+entry.height/2);
      assert(target?.closest("button")===row,"Category gutter must hit its own row");
      target.click();
    }
    assert(opened.at(-1)===opened.at(-2),"Both category edges must open the same destination");
  }
  assert(new Set(opened).size===3,"Edge clicks must reach the intended categories");
  if(layoutOnly){root.unmount();return {cases};}
  const wait=async(fn,message)=>{for(let i=0;i<100;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,20));}throw Error(message);};
  const desktopApi=window.desktopApi;
  const dockWrites=[];
  let dockPreferences={activation:"hover",handleHeight:64,handleWidth:3,position:65,panelHeight:100};
  window.desktopApi={dockWindow:{
    getPreferences:async()=>dockPreferences,
    setPreferences:async(patch)=>{
      dockWrites.push(patch);
      dockPreferences={...dockPreferences,...patch};
      return dockPreferences;
    },
  }};
  try{
    flushSync(()=>root.render(h("div",{id:"settings-fixture",className:"df-app df-settings-surface mode-execute"},
      h("main",{className:"fixture-pane df-settings-content"},h(SettingSection,{title:"Dock"},h(DesktopDockSettings,{lang:"en"}))))));
    const height=await wait(()=>document.querySelector('[aria-label="Tab height"]'),"Dock settings did not load");
    const panel=document.querySelector('[aria-label="Expanded panel height"]');
    const nativeSet=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
    const type=(input,value)=>flushSync(()=>{
      input.focus();
      nativeSet.call(input,value);
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
    const key=(input,key)=>flushSync(()=>input.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true})));
    // Chromium fixtures use a hidden BrowserWindow, where blur() may omit focusout.
    const leave=(input)=>flushSync(()=>input.dispatchEvent(new FocusEvent("focusout",{bubbles:true})));
    assert(height.min==="32" && height.max==="8192","Allowed Dock limits missing");
    assert(!height.closest(".df-settings-row").querySelector(".df-settings-row-desc"),"Dock must not duplicate valid ranges in each row");
    type(height,"9999");
    key(height,"Enter");
    assert(height.value==="9999"&&document.activeElement===height,"Invalid entry moved focus or changed the draft");
    assert(height.getAttribute("aria-invalid")==="true"&&document.getElementById(height.getAttribute("aria-describedby"))?.textContent.includes("8192"),"Accessible range error missing");
    assert(dockWrites.length===0,"Out-of-range Dock entry was written");
    for(const el of document.querySelectorAll(".df-settings-row,.df-settings-row-control"))assert(el.scrollWidth<=el.clientWidth+1,"Dock settings overflow at "+innerWidth);
    type(height,"900");
    assert(dockWrites.length===0&&!height.hasAttribute("aria-invalid"),"Dock correction was saved while typing or left a stale error");
    key(height,"Enter");
    assert(height.value==="900","A valid Dock entry briefly reverted while saving");
    type(panel,"75");
    leave(panel);
    await wait(()=>dockWrites.length===2,"Consecutive Dock edits did not both save");
    assert(dockWrites[0].handleHeight===900&&dockWrites[1].panelHeight===75,"Dock settings saved incorrect values");
    type(panel,"");
    leave(panel);
    assert(panel.value===""&&panel.getAttribute("aria-invalid")==="true","Clearing a Dock input should prompt for a value");
    flushSync(()=>panel.focus());
    key(panel,"Escape");
    assert(panel.value==="75"&&!panel.hasAttribute("aria-invalid")&&dockWrites.length===2,"Escape did not restore the saved Dock value");
  }finally{window.desktopApi=desktopApi;}
  // Exercise the actual Reading settings component using a local IPC-contract fixture.
  let connected=false, failTest=false, upgradeNotice=true;const calls=[];
  const connection=async(action,candidate)=>{
    calls.push({action,hasKey:!!candidate});
    if(action==="status")return {ok:true,connected};
    if(action==="disconnect"){connected=false;return {ok:true,connected:false};}
    if(action==="test"&&failTest)return {ok:false,code:"auth"};
    if(action==="connect"){assert(candidate==="wrk-fixture-key","Key was not submitted to connection adapter");connected=true;}
    return {ok:true,connected,checkedAt:"2026-11-28T00:00:00Z",counts:{books:2,audiobooks:1,articles:1},upgradeNotice};
  };
  const desktopAvailable=()=>true;
  const click=label=>{const button=[...document.querySelectorAll("button")].find(b=>b.textContent===label&&!b.disabled);assert(button,"Missing action "+label);button.click();};
  const mount=(lang,active,available=desktopAvailable)=>flushSync(()=>root.render(h("div",{id:"settings-fixture",className:"df-app df-settings-surface mode-execute"},h("main",{className:"fixture-pane df-settings-content"},h("div",{className:"df-settings-content-column"},h(ReadingSettings,{lang,active,connection,desktopAvailable:available}))))));
  mount("en",true);await wait(()=>document.querySelector('input[type=password]:not(:disabled)'),"Reading connection not initialized");
  const password=document.querySelector('input[type=password]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(password,"wrk-fixture-key");
  password.dispatchEvent(new Event("input",{bubbles:true}));password.dispatchEvent(new Event("change",{bubbles:true}));
  await wait(()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="Verify and connect"&&!b.disabled),"Connect remained disabled");
  click("Verify and connect");
  await wait(()=>document.body.textContent.includes("Audiobooks 1"),"Shelf summary missing");
  assert(document.body.textContent.includes("optional API update notice"),"Non-blocking update notice missing");
  assert(document.body.textContent.includes("Books 2"),"upgrade_info incorrectly blocked bookshelf data");
  assert(password.value==="","Credential input retained the submitted key");
  for(const el of document.querySelectorAll(".df-settings-row,.df-settings-row-control,.df-settings-group-body"))assert(el.scrollWidth<=el.clientWidth+2,"Reading settings overflow at "+innerWidth);
  failTest=true;click("Test connection");await wait(()=>document.querySelector('[role=alert]')?.textContent.includes("rejected authorization"),"Auth failure missing");
  click("Disconnect");await wait(()=>document.body.textContent.includes("Not connected"),"Disconnect did not clear state");
  mount("zh",false);await wait(()=>document.body.textContent.includes("请先启用阅读插件"),"Disabled plugin guard missing");
  mount("zh",true,()=>false);await wait(()=>document.body.textContent.includes("连接仅支持桌面端"),"Web limitation missing");
  assert(calls.map(x=>x.action).join(",")==="status,connect,test,disconnect","Unexpected external connection calls");
  const core=await engine(),original=core.readingWeRead,oldDesktop=window.desktopApi;
  window.desktopApi={readingWeRead:()=>{}};
  let library=linkReadingTask(createBook(emptyReadingLibrary(),{id:"existing",title:"Existing Book",author:"Author",now:"2026-11-28T00:00:00Z"}),"existing","existing-task"),taskBook="";
  const accountId="a".repeat(40),streamFor=id=>"a".repeat(38)+id.charCodeAt(0).toString(16).padStart(2,"0");
  const item=(id,title,secret=false)=>({id,kind:"book",title,author:"Author",accountId,streamId:streamFor(id),private:secret,finished:false,recent:100});
  const books=[item("existing-remote","Existing Book"),item("new","New Book"),item("private","Private Book",true)];
  let pauseNextShelf=false,releaseShelf;
  core.readingWeRead=async(action,arg,account)=>{
    assert(account==="preview","Wrong account");
    const base={ok:true,connected:true,connectionId:"fixture",accountId,checkedAt:"2026-11-28T00:00:00Z"};
    if(action==="shelf"){if(pauseNextShelf){pauseNextShelf=false;return new Promise(resolve=>{releaseShelf=()=>resolve({...base,shelf:books});});}return {...base,shelf:books};}
    if(action==="progress")return {...base,progress:{id:arg,accountId,streamId:streamFor(arg),percent:25,seconds:1800,started:true,finished:false,recent:101}};
    if(action==="statistics")return {...base,statistics:{period:arg,base:100,totalSeconds:1800,days:[{day:100,seconds:1800}],readDays:1}};
    return base;
  };
  const mutate=async change=>{library=change(library);mountShelf();return library;};
  function mountShelf(){flushSync(()=>root.render(h("div",{className:"df-app mode-execute",style:{width:"100%",minWidth:0}},h("div",{className:"df-shelf-scroll",style:{width:"min(100%, 400px)",height:"600px"}},h(ReadingShelf,{account:"preview",library,busy:false,error:"",lang:"en",onCreateTask:async id=>{taskBook=id;},mutate,tasks:[],entries:[],engagementEnabled:false,showUndoToast:()=>{},showToast:()=>{}})))))}
  try{
    mountShelf();await wait(()=>[...document.querySelectorAll("button")].some(b=>b.textContent==="Import books"),"Shelf connection missing");
    async function selectImport(){
      click("Import books");await wait(()=>document.querySelector(".reading-import"),"Import preview missing");
      const rows=[...document.querySelectorAll(".reading-import-row")];
      const left=rows[0].getBoundingClientRect().left;
      for(const row of rows){
        const checkbox=box(row,"input[type=checkbox]"),title=box(row,".reading-import-title");
        close(checkbox.width,18,"Import checkbox width");
        close(checkbox.left,left,"Import checkbox left");
        close(title.left,left+28,"Import title left");
        assert(row.scrollWidth<=row.clientWidth+2,"Import row overflow");
      }
      close(box(document,".reading-import > label input").left,left,"Automatic import checkbox left");
      click("Select public new books");
      const existingRow=[...document.querySelectorAll(".reading-import-row")].find(row=>row.textContent.includes("Existing Book"));
      existingRow.querySelector("input").click();
      await wait(()=>existingRow.querySelector("select")?.value==="existing","Existing book was not matched");
      assert(![...document.querySelectorAll(".reading-import-row")].find(row=>row.textContent.includes("Private Book")).querySelector("input").checked,"Private book selected");
    }
    await selectImport();pauseNextShelf=true;click("Confirm (2)");
    await wait(()=>typeof releaseShelf==="function","Import validation request did not start");
    window.dispatchEvent(new Event("navopath:weread-connection-changed"));releaseShelf();
    await wait(()=>!document.querySelector(".reading-import"),"Connection change did not close stale preview");
    assert(library.books.length===1,"Stale preview committed after credential change");
    await selectImport();click("Confirm (2)");await wait(()=>library.books.length===2&&!document.querySelector(".reading-import"),"Import failed");
    assert(library.taskLinks[0].taskId==="existing-task"&&library.books.some(b=>b.id==="existing"),"Existing book/task identity lost");
    assert(library.books.find(b=>b.title==="New Book").progress.current===25,"Progress not imported");
    click("Import books");await wait(()=>document.querySelector(".reading-import-row"),"Remaining private book missing");
    const remaining=document.querySelector(".reading-import-row");
    remaining.querySelector("input").click();
    await wait(()=>document.querySelector(".reading-import-row input").checked,"Private selection did not update");
    assert(!remaining.querySelector("select"),"Redundant mapping control without local candidates");
    click("Cancel");await wait(()=>!document.querySelector(".reading-import"),"Cancel did not close preview");
    click("New Book");await wait(()=>[...document.querySelectorAll("button")].some(b=>b.textContent==="Add reading task"&&!b.disabled),"Book details did not open");click("Add reading task");await wait(()=>taskBook,"Reading task not created");
    assert(taskBook===library.books.find(b=>b.title==="New Book").id,"Task not linked to book");
    click("View statistics");await wait(()=>document.body.textContent.includes("30 min")&&document.querySelector(".reading-stat-row"),"External statistics missing");
    for(const el of document.querySelectorAll(".reading-shelf,.reading-sync,.reading-book,.reading-week"))assert(el.scrollWidth<=el.clientWidth+2,"Reading shelf overflow at "+innerWidth);
  }finally{core.readingWeRead=original;window.desktopApi=oldDesktop;}
  flushSync(()=>root.render(h(SettingNotice,{error:"Retry"})));
  const clip=getComputedStyle(document.querySelector(".df-settings-notice").parentElement);
  assert(clip.overflowX==="visible" && clip.overflowY==="clip","Notice spring must leave horizontal room for text");
  flushSync(()=>root.render(h(SettingDisclosure,{title:"Keyboard"},"Content")));
  document.querySelector(".df-settings-disclosure-toggle").focus();
  style.remove();document.documentElement.style.removeProperty("--workspace-corner-radius");return {width:innerWidth,cases,sharedRadius:true,fieldAlignment:true,pluginSwitchAlignment:true,sectionHierarchy:true,dockNumberValidation:true,readingConnection:true,readingImport:true};
}

/** A browser driver can use real pointer events against the production rail and Dock row. */
export function mountSettingsSegments() {
  document.body.innerHTML='<div id="root"></div>';
  const style=document.createElement("style");
  style.textContent="html,body,#root{width:100%;margin:0;overflow:auto} #settings-fixture{width:100%;min-width:0;box-sizing:border-box;padding:16px} #settings-fixture .fixture-pane{width:100%;min-width:0;container:settings-content / inline-size;}";
  document.head.append(style);
  const root=createRoot(document.getElementById("root"));
  let prefs={activation:"hover",handleHeight:64,handleWidth:3,position:65,panelHeight:100};
  window.desktopApi={dockWindow:{getPreferences:async()=>prefs,setPreferences:async patch=>prefs={...prefs,...patch}}};
  function Fixture(){
    const [mode,setMode]=React.useState("system");
    return h("div",{id:"settings-fixture",className:"df-app df-settings-surface mode-execute"},
      h("main",{className:"fixture-pane"},
        h(SettingSection,{title:"Appearance"},h(SettingRow,{title:"Color mode",control:h(SettingSegments,{ariaLabel:"Appearance",value:mode,onChange:setMode,options:[
          {value:"light",label:"Light"},{value:"dark",label:"Dark"},{value:"system",label:"Follow system"}]})})),
        h(SettingSection,{title:"Dock"},h(DesktopDockSettings,{lang:"en"})),
        h(SettingDisclosure,{title:"More settings"},h(SettingRow,{title:"Extra option"}))));
  }
  flushSync(()=>root.render(h(Fixture)));
}
