import { SegmentedControl } from "../components/SegmentedControl";
import { lazy,Suspense,useEffect,useMemo,useRef,useState } from "react";
const MetricsProjectDetails=lazy(()=>import("./MetricsProjectDetails"));
import type { Language,PlannerData } from "../types";
import type { TimeAllocationMetrics } from "./timeAllocation";
import { buildInsights } from "./insightFacts";
import { buildEngagementBreakdown,ratingMean,ratingCoverage,projectActivityTrend,type RatingRow } from "./engagementBreakdown";
import { isMeasuredTimeSource } from "./reviewMetrics";
import type { MetricsQuery } from "./savedViews";
import { exactMinutesTitle, formatMetricMinutes } from "./formatDuration";

type Props={view:"engagement"|"projects";data:PlannerData;allocation:TimeAllocationMetrics;result:ReturnType<typeof buildInsights>;dayStartMinutes:number;engagementEnabled?:boolean;lang:Language;query:MetricsQuery;onApplyQuery:(q:MetricsQuery)=>void};
const pct=(n:number|null)=>n===null?"—":n.toFixed(1)+"%";
const empty:RatingRow={id:"",completedMinutes:0,ratedMinutes:0,weightedMinutes:0,completedExecutions:0,ratedExecutions:0};
type Sort="scheduled"|"completed"|"tracked"|"rating";
export default function MetricsBreakdown(p:Props){
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const duration=(n:number)=>formatMetricMinutes(n,p.lang);
  const exact=(n:number)=>exactMinutesTitle(n,p.lang);
  const ratingTrendRef=useRef<HTMLDivElement>(null);
  const projectTrendRef=useRef<HTMLDivElement>(null);
  const r=p.result;
  const {data,allocation,dayStartMinutes,query:{projects:projectFilter,habit,completion}}=p;
  const measured=useMemo(()=>p.view==="projects"?buildInsights(data,allocation,{dayStartMinutes,projectIds:projectFilter,habitMode:habit,completion,trackedSourceFilter:isMeasuredTimeSource}):null,[p.view,data,allocation,dayStartMinutes,projectFilter,habit,completion]);
  const measuredProjects=useMemo(()=>new Map(measured?.projects.map(x=>[x.id,x])),[measured]);
  const ratings=useMemo(()=>buildEngagementBreakdown(p.data,p.allocation,p.dayStartMinutes),[p.data,p.allocation,p.dayStartMinutes]);
  const projectLabels=useMemo(()=>new Map(p.data.projects.map(x=>[x.id,x.title])),[p.data.projects]);
  const label=(id:string)=>id==="__unassigned__"?t("未归属","Unassigned"):projectLabels.get(id)||id;
  const projectRatings=useMemo(()=>new Map(ratings.projects.map(x=>[x.id,x])),[ratings.projects]);
  const [pickedSort,setSort]=useState<Sort>("scheduled"),[selected,setSelected]=useState<string|null>(null),[page,setPage]=useState(0),[detailDate,setDetailDate]=useState<string|null>(null);
  const sort = pickedSort==="rating"&&!p.engagementEnabled?"scheduled":pickedSort;
  useEffect(()=>{setPage(0);setSelected(null);setDetailDate(null);},[p.view,p.allocation.range,p.query.projects,p.query.habit,p.query.completion]);
  const projects=useMemo(()=>[...r.projects].sort((a,b)=>{
    const value=(x:typeof a)=>sort==="rating"?ratingMean(projectRatings.get(x.id)||empty)??-1:sort==="tracked"?(measuredProjects.get(x.id)?.trackedSessions?measuredProjects.get(x.id)!.tracked:-1):x[sort];
    return value(b)-value(a)||a.id.localeCompare(b.id);
  }),[r.projects,sort,projectRatings,measuredProjects]);
  const active=projects.find(x=>x.id===selected);
  const trend=useMemo(()=>active?projectActivityTrend(p.allocation,measured?.trackedEntries??[],active.id,p.dayStartMinutes):[],[p.allocation,measured,active?.id,p.dayStartMinutes]);
  const visibleTrend=trend.slice(-60);
  useEffect(()=>{
    if(p.view==="engagement"&&ratingTrendRef.current)ratingTrendRef.current.scrollLeft=ratingTrendRef.current.scrollWidth;
  },[p.view,ratings.days.length]);
  useEffect(()=>{
    if(p.view==="projects"&&active&&projectTrendRef.current)projectTrendRef.current.scrollLeft=projectTrendRef.current.scrollWidth;
  },[p.view,active?.id,visibleTrend.length]);
  const day=trend.some(x=>x.date===detailDate)?detailDate:null;
  const trendMax=visibleTrend.reduce((n,v)=>Math.max(n,v.scheduled,v.completed,v.tracked),1);
  const ratingRows=(rows:RatingRow[],name:(x:RatingRow)=>string)=><div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("分组","Group")}</th><th>{t("评分均值","Mean")}</th><th>{t("评分覆盖","Coverage")}</th><th>{t("已评分时长","Rated minutes")}</th><th>{t("样本数","Rated / done")}</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{name(x)}</td><td>{pct(ratingMean(x))}</td><td>{pct(ratingCoverage(x))}</td><td title={exact(x.ratedMinutes)}>{duration(x.ratedMinutes)}</td><td>{x.ratedExecutions}/{x.completedExecutions}</td></tr>)}</tbody></table></div>;
  const stat=(name:string,value:string,tip?:string)=><div><span>{name}</span><strong title={tip}>{value}</strong></div>;
  const pager=(count:number)=>count<=25?null:<div className="df-metric-insight-actions"><button type="button" className="df-metrics-text-action" disabled={page===0} onClick={()=>setPage(n=>Math.max(0,n-1))}>{t("上一页","Previous")}</button><span>{page+1} / {Math.max(1,Math.ceil(count/25))}</span><button type="button" className="df-metrics-text-action" disabled={(page+1)*25>=count} onClick={()=>setPage(n=>n+1)}>{t("下一页","Next")}</button></div>;
  const hourNames=["00:00–06:00","06:00–12:00","12:00–18:00","18:00–24:00"];
  const bandNames=[t("少于 30 分钟","Under 30 min"),"30–59 min","60–119 min",t("120 分钟及以上","120+ min")];
  if(p.view==="engagement"){
    const recent=ratings.days.slice(-60);
    return <>
      <div className="df-metric-insight-stats">{stat(t("明确评分均值","Explicit weighted mean"),pct(ratingMean(ratings.overall)))}{stat(t("评分时长覆盖","Rated time coverage"),pct(ratingCoverage(ratings.overall)))}{stat(t("加权时长","Rated weighted time"),ratings.overall.ratedMinutes?duration(ratings.overall.weightedMinutes):"—",ratings.overall.ratedMinutes?exact(ratings.overall.weightedMinutes):undefined)}{stat(t("已评分执行","Rated executions"),ratings.overall.ratedExecutions+"/"+ratings.overall.completedExecutions)}</div>

      {ratingCoverage(ratings.overall)!==null&&<progress max={100} value={ratingCoverage(ratings.overall)!}/>}
      <h3>{t("明确评分分布","Explicit rating distribution")}</h3>
      {r.engagementBuckets.map(b=><div key={b.score} className="df-metric-insight-row"><span>{b.score}%</span><progress aria-label={duration(b.minutes)} max={Math.max(1,...r.engagementBuckets.map(x=>x.minutes))} value={b.minutes}/><strong>{b.count} {t("次","×")}</strong></div>)}

      <h3>{t("日趋势","Daily rating trend")}</h3>
      {recent.length?<><div className="df-metric-insight-actions"><button type="button" className="df-metrics-text-action" onClick={()=>{if(ratingTrendRef.current)ratingTrendRef.current.scrollLeft=ratingTrendRef.current.scrollWidth;}}>{t("跳到最新","Jump to latest")}</button></div><div ref={ratingTrendRef} className="df-metric-insight-trend">{recent.map(x=><button type="button" key={x.id} onClick={()=>p.onApplyQuery({...p.query,range:"custom",customStart:x.id,customEnd:x.id})} title={x.id+" · "+pct(ratingMean(x))+" · "+t("覆盖","Coverage")+" "+pct(ratingCoverage(x))}><span>{x.id.slice(5)}</span><span className="df-metric-insight-bars"><i style={{height:(ratingMean(x)??0)+"%",background:"var(--accent-active)"}}/><i style={{height:(ratingCoverage(x)??0)+"%",background:"var(--text-muted)"}}/></span></button>)}</div><p>{t("强调色为评分均值，灰色为覆盖率。点击日期筛选。仅显示有完成排程的最近 60 天记录，无评分均值显示 —。","Accent: mean rating; gray: coverage. Select a day to filter. Latest 60 days with completed schedules; missing means are —.")}</p>{ratingRows(recent,x=>x.id)}</>:<p>{t("没有已完成排程。","No completed schedules.")}</p>}
      <details className="df-metric-fold"><summary>{t("时段、时长与项目明细","Period, duration and project details")}</summary>
      <h3>{t("按钟表时段","By local clock period")}</h3><p>{t("按实际排程区间拆分；全天估时不进入时段统计，跨时段执行可出现在多行。","Split by scheduled intervals; all-day estimates are excluded. Executions spanning periods may appear in multiple rows.")}</p>{ratingRows(ratings.hours,x=>hourNames[Number(x.id)])}
      <h3>{t("按执行时长","By execution duration")}</h3><p>{t("按单条完成执行在所选范围内的原始排程时长分类，跨日不会重复计数。","Grouped by each completed execution's raw scheduled overlap with the selected range, without double-counting across days.")}</p>{ratingRows(ratings.bands,x=>bandNames[ratings.bands.indexOf(x)])}
      <h3>{t("按项目","By project")}</h3>{ratingRows(ratings.projects.slice(page*25,page*25+25),x=>label(x.id))}{pager(ratings.projects.length)}
      </details>
    </>;
  }
  const measuredProjectTime = (id:string) => {
    const item=measuredProjects.get(id);
    return item?.trackedSessions?item.tracked:null;
  };
  const visible=projects.slice(page*25,page*25+25);
  const val=(x:typeof projects[number])=>sort==="rating"?ratingMean(projectRatings.get(x.id)||empty):sort==="tracked"?measuredProjectTime(x.id):x[sort];
  const max=sort==="rating"?100:projects.reduce((m,x)=>Math.max(m,val(x)??0),1);
  const sortLabel=(x:Sort)=>x==="scheduled"?t("排程","Scheduled"):x==="completed"?t("完成排程","Completed schedule"):x==="tracked"?t("实际计时","Measured time"):t("投入度","Rating");
  return <>
    <h3>{t("项目对比","Project comparison")}</h3>
    <SegmentedControl label={t("统计排序","Sort statistics")} value={sort} items={(["scheduled","completed","tracked",...(p.engagementEnabled?["rating"]:[])] as Sort[]).map(value=>({value,label:sortLabel(value)}))} onChange={value=>{setSort(value);setPage(0);}} />
    {visible.map(x=><button type="button" className="df-metric-group-row" key={x.id} aria-pressed={selected===x.id} onClick={()=>{setSelected(id=>id===x.id?null:x.id);setDetailDate(null);}}><span>{label(x.id)}</span><progress max={max} value={val(x)??0}/><strong>{val(x)===null?"—":sort==="rating"?pct(val(x)):duration(val(x)!)}</strong></button>)}
    {r.trackedEntries.some(e=>e.source==="external")&&<p>{t("外部记录（不计入实际计时）","Imported time (not included in measured time)")}: {duration(r.trackedBySource.external)}</p>}
    {!visible.length&&<p>{t("所选范围没有项目活动。","No project activity in this range.")}</p>}{pager(projects.length)}
    {visible.length>0&&<details className="df-metric-fold"><summary>{t("项目数据表","Project table")}</summary>
    <div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("项目","Project")}</th><th>{t("排程","Scheduled")}</th><th>{t("完成","Completed")}</th><th>{t("实际计时","Measured time")}</th><th>{t("完成执行","Done / all")}</th>{p.engagementEnabled&&<th>{t("评分覆盖","Rating coverage")}</th>}</tr></thead><tbody>{visible.map(x=>{const a=projectRatings.get(x.id)||empty;return <tr key={x.id}><td><button type="button" className="df-metrics-text-action" aria-pressed={selected===x.id} onClick={()=>{setSelected(id=>id===x.id?null:x.id);setDetailDate(null);}}>{label(x.id)}</button></td><td>{duration(x.scheduled)}</td><td>{duration(x.completed)}</td><td>{measuredProjectTime(x.id)===null?"—":duration(measuredProjectTime(x.id)!)}</td><td>{a.completedExecutions}/{x.executions}</td>{p.engagementEnabled&&<td>{pct(ratingCoverage(a))}</td>}</tr>;})}</tbody></table></div>
    </details>}
    {active&&<><h3>{label(active.id)} · {t("活动趋势","Activity trend")}</h3><div className="df-metric-insight-actions"><button type="button" className="df-metrics-text-action" onClick={()=>{if(projectTrendRef.current)projectTrendRef.current.scrollLeft=projectTrendRef.current.scrollWidth;}}>{t("跳到最新","Jump to latest")}</button><button type="button" className="df-metrics-text-action" onClick={()=>p.onApplyQuery({...p.query,projects:p.query.projects.length===1&&p.query.projects[0]===active.id?[]:[active.id]})}>{p.query.projects.length===1&&p.query.projects[0]===active.id?t("清除项目筛选","Clear project filter"):t("筛选此项目","Filter to project")}</button><button type="button" className="df-metrics-text-action" onClick={()=>{setSelected(null);setDetailDate(null);}}>{t("收起","Collapse")}</button></div>
      <p>{t("显示有活动的最近 60 个日期；按设置的日界线统计。计时缺失显示 —。","Latest 60 dates with activity, using the configured day boundary. Missing tracked time is —.")}</p>
      <div ref={projectTrendRef} className="df-metric-insight-trend">{visibleTrend.map(d=>{return <button type="button" key={d.date} aria-label={d.date+" · "+exact(d.scheduled)+" / "+exact(d.completed)+" / "+(d.trackedSessions?exact(d.tracked):"—")} aria-pressed={day===d.date} onClick={()=>setDetailDate(v=>v===d.date?null:d.date)} title={d.date+" · "+exact(d.scheduled)+" / "+exact(d.completed)+" / "+(d.trackedSessions?exact(d.tracked):"—")}><span>{d.date.slice(5)}</span><span className="df-metric-insight-bars">{[d.scheduled,d.completed,d.tracked].map((v,i)=><i key={i} style={{height:v/trendMax*100+"%"}}/>)}</span></button>;})}</div>
      <p>{t("依次为排程、完成排程、实际计时。点击日期筛选下方任务和执行明细，再点击可清除。","Scheduled / completed schedule / measured time. Select a date to filter the task and execution details below; select again to clear.")}</p><div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("日期","Date")}</th><th>{t("排程","Scheduled")}</th><th>{t("完成","Completed")}</th><th>{t("实际计时","Measured time")}</th></tr></thead><tbody>{visibleTrend.map(d=><tr key={d.date}><td>{d.date}</td><td>{duration(d.scheduled)}</td><td>{duration(d.completed)}</td><td>{d.trackedSessions?duration(d.tracked):"—"}</td></tr>)}</tbody></table></div>
      {day&&<div className="df-metric-insight-actions"><span>{t("明细日期","Detail date")}: {day}</span><button type="button" className="df-metrics-text-action" onClick={()=>setDetailDate(null)}>{t("清除日期筛选","Clear date filter")}</button></div>}
      <Suspense fallback={<p role="status">{t("正在加载项目明细…","Loading project details…")}</p>}><MetricsProjectDetails key={JSON.stringify([active.id,day])} date={day} data={p.data} allocation={p.allocation} result={r} projectId={active.id} dayStartMinutes={p.dayStartMinutes} lang={p.lang} query={p.query}/></Suspense>
    </>}
  </>;
}
