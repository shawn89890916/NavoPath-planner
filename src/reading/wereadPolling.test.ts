import { recordExternalActivity } from "../utils/externalActivity";
import type { PlannerData, Task } from "../types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyReadingLibrary, type ReadingLibrary } from "./model";
import { importWeRead } from "./wereadSync";
import type { WeReadItem, WeReadResult } from "./wereadConnection";
import { acquireWeReadRefresh, pollWeReadLibrary, refreshWeReadShelf, startWeReadPoller, POLL_INTERVAL } from "./wereadPolling";
import { decodeWeReadTracking, type WeReadTrackingState } from "./wereadActivity";
const accountId="a".repeat(40);
const streamFor=(id:string)=>"a".repeat(38)+id.charCodeAt(0).toString(16).padStart(2,"0");
const item = (id: string, recent = 1): WeReadItem => ({ id, title: id, author: "", private: false, kind: "book", finished: false, recent, accountId, streamId:streamFor(id) });
const now = "2026-11-29T00:00:00Z";
const tracking = (): WeReadTrackingState => decodeWeReadTracking(null,"run");
afterEach(() => vi.useRealTimers());
describe("background WeRead refresh", () => {
 it("queries only the five most recently linked electronic books without refetching the shelf", async () => {
   const items = Array.from({length:7},(_,i)=>item(String(i),i+1));
   let library = importWeRead(emptyReadingLibrary(),"conn",items.map(item => ({item})),now);
   const request = vi.fn(async (action: string, id?: string): Promise<WeReadResult> => action === "shelf" ?
     {ok:true,connected:true,connectionId:"conn",accountId,shelf:items} :
     {ok:true,connected:true,connectionId:"conn",accountId,progress:{id:id!,accountId,streamId:streamFor(id!),percent:15,seconds:60,recent:2,finished:false,started:true}});
   let saved = tracking();
   const result = await pollWeReadLibrary({account:"a",request,getLibrary:()=>library,mutate:async f=>(library=f(library)),isCurrent:()=>true,
     tracking:saved,persistTracking:value=>{saved=value;},onActivity:async()=>{},now:()=>Date.parse(now)});
   expect(result.status).toBe("ok");
   expect(request.mock.calls.map(x=>x[0])).toEqual(["progress","progress","progress","progress","progress"]);
   expect(request.mock.calls.map(x=>x[1])).toEqual(["6","5","4","3","2"]);
   expect(library.books.filter(b=>b.weread?.seconds===60)).toHaveLength(5);
 });
 it.each([
   { scenario: "whole-second boundary", firstMs: 750, middleMs: 300_750, middleSeconds: 1300, middleRecent: 300, finalMs: 600_750, finalSeconds: 1360, finalRecent: 361 },
   { scenario: "delayed timestamp", firstMs: 0, middleMs: 300_000, middleSeconds: 1240, middleRecent: -1, finalMs: 600_000, finalSeconds: 1300, finalRecent: 360 },
 ])("writes the full duration once across a $scenario even if the checkpoint fails", async ({
   firstMs, middleMs, middleSeconds, middleRecent, finalMs, finalSeconds, finalRecent,
 }) => {
   const t = Date.parse(now);
   const task: Task = { id: "read-a", title: "a", category: "personal", priority: null, notes: "", dueDate: "", goalId: "", completed: false, createdAt: now, updatedAt: now };
   let data: PlannerData = { version: 1, importedSeedVersion: "test", generatedAt: now, goals: [], projects: [], tasks: [task], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [], timeEntries: [] };
   let library = importWeRead(emptyReadingLibrary(), "conn", [{ item: item("a") }], now);
   let saved = tracking();
   let interruptFinalWrite = true;
   const poll = (offsetMs: number, seconds: number, updateOffset: number) => pollWeReadLibrary({
     account: "a", request: async () => ({
       ok: true, connectionId: "conn", accountId, progress: { id: "a", accountId, streamId: streamFor("a"), percent: 15,
         seconds, recent: t / 1000 + updateOffset, finished: false, started: true },
     }),
     getLibrary: () => library, mutate: async f => (library = f(library)), isCurrent: () => true,
     tracking: saved, persistTracking: next => { saved = next; }, now: () => t + offsetMs,
     onActivity: async session => {
       const result = recordExternalActivity(data, {
         taskId: task.id, provider: "weread", streamId: session.streamId,
         fromSeconds: session.fromSeconds, toSeconds: session.toSeconds, estimated: true,
         startAt: new Date(session.startAt).toISOString(), endAt: new Date(session.endAt).toISOString(),
       }, new Date(t + offsetMs).toISOString());
       if (result.status === "recorded") data = result.data;
       if (result.status !== "recorded" && result.status !== "duplicate") throw Error(result.status);
       if (seconds === finalSeconds && interruptFinalWrite) { interruptFinalWrite = false; throw Error("Interrupted before checkpoint"); }
     },
   });

   expect((await poll(firstMs, 1000, -1)).status).toBe("ok");
   expect(data.timeEntries).toHaveLength(0);
   expect((await poll(middleMs, middleSeconds, middleRecent)).status).toBe("ok");
   expect((await poll(finalMs, finalSeconds, finalRecent)).status).toBe("error");
   expect((await poll(finalMs, finalSeconds, finalRecent)).status).toBe("ok");
   expect(data.timeEntries).toHaveLength(1);
   expect(data.timeEntries?.[0]).toMatchObject({ durationMinutes: (finalSeconds - 1000) / 60, external: { fromSeconds: 1000, toSeconds: finalSeconds } });
   expect((await poll(finalMs + 1, finalSeconds, finalRecent)).status).toBe("ok");
   expect(data.timeEntries).toHaveLength(1);
 });
 it("accepts stable account and book identity when another device owns the original connection ID",async()=>{
   const linked=importWeRead(emptyReadingLibrary(),"device-a",[{item:item("a")}],now);
   let library=linked;
   const request=async():Promise<WeReadResult>=>({ok:true,connected:true,connectionId:"device-b",accountId,
     progress:{id:"a",accountId,streamId:streamFor("a"),percent:20,seconds:120,recent:Date.parse(now)/1000+120,finished:false,started:true}});
   const result=await pollWeReadLibrary({account:"a",request,getLibrary:()=>library,mutate:async f=>(library=f(library)),isCurrent:()=>true,
     tracking:tracking(),persistTracking:()=>{},onActivity:async()=>{},now:()=>Date.parse(now)+120_000});
   expect(result.status).toBe("ok");
   expect(library.books[0].weread).toMatchObject({connectionId:"device-a",accountId,streamId:streamFor("a"),seconds:120});
 });
 it("does not write if the account changes mid-request or authorization fails", async () => {
   const library=importWeRead(emptyReadingLibrary(),"conn",[{item:item("a")}],now);
   let current=true;
   const mutate=vi.fn(async (f: (value: ReadingLibrary) => ReadingLibrary)=>f(library));
   const persist=vi.fn();
   const result=await pollWeReadLibrary({account:"b",request:async()=>{current=false;return {ok:true,connected:true,connectionId:"conn",accountId,progress:{id:"a",accountId,streamId:streamFor("a"),percent:10,seconds:120,recent:5,finished:false,started:true}};},
     getLibrary:()=>library,mutate,isCurrent:()=>current,tracking:tracking(),persistTracking:persist,onActivity:async()=>{}});
   expect(result.status).toBe("idle");expect(mutate).not.toHaveBeenCalled();expect(persist).not.toHaveBeenCalled();
   current=true;
   expect((await pollWeReadLibrary({account:"b",getLibrary:()=>library,mutate,isCurrent:()=>current,tracking:tracking(),persistTracking:persist,onActivity:async()=>{},request:async()=>({ok:false,code:"auth"})})).status).toBe("paused");
 });
 it("stops the current book batch on rate limit so the poller can back off",async()=>{
   const items=Array.from({length:5},(_,i)=>({item:item(String(i),10-i)}));
   const library=importWeRead(emptyReadingLibrary(),"conn",items,now);
   const request=vi.fn(async(action:string):Promise<WeReadResult>=>action==="progress"?{ok:false,code:"rate-limit"}:{ok:true,connected:true,connectionId:"conn",accountId,shelf:[]});
   const result=await pollWeReadLibrary({account:"a",request,getLibrary:()=>library,mutate:async f=>f(library),isCurrent:()=>true,tracking:tracking(),persistTracking:()=>{},onActivity:async()=>{}});
   expect(result).toMatchObject({status:"error",code:"rate-limit"});expect(request).toHaveBeenCalledTimes(1);
 });
 it("serializes background and manual refreshes", async()=>{
   const off=acquireWeReadRefresh("c")!;
   try { expect(acquireWeReadRefresh("c")).toBeUndefined(); } finally {off();}
   const again=acquireWeReadRefresh("c");expect(again).toBeDefined();again?.();
 });
 it("refreshes the shelf separately and preserves local reading task links",async()=>{
   const library=importWeRead(emptyReadingLibrary(),"conn",[{item:item("a")}],now);
   let saved=library;
   const result=await refreshWeReadShelf({account:"a",request:async()=>({ok:true,connected:true,connectionId:"conn",accountId,shelf:[item("a",10)]}),getLibrary:()=>saved,mutate:async f=>(saved=f(saved)),isCurrent:()=>true,now:()=>now});
   expect(result.status).toBe("ok");expect(saved.books[0].weread?.recent).toBe(10);
 });
 it("backs off, pauses on auth, wakes on reconnect and stops cleanly", async()=>{
   vi.useFakeTimers();
   const run=vi.fn().mockResolvedValueOnce({status:"error",code:"rate-limit"}).mockResolvedValueOnce({status:"paused",code:"auth"}).mockResolvedValue({status:"ok"});
   const p=startWeReadPoller(run);
   await vi.advanceTimersByTimeAsync(0);expect(run).toHaveBeenCalledTimes(1);
   await vi.advanceTimersByTimeAsync(POLL_INTERVAL*2-1);expect(run).toHaveBeenCalledTimes(1);
   await vi.advanceTimersByTimeAsync(1);expect(run).toHaveBeenCalledTimes(2);
   await vi.advanceTimersByTimeAsync(POLL_INTERVAL*4);expect(run).toHaveBeenCalledTimes(2);
   p.wake();await vi.advanceTimersByTimeAsync(0);expect(run).toHaveBeenCalledTimes(3);
   p.stop();await vi.advanceTimersByTimeAsync(POLL_INTERVAL*4);expect(run).toHaveBeenCalledTimes(3);
 });
});
