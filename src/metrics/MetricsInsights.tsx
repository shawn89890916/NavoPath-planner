import { SegmentedControl } from "../components/SegmentedControl";
import { IconButton } from "../components/UiPrimitives";
import { UiChevronLeftIcon, UiChevronRightIcon, UiRotateCcwIcon } from "../components/UiIcons";
import React,{ useEffect, useId, useMemo, useState } from "react";
import type { PlannerData, Language } from "../types";
import type { ReadingLibrary } from "../reading/model";
const ReadingMetrics = React.lazy(() => import("../reading/ReadingMetrics"));
import { buildTimeAllocationMetrics, getMetricRange, resolveMetricAllocationRange, parseDayStartMinutes, type MetricHabitMode, type MetricCompletionFilter } from "./timeAllocation";
const MetricsAllocation=React.lazy(()=>import("./MetricsAllocation"));
import { buildInsights, metricDay } from "./insightFacts";
import { projectActivityFacts } from "./pluginActivityFacts";
import { PluginMetrics } from "./PluginMetrics";
import { analyticsError, analyticsPreference, clearAnalytics, readAnalyticsEvents, queryObservedPlanHistory, type AnalyticsPageCursor, recoverAnalytics, captureDailyPlan, readDailyPlans, setAnalyticsEnabled, subscribeAnalytics } from "./activityStore";
import type { AnalyticsEvent } from "./activityEvents";
import type { ObservedPlanHistory } from "./historyAnalysis";
const MetricsReview=React.lazy(()=>import("./MetricsReview"));
const MetricsTimeSeries=React.lazy(()=>import("./MetricsTimeSeries"));
const MetricsBreakdown=React.lazy(()=>import("./MetricsBreakdown"));
import type { PlanBaseline } from "./planBaseline";
const MetricsExecution=React.lazy(()=>import("./MetricsExecution"));
import { readRhythmPreference, readSavedViews, savedViewRoute, writeRhythmPreference, writeSavedViews, type SavedMetricsView, type MetricsQuery, type InsightView, type TimeChart } from "./savedViews";
import { buildWeeklyRhythm, type RhythmMode } from "./weeklyRhythm";
const WeeklyRhythmOverview = React.lazy(() => import("./WeeklyRhythmOverview"));
import "./MetricsInsights.css";

type View = InsightView;
type Props = { scope?:string; readingLibrary?: ReadingLibrary; data:PlannerData; referenceDate?:string; dayStartTime?:string; weekStartsOn?:0|1; engagementEnabled?:boolean; onEnableEngagement?:()=>void; projectIds:string[]; projectScoped?:boolean; habitMode:MetricHabitMode; completion:MetricCompletionFilter; lang:Language; query:MetricsQuery; onApplyQuery:(query:MetricsQuery)=>void };
function shiftCalendarDays(date: Date, days: number) {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
}
function downloadJson(events:unknown) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(events,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="navopath-activity.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function MetricsInsights(props:Props) {
  return <ScopedMetricsInsights key={props.scope??null} {...props}/>;
}
function ScopedMetricsInsights(props:Props) {
  const {data,query,referenceDate,weekStartsOn,engagementEnabled}=props;
  const dayStartMinutes=parseDayStartMinutes(props.dayStartTime);
  const p={...props,dayStartMinutes};
  const [view,setView]=useState<View>("overview");
  const [timeChart,setTimeChart]=useState<TimeChart>("trend");
  const [grain,setGrain]=useState<"day"|"week"|"month">("day");
  const [moreOverview,setMoreOverview]=useState(false);
  const [rhythmMode, setRhythmMode] = useState<RhythmMode | undefined>(() => p.scope ? readRhythmPreference(p.scope) : undefined);
  const [rhythmOffset, setRhythmOffset] = useState({anchor: 0, weeks: 0});
  const [savedViews,setSavedViews]=useState(()=>p.scope?readSavedViews(p.scope):[]);
  const [viewName,setViewName]=useState("");
  const [selectedSaved,setSelectedSaved]=useState("");
  const [saveViewError,setSaveViewError]=useState(false);
  const [events,setEvents]=useState<AnalyticsEvent[]>([]);
  const [plans,setPlans]=useState<PlanBaseline[]>([]);
  const [loaded,setLoaded]=useState<{key:string;state:"ready"|"error"}|null>(null);
  const [observed,setObserved]=useState<ObservedPlanHistory|null>(null);
  const [revision,setRevision]=useState(0);
  const [confirmClear,setConfirmClear]=useState(false);
  const [historySource,setHistorySource]=useState("");
  const [historyEntity,setHistoryEntity]=useState("");
  const historyLimit=50;
  const [historyPage,setHistoryPage]=useState<{key:string;trail:(AnalyticsPageCursor|null)[]}>({key:"",trail:[null]});
  const [error,setError]=useState(false);
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const preference=p.scope?analyticsPreference(p.scope):null;
  // Overview already aggregates the visible week. The selected range is only
  // needed by detailed views and the optional expanded overview report.
  const needsRangeFacts = view === "time" || view === "projects" || (view === "engagement" && engagementEnabled) || (view === "overview" && moreOverview);
  const allocation=useMemo(()=>needsRangeFacts?buildTimeAllocationMetrics({data,range:{preset:query.range,anchorDate:referenceDate,customStart:query.customStart,customEnd:query.customEnd},dayStartMinutes,weekStartsOn,engagementEnabled,groupBy:query.group,habitMode:query.habit,completion:query.completion,projectIds:query.projects}):null,[needsRangeFacts,data,query.range,query.customStart,query.customEnd,query.group,query.habit,query.completion,query.projects,referenceDate,dayStartMinutes,weekStartsOn,engagementEnabled]);
  const result=useMemo(()=>allocation?buildInsights(p.data,allocation,p):null,[p.data,allocation,p.dayStartMinutes,p.projectIds,p.habitMode,p.completion]);
  const rhythmWeekStart = weekStartsOn ?? 1;
  const rhythmPreset = query.range === "lastWeek" || query.range === "yesterday" || query.range === "custom" ? query.range : "thisWeek";
  const rhythmAnchor = getMetricRange({preset: rhythmPreset, anchorDate: referenceDate, customStart: query.customStart, customEnd: query.customEnd, dayStartMinutes, weekStartsOn: rhythmWeekStart}).start.getTime();
  const selectedWeekOffset = rhythmOffset.anchor === rhythmAnchor ? rhythmOffset.weeks : 0;
  const rhythm = useMemo(() => {
    if (view !== "overview") return null;
    const anchor = shiftCalendarDays(new Date(rhythmAnchor), selectedWeekOffset * 7);
    const range = buildTimeAllocationMetrics({
      data, range: {preset:"thisWeek", anchorDate:metricDay(anchor, dayStartMinutes)},
      dayStartMinutes, weekStartsOn:rhythmWeekStart, groupBy:"project", habitMode:query.habit,
      completion:query.completion, projectIds:query.projects, engagementEnabled:false,
    });
    const options = {dayStartMinutes, projectIds:query.projects, habitMode:query.habit, completion:query.completion};
    return buildWeeklyRhythm({
      data, allocation:range, trackedEntries:buildInsights(data, range, options).trackedEntries,
      dayStartMinutes, weekStartsOn:rhythmWeekStart, anchorDate:anchor,
      now:new Date(), projects:query.projects, habit:query.habit, completion:query.completion,
    });
  }, [view,data,dayStartMinutes,rhythmWeekStart,rhythmAnchor,selectedWeekOffset,query.habit,query.projects,query.completion]);
  const rhythmLabels = useMemo(() => view !== "overview" ? null : {
    projects:Object.fromEntries(data.projects.map(project => [project.id, project.title])),
    projectColors:Object.fromEntries(data.projects.flatMap(project =>
      typeof project.color==="string"&&/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(project.color) ? [[project.id, project.color]] : [])) as Record<string,string>,
    tasks:Object.fromEntries(data.tasks.map(task => [task.id, task.title])),
  }, [view,data.projects,data.tasks]);
  const pluginFacts=useMemo(()=>view==="overview"&&moreOverview&&allocation&&result?projectActivityFacts(allocation,result.trackedEntries,data,engagementEnabled):null,[view,moreOverview,allocation,result,data,engagementEnabled]);
  const needsHistoryRange=view==="execution"||view==="history";
  const allocationRange=useMemo(()=>needsHistoryRange?resolveMetricAllocationRange({
    data, range:{preset:query.range,anchorDate:referenceDate,customStart:query.customStart,customEnd:query.customEnd},
    dayStartMinutes,weekStartsOn,
  }):null,[needsHistoryRange,data,query.range,referenceDate,query.customStart,query.customEnd,dayStartMinutes,weekStartsOn]);
  const start=allocationRange?.start.getTime()??0,end=allocationRange?.end.getTime()??0;
  const historyStart=p.query.range==="all"?Date.parse("2000-01-01T00:00:00Z"):start,historyEnd=p.query.range==="all"?Date.parse("2100-01-01T00:00:00Z"):end;
  const pageKey=JSON.stringify([p.scope,historyStart,historyEnd,p.projectIds,historySource,historyEntity]);
  const trail=historyPage.key===pageKey?historyPage.trail:[null];
  const before=trail[trail.length-1]||undefined;
  const requestKey=JSON.stringify([view,pageKey,view==="history"?before:null,revision]);
  const historyState=loaded?.key===requestKey?loaded.state:"loading";
  useEffect(()=>p.scope?subscribeAnalytics(p.scope,()=>setRevision(n=>n+1)):undefined,[p.scope]);
  useEffect(()=>{
    if((view!=="history"&&view!=="execution")||!p.scope||!allocationRange)return;
    setLoaded(null);
    const controller=new AbortController(),scope=p.scope,evidenceRange=allocationRange;
    const range={start:new Date(historyStart),end:new Date(historyEnd)};
    async function load(){
      if(view==="history"){
        const rows=await readAnalyticsEvents(scope,range.start,range.end,historyLimit+1,p.projectIds,{source:historySource,entity:historyEntity},{before,signal:controller.signal});
        if(!controller.signal.aborted)setEvents(rows);
      }else{
        const [history, baselines] = await Promise.all([
          queryObservedPlanHistory(scope, range, p.data, evidenceRange, p.projectIds, controller.signal),
          readDailyPlans(scope, range.start, range.end),
        ]);
        if (!controller.signal.aborted) { setObserved(history); setPlans(baselines); }
      }
      if(!controller.signal.aborted)setLoaded({key:requestKey,state:"ready"});
    }
    void load().catch(()=>{if(!controller.signal.aborted){setEvents([]);setPlans([]);setObserved(null);setLoaded({key:requestKey,state:"error"});}});
    return()=>controller.abort();
  },[requestKey,p.data,allocationRange]);
  const tabsId = useId();
  const panelId = tabsId + "-panel";
  const tabs: [View,string][]=[["overview",t("概览","Overview")],["time",t("时间","Time")],["execution",t("执行","Execution")],["engagement",t("投入度","Engagement")],["projects",t("项目","Projects")],["history",t("历史","History")]];
  const historyRows=historyState==="ready"&&view==="history"?events.slice(0,historyLimit):[];
  const taskTitles=useMemo(()=>{
    const map=new Map<string,string>();
    if(!historyRows.length)return map;
    const needed=new Set(historyRows.map(x=>x.taskId||"").filter(Boolean));
    for(const x of p.data.tasks){if(needed.has(x.id)){map.set(x.id,x.title);if(map.size===needed.size)break;}}
    return map;
  },[p.data.tasks,historyRows]);
  function persistViews(next:SavedMetricsView[]){if(!p.scope)return;try{writeSavedViews(p.scope,next);setSavedViews(next);setSaveViewError(false);}catch{setSaveViewError(true);}}
  function applySaved(saved:SavedMetricsView){const route=savedViewRoute(saved);setSelectedSaved(saved.id);setView(route.view);setTimeChart(route.chart);setRhythmOffset({anchor:0,weeks:0});setGrain(saved.grain||"day");setViewName(saved.name);p.onApplyQuery(saved.query);}
  function saveCurrent(){if(!p.scope||!viewName.trim()||savedViews.length>=50)return;const saved={id:crypto.randomUUID(),name:viewName.trim().slice(0,80),view,chart:timeChart,grain,query:p.query};persistViews([...savedViews,saved]);setSelectedSaved(saved.id);}
  function changeOrder(delta:number){const at=savedViews.findIndex(x=>x.id===selectedSaved),to=at+delta;if(at<0||to<0||to>=savedViews.length)return;const next=[...savedViews];[next[at],next[to]]=[next[to],next[at]];persistViews(next);}
  const action=(label:string,fn:()=>void,disabled=false)=><button type="button" className="df-metrics-text-action" disabled={disabled} onClick={fn}>{label}</button>;
  return <>
    <div className="df-metric-insight-actions">
    <SegmentedControl label={t("统计视图","Metrics views")} value={view} items={tabs.map(([value,label])=>({value,label}))}
      tabs={{idPrefix:tabsId,panelId}} onChange={setView} />
    {p.scope&&!p.projectScoped&&<details className="df-metric-saved-views"><summary>{t("保存的统计视图","Saved metrics views")}</summary><div className="df-metric-insight-actions">
      <select aria-label={t("选择统计视图","Select a saved view")} value={selectedSaved} onChange={e=>{const saved=savedViews.find(x=>x.id===e.target.value);if(saved)applySaved(saved);else {setSelectedSaved("");setViewName("");}}}><option value="">{t("自定义视图","Custom view")}</option>{savedViews.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <input aria-label={t("视图名称","View name")} placeholder={t("视图名称","View name")} maxLength={80} value={viewName} onChange={e=>setViewName(e.target.value)}/>
      {action(t("保存为新视图","Save as new"),saveCurrent,!viewName.trim()||savedViews.length>=50)}
      {action(t("更新所选视图","Update selected"),()=>persistViews(savedViews.map(x=>x.id===selectedSaved?{...x,name:viewName.trim(),view,chart:timeChart,grain,query:p.query}:x)),!selectedSaved||!viewName.trim())}
      {action(t("上移","Move up"),()=>changeOrder(-1),savedViews.findIndex(x=>x.id===selectedSaved)<=0)}
      {action(t("下移","Move down"),()=>changeOrder(1),!selectedSaved||savedViews.findIndex(x=>x.id===selectedSaved)>=savedViews.length-1)}
      {action(t("删除视图","Delete view"),()=>{persistViews(savedViews.filter(x=>x.id!==selectedSaved));setSelectedSaved("");setViewName("");},!selectedSaved)}
      {action(t("每日复盘","Daily review"),()=>{setView("execution");p.onApplyQuery({...p.query,range:"today",completion:"all"});})}
      {action(t("本周时间","Weekly time"),()=>{setView("time");setTimeChart("trend");p.onApplyQuery({...p.query,range:"thisWeek",completion:"all"});})}
      {action(t("本月投入度","Monthly engagement"),()=>{setView("engagement");p.onApplyQuery({...p.query,range:"thisMonth",completion:"all"});})}
      {saveViewError&&<span role="alert">{t("无法保存视图","Could not save view")}</span>}
    </div></details>}
    </div>
    <div id={panelId} role="tabpanel" aria-labelledby={tabsId+"-"+view} tabIndex={0}>
    <section className="df-metric-insight-content">
      {view==="overview" && rhythm && rhythmLabels && <React.Suspense fallback={<p role="status">{t("正在加载一周节奏…","Loading weekly rhythm…")}</p>}>
        <WeeklyRhythmOverview rhythm={rhythm} language={p.lang} {...rhythmLabels} mode={rhythmMode}
          onModeChange={mode=>{setRhythmMode(mode);if(p.scope)writeRhythmPreference(p.scope,mode);}}
          periodControls={<div className="df-metric-insight-actions" role="group" aria-label={t("周切换","Week navigation")}>
            <IconButton label={t("上一周","Previous week")} icon={<UiChevronLeftIcon size={16}/>}
              onClick={()=>setRhythmOffset({anchor:rhythmAnchor,weeks:selectedWeekOffset-1})}/>
            <IconButton label={t("下一周","Next week")} icon={<UiChevronRightIcon size={16}/>}
              onClick={()=>setRhythmOffset({anchor:rhythmAnchor,weeks:selectedWeekOffset+1})}/>
            {selectedWeekOffset!==0&&<IconButton label={t("返回所选周","Back to selected week")} icon={<UiRotateCcwIcon size={16}/>}
              onClick={()=>setRhythmOffset({anchor:rhythmAnchor,weeks:0})}/>}
          </div>}/>
      </React.Suspense>}
      {view==="overview"&&<details className="df-metric-saved-views" onToggle={event=>setMoreOverview(event.currentTarget.open)}><summary>{t("更多统计","More statistics")}</summary>{moreOverview&&allocation&&result&&<React.Suspense fallback={<p role="status">{t("正在加载概览…","Loading overview…")}</p>}><MetricsReview engagementEnabled={engagementEnabled} data={p.data} allocation={allocation} result={result} query={p.query} dayStartMinutes={dayStartMinutes} weekStartsOn={weekStartsOn} lang={p.lang} onApplyQuery={p.onApplyQuery}/>{pluginFacts && <PluginMetrics facts={pluginFacts} lang={p.lang}/>}{p.readingLibrary && <React.Suspense fallback={null}><ReadingMetrics account={p.scope} library={p.readingLibrary} allocation={allocation} trackedEntries={result.trackedEntries} lang={p.lang} /></React.Suspense>}</React.Suspense>}</details>}
      {view==="time"&&allocation&&result&&<>
        <div className="df-metric-insight-actions">
          {action(timeChart==="distribution"?t("查看时间图表","View time charts"):t("查看分布","View allocation"),()=>setTimeChart(timeChart==="distribution"?"trend":"distribution"))}
        </div>
        {timeChart==="distribution"
          ? <React.Suspense fallback={<p role="status">{t("正在加载分布…","Loading allocation…")}</p>}>
            <MetricsAllocation lang={p.lang} engagementEnabled={p.engagementEnabled} metricsResult={allocation} display={p.query.display} onAdjustRange={()=>p.onApplyQuery({...p.query,range:"today"})}/>
          </React.Suspense>
          : <React.Suspense fallback={<p role="status">{t("正在加载时间统计…","Loading time statistics…")}</p>}>
            <MetricsTimeSeries query={p.query} data={p.data} allocation={allocation} result={result} dayStartMinutes={dayStartMinutes} weekStartsOn={weekStartsOn} lang={p.lang} chart={timeChart} grain={grain} setChart={setTimeChart} setGrain={setGrain}/>
          </React.Suspense>}
      </>}
      {view==="execution"&&allocationRange&&<React.Suspense fallback={<p role="status">{t("正在加载执行统计…","Loading execution statistics…")}</p>}><MetricsExecution key={requestKey} scope={p.scope} data={p.data} range={allocationRange} dayStartMinutes={dayStartMinutes} lang={p.lang} query={p.query} historyState={historyState} plans={plans} observed={observed} onRetry={()=>setRevision(n=>n+1)}/></React.Suspense>}
      {view==="engagement"&&!p.engagementEnabled&&<p>{t("投入度未开启","Engagement is off")}{p.onEnableEngagement&&action(t("开启投入度","Enable engagement"),p.onEnableEngagement)}</p>}
      {((view==="engagement"&&p.engagementEnabled)||view==="projects")&&allocation&&result&&<React.Suspense fallback={<p role="status">{t("正在加载统计…","Loading breakdown…")}</p>}><MetricsBreakdown engagementEnabled={engagementEnabled} key={view} view={view} data={p.data} allocation={allocation} result={result} dayStartMinutes={dayStartMinutes} lang={p.lang} query={p.query} onApplyQuery={p.onApplyQuery}/></React.Suspense>}
      {view==="history"&&<><h3>{t("本机详细记录","Local detailed history")}</h3>
        {!p.scope?<p>{t("演示模式不记录活动。","Demo mode does not record activity.")}</p>:<>
          <p>{t("主动启用后记录本机任务、排程、计时及属性变化，包括部分撤销、插件、系统操作和计时器状态。远端变化只记录观察时间，不推断操作者。不上传云端，不追踪应用外活动。","Opt in to local task, schedule, time-entry and property changes, including supported undo, plugin, system and timer transitions. Remote changes are observations, not attributed to an actor. No new cloud upload or external activity tracking.")}</p>
          {preference?.since&&<p>{t("开始记录","Recording started")}: {new Date(preference.since).toLocaleString()}{preference.hasGaps&&" · "+t("历史记录存在覆盖缺口","History has coverage gaps")}</p>}
          <div className="df-metric-insight-actions">{!p.projectScoped&&action(preference?.enabled?t("暂停记录","Pause recording"):t("启用记录","Enable recording"),()=>{try{setAnalyticsEnabled(p.scope!,!preference?.enabled);if(!preference?.enabled){void recoverAnalytics(p.scope!);captureDailyPlan(p.scope!,p.data,new Date().toISOString(),p.dayStartTime,analyticsPreference(p.scope!).generation);}setError(false);}catch{setError(true);}},Boolean(preference?.purgePending))}{action(t("导出显示的历史","Export visible history"),()=>downloadJson({schemaVersion:1,exportedAt:new Date().toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,range:{start:new Date(historyStart).toISOString(),end:new Date(historyEnd).toISOString()},filters:{projectIds:p.projectIds,source:historySource||null,entity:historyEntity||null},page:trail.length,limited:trail.length>1||events.length>historyLimit,events:historyRows}),!historyRows.length)}{!p.projectScoped&&action(confirmClear?t("确认清除并暂停","Confirm clear & pause"):t("清除本机历史","Clear local history"),()=>{if(!confirmClear){setConfirmClear(true);return;}setConfirmClear(false);void clearAnalytics(p.scope!).catch(()=>setError(true));})}{confirmClear&&action(t("取消","Cancel"),()=>setConfirmClear(false))}</div>
          {(error||preference?.purgePending||analyticsError(p.scope)||historyState==="error")&&<p role="alert">{preference?.purgePending?t("历史清除尚未完成，完成前暂停记录。","History clearing is incomplete; recording stays paused until it finishes."):t("历史记录写入或读取未完成；任务操作不受影响。","History storage or recovery is incomplete; task operations are unaffected.")} {action(t("重试恢复","Retry recovery"),()=>{setError(false);void recoverAnalytics(p.scope!);setRevision(n=>n+1);})}</p>}
          <div className="df-metric-insight-actions df-metric-history-filters"><label>{t("来源","Source")} <select value={historySource} onChange={e=>setHistorySource(e.target.value)}>{[["",t("全部","All")],["client",t("本机","Local")],["ai",t("AI 已确认操作","AI confirmed action")],["plugin",t("插件","Plugin")],["sync",t("同步","Sync")],["system",t("系统","System")],["undo",t("撤销","Undo")],["remote-observed",t("远端观察","Remote observation")]].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><label>{t("记录类型","Entity")} <select value={historyEntity} onChange={e=>setHistoryEntity(e.target.value)}>{[["",t("全部","All")],["task",t("任务","Task")],["subtask",t("子任务","Subtask")],["execution",t("排程","Execution")],["timeEntry",t("计时","Time entry")],["timer",t("计时状态","Timer")],["habit",t("习惯","Habit")],["project",t("项目","Project")]].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label></div>
          {historyState==="loading"?<p aria-live="polite">{t("读取中…","Loading…")}</p>:historyState==="ready"&&<><p>{t("显示所选范围及筛选条件的本机历史，每页 50 条。","Local history for the selected range and filters, 50 per page.")}</p>{!historyRows.length?<p>{t("暂无已记录的变化","No recorded changes")}</p>:<div className="df-metric-insight-history">{historyRows.map(e=><details key={e.id}><summary>{new Date(e.occurredAt).toLocaleString()} · {e.entityType} · {e.action} · {e.source}</summary><p>{taskTitles.get(e.taskId||"")||e.entityId}</p><pre>{JSON.stringify({before:e.before,after:e.after},null,2)}</pre></details>)}</div>}<div className="df-metric-insight-actions">{action(t("上一页","Previous"),()=>setHistoryPage({key:pageKey,trail:trail.slice(0,-1)}),trail.length<=1)}<span>{t("第","Page ")}{trail.length}{t("页","")}</span>{action(t("下一页","Next"),()=>{const last=historyRows[historyRows.length-1];if(last)setHistoryPage({key:pageKey,trail:[...trail,{occurredAt:last.occurredAt,id:last.id}]});},events.length<=historyLimit)}</div></>}
        </>}
      </>}
    </section>
    </div>
  </>;
}
