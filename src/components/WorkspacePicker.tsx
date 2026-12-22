import { useEffect, useState } from "react";
import { selectedSpace } from "../workspaceScope";
import type { WorkspaceInfo } from "../types";
import "./WorkspacePicker.css";

export default function WorkspacePicker({owner, email, zh, flush}: {
  owner: string; email: string; zh: boolean; flush: () => Promise<void>;
}) {
  const api = window.plannerApi;
  const active = selectedSpace(owner);
  const [items, setItems] = useState<WorkspaceInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState("📁");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const t = (cn:string,en:string) => zh ? cn : en;
  useEffect(() => {
    if (!open && !active) return;
    let current=true;
    api.listWorkspaces?.().then(rows => { if(current) setItems(rows); }, () => {
      if(current) setError(zh ? "暂时无法加载工作空间" : "Could not load workspaces");
    });
    return () => { current=false; };
  }, [active,api,open,retry,zh]);
  const home={id:"",icon:"🏠",title:t("默认工作空间","Default workspace")};
  const selected=active ? items.find(x=>x.id===active) : home;
  async function change(id:string, create=false) {
    if(busy || !api.selectWorkspace || !api.createWorkspace) return;
    setBusy(true); setError("");
    try {
      if((await api.getAuthState?.())?.user?.id!==owner) throw Error();
      if(create) {
        await api.createWorkspace({id,title:title.trim(),icon},undefined,owner);
        setItems(prev=>[...prev,{id,title:title.trim(),icon}]); setCreating(false); setTitle("");
      }
      await flush();
      await api.selectWorkspace(id,owner);
      window.location.reload();
    } catch {
      setBusy(false);
      setError(t("操作未完成，请检查网络和保存状态。","Check your connection and pending changes."));
    }
  }
  return <div className="np-picker" onKeyDown={e=>{if(e.key==="Escape" && open){e.stopPropagation();setOpen(false)}}}>
    {open && <div className="np-spaces">
      <small title={email}>{email}</small>
      {[home,...items].map(x=><button type="button" key={x.id} disabled={busy} aria-pressed={x.id===active} onClick={()=>x.id===active?setOpen(false):void change(x.id)}>
        {x.icon}<span>{x.title}</span>{x.id===active && "✓"}
      </button>)}
      {creating ? <div>
        <input autoFocus maxLength={64} value={title} placeholder={t("工作空间名称","Workspace name")} onChange={e=>setTitle(e.target.value)}/>
        <div className="np-icons">{["📁","📚","🌿","💼"].map(i=><button type="button" key={i} aria-pressed={icon===i} onClick={()=>setIcon(i)}>{i}</button>)}</div>
        <button type="button" disabled={busy||!title.trim()} onClick={()=>void change(crypto.randomUUID(),true)}>{t("创建并切换","Create and switch")}</button>
        <button type="button" disabled={busy} onClick={()=>setCreating(false)}>{t("取消","Cancel")}</button>
      </div> : <button type="button" disabled={busy} onClick={()=>setCreating(true)}>＋ {t("新建工作空间","New workspace")}</button>}
      {error && <button type="button" onClick={()=>{setError("");setRetry(x=>x+1)}}>{error} ↻</button>}
    </div>}
    <button type="button" disabled={busy} aria-expanded={open} onClick={()=>setOpen(!open)}>{selected?.icon}<span>{busy?t("正在切换…","Switching…"):selected?.title || t("工作空间","Workspace")}</span>{open?"⌄":"⌃"}</button>
  </div>
}
