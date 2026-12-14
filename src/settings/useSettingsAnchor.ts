import { useLayoutEffect, type RefObject } from "react";
import type { SettingsTarget } from "../settingsNavigationCore";

export function useSettingsAnchor(ref: RefObject<HTMLDivElement | null>, target: SettingsTarget, inactive: boolean, scheme: string) {
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!pane || inactive) return;
    pane.scrollTop = 0;
    const id = target.anchor;
    if (!id) {
      if (document.activeElement?.closest(".df-settings-search-bar")) return;
      pane.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      return;
    }
    let frame = 0;
    const observer = new MutationObserver(schedule);
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!pane) return;
        const node = Array.from(pane.querySelectorAll<HTMLElement>("[data-settings-anchor]")).find((n) => n.dataset.settingsAnchor === id);
        if (!node) return;
        let waiting = false;
        for (let n: HTMLElement | null = node; n && n !== pane; n = n.parentElement) {
          if (n instanceof HTMLDetailsElement && !n.open) n.open = true;
          if (!n.classList.contains("df-settings-disclosure")) continue;
          const toggle = n.querySelector<HTMLButtonElement>(":scope > .df-settings-disclosure-toggle");
          if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
          if (!n.querySelector(":scope > .df-settings-disclosure-panel[data-settled]")) waiting = true;
        }
        if (waiting) return;
        if (!node.getClientRects().length) return;
        observer.disconnect();
        node.focus({ preventScroll: true });
        pane.scrollTop += node.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12;
      });
    }
    observer.observe(pane, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "aria-expanded", "data-settled", "data-settings-anchor"] });
    schedule();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, target, inactive, scheme]);
}
