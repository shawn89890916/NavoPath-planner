import type { PlannerData } from "../types";
import type { MetricDateRange, MetricHabitMode } from "./timeAllocation";
import type { buildInsights } from "./insightFacts";

const DAY=86400000;
const civilDay=(d:Date)=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/DAY;
/** Compare an elapsed selected window with the corresponding preceding calendar window.
 * Both samples have identical elapsed duration, including across DST boundaries.
 * Never treat future time as elapsed or turn the All range into a comparison.
 */
export function matchedPeriods(range:MetricDateRange,now:Date){
  if(range.preset==="all")return null;
  const start=range.start.getTime(),end=range.end.getTime(),at=now.getTime();
  if(![start,end,at].every(Number.isFinite)||end<=start||at<=start)return null;
  const days=Math.max(1,civilDay(range.end)-civilDay(range.start));
  const previousStart=new Date(range.start);previousStart.setDate(previousStart.getDate()-days);
  const duration=Math.min(end-start,at-start,start-previousStart.getTime());
  if(duration<=0)return null;
  return {current:{...range,end:new Date(start+duration)},previous:{...range,preset:"custom" as const,start:previousStart,end:new Date(previousStart.getTime()+duration)},partial:start+duration<end};
}
export function accuracySummary(rows:{initial:number;final?:number;tracked:number;estimate:number|null}[]){
  const make=()=>({count:0,bias:0,mae:0,rel:0});
  const add=(acc:ReturnType<typeof make>,base:number|undefined|null,actual:number)=>{
    if(typeof base!=="number"||!Number.isFinite(base)||base<=0)return;
    acc.count++;const diff=actual-base,abs=Math.abs(diff);
    acc.bias+=diff;acc.mae+=abs;acc.rel+=abs/base;
  };
  const finish=(acc:ReturnType<typeof make>)=>acc.count?{count:acc.count,bias:acc.bias/acc.count,mae:acc.mae/acc.count,relativeError:acc.rel/acc.count*100}:{count:0,bias:null,mae:null,relativeError:null};
  const schedule=make(),final=make(),estimate=make();
  for(const x of rows){
    if(!Number.isFinite(x.tracked)||x.tracked<0)continue;
    add(schedule,x.initial,x.tracked);add(final,x.final,x.tracked);add(estimate,x.estimate,x.tracked);
  }
  return {schedule:finish(schedule),final:finish(final),estimate:finish(estimate)};
}
export function currentProjectProgress(data:PlannerData,projects:string[],habitMode:MetricHabitMode){
  const filter=new Set(projects),groups=new Map<string,{id:string;title:string;total:number;completed:number;estimated:number;estimatedCompleted:number;estimateCount:number}>();
  const ensure=(id:string)=>{let g=groups.get(id);if(!g){g={id,title:data.projects.find(p=>p.id===id)?.title||id,total:0,completed:0,estimated:0,estimatedCompleted:0,estimateCount:0};groups.set(id,g);}return g;};
  for(const t of data.tasks){const id=t.projectId||"__unassigned__",habit=t.id.startsWith("habit-task-");if(filter.size&&!filter.has(id)||habitMode==="exclude"&&habit||habitMode==="only"&&!habit)continue;
    const g=ensure(id);g.total++;if(t.completed)g.completed++;
    if(typeof t.estimatedHours==="number"&&Number.isFinite(t.estimatedHours)&&t.estimatedHours>0){g.estimateCount++;g.estimated+=t.estimatedHours*60;if(t.completed)g.estimatedCompleted+=t.estimatedHours*60;}
  }
  return [...groups.values()].sort((a,b)=>b.total-a.total||a.title.localeCompare(b.title));
}

type TrackedEvidence = Pick<ReturnType<typeof buildInsights>["trackedEntries"][number], "id" | "projectId" | "start" | "end" | "minutes" | "source">;
type RecordedPartition = { minutes: number; recordIds: string[] };
type PeriodSide = "current" | "previous";
export type RecordedTimeChange = {
  state: "ready";
  unit: "minutes";
  current: RecordedPartition;
  previous: RecordedPartition;
  deltaRecordedMinutes: number;
  projects: {
    projectId: string;
    current: RecordedPartition | null;
    previous: RecordedPartition | null;
    /** Contribution to the change in recorded minutes, not a claim about unmeasured work. */
    deltaRecordedMinutes: number;
  }[];
} | { state: "unavailable"; reason: "invalid-window" | "missing-recorded-time"; missing?: PeriodSide[] };

export const isMeasuredTimeSource = (source: string) =>
  source === "timer" || source === "manual" || source === "idle_adjusted";

function recordedProjectPartitions(range: MetricDateRange, rows: readonly TrackedEvidence[]) {
  const total: RecordedPartition = { minutes: 0, recordIds: [] };
  const projects = new Map<string, RecordedPartition>();
  const counted = new Set<string>();
  for (const row of rows) {
    if (!isMeasuredTimeSource(row.source) || !row.id || counted.has(row.id)) continue;
    const a = +row.start, b = +row.end, overlap = Math.min(b, +range.end) - Math.max(a, +range.start);
    if (!(b > a && overlap > 0 && row.minutes > 0) || ![a, b, row.minutes].every(Number.isFinite)) continue;
    const contribution = row.minutes * overlap / (b - a);
    counted.add(row.id);
    const projectId = row.projectId || "__unassigned__";
    const bucket = projects.get(projectId) || { minutes: 0, recordIds: [] };
    bucket.minutes += contribution;
    bucket.recordIds.push(row.id);
    projects.set(projectId, bucket);
    total.minutes += contribution;
    total.recordIds.push(row.id);
  }
  return { total, projects };
}

/** Receives independent period evidence already constrained to the same query/filter.
 * Unknown coverage is never substituted with a 0-minute period. A missing project
 * contributes no recorded minutes, but its missing side remains null in the result.
 */
export function compareRecordedTimeByProject(
  windows: ReturnType<typeof matchedPeriods>,
  evidence: Record<PeriodSide, readonly TrackedEvidence[]>,
): RecordedTimeChange {
  const duration = (range: MetricDateRange) => +range.end - +range.start;
  if (!windows || !(duration(windows.current) > 0) || duration(windows.current) !== duration(windows.previous)
    || !(+windows.previous.end <= +windows.current.start)) return { state: "unavailable", reason: "invalid-window" };
  const current = recordedProjectPartitions(windows.current, evidence.current);
  const previous = recordedProjectPartitions(windows.previous, evidence.previous);
  const missing: PeriodSide[] = [];
  if (!current.total.recordIds.length) missing.push("current");
  if (!previous.total.recordIds.length) missing.push("previous");
  if (missing.length) return { state: "unavailable", reason: "missing-recorded-time", missing };
  const ids = new Set([...current.projects.keys(), ...previous.projects.keys()]);
  const projects = Array.from(ids, projectId => {
    const a = current.projects.get(projectId) || null;
    const b = previous.projects.get(projectId) || null;
    return { projectId, current: a, previous: b, deltaRecordedMinutes: (a?.minutes ?? 0) - (b?.minutes ?? 0) };
  }).sort((a,b) => Math.abs(b.deltaRecordedMinutes)-Math.abs(a.deltaRecordedMinutes)
    || (a.projectId < b.projectId ? -1 : a.projectId > b.projectId ? 1 : 0));
  return { state: "ready", unit: "minutes", current: current.total, previous: previous.total,
    deltaRecordedMinutes: current.total.minutes - previous.total.minutes, projects };
}
