import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlannerData, Task, TimeEntry } from "../types";
import { buildTimeAllocationMetrics } from "./timeAllocation";
import { buildInsights } from "./insightFacts";
import { isMeasuredTimeSource } from "./reviewMetrics";
import MetricsReview from "./MetricsReview";
import MetricsTimeSeries,{buildTimeSeriesCsv} from "./MetricsTimeSeries";
import { timeBuckets } from "./timeSeries";
import MetricsBreakdown from "./MetricsBreakdown";
import type { MetricsQuery } from "./savedViews";

const query: MetricsQuery = {
  range:"today",customStart:"",customEnd:"",group:"project",display:"percentage",habit:"include",completion:"all",projects:[],
};
const criteria = { dayStartMinutes:0, projectIds:[], habitMode:"include", completion:"all" } as const;
const entry = (id:string, day:number, mins:number, source:TimeEntry["source"]):TimeEntry => ({
  id, source, taskId:"synthetic", startAt:new Date(2026,11,day,9).toISOString(),
  endAt:new Date(2026,11,day,10).toISOString(), durationMinutes:mins, createdAt:"", updatedAt:"",
});
function props(timeEntries:TimeEntry[]) {
  const data:PlannerData={version:1, importedSeedVersion:"",generatedAt:"", projects:[],goals:[],tasks:[{id:"synthetic",title:"Practice problem",completed:false} as Task],timeEntries,
    longTasks:[],events:[],notes:[],drafts:[],chat:[],aiMemories:[]};
  const allocation=buildTimeAllocationMetrics({data,range:{preset:"today",anchorDate:"2026-12-16"}});
  return {data,allocation,result:buildInsights(data,allocation,{...criteria,projectIds:[]}),query,dayStartMinutes:0,lang:"en" as const};
}
const review = (entries:TimeEntry[],enable=false) => renderToStaticMarkup(<MetricsReview {...props(entries)} engagementEnabled={enable} onApplyQuery={()=>{}}/>);
afterEach(()=>vi.useRealTimers());

describe("Measured time views",()=>{
  it("shows readable supporting records without exposing IDs and hides ratings when disabled",()=>{
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date(2026,11,16,11));
    const html=review([entry("today-measured",16,40,"timer"),entry("yesterday-measured",15,20,"manual"),entry("estimate-only",16,999,"external")]);
    expect(html).toContain("Measured time change by project");
    expect(html).toContain("+20 min");
    expect(html).toMatch(/Practice problem.*Dec 16.*40 min.*Timer/);
    expect(html).not.toContain("today-measured");
    expect(html).toMatch(/Practice problem.*Dec 15.*20 min.*Manual entry/);
    expect(html).not.toContain("yesterday-measured");
    expect(html).not.toContain("estimate-only");
    expect(html).not.toContain("Explicit rating mean");
    expect(html).toContain("Imported time (not included in measured time)");
    expect(review([entry("today-measured",16,40,"timer")],true)).toContain("Explicit rating mean");
  });
  it("does not turn an import-only period into measured time",()=>{
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date(2026,11,16,11));
    const fixture=props([entry("today-measured",16,40,"timer"),entry("estimate-only",15,990,"external"),entry("estimate-current",16,999,"external")]);
    const measured=buildInsights(fixture.data,fixture.allocation,{...criteria,projectIds:[],trackedSourceFilter:isMeasuredTimeSource});
    expect(fixture.result.tracked).toBe(1039);
    expect(measured.tracked).toBe(40);
    expect(measured.trackedEntries.map(e=>e.id)).toEqual(["today-measured"]);
    const html=renderToStaticMarkup(<MetricsReview {...fixture} onApplyQuery={()=>{}}/>);
    expect(html).toContain("No measured time in the previous period; no comparison");
    expect(html).not.toContain("Measured time change by project");
    const series=renderToStaticMarkup(<MetricsTimeSeries {...fixture} chart="table" grain="day" setChart={()=>{}} setGrain={()=>{}}/>);
    expect(series).toMatch(/Measured time<\/span><strong[^>]*>40 min/);
    expect(series).not.toContain("1039 min");
    expect(series).toContain("Weekday × hour: completed schedules");
    const days = (result:typeof fixture.result) => timeBuckets(result.days,fixture.allocation.range,"day",0,1).rows;
    const csv = buildTimeSeriesCsv(days(fixture.result),days(measured),"Asia/Shanghai",0,"day").split("\r\n");
    expect(csv[0].split(",").slice(8)).toEqual(["Tracked minutes","Has records","Measured minutes"]);
    expect(csv[1].split(",").slice(8)).toEqual(["1039.00","true","40.00"]);
    const noMeasured=buildTimeSeriesCsv(days(fixture.result),[],"Asia/Shanghai",0,"day").split("\r\n")[1];
    expect(noMeasured.split(",").slice(8)).toEqual(["1039.00","true",""]);
    const breakdown=renderToStaticMarkup(<MetricsBreakdown {...fixture} view="projects" onApplyQuery={()=>{}}/>);
    expect(breakdown).not.toMatch(/Rating coverage|>Rating</);
    expect(breakdown).toContain("Measured time");
    expect(breakdown).not.toContain("1039 min");
    expect(breakdown).toContain("Imported time");
    const enabled=renderToStaticMarkup(<MetricsBreakdown {...fixture} view="projects" engagementEnabled onApplyQuery={()=>{}}/>);
    expect(enabled).toContain("Rating coverage");
  });
  it("renders GitHub-style contribution heatmap and labeled weekday-hour heatmap",()=>{
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date(2026,11,16,11));
    const fixture=props([entry("today-measured",16,40,"timer")]);
    const html=renderToStaticMarkup(<MetricsTimeSeries {...fixture} chart="heatmap" grain="day" setChart={()=>{}} setGrain={()=>{}}/>);
    expect(html).toContain("df-heat-card");
    expect(html).toContain("df-heat-grid");
    expect(html).toContain("df-heat-legend");
    expect(html).toContain("data-level=");
    expect(html).toContain("data-bucket-date=\"2026-12-16\"");
    expect(html).toContain("Jump to today");
    expect(html).toContain("df-metric-hour-axis");
    expect(html).toContain("00");
    expect(html).toContain("12");
    expect(html).toContain("21");
  });
});
