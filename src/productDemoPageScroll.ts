export function installProductDemoPageScroll(portal = false) {
  if (parent === window) return;
  const channel = "navopath-product-demo";
  let swipe: { x: number; y: number; direction?: "vertical" | "horizontal"; scroller?: HTMLElement } | undefined;
  const overlays = '[role="dialog"], dialog[open], .df-candidate-panel.is-mobile-candidates, .df-utility-panel, .df-workspace-overlay-card, .df-command-palette, .df-drawer';
  const editable = 'input, textarea, select, [contenteditable=true]';
  const nativePanel = `${overlays}, ${editable}`;
  const timeline = "#df-execute-timeline";
  const hasCtrlTimeline = !portal && document.documentElement.classList.contains("product-demo-beta-home");
  const position = (event: WheelEvent) => event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerHeight : 1);

  const send = (message: { type: "page-scroll"; deltaY: number; input: "wheel" | "touch" } | { type: "escape" }) => {
    parent.postMessage({ channel, ...message }, location.origin);
  };
  window.addEventListener("wheel", event => {
    if (!event.cancelable || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(nativePanel)) return;
    const panel = target?.closest(timeline);
    const targetScroller = panel?.querySelector<HTMLElement>(".df-timeline-scroll, .df-timeline-3day-scroll, .df-month-scroll");
    if (hasCtrlTimeline && event.ctrlKey && targetScroller && !event.metaKey) {
      // Keep Ctrl+wheel local to the timeline, not the browser's page zoom.
      event.preventDefault();
      event.stopPropagation();
      targetScroller.scrollBy({ top: position(event), behavior: "instant" });
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    send({ type: "page-scroll", deltaY: position(event), input: "wheel" });
  }, { capture: true, passive: false });

  window.addEventListener("touchstart", event => {
    swipe = undefined;
    if (event.touches.length !== 1) return;
    if (event.target instanceof Element && event.target.closest(`${nativePanel}, .df-task-card, .df-time-block, .df-all-day-block, input, select, textarea, [contenteditable]`)) return;
    const touch = event.touches[0];
    const scroller = hasCtrlTimeline && event.target instanceof Element
      ? event.target.closest<HTMLElement>(".df-timeline-scroll, .df-timeline-3day-scroll, .df-month-scroll") ?? undefined
      : undefined;
    swipe = { x: touch.screenX, y: touch.screenY, scroller };
  }, { capture: true, passive: true });
  window.addEventListener("touchmove", event => {
    if (!swipe || event.touches.length !== 1 || !event.cancelable) return;
    if (document.querySelector(".df-app.is-dragging")) {
      swipe = undefined;
      return;
    }
    const touch = event.touches[0];
    const deltaY = swipe.y - touch.screenY;
    if (!swipe.direction) {
      const deltaX = swipe.x - touch.screenX;
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 6) return;
      swipe.direction = Math.abs(deltaY) > Math.abs(deltaX) ? "vertical" : "horizontal";
    }
    if (swipe.direction !== "vertical") return;
    swipe.y = touch.screenY;
    const scroller = swipe.scroller;
    if (scroller && (deltaY > 0 ? scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1
      : deltaY < 0 && scroller.scrollTop > 1)) return;
    event.preventDefault();
    send({ type: "page-scroll", deltaY, input: "touch" });
  }, { capture: true, passive: false });
  const endSwipe = () => { swipe = undefined; };
  window.addEventListener("touchend", endSwipe, { capture: true, passive: true });
  window.addEventListener("touchcancel", endSwipe, { capture: true, passive: true });

  // Leave Escape to the workspace while it is closing a dialog or ending a drag.
  window.addEventListener("keydown", event => {
    if (!portal || event.key !== "Escape" || event.defaultPrevented || document.querySelector(`${overlays}, .df-app.is-dragging`) || (event.target instanceof Element && event.target.closest(editable))) return;
    send({ type: "escape" });
  });
}
