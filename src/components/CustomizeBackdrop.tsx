import { useLayoutEffect, useRef, type PointerEvent } from "react";

// Only canvas drag handles qualify. A status chip or expanded button can
// occupy the same slot as a single icon, so measure the untransformed box.
const iconHandles = {
  toolbar: '.df-toolbar-item:is([data-toolbar-kind="builtin"], [data-toolbar-kind="brand"], [data-toolbar-kind="plugin"]):not([data-navo-toolbar-item="builtin:save-status"])',
  tasks: "[data-custom-action] > *",
  timeline: ".df-date-arrow, .df-add-fab, .df-ai-fab",
};

const highlights = [
  '[data-navo-region="toolbar"]',
  '[data-navo-region="task-pane"] .df-panel-title',
  ".df-intent-tabs",
  '.df-quick-add, .df-date-arrow, .df-timeline-allday, .df-timeline-3day-allday',
  "[data-custom-section] .df-task-group-header",
  ".df-view-switch-vertical",
  ".df-add-fab",
  ".df-ai-fab",
].join(",");

// The pane, timeline and fixed controls live in independent stacking contexts.
// Cut the scrim around their actual bounds so it never intercepts their drags.
export function CustomizeBackdrop({ area, dragging }: { area: "toolbar" | "tasks" | "timeline"; dragging: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!layer.current) return;
    const app = document.querySelector<HTMLElement>(".df-app[data-workspace-customizing]");
    if (!app) return;
    app.dataset.editArea = area;
    return () => { delete app.dataset.editArea; };
  }, [area]);
  useLayoutEffect(() => {
    if (!layer.current) return;
    const app = document.querySelector(".df-app[data-workspace-customizing]");
    const node = layer.current;
    if (!app || !node) return;
    let frame = 0;
    const paint = () => {
      let path = `M0 0H${innerWidth}V${innerHeight}H0Z`;
      for (const element of app.querySelectorAll(highlights)) {
        const r = element.getBoundingClientRect();
        const list = element.closest(".df-candidate-list")?.getBoundingClientRect();
        const top = Math.max(r.top, list?.top ?? 0);
        const bottom = Math.min(r.bottom, list?.bottom ?? innerHeight);
        if (!r.width || bottom <= top) continue;
        const { left, right } = r;
        const radius = element.matches(".df-header") ? 0 : Math.min(r.width / 2, (bottom - top) / 2, 24);
        path +=
          `M${left + radius} ${top}H${right - radius}Q${right} ${top} ${right} ${top + radius}` +
          `V${bottom - radius}Q${right} ${bottom} ${right - radius} ${bottom}H${left + radius}` +
          `Q${left} ${bottom} ${left} ${bottom - radius}V${top + radius}Q${left} ${top} ${left + radius} ${top}Z`;
      }
      node.style.clipPath = `path(evenodd, "${path}")`;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    };
    let handles = new Set<HTMLElement>();
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        if (!(target instanceof HTMLElement) || !handles.has(target)) continue;
        const { offsetWidth: width, offsetHeight: height } = target;
        if (width > 0 && height > 0 && width <= 56 && height <= 56) target.dataset.editIcon = "";
        else delete target.dataset.editIcon;
      }
      schedule();
    });
    const collect = () => {
      observer.disconnect();
      const next = new Set(app.querySelectorAll<HTMLElement>(iconHandles[area]));
      for (const handle of handles) {
        if (!next.has(handle)) delete handle.dataset.editIcon;
      }
      handles = next;
      for (const handle of handles) observer.observe(handle);
      app.querySelectorAll(highlights).forEach((element) => observer.observe(element));
      schedule();
    };
    const mutations = new MutationObserver(collect);
    mutations.observe(app, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-task-pane-side"] });
    collect();
    paint();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    app.addEventListener("transitionend", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      for (const handle of handles) delete handle.dataset.editIcon;
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      app.removeEventListener("transitionend", schedule);
    };
  }, [area]);
  return <div className="df-customize-backdrop" data-dragging={dragging || undefined} ref={layer} aria-hidden="true" />;
}

export function useFloatingPanel(right: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  function place(node: HTMLElement, x: number, y: number) {
    node.style.left = Math.max(8, Math.min(innerWidth - node.offsetWidth - 8, x)) + "px";
    node.style.top = Math.max(8, Math.min(innerHeight - node.offsetHeight - 8, y)) + "px";
  }
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    const fit = () =>
      place(
        node,
        moved.current ? node.offsetLeft : right ? 36 : innerWidth - node.offsetWidth - 92,
        moved.current ? node.offsetTop : innerHeight - node.offsetHeight - 36,
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [right]);
  return {
    panel,
    title: {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button || (e.target as Element).closest("button")) return;
        const node = panel.current!;
        origin.current = { id: e.pointerId, x: e.clientX - node.offsetLeft, y: e.clientY - node.offsetTop };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const start = origin.current;
        if (start?.id !== e.pointerId) return;
        moved.current = true;
        place(panel.current!, e.clientX - start.x, e.clientY - start.y);
      },
      onLostPointerCapture() {
        origin.current = null;
      },
    },
  };
}
