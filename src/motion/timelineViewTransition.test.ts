import { expect, it } from "vitest";
import { computeTimelineViewMotion as motion, measureTimelineViewAnchor } from "./timelineViewTransition";

const size = { width: 900, height: 600 };
const day = { left: 150, top: 60, width: 600, height: 480 };
const cell = { left: 800, top: 0, width: 100, height: 80 };

it("combines column and scroll viewport in content coordinates", () => {
  const node = (rect: object) => ({ getBoundingClientRect: () => rect });
  const el = { ...node({ left: 100, top: 20 }), querySelector: (q: string) =>
    q === '.df-timeline-3day-date[data-date="2026-12-15"]' ? node(cell) : node(day) } as unknown as Element;
  expect(measureTimelineViewAnchor(el, "weekly", "2026-12-15")).toEqual({ left: 700, top: 40, width: 100, height: 480 });
});

it("retains vertical alignment and reverses depth between ranges", () => {
  expect(motion(day, cell, size, "daily", "3day")).toMatchObject({
    "--tv-in-x": "-180px", "--tv-in-y": "0px", "--tv-in-scale": "1.045", "--tv-out-scale": "0.955",
  });
  expect(motion(cell, day, size, "weekly", "daily")).toMatchObject({
    "--tv-in-x": "180px", "--tv-in-scale": "0.955", "--tv-out-scale": "1.045",
  });
});

it("uses the clicked cell as origin and bounds both axes", () => {
  expect(motion(cell, day, size, "month", "daily")).toMatchObject({
    "--tv-origin-x": "850px", "--tv-origin-y": "40px", "--tv-in-y": "-88px", "--tv-in-scale": "0.935", "--tv-out-scale": "1.065",
  });
  expect(motion(day, cell, size, "weekly", "month")).toMatchObject({
    "--tv-out-x": "180px", "--tv-out-y": "-88px", "--tv-in-scale": "1.065", "--tv-out-scale": "0.93",
  });
});

it.each(["daily", "3day", "weekly", "month"] as const)("keeps %s stationary on reselection even if the anchor moved", view => {
  expect(motion(day, cell, size, view, view)).toMatchObject({
    "--tv-in-x": "0px", "--tv-in-y": "0px", "--tv-in-scale": "1",
    "--tv-out-x": "0px", "--tv-out-y": "0px", "--tv-out-scale": "1",
  });
});
