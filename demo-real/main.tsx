import React, { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SegmentedControl } from "../src/components/SegmentedControl";
import { SettingSection, SettingRow, SettingToggle, SettingDisclosure, SettingSlider, SettingNumberInput } from "../src/components/SettingsControls";
import { TaskBlock, TaskBlockContent, TaskBlockDuration, TaskCheckbox, TaskGroup } from "../src/components/TaskBlock";
import { Button, ActionDisclosure, CloseButton, Modal } from "../src/components/UiPrimitives";
import { setExtensionThemeSurface } from "../src/extensions/themeSurface";
import { normalizeThemeCorners, themeCorners } from "../src/themeCorners";
import { applyExtensionTheme } from "../src/extensions/theme";
import neumorphicManifest from "../theme-previews/neumorphic/manifest.json";
import neumorphicCss from "../theme-previews/neumorphic/styles.css?raw";
import type { ExtensionManifest } from "../src/extensions/model";
import "../src/app.css";
import "../src/ui-primitives.css";
import "../src/components/SettingsControls.css";
import "../community-plugins/liquid-glass/styles.css";
import "./demo.css";
import "./radius.css";

const days = [{value:"day",label:"天"},{value:"three",label:"3 天"},{value:"week",label:"周"},{value:"month",label:"月"}] as const;
const presets = [{value:"flat",label:"默认"},{value:"paper",label:"清透纸面"},{value:"frost",label:"冰透清蓝"},{value:"neo",label:"新拟态"}] as const;
const samples = [{id:"reading",name:"复查本周计划",time:25},{id:"planning",name:"整理新主题预览",time:45},{id:"design",name:"核对 Windows 更新日志",time:15}];
const root=document.documentElement;
root.lang="zh-CN";
root.dataset.navopathThemePreset="paper";
document.body.dataset.navopathBaseTheme="light";
setExtensionThemeSurface("liquid-glass","liquid-glass",{preset:"paper",frost:3,refraction:1.15});

function Demo(){
  const [preset,sp]=useState<typeof presets[number]["value"]>("paper");
  const [radii,setRadii]=useState<Record<string,number>>(() => { try { return normalizeThemeCorners(JSON.parse(localStorage.getItem("demo-radius-v1") || "{}")); } catch { return {}; } });
  const themeCleanup = useRef<(() => void) | null>(null);
  const key = preset === "flat" ? "flat" : preset === "neo" ? "theme/demo:neumorphic" : "theme/demo:glass/" + preset;
  const glass = preset === "paper" || preset === "frost";
  const corner = themeCorners({ surfaceStyle: glass ? "liquid-glass" : "flat", themeCornerRadii: { "liquid-glass": radii[key], flat: radii[key] } });
  useLayoutEffect(() => { root.style.setProperty("--workspace-corner-radius", corner.value + "px"); }, [corner.value]);
  function saveRadius(value:number) {
    const next = { ...radii, [key]: Math.max(0, Math.min(corner.max, Math.round(value))) };
    setRadii(next);
    try { localStorage.setItem("demo-radius-v1", JSON.stringify(next)); } catch { /* File previews still work when storage is disabled. */ }
  }
  const [range,sr]=useState<typeof days[number]["value"]>("day");
  const [sounds,ss]=useState(false);
  const [completed,sc]=useState(true);
  const [done,sd]=useState<Record<string,boolean>>({design:true});
  const [notice,sn]=useState("");
  const [dialog,sm]=useState("");
  function setPreset(p:typeof presets[number]["value"]){
    sp(p);
    themeCleanup.current?.();
    themeCleanup.current = null;
    if (p === "paper" || p === "frost") {
      root.dataset.navopathThemePreset=p;
      setExtensionThemeSurface("liquid-glass","liquid-glass",{preset:p,frost:3,refraction:1.15});
    } else {
      delete root.dataset.navopathThemePreset;
      setExtensionThemeSurface(null,null,{});
      if(p==="neo") themeCleanup.current = applyExtensionTheme({
        manifest: neumorphicManifest as ExtensionManifest,
        files: { "styles.css": { encoding: "utf8", data: neumorphicCss } },
      }, {});
    }
  }
  return <main className="df-app theme-light lg-demo">
    <header className="demo-header"><div className="demo-brand"><span>NavoPath</span><h1>主题预览</h1></div><SegmentedControl label="主题预设" value={preset} items={presets} onChange={setPreset}/></header>
    <section className="demo-section df-settings-surface demo-presets">
      <SettingSection title="主题预设"><SettingRow title="圆角" controlLayout="compound" control={<>
        <SettingSlider ariaLabel="调整圆角" value={corner.value} min={0} max={corner.max} onChange={saveRadius}/>
        <SettingNumberInput key={preset} ariaLabel="圆角（像素）" value={corner.value} min={0} max={corner.max} step={1} suffix="px" commitOnBlur onChange={saveRadius}/>
      </>}/></SettingSection>
    </section>
    <section className="demo-section">
      <div className="demo-heading"><h2>规划</h2><ActionDisclosure label="更多操作"><Button onClick={()=>sn("已复制示例")}>复制本日安排</Button><Button onClick={()=>sm("添加任务")}>添加任务</Button></ActionDisclosure></div>
      <div className="demo-timeline">
        <div className="demo-timeline-grid" aria-hidden="true"><span/><span/><span/><span/></div>
        <div className="demo-events" aria-hidden="true"><i/><i/><i/></div>
        <div className="demo-range"><SegmentedControl label="时间轴视图" items={days} value={range} onChange={sr}/></div>
        <div className="demo-fab"><button type="button" className="df-ai-fab df-icon-action i-ai" aria-label="问 Navo" onClick={()=>sm("问 Navo")}/><button type="button" className="df-add-fab df-icon-action i-plus" aria-label="添加任务" onClick={()=>sm("添加任务")}/></div>
      </div>
    </section>
    <div className="demo-columns">
      <section className="demo-section demo-task">
        <div className="demo-heading"><h2>候选任务</h2><Button variant="text" onClick={()=>sn("已更新示例")}>刷新</Button></div>
        <TaskGroup ariaLabel="候选任务">
        {samples.filter(it=>completed||!done[it.id]).map(it=><TaskBlock key={it.id} variant="candidate" checked={done[it.id]} className="demo-task-block" leading={<TaskCheckbox lang="zh" ariaLabel={it.name} checked={Boolean(done[it.id])} onClick={()=>sd(d=>({...d,[it.id]:!d[it.id]}))}>{done[it.id]?<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>:null}</TaskCheckbox>} main={<TaskBlockContent title={it.name}/>} trailing={<TaskBlockDuration>{it.time} 分钟</TaskBlockDuration>}/>)}
        </TaskGroup>
      </section>
      <section className="demo-section df-settings-surface">
        <div className="demo-heading"><h2>列表设置</h2></div>
        <SettingSection><SettingRow title="显示已完成" control={<SettingToggle ariaLabel="显示已完成" checked={completed} onChange={sc}/>}/>
        <SettingRow title="声音提醒" control={<SettingToggle ariaLabel="声音提醒" checked={sounds} onChange={ss}/>}/>
        <SettingDisclosure title="更多设置"><SettingRow title="同步示例" control={<Button onClick={()=>sn("已同步示例")}>同步</Button>}/></SettingDisclosure></SettingSection>
      </section>
    </div>
    <div className="demo-status" role="status">{notice}</div>
    <Modal open={Boolean(dialog)} portalContainer={document.querySelector("#root")} label={dialog} onClose={()=>sm("")}><div className="demo-heading"><h2>{dialog}</h2><CloseButton label="关闭" onClick={()=>sm("")}/></div><Button variant="primary" onClick={()=>{sn("已完成示例");sm("");}}>完成</Button></Modal>
  </main>;
}
createRoot(document.querySelector("#root")!).render(<Demo/>);
