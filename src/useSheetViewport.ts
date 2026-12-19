import { useLayoutEffect, type RefObject } from "react";
import { observeAnchor, viewportBounds } from "./motion/anchor";

export function useSheetViewport(ref: RefObject<HTMLElement | null>, enabled = true) {
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!enabled || !panel) return;
    let previousHeight = 0;
    return observeAnchor([], () => {
      const bounds = viewportBounds();
      const height = bounds.bottom - bounds.top;
      panel.style.setProperty("--mobile-viewport-bottom", `${Math.max(0, window.innerHeight - bounds.bottom)}px`);
      panel.style.setProperty("--mobile-viewport-height", `${height}px`);
      panel.style.setProperty("--mobile-viewport-top", `${bounds.top}px`);
      if (previousHeight && height < previousHeight) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && panel.contains(active) && active.matches("input, textarea, select")) {
          active.scrollIntoView({ block: "nearest" });
        }
      }
      previousHeight = height;
    });
  }, [ref, enabled]);
}
