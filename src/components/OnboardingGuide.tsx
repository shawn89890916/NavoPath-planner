import { useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import type { Language } from "../types";
import { CloseButton } from "./UiPrimitives";

const examples = {
  zh: ["整理桌面", "回复一条消息", "读两页书"],
  en: ["Tidy my desk", "Reply to a message", "Read two pages"],
};

export function useTaskExample(active: boolean, lang: Language, fieldRef?: RefObject<HTMLInputElement | null>) {
  return useCallback((field: HTMLInputElement | null) => {
    if (fieldRef) fieldRef.current = field;
    if (!field || !active) return;
    const placeholder = field.placeholder;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    let example = 0;
    let length = 0;
    let deleting = false;
    let blinks = 0;

    function tick() {
      if (!field || field.value) return;
      const text = examples[lang][example];
      field.dataset.taskExampleValue = text;
      if (!deleting && length === text.length && blinks < 6) {
        field.placeholder = text + (blinks % 2 === 0 ? "▏" : "");
        timer = window.setTimeout(tick, blinks++ === 0 ? 1000 : 135);
        return;
      }
      if (length === text.length) deleting = true;
      field.placeholder = text.slice(0, length) + "▏";
      const progress = length / text.length;
      let delay = deleting ? 20 + 26 * progress ** 2 : 39 + 45 * (2 * progress - 1) ** 2;
      if (deleting && length === 0) {
        example = (example + 1) % examples[lang].length;
        length = 0;
        deleting = false;
        blinks = 0;
        delay = 38;
      }
      length += deleting ? -1 : 1;
      timer = window.setTimeout(tick, delay);
    }

    function restart() {
      if (!field) return;
      window.clearTimeout(timer);
      if (field.value) {
        delete field.dataset.taskExample;
        delete field.dataset.taskExampleValue;
        field.placeholder = placeholder;
        return;
      }
      const text = examples[lang][example];
      field.dataset.taskExample = motion.matches ? "static" : "typing";
      field.dataset.taskExampleValue = text;
      if (motion.matches) {
        field.placeholder = text;
        return;
      }
      length = text.length;
      deleting = false;
      blinks = 0;
      tick();
    }

    field.addEventListener("input", restart);
    motion.addEventListener("change", restart);
    restart();
    const focusFrame = window.requestAnimationFrame(() => {
      if (field.getClientRects().length && !document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) {
        field.focus({ preventScroll: true });
      }
    });
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.clearTimeout(timer);
      delete field.dataset.taskExampleValue;
      motion.removeEventListener("change", restart);
      field.removeEventListener("input", restart);
      delete field.dataset.taskExample;
      field.placeholder = placeholder;
      if (fieldRef) fieldRef.current = null;
    };
  }, [active, fieldRef, lang]);
}

export function OnboardingCue({ anchor, targetSelector, followRow, followTimeline, lang, onClose, children }: {
  anchor?: RefObject<HTMLElement | null>;
  targetSelector?: string;
  followRow?: boolean;
  followTimeline?: boolean;
  lang: Language;
  onClose?: () => void;
  children: ReactNode;
}) {
  const cueRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const cue = cueRef.current;
    if (!cue || !anchor) return;
    const scope = targetSelector ? anchor.current : null;
    const findTarget = () => targetSelector ? scope?.querySelector<HTMLElement>(targetSelector) : anchor.current;
    const settingsHeader = scope?.closest(".df-utility-panel")?.querySelector(".df-utility-head");
    let panel: HTMLElement | null | undefined;
    const revealRow = () => {
      const target = followRow ? anchor.current : null;
      const row = target?.closest<HTMLElement>(".df-candidate-task-row") ?? target;
      const scroller = row?.closest<HTMLElement>(".df-candidate-list");
      if (!row || !scroller) return;
      const bounds = row.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      if (bounds.bottom > viewport.bottom) scroller.scrollTop += bounds.bottom - viewport.bottom + 8;
      else if (bounds.top < viewport.top) scroller.scrollTop += bounds.top - viewport.top - 8;
    };

    const update = () => {
      const target = findTarget();
      const box = target?.getBoundingClientRect();
      const clip = scope?.getBoundingClientRect()
        ?? target?.closest(followTimeline ? ".df-timeline-scroll" : ".df-candidate-list")?.getBoundingClientRect();
      const visibleTop = box ? Math.max(0, box.top, clip?.top ?? 0) : 0;
      const visibleBottom = box ? Math.min(window.innerHeight, box.bottom, clip?.bottom ?? window.innerHeight) : 0;
      const centered = !box || !box.width || visibleBottom <= visibleTop || box.right <= 0 || box.left >= window.innerWidth;
      if (centered) {
        if (followTimeline) {
          cue.dataset.centered = "true";
          delete cue.dataset.side;
          cue.style.removeProperty("left");
          cue.style.removeProperty("top");
        }
        cue.style.visibility = followTimeline ? "visible" : "hidden";
        return;
      }
      delete cue.dataset.centered;
      const width = cue.offsetWidth;
      const height = cue.offsetHeight;
      const minTop = scope ? Math.max(10, (settingsHeader?.getBoundingClientRect().bottom ?? clip?.top ?? 6) + 4) : 10;
      const maxBottom = scope && clip ? Math.min(window.innerHeight - 10, clip.bottom - 4) : window.innerHeight - 10;
      const drawerTop = panel?.classList.contains("is-mobile-candidates") ? panel.getBoundingClientRect().top : undefined;
      const topEdge = drawerTop !== undefined && drawerTop > height + 24 ? drawerTop : visibleTop;
      const canPlaceAbove = topEdge - minTop >= height + 15;
      const canPlaceBelow = maxBottom - visibleBottom >= height + 15;
      const side = window.innerWidth >= 540 && !scope && window.innerWidth - box.right >= 248 ? "right"
        : scope && clip && window.innerWidth >= 540 && box.left - clip.left >= width + 20 ? "left"
        : canPlaceAbove || (scope && !canPlaceBelow && topEdge - minTop > maxBottom - visibleBottom) ? "above" : "below";
      cue.dataset.side = side;
      const x = side === "right" ? box.right + 20 : side === "left" ? box.left - width - 20
        : Math.min(box.left + (box.width - width) / 2, window.innerWidth - width - 10);
      const midY = (visibleTop + visibleBottom) / 2;
      const y = side === "right" || side === "left" ? midY - height / 2
        : side === "above" ? topEdge - height - 15 : visibleBottom + 15;
      const left = Math.max(10, x);
      const top = Math.max(minTop, Math.min(y, maxBottom - height));
      cue.style.left = `${left}px`;
      cue.style.top = `${top}px`;
      cue.style.setProperty("--guide-arrow-y", `${Math.max(10, Math.min(midY - top, height - 10))}px`);
      cue.style.setProperty("--guide-arrow-x", `${Math.max(12, Math.min(box.left + box.width / 2 - left, width - 12))}px`);
      cue.style.visibility = "visible";
    };
    const observer = new ResizeObserver(update);
    observer.observe(cue);
    let observedTarget: HTMLElement | null | undefined;
    const observeTarget = () => {
      const target = findTarget();
      if (observedTarget === target) return;
      if (observedTarget) observer.unobserve(observedTarget);
      if (target) observer.observe(target);
      observedTarget = target;
      update();
    };
    const lazyContent = scope ? new MutationObserver(observeTarget) : null;
    if (scope) {
      observer.observe(scope);
      lazyContent?.observe(scope, { childList: true, subtree: true });
    }
    let openingDrawer = false;
    const afterDrawerTransition = (event: TransitionEvent) => {
      if (event.target !== panel) return;
      if (openingDrawer && event.propertyName === "transform") {
        openingDrawer = false;
        revealRow();
      }
      update();
    };
    revealRow();
    const afterInitialScroll = window.requestAnimationFrame(() => {
      observeTarget();
      const target = findTarget();
      const timeline = followTimeline ? target?.closest(".df-timeline-scroll") : null;
      if (timeline) observer.observe(timeline);
      panel = target?.closest<HTMLElement>(".df-candidate-panel");
      if (panel) {
        openingDrawer = Boolean(followRow && panel.classList.contains("is-mobile-candidates"));
        observer.observe(panel);
        panel.addEventListener("transitionend", afterDrawerTransition);
      }
      revealRow();
      update();
    });
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    update();
    return () => {
      lazyContent?.disconnect();
      observer.disconnect();
      cue.style.removeProperty("left");
      cue.style.removeProperty("top");
      cue.style.removeProperty("visibility");
      cue.style.removeProperty("--guide-arrow-x");
      cue.style.removeProperty("--guide-arrow-y");
      delete cue.dataset.centered;
      delete cue.dataset.side;
      window.cancelAnimationFrame(afterInitialScroll);
      panel?.removeEventListener("transitionend", afterDrawerTransition);
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
    };
  }, [anchor, targetSelector, followRow, followTimeline]);
  return <div ref={cueRef} className="df-workspace-guide-cue" data-centered={!anchor || undefined}>
    <div className="df-workspace-guide-copy" aria-live="polite">{children}</div>
    {onClose && <CloseButton label={lang === "zh" ? "关闭教程提示" : "Dismiss guide"} onClick={onClose} />}
  </div>;
}
