import {useEffect,useState} from "react";
import {Button} from "../../components/UiPrimitives";
import {callAdminAction,errorText} from "../adminApi";
import {messages,formatTime,type Messages} from "../i18n";
import "./ResourceMonitor.css";

type QuotaStatus = "healthy" | "warning" | "critical" | "quota_exceeded";
type QuotaInfo = {
  dbBytes:number;
  dbLimitBytes:number;
  dbPct:number;
  egressBytes:number|null;
  egressLimitBytes:number;
  egressPct:number|null;
  egressSource:"reported"|"estimated"|"unavailable";
  upstreamStatus:QuotaStatus;
  lastError?:string|null;
  updatedAt?:string|null;
  adminRecipientsCount?:number;
};
type Stats = {
  limits:Record<string,number>; databaseBytes:number; peak:number; current:number;
  usage:{source:string;accepted:number;denied:number}[];
  accounts:{uid:string;requests:number;denied:number}[];
  alerts:{subject:string;severity:string;hits:number;last_seen:string;sent:string|null}[];
  quota?:QuotaInfo;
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
  const labels:Record<string,string>={
    mcp:"MCP",
    connector:tr("连接器","Connectors"),
    scheduled:tr("后台同步","Scheduled"),
    webhook:"Webhook",
    global:tr("全局","Global"),
    default:tr("每个账号","Per account"),
    supabase_egress:tr("Supabase 出站流量","Supabase egress"),
    supabase_db:tr("Supabase 数据库容量","Supabase database"),
  };
  const total=stats.usage.reduce((n,x)=>n+x.accepted+x.denied,0);
  const accounts=[...new Set(["global","default",...stats.accounts.map(x=>x.uid),...Object.keys(stats.limits)])];
  const quota=stats.quota;
  const dbBytes=quota?.dbBytes??stats.databaseBytes;
  const dbLimit=quota?.dbLimitBytes??524288000;
  const dbPct=quota?.dbPct??Number(((dbBytes*100)/dbLimit).toFixed(1));
  const egressLimit=quota?.egressLimitBytes??5368709120;
  const egressBytes=quota?.egressBytes??null;
  const egressPct=quota?.egressPct??(egressBytes!=null?Number(((egressBytes*100)/egressLimit).toFixed(1)):null);
  const levelOf=(pct:number|null,exceeded=false)=>exceeded||((pct??0)>=85)?"critical":(pct??0)>=70?"warning":"healthy";
  const levelLabel=(level:"healthy"|"warning"|"critical")=>
    level==="critical"?tr("严重 · ≥85%","Critical · ≥85%"):level==="warning"?tr("预警 · ≥70%","Warning · ≥70%"):tr("正常","Healthy");
  const sourceLabel=quota?.egressSource==="reported"?tr("实测","Reported"):quota?.egressSource==="estimated"?tr("估算","Estimated"):tr("待同步","Pending");
  function select(key:string){choose(key);amount(String(stats!.limits[key]??stats!.limits.default));mark(false)}
  async function save(){
    wait(true);fail(undefined);
    try{set(await callAdminAction<Stats>("resources.limit",{subject,rpm:Number(rpm)}));mark(true);edit(false)}
    catch(e){fail(e)}finally{wait(false)}
  }
  const dbLevel=levelOf(dbPct);
  const egressLevel=levelOf(egressPct,quota?.upstreamStatus==="quota_exceeded");
  const recipientCount=quota?.adminRecipientsCount;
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
    {quota?.upstreamStatus==="quota_exceeded"&&<p className="np-quota-banner" role="alert">
      {tr("Supabase 返回 HTTP 402（配额超限），后台定时任务与同步可能已暂停。请检查 Supabase 套餐或异常请求。","Supabase returned HTTP 402 (quota exceeded). Scheduled jobs and sync may be paused. Check your Supabase quota or traffic.")}
      {quota.lastError?` · ${quota.lastError}`:""}
    </p>}
    <div className="np-rate"><span>{tr("本分钟已放行","Accepted this minute")} <b>{stats.current} / {stats.limits.global}</b></span>
      <span>{tr("24 小时峰值","24h peak")} <b>{stats.peak} / min</b></span>
      <span>{tr("数据库占用","Database size")} <b>{(stats.databaseBytes/1048576).toFixed(1)} MB</b></span></div>
    <h3>{tr("Supabase 配额与预警","Supabase quota & alerts")}</h3>
    <div className="np-quota-row" data-level={dbLevel}>
      <span>{tr("数据库容量","Database")}</span>
      <meter min={0} max={dbLimit} value={Math.min(dbBytes,dbLimit)} high={dbLimit*0.7} optimum={0}/>
      <b>{(dbBytes/1048576).toFixed(1)} / {(dbLimit/1048576).toFixed(0)} MB ({dbPct.toFixed(1)}%)</b>
      <span className="np-quota-badge" data-level={dbLevel}>{levelLabel(dbLevel)}</span>
    </div>
    <div className="np-quota-row" data-level={egressLevel}>
      <span>{tr("出站流量","Egress")}</span>
      <meter min={0} max={egressLimit} value={egressBytes!=null?Math.min(egressBytes,egressLimit):0} high={egressLimit*0.7} optimum={0}/>
      <b>{egressBytes!=null?`${(egressBytes/1073741824).toFixed(2)} / ${(egressLimit/1073741824).toFixed(2)} GB (${(egressPct??0).toFixed(1)}%)`:`— / ${(egressLimit/1073741824).toFixed(2)} GB`}</b>
      <span className="np-quota-badge" data-level={egressLevel}>{egressBytes!=null?`${sourceLabel} · ${quota?.upstreamStatus==="quota_exceeded"?tr("已超限 (402)","Exceeded (402)"):levelLabel(egressLevel)}`:sourceLabel}</span>
    </div>
    {typeof recipientCount==="number"&&<p className={`np-quota-meta${recipientCount===0?" warning":""}`}>
      {recipientCount>0
        ?tr(`预警邮件接收人：${recipientCount} 位已验证管理员（达到 70% / 85% 或 402 时推送）`,`Alert email recipients: ${recipientCount} verified admin${recipientCount===1?"":"s"} (notified at 70% / 85% or 402)`)
        :tr("未检测到已验证邮箱的管理员账号，无法发送预警邮件。","No verified admin email recipients found; alert emails cannot be sent.")}
      {quota?.updatedAt?` · ${tr("更新于","Updated")} ${formatTime(quota.updatedAt,t)}`:""}
    </p>}
    <h3>{tr("过去 24 小时 · 连接器与 MCP","Connectors and MCP · last 24 hours")}</h3>
    {stats.usage.length===0?<p>{tr("暂无请求","No requests")}</p>:stats.usage.map(x=>
      <div className="np-source" key={x.source}><span>{labels[x.source]||x.source}</span>
        <meter min={0} max={total||1} value={x.accepted+x.denied}/><b>{x.accepted+x.denied}</b>
        <span>{tr("拦截","Blocked")} {x.denied}</span></div>)}
    <details><summary>{tr("异常记录","Alerts")} ({stats.alerts.length})</summary>
      {stats.alerts.map(x=><div className="np-alert" key={x.subject+x.last_seen}>
        <time>{formatTime(x.last_seen,t)}</time><span>{labels[x.subject]||x.subject}</span>
        <b>{x.hits} ×</b><span className={x.severity==="critical"?"warning":x.severity==="warning"?"np-caution":""}>{x.severity==="critical"?(x.sent?tr("严重 · 邮件已发","Critical · emailed"):tr("严重 · 邮件未发","Critical · not emailed")):(x.sent?tr("预警 · 邮件已发","Warning · emailed"):tr("预警","Warning"))}</span>
      </div>)}
    </details>
  </section>
}
