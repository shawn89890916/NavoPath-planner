import { describe,expect,it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReadingActivityLayer from "./ReadingActivityLayer";
import type { TimeEntry } from "../types";
const entry:TimeEntry={id:"read",taskId:"task",startAt:"2026-11-29T08:00:00Z",endAt:"2026-11-29T08:03:00Z",durationMinutes:2,source:"external",external:{provider:"weread",streamId:"stream",fromSeconds:10,toSeconds:130,estimated:true},createdAt:"2026-11-29T08:00:00Z",updatedAt:"2026-11-29T08:03:00Z"};
describe("ReadingActivityLayer",()=>{
 it("renders only WeRead actual activity as a separate estimated overlay",()=>{
  const html=renderToStaticMarkup(<ReadingActivityLayer entries={[entry]} tasks={[{id:"task",title:"Read a book"} as never]} library={null} visibleDates={["2026-11-29"]} pixelsPerMinute={2} lang="en" topFor={()=>42}/>);
  expect(html).toContain("df-reading-activity-block");expect(html).toContain("WeRead · Read a book · 2 min (estimated)");expect(html).toContain("top:42px");expect(html).toContain("height:8px");
 });
 it("positions estimated reading records in the correct multi-day column",()=>{
  const html=renderToStaticMarkup(<ReadingActivityLayer entries={[entry]} tasks={[]} library={null} visibleDates={["2026-11-29"]} pixelsPerMinute={2} lang="en" topFor={()=>42} columnForDate={()=>1} columnWidth={200} columnGutter={4}/>);
  expect(html).toContain("left:204px");expect(html).toContain("width:192px");expect(html).toContain("top:42px");
 });
 it("does not render manual entries or records outside the visible range",()=>{
  const html=renderToStaticMarkup(<ReadingActivityLayer entries={[{...entry,source:"manual"}, {...entry,id:"old",startAt:"2026-11-28T08:00:00Z",endAt:"2026-11-28T08:03:00Z"}]} tasks={[]} library={null} visibleDates={["2026-11-29"]} pixelsPerMinute={2} lang="en" topFor={()=>42}/>);
  expect(html).toBe("");
 });
});
