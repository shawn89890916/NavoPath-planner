import type { Language, Task, TimeEntry } from "../types";
import type { ReadingLibrary } from "./model";

type Props = {
  entries: readonly TimeEntry[];
  tasks: readonly Task[];
  library: ReadingLibrary | null;
  visibleDates: readonly string[];
  pixelsPerMinute: number;
  lang: Language;
  topFor: (date: string, time: string) => number;
  columnForDate?: (date: string) => number;
  columnWidth?: number;
  columnGutter?: number;
};
function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`;
}
/** Estimated external activity is an independent overlay; scheduled TaskBlocks remain untouched. */
export default function ReadingActivityLayer({entries,tasks,library,visibleDates,pixelsPerMinute,lang,topFor,columnForDate,columnWidth,columnGutter=4}:Props) {
  if(!visibleDates.length) return null;
  const first=new Date(visibleDates[0]+"T00:00:00"),last=new Date(visibleDates[visibleDates.length-1]+"T00:00:00");
  last.setDate(last.getDate()+1);
  const rangeStart=first.getTime(),rangeEnd=last.getTime();
  const titleByTask=new Map((library?.taskLinks??[]).map(link=>[
    link.taskId,library?.books.find(book=>book.id===link.bookId)?.title??"",
  ]));
  const taskTitles=new Map(tasks.map(task=>[task.id,task.title]));
  const blocks=entries.filter(entry=>entry.source==="external"&&entry.external?.provider==="weread").flatMap(entry=>{
    const startAt=Date.parse(entry.startAt),endAt=Date.parse(entry.endAt);
    if(!Number.isFinite(startAt)||!Number.isFinite(endAt)||endAt<=startAt)return [];
    const segments=columnForDate
      ? visibleDates.map(day=>{const a=new Date(day+"T00:00:00"),b=new Date(a);b.setDate(b.getDate()+1);return {day,start:Math.max(startAt,a.getTime()),end:Math.min(endAt,b.getTime())};})
      : [{day:localDay(new Date(Math.max(startAt,rangeStart))),start:Math.max(startAt,rangeStart),end:Math.min(endAt,rangeEnd)}];
    const title=titleByTask.get(entry.taskId)||taskTitles.get(entry.taskId)||(lang==="zh"?"阅读":"Reading");
    const minutes=Math.max(1,Math.round(entry.durationMinutes));
    const label=lang==="zh"?`微信读书 · ${title} · ${minutes} 分钟（估算）`:`WeRead · ${title} · ${minutes} min (estimated)`;
    const meta=lang==="zh"?`微信读书 · ${minutes}m`:`WeRead · ${minutes}m`;
    return segments.flatMap(({day,start,end})=>{
      if(end<=start||start<rangeStart||end>rangeEnd)return [];
      const date=new Date(start),column=columnForDate?.(day);
      if(columnForDate && (column===undefined || column<0 || columnWidth===undefined || columnWidth<=0))return [];
      const columnStyle=column===undefined?{}:{left:column*columnWidth!+columnGutter,width:columnWidth!-columnGutter*2,right:"auto"};
      return [{entry,top:topFor(day,localTime(date)),height:Math.max(8,(end-start)/60_000*pixelsPerMinute),label,title,meta,columnStyle}];
    });
  });
  if(!blocks.length)return null;
  return <div className="df-reading-activity-layer" aria-label={lang==="zh"?"实际阅读记录":"Actual reading activity"}>
    {blocks.map(({entry,top,height,label,title,meta,columnStyle})=><div key={entry.id} className="df-reading-activity-block" data-activity-source="weread"
      role="img" aria-label={label} title={label} style={{top,height,...columnStyle}}>
      <span className="df-reading-activity-title">{title}</span>
      <span className="df-reading-activity-meta">{meta}</span>
    </div>)}
  </div>;
}
