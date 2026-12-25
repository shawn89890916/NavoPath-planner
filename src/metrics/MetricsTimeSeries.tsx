import { SegmentedControl } from "../components/SegmentedControl";
import { UiCalendarDaysIcon, UiTableIcon, UiTrendingUpIcon } from "../components/UiIcons";
import { useEffect,useMemo,useRef,useState } from "react";
import type { Language,PlannerData } from "../types";
import type { TimeAllocationMetrics } from "./timeAllocation";
import { buildInsights, metricDay } from "./insightFacts";
import { isMeasuredTimeSource } from "./reviewMetrics";
import type { MetricsQuery,TimeChart,TimeGrain } from "./savedViews";
import { timeBuckets,overlapMinutes,type TimeBucket } from "./timeSeries";
import { exactMinutesTitle, formatMetricMinutes } from "./formatDuration";
type Props={data:PlannerData;allocation:TimeAllocationMetrics;result:ReturnType<typeof buildInsights>;dayStartMinutes:number;weekStartsOn?:0|1;lang:Language;query:MetricsQuery;chart:TimeChart;grain:TimeGrain;setChart:(v:TimeChart)=>void;setGrain:(v:TimeGrain)=>void};
export function buildTimeSeriesCsv(legacy:TimeBucket[], measured:TimeBucket[], zone:string, dayStartMinutes:number, grain:TimeGrain){
  const quote=(x:string)=>'"'+x.replaceAll('"','""')+'"';
  const byDate = new Map(measured.map(row=>[row.date,row]));
  return ["Period,Start UTC,End UTC,Timezone,Day start minutes,Grain,Scheduled minutes,Completed scheduled minutes,Tracked minutes,Has records,Measured minutes",...legacy.map(d=>{
    const actual=byDate.get(d.date);
    return [d.date,d.start.toISOString(),d.end.toISOString(),quote(zone),dayStartMinutes,grain,d.scheduled.toFixed(2),d.completed.toFixed(2),d.trackedSessions?d.tracked.toFixed(2):"",d.hasRecords,actual?.trackedSessions?actual.tracked.toFixed(2):""].join(",");
  })].join("\r\n");
}
export default function MetricsTimeSeries(p:Props){
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const minutes = (m: number) => formatMetricMinutes(m, p.lang);
  const exact = (m: number) => exactMinutesTitle(m, p.lang);
  const trendRef = useRef<HTMLDivElement>(null);
  const {data,allocation,dayStartMinutes,query:{projects,habit,completion}}=p;
  const r=useMemo(()=>buildInsights(data,allocation,{dayStartMinutes,projectIds:projects,habitMode:habit,completion,trackedSourceFilter:isMeasuredTimeSource}),[data,allocation,dayStartMinutes,projects,habit,completion]);
  const [selected,setSelected]=useState<string|null>(null);
  const grain=p.chart==="trend"?p.grain:"day",weekStart=p.weekStartsOn??1;
  const buckets=useMemo(()=>timeBuckets(r.days,p.allocation.range,grain,p.dayStartMinutes,weekStart),[r.days,p.allocation.range,grain,p.dayStartMinutes,weekStart]);
  const legacyBuckets=useMemo(()=>timeBuckets(p.result.days,allocation.range,grain,dayStartMinutes,weekStart),[p.result.days,allocation.range,grain,dayStartMinutes,weekStart]);
  const {rows}=buckets,active=rows.find(x=>x.date===selected);
  useEffect(()=>setSelected(null),[p.allocation.range,grain,p.chart]);
  const todayKey = useMemo(() => {
    const today = metricDay(new Date(), p.dayStartMinutes);
    return grain === "month" ? today.slice(0, 7) : today;
  }, [grain, p.dayStartMinutes]);
  const scrollToToday = () => {
    const el = trendRef.current;
    if (!el) return;
    const match = el.querySelector<HTMLButtonElement>(`[data-bucket-date="${todayKey}"]`);
    if (match) match.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    else el.scrollLeft = el.scrollWidth;
  };
  useEffect(() => {
    if (p.chart !== "trend") return;
    const el = trendRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [p.chart, grain, rows.length, p.allocation.range]);
  const max=Math.max(1,...rows.flatMap(d=>[d.scheduled,d.completed,d.tracked])),heatMax=Math.max(1,...rows.map(d=>d.completed));
  const toggle=(d:TimeBucket)=>setSelected(v=>v===d.date?null:d.date);
  const label=(d:TimeBucket)=>d.date+" · "+exact(d.scheduled)+" / "+exact(d.completed)+" / "+(d.trackedSessions?exact(d.tracked):"—");
  const taskNames=useMemo(()=>new Map(p.data.tasks.map(x=>[x.id,x.title])),[p.data.tasks]);
  const details=useMemo(()=>{if(!active)return {scheduled:[],tracked:[]};return {
    scheduled:p.allocation.taskEntries.flatMap(e=>{const m=overlapMinutes(e.scheduledStart,e.scheduledEnd,active.start,active.end);return m>0?[{...e,minutes:m}]:[];}),
    tracked:p.result.trackedEntries.flatMap(e=>{const m=overlapMinutes(e.start,e.end,active.start,active.end);const span=(e.end.getTime()-e.start.getTime())/60000;return m>0&&span>0?[{...e,minutes:e.minutes*m/span}]:[];})
  };},[active,p.allocation.taskEntries,p.result.trackedEntries]);
  function exportCsv(){
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const text=buildTimeSeriesCsv(legacyBuckets.rows,rows,zone,p.dayStartMinutes,grain);
    const url=URL.createObjectURL(new Blob([text],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="navopath-metrics.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const weekdays=p.lang==="zh"?["日","一","二","三","四","五","六"]:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const pad=rows.length?(new Date(rows[0].date+"T12:00:00").getDay()-weekStart+7)%7:0;
  const hourOrder = weekStart === 0 ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  return <>
    <div className="df-metric-insight-stats">{[
      [t("排程时长","Scheduled"), minutes(r.scheduled), exact(r.scheduled)],
      [t("已完成排程","Completed scheduled"), minutes(r.completed), exact(r.completed)],
      [t("实际计时","Measured time"), r.trackedSessions?minutes(r.tracked):"—", r.trackedSessions?exact(r.tracked):undefined],
    ].map(([k,v,tip])=><div key={k}><span>{k}</span><strong title={tip}>{v}</strong></div>)}</div>
    <h3>{t("时间趋势","Time trend")}</h3>
    <div className="df-metric-insight-actions"><SegmentedControl label={t("图表类型","Chart type")} value={p.chart} items={(['trend','heatmap','table'] as const).map(value=>({value,label:value==="trend"?t("趋势","Trend"):value==="heatmap"?t("完成排程热力图","Completed schedule heatmap"):t("数据表","Table"),icon:value==="trend"?<UiTrendingUpIcon size={14}/>:value==="heatmap"?<UiCalendarDaysIcon size={14}/>:<UiTableIcon size={14}/>}))} onChange={p.setChart} />{p.chart==="trend"&&rows.length>0&&<button type="button" className="df-metrics-text-action" onClick={scrollToToday}>{t("跳到今天","Jump to today")}</button>}<button type="button" className="df-metrics-text-action" onClick={exportCsv} disabled={!rows.length}>{t("导出当前图表 CSV","Export chart CSV")}</button></div>

    {p.chart==="trend"&&<SegmentedControl label={t("时间粒度","Time grouping")} value={p.grain} items={(['day','week','month'] as const).map(value=>({value,label:value==="day"?t("日","Day"):value==="week"?t("周","Week"):t("月","Month")}))} onChange={p.setGrain} />}
    {p.chart==="trend"&&<ul className="df-metric-chart-key" aria-label={t("图例","Legend")}>{[t("排程","Scheduled"),t("已完成排程","Completed schedule"),t("实际计时","Measured time")].map((label,i)=><li key={label}><i data-series={i} aria-hidden="true"/>{label}</li>)}</ul>}
    {buckets.truncated&&<p>{t("仅显示最近 366 个连续时间区间，汇总仍涵盖完整筛选范围。","Showing the latest 366 consecutive buckets; totals still cover the full range.")}</p>}
    {p.chart==="trend"?<div ref={trendRef} className="df-metric-insight-trend">{rows.map(d=><button type="button" key={d.date} data-bucket-date={d.date} aria-pressed={selected===d.date} onClick={()=>toggle(d)} title={label(d)} aria-label={label(d)}><span>{grain==="month"?d.date:d.date.slice(5)}</span><span className="df-metric-insight-bars">{[d.scheduled,d.completed,d.trackedSessions?d.tracked:null].map((v,i)=><i key={i} data-missing={v===null||undefined} style={{height:v===null?"0":(v/max*100)+"%"}}/>)}</span></button>)}</div>:p.chart==="heatmap"?<div className="df-metric-insight-heatmap df-metric-calendar-grid" aria-label={t("完成排程热力图","Completed schedule heatmap")}>{Array.from({length:7},(_,i)=><span key={"day"+i}>{weekdays[(i+weekStart)%7]}</span>)}{Array.from({length:pad},(_,i)=><span aria-hidden="true" key={"pad"+i}/>)}{rows.map(d=><button type="button" key={d.date} aria-pressed={selected===d.date} onClick={()=>toggle(d)} style={{backgroundColor:d.hasRecords?"color-mix(in srgb, var(--accent-active) "+Math.round(d.completed/heatMax*85)+"%, var(--paper-rule))":"transparent"}} title={label(d)} aria-label={label(d)}>{d.date.slice(5)}</button>)}</div>:<div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("日期","Date")}</th><th>{t("排程","Scheduled")}</th><th>{t("完成排程","Completed schedule")}</th><th>{t("实际计时","Measured time")}</th></tr></thead><tbody>{rows.map(d=><tr key={d.date}><td><button type="button" className="df-metrics-text-action" aria-pressed={selected===d.date} onClick={()=>toggle(d)}>{d.date}</button></td><td title={exact(d.scheduled)}>{minutes(d.scheduled)}</td><td title={exact(d.completed)}>{minutes(d.completed)}</td><td title={d.trackedSessions?exact(d.tracked):undefined}>{d.trackedSessions?minutes(d.tracked):"—"}</td></tr>)}</tbody></table></div>}
    {active&&<><h3>{active.date} · {t("明细","Details")}</h3><p>{label(active)}</p><div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("任务","Task")}</th><th>{t("记录类型","Record")}</th><th>{t("时长","Duration")}</th></tr></thead><tbody>{details.scheduled.slice(0,200).map((e,i)=><tr key={e.recordId+":"+i}><td>{e.title}</td><td>{e.isEstimatedAllDay?t("全天估时","All-day estimate"):e.isProjectedRecurrence?t("重复预测","Recurring projection"):e.completed?t("完成排程","Completed schedule"):t("排程","Schedule")}</td><td title={exact(e.minutes)}>{minutes(e.minutes)}</td></tr>)}{details.tracked.slice(0,200).map(e=><tr key={"tracked:"+e.id}><td>{taskNames.get(e.taskId)||t("已删除任务","Deleted task")}</td><td>{isMeasuredTimeSource(e.source)?t("实际计时","Measured time"):t("外部记录","Imported time")} · {e.source}</td><td title={exact(e.minutes)}>{minutes(e.minutes)}</td></tr>)}</tbody></table></div>{details.scheduled.length+details.tracked.length===0&&<p>{t("该区间没有记录。","No records in this interval.")}</p>}{(details.scheduled.length>200||details.tracked.length>200)&&<p>{t("各类型最多显示前 200 条记录。","Showing up to 200 records of each type.")}</p>}</>}
    <details className="df-metric-fold"><summary>{t("星期 × 时段：已完成排程","Weekday × hour: completed schedules")}</summary><div className="df-metric-hour-grid" role="table" aria-label={t("星期与时段的完成排程热力图","Completed schedule heatmap by weekday and hour")}>{hourOrder.map((i)=><div key={i} role="row"><span role="rowheader">{weekdays[(i+1)%7]}</span>{r.completedHours[i].map((m,h)=><span role="cell" key={h} title={h+":00 · "+exact(m)} aria-label={h+":00 "+exact(m)} style={{backgroundColor:"color-mix(in srgb, var(--accent-active) "+Math.round(m/Math.max(1,...r.completedHours.flat())*85)+"%, var(--paper-rule))"}}/>)}</div>)}</div>
    </details>
    <details className="df-metric-fold"><summary>{t("计时明细","Time breakdown")}</summary>
    <p>{t("时间轴占用","Occupied timeline")}: {minutes(r.occupied)} · {t("计时覆盖","Linked coverage")}: {r.measurementCoverage===null?"—":Math.round(r.measurementCoverage)+"%"}</p>
    {(r.allDayEstimated>0||r.projectedScheduled>0)&&<p>{t("排程中含全天估时","Includes all-day estimates")}: {minutes(r.allDayEstimated)} · {t("重复任务预测","Recurring projections")}: {minutes(r.projectedScheduled)}。{t("全天估时不计入定时占用或小时热力图。","All-day estimates are excluded from timed occupancy and hourly heatmaps.")}</p>}
    <p>{t("计时关联覆盖","Linked measurement coverage")}: {r.measuredExecutionCount}/{r.measurementEligibleCount} {t("条已存在的排程，排除预测实例。","existing executions, excluding projections.")}</p>
    {r.trackedSessions>0&&<p>{t("实际计时：秒表 / 手动 / 空闲调整","Measured time: timer / manual / idle-adjusted")}: {[r.trackedBySource.timer,r.trackedBySource.manual,r.trackedBySource.idle_adjusted].map(minutes).join(" / ")}</p>}
    {p.result.trackedEntries.some(entry=>entry.source==="external")&&<p>{t("外部记录（不计入实际计时）","Imported time (not included in measured time)")}: {minutes(p.result.trackedBySource.external)}</p>}
    </details>
  </>;
}
