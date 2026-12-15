import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { computeTimelineViewMotion as motion, measureTimelineViewAnchor, fullyVisible, selectCandidates, taskName, markShared } from "./timelineViewTransition";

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

it("rejects clipped blocks and ticks on all edges and ignores hidden boxes", () => {
  const viewport = { top: 10, bottom: 610, left: 100, right: 900 };
  expect(fullyVisible({ ...viewport, top: 8 }, viewport)).toBe(true);
  for (const edge of [{ top: 7 }, { left: 97 }, { bottom: 613 }, { right: 903 }, { bottom: 10 }]) {
    expect(fullyVisible({ ...viewport, ...edge }, viewport)).toBe(false);
  }
});

it.each([[false, 12], [true, 20]] as const)("deduplicates and prioritizes tasks with rich=%s", (rich, limit) => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    node: {} as HTMLElement, name: taskName("2026-12-15", String(i)), priority: i, kind: "navo-vt-task",
  }));
  const selected = selectCandidates([...rows.reverse(), rows[29]], rich);
  expect(selected.map(item => item.priority)).toEqual(Array.from({ length: limit }, (_, i) => i + 1));
  expect(taskName("2026-12-15", "a:b")).not.toBe(taskName("2026-12-15", "a_3a_b"));
  expect(taskName("2026-12-15", "a:中 🎨")).toMatch(/^navo-vt-task-[a-z0-9_-]+$/);
});

it("removes both temporary properties even from detached elements", () => {
  const properties = new Map<string, string>();
  const node = { style: {
    set viewTransitionName(value: string) { properties.set("view-transition-name", value); },
    setProperty: properties.set.bind(properties), removeProperty: properties.delete.bind(properties),
  } } as unknown as HTMLElement;
  const release = markShared([{ node, name: "navo-vt-now", kind: "navo-vt-ruler", priority: 0 }]);
  expect(properties.size).toBe(2);
  release();
  expect(properties.size).toBe(0);
});

it("settles all shared date-paging elements with the timeline surface", () => {
  const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");
  const scope = 'html[data-motion-scope="timeline"]';
  const selectors = [
    "::view-transition-old(navo-motion-surface)",
    "::view-transition-new(navo-motion-surface)",
    ...["ruler", "text", "task"].map(kind => `::view-transition-group(.navo-vt-${kind})`),
  ].map(selector => scope + selector);
  const dateMotion = css.split(selectors.join(",\n") + " {")[1]?.split("}")[0];
  expect(dateMotion).toContain("animation-duration: 320ms;");
  expect(dateMotion).toContain("animation-timing-function: var(--motion-spring-smooth);");
  expect(css).toContain("animation-duration: var(--motion-view-duration);\n  animation-timing-function: var(--motion-spring-view);");
});
