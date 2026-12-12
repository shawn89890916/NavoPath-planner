import { useEffect, useRef, type ReactNode } from "react";
import type { ProductFeature } from "./productSite";

// The native workspace owns the available column; the parent owns document scrolling.
export function ProductStorySlot({ feature, children }: { feature: ProductFeature; children?: ReactNode }) {
  const host = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let previous = "";
    const update = () => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const guide = feature === "ai" ? document.querySelector<HTMLElement>(".df-product-click-guide") : null;
      const button = guide && document.querySelector(".df-ai-plan-title-icon.needs-demo-plan");
      if (guide && button) {
        const target = button.getBoundingClientRect();
        guide.style.setProperty("--guide-start-x", `${innerWidth / 2}px`);
        guide.style.setProperty("--guide-start-y", `${innerHeight / 2}px`);
        guide.style.setProperty("--guide-end-x", `${target.left + target.width / 2}px`);
        guide.style.setProperty("--guide-end-y", `${target.top + target.height / 2}px`);
        guide.dataset.ready = "true";
      }
      const headerHeight = document.querySelector(".df-header")?.getBoundingClientRect().height || 0;
      const next = JSON.stringify({ left, top, width, height, headerHeight });
      if (next === previous) return;
      previous = next;
      if (parent !== window) parent.postMessage({ channel: "navopath-product-demo", type: "story-layout", layout: { left, top, width, height, headerHeight } }, location.origin);
    };
    const observer = new ResizeObserver(update);
    observer.observe(element); addEventListener("resize", update); document.addEventListener("animationend", update, true); document.addEventListener("transitionend", update, true); update();
    return () => { observer.disconnect(); removeEventListener("resize", update); document.removeEventListener("animationend", update, true); document.removeEventListener("transitionend", update, true); };
  }, []);
  return <aside ref={host} className={`df-product-story df-product-story--${feature}`} aria-hidden={children ? undefined : true}>{children}</aside>;
}
