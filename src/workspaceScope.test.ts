import {expect,it,vi} from "vitest";
it("pins a window to its workspace even when another window switches", async()=>{
 const store = new Map<string,string>();
 vi.stubGlobal("localStorage",{getItem:(key:string)=>store.get(key),setItem:(key:string,v:string)=>store.set(key,v),removeItem:(key:string)=>store.delete(key)});
 try {
   const first=await import("./workspaceScope");
   const id="11111111-1111-4111-8111-111111111111";
   expect(first.workspaceScope("a")).toBe("a");
   first.setSpace("a",id);
   expect(first.workspaceScope("a")).toBe("a");
   vi.resetModules();
   const second=await import("./workspaceScope");
   expect(second.workspaceScope("a")).toBe("a:"+id);
   expect(second.workspaceScope("b")).toBe("b");
   second.setSpace("a","");
   expect(second.workspaceScope("a")).toBe("a:"+id);
   vi.resetModules();
   expect((await import("./workspaceScope")).workspaceScope("a")).toBe("a");
 } finally {vi.unstubAllGlobals();vi.resetModules()}
});
