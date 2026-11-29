import { describe,expect,it } from "vitest";
import type { PlannerData,Task } from "../types";
import { normalizeTimeEntry } from "./productivity";
import { recordExternalActivity,undoExternalActivity,type ExternalCounterActivity } from "./externalActivity";
const now="2026-11-29T09:00:00Z";
const task:Task={id:"t",title:"Read Book",category:"personal",priority:null,notes:"",dueDate:"",goalId:"",completed:false,createdAt:now,updatedAt:now};
const data=():PlannerData=>({version:1,importedSeedVersion:"test",generatedAt:now,goals:[],projects:[],tasks:[task],longTasks:[],events:[],notes:[],drafts:[],chat:[],aiMemories:[],timeEntries:[]});
const activity:ExternalCounterActivity={taskId:"t",provider:"weread",streamId:"stable-book-stream",fromSeconds:100,toSeconds:130,estimated:true,startAt:"2026-11-29T08:59:00Z",endAt:"2026-11-29T08:59:30Z"};
describe("external activity ledger",()=>{
 it("keeps exact seconds through normalization without changing plans",()=>{
  const before=data(),result=recordExternalActivity(before,activity,now);expect(result.status).toBe("recorded");if(result.status!=="recorded")throw Error("Expected record");
  expect(result.data.tasks).toBe(before.tasks);expect(result.entry.durationMinutes).toBe(.5);
  expect(normalizeTimeEntry(result.entry,before.tasks)).toMatchObject({source:"external",durationMinutes:.5,external:result.entry.external});
 });
 it("updates one stable session entry as the counter increases",()=>{
  const first=recordExternalActivity(data(),activity,now);if(first.status!=="recorded")throw Error("Expected record");
  const next=recordExternalActivity(first.data,{...activity,toSeconds:160,startAt:"2026-11-29T08:58:50Z",endAt:"2026-11-29T09:00:00Z"},now);
  expect(next.status).toBe("recorded");if(next.status!=="recorded")throw Error("Expected update");
  expect(next.entry.id).toBe(first.entry.id);expect(next.entry.durationMinutes).toBe(1);expect(next.entry.startAt).toBe(first.entry.startAt);expect(next.data.timeEntries).toHaveLength(1);
  expect(recordExternalActivity(next.data,{...activity,toSeconds:160,endAt:"2026-11-29T09:00:00Z"},now).status).toBe("duplicate");
 });
 it("rejects overlapping counter intervals and manual overlap",()=>{
  const first=recordExternalActivity(data(),activity,now);if(first.status!=="recorded")throw Error("Expected record");
  expect(recordExternalActivity(first.data,{...activity,fromSeconds:110,toSeconds:140,startAt:"2026-11-29T08:59:10Z",endAt:"2026-11-29T08:59:40Z"},now).status).toBe("conflict");
  const manual={...first.entry,id:"manual",source:"manual" as const,external:undefined};
  expect(recordExternalActivity({...data(),timeEntries:[manual]},activity,now).status).toBe("conflict");
 });
 it("allows estimated windows longer than the exact accumulated duration",()=>expect(recordExternalActivity(data(),{...activity,endAt:"2026-11-29T09:00:00Z"},now).status).toBe("recorded"));
 it("does not resurrect tombstoned records and only undoes an unchanged entry",()=>{
  const first=recordExternalActivity(data(),activity,now);if(first.status!=="recorded")throw Error("Expected record");
  const undone=undoExternalActivity(first.data,first.entry);expect(undone.tasks).toBe(first.data.tasks);expect(undone.timeEntries).toEqual([]);
  expect(recordExternalActivity({...undone,sync:{deleted:{["timeEntries:"+first.entry.id]:now}}},activity,now).status).toBe("duplicate");
  const changed={...first.data,timeEntries:[{...first.entry,updatedAt:"2026-11-29T10:00:00Z"}]};expect(undoExternalActivity(changed,first.entry)).toBe(changed);
 });
 it("rejects invalid intervals and unknown tasks",()=>{
  for(const input of [{...activity,taskId:"missing"},{...activity,toSeconds:150},{...activity,endAt:"2026-11-29T09:01:00Z"},{...activity,streamId:"bad key"}])expect(recordExternalActivity(data(),input,now).status).toBe("invalid");
 });
});


it("deduplicates overlapping WeRead intervals across midnight with one stable stream",()=>{
 const first=recordExternalActivity(data(),activity,now);if(first.status!=="recorded")throw Error("Expected record");
 const next=recordExternalActivity(first.data,{...activity,fromSeconds:120,toSeconds:150,startAt:"2026-11-30T00:00:20Z",endAt:"2026-11-30T00:00:50Z"},"2026-11-30T00:01:00Z");
 expect(next.status).toBe("conflict");
});
