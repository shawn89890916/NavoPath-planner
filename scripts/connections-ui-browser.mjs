import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import ConnectionProviders from "../src/components/ConnectionProviders.tsx";
import {ConnectionAddMenu} from "../src/components/ConnectionAddMenu.tsx";
import {extensionService} from "../src/extensions/service.ts";
import "../src/app.css";
import "../src/ui-primitives.css";
import "../src/settings/SettingsPanel.css";
import "../src/workspace-menus.css";

const assert=(value,message)=>{if(!value)throw Error(message);};
const wait=async(fn,message)=>{for(let i=0;i<250;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,20));}throw Error(message);};
const button=name=>[...document.querySelectorAll("#fixture button")].find(el=>el.textContent.trim()===name);
const click=async name=>(await wait(()=>button(name),"Missing button "+name)).click();
const contains=text=>document.getElementById("fixture")?.textContent.includes(text) ?? false;
const addSelector="#fixture .df-connection-add-menu summary";
const addTrigger=()=>document.querySelector(addSelector);
const addMenu=()=>document.querySelector('#fixture .df-connection-add-menu [role="group"]:not([aria-hidden="true"])');
const addOption=name=>[...addMenu()?.querySelectorAll("button")||[]].find(el=>el.textContent.trim()===name);
const destination=anchor=>document.querySelector('#fixture [data-settings-anchor="'+anchor+'"]');
const addDestinations=[["External calendars","external-calendar","EXTERNAL"],["Shared calendar","calendar-feed","Read-only calendar subscription"],["Webhook","connection-webhook","POST · application/json"],["MCP","mcp","MCP"]];
export async function exerciseConnections(){
  document.body.innerHTML='<div id="root"></div>';
  const style=document.createElement("style");style.textContent="html,body,#root{margin:0;width:100%;min-width:0;height:100%;overflow:auto} #fixture{box-sizing:border-box;width:100%;min-width:0;padding:12px;--paper-bg:#F8F7F3;--paper-rule:#ddd;--paper-rule-strong:#aaa;--text-main:#27231E;--text-muted:#665f58;--accent-active:#584D3D;--surface-main:#F8F7F3;--surface-card:#fff;--paper-sans:system-ui;--radius-card:12px;--radius-control:8px;--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px;--space-5:20px;font:14px system-ui;color:var(--text-main);background:var(--surface-main)} #fixture.theme-dark{--paper-bg:#080808;--paper-rule:#2a2a2a;--paper-rule-strong:#555;--text-main:#D9D6CF;--text-muted:#B1AEA7;--accent-active:#A9A49B;--surface-main:#101010;--surface-card:#191919}";
  document.head.append(style);
  Object.defineProperty(document,"hidden",{configurable:true,value:false});
  const page={id:"fixture-sp",owner:"official:super-productivity-sync",name:"Super Productivity Sync",mount(node){const p=document.createElement("p");p.textContent="PLUGIN MANAGEMENT";node.append(p);return ()=>p.remove();}};
  const snapshot={preferences:{installed:{"official:super-productivity-sync":{enabled:true,manifest:{id:"super-productivity-sync"}}}},catalog:[],settingsPages:[page],safeMode:false,busy:false,status:{}};
  extensionService.getSnapshot=()=>snapshot;extensionService.subscribe=()=>()=>{};
  let conflicts=[],writes=0;
  window.plannerApi={getAuthState:async()=>({mode:"cloud",user:{id:"fixture"}}),requestSuperProductivitySync:async()=>({pairId:"fixture-pair",status:"active",conflicts}),getCalDavCredential:async()=>null,listExternalCalendars:async()=>({sources:[]}),listCalendarFeedTokens:async()=>[{id:"fixture-token"}],createCalendarFeedToken:async()=>{writes++;throw Error("Unexpected credential write");},revokeCalendarFeedToken:async()=>{writes++;throw Error("Unexpected credential write");},getCalendarHistoryToken:async()=>{writes++;throw Error("Unexpected credential read");}};
  function Fixture(){
    const [anchor,setAnchor]=useState(),[theme,setTheme]=useState("light");
    window.connectionFixture={setAnchor,setTheme};
    const home=!anchor||anchor==="connections";
    return React.createElement("main",{id:"fixture",className:theme==="dark"?"df-app df-settings-surface theme-dark":"df-app df-settings-surface theme-light"},
      home&&React.createElement("header",{className:"df-utility-head df-settings-header"},
        React.createElement("h2",{className:"df-utility-head-leading"},"Connections"),
        React.createElement("div",{className:"df-settings-header-actions"},React.createElement(ConnectionAddMenu,{zh:false,bridge:false,onChoose:setAnchor}))),
      React.createElement(ConnectionProviders,{lang:"en",anchor,onSelect:setAnchor,errorMessage:String,caldav:React.createElement("p",null,"CALDAV"),externalCalendar:React.createElement("p",null,"EXTERNAL"),mcp:React.createElement("p",null,"MCP"),bridge:React.createElement("p",null,"BRIDGE")}));
  }
  const root=createRoot(document.getElementById("root"));root.render(React.createElement(Fixture));
  const bounds=()=>{const el=document.getElementById("fixture");assert(el.scrollWidth<=el.clientWidth+2,"Connection page horizontal overflow "+el.scrollWidth+"/"+el.clientWidth);
    const groups=[...el.querySelectorAll(".df-settings-group")].filter(g=>!g.parentElement.closest(".df-settings-group-body,.df-settings-disclosure"));
    assert(groups.length>0,"Expected a connection settings section");
    for(const g of groups){const cs=getComputedStyle(g.querySelector(":scope > .df-settings-group-body"));assert(parseFloat(cs.borderTopWidth)===1,"Connection section must be framed");}
  };
  await wait(()=>contains("Paired"),"Pair state not loaded");const [mine,discover]=document.querySelectorAll("#fixture .df-settings-group");
  assert(mine.textContent.includes("Paired")&&!mine.textContent.includes("Notion Calendar"),"Unconfigured provider listed as connected");
  assert(discover.textContent.includes("Notion Calendar")&&discover.textContent.includes("Todoist")&&!discover.textContent.includes("Super Productivity"),"Discovery or paired filtering failed");
  assert(!discover.querySelector('[aria-label="Connect Todoist"]'),"Unverified authorization offered");bounds();
  await click("Automation");await wait(()=>contains("Make")&&!contains("Notion Calendar"),"Automation filter failed");bounds();
  await click("Calendars");await wait(()=>contains("Make")&&contains("Notion Calendar"),"Multiple categories must show both matching sets");
  assert(button("Calendars").getAttribute("aria-pressed")==="true"&&button("Automation").getAttribute("aria-pressed")==="true","Both chosen categories must remain selected");
  await click("All");await wait(()=>contains("Todoist")&&contains("Notion Calendar"),"All did not reset the category filters");bounds();
  for(const [name,anchor,marker] of addDestinations){
    const trigger=await wait(addTrigger,"Missing Add disclosure in the Connections header");
    assert(trigger.tagName==="SUMMARY"&&trigger.getAttribute("aria-label")==="Add","The native Add disclosure must have an accessible label");
    trigger.click();
    const menu=await wait(addMenu,"Add menu did not open for "+name);
    assert(trigger.getAttribute("aria-expanded")==="true"&&menu.getAttribute("aria-label")==="Add","Add state must be exposed to accessibility");
    assert([...menu.querySelectorAll("button")].map(btn=>btn.textContent.trim()).join("|")===addDestinations.map(([label])=>label).join("|"),"Add should show exactly the four setup routes, not the discovery catalog or a paired provider");
    const option=await wait(()=>addOption(name),"Missing Add route: "+name);
    const box=option.getBoundingClientRect();assert(box.width>0&&box.x>=-1&&box.right<=innerWidth+1,"Add choice escaped viewport: "+name);
    option.click();
    await wait(()=>destination(anchor)?.textContent.includes(marker),"Incorrect Add route: "+name);
    assert(!addTrigger(),"Add should not appear in a provider detail page");bounds();
    window.connectionFixture.setAnchor("connections");
  }
  window.connectionFixture.setAnchor("connection-super-productivity");
  await wait(()=>contains("remote availability unknown"),"Compact SP detail missing");assert(!contains("PLUGIN MANAGEMENT")&&!contains("Copy history subscription link"),"Setup controls exposed prematurely");bounds();
  await click("Set up");await wait(()=>contains("Copy history subscription link"),"History control missing");bounds();
  await click("Hide");await wait(()=>!contains("Copy history subscription link"),"History did not collapse");
  await click("Open");await wait(()=>contains("PLUGIN MANAGEMENT"),"Management page did not mount");bounds();
  await click("Hide");await wait(()=>!contains("PLUGIN MANAGEMENT"),"Management page did not unmount");
  window.connectionFixture.setTheme("dark");await new Promise(r=>setTimeout(r,60));bounds();
  conflicts=[{}];window.connectionFixture.setAnchor("connections");await wait(()=>contains("Sync conflicts"),"Conflict status not shown");
  window.connectionFixture.setAnchor("connection-super-productivity");await wait(()=>contains("PLUGIN MANAGEMENT"),"Conflict management not exposed");bounds();
  assert(writes===0,"Browsing must not create or revoke links");
  window.connectionFixture.setAnchor("connections");
  const trigger=await wait(addTrigger,"Return to the real Connections Add disclosure for native input checks");trigger.focus();
  window.connectionNative={
    addSelector,
    addOptionSelector:'#fixture .df-connection-add-menu [role="group"]:not([aria-hidden="true"]) > button:last-child',
    expanded:()=>addTrigger()?.getAttribute("aria-expanded"),
    focused:()=>document.activeElement===addTrigger(),
    mcpOpen:()=>Boolean(destination("mcp")?.textContent.includes("MCP")),
    credentialWrites:()=>writes,
  };
  return {width:innerWidth,light:true,dark:true,overview:true,addRoutes:addDestinations.length,multiCategory:true,historyDisclosure:true,management:true,conflict:true,credentialWrites:writes,sectionHierarchy:true};
}
