import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyReadingLibrary, type ReadingLibrary } from "./model";
import { importWeRead } from "./wereadSync";
import type { WeReadItem, WeReadResult } from "./wereadConnection";
import { acquireWeReadRefresh, pollWeReadLibrary, startWeReadPoller, POLL_INTERVAL } from "./wereadPolling";
const item = (id: string): WeReadItem => ({ id, title: id, author: "", private: false, kind: "book", finished: false, recent: 1 });
const now = "2026-11-29T00:00:00Z";
afterEach(() => vi.useRealTimers());
describe("background WeRead refresh", () => {
  it("only refreshes the five linked recent electronic books and preserves task links", async () => {
    const items = Array.from({length: 7}, (_, i) => ({ ...item(String(i)), recent: i + 1 }));
    let library = importWeRead(emptyReadingLibrary(), "conn", items.map(item => ({item})), now);
    const request = vi.fn(async (action: string, id?: string): Promise<WeReadResult> => action === "shelf" ?
      {ok:true,connected:true,connectionId:"conn",shelf:[...items,item("unlinked")]} :
      {ok:true,connected:true,connectionId:"conn",progress:{id:id!,percent:15,seconds:60,finished:false,started:true}});
    const result = await pollWeReadLibrary({account:"a",request,getLibrary:()=>library,mutate:async f=>(library=f(library)),isCurrent:()=>true,now:()=>now});
    expect(result.status).toBe("ok");
    expect(request.mock.calls.slice(1).map(x=>x[1])).toEqual(["6","5","4","3","2"]);
    expect(library.books.filter(b=>b.weread?.seconds===60)).toHaveLength(5);
    expect(library.books).toHaveLength(7);
  });
  it("does not write when the account changes mid-request or authorization fails", async () => {
    const library=importWeRead(emptyReadingLibrary(),"conn",[{item:item("a")}],now);
    let current=true;
    const mutate=vi.fn(async (f: (value: ReadingLibrary) => ReadingLibrary)=>f(library));
    const result=await pollWeReadLibrary({account:"b",getLibrary:()=>library,mutate,isCurrent:()=>current,request:async()=>{current=false;return {ok:true,connected:true,connectionId:"conn",shelf:[item("a")]};}});
    expect(result.status).toBe("idle");expect(mutate).not.toHaveBeenCalled();
    current=true;
    expect((await pollWeReadLibrary({account:"b",getLibrary:()=>library,mutate,isCurrent:()=>current,request:async()=>({ok:false,code:"auth"})})).status).toBe("paused");
    expect(mutate).not.toHaveBeenCalled();
  });
  it("serializes with manual refresh and releases the lock", async()=>{
    const off=acquireWeReadRefresh("c")!;
    try { expect(acquireWeReadRefresh("c")).toBeUndefined(); } finally {off();}
    const again=acquireWeReadRefresh("c");expect(again).toBeDefined();again?.();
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
