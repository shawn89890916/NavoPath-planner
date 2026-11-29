import type { PlannerData, TimeEntry } from "../types";
export type ExternalCounterActivity = NonNullable<TimeEntry["external"]> & { taskId: string; startAt: string; endAt: string };
export type ExternalActivityResult =
  | { status: "recorded"; data: PlannerData; entry: TimeEntry }
  | { status: "duplicate"; data: PlannerData; entry?: TimeEntry }
  | { status: "conflict" | "invalid"; data: PlannerData };
const validKey=(v:string,max:number)=>typeof v==="string"&&v.length>0&&v.length<=max&&/^[a-zA-Z0-9_-]+$/.test(v);
const validSeconds=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const overlap=(a:number,b:number,c:number,d:number)=>a<d&&c<b;
/** Upsert one session with a stable id. Counter duration stays exact; wall-clock bounds are estimates. */
export function recordExternalActivity(data:PlannerData,input:ExternalCounterActivity,now:string):ExternalActivityResult{
 const invalid=():ExternalActivityResult=>({status:"invalid",data});
 if(!input||input.provider!=="weread"||!validKey(input.streamId,80)||input.estimated!==true||!validKey(input.taskId,200)||
   !validSeconds(input.fromSeconds)||!validSeconds(input.toSeconds)||input.toSeconds<=input.fromSeconds)return invalid();
 const a=Date.parse(input.startAt),b=Date.parse(input.endAt),observed=Date.parse(now),seconds=input.toSeconds-input.fromSeconds,span=b-a;
 if(!Number.isFinite(a)||!Number.isFinite(b)||!Number.isFinite(observed)||b<=a||b>observed||span<seconds*1000||span>24*60*60_000||seconds>7*86400)return invalid();
 const task=data.tasks.find(t=>t.id===input.taskId);if(!task)return invalid();
 const id=["external",input.provider,input.streamId,input.fromSeconds].join(":");
 const entries=data.timeEntries??[];
 if(data.sync?.deleted?.["timeEntries:"+id])return {status:"duplicate",data};
 const existing=entries.find(e=>e.id===id);
 if(existing){
  if(existing.source!=="external"||existing.taskId!==task.id||existing.external?.provider!==input.provider||existing.external.streamId!==input.streamId||existing.external.fromSeconds!==input.fromSeconds)return {status:"conflict",data};
  if(existing.external.toSeconds>=input.toSeconds)return {status:"duplicate",data,entry:existing};
  const oldEnd=Date.parse(existing.endAt),oldStart=Date.parse(existing.startAt);
  // updateTime is second-resolution provider metadata; allow small start-bound drift
  // while keeping the first estimate stable across cumulative counter updates.
  if(!Number.isFinite(oldEnd)||!Number.isFinite(oldStart)||b<oldEnd||Math.abs(oldStart-a)>60_000)return {status:"conflict",data};
  const updated:TimeEntry={...existing,endAt:new Date(b).toISOString(),durationMinutes:seconds/60,updatedAt:now,
   external:{provider:input.provider,streamId:input.streamId,fromSeconds:input.fromSeconds,toSeconds:input.toSeconds,estimated:true}};
  return {status:"recorded",data:{...data,timeEntries:entries.map(e=>e.id===id?updated:e)},entry:updated};
 }
 if(entries.some(e=>(e.external?.provider===input.provider&&e.external.streamId===input.streamId&&overlap(e.external.fromSeconds,e.external.toSeconds,input.fromSeconds,input.toSeconds))||
   (e.taskId===task.id&&overlap(Date.parse(e.startAt),Date.parse(e.endAt),a,b))))return {status:"conflict",data};
 const entry:TimeEntry={id,taskId:task.id,projectId:task.projectId,startAt:new Date(a).toISOString(),endAt:new Date(b).toISOString(),
  durationMinutes:seconds/60,source:"external",external:{provider:input.provider,streamId:input.streamId,fromSeconds:input.fromSeconds,toSeconds:input.toSeconds,estimated:true},createdAt:now,updatedAt:now};
 return {status:"recorded",data:{...data,timeEntries:[...entries,entry]},entry};
}
/** Guarded undo; normal saveData adds the timeEntries tombstone. */
export function undoExternalActivity(data:PlannerData,expected:TimeEntry):PlannerData{
 const found=data.timeEntries?.find(e=>e.id===expected.id);
 if(!found||found.source!=="external"||expected.source!=="external"||found.updatedAt!==expected.updatedAt||found.taskId!==expected.taskId||
  found.startAt!==expected.startAt||found.endAt!==expected.endAt||found.durationMinutes!==expected.durationMinutes||
  JSON.stringify(found.external)!==JSON.stringify(expected.external))return data;
 return {...data,timeEntries:data.timeEntries!.filter(e=>e.id!==expected.id)};
}
