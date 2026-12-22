import {useEffect,useState} from "react";
import {Button} from "../../components/UiPrimitives";
import {callAdminAction,errorText} from "../adminApi";
import {messages,formatTime,type Messages} from "../i18n";
import "./ResourceMonitor.css";

type Stats = {
  limits:Record<string,number>; databaseBytes:number; peak:number; current:number;
  usage:{source:string;accepted:number;denied:number}[];
  accounts:{uid:string;requests:number;denied:number}[];
  alerts:{subject:string;severity:string;hits:number;last_seen:string;sent:string|null}[];
};
export function ResourceMonitor({t,revision}:{t:Messages;revision:number}) {
  const [stats,set]=useState<Stats>(),[error,fail]=useState<unknown>();
  const [editing,edit]=useState(false),[subject,choose]=useState("default");
  const [rpm,amount]=useState(""),[busy,wait]=useState(false),[saved,mark]=useState(false);
  const tr=(cn:string,en:string)=>t===messages.zh?cn:en;
  useEffect(()=>{
    let live=true;
    fail(undefined);
    callAdminAction<Stats>("resources.overview").then(s=>{if(live)set(s)},e=>{if(live)fail(e)});
    return ()=>{live=false};
  },[revision]);
  if(!stats) return <p role="status">{error?errorText(error,t):t.loading}</p>;
  const labels:Record<string,string>={mcp:"MCP",connector:tr("连接器","Connectors"),scheduled:tr("后台同步","Scheduled"),webhook:"Webhook",global:tr("全局","Global"),default:tr("每个账号","Per account")};
  const total=stats.usage.reduce((n,x)=>n+x.accepted+x.denied,0);
  const accounts=[...new Set(["global","default",...stats.accounts.map(x=>x.uid),...Object.keys(stats.limits)])];
  function select(key:string){choose(key);amount(String(stats!.limits[key]??stats!.limits.default));mark(false)}
  async function save(){
    wait(true);fail(undefined);
    try{set(await callAdminAction<Stats>("resources.limit",{subject,rpm:Number(rpm)}));mark(true);edit(false)}
    catch(e){fail(e)}finally{wait(false)}
  }
  return <section className="np-meter">
    <div className="bar"><h2>{tr("资源监控","Resource monitor")}</h2>
      <Button variant="ghost" disabled={busy} onClick={()=>{select(subject);edit(!editing)}}>{tr("调整限额","Edit limits")}</Button>
      {saved&&<span role="status">{tr("已保存","Saved")}</span>}</div>
    {editing&&<form onSubmit={e=>{e.preventDefault();void save()}}>
      <select aria-label={tr("限额范围","Scope")} value={subject} disabled={busy} onChange={e=>select(e.target.value)}>
        {accounts.map(id=><option key={id} value={id}>{labels[id]||id}</option>)}
      </select>
      <label><input type="number" required min="1" max="100000" value={rpm} onChange={e=>amount(e.target.value)} disabled={busy}/> {tr("次 / 分钟","per minute")}</label>
      <button type="submit" disabled={busy}>{tr("保存","Save")}</button>
    </form>}
    {error!=null&&<p role="alert">{errorText(error,t)}</p>}
    <div className="np-rate"><span>{tr("本分钟已放行","Accepted this minute")} <b>{stats.current} / {stats.limits.global}</b></span>
      <span>{tr("24 小时峰值","24h peak")} <b>{stats.peak} / min</b></span>
      <span>{tr("数据库占用","Database size")} <b>{(stats.databaseBytes/1048576).toFixed(1)} MB</b></span></div>
    <h3>{tr("过去 24 小时 · 连接器与 MCP","Connectors and MCP · last 24 hours")}</h3>
    {stats.usage.length===0?<p>{tr("暂无请求","No requests")}</p>:stats.usage.map(x=>
      <div className="np-source" key={x.source}><span>{labels[x.source]||x.source}</span>
        <meter min={0} max={total||1} value={x.accepted+x.denied}/><b>{x.accepted+x.denied}</b>
        <span>{tr("拦截","Blocked")} {x.denied}</span></div>)}
    <details><summary>{tr("异常记录","Alerts")} ({stats.alerts.length})</summary>
      {stats.alerts.map(x=><div className="np-alert" key={x.subject+x.last_seen}>
        <time>{formatTime(x.last_seen,t)}</time><span>{labels[x.subject]||x.subject}</span>
        <b>{x.hits} ×</b><span className={x.severity==="critical"?"warning":""}>{x.severity==="critical"?(x.sent?tr("严重 · 邮件已发","Critical · emailed"):tr("严重 · 邮件未发","Critical · not emailed")):tr("预警","Warning")}</span>
      </div>)}
    </details>
  </section>
}
