import type { MetricRangePreset, MetricGroupBy, MetricDisplayMetric, MetricHabitMode, MetricCompletionFilter } from "./timeAllocation";
export type InsightView = "overview"|"allocation"|"time"|"execution"|"engagement"|"projects"|"history";
export type TimeChart = "trend"|"heatmap"|"table"|"distribution";
export type TimeGrain = "day"|"week"|"month";
export type MetricsQuery = {range:MetricRangePreset;customStart:string;customEnd:string;group:MetricGroupBy;display:MetricDisplayMetric;habit:MetricHabitMode;completion:MetricCompletionFilter;projects:string[]};
export type SavedMetricsView = {id:string;name:string;view:InsightView;chart:TimeChart;grain?:TimeGrain;query:MetricsQuery};
type RhythmMode = "completed" | "tracked" | "plan" | "projects";
export function savedViewRoute(saved: SavedMetricsView): Pick<SavedMetricsView,"view"|"chart"> {
  return saved.view === "allocation" ? { view: "time", chart: "distribution" } : { view: saved.view, chart: saved.chart };
}
const valid=(v:unknown,values:readonly string[])=>typeof v==="string"&&values.includes(v);
export function normalizeSavedViews(value:unknown):SavedMetricsView[]{
  if(!Array.isArray(value))return [];
  const ids=new Set<string>(),out:SavedMetricsView[]=[];
  for(const v of value){
    if(!v||typeof v!=="object"||typeof v.id!=="string"||ids.has(v.id)||typeof v.name!=="string"||!v.name.trim()||!valid(v.view,["overview","allocation","time","execution","engagement","projects","history"])||!valid(v.chart,["trend","heatmap","table","distribution"]))continue;
    const q=v.query;
    if(!q||!valid(q.range,["all","today","yesterday","thisWeek","lastWeek","thisMonth","custom"])||!valid(q.group,["project","customCategory","tag","importance","urgency","completion","taskType"])||!valid(q.display,["percentage","duration","taskCount","completionRate"])||!valid(q.habit,["include","exclude","only"])||!valid(q.completion,["all","completed","incomplete"])||!Array.isArray(q.projects)||typeof q.customStart!=="string"||typeof q.customEnd!=="string")continue;
    ids.add(v.id);
    out.push({id:v.id.slice(0,120),name:v.name.trim().slice(0,80),view:v.view,chart:v.chart,grain:valid(v.grain,["day","week","month"])?v.grain:"day",query:{range:q.range,group:q.group,display:q.display,habit:q.habit,completion:q.completion,projects:[...new Set<string>(q.projects.filter((x:unknown):x is string=>typeof x==="string"))].slice(0,1000),customStart:q.customStart.slice(0,10),customEnd:q.customEnd.slice(0,10)}});
    if(out.length>=50)break;
  }
  return out;
}
const key=(scope:string)=>"navopath.metrics.views.v1."+encodeURIComponent(scope);
export function readSavedViews(scope:string):SavedMetricsView[]{try{return normalizeSavedViews(JSON.parse(window.localStorage.getItem(key(scope))||"[]"));}catch{return [];}}
export function writeSavedViews(scope:string,views:SavedMetricsView[]){window.localStorage.setItem(key(scope),JSON.stringify(normalizeSavedViews(views)));}


// Store only explicitly chosen views separately so older app versions keep reading the v1 list.
const rhythmKey=(scope:string)=>"navopath.metrics.rhythm.v1."+encodeURIComponent(scope);
export function readRhythmPreference(scope:string):RhythmMode|undefined{
  try {
    const value=window.localStorage.getItem(rhythmKey(scope));
    return valid(value,["completed","tracked","plan","projects"])?value as RhythmMode:undefined;
  } catch { return undefined; }
}
export function writeRhythmPreference(scope:string,mode:RhythmMode){
  try { window.localStorage.setItem(rhythmKey(scope),mode); } catch { /* user can still switch for this session */ }
}
