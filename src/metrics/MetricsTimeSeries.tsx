import { SegmentedControl } from "../components/SegmentedControl";
import { UiCalendarDaysIcon, UiTableIcon, UiTrendingUpIcon } from "../components/UiIcons";
import { useEffect,useMemo,useRef,useState,type CSSProperties } from "react";
import type { Language,PlannerData } from "../types";
import type { TimeAllocationMetrics } from "./timeAllocation";
import { buildInsights, metricDay } from "./insightFacts";
import { isMeasuredTimeSource } from "./reviewMetrics";
import type { MetricsQuery,TimeChart,TimeGrain } from "./savedViews";
import { timeBuckets,overlapMinutes,type TimeBucket } from "./timeSeries";
import { exactMinutesTitle, formatMetricMinutes } from "./formatDuration";
import { buildContributionMatrix, buildHourHeatmapSummary, heatmapLevel, type HeatLevel, type HeatThresholds } from "./heatmapModel";
type Props={data:PlannerData;allocation:TimeAllocationMetrics;result:ReturnType<typeof buildInsights>;dayStartMinutes:number;weekStartsOn?:0|1;lang:Language;query:MetricsQuery;chart:TimeChart;grain:TimeGrain;setChart:(v:TimeChart)=>void;setGrain:(v:TimeGrain)=>void};
type TipState={x:number;y:number;below:boolean;title:string;detail:string};
const MONTHS_EN=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const LEVELS: readonly HeatLevel[] = [0,1,2,3,4];
const HOUR_TICKS = new Set([0,3,6,9,12,15,18,21]);
const pad2=(n:number)=>String(n).padStart(2,"0");
function placeTip(card:HTMLElement|null,el:HTMLElement,title:string,detail:string):TipState|null{
  if(!card)return null;
  const cr=card.getBoundingClientRect(),er=el.getBoundingClientRect();
  const maxX=Math.max(96,cr.width-96);
  const x=Math.min(maxX,Math.max(96,er.left-cr.left+er.width/2));
  const top=er.top-cr.top;
  return {x,y:top<58?er.bottom-cr.top:top,below:top<58,title,detail};
}
function HeatLegend({thresholds,lang,minutes}:{thresholds:HeatThresholds;lang:Language;minutes:(m:number)=>string}){
  const range=(lvl:HeatLevel)=>{
    if(lvl===0||thresholds[3]<=0)return "0";
    if(lvl===1)return "≤ "+minutes(thresholds[0]);
    if(lvl===2)return minutes(thresholds[0])+" – "+minutes(thresholds[1]);
    if(lvl===3)return minutes(thresholds[1])+" – "+minutes(thresholds[2]);
    return "> "+minutes(thresholds[2]);
  };
  return <div className="df-heat-legend"><span>{lang==="zh"?"少":"Less"}</span>{LEVELS.map(lvl=><i key={lvl} className="df-heat-swatch" data-level={lvl} title={range(lvl)} aria-hidden="true"/>)}<span>{lang==="zh"?"多":"More"}</span></div>;
}
function HeatTip({tip}:{tip:TipState|null}){
  if(!tip)return null;
  return <div className="df-heat-tooltip" role="presentation" data-below={tip.below||undefined} style={{left:tip.x,top:tip.y}}><strong>{tip.title}</strong><span>{tip.detail}</span></div>;
}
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
  const heatScrollRef = useRef<HTMLDivElement>(null);
  const heatCardRef = useRef<HTMLDivElement>(null);
  const hourCardRef = useRef<HTMLDivElement>(null);
  const {data,allocation,dayStartMinutes,query:{projects,habit,completion}}=p;
  const r=useMemo(()=>buildInsights(data,allocation,{dayStartMinutes,projectIds:projects,habitMode:habit,completion,trackedSourceFilter:isMeasuredTimeSource}),[data,allocation,dayStartMinutes,projects,habit,completion]);
  const [selected,setSelected]=useState<string|null>(null);
  const [heatTip,setHeatTip]=useState<TipState|null>(null);
  const [hourTip,setHourTip]=useState<TipState|null>(null);
  const grain=p.chart==="trend"?p.grain:"day",weekStart=p.weekStartsOn??1;
  const buckets=useMemo(()=>timeBuckets(r.days,p.allocation.range,grain,p.dayStartMinutes,weekStart),[r.days,p.allocation.range,grain,p.dayStartMinutes,weekStart]);
  const legacyBuckets=useMemo(()=>timeBuckets(p.result.days,allocation.range,grain,dayStartMinutes,weekStart),[p.result.days,allocation.range,grain,dayStartMinutes,weekStart]);
  const {rows}=buckets,active=rows.find(x=>x.date===selected);
  const contribution=useMemo(()=>buildContributionMatrix(rows,weekStart),[rows,weekStart]);
  const hourSummary=useMemo(()=>buildHourHeatmapSummary(r.completedHours),[r.completedHours]);
  useEffect(()=>{setSelected(null);setHeatTip(null);},[p.allocation.range,grain,p.chart]);
  const todayKey = useMemo(() => {
    const today = metricDay(new Date(), p.dayStartMinutes);
    return grain === "month" ? today.slice(0, 7) : today;
  }, [grain, p.dayStartMinutes]);
  const scrollToToday = () => {
    const el = p.chart === "heatmap" ? heatScrollRef.current : trendRef.current;
    if (!el) return;
    const match = el.querySelector<HTMLButtonElement>(`[data-bucket-date="${todayKey}"]`);
    if (match) match.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    else el.scrollLeft = el.scrollWidth;
  };
  useEffect(() => {
    const el = p.chart === "heatmap" ? heatScrollRef.current : p.chart === "trend" ? trendRef.current : null;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [p.chart, grain, rows.length, p.allocation.range]);
  const max=Math.max(1,...rows.flatMap(d=>[d.scheduled,d.completed,d.tracked]));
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
  const hourOrder = weekStart === 0 ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  const dayDetail=(d:TimeBucket)=>t("完成排程","Completed")+" "+minutes(d.completed)+" · "+t("排程","Scheduled")+" "+minutes(d.scheduled)+(d.trackedSessions?" · "+t("计时","Measured")+" "+minutes(d.tracked):"");
  const dayTitle=(d:TimeBucket)=>d.date+" · "+weekdays[new Date(d.date+"T12:00:00").getDay()];
  const showHeatTip=(d:TimeBucket,el:HTMLElement)=>setHeatTip(placeTip(heatCardRef.current,el,dayTitle(d),dayDetail(d)));
  const showHourTip=(dayLabel:string,h:number,m:number,el:HTMLElement)=>setHourTip(placeTip(hourCardRef.current,el,dayLabel+" "+pad2(h)+":00–"+pad2(h+1)+":00",t("已完成排程","Completed")+" "+exact(m)));
  const monthGridStyle={gridTemplateColumns:`repeat(${contribution.weeks.length}, var(--df-heat-cell))`} as CSSProperties;
  return <>
    <div className="df-metric-insight-stats">{[
      [t("排程时长","Scheduled"), minutes(r.scheduled), exact(r.scheduled)],
      [t("已完成排程","Completed scheduled"), minutes(r.completed), exact(r.completed)],
      [t("实际计时","Measured time"), r.trackedSessions?minutes(r.tracked):"—", r.trackedSessions?exact(r.tracked):undefined],
    ].map(([k,v,tip])=><div key={k}><span>{k}</span><strong title={tip}>{v}</strong></div>)}</div>
    <h3>{t("时间趋势","Time trend")}</h3>
    <div className="df-metric-insight-actions"><SegmentedControl label={t("图表类型","Chart type")} value={p.chart} items={(['trend','heatmap','table'] as const).map(value=>({value,label:value==="trend"?t("趋势","Trend"):value==="heatmap"?t("完成排程热力图","Completed schedule heatmap"):t("数据表","Table"),icon:value==="trend"?<UiTrendingUpIcon size={14}/>:value==="heatmap"?<UiCalendarDaysIcon size={14}/>:<UiTableIcon size={14}/>}))} onChange={p.setChart} />{(p.chart==="trend"||p.chart==="heatmap")&&rows.length>0&&<button type="button" className="df-metrics-text-action" onClick={scrollToToday}>{t("跳到今天","Jump to today")}</button>}<button type="button" className="df-metrics-text-action" onClick={exportCsv} disabled={!rows.length}>{t("导出当前图表 CSV","Export chart CSV")}</button></div>

    {p.chart==="trend"&&<SegmentedControl label={t("时间粒度","Time grouping")} value={p.grain} items={(['day','week','month'] as const).map(value=>({value,label:value==="day"?t("日","Day"):value==="week"?t("周","Week"):t("月","Month")}))} onChange={p.setGrain} />}
    {p.chart==="trend"&&<ul className="df-metric-chart-key" aria-label={t("图例","Legend")}>{[t("排程","Scheduled"),t("已完成排程","Completed schedule"),t("实际计时","Measured time")].map((label,i)=><li key={label}><i data-series={i} aria-hidden="true"/>{label}</li>)}</ul>}
    {buckets.truncated&&<p>{t("仅显示最近 366 个连续时间区间，汇总仍涵盖完整筛选范围。","Showing the latest 366 consecutive buckets; totals still cover the full range.")}</p>}
    {p.chart==="trend"?<div ref={trendRef} className="df-metric-insight-trend">{rows.map(d=><button type="button" key={d.date} data-bucket-date={d.date} aria-pressed={selected===d.date} onClick={()=>toggle(d)} title={label(d)} aria-label={label(d)}><span>{grain==="month"?d.date:d.date.slice(5)}</span><span className="df-metric-insight-bars">{[d.scheduled,d.completed,d.trackedSessions?d.tracked:null].map((v,i)=><i key={i} data-missing={v===null||undefined} style={{height:v===null?"0":(v/max*100)+"%"}}/>)}</span></button>)}</div>:p.chart==="heatmap"?<div ref={heatCardRef} className="df-heat-card" onMouseLeave={()=>setHeatTip(null)}>
      <div className="df-heat-head">
        <span className="df-heat-summary">{t("活跃","Active")} {contribution.activeDays}/{contribution.totalDays} {t("天","d")}{contribution.longestStreak>0&&` · ${t("最长连续","Best streak")} ${contribution.longestStreak} ${t("天","d")}`}{contribution.peakDay&&` · ${t("峰值","Peak")} ${minutes(contribution.peakDay.completed)}`}</span>
        {rows.length>0&&<span className="df-heat-range">{rows.length===1?rows[0].date:rows[0].date+" – "+rows[rows.length-1].date}</span>}
      </div>
      {!rows.length?<p className="df-heat-empty">{t("当前范围暂无日期数据。","No dates in this range.")}</p>:<div className="df-heat-body" data-density={contribution.density}>
        <div className="df-heat-weekdays" aria-hidden="true"><span/>{Array.from({length:7},(_,i)=>{const dow=(i+weekStart)%7;return <span key={i}>{dow===1||dow===3||dow===5?weekdays[dow]:""}</span>;})}</div>
        <div ref={heatScrollRef} className="df-heat-scroll" onScroll={()=>setHeatTip(null)}>
          <div className="df-heat-months" style={monthGridStyle} aria-hidden="true">{contribution.monthLabels.map(m=><span key={m.year+"-"+m.month+"-"+m.col} style={{gridColumnStart:m.col+1}}>{p.lang==="zh"?m.month+"月":MONTHS_EN[m.month-1]}</span>)}</div>
          <div className="df-heat-grid" role="group" aria-label={t("完成排程热力图","Completed schedule heatmap")} style={monthGridStyle}>{contribution.weeks.flatMap((col,ci)=>col.map((d,ri)=>d?<button key={d.date} type="button" className="df-heat-cell" data-level={heatmapLevel(d.completed,contribution.thresholds)} data-today={d.date===todayKey||undefined} data-bucket-date={d.date} aria-pressed={selected===d.date} aria-label={label(d)} onClick={()=>toggle(d)} onMouseEnter={e=>showHeatTip(d,e.currentTarget)} onFocus={e=>showHeatTip(d,e.currentTarget)} onBlur={()=>setHeatTip(null)}/>:<span key={"pad-"+ci+"-"+ri} className="df-heat-pad" aria-hidden="true"/>))}</div>
        </div>
      </div>}
      <div className="df-heat-foot"><span className="df-heat-readout">{heatTip?heatTip.title+" · "+heatTip.detail:active?dayTitle(active)+" · "+dayDetail(active):t("点击方格查看当日明细","Select a day for details")}</span><HeatLegend thresholds={contribution.thresholds} lang={p.lang} minutes={minutes}/></div>
      <HeatTip tip={heatTip}/>
    </div>:<div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("日期","Date")}</th><th>{t("排程","Scheduled")}</th><th>{t("完成排程","Completed schedule")}</th><th>{t("实际计时","Measured time")}</th></tr></thead><tbody>{rows.map(d=><tr key={d.date}><td><button type="button" className="df-metrics-text-action" aria-pressed={selected===d.date} onClick={()=>toggle(d)}>{d.date}</button></td><td title={exact(d.scheduled)}>{minutes(d.scheduled)}</td><td title={exact(d.completed)}>{minutes(d.completed)}</td><td title={d.trackedSessions?exact(d.tracked):undefined}>{d.trackedSessions?minutes(d.tracked):"—"}</td></tr>)}</tbody></table></div>}
    {active&&<><h3>{active.date} · {t("明细","Details")}</h3><p>{label(active)}</p><div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("任务","Task")}</th><th>{t("记录类型","Record")}</th><th>{t("时长","Duration")}</th></tr></thead><tbody>{details.scheduled.slice(0,200).map((e,i)=><tr key={e.recordId+":"+i}><td>{e.title}</td><td>{e.isEstimatedAllDay?t("全天估时","All-day estimate"):e.isProjectedRecurrence?t("重复预测","Recurring projection"):e.completed?t("完成排程","Completed schedule"):t("排程","Schedule")}</td><td title={exact(e.minutes)}>{minutes(e.minutes)}</td></tr>)}{details.tracked.slice(0,200).map(e=><tr key={"tracked:"+e.id}><td>{taskNames.get(e.taskId)||t("已删除任务","Deleted task")}</td><td>{isMeasuredTimeSource(e.source)?t("实际计时","Measured time"):t("外部记录","Imported time")} · {e.source}</td><td title={exact(e.minutes)}>{minutes(e.minutes)}</td></tr>)}</tbody></table></div>{details.scheduled.length+details.tracked.length===0&&<p>{t("该区间没有记录。","No records in this interval.")}</p>}{(details.scheduled.length>200||details.tracked.length>200)&&<p>{t("各类型最多显示前 200 条记录。","Showing up to 200 records of each type.")}</p>}</>}
    <details className="df-metric-fold"><summary>{t("星期 × 时段：已完成排程","Weekday × hour: completed schedules")}</summary><div ref={hourCardRef} className="df-heat-card df-heat-hour-card" onMouseLeave={()=>setHourTip(null)}>
      <div className="df-heat-head"><span className="df-heat-summary">{hourSummary.peak?t("高峰时段","Peak slot")+": "+weekdays[(hourSummary.peak.dayIndex+1)%7]+" "+pad2(hourSummary.peak.hour)+":00–"+pad2(hourSummary.peak.hour+1)+":00 · "+minutes(hourSummary.peak.minutes):t("当前范围暂无定时完成排程","No timed completed schedules in this range")}</span></div>
      <div className="df-metric-hour-grid" role="table" aria-label={t("星期与时段的完成排程热力图","Completed schedule heatmap by weekday and hour")}>
        <div className="df-metric-hour-axis" aria-hidden="true"><span/>{Array.from({length:24},(_,h)=><span key={h}>{HOUR_TICKS.has(h)?pad2(h):""}</span>)}</div>
        {hourOrder.map((i)=>{const dayLabel=weekdays[(i+1)%7];return <div key={i} role="row"><span role="rowheader">{dayLabel}</span>{r.completedHours[i].map((m,h)=><span role="cell" tabIndex={0} key={h} className="df-heat-hour-cell" data-level={heatmapLevel(m,hourSummary.thresholds)} aria-label={dayLabel+" "+pad2(h)+":00 "+exact(m)} onMouseEnter={e=>showHourTip(dayLabel,h,m,e.currentTarget)} onFocus={e=>showHourTip(dayLabel,h,m,e.currentTarget)} onBlur={()=>setHourTip(null)}/>)}</div>;})}
      </div>
      <div className="df-heat-foot"><span className="df-heat-readout">{hourTip?hourTip.title+" · "+hourTip.detail:t("按小时聚合已完成排程","Completed schedule by hour of day")}</span><HeatLegend thresholds={hourSummary.thresholds} lang={p.lang} minutes={minutes}/></div>
      <HeatTip tip={hourTip}/>
    </div></details>
    <details className="df-metric-fold"><summary>{t("计时明细","Time breakdown")}</summary>
    <p>{t("时间轴占用","Occupied timeline")}: {minutes(r.occupied)} · {t("计时覆盖","Linked coverage")}: {r.measurementCoverage===null?"—":Math.round(r.measurementCoverage)+"%"}</p>
    {(r.allDayEstimated>0||r.projectedScheduled>0)&&<p>{t("排程中含全天估时","Includes all-day estimates")}: {minutes(r.allDayEstimated)} · {t("重复任务预测","Recurring projections")}: {minutes(r.projectedScheduled)}。{t("全天估时不计入定时占用或小时热力图。","All-day estimates are excluded from timed occupancy and hourly heatmaps.")}</p>}
    <p>{t("计时关联覆盖","Linked measurement coverage")}: {r.measuredExecutionCount}/{r.measurementEligibleCount} {t("条已存在的排程，排除预测实例。","existing executions, excluding projections.")}</p>
    {r.trackedSessions>0&&<p>{t("实际计时：秒表 / 手动 / 空闲调整","Measured time: timer / manual / idle-adjusted")}: {[r.trackedBySource.timer,r.trackedBySource.manual,r.trackedBySource.idle_adjusted].map(minutes).join(" / ")}</p>}
    {p.result.trackedEntries.some(entry=>entry.source==="external")&&<p>{t("外部记录（不计入实际计时）","Imported time (not included in measured time)")}: {minutes(p.result.trackedBySource.external)}</p>}
    </details>
  </>;
}
