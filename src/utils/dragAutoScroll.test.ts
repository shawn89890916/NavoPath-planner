import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoScrollAtDragEdge } from "./dragAutoScroll";

function surface(scrollTop = 500, { top = 120, bottom = 720 } = {}) {
  return {
    scrollTop,
    scrollHeight: 2000,
    clientHeight: bottom - top,
    getBoundingClientRect: () => ({ left: 20, right: 380, top, bottom }),
  } as HTMLElement;
}

describe("drag edge scrolling", () => {
  beforeEach(() => {
    vi.stubGlobal("document", { scrollingElement: null });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("scrolls in both directions and reports whether the drop grid moved", () => {
    const timeline = surface();
    expect(autoScrollAtDragEdge(200, 710, [timeline])).toBe(true);
    expect(timeline.scrollTop).toBeGreaterThan(500);
    timeline.scrollTop = 500;
    expect(autoScrollAtDragEdge(200, 130, [timeline])).toBe(true);
    expect(timeline.scrollTop).toBeLessThan(500);
  });

  it("does not scroll when the pointer leaves the edge or the timeline", () => {
    const timeline = surface();
    expect(autoScrollAtDragEdge(200, 400, [timeline])).toBe(false);
    expect(autoScrollAtDragEdge(400, 710, [timeline])).toBe(false);
    expect(timeline.scrollTop).toBe(500);
  });

  it("stops at the beginning and end without reporting further movement", () => {
    const timeline = surface(0);
    expect(autoScrollAtDragEdge(200, 120, [timeline])).toBe(false);
    timeline.scrollTop = 1390;
    expect(autoScrollAtDragEdge(200, 720, [timeline])).toBe(true);
    expect(timeline.scrollTop).toBe(1400);
    expect(autoScrollAtDragEdge(200, 720, [timeline])).toBe(false);
  });

  it("moves the nearest active surface without also scrolling its parent", () => {
    const timeline = surface();
    const parent = surface();
    expect(autoScrollAtDragEdge(200, 710, [timeline, parent])).toBe(true);
    expect(parent.scrollTop).toBe(500);
  });

  it.each([
    { edge: "bottom", clientY: 710, innerBoundary: 1400, outerBoundary: 1370 },
    { edge: "top", clientY: 130, innerBoundary: 0, outerBoundary: 0 },
  ])("stops at the $edge when both nested surfaces are at their boundary", ({ clientY, innerBoundary, outerBoundary }) => {
    const inner = surface(innerBoundary);
    const outer = surface(outerBoundary, { top: 105, bottom: 735 });

    expect(autoScrollAtDragEdge(200, clientY, [inner, outer])).toBe(false);
    expect(inner.scrollTop).toBe(innerBoundary);
    expect(outer.scrollTop).toBe(outerBoundary);
  });

  it("does not scroll a parent when the pointer only hits a saturated inner edge", () => {
    const inner = surface(1400);
    const outer = surface(500, { top: 40, bottom: 800 });

    expect(autoScrollAtDragEdge(200, 710, [inner, outer])).toBe(false);
    expect(inner.scrollTop).toBe(1400);
    expect(outer.scrollTop).toBe(500);
  });

  it("resumes scrolling the inner surface when the drag reverses at the boundary", () => {
    const inner = surface(1400);
    const outer = surface(1370, { top: 105, bottom: 735 });

    expect(autoScrollAtDragEdge(200, 710, [inner, outer])).toBe(false);
    expect(autoScrollAtDragEdge(200, 130, [inner, outer])).toBe(true);
    expect(inner.scrollTop).toBeLessThan(1400);
    expect(outer.scrollTop).toBe(1370);
  });

  it("skips missing and duplicate candidates when testing scroll eligibility", () => {
    const inactive = surface(500, { top: 100, bottom: 780 });
    const bounds = vi.spyOn(inactive, "getBoundingClientRect");
    const active = surface(500, { top: 400, bottom: 680 });
    expect(autoScrollAtDragEdge(200, 720, [])).toBe(false);
    expect(autoScrollAtDragEdge(200, 680, [null, inactive, inactive, undefined, active])).toBe(true);
    expect(bounds).toHaveBeenCalledTimes(1);
    expect(inactive.scrollTop).toBe(500);
    expect(active.scrollTop).toBe(534);
  });

  it("scrolls the document at the viewport edge when no candidate matches", () => {
    const inner = surface();
    const root = surface();
    vi.stubGlobal("document", { scrollingElement: root });
    vi.stubGlobal("window", { innerHeight: 800 });

    expect(autoScrollAtDragEdge(200, 800, [inner])).toBe(true);
    expect(inner.scrollTop).toBe(500);
    expect(root.scrollTop).toBe(534);
  });
});
