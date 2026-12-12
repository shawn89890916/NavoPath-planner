import { useEffect, useRef } from "react";
import type { Language } from "./types";
import type { FeatureCopy } from "./productSite";

export type StoryLayout = { left: number; top: number; width: number; height: number; headerHeight: number };
export type MenuBounds = Omit<StoryLayout, "headerHeight">;

export default function ProductStory({ lang, copy, layout, menu }: { lang: Language; copy: FeatureCopy; layout: StoryLayout | null; menu?: MenuBounds | null }) {
  const host = useRef<HTMLElement>(null);
  useEffect(() => {
    let pending = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      pending = 0;
      const element = host.current;
      if (!element) return;
      const focus = layout ? layout.top + layout.height / 2 : innerHeight / 2;
      for (const section of element.querySelectorAll<HTMLElement>("section")) {
        const content = section.firstElementChild as HTMLElement;
        section.style.setProperty("--story-sticky-top", `${focus - content.offsetHeight / 2}px`);
        const rect = content.getBoundingClientRect();
        const distance = Math.abs(rect.top + rect.height / 2 - focus);
        // Keep a broad reading zone; ease the text out only near the viewport edges.
        const focusHeight = innerHeight;
        const edge = Math.max(0, Math.min(1, (distance - focusHeight * .22) / (focusHeight * .30)));
        const fade = edge * edge * (3 - 2 * edge);
        const peakScale = Math.min(1.14, (element.clientWidth - 8) / content.offsetWidth);
        section.style.setProperty("--story-opacity", String(reduced.matches ? 1 : 1 - .86 * fade));
        section.style.setProperty("--story-scale", String(reduced.matches ? 1 : peakScale - (peakScale - .78) * fade));
        section.style.setProperty("--story-blur", `${reduced.matches ? 0 : 1.8 * fade}px`);
      }
      if (layout) {
        const rect = element.getBoundingClientRect();
        const top = Math.max(0, layout.headerHeight - rect.top), bottom = Math.min(rect.height, innerHeight - rect.top);
        const frame = menu && document.querySelector(".np-product-window iframe")?.getBoundingClientRect();
        if (menu && frame) {
          const left = Math.max(0, menu.left + frame.left - rect.left), right = Math.min(rect.width, menu.left + frame.left + menu.width - rect.left);
          const start = Math.max(top, menu.top + frame.top - rect.top), end = Math.min(bottom, menu.top + frame.top + menu.height - rect.top);
          // The native menu lives in the iframe; leave its rectangle above these notes.
          const hole = right > left && end > start ? ` M${left} ${start}H${right}V${end}H${left}Z` : "";
          element.style.clipPath = `path(evenodd, "M0 ${top}H${rect.width}V${bottom}H0Z${hole}")`;
        } else element.style.clipPath = `inset(${top}px 0 ${Math.max(0, rect.height - bottom)}px 0)`;
      } else element.style.clipPath = "none";
    };
    const schedule = () => { if (!pending) pending = requestAnimationFrame(update); };
    addEventListener("scroll", schedule, { passive: true }); addEventListener("resize", schedule); reduced.addEventListener("change", schedule); update();
    return () => { removeEventListener("scroll", schedule); removeEventListener("resize", schedule); reduced.removeEventListener("change", schedule); cancelAnimationFrame(pending); };
  }, [layout, copy, menu]);
  return <aside ref={host} className={`np-scroll-story${layout ? " np-scroll-story--inline" : ""}`} aria-label={lang === "zh" ? "功能概述" : "Feature Overview"}
    style={layout ? { width: layout.width, marginLeft: layout.left, paddingTop: `max(0px, calc(${layout.top + layout.height / 2}px - 19svh))`, paddingBottom: `max(0px, calc(100svh - ${layout.top + layout.height / 2}px - 19svh))` } : undefined}>
    {layout && <section><div><span className="np-story-scroll-cue">{lang === "zh" ? "向下滚动浏览详情" : "Scroll down to learn more"}<span aria-hidden="true">↓</span></span><h1>{copy.title}</h1><p>{copy.description}</p></div></section>}
    {copy.benefits.map(([title, description]) => <section key={title} className="np-story-step"><div><h2>{title}</h2><p>{description}</p></div></section>)}
  </aside>;
}
