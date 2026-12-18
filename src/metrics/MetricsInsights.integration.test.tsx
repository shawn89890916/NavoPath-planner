import { PassThrough } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlannerData, Task } from "../types";
import { MetricsInsights } from "./MetricsInsights";
import * as timeAllocation from "./timeAllocation";
import type { MetricsQuery } from "./savedViews";

function render(element: React.ReactElement): Promise<string> {
  return new Promise((resolve,reject) => {
    const body = new PassThrough();
    let markup = "";
    body.setEncoding("utf8");
    body.on("data", chunk => { markup += chunk; });
    body.on("end", () => resolve(markup));
    body.on("error", reject);
    const {pipe} = renderToPipeableStream(element, {onAllReady:()=>pipe(body),onError:reject});
  });
}
const task = (id:string, completedAt:string) => ({
  id, title:id, completed:true, completedAt, dueDate:"", goalId:"", notes:"", priority:null
}) as Task;
const data = {
  version:1, importedSeedVersion:"",generatedAt:"",
  projects:[], goals:[], tasks:[
    task("Sunday",new Date(2026,11,13,12).toISOString()),
    task("Monday",new Date(2026,11,14,12).toISOString()),
    task("Tuesday",new Date(2026,11,15,12).toISOString()),
  ], longTasks:[], events:[], notes:[], drafts:[], chat:[], aiMemories:[]
} as PlannerData;
const query: MetricsQuery = {
  range:"today",customStart:"",customEnd:"",group:"project",display:"percentage",habit:"include",completion:"all",projects:[]
};

afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
describe("Metrics weekly view integration",()=>{
  it("selects Overview and builds seven days even with Today's date filter",async()=>{
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date(2026,11,16,12));
    const allocate = vi.spyOn(timeAllocation, "buildTimeAllocationMetrics");
    const rendered = await render(<MetricsInsights data={data} referenceDate="2026-12-16" lang="en"
      query={query} dayStartTime="04:00" weekStartsOn={1} projectIds={[]} completion="all" habitMode="include" onApplyQuery={()=>{}}/>);
    expect(rendered).toMatch(/aria-selected="true"[^>]*>.*?Overview/);
    expect(rendered).toContain("2 tasks completed");
    expect(rendered.match(/class="df-rhythm-day(?: df-rhythm-upcoming)?"/g)).toHaveLength(7);
    expect(rendered).toContain("Upcoming");
    expect(allocate).toHaveBeenCalledTimes(1);
    expect(allocate.mock.calls[0][0].range.preset).toBe("thisWeek");
    expect(rendered).not.toContain("Sunday, Dec 13");
    expect(rendered).toContain("Previous week");
    expect(rendered).not.toContain("80%");
  });

  it("respects the existing week start and anchors a saved range",async()=>{
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date(2026,11,26,12));
    const rendered = await render(<MetricsInsights data={data} referenceDate="2026-12-26" lang="en"
      query={{...query,range:"lastWeek"}} dayStartTime="04:00" weekStartsOn={0} projectIds={[]} completion="all" habitMode="include" onApplyQuery={()=>{}}/>);
    expect(rendered).toContain("3 tasks completed");
    expect(rendered).toContain("Sunday, Dec 13");
    expect(rendered.match(/class="df-rhythm-day"/g)).toHaveLength(7);
  });
});
