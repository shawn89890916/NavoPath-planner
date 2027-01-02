import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language } from "../types";
import { anchorPlacement, viewportBounds } from "../motion/anchor";
import {
  SHORTCUTS,
  getChordShortcuts,
  groupShortcutsByScope,
  isApplePlatform,
  isTypingContext,
  normalizeShortcutKey,
  shortcutScopeLabel,
  type ShortcutDefinition,
} from "../utils/shortcuts";
import {
  getShortcutHabitProgress,
  recordShortcutKeyUsed,
  recordShortcutPointerClick,
  setShortcutNudgesMuted,
  subscribeShortcutHabits,
} from "../utils/shortcutHabits";
import { Button, CloseButton, Modal } from "./UiPrimitives";
import { UiCheckIcon } from "./UiIcons";
import { ShortcutKeys } from "./ShortcutKeys";
import "./ShortcutAssistLayer.css";

type TooltipState = {
  target: HTMLElement;
  label: string;
  keys?: string;
};

type AltBadgeItem = {
  id: string;
  left: number;
  top: number;
  text: string;
};

type AltBadgeSide = "left" | "right" | "top" | "bottom" | "corner-tr";
type SurfaceKind = "workspace" | "drawer" | "panel";

type ActiveSurface = {
  element: HTMLElement | null;
  kind: SurfaceKind;
};

type BadgeBox = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type AltKeyBadgeItem = {
  id: string;
  left: number;
  top: number;
  keys: string;
  side: AltBadgeSide;
};

function isFinePointer(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
}

function elMatches(el: Element | null | undefined, selector: string): boolean {
  return Boolean(el && typeof el.matches === "function" && el.matches(selector));
}

function elClosest(el: Element | null | undefined, selector: string): Element | null {
  if (!el || typeof el.closest !== "function") return null;
  return el.closest(selector);
}

function isElementVisibleInBounds(el: HTMLElement, bounds: DOMRect | BadgeBox): boolean {
  if (elClosest(el, '[aria-hidden="true"], [inert], [hidden]')) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return cx >= bounds.left && cx <= bounds.right && cy >= bounds.top && cy <= bounds.bottom;
}

function isElementUnoccluded(el: HTMLElement): boolean {
  if (typeof document.elementFromPoint !== "function") return true;
  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cx = Math.max(0, Math.min(vw - 1, rect.left + rect.width / 2));
  const cy = Math.max(0, Math.min(vh - 1, rect.top + rect.height / 2));
  const hit = document.elementFromPoint(cx, cy);
  if (!hit) return true;
  if (hit === el) return true;
  if (typeof el.contains === "function" && el.contains(hit)) return true;
  if (typeof hit.contains === "function" && hit.contains(el)) return true;
  if (elClosest(hit, ".ui-alt-overlay, .ui-shortcut-tooltip")) return true;
  return false;
}

function classifySurface(el: HTMLElement): SurfaceKind {
  if (elMatches(el, ".df-drawer") || elClosest(el, ".df-drawer")) return "drawer";
  if (elMatches(el, ".df-utility-panel, .df-proactive-center, .df-command-palette, .df-ai-panel-reference")) return "panel";
  return "drawer";
}

function resolveActiveSurface(): ActiveSurface {
  const vp: BadgeBox = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const modals = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
    .filter((el) => !elMatches(el, ".ui-shortcut-modal") && isElementVisibleInBounds(el, vp));
  if (modals.length > 0) {
    const top = modals[modals.length - 1];
    return { element: top, kind: classifySurface(top) };
  }
  const orderedSelectors: Array<[string, SurfaceKind]> = [
    [".df-drawer", "drawer"],
    [".df-command-palette", "panel"],
    [".df-proactive-center", "panel"],
    [".df-utility-panel", "panel"],
  ];
  for (const [selector, kind] of orderedSelectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && isElementVisibleInBounds(el, vp)) return { element: el, kind };
  }
  const aiPanel = document.querySelector<HTMLElement>(".df-ai-panel-reference");
  if (aiPanel && isElementVisibleInBounds(aiPanel, vp)) {
    const docked = elMatches(aiPanel, ".is-docked");
    const activeEl = typeof document.activeElement !== "undefined" ? document.activeElement : null;
    const focusedInside = Boolean(activeEl && typeof aiPanel.contains === "function" && aiPanel.contains(activeEl));
    if (!docked || focusedInside) return { element: aiPanel, kind: "panel" };
  }
  return { element: null, kind: "workspace" };
}

function resolveAltTargets(surface: HTMLElement | null): HTMLElement[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vp: BadgeBox = { left: 0, top: 0, right: vw, bottom: vh };

  if (surface) {
    const settingsRail = elMatches(surface, ".df-settings-rail")
      ? surface
      : surface.querySelector<HTMLElement>(".df-settings-rail");
    if (settingsRail && isElementVisibleInBounds(settingsRail, vp)) {
      const railRect = settingsRail.getBoundingClientRect();
      const items = Array.from(settingsRail.querySelectorAll<HTMLElement>('[data-alt-select="settings-nav"]'))
        .filter((el) => isElementVisibleInBounds(el, railRect) && isElementUnoccluded(el));
      if (items.length) return items.slice(0, 9);
    }

    const notifications = Array.from(surface.querySelectorAll<HTMLElement>('[data-alt-select="notification"]'))
      .filter((el) => isElementVisibleInBounds(el, vp) && isElementUnoccluded(el));
    if (notifications.length) return notifications.slice(0, 9);

    const drawerItems = Array.from(surface.querySelectorAll<HTMLElement>('[data-alt-select="drawer-item"]'))
      .filter((el) => isElementVisibleInBounds(el, vp) && isElementUnoccluded(el));
    if (drawerItems.length) return drawerItems.slice(0, 9);

    return [];
  }

  const settingsRail = document.querySelector<HTMLElement>(".df-settings-rail");
  if (settingsRail && isElementVisibleInBounds(settingsRail, vp)) {
    const railRect = settingsRail.getBoundingClientRect();
    const items = Array.from(settingsRail.querySelectorAll<HTMLElement>('[data-alt-select="settings-nav"]'))
      .filter((el) => isElementVisibleInBounds(el, railRect) && isElementUnoccluded(el));
    if (items.length) return items.slice(0, 9);
  }

  const candidateList = document.querySelector<HTMLElement>(".df-candidate-list");
  if (candidateList && isElementVisibleInBounds(candidateList, vp)) {
    const listRect = candidateList.getBoundingClientRect();
    const clipped: BadgeBox = {
      left: Math.max(0, listRect.left),
      top: Math.max(0, listRect.top),
      right: Math.min(vw, listRect.right),
      bottom: Math.min(vh, listRect.bottom),
    };
    const items = Array.from(candidateList.querySelectorAll<HTMLElement>('[data-alt-select="candidate"]'))
      .filter((el) => isElementVisibleInBounds(el, clipped) && isElementUnoccluded(el));
    if (items.length) return items.slice(0, 9);
  }

  const timeline = typeof document.getElementById === "function" ? document.getElementById("df-execute-timeline") : null;
  if (timeline && isElementVisibleInBounds(timeline, vp)) {
    const timelineRect = timeline.getBoundingClientRect();
    const items = Array.from(timeline.querySelectorAll<HTMLElement>('[data-alt-select="timeline"]'))
      .filter((el) => isElementVisibleInBounds(el, timelineRect) && isElementUnoccluded(el))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.top - rb.top || ra.left - rb.left;
      });
    if (items.length) return items.slice(0, 9);
  }

  return [];
}

function isAltKeyEvent(e: KeyboardEvent): boolean {
  return e.key === "Alt" || e.key === "AltGraph" || e.code === "AltLeft" || e.code === "AltRight";
}

function estimateKeyBadgeSize(keys: string): { w: number; h: number } {
  const normalized = keys.trim();
  if (/\s+then\s+/i.test(normalized)) {
    const parts = normalized.split(/\s+then\s+/i);
    return { w: parts.reduce((sum, p) => sum + Math.max(16, p.length * 7 + 8), 0) + (parts.length - 1) * 14 + 6, h: 16 };
  }
  const display = normalized.replace(/Ctrl\/Cmd/g, "Ctrl").replace(/\s+\/\s+/g, "/");
  return { w: Math.max(18, display.length * 7 + 12), h: 16 };
}

function computeBadgeBox(left: number, top: number, side: AltBadgeSide, w: number, h: number): BadgeBox {
  if (side === "left") return { left: left - w, top: top - h / 2, right: left, bottom: top + h / 2 };
  if (side === "right") return { left, top: top - h / 2, right: left + w, bottom: top + h / 2 };
  if (side === "top") return { left: left - w / 2, top: top - h - 2, right: left + w / 2, bottom: top - 2 };
  if (side === "corner-tr") return { left: left - w, top: top - h / 2, right: left, bottom: top + h / 2 };
  return { left: left - w / 2, top: top + 2, right: left + w / 2, bottom: top + h + 2 };
}

function boxesOverlap(a: BadgeBox, b: BadgeBox, margin = 3): boolean {
  return a.left < b.right + margin && a.right + margin > b.left && a.top < b.bottom + margin && a.bottom + margin > b.top;
}

function insideViewport(box: BadgeBox, vw: number, vh: number): boolean {
  return box.left >= 6 && box.right <= vw - 6 && box.top >= 6 && box.bottom <= vh - 6;
}

function anchorForSide(rect: DOMRect, side: AltBadgeSide): { left: number; top: number; side: AltBadgeSide } {
  if (side === "left") return { left: rect.left - 6, top: rect.top + rect.height / 2, side };
  if (side === "right") return { left: rect.right + 4, top: rect.top + rect.height / 2, side };
  if (side === "top") return { left: rect.left + rect.width / 2, top: rect.top - 2, side };
  if (side === "corner-tr") return { left: rect.right - 2, top: rect.top, side };
  return { left: rect.left + rect.width / 2, top: rect.bottom, side };
}

function preferredSideForControl(el: HTMLElement, rect: DOMRect, vh: number): AltBadgeSide {
  const explicit = el.dataset.shortcutBadgeSide;
  if (explicit === "left" || explicit === "right" || explicit === "top" || explicit === "bottom" || explicit === "corner-tr") return explicit;
  if (elMatches(el, ".df-date-arrow.left")) return "right";
  if (elMatches(el, ".df-date-arrow.right")) return "left";
  if (elClosest(el, ".df-view-switch-vertical") || elMatches(el, ".df-add-fab, .df-ai-fab, .df-detail-close")) return "left";
  if (rect.bottom > vh - 46) return "top";
  return "bottom";
}

function collectAltControlBadges(surface: HTMLElement | null, reserved: BadgeBox[]): AltKeyBadgeItem[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vp: BadgeBox = { left: 0, top: 0, right: vw, bottom: vh };
  const result: AltKeyBadgeItem[] = [];
  const seenKeys = new Set<string>();
  const placed: BadgeBox[] = [
    ...reserved,
    // Keep clear of the bottom hint bar
    { left: Math.max(0, vw / 2 - 280), top: vh - 52, right: Math.min(vw, vw / 2 + 280), bottom: vh },
  ];
  const root: Document | HTMLElement = surface ?? document;
  // Collect interactive button rects (shrunk by 2px inset) so badges avoid covering sibling buttons.
  const controlObstacles: Array<{ el: HTMLElement; box: BadgeBox }> = [];
  const interactive = Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"], [role="tab"], [data-shortcut-keys], a[href]'));
  for (const node of interactive) {
    if (!isElementVisibleInBounds(node, vp)) continue;
    const r = node.getBoundingClientRect();
    if (r.width <= 4 || r.height <= 4) continue;
    if (r.width > vw * 0.5 && r.height > 120) continue;
    controlObstacles.push({
      el: node,
      box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
    });
  }
  const controls = Array.from(root.querySelectorAll<HTMLElement>("[data-shortcut-keys]"));
  for (const el of controls) {
    if (!isElementVisibleInBounds(el, vp) || !isElementUnoccluded(el)) continue;
    const keys = el.dataset.shortcutKeys;
    if (!keys || seenKeys.has(keys)) continue;
    seenKeys.add(keys);
    const rect = el.getBoundingClientRect();
    const { w, h } = estimateKeyBadgeSize(keys);
    const preferred = preferredSideForControl(el, rect, vh);
    const inTopbar = Boolean(elClosest(el, ".df-toolbar-flow")) || (rect.top < 48 && rect.height <= 52 && !elMatches(el, ".df-detail-close"));
    const sideOrder: AltBadgeSide[] = inTopbar
      ? ["bottom"]
      : preferred === "corner-tr"
        ? (["corner-tr", "top", "left", "right"] as AltBadgeSide[])
        : ([preferred, "top", "bottom", "left", "right"] as AltBadgeSide[]).filter((s, i, arr) => arr.indexOf(s) === i);
    const collidesControl = (box: BadgeBox, side: AltBadgeSide) => controlObstacles.some((obs) => {
      if (side === "corner-tr" && (obs.el === el || (typeof el.contains === "function" && el.contains(obs.el)) || (typeof obs.el.contains === "function" && obs.el.contains(el)))) {
        return false;
      }
      if (obs.el === el && side === "corner-tr") return false;
      return boxesOverlap(box, obs.box, 2);
    });
    let chosen: { left: number; top: number; side: AltBadgeSide; box: BadgeBox } | null = null;
    for (const side of sideOrder) {
      const base = anchorForSide(rect, side);
      const offsets = inTopbar
        ? [{ dx: 0, dy: 0 }, { dx: -16, dy: 0 }, { dx: -28, dy: 0 }, { dx: -40, dy: 0 }, { dx: 0, dy: 19 }, { dx: 16, dy: 0 }, { dx: 0, dy: 38 }]
        : side === "corner-tr"
          ? [{ dx: 0, dy: 0 }, { dx: -18, dy: 0 }, { dx: 0, dy: -6 }]
          : side === "left" || side === "right"
            ? [{ dx: 0, dy: 0 }, { dx: 0, dy: -20 }, { dx: 0, dy: 20 }]
            : [{ dx: 0, dy: 0 }, { dx: -22, dy: 0 }, { dx: 22, dy: 0 }, { dx: 0, dy: side === "top" ? -18 : 18 }];
      for (const { dx, dy } of offsets) {
        const left = base.left + dx;
        const top = base.top + dy;
        const box = computeBadgeBox(left, top, side, w, h);
        if (!insideViewport(box, vw, vh)) continue;
        if (placed.some((other) => boxesOverlap(box, other, 3))) continue;
        if (collidesControl(box, side)) continue;
        chosen = { left, top, side, box };
        break;
      }
      if (chosen) break;
    }
    if (!chosen) continue;
    placed.push(chosen.box);
    result.push({
      id: `${keys}-${Math.round(rect.left)}-${Math.round(rect.top)}`,
      left: chosen.left,
      top: chosen.top,
      keys,
      side: chosen.side,
    });
  }
  return result;
}

function controlMatchesAltKey(keys: string, rawKey: string, shiftKey: boolean): boolean {
  const upper = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
  const parts = keys.split(/\s+\/\s+/);
  for (const part of parts) {
    const trimmed = part.trim();
    if (/^Ctrl\/Cmd/i.test(trimmed) || /then/i.test(trimmed) || trimmed === "Esc" || trimmed === "Delete" || trimmed === "Space") continue;
    if (/^Shift\+/i.test(trimmed)) {
      if (shiftKey && trimmed.slice(6).toUpperCase() === upper) return true;
      continue;
    }
    if (trimmed === "#" && rawKey === "#") return true;
    if (trimmed === "?" && rawKey === "?") return true;
    if (!shiftKey && trimmed.length === 1 && trimmed.toUpperCase() === upper) return true;
  }
  return false;
}

function triggerMatchingAltControl(e: KeyboardEvent, surface: HTMLElement | null, onOpenCheatsheet: () => void): boolean {
  const rawKey = normalizeShortcutKey(e);
  if (rawKey === "?") {
    e.preventDefault();
    e.stopPropagation();
    onOpenCheatsheet();
    return true;
  }
  if (!surface && !e.shiftKey && rawKey.toLowerCase() === "g") {
    e.preventDefault();
    e.stopPropagation();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "g", code: "KeyG", bubbles: true, cancelable: true }));
    return true;
  }
  const vp: BadgeBox = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const root: Document | HTMLElement = surface ?? document;
  const controls = Array.from(root.querySelectorAll<HTMLElement>("[data-shortcut-keys]"));
  for (const el of controls) {
    if (!isElementVisibleInBounds(el, vp) || !isElementUnoccluded(el)) continue;
    const keys = el.dataset.shortcutKeys;
    if (!keys || !controlMatchesAltKey(keys, rawKey, e.shiftKey)) continue;
    e.preventDefault();
    e.stopPropagation();
    if (el.dataset.shortcutId) recordShortcutKeyUsed(el.dataset.shortcutId);
    if (keys === "[ / ]" && (rawKey === "[" || rawKey === "]")) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: rawKey, code: e.code, bubbles: true, cancelable: true }));
      return true;
    }
    const inputInside = el.querySelector<HTMLInputElement>("input");
    if (inputInside && !elMatches(el, "button")) {
      inputInside.focus?.();
      return true;
    }
    el.focus?.({ preventScroll: true });
    el.click?.();
    return true;
  }
  return false;
}

function activateAltTarget(el: HTMLElement): void {
  el.scrollIntoView?.({ block: "nearest" });
  const scope = el.dataset?.altSelect;
  if (scope === "drawer-item") {
    const input = el.querySelector<HTMLInputElement>(".df-subtask-title-input");
    if (input) {
      input.focus?.({ preventScroll: true });
      return;
    }
  }
  const focusTarget = el.matches("button, a, [tabindex]")
    ? el
    : el.querySelector<HTMLElement>("article[tabindex], button:not(.df-block-check):not(.df-duration-pill)") || el;
  if ((scope === "candidate" || scope === "timeline") && focusTarget.matches?.("article[tabindex], .df-time-block[data-task-id]")) {
    const alreadyFocused = typeof document !== "undefined" && document.activeElement === focusTarget;
    focusTarget.focus?.({ preventScroll: true });
    if (alreadyFocused) {
      focusTarget.click?.();
    } else if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent("navopath:kbd-select", { detail: { scope, element: focusTarget } }));
    }
    return;
  }
  focusTarget.focus?.({ preventScroll: true });
  focusTarget.click?.();
}

export default function ShortcutAssistLayer({
  lang,
  cheatsheetOpen,
  activeChord,
  kbdSelection,
  placing,
  onCloseCheatsheet,
  onOpenCheatsheet,
  onOpenSettingsShortcuts,
}: {
  lang: Language;
  cheatsheetOpen: boolean;
  activeChord?: "G" | null;
  kbdSelection?: { scope: "candidate" | "timeline"; title: string; scheduled: boolean } | null;
  placing?: boolean;
  onCloseCheatsheet: () => void;
  onOpenCheatsheet: () => void;
  onOpenSettingsShortcuts: () => void;
}) {
  const zh = lang === "zh";
  const apple = isApplePlatform();
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const showTimerRef = useRef<number | null>(null);
  const warmUntilRef = useRef(0);

  const [altOverlay, setAltOverlay] = useState<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[]; surfaceKind: SurfaceKind } | null>(null);
  const altOverlayRef = useRef<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[]; surfaceKind: SurfaceKind } | null>(null);
  const altTimerRef = useRef<number | null>(null);
  const altConsumedRef = useRef(false);
  const voiceHudActiveRef = useRef(false);
  const voiceHudGraceUntilRef = useRef(0);
  altOverlayRef.current = altOverlay;

  const [nudge, setNudge] = useState<ShortcutDefinition | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const nudgeHoverRef = useRef(false);

  const [showKbdBar, setShowKbdBar] = useState(false);
  const lastKbdBarShownRef = useRef(0);
  const kbdBarShowTimerRef = useRef<number | null>(null);
  const kbdBarHideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (kbdBarShowTimerRef.current !== null) { window.clearTimeout(kbdBarShowTimerRef.current); kbdBarShowTimerRef.current = null; }
      if (kbdBarHideTimerRef.current !== null) { window.clearTimeout(kbdBarHideTimerRef.current); kbdBarHideTimerRef.current = null; }
    };
    const isKbdMode = !document.documentElement?.dataset || document.documentElement.dataset.inputModality === "keyboard";
    if (!kbdSelection || !isKbdMode || altOverlay || activeChord || placing || nudge || cheatsheetOpen) {
      clearTimers();
      setShowKbdBar(false);
      return;
    }
    if (Date.now() - lastKbdBarShownRef.current < 90_000) return;
    clearTimers();
    kbdBarShowTimerRef.current = window.setTimeout(() => {
      kbdBarShowTimerRef.current = null;
      lastKbdBarShownRef.current = Date.now();
      setShowKbdBar(true);
      kbdBarHideTimerRef.current = window.setTimeout(() => {
        kbdBarHideTimerRef.current = null;
        setShowKbdBar(false);
      }, 3200);
    }, 500);
    return clearTimers;
  }, [kbdSelection, altOverlay, activeChord, placing, nudge, cheatsheetOpen]);

  const [cheatsheetQuery, setCheatsheetQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [progress, setProgress] = useState(() => getShortcutHabitProgress());
  useEffect(() => subscribeShortcutHabits(() => setProgress(getShortcutHabitProgress())), []);

  useEffect(() => {
    if (cheatsheetOpen) {
      window.requestAnimationFrame?.(() => searchInputRef.current?.focus());
    } else {
      setCheatsheetQuery("");
    }
  }, [cheatsheetOpen]);

  // 0. Track pointer vs keyboard input modality so focus outlines only appear on keyboard navigation.
  useEffect(() => {
    const root = document.documentElement;
    if (!root?.dataset) return;
    root.dataset.inputModality = "pointer";
    const onPointer = () => { root.dataset.inputModality = "pointer"; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") root.dataset.inputModality = "keyboard";
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // 1. NavoPath rounded hover/focus tooltip (fine pointers only) — replaces native title tooltips
  useEffect(() => {
    if (!isFinePointer()) return;
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };
    const hide = () => {
      clearTimer();
      setTooltip(null);
    };
    const stashedTitles = new WeakMap<HTMLElement, string>();
    const restoreTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = stashedTitles.get(el);
      if (saved !== undefined) {
        el.setAttribute("title", saved);
        stashedTitles.delete(el);
      }
    };
    const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const isRedundant = (target: HTMLElement, tip: string, hasKeys: boolean) => {
      if (target.closest("[data-no-tooltip='true'], [data-manual-guide-open='true'], [data-post-update-banner][data-expanded='true']")) return true;
      if (hasKeys) return false;
      const t = norm(tip);
      if (!t) return true;
      const visible = norm(target.textContent || "");
      const truncated = target.scrollWidth > target.clientWidth + 2;
      if (visible && !truncated && (visible === t || visible.includes(t) || t === "更新提示" && visible.includes("更新"))) return true;
      if (!truncated && (target.matches(".df-all-day-block, .df-block-project, .df-task-block-check") && (!visible || visible === t || t.includes(visible)))) return true;
      return false;
    };
    const tipOf = (target: HTMLElement) => {
      if (target.dataset.shortcutTip) return { label: target.dataset.shortcutTip, keys: target.dataset.shortcutKeys };
      if (target.dataset.tooltip) return { label: target.dataset.tooltip, keys: undefined };
      const nativeTitle = stashedTitles.get(target) ?? target.getAttribute("title") ?? "";
      return { label: nativeTitle, keys: undefined };
    };
    const TIP_SELECTOR = "[data-shortcut-tip], [data-tooltip], [title], [data-np-title-active]";
    const scheduleShow = (target: HTMLElement, immediate: boolean) => {
      const { label, keys } = tipOf(target);
      if (!label || isRedundant(target, label, Boolean(keys))) { hide(); return; }
      clearTimer();
      if (immediate || Date.now() < warmUntilRef.current) {
        warmUntilRef.current = Date.now() + 400;
        setTooltip({ target, label, keys });
        return;
      }
      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null;
        if (!target.isConnected) return;
        warmUntilRef.current = Date.now() + 400;
        setTooltip({ target, label, keys });
      }, 320);
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      const target = (e.target as Element | null)?.closest<HTMLElement>(TIP_SELECTOR);
      if (!target) return;
      if (target.hasAttribute("title")) {
        const val = target.getAttribute("title") || "";
        if (val) {
          stashedTitles.set(target, val);
          target.setAttribute("data-np-title-active", "1");
          target.removeAttribute("title");
        }
      }
      scheduleShow(target, false);
    };
    const onOut = (e: PointerEvent) => {
      const from = (e.target as Element | null)?.closest<HTMLElement>(TIP_SELECTOR);
      if (!from) return;
      const to = (e.relatedTarget as Element | null)?.closest<HTMLElement>(TIP_SELECTOR);
      if (to === from) return;
      if (from.hasAttribute("data-np-title-active")) {
        from.removeAttribute("data-np-title-active");
        restoreTitle(from);
      }
      hide();
      if (to) scheduleShow(to, true);
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = (e.target as Element | null)?.closest<HTMLElement>("[data-shortcut-tip], [data-tooltip]");
      if (target && target.matches(":focus-visible") && document.documentElement?.dataset?.inputModality === "keyboard") scheduleShow(target, true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", hide, true);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearTimer();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", hide, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!tooltip || !el) return;
    if (!tooltip.target.isConnected) { setTooltip(null); return; }
    const rect = tooltip.target.getBoundingClientRect();
    const bounds = viewportBounds();
    const pos = anchorPlacement(rect, bounds, el.offsetWidth, el.offsetHeight, 6, 8);
    el.style.left = `${Math.max(bounds.left + 8, Math.min(rect.left + rect.width / 2 - el.offsetWidth / 2, bounds.right - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(bounds.top + 8, Math.min(pos.top, bounds.bottom - el.offsetHeight - 8))}px`;
  }, [tooltip]);

  // 2. Codex-style hold-Alt numbered quick-select + key-tip overlay
  useEffect(() => {
    const clearAltTimer = () => {
      if (altTimerRef.current !== null) {
        window.clearTimeout(altTimerRef.current);
        altTimerRef.current = null;
      }
    };
    const hideAlt = () => {
      clearAltTimer();
      altOverlayRef.current = null;
      setAltOverlay(null);
    };
    const showAltNow = () => {
      if (cheatsheetOpen || voiceHudActiveRef.current || Date.now() < voiceHudGraceUntilRef.current) return;
      const prefix = apple ? "⌥+" : "Alt+";
      const active = resolveActiveSurface();
      const targets = resolveAltTargets(active.element);
      const items: AltBadgeItem[] = targets.map((el, index) => {
        const rect = el.getBoundingClientRect();
        return {
          id: `${index}-${Math.round(rect.left)}-${Math.round(rect.top)}`,
          left: Math.max(8, Math.min(window.innerWidth - 52, rect.left + 8)),
          top: Math.max(10, Math.min(window.innerHeight - 10, rect.top)),
          text: `${prefix}${index + 1}`,
        };
      });
      const reservedItems: BadgeBox[] = items.map((item) => ({
        left: item.left,
        top: item.top - 8,
        right: item.left + Math.max(32, item.text.length * 6 + 8),
        bottom: item.top + 8,
      }));
      const controls = collectAltControlBadges(active.element, reservedItems);
      if (items.length || controls.length || active.kind !== "workspace") {
        setTooltip(null);
        const nextOverlay = { items, controls, surfaceKind: active.kind };
        altOverlayRef.current = nextOverlay;
        setAltOverlay(nextOverlay);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey) {
        hideAlt();
        return;
      }
      if (isAltKeyEvent(e)) {
        if (voiceHudActiveRef.current || Date.now() < voiceHudGraceUntilRef.current) {
          hideAlt();
          return;
        }
        e.preventDefault();
        if (!e.repeat && !altOverlayRef.current && altTimerRef.current === null) {
          altConsumedRef.current = false;
          altTimerRef.current = window.setTimeout(() => {
            altTimerRef.current = null;
            showAltNow();
          }, 130);
        }
        return;
      }
      if (e.altKey) {
        // Reserve Alt+N (or configured voice HUD hotkey) for the Voice-to-AI HUD.
        if (!e.shiftKey && normalizeShortcutKey(e).toLowerCase() === "n") {
          hideAlt();
          return;
        }
        // Keep the overlay alive when the user presses Shift while holding Alt (for Shift+A, #, ?).
        if (e.key === "Shift" || e.code === "ShiftLeft" || e.code === "ShiftRight") return;
        if (isTypingContext(e.target) && (apple || !altOverlayRef.current)) {
          hideAlt();
          return;
        }
        const active = resolveActiveSurface();
        const digitMatch = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
        if (digitMatch && !e.shiftKey) {
          const index = Number(digitMatch[1]) - 1;
          const targets = resolveAltTargets(active.element);
          const chosen = targets[index];
          if (chosen) {
            e.preventDefault();
            e.stopPropagation();
            altConsumedRef.current = true;
            hideAlt();
            activateAltTarget(chosen);
            recordShortcutKeyUsed("alt-select");
            return;
          }
        }
        if (triggerMatchingAltControl(e, active.element, onOpenCheatsheet)) {
          altConsumedRef.current = true;
          hideAlt();
          return;
        }
        hideAlt();
        return;
      }
      if (isTypingContext(e.target)) {
        hideAlt();
        return;
      }
      if (e.shiftKey) {
        hideAlt();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isAltKeyEvent(e)) {
        if (voiceHudActiveRef.current || Date.now() < voiceHudGraceUntilRef.current) {
          hideAlt();
          return;
        }
        e.preventDefault();
        altConsumedRef.current = false;
        hideAlt();
      }
    };
    const onPointerDown = () => hideAlt();
    const onBlur = () => {
      altConsumedRef.current = false;
      hideAlt();
    };
    const onVisibility = () => {
      if (document.hidden) onBlur();
    };
    const offVoiceHud = window.desktopApi?.voiceHud?.onState?.((s) => {
      if (s?.active) {
        voiceHudActiveRef.current = true;
        hideAlt();
      } else {
        voiceHudActiveRef.current = false;
        voiceHudGraceUntilRef.current = Date.now() + 350;
      }
    });
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearAltTimer();
      offVoiceHud?.();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [apple, cheatsheetOpen, onOpenCheatsheet]);

  // 3. Gentle habit-builder nudge on repeated mouse clicks of shortcut-enabled controls
  useEffect(() => {
    if (!isFinePointer()) return;
    const clearNudgeTimer = () => {
      if (nudgeTimerRef.current !== null) {
        window.clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = null;
      }
    };
    const scheduleDismiss = () => {
      clearNudgeTimer();
      nudgeTimerRef.current = window.setTimeout(() => {
        if (!nudgeHoverRef.current) setNudge(null);
      }, 4500);
    };
    const onClick = (e: MouseEvent) => {
      if (e.detail <= 0) return;
      const target = (e.target as Element | null)?.closest<HTMLElement>("[data-shortcut-id]");
      const id = target?.dataset.shortcutId;
      if (!id) return;
      if (document.querySelector('.df-toast, [aria-modal="true"]')) return;
      const candidate = recordShortcutPointerClick(id);
      if (candidate) {
        setNudge(candidate);
        scheduleDismiss();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => {
      clearNudgeTimer();
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const filteredGroups = useMemo(() => {
    const q = cheatsheetQuery.trim().toLowerCase();
    const list = q
      ? SHORTCUTS.filter((s) => {
          const scopeText = `${shortcutScopeLabel(s.scope, "zh")} ${shortcutScopeLabel(s.scope, "en")}`.toLowerCase();
          return (
            s.labelZh.toLowerCase().includes(q)
            || s.labelEn.toLowerCase().includes(q)
            || s.keys.join(" ").toLowerCase().includes(q)
            || scopeText.includes(q)
          );
        })
      : SHORTCUTS;
    return groupShortcutsByScope(list);
  }, [cheatsheetQuery]);

  if (typeof document === "undefined") return null;

  const altLabel = apple ? "Option" : "Alt";
  const chordItems = activeChord === "G" ? getChordShortcuts("G") : [];

  return (
    <>
      {tooltip && !altOverlay && !activeChord && createPortal(
        <div ref={tooltipRef} role="tooltip" className="ui-shortcut-tooltip">
          <span>{tooltip.label}</span>
          {tooltip.keys && <ShortcutKeys combo={tooltip.keys} />}
        </div>,
        document.body,
      )}

      {altOverlay && createPortal(
        <div className="ui-alt-overlay" aria-hidden="true">
          {altOverlay.items.map((item) => (
            <span key={item.id} className="ui-alt-badge" style={{ left: item.left, top: item.top }}>{item.text}</span>
          ))}
          {altOverlay.controls.map((ctrl) => (
            <span key={ctrl.id} className="ui-alt-key-badge" data-side={ctrl.side} style={{ left: ctrl.left, top: ctrl.top }}>
              <ShortcutKeys combo={ctrl.keys} />
            </span>
          ))}
          <div className="ui-alt-hint-bar">
            {altOverlay.surfaceKind === "drawer" ? (
              <>
                <ShortcutKeys combo="Esc" />
                <span>{zh ? "关闭 ·" : "Close ·"}</span>
                <ShortcutKeys combo="X" />
                <span>{zh ? "完成 ·" : "Done ·"}</span>
                <ShortcutKeys combo="1–3" />
                <span>{zh ? "优先级 ·" : "Priority ·"}</span>
                <ShortcutKeys combo="S" />
                <span>{zh ? "安排 ·" : "Schedule ·"}</span>
                <ShortcutKeys combo="A" />
                <span>{zh ? "子任务 ·" : "Subtask ·"}</span>
                <ShortcutKeys combo="?" />
                <span>{zh ? "全部快捷键" : "All"}</span>
              </>
            ) : altOverlay.surfaceKind === "panel" ? (
              <>
                <ShortcutKeys combo="Esc" />
                <span>{zh ? "关闭 ·" : "Close ·"}</span>
                <ShortcutKeys combo="/" />
                <span>{zh ? "聚焦输入/搜索 ·" : "Focus input/search ·"}</span>
                <ShortcutKeys combo="↑↓" />
                <span>{zh ? "浏览 ·" : "Navigate ·"}</span>
                <ShortcutKeys combo="?" />
                <span>{zh ? "全部快捷键" : "All shortcuts"}</span>
              </>
            ) : (
              <>
                <ShortcutKeys combo={`${altLabel}+1–9`} />
                <span>{zh ? "选中（再按打开）·" : "Select (twice to open) ·"}</span>
                <ShortcutKeys combo="G" />
                <span>{zh ? "跳转 ·" : "Go to ·"}</span>
                <ShortcutKeys combo="?" />
                <span>{zh ? "全部快捷键" : "All shortcuts"}</span>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}

      {activeChord && !altOverlay && !cheatsheetOpen && createPortal(
        <div className="ui-chord-bar" role="status" aria-live="polite">
          <span className="ui-chord-lead">
            <ShortcutKeys combo={activeChord} />
            <span className="ui-kbd-then">→</span>
          </span>
          <span className="ui-chord-items">
            {chordItems.map((item) => {
              const second = item.keys[0]?.split(/\s+then\s+/i)[1] || "";
              const shortZh = item.labelZh.replace(/^(回到|聚焦|切换|打开)/, "");
              const shortEn = item.labelEn.replace(/^Go to\s+/i, "");
              return (
                <span key={item.id} className="ui-chord-chip">
                  <kbd className="ui-kbd">{second}</kbd>
                  <span>{zh ? shortZh : shortEn}</span>
                </span>
              );
            })}
          </span>
        </div>,
        document.body,
      )}

      {showKbdBar && kbdSelection && !altOverlay && !activeChord && !placing && !nudge && !cheatsheetOpen && createPortal(
        <div className="ui-kbd-action-bar" role="status" aria-live="polite">
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">S</kbd><span>{kbdSelection.scheduled ? (zh ? "移动" : "Move") : (zh ? "排程" : "Schedule")}</span></span>
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">X</kbd><span>{zh ? "完成" : "Done"}</span></span>
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">P</kbd><span>{zh ? "优先级" : "Priority"}</span></span>
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">[</kbd><kbd className="ui-kbd">]</kbd><span>{zh ? "时长" : "Dur"}</span></span>
          {kbdSelection.scheduled && <span className="ui-kbd-action-chip"><kbd className="ui-kbd">U</kbd><span>{zh ? "取消安排" : "Unsched"}</span></span>}
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">F</kbd><span>{zh ? "计时" : "Timer"}</span></span>
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">Enter</kbd><span>{zh ? "详情" : "Open"}</span></span>
          <span className="ui-kbd-action-chip"><kbd className="ui-kbd">.</kbd><span>{zh ? "菜单" : "Menu"}</span></span>
        </div>,
        document.body,
      )}

      {nudge && !altOverlay && !activeChord && !cheatsheetOpen && createPortal(
        <div
          className="ui-shortcut-nudge"
          role="status"
          aria-live="polite"
          onMouseEnter={() => { nudgeHoverRef.current = true; }}
          onMouseLeave={() => {
            nudgeHoverRef.current = false;
            if (nudgeTimerRef.current !== null) window.clearTimeout(nudgeTimerRef.current);
            nudgeTimerRef.current = window.setTimeout(() => setNudge(null), 1800);
          }}
        >
          <span className="ui-shortcut-nudge-copy">
            <span>{zh ? "下次可按" : "Tip: press"}</span>
            <ShortcutKeys combo={nudge.keys[0]} />
            <span>{zh ? nudge.labelZh : nudge.labelEn}</span>
          </span>
          <span className="ui-shortcut-nudge-actions">
            <Button variant="text" onClick={() => { setNudge(null); onOpenCheatsheet(); }}>
              {zh ? "全部快捷键" : "All shortcuts"}
            </Button>
            <Button variant="text" onClick={() => { setShortcutNudgesMuted(true); setNudge(null); }}>
              {zh ? "不再提示" : "Mute"}
            </Button>
          </span>
        </div>,
        document.body,
      )}

      <Modal
        open={cheatsheetOpen}
        className="ui-shortcut-modal"
        label={zh ? "快捷键" : "Keyboard shortcuts"}
        onClose={onCloseCheatsheet}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            if (cheatsheetQuery) setCheatsheetQuery("");
            else onCloseCheatsheet();
          }
        }}
      >
        <div className="ui-shortcut-modal-head">
          <div className="ui-shortcut-modal-title">
            <h2>{zh ? "快捷键" : "Keyboard shortcuts"}</h2>
            <span className="ui-shortcut-modal-progress">
              {zh ? `已掌握 ${progress.masteredIds.length} / ${progress.total}` : `${progress.masteredIds.length} / ${progress.total} mastered`}
            </span>
          </div>
          <CloseButton label={zh ? "关闭" : "Close"} onClick={onCloseCheatsheet} />
        </div>
        <div className="ui-shortcut-modal-search">
          <input
            ref={searchInputRef}
            type="search"
            value={cheatsheetQuery}
            onChange={(e) => setCheatsheetQuery(e.target.value)}
            placeholder={zh ? "搜索快捷键或操作…" : "Filter shortcuts…"}
            aria-label={zh ? "搜索快捷键" : "Filter shortcuts"}
          />
        </div>
        <div className="ui-shortcut-modal-body">
          {filteredGroups.length === 0 ? (
            <p className="ui-shortcut-modal-empty">{zh ? "没有匹配的快捷键" : "No matching shortcuts"}</p>
          ) : filteredGroups.map((group) => (
            <section key={group.scope} className="ui-shortcut-modal-group">
              <h3>{shortcutScopeLabel(group.scope, lang)}</h3>
              <div className="ui-shortcut-modal-list">
                {group.shortcuts.map((shortcut) => {
                  const used = progress.usedIds.includes(shortcut.id);
                  return (
                    <div key={shortcut.id} className="ui-shortcut-modal-row">
                      <span className="ui-shortcut-modal-label">
                        {used && <UiCheckIcon size={13} className="ui-shortcut-modal-check" />}
                        <span>{zh ? shortcut.labelZh : shortcut.labelEn}</span>
                      </span>
                      <ShortcutKeys keys={shortcut.keys} />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <div className="ui-shortcut-modal-foot">
          <label className="ui-shortcut-modal-toggle">
            <input
              type="checkbox"
              checked={!progress.muted}
              onChange={(e) => setShortcutNudgesMuted(!e.target.checked)}
            />
            <span>{zh ? "快捷键习惯提示" : "Shortcut learning tips"}</span>
          </label>
          <Button variant="text" onClick={onOpenSettingsShortcuts}>
            {zh ? "在设置中查看" : "Open in Settings"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
