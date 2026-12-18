import { SegmentedControl } from "../components/SegmentedControl";
import {useMemo,useState} from "react";
import type {Language,PlannerData} from "../types";
import {buildMetricSchedule,type MetricDateRange} from "./timeAllocation";
import {buildExecutionCounts} from "./insightFacts";
import type {ObservedPlanHistory} from "./historyAnalysis";
import {comparePlanBaseline,type PlanBaseline} from "./planBaseline";
import {accuracySummary} from "./reviewMetrics";
import type {MetricsQuery} from "./savedViews";
type Props={scope?:string;data:PlannerData;range:MetricDateRange;dayStartMinutes:number;lang:Language;query:MetricsQuery;historyState:"ready"|"error"|"loading";plans:PlanBaseline[];observed:ObservedPlanHistory|null;onRetry:()=>void};
const minutes=(n:number)=>(Math.round(n/6)/10).toFixed(1)+" h";
const percent=(n:number|null)=>n===null?"—":Math.round(n)+"%";
export default function MetricsExecution(p:Props){
  const {data,range,dayStartMinutes,historyState,plans,observed,query}=p;
  const {projects,habit,completion}=query;
  const allocation=useMemo(()=>buildMetricSchedule({data,range,rangeOverride:range,dayStartMinutes,
    habitMode:habit,completion,projectIds:projects}),[data,range,dayStartMinutes,habit,completion,projects]);
  const result=useMemo(()=>buildExecutionCounts(data,allocation,{dayStartMinutes,habitMode:habit,completion,projectIds:projects}),
    [data,allocation,dayStartMinutes,habit,completion,projects]);
  const start=range.start.getTime(),end=range.end.getTime();
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const stat=(label:string,value:string)=><div><span>{label}</span><strong>{value}</strong></div>;
  const action=(label:string,fn:()=>void,disabled=false)=><button type="button" className="df-metrics-text-action" disabled={disabled} onClick={fn}>{label}</button>;
  const [detailPage,setDetailPage]=useState(0),[scatterReference,setScatterReference]=useState<"initial"|"final">("initial");
  const comparisons=historyState==="ready"?observed?.comparisons||[]:[];
  const accuracy=useMemo(()=>accuracySummary(comparisons),[comparisons]);
  const comparisonScale=useMemo(()=>comparisons.reduce((max,x)=>Math.max(max,x.initial,x.final,x.tracked),1),[comparisons]);
  const scatter=useMemo(()=>comparisons.length<=500?comparisons:Array.from({length:500},(_,i)=>comparisons[Math.floor(i*comparisons.length/500)]),[comparisons]);
  const page=Math.min(detailPage,Math.max(0,Math.ceil(comparisons.length/50)-1));
  const detailRows=comparisons.slice(page*50,page*50+50);
  const taskTitles=useMemo(()=>{
    const needed=new Set(detailRows.map(x=>x.taskId));
    const map=new Map<string,string>();
    if(!needed.size)return map;
    for(const x of p.data.tasks){if(needed.has(x.id)){map.set(x.id,x.title);if(map.size===needed.size)break;}}
    return map;
  },[p.data.tasks,detailRows]);
  return <><div className="df-metric-insight-stats">{stat(t("独立执行","Executions"),String(result.executionCount))}{stat(t("完成执行","Completed"),String(result.statuses.completed))}{stat(t("完成比例","Completed share"),result.executionCount?percent(result.statuses.completed/result.executionCount*100):"—")}</div>
        {([["scheduled",t("已安排","Scheduled")],["completed",t("完成","Completed")],["returned_unfinished",t("返回规划","Returned")],["skipped",t("跳过","Skipped")]] as const).map(([id,label])=><div className="df-metric-insight-row" key={id}><span>{label}</span><progress max={Math.max(1,result.executionCount)} value={result.statuses[id]||0}/><strong>{result.statuses[id]||0}</strong></div>)}
        {result.statuses.cancelled>0&&<p>{t("已取消（不计入完成率）","Cancelled (excluded from completion rate)")}: {result.statuses.cancelled}</p>}
      <details className="df-metric-fold"><summary>{t("每天的计划快照","Daily plan snapshots")}</summary>
      <p>{t("每天取首次记录的计划，按实际记录时间对比。","Plans are compared from the first snapshot recorded each day.")}</p>
      {historyState==="ready"&&plans.length?<div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("日期 / 捕获时间","Date / captured")}</th><th>{t("首次观察","First observed")}</th><th>{t("当前计划","Current plan")}</th><th>{t("后来新增","Added later")}</th><th>{t("同日保留","Retained same day")}</th><th>{t("进入筛选范围","Entered scope")}</th><th>{t("离开当前范围","Absent from current scope")}</th><th>{t("原待办已完成","Initially pending, now done")}</th></tr></thead><tbody>{plans.map(plan=>{const compatible=plan.dayStartMinutes===dayStartMinutes&&plan.timezone===Intl.DateTimeFormat().resolvedOptions().timeZone&&Date.parse(plan.dayStartAt)>=start&&Date.parse(plan.dayEndAt)<=end;const d=compatible?comparePlanBaseline(plan,allocation.taskEntries,p.query):null;return <tr key={plan.id}><td title={plan.timezone}>{plan.date} · {new Date(plan.capturedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</td>{d?<><td>{minutes(d.baselineMinutes)}</td><td>{minutes(d.currentMinutes)}</td><td>{minutes(d.addedMinutes)}</td><td>{minutes(d.retainedMinutes)}</td><td>{minutes(d.enteredScopeMinutes)}</td><td>{d.absentExecutions}/{d.baselineExecutions}</td><td>{d.pendingExecutions===null||!d.pendingExecutions?"—":d.completedPending+"/"+d.pendingExecutions}</td></>:<td colSpan={7}>{t("日界线、时区或日期范围不一致，无法直接对比","Incompatible day boundary, timezone or date range")}</td>}</tr>;})}</tbody></table></div>:<p>{t("暂无已捕获快照","No captured snapshots")}</p>}
      {historyState==="ready"&&plans.length>0&&<p>{t("同日保留为原记录在当前筛选范围内的排程时长；离开范围可能是改期、删除或归属变化，并不等同取消。原待办已完成仅统计新格式快照中明确存在、当时未完成的真实执行，需选择全部完成状态；旧快照、预测实例及零分母显示 —。","Retained means current scheduled time of original records in scope. Absence can reflect moving, deletion or attribution changes, not necessarily cancellation. Initially pending completion uses explicitly existing, pending executions from new snapshots with all statuses selected; old snapshots, projections and zero denominators are unknown.")}</p>}
      {historyState==="ready"&&plans.length===366&&<p>{t("最多显示最近 366 个每日快照。","Showing up to the latest 366 daily snapshots.")}</p>}
      </details>
      <h3>{t("已观察到的计划变更","Observed plan changes")}</h3>{historyState==="error"&&action(t("重试读取","Retry read"),p.onRetry)}
      {(!p.scope||historyState!=="ready"||!observed?.eventCount)?<p>{historyState==="loading"&&p.scope?t("读取历史中…","Loading history…"):historyState==="error"?t("历史读取失败，请重试。","History could not be read; retry."):t("暂无可验证的本机历史，请在历史视图启用详细记录。","No verified local history; enable detailed recording in History.")}</p>:<>
        <div className="df-metric-insight-stats">{stat(t("改期次数","Observed moves"),String(observed!.moveCount))}{stat(t("时长调整次数","Observed resizes"),String(observed!.resizeCount))}{stat(t("被移除的执行","Removed executions"),String(observed!.removed))}</div>
        <details className="df-metric-fold"><summary>{t("变更明细","Change details")}</summary><p>{t("按所选范围内全部已记录事件统计，排除撤销和远端或同步观察；未记录时段不补造。","All recorded events in the selected range, excluding undo and remote or sync observations; unrecorded periods are not reconstructed.")}</p>
        <p>{t("排除存在不确定来源的执行后，发生过改期","With uncertain executions excluded, observed moves")}: {observed!.eligibleMoved}/{observed!.eligibleObserved} · {t("发生过时长调整","Observed resizes")}: {observed!.eligibleResized}/{observed!.eligibleObserved}。{t("分母仅为范围内有观察事件的执行，非全部计划。历史事件按发生时项目筛选，不应用当前习惯及完成状态筛选。","Denominator is executions with observed events in range, not all plans. Historical events use event-time project filters, not current habit/completion filters.")}</p>
        </details>
        <details className="df-metric-fold"><summary>{t("首次与末次观察排程","First vs last observed schedule")}</summary>
        {observed!.completedPlanSamples?<div className="df-metric-insight-stats">{stat(t("可比完成执行","Comparable completed executions"),String(observed!.completedPlanSamples))}{stat(t("延长 / 缩短 / 不变","Longer / shorter / unchanged"),[observed!.planLengthened,observed!.planShortened,observed!.planUnchanged].join(" / "))}{stat(t("平均排程变化","Mean duration change"),Math.round(observed!.planChangeMinutes/observed!.completedPlanSamples)+" min")}</div>:<p>{t("暂无创建与完成均有明确观察证据的执行。","No executions with observed creation and completion evidence.")}</p>}
        <p>{t("末次观察为所选历史范围内最后记录的完成状态排程，并非未观测的最终安排；不需要有计时才能比较首次与末次时长。","Last observed is the last recorded completed schedule within the history window, not an unobserved final plan; tracking is not required for duration changes.")}</p>
        </details>
        <details className="df-metric-fold"><summary>{t("排程与实际计时对比","Scheduled vs measured time")}</summary>
        {accuracy.schedule.count>0&&<div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("对比基准","Reference")}</th><th>{t("样本","Samples")}</th><th>{t("平均偏差","Mean bias")}</th><th>{t("平均绝对误差","Mean absolute error")}</th></tr></thead><tbody>{([[t("首次排程","First schedule"),accuracy.schedule],[t("末次观察排程","Last observed schedule"),accuracy.final],[t("任务估时","Task estimate"),accuracy.estimate]] as const).map(([label,a])=><tr key={label}><td>{label}</td><td>{a.count}</td><td>{a.bias===null?"—":(a.bias>0?"+":"")+Math.round(a.bias)+" min"}</td><td>{a.mae===null?"—":Math.round(a.mae)+" min"}</td></tr>)}</tbody></table><p>{t("偏差 = 实际 − 基准。任务估时只对当前仅有一条独立排程且有完整观察证据的任务计算；排除撤销和远端不确定变化。","Bias = tracked − reference. Task estimates require one current execution and observed evidence; undo and uncertain remote changes are excluded.")}</p></div>}
        {comparisons.length?<><SegmentedControl label={t("计划基准","Plan reference")} value={scatterReference} items={(["initial","final"] as const).map(value=>({value,label:value==="initial"?t("首次排程","First schedule"):t("末次观察排程","Last observed schedule")}))} onChange={setScatterReference} /><p>{t("横轴：所选排程基准分钟；纵轴：已记录计时分钟。切换基准时保持同一坐标尺度与样本。","X: selected schedule reference minutes; Y: tracked minutes. Both references use identical scale and samples.")}</p><svg className="df-metric-insight-scatter" viewBox="0 0 300 220" role="img" aria-label={t("排程和计时时长散点图","Scheduled vs tracked time scatterplot")}><path d="M30 15V195H285" fill="none" stroke="currentColor" opacity=".45"/><path d="M30 195L285 15" fill="none" stroke="currentColor" strokeDasharray="4 4" opacity=".4"/>{scatter.map(x=><circle key={JSON.stringify([x.taskId,x.recordId])} cx={30+255*x[scatterReference]/comparisonScale} cy={195-180*x.tracked/comparisonScale} r="4" fill="var(--accent-active)"><title>{x[scatterReference]+" / "+x.tracked}</title></circle>)}</svg>
        <div className="df-metric-insight-table" tabIndex={0} role="region" aria-label={t("统计数据表","Statistics table")}><table><thead><tr><th>{t("任务","Task")}</th><th>{t("首次排程","First plan")}</th><th>{t("末次观察","Last observed")}</th><th>{t("原估时","Estimate")}</th><th>{t("计时","Tracked")}</th></tr></thead><tbody>{detailRows.map(x=><tr key={JSON.stringify([x.taskId,x.recordId])}><td>{taskTitles.get(x.taskId)||x.taskId}</td><td>{minutes(x.initial)}</td><td>{minutes(x.final)}</td><td>{x.estimate===null?"—":minutes(x.estimate)}</td><td>{minutes(x.tracked)}</td></tr>)}</tbody></table></div><p>{t("完整统计样本","Total comparison samples")}: {comparisons.length}{comparisons.length>500&&" · "+t("散点图抽样显示 500 个点","Scatter displays 500 sampled points")}</p><div className="df-metric-insight-actions">{action(t("上一页","Previous"),()=>setDetailPage(Math.max(0,page-1)),page===0)}<span>{page+1} / {Math.max(1,Math.ceil(comparisons.length/50))}</span>{action(t("下一页","Next"),()=>setDetailPage(page+1),(page+1)*50>=comparisons.length)}</div></>:<p>{t("尚无同时具备首次排程、完成与关联计时的记录。","No comparable observed records yet.")}</p>}
        </details>
      </>}</>;
}
