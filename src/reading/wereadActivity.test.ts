import { describe, expect, it } from "vitest";
import { advanceReadingSession, decodeWeReadTracking, encodeWeReadTracking, observeWeReadCounter, mergeReadingDelta, type CounterSample } from "./wereadActivity";
const at=1_800_000_000_000;
const sample=(seconds:number|undefined,offset:number,recent=offset):CounterSample=>({connectionId:"conn",streamId:"stream",bookId:"a",seconds,observedAt:at+offset*1000,recent:(at/1000)+recent});
describe("WeRead counter observations",()=>{
 it("establishes a baseline without importing previous history",()=>{expect(observeWeReadCounter(undefined,sample(36000,0))).toEqual({baseline:sample(36000,0)});});
 it("detects exact increments and estimates bounds from updateTime",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   expect(a).toMatchObject({seconds:180,startAt:at+120000,endAt:at+300000,fromSeconds:1000,toSeconds:1180});
 });
 it("rejects unavailable, stale, rollback, oversized, disconnected and old samples",()=>{
   const a=sample(1000,0);
   for(const s of [sample(undefined,300),sample(999,300),sample(1000,300),sample(1301,300),sample(1100,300,20),sample(1100,300,301),sample(1100,700),{...sample(1100,300),connectionId:"other"},{...sample(1100,300),bookId:"other"}])expect(observeWeReadCounter(a,s).delta).toBeUndefined();
   expect(observeWeReadCounter(a,sample(1100,-1)).baseline).toBe(a);
 });
 it("merges adjoining deltas while retaining exact accumulated duration",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   const b=observeWeReadCounter(sample(1180,300),sample(1240,600)).delta!;
   expect(mergeReadingDelta(a,b)).toMatchObject({seconds:240,fromSeconds:1000,toSeconds:1240});
   expect(advanceReadingSession(a,b,0)).toMatchObject({seconds:240,fromSeconds:1000,toSeconds:1240,startAt:a.startAt,endAt:b.endAt});
 });
 it("keeps sessions separate after two empty polls or a long gap",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   const b=observeWeReadCounter(sample(1180,300),sample(1240,600)).delta!;
   expect(advanceReadingSession(a,b,2).fromSeconds).toBe(1180);
   expect(advanceReadingSession(a,{...b,startAt:a.endAt+11*60_000},0).fromSeconds).toBe(1180);
 });
 it("does not merge different books or counter streams",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   const b=observeWeReadCounter({...sample(1180,300),bookId:"b"},{...sample(1240,600),bookId:"b"}).delta!;
   expect(mergeReadingDelta(a,b)).toBeUndefined();
   const otherStream=observeWeReadCounter(sample(1000,0),{...sample(1180,300),streamId:"other"}).delta;
   expect(otherStream).toBeUndefined();
 });
 it("only restores checkpoints from the same running application session",()=>{
   const state={version:1 as const,runtimeId:"run-a",books:{a:{sample:sample(1000,0),zeroPolls:1}}};
   expect(decodeWeReadTracking(encodeWeReadTracking(state),"run-a")).toEqual(state);
   expect(decodeWeReadTracking(encodeWeReadTracking(state),"run-b")).toEqual({version:1,runtimeId:"run-b",books:{}});
   expect(decodeWeReadTracking("bad","run-a")).toEqual({version:1,runtimeId:"run-a",books:{}});
 });
});
