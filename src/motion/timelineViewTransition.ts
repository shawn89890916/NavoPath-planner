import { getVisibleDays } from "../timelineGeometry";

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

const ruler = "navo-vt-ruler";
const text = "navo-vt-text";
const task = "navo-vt-task";
type Candidate = { node: HTMLElement; name: string; kind: string; priority: number };
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

export function fullyVisible(rect: Box, viewport: Box) {
  return rect.right > rect.left && rect.bottom > rect.top
    && rect.left >= viewport.left - 2 && rect.right <= viewport.right + 2
    && rect.top >= viewport.top - 2 && rect.bottom <= viewport.bottom + 2;
}

// Encode separators too, so arbitrary IDs cannot collide after sanitizing.
export function taskName(date: string, id: string) {
  const safe = id.replace(/[^a-zA-Z0-9-]/gu, c => "_" + c.codePointAt(0)!.toString(16) + "_");
  return `navo-vt-task-${date}-${safe}`;
}

export function selectCandidates(items: Candidate[], rich: boolean) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of items) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  let tasks = 0, hours = 0;
  return items.sort((a, b) => a.priority - b.priority).filter(({ name, kind }) => {
    if (duplicates.has(name)) return false;
    if (kind === task) return ++tasks <= (rich ? 20 : 12);
    if (name.startsWith("navo-vt-hour-")) return ++hours <= 12;
    return true;
  });
}

function collect(content: Element, view: TimelineView, target: TimelineView, focus: string, old?: Set<string>) {
  const bounds = content.getBoundingClientRect();
  const scroll = content.querySelector(".df-timeline-scroll,.df-timeline-3day-scroll,.df-month-scroll");
  if (!scroll) return [];
  const viewport = scroll.getBoundingClientRect();
  const center = (viewport.top + viewport.bottom) / 2;
  const dates = target === "month" ? null : getVisibleDays(target, focus);
  const items: Candidate[] = [];
  const add = (node: HTMLElement, name: string, kind: string, clip: Box, date?: string, outer: Box = bounds) => {
    if (old && !old.has(name)) return;
    const rect = node.getBoundingClientRect();
    if (!fullyVisible(rect, clip) || !fullyVisible(rect, outer)) return;
    const priority = Math.abs((rect.top + rect.bottom) / 2 - center) + (date && date !== focus ? bounds.height : 0);
    items.push({ node, name, kind, priority });
  };
  const all = (selector: string) => content.querySelectorAll<HTMLElement>(selector);
  if (view !== "month" && target !== "month") {
    for (const el of all("[data-vt-hour]")) add(el, "navo-vt-hour-" + el.dataset.vtHour, ruler, viewport);
    for (const el of all(".df-now-line time")) add(el, "navo-vt-now", ruler, viewport);
    for (const el of all(".df-timeline-allday-label,.df-timeline-3day-allday-label")) {
      add(el, "navo-vt-allday-label", ruler, bounds);
    }
  }
  for (const el of all("[data-vt-date-num],.df-timeline-3day-date-num,.df-month-cell-strong")) {
    const date = el.dataset.vtDateNum ?? el.closest<HTMLElement>("[data-date]")?.dataset.date;
    if (!date) continue;
    if (view === "daily" && target === "daily" && date.slice(0, 7) === focus.slice(0, 7)) {
      const month = content.querySelector<HTMLElement>(".df-date-month");
      if (month) add(month, "navo-vt-month-" + date.slice(0, 7), text, bounds);
    }
    if (dates && !dates.includes(date)) continue;
    // In compact mode the daily heading lives in the fixed toolbar, outside
    // the timeline. Range views still use their individual column headings.
    if (view === "daily" && !el.getClientRects().length) {
      const title = content.closest(".df-execute")?.querySelector<HTMLElement>(".df-compact-date-display");
      const num = title?.querySelector("strong");
      const wd = title?.querySelector("span");
      if (title && num && wd) {
        const box = title.getBoundingClientRect();
        add(num, "navo-vt-day-" + date, text, box, date, box);
        if (target !== "month") add(wd, "navo-vt-wd-" + date, text, box, date, box);
      }
      continue;
    }
    add(el, "navo-vt-day-" + date, text, view === "month" ? viewport : bounds);
    if (target !== "month") {
      const weekday = el.closest(".df-date-title,.df-timeline-3day-date")
        ?.querySelector<HTMLElement>("[data-vt-date-wd],.df-timeline-3day-date-wd");
      if (weekday) add(weekday, "navo-vt-wd-" + date, text, bounds);
    }
  }

  for (const el of all(".df-time-block,.df-all-day-block,.df-month-task[data-task-id]")) {
    if (el.matches("[data-preview],[data-drag-state],.is-dragging,.resizing,.df-time-block-preview,.df-all-day-drop-preview")) continue;
    const id = el.dataset.timelineEventId || el.dataset.taskId;
    const date = el.closest<HTMLElement>(".df-month-cell,.df-timeline-3day-allday-cell")?.dataset.date ?? el.dataset.vtDate;
    if (!id || !date || (dates && !dates.includes(date))) continue;
    const strip = el.closest(".df-timeline-allday-content,.df-timeline-3day-allday-cell");
    add(el, taskName(date, id), task, strip?.getBoundingClientRect() ?? viewport, date);
  }
  return selectCandidates(items, document.documentElement.dataset.motionPreference === "rich");
}

export function markShared(items: Candidate[]) {
  for (const { node, name, kind } of items) {
    node.style.viewTransitionName = name;
    node.style.setProperty("view-transition-class", kind);
  }
  return () => {
    for (const { node } of items) {
      node.style.removeProperty("view-transition-name");
      node.style.removeProperty("view-transition-class");
    }
  };
}

export function captureTimelineView(from: TimelineView, to: TimelineView, date: string) {
  const content = document.querySelector("#df-execute-timeline .df-timeline-content");
  if (!content) return;
  const before = from !== to && measureTimelineViewAnchor(content, from, date);
  const compatibleGrid = from === to || (from !== "daily" && to !== "daily" && from !== "month" && to !== "month");
  const shared = compatibleGrid && typeof document.startViewTransition === "function" && CSS.supports("view-transition-class", ruler);
  const items = shared ? collect(content, from, to, date) : [];
  let clear = markShared(items);
  return {
    afterCommit() {
      // React may reuse a node for a different date. Never inherit its previous name.
      clear();
      if (before) {
        const after = measureTimelineViewAnchor(content, to, date);
        const values = computeTimelineViewMotion(before, after, content.getBoundingClientRect(), from, to);
        for (const [key, value] of Object.entries(values)) document.documentElement.style.setProperty(key, value);
      }
      if (items.length) clear = markShared(collect(content, to, to, date, new Set(items.map(item => item.name))));
    },
    cleanup() { clear(); },
  };
}
