import { describe,expect,it } from "vitest";
import { mergeWorkspaceData } from "./workspaceMerge";
const entry=(id:string,from:number,to:number,start:string,end:string,updatedAt:string,taskId="task")=>({
 id,taskId,source:"external",startAt:start,endAt:end,durationMinutes:(to-from)/60,createdAt:start,updatedAt,
 external:{provider:"weread",streamId:"account_book_day",fromSeconds:from,toSeconds:to,estimated:true},
});
const workspace=(timeEntries:ReturnType<typeof entry>[],sync?:{deleted?:Record<string,string>})=>({tasks:[{id:"task"}],timeEntries,sync});
describe("external activity sync deduplication",()=>{
 it("keeps the highest counter total when two devices update the same stable id",()=>{
  const merged=mergeWorkspaceData(workspace([entry("same",100,180,"2026-11-29T08:00:00Z","2026-11-29T08:03:00Z","2026-11-29T08:03:00Z")]),
   workspace([entry("same",100,240,"2026-11-29T08:00:00Z","2026-11-29T08:04:00Z","2026-11-29T08:02:00Z")]),"2026-11-29T09:00:00Z");
  expect(merged.timeEntries).toHaveLength(1);expect(merged.timeEntries[0].external.toSeconds).toBe(240);expect(merged.timeEntries[0].durationMinutes).toBe(140/60);
 });
 it("unions overlapping counter ranges from devices with different baselines",()=>{
  const merged=mergeWorkspaceData(workspace([entry("a",100,220,"2026-11-29T08:00:00Z","2026-11-29T08:02:00Z","2026-11-29T08:02:00Z")]),
   workspace([entry("b",160,280,"2026-11-29T08:01:00Z","2026-11-29T08:03:00Z","2026-11-29T08:03:00Z")]),"2026-11-29T09:00:00Z");
  expect(merged.timeEntries).toHaveLength(1);expect(merged.timeEntries[0].id).toBe("a");expect(merged.timeEntries[0].external).toMatchObject({fromSeconds:100,toSeconds:280});expect(merged.timeEntries[0].durationMinutes).toBe(3);
 });
 it("does not merge adjacent sessions or counter resets on different days",()=>{
  const merged=mergeWorkspaceData(workspace([entry("a",100,160,"2026-11-29T08:00:00Z","2026-11-29T08:01:00Z","2026-11-29T08:01:00Z"),entry("c",0,60,"2026-11-28T08:00:00Z","2026-11-28T08:01:00Z","2026-11-28T08:01:00Z")]),
   workspace([entry("b",160,220,"2026-11-29T08:02:00Z","2026-11-29T08:03:00Z","2026-11-29T08:03:00Z")]),"2026-11-29T09:00:00Z");
  expect(merged.timeEntries).toHaveLength(3);
 });
 it("does not resurrect an undone entry from a remote copy",()=>{
  const removed=entry("gone",100,160,"2026-11-29T08:00:00Z","2026-11-29T08:01:00Z","2026-11-29T08:01:00Z");
  const merged=mergeWorkspaceData(workspace([removed]),workspace([],{deleted:{"timeEntries:gone":"2026-11-29T08:02:00Z"}}),"2026-11-29T09:00:00Z");
  expect(merged.timeEntries).toEqual([]);expect(merged.sync.deleted["timeEntries:gone"]).toBe("2026-11-29T08:02:00Z");
 });
 it("prunes tombstones older than 180 days after filtering stale items",()=>{
  const stale=entry("old",100,160,"2026-01-01T08:00:00Z","2026-01-01T08:01:00Z","2026-01-01T08:01:00Z");
  const merged=mergeWorkspaceData(
   workspace([stale]),
   workspace([],{deleted:{"timeEntries:old":"2026-01-02T00:00:00Z","timeEntries:recent":"2026-10-01T00:00:00Z"}}),
   "2026-12-28T00:00:00Z",
  );
  expect(merged.timeEntries).toEqual([]);
  expect(merged.sync.deleted).toEqual({"timeEntries:recent":"2026-10-01T00:00:00Z"});
 });
});
