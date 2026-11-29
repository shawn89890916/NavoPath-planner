import { describe, expect, it } from "vitest";
import { observeWeReadCounter, mergeReadingDelta, type CounterSample } from "./wereadActivity";
const at=1_800_000_000_000;
const sample=(seconds:number|undefined,offset:number,recent=offset):CounterSample=>({connectionId:"conn",bookId:"a",seconds,observedAt:at+offset*1000,recent:(at/1000)+recent});
describe("WeRead counter observations",()=>{
 it("establishes baseline without importing history",()=>{expect(observeWeReadCounter(undefined,sample(36000,0))).toEqual({baseline:sample(36000,0)});});
 it("keeps exact incremental seconds and estimated bounds",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   expect(a).toMatchObject({seconds:180,startAt:at+120000,endAt:at+300000,fromSeconds:1000,toSeconds:1180});
   const b=observeWeReadCounter(sample(1180,300),sample(1480,600)).delta!;
   expect(mergeReadingDelta(a,b)).toMatchObject({seconds:480,startAt:a.startAt,endAt:b.endAt});
 });
 it("rejects unavailable, stale, rollback, oversized, disconnected and old samples",()=>{
   const a=sample(1000,0);
   for(const s of [sample(undefined,300),sample(999,300),sample(1000,300),sample(1301,300),sample(1100,300,20),sample(1100,300,301),sample(1100,700),{...sample(1100,300),connectionId:"other"},{...sample(1100,300),bookId:"other"}])expect(observeWeReadCounter(a,s).delta).toBeUndefined();
   expect(observeWeReadCounter(a,sample(1100,-1)).baseline).toBe(a);
 });
 it("does not bridge gaps or mix different books",()=>{
   const a=observeWeReadCounter(sample(1000,0),sample(1180,300)).delta!;
   const b=observeWeReadCounter(sample(1180,300),sample(1240,600)).delta!;
   expect(mergeReadingDelta(a,b)).toBeUndefined();
   expect(mergeReadingDelta(a,{...b,startAt:a.endAt,bookId:"b"})).toBeUndefined();
 });
});
