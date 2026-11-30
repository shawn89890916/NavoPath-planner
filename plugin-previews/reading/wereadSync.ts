import {createBook,type ReadingBook,type ReadingLibrary,type ReadingWeReadSource} from "./model";
import type {WeReadItem,WeReadProgress} from "./wereadProtocol";
export type WeReadChoice={item:WeReadItem;localId?:string};
const identity=(item:WeReadItem)=>item.kind+":"+item.id;
export const sourceKey=identity;
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
export function sourceUsesProfile(
  source: { accountId?: string; connectionId: string },
  profile: { accountId: string; connectionId: string },
) {
  return source.accountId ? source.accountId === profile.accountId : source.connectionId === profile.connectionId;
}

export function sourceMatches(book:ReadingBook,connectionId:string,item:WeReadItem){
  const source=book.weread;
  if(!source||source.externalId!==item.id||source.kind!==item.kind)return false;
  if(source.streamId&&item.streamId)return source.streamId===item.streamId&&(!source.accountId||!item.accountId||source.accountId===item.accountId);
  if(source.accountId&&item.accountId)return source.accountId===item.accountId;
  return source.connectionId===connectionId;
}
export function matchingBooks(library:ReadingLibrary,item:WeReadItem){
  const normalize=(s:string)=>s.normalize("NFKC").trim().toLowerCase();
  return library.books.filter(b=>normalize(b.title)===normalize(item.title)&&normalize(b.author)===normalize(item.author));
}
export function suggestedBook(library:ReadingLibrary,item:WeReadItem){
  const matches=matchingBooks(library,item);
  return matches.length===1?matches[0]:undefined;
}
function updateSource(book:ReadingBook,connectionId:string,item:WeReadItem,now:string,managed:boolean){
  const prior=sourceMatches(book,connectionId,item)?book.weread:undefined;
  const source=withoutUndefined<ReadingWeReadSource>({...prior,connectionId:prior?.connectionId??connectionId,
    ...(item.accountId?{accountId:item.accountId}:prior?.accountId?{accountId:prior.accountId}:{}),
    ...(item.streamId?{streamId:item.streamId}:prior?.streamId?{streamId:prior.streamId}:{}),
    externalId:item.id,kind:item.kind,managed,private:item.private,cover:item.cover??prior?.cover,
    readerLink:item.readerLink??prior?.readerLink,recent:item.recent??prior?.recent,
    finished:item.kind==="book"?item.finished:undefined,checkedAt:prior?.checkedAt??now});
  let status=book.status;
  if(managed&&item.kind==="book"){
    if(item.finished)status="finished";
    else if(status!=="finished"&&item.recent&&item.recent>0)status="reading";
  }
  const next={...book,status,weread:source};
  return JSON.stringify(next)===JSON.stringify(book)?book:{...next,updatedAt:now};
}
/** Explicit import/relink. Stable source IDs preserve local book and task identity across devices. */
export function importWeRead(library:ReadingLibrary,connectionId:string,choices:WeReadChoice[],now:string):ReadingLibrary{
  let next=library;
  const seen=new Set<string>(),targets=new Set<string>();
  for(const {item,localId} of choices){
    const key=identity(item);if(seen.has(key))continue;seen.add(key);
    const linked=next.books.find(b=>sourceMatches(b,connectionId,item));
    if(linked&&localId&&linked.id!==localId)throw Error("Already linked");
    const id=linked?.id??localId??"weread:"+(item.streamId??item.accountId??connectionId)+":"+key;
    if(targets.has(id))throw Error("Duplicate target");targets.add(id);
    let book=next.books.find(b=>b.id===id);
    if(!book){if(localId)throw Error("Book changed");next=createBook(next,{id,title:item.title,author:item.author,now});book=next.books.find(b=>b.id===id)!;}
    const sameAccount=book.weread&&(item.accountId?book.weread.accountId===item.accountId:book.weread.connectionId===connectionId);
    if(book.weread&&sameAccount&&!sourceMatches(book,connectionId,item))throw Error("Book already linked");
    const updated=updateSource(book,connectionId,item,now,book.weread?.managed??!localId);
    if(updated!==book)next={...next,books:next.books.map(b=>b.id===id?updated:b)};
  }
  return next;
}
export function syncWeReadShelf(library:ReadingLibrary,connectionId:string,accountId:string,items:WeReadItem[],now:string):ReadingLibrary{
  const byKey=new Map(items.map(item=>[identity(item),item]));
  let changed=false;
  const books=library.books.map(book=>{
    const source=book.weread;
    if(!source)return book;
    const item=byKey.get(source.kind+":"+source.externalId);
    if(!item||!sourceMatches(book,connectionId,item))return book;
    const next=updateSource(book,connectionId,item,now,source.managed);changed ||= next!==book;return next;
  });
  let next=changed?{...library,books}:library;
  const preferences=library.wereadPreferences;
  const sameAccount=!!preferences&&sourceUsesProfile(preferences,{accountId,connectionId});
  if(sameAccount&&preferences&&preferences.accountId!==accountId)next={...next,wereadPreferences:{...preferences,accountId}};
  if(sameAccount&&preferences?.autoImport){
    const seen=new Set(preferences.seenKeys??items.map(identity));
    const choices=items.filter(item=>!item.private&&!seen.has(identity(item))&&!next.books.some(book=>sourceMatches(book,connectionId,item))&&!matchingBooks(next,item).length).map(item=>({item}));
    next=importWeRead(next,connectionId,choices,now);
    const seenKeys=[...new Set([...seen,...items.map(identity)])].sort();
    const currentPreferences=next.wereadPreferences??preferences;
    if(JSON.stringify(seenKeys)!==JSON.stringify(currentPreferences.seenKeys))next={...next,wereadPreferences:{...currentPreferences,accountId,seenKeys}};
  }
  return next;
}
export function applyWeReadProgress(library:ReadingLibrary,connectionId:string,progress:WeReadProgress,now:string):ReadingLibrary{
  const book=library.books.find(b=>{
    const source=b.weread;
    if(!source||source.kind!=="book"||source.externalId!==progress.id)return false;
    if(source.streamId&&progress.streamId)return source.streamId===progress.streamId&&(!source.accountId||!progress.accountId||source.accountId===progress.accountId);
    if(source.accountId&&progress.accountId)return source.accountId===progress.accountId;
    return !source.streamId&&!source.accountId&&source.connectionId===connectionId;
  });
  if(!book?.weread)return library;
  const source=book.weread;
  if(source.progressAt!==undefined&&progress.recent!==undefined&&progress.recent<source.progressAt)return library;
  const nextSource=withoutUndefined({...source,...(progress.accountId?{accountId:progress.accountId}:{}),...(progress.streamId?{streamId:progress.streamId}:{}),
    percent:progress.percent,seconds:progress.seconds??source.seconds,recent:Math.max(source.recent??0,progress.recent??0)||undefined,
    progressAt:progress.recent??source.progressAt,finished:progress.finished});
  let next:ReadingBook={...book,weread:nextSource};
  if(source.managed)next={...next,progress:{unit:"percent",current:progress.percent},status:progress.finished?"finished":progress.started?"reading":"to-read"};
  if(JSON.stringify(next)===JSON.stringify(book))return library;
  return {...library,books:library.books.map(b=>b.id===book.id?{...next,updatedAt:now,weread:{...nextSource,checkedAt:now}}:b)};
}
export function recentLinkedItems(library:ReadingLibrary,connectionId:string,items:WeReadItem[]){
  return items.filter(item=>item.kind==="book"&&library.books.some(book=>sourceMatches(book,connectionId,item)))
    .sort((a,b)=>(b.recent??0)-(a.recent??0)).slice(0,5);
}
