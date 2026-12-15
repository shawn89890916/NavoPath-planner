export type TimelineView = "daily" | "3day" | "weekly" | "month";
const rank = { daily: 0, "3day": 1, weekly: 2, month: 3 };
type Size = { width: number; height: number };
type Anchor = Size & { left: number; top: number };

export function measureTimelineViewAnchor(content: Element, view: TimelineView, date: string): Anchor {
  const bounds = content.getBoundingClientRect();
  const rect = (selector: string) => content.querySelector(selector)?.getBoundingClientRect();
  const vertical = view === "month"
    ? rect(`.df-month-cell[data-date="${date}"]`) ?? rect(".df-month-scroll")
    : rect(view === "daily" ? ".df-timeline-daily .df-timeline-scroll" : ".df-timeline-3day-scroll");
  const column = view === "weekly" || view === "3day"
    ? rect(`.df-timeline-3day-date[data-date="${date}"]`) ?? rect(`.df-timeline-3day-allday-cell[data-date="${date}"]`)
    : undefined;
  const x = column ?? vertical ?? bounds;
  const y = vertical ?? bounds;
  return { left: x.left - bounds.left, top: y.top - bounds.top, width: x.width, height: y.height };
}

const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n));
export function computeTimelineViewMotion(before: Anchor, after: Anchor, size: Size, from: TimelineView, to: TimelineView) {
  if (from === to) return {
    "--tv-origin-x": "50%", "--tv-origin-y": "50%",
    "--tv-in-x": "0px", "--tv-in-y": "0px", "--tv-in-scale": "1",
    "--tv-out-x": "0px", "--tv-out-y": "0px", "--tv-out-scale": "1",
  };
  const month = from === "month" || to === "month";
  const outward = rank[to] > rank[from];
  const center = (a: Anchor) => ({ x: a.left + a.width / 2, y: a.top + a.height / 2 });
  const a = center(before), b = center(after);
  const origin = from === "month" ? a : b;
  const dx = clamp(a.x - b.x, Math.min(180, size.width * .3));
  const dy = month ? clamp(a.y - b.y, Math.min(88, size.height * .25)) : 0;
  const incoming = to === "month" ? .55 : 1;
  const outgoing = to === "month" ? -1 : -.55;
  return {
    "--tv-origin-x": Math.max(0, Math.min(size.width, origin.x)) + "px",
    "--tv-origin-y": Math.max(0, Math.min(size.height, origin.y)) + "px",
    "--tv-in-x": dx * incoming + "px",
    "--tv-in-y": dy * incoming + "px",
    "--tv-out-x": dx * outgoing + "px",
    "--tv-out-y": dy * outgoing + "px",
    "--tv-in-scale": String(month ? outward ? 1.065 : .935 : outward ? 1.045 : .955),
    "--tv-out-scale": String(month ? outward ? .93 : 1.065 : outward ? .955 : 1.045),
  };
}

export function captureTimelineView(from: TimelineView, to: TimelineView, date: string) {
  const content = document.querySelector("#df-execute-timeline .df-timeline-content");
  if (!content) return;
  const before = measureTimelineViewAnchor(content, from, date);
  return () => {
    const after = measureTimelineViewAnchor(content, to, date);
    const values = computeTimelineViewMotion(before, after, content.getBoundingClientRect(), from, to);
    for (const [key, value] of Object.entries(values)) document.documentElement.style.setProperty(key, value);
  };
}
