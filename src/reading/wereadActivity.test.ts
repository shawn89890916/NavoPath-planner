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
 it("only tolerates truncation to the previous poll's second",()=>{
   const previous={...sample(1000,0,-1),observedAt:at+750};
   const current={...sample(1300,300),observedAt:at+300_750};
   expect(observeWeReadCounter(previous,current).delta).toMatchObject({startAt:at,seconds:300});
   expect(observeWeReadCounter(previous,{...current,recent:current.recent!-1}).delta).toBeUndefined();
   expect(observeWeReadCounter({...previous,recent:current.recent},current).delta).toBeUndefined();
   expect(observeWeReadCounter(previous,{...current,observedAt:at+300_749}).delta).toBeUndefined();
 });
 it("keeps a bounded pending counter until the unchanged counter gets a fresh timestamp",()=>{
   const baseline=sample(1000,0, -1);
   const delayed=sample(1240,300,-1);
   const waiting=observeWeReadCounter(baseline, delayed);
   expect(waiting).toEqual({baseline,pending:delayed});
   const roundTrip=decodeWeReadTracking(encodeWeReadTracking({version:1,runtimeId:"run",books:{a:{sample:baseline,pending:delayed,zeroPolls:1}}}),"run");
   expect(roundTrip.books.a.pending).toEqual(delayed);
   const fresh=sample(1240,600,240);
   expect(observeWeReadCounter(baseline,fresh,undefined,delayed)).toMatchObject({baseline:fresh,delta:{seconds:240,fromSeconds:1000,toSeconds:1240}});
 });
 it("does not carry pending time across a counter reset, another connection or a long poll gap",()=>{
   const baseline=sample(1000,0,-1), pending=sample(1240,300,-1);
   for(const next of [sample(1200,600),sample(1250,901),{...sample(1250,600),connectionId:"new"},{...sample(1250,600),streamId:"new"}]){
     expect(observeWeReadCounter(baseline,next,undefined,pending)).toEqual({baseline:next});
   }
   const later=sample(1240,900,-1);
   const expired=sample(1300,1201);
   expect(observeWeReadCounter(baseline,expired,undefined,later)).toMatchObject({baseline:expired,delta:{seconds:60,fromSeconds:1240}});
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
