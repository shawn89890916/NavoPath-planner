import {describe,it,expect} from "vitest";
import {createBook,emptyReadingLibrary,linkReadingTask,decodeReadingLibrary,updateBook} from "./model";
import {importWeRead,syncWeReadShelf,applyWeReadProgress,recentLinkedItems,suggestedBook} from "./wereadSync";
import type {WeReadItem} from "./wereadConnection";
const now="2026-11-28T08:00:00Z",later="2026-11-28T09:00:00Z";
const accountId="a".repeat(40),otherAccountId="b".repeat(40);
const streamFor=(id:string,prefix="a")=>prefix.repeat(38)+id.charCodeAt(0).toString(16).padStart(2,"0");
const item=(id:string,extra:Partial<WeReadItem>={}):WeReadItem=>({id,kind:"book",title:"Book "+id,author:"Author",private:false,finished:false,accountId,streamId:streamFor(id),...extra});
describe("WeRead source synchronization",()=>{
 it("imports idempotently and preserves core task IDs and manual book progress",()=>{
   const initial=linkReadingTask(updateBook(createBook(emptyReadingLibrary(),{id:"local",title:"Book a",author:"Author",now}),"local",{status:"reading",progress:{unit:"pages",current:42}},now),"local","task");
   expect(suggestedBook(initial,item("a"))?.id).toBe("local");
   const imported=importWeRead(initial,"conn",[{item:item("a"),localId:"local"},{item:item("b")}],now);
   expect(importWeRead(imported,"conn",[{item:item("a")},{item:item("b")}],now)).toBe(imported);
   const next=applyWeReadProgress(imported,"conn",{id:"a",accountId,streamId:streamFor("a"),percent:1,seconds:60,finished:false,started:true},later);
   expect(next.books[0].progress).toEqual({unit:"pages",current:42});
   expect(next.books[0].weread?.percent).toBe(1);expect(next.taskLinks).toEqual(initial.taskLinks);
   expect(decodeReadingLibrary(JSON.parse(JSON.stringify(next)))).toEqual(JSON.parse(JSON.stringify(next)));
 });
 it("accepts the same stable book stream on another device but rejects a different WeRead account",()=>{
   const imported=importWeRead(emptyReadingLibrary(),"device-a",[{item:item("a")}],now);
   const progress={id:"a",accountId,streamId:streamFor("a"),percent:1,seconds:3600,recent:2,finished:false,started:true};
   expect(applyWeReadProgress(imported,"device-b",{...progress,accountId:otherAccountId,streamId:streamFor("a","b")},later)).toBe(imported);
   const next=applyWeReadProgress(imported,"device-b",progress,later);
   expect(next.books[0]).toMatchObject({progress:{unit:"percent",current:1},status:"reading",weread:{seconds:3600,accountId,streamId:streamFor("a"),connectionId:"device-a"}});
   expect(recentLinkedItems(next,"device-b",[item("a")]).map(book=>book.id)).toEqual(["a"]);
   const finished=applyWeReadProgress(next,"device-b",{...progress,percent:100,finished:true},later);
   expect(finished.books[0].status).toBe("finished");
 });
 it("upgrades legacy same-device links, then recognizes them on another device",()=>{
   const legacyItem={...item("a"),accountId:undefined,streamId:undefined};
   const legacy=importWeRead(emptyReadingLibrary(),"device-a",[{item:legacyItem}],now);
   const migrated=syncWeReadShelf(legacy,"device-a",accountId,[item("a")],later);
   expect(migrated.books[0].weread).toMatchObject({accountId,streamId:streamFor("a")});
   const remote=syncWeReadShelf(migrated,"device-b",accountId,[item("a",{recent:20})],later);
   expect(remote.books).toHaveLength(1);
   expect(remote.books[0].weread?.recent).toBe(20);
   expect(remote.books[0].weread?.connectionId).toBe("device-a");
 });
 it("auto-imports new public books across devices only for the same stable account",()=>{
   const initial={...createBook(emptyReadingLibrary(),{id:"local",title:"Book c",author:"Author",now}),
     wereadPreferences:{connectionId:"device-a",accountId,autoImport:true,seenKeys:["book:a"]}};
   const next=syncWeReadShelf(initial,"device-b",accountId,[item("a"),item("new")],later);
   expect(next.books.map(b=>b.title)).toEqual(["Book c","Book new"]);
   expect(next.wereadPreferences?.accountId).toBe(accountId);
   expect(syncWeReadShelf(next,"device-b",otherAccountId,[item("new",{accountId:otherAccountId,streamId:streamFor("new","b")})],later)).toBe(next);
 });
 it("preserves task links when explicitly relinking a book to a different account",()=>{
   const initial=importWeRead(emptyReadingLibrary(),"old",[{item:item("a")}],now);
   const id=initial.books[0].id;
   const linked=linkReadingTask(initial,id,"t");
   const replacement=item("a",{accountId:otherAccountId,streamId:streamFor("a","b")});
   const next=importWeRead(linked,"new",[{item:replacement,localId:id}],later);
   expect(next.books[0].id).toBe(id);
   expect(next.books[0].weread).toMatchObject({connectionId:"new",accountId:otherAccountId,streamId:streamFor("a","b")});
   expect(next.taskLinks).toEqual(linked.taskLinks);
 });
});
