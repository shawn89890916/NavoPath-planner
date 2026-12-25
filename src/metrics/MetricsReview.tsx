import { useMemo } from "react";
import type { PlannerData,Language } from "../types";
import { buildTimeAllocationMetrics,type TimeAllocationMetrics } from "./timeAllocation";
import { buildInsights,type InsightOptions } from "./insightFacts";
import { compareRecordedTimeByProject, currentProjectProgress, isMeasuredTimeSource, matchedPeriods, type RecordedTimeChange } from "./reviewMetrics";
import type { MetricsQuery } from "./savedViews";
import { exactMinutesTitle, formatMetricDelta, formatMetricMinutes } from "./formatDuration";
type Props={data:PlannerData;allocation:TimeAllocationMetrics;result:ReturnType<typeof buildInsights>;query:MetricsQuery;dayStartMinutes:number;weekStartsOn?:0|1;engagementEnabled?:boolean;lang:Language;onApplyQuery:(q:MetricsQuery)=>void};
const ratio=(n:number|null)=>n===null?"—":n.toFixed(1)+"%";
type Bilingual = (zh: string, en: string) => string;
type TimeEvidence = ReturnType<typeof buildInsights>["trackedEntries"];
const sumTime = (rows: ReturnType<typeof buildInsights>["trackedEntries"], filter: (source:string)=>boolean) => {
  const matching = rows.filter(row => filter(row.source));
  return matching.length ? matching.reduce((sum,row)=>sum+row.minutes,0) : null;
};

function RecordedTimeProjects({comparison,data,t,lang,current,previous,stamp}:{
  comparison:RecordedTimeChange;data:PlannerData;t:Bilingual;lang:Language;
  current:TimeEvidence;previous:TimeEvidence;stamp:(date:Date)=>string;
}) {
  const duration=(m:number|null)=>m===null?"—":formatMetricMinutes(m,lang);
  const signedMinutes=(n:number)=>formatMetricDelta(n,lang);
  if (comparison.state!=="ready") {
    if (comparison.reason==="invalid-window") return null;
    const missing = comparison.missing;
    return <p>{missing?.length===2?t("两段都没有实际计时记录","No measured time in either period"):
      missing?.includes("current")?t("本期没有实际计时记录，不比较","No measured time this period; no comparison"):
        t("前期没有实际计时记录，不比较","No measured time in the previous period; no comparison")}</p>;
  }
  const max = Math.max(1,...comparison.projects.map(x=>x.current&&x.previous?Math.abs(x.deltaRecordedMinutes):0));
  const names = new Map(data.projects.map(project=>[project.id,project.title]));
  const tasks = new Map(data.tasks.map(task=>[task.id,task.title]));
  const records = {current:new Map(current.map(row=>[row.id,row])),previous:new Map(previous.map(row=>[row.id,row]))};
  const source = (side:"current"|"previous",recordIds:readonly string[]|undefined,label:string) => <div>
    <strong>{label}</strong> {recordIds?.length ? <ul>{recordIds.flatMap(id=>{
      const row=records[side].get(id);
      if(!row)return [];
      const origin=row.source==="timer"?t("秒表","Timer"):row.source==="manual"?t("手动计时","Manual entry"):t("空闲调整","Idle adjustment");
      return <li key={id}>{tasks.get(row.taskId)||t("已删除的任务","Deleted task")} · {stamp(row.start)} · {duration(row.minutes)} · {origin}</li>;
    })}</ul> : "—"}
  </div>;
  return <>
    <h4>{t("实际计时的项目变化","Measured time change by project")}</h4>
    <p>{t("已记录时长变化","Change in recorded time")}: {signedMinutes(comparison.deltaRecordedMinutes)}</p>
    {comparison.projects.some(project=>!project.current||!project.previous)&&
      <p>{t("单期有记录的项目计入各期总量，不单独计算差值。","Projects recorded in only one period contribute to period totals, but do not show individual changes.")}</p>}
    <div className="df-metric-insight-history">{comparison.projects.map(project=>{
      const name = names.get(project.projectId) ?? (project.projectId==="__unassigned__"?t("未归属","Unassigned"):t("已移除项目","Removed project"));
      const comparable = Boolean(project.current&&project.previous);
      return <details key={project.projectId}><summary>
        {name} · {duration(project.current?.minutes??null)} / {duration(project.previous?.minutes??null)}
        {comparable?" · "+signedMinutes(project.deltaRecordedMinutes):" · "+t("单期有记录","One period has records")}{" "}
        {comparable&&<meter min={0} max={max} value={Math.abs(project.deltaRecordedMinutes)} aria-hidden="true"/>}
      </summary>
        {source("current",project.current?.recordIds,t("本期计时记录","Current time records"))}
        {source("previous",project.previous?.recordIds,t("前期计时记录","Previous time records"))}
      </details>;
    })}</div>
  </>;
}
export default function MetricsReview(p:Props){
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const duration=(m:number|null)=>m===null?"—":formatMetricMinutes(m,p.lang);
  const exact=(m:number|null)=>m===null?undefined:exactMinutesTitle(m,p.lang);
  const comparison=useMemo(()=>{
    const windows=matchedPeriods(p.allocation.range,new Date());if(!windows)return null;
    const options:InsightOptions={dayStartMinutes:p.dayStartMinutes,projectIds:p.query.projects,habitMode:p.query.habit,completion:p.query.completion};
    const run=(range:typeof windows.current)=>buildInsights(p.data,buildTimeAllocationMetrics({data:p.data,range:{preset:"custom"},rangeOverride:range,dayStartMinutes:p.dayStartMinutes,weekStartsOn:p.weekStartsOn,groupBy:p.query.group,habitMode:p.query.habit,completion:p.query.completion,projectIds:p.query.projects}),options);
    const current=run(windows.current),previous=run(windows.previous);
    return {windows,current,previous,recorded:compareRecordedTimeByProject(windows,{current:current.trackedEntries,previous:previous.trackedEntries})};
  },[p.data,p.allocation.range,p.query,p.dayStartMinutes,p.weekStartsOn]);
  const progress=useMemo(()=>currentProjectProgress(p.data,p.query.projects,p.query.habit),[p.data,p.query.projects,p.query.habit]);
  const r=p.result;
  const share=(x:typeof r)=>x.executionCount?x.statuses.completed/x.executionCount*100:null;
  type Row={label:string;read:(x:typeof r)=>number|null;format:(v:number|null)=>string;unit:"min"|"pp"|"count"};
  const rows:Row[]=[
    {label:t("排程时长","Scheduled"),read:x=>x.scheduled,format:duration,unit:"min"},
    {label:t("完成排程时长","Completed scheduled"),read:x=>x.completed,format:duration,unit:"min"},
    {label:t("实际计时","Measured time"),read:x=>sumTime(x.trackedEntries,isMeasuredTimeSource),format:duration,unit:"min"},
    {label:t("时间轴占用","Occupied"),read:x=>x.occupied,format:duration,unit:"min"},
    {label:t("完成执行数","Completed executions"),read:x=>x.statuses.completed,format:v=>v===null?"—":String(v),unit:"count"},
    {label:t("完成执行比例","Execution completion share"),read:share,format:ratio,unit:"pp"},
    ...(p.engagementEnabled ? [{label:t("明确评分均值","Explicit rating mean"),read:x=>x.explicitEngagement,format:ratio,unit:"pp"},
    {label:t("明确评分覆盖","Rated time coverage"),read:x=>x.ratingCoverage,format:ratio,unit:"pp"}] satisfies Row[] : []),
  ];
  const externalMinutes=sumTime(r.trackedEntries,source=>source==="external");
  const stamp=(d:Date)=>d.toLocaleString(p.lang==="zh"?"zh-CN":"en",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
  return <>
    <h3>{t("所选范围概览","Selected range")}</h3>
    <div className="df-metric-insight-stats">{rows.slice(0,6).map(row=>{const v=row.read(r);return <div key={row.label}><span>{row.label}</span><strong title={row.unit==="min"?exact(v):undefined}>{row.format(v)}</strong></div>;})}</div>

    {externalMinutes!==null&&<p>{t("外部记录（不计入实际计时）","Imported time (not included in measured time)")}: {duration(externalMinutes)}</p>}
    {(r.allDayEstimated>0||r.projectedScheduled>0)&&<p>{t("其中全天估时","All-day estimates")}: {duration(r.allDayEstimated)} · {t("重复预测","Recurring projections")}: {duration(r.projectedScheduled)}。{t("全天估时不计入定时占用。","All-day estimates are excluded from timed occupancy.")}</p>}
    <details className="df-metric-fold"><summary>{t("与上期对比","Compare with previous period")}</summary>
    {!comparison?<p>{t("请选取有限且已开始的日期范围进行对比。","Choose a finite date range that has started.")}</p>:<>

      <p>{stamp(comparison.windows.current.start)} – {stamp(comparison.windows.current.end)} / {stamp(comparison.windows.previous.start)} – {stamp(comparison.windows.previous.end)}</p>
      <p>{comparison.windows.partial?t("当前周期尚未结束，双方只对比相同的已过去时长。","Current period is partial; both windows cover equal elapsed time."):t("对比前一段同等时长；跨夏令时按实际经过时间匹配。","Compared with the preceding equal-duration window; DST is matched by elapsed time.")}</p>
      <div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("指标","Metric")}</th><th>{t("本期","Current")}</th><th>{t("前期","Previous")}</th><th>{t("变化","Change")}</th></tr></thead><tbody>{rows.map(row=>{const a=row.read(comparison.current),b=row.read(comparison.previous),delta=a===null||b===null?null:a-b;return <tr key={row.label}><td>{row.label}</td><td title={row.unit==="min"?exact(a):undefined}>{row.format(a)}</td><td title={row.unit==="min"?exact(b):undefined}>{row.format(b)}</td><td>{delta===null?"—":row.unit==="min"?formatMetricDelta(delta,p.lang):(delta>0?"+":"")+(row.unit==="pp"?delta.toFixed(1)+" pp":Math.round(delta))}</td></tr>})}</tbody></table></div>
      <RecordedTimeProjects comparison={comparison.recorded} data={p.data} t={t} lang={p.lang} current={comparison.current.trackedEntries}
        previous={comparison.previous.trackedEntries} stamp={stamp}/>

    </>}
    </details><details className="df-metric-fold"><summary>{t("当前项目完成进度","Current project progress")}</summary>
    <p>{t("不受统计日期与完成状态筛选影响；估时进度仅使用有正数估时的任务。","Independent of date and completion filters; estimate-weighted progress uses only tasks with positive estimates.")}</p>
    {progress.length?<div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("项目","Project")}</th><th>{t("任务完成","Tasks done")}</th><th>{t("估时进度","Estimate-weighted")}</th><th>{t("估时覆盖","Estimate coverage")}</th></tr></thead><tbody>{progress.map(g=><tr key={g.id}><td><button type="button" className="df-metrics-text-action" onClick={()=>p.onApplyQuery({...p.query,projects:p.query.projects.length===1&&p.query.projects[0]===g.id?[]:[g.id]})}>{g.id==="__unassigned__"?t("未归属","Unassigned"):g.title}</button></td><td>{g.completed}/{g.total} · {ratio(g.completed/g.total*100)}</td><td>{ratio(g.estimated?g.estimatedCompleted/g.estimated*100:null)}</td><td>{g.estimateCount}/{g.total}</td></tr>)}</tbody></table></div>:<p>{t("暂无任务","No tasks")}</p>}
    </details>
  </>;
}
