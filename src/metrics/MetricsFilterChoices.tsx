import type { ReactNode } from "react";
import type { Language, Project } from "../types";
import { projectColorInk } from "../utils/presentationColor";
import type { MetricCompletionFilter,MetricDisplayMetric,MetricGroupBy,MetricHabitMode,MetricRangePreset } from "./timeAllocation";

type Props = {
  lang:Language; category:"range"|"group"|"project"|"habit"|"metric"|"completion";
  range:MetricRangePreset; group:MetricGroupBy; habit:MetricHabitMode; display:MetricDisplayMetric; completion:MetricCompletionFilter;
  customStart:string; customEnd:string; groups:Array<{value:MetricGroupBy;label:string;disabled?:boolean}>;
  projects:Project[]; selected:string[]; locked:boolean;
  onRange:(v:MetricRangePreset)=>void; onGroup:(v:MetricGroupBy)=>void; onHabit:(v:MetricHabitMode)=>void;
  onDisplay:(v:MetricDisplayMetric)=>void; onCompletion:(v:MetricCompletionFilter)=>void; onProject:(v?:string)=>void;
  onStart:(v:string)=>void; onEnd:(v:string)=>void;
};

/** The choices are not fetched or evaluated until a user opens this menu. */
export default function MetricsFilterChoices(p:Props) {
  const t=(zh:string,en:string)=>p.lang==="zh"?zh:en;
  const row=(key:string,label:string,checked:boolean,choose:()=>void,checkbox=false,disabled=false,dot?:string)=>
    <label key={key} className={`df-filter-option navo-menu-option${checked?" checked":""}${disabled?" disabled":""}`}>
      <input type={checkbox?"checkbox":"radio"} checked={checked} disabled={disabled} onChange={choose}/>
      {dot&&<span className="df-filter-option-dot" style={{background:dot}}/>}<span>{label}</span>
    </label>;
  const choices=<T extends string,>(value:T, options:ReadonlyArray<readonly [T,string,string]>, update:(v:T)=>void)=>
    options.map(([v,zh,en])=>row(v,t(zh,en),value===v,()=>update(v)));
  let content:ReactNode;
  switch(p.category) {
    case "range":
      content=<>{choices<MetricRangePreset>(p.range,[
        ["all","全部","All"],["today","今天","Today"],["yesterday","昨天","Yesterday"],["thisWeek","本周","This week"],
        ["lastWeek","上周","Last week"],["thisMonth","本月","This month"],["custom","自定义","Custom"]],p.onRange)}
        {p.range==="custom"&&<div className="df-metrics-custom-dates">
          <input aria-label={t("开始日期","Start date")} type="date" value={p.customStart} onChange={e=>p.onStart(e.target.value)}/>
          <input aria-label={t("结束日期","End date")} type="date" value={p.customEnd} onChange={e=>p.onEnd(e.target.value)}/>
        </div>}</>;break;
    case "group":
      content=p.groups.map(g=>row(g.value,g.label,g.value===p.group,()=>p.onGroup(g.value),false,g.disabled));break;
    case "project":
      if(!p.locked)content=<>{row("all",t("全部项目","All projects"),!p.selected.length,()=>p.onProject(),true)}
        {p.projects.map(x=>row(x.id,x.title,p.selected.includes(x.id),()=>p.onProject(x.id),true,false,projectColorInk(x.color||"var(--accent-active)")))}</>;break;
    case "completion":
      content=choices<MetricCompletionFilter>(p.completion,[["all","全部","All"],["completed","已完成","Completed"],["incomplete","未完成","Incomplete"]],p.onCompletion);break;
    case "habit":
      content=choices<MetricHabitMode>(p.habit,[["include","包括习惯","Include habits"],["exclude","排除习惯","Exclude habits"],["only","仅习惯","Only habits"]],p.onHabit);break;
    case "metric":
      content=choices<MetricDisplayMetric>(p.display,[["percentage","百分比","Percentage"],["duration","总时长","Duration"],["taskCount","任务数量","Task count"],["completionRate","完成率","Completion rate"]],p.onDisplay);break;
  }
  return <div className="df-metric-filter-choices">{content}</div>;
}
