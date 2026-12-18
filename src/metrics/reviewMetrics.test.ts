import { describe, expect, it } from "vitest";
import { compareRecordedTimeByProject, matchedPeriods } from "./reviewMetrics";
import type { MetricDateRange } from "./timeAllocation";

function date(day: number, hour = 0) { return new Date(2026, 11, day, hour); }
const range: MetricDateRange = { preset: "thisWeek", start: date(14,4), end: date(21,4), label: "This week" };
const windows = matchedPeriods(range, date(15,4))!;
const row = (id: string, projectId: string, day: number, minutes: number, source = "manual") =>
  ({ id, projectId, start: date(day, 8), end: date(day, 10), minutes, source });

describe("comparison evidence for real tracked minutes", () => {
  it("keeps date ranges equal and selects only the recorded fraction inside each actual window", () => {
    const x = compareRecordedTimeByProject(windows, {
      current: [{ ...row("current", "A", 14, 90, "timer"), start: date(14,3), end: date(14,6) }, row("future", "A", 15,120)],
      previous: [{ ...row("previous", "A", 7, 120, "idle_adjusted"), start: date(7,2), end: date(7,6) }],
    });
    expect(+windows.current.end - +windows.current.start).toBe(+windows.previous.end - +windows.previous.start);
    expect(x).toMatchObject({ state:"ready", current:{minutes:60,recordIds:["current"]}, previous:{minutes:60,recordIds:["previous"]}, deltaRecordedMinutes:0 });
  });

  it("reconciles positive and negative evidence even when net change is zero; missing projects remain null", () => {
    const a = row("current-a", "A", 14, 65);
    const x = compareRecordedTimeByProject(windows, {
      current: [a, a, row("current-c", "C", 14, 20), row("estimate", "E", 14, 100, "external")],
      previous: [row("previous-a", "A", 7, 45), row("previous-b", "B", 7, 40)],
    });
    expect(x.state).toBe("ready");
    if (x.state !== "ready") throw new Error("comparison should be ready");
    expect(x.projects.map(project => project.projectId)).toEqual(["B","A","C"]);
    expect(x.projects[0]).toMatchObject({ current:null, deltaRecordedMinutes:-40 });
    expect(x.projects[2]).toMatchObject({ previous:null, deltaRecordedMinutes:20 });
    expect(x.current.minutes).toBe(85);
    expect(x.projects.reduce((sum, project) => sum + project.deltaRecordedMinutes, 0)).toBe(x.deltaRecordedMinutes);
    expect(x.deltaRecordedMinutes).toBe(0);
  });

  it("doesn't replace empty or estimated-only periods with zero, or accept overlapping ranges", () => {
    const evidence = { current: [row("estimate", "A", 14, 90, "external")], previous:[row("record", "A", 7, 60)] };
    expect(compareRecordedTimeByProject(windows,evidence)).toEqual({ state:"unavailable",reason:"missing-recorded-time",missing:["current"] });
    expect(compareRecordedTimeByProject({ ...windows, previous:{ ...windows.current, preset:"custom" } },evidence)).toEqual({ state:"unavailable",reason:"invalid-window" });
    expect(compareRecordedTimeByProject(null,evidence)).toEqual({ state:"unavailable",reason:"invalid-window" });
  });
});
