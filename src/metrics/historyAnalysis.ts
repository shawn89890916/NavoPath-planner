import type { AnalyticsEvent, AnalyticsSnapshot } from "./activityEvents";
import type { PlannerData } from "../types";
import { calendarDateTimeSpanMinutes } from "../utils/timelineRecords";
import { isMeasuredTimeSource } from "./reviewMetrics";
function validDate(v:unknown):v is string{return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"));}
function validClock(v:unknown):v is string{return typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);}
export function observedScheduleMinutes(v?:AnalyticsSnapshot):number|null{
  if(!v||!validDate(v.scheduledDate)||!validClock(v.scheduledStart)||!validClock(v.scheduledEnd))return null;
  let end=validDate(v.scheduledEndDate)?v.scheduledEndDate:v.scheduledDate;
  if(!validDate(v.scheduledEndDate)&&v.scheduledEnd<=v.scheduledStart){const d=new Date(v.scheduledDate+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+1);end=d.toISOString().slice(0,10);}
  const n=calendarDateTimeSpanMinutes(v.scheduledDate,v.scheduledStart,end,v.scheduledEnd);return Number.isFinite(n)&&n>0?n:null;
}
export type ObservedPlanEvent = Pick<AnalyticsEvent,
  "id" | "occurredAt" | "taskId" | "entityId" | "projectId" | "entityType" | "action" | "source" |
  "estimateMinutes" | "before" | "after">;

export function createObservedPlanAccumulator(data:PlannerData,range:{start:Date;end:Date},projectIds:string[]=[]){
  const projects=new Set(projectIds);
  let eventCount=0;
  type Endpoint=Pick<AnalyticsEvent,"id"|"occurredAt"|"taskId"|"entityId"|"action"|"after"|"estimateMinutes">;
  const endpoint=({id,occurredAt,taskId,entityId,action,after,estimateMinutes}:ObservedPlanEvent):Endpoint=>({id,occurredAt,taskId,entityId,action,after,estimateMinutes});
  type Group={first:Endpoint;last:Endpoint;observed:boolean;uncertain:boolean;firstAmbiguous:boolean;lastAmbiguous:boolean;moved:boolean;resized:boolean};
  const groups=new Map<string,Group>();
  const recordKey=(taskId:string|undefined,recordId:string)=>{const left=taskId||"";return left.indexOf("\0")<0&&recordId.indexOf("\0")<0?left+"\0"+recordId:JSON.stringify([left,recordId]);};
  const isUncertain=(e:ObservedPlanEvent)=>e.source==="undo"||e.source==="remote-observed"||e.source==="sync";
  // Most lifecycle changes leave the schedule untouched. Memoize durations of
  // repeated schedules within this query, with bounded memory for long histories.
  const durations=new Map<string,number|null>();
  const duration=(v:AnalyticsSnapshot|undefined)=>{
    if(!v)return null;
    const d=v.scheduledDate,s=v.scheduledStart,e=v.scheduledEndDate,f=v.scheduledEnd;
    if(typeof d!=="string"||typeof s!=="string"||typeof f!=="string")return null;
    const ed=typeof e==="string"?e:"";
    const key=d.indexOf("|")<0&&s.indexOf("|")<0&&ed.indexOf("|")<0&&f.indexOf("|")<0?d+"|"+s+"|"+ed+"|"+f:JSON.stringify([d,s,e,f]);
    if(durations.has(key))return durations.get(key)!;
    const result=observedScheduleMinutes(v);
    if(durations.size<2048)durations.set(key,result);
    return result;
  };
  const completedRecords=new Set<string>();
  const singleExecutionTasks=new Set<string>();
  for(const t of data.tasks){
    if(t.timelineRecords?.length===1)singleExecutionTasks.add(t.id);
    for(const r of t.timelineRecords||[])if(r.executionStatus==="completed")completedRecords.add(recordKey(t.id,r.id));
  }
  const collect=(e:ObservedPlanEvent,selected=true):[string,Group]=>{
    const key=recordKey(e.taskId,e.entityId),uncertain=isUncertain(e)||!selected;
    let group=groups.get(key);
    if(group){
      if(e.occurredAt<group.first.occurredAt){group.first=endpoint(e);group.firstAmbiguous=false;}
      else if(e.occurredAt===group.first.occurredAt&&e.id!==group.first.id)group.firstAmbiguous=true;
      if(e.occurredAt>group.last.occurredAt){group.last=endpoint(e);group.lastAmbiguous=false;}
      else if(e.occurredAt===group.last.occurredAt&&e.id!==group.last.id)group.lastAmbiguous=true;
      group.observed ||= !uncertain;
      group.uncertain ||= uncertain;
    }else {
      const point=endpoint(e);
      group={first:point,last:point,observed:!uncertain,uncertain,firstAmbiguous:false,lastAmbiguous:false,moved:false,resized:false};
      groups.set(key,group);
    }
    return [key,group];
  };
  let moveCount=0,resizeCount=0,movedExecutions=0,resizedExecutions=0,created=0,removed=0,taskCompleted=0,taskReopened=0;
  function add(e:ObservedPlanEvent){
    const selected=!projects.size||projects.has(e.projectId||"__unassigned__");
    if(selected)eventCount++;
    if(!selected||isUncertain(e)){if(e.entityType==="execution"){collect(e,selected);}return;}
    if(e.entityType==="task"&&e.action==="changed"){if(e.before?.completed===false&&e.after?.completed===true)taskCompleted++;if(e.before?.completed===true&&e.after?.completed===false)taskReopened++;}
    if(e.entityType!=="execution")return;
    const [,group]=collect(e);
    if(e.action==="created")created++;if(e.action==="removed")removed++;
    if(e.action!=="changed"||!e.before||!e.after)return;
    if(e.before.scheduledDate!==e.after.scheduledDate||e.before.scheduledStart!==e.after.scheduledStart){if(!group.moved){group.moved=true;movedExecutions++;}moveCount++;}
    if(e.before.scheduledDate!==e.after.scheduledDate||e.before.scheduledStart!==e.after.scheduledStart||e.before.scheduledEndDate!==e.after.scheduledEndDate||e.before.scheduledEnd!==e.after.scheduledEnd){
      const before=duration(e.before),after=duration(e.after);
      if(before!==null&&after!==null&&before!==after){if(!group.resized){group.resized=true;resizedExecutions++;}resizeCount++;}
    }
  }
  function finish(){
  type Comparison={taskId:string;recordId:string;initial:number;final:number;tracked:number;estimate:number|null};
  const comparisons:{row:Comparison;lastAt:string;lastId:string}[]=[];
  let observedExecutions=0,completedPlanSamples=0,planLengthened=0,planShortened=0,planUnchanged=0,planChangeMinutes=0,eligibleObserved=0,eligibleMoved=0,eligibleResized=0;
  const trackedByRecord=new Map<string,number>();
  const rangeStart=range.start.getTime(),rangeEnd=range.end.getTime();
  for(const entry of data.timeEntries||[]){
    if(!entry.timelineRecordId||!isMeasuredTimeSource(entry.source))continue;
    const a=Date.parse(entry.startAt),b=Date.parse(entry.endAt);
    if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||a<rangeStart||b>rangeEnd||!Number.isFinite(entry.durationMinutes)||entry.durationMinutes<=0)continue;
    const key=recordKey(entry.taskId,entry.timelineRecordId);trackedByRecord.set(key,(trackedByRecord.get(key)||0)+entry.durationMinutes);
  }
  for(const [key,{first,last,uncertain,observed,firstAmbiguous,lastAmbiguous,moved,resized}] of groups){
    if(observed)observedExecutions++;
    if(observed&&!uncertain){eligibleObserved++;if(moved)eligibleMoved++;if(resized)eligibleResized++;}
    if(firstAmbiguous||lastAmbiguous)continue;
    if(first.action!=="created"||uncertain||last.after?.executionStatus!=="completed"||!first.taskId||!completedRecords.has(key))continue;
    const initial=duration(first.after),final=duration(last.after),tracked=trackedByRecord.get(key);
    if(initial===null||final===null)continue;
    completedPlanSamples++;planChangeMinutes+=final-initial;
    if(final>initial)planLengthened++;else if(final<initial)planShortened++;else planUnchanged++;
    if(tracked===undefined)continue;
    const estimate=singleExecutionTasks.has(first.taskId)&&typeof first.estimateMinutes==="number"&&first.estimateMinutes>0?first.estimateMinutes:null;
    comparisons.push({row:{taskId:first.taskId,recordId:first.entityId,initial,final,tracked,estimate},lastAt:last.occurredAt,lastId:last.id});
  }
  comparisons.sort((a,b)=>a.lastAt!==b.lastAt?(a.lastAt>b.lastAt?-1:1):a.lastId===b.lastId?0:a.lastId>b.lastId?-1:1);
  return {eventCount,observedExecutions,created,removed,movedExecutions,resizedExecutions,moveCount,resizeCount,taskCompleted,taskReopened,eligibleObserved,eligibleMoved,eligibleResized,completedPlanSamples,planLengthened,planShortened,planUnchanged,planChangeMinutes,comparisons:comparisons.map(item=>item.row)};
  }
  return {add,finish};
}
export type ObservedPlanHistory=ReturnType<ReturnType<typeof createObservedPlanAccumulator>["finish"]>;
export function buildObservedPlanHistory(events:AnalyticsEvent[],data:PlannerData,range:{start:Date;end:Date}){
  const accumulator=createObservedPlanAccumulator(data,range);
  for(const e of events)accumulator.add(e);
  return accumulator.finish();
}
