import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language } from "../types";
import { anchorPlacement, viewportBounds } from "../motion/anchor";
import {
  SHORTCUTS,
  groupShortcutsByScope,
  isApplePlatform,
  isTypingContext,
  type ShortcutDefinition,
  type ShortcutScope,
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

type AltKeyBadgeItem = {
  id: string;
  left: number;
  top: number;
  keys: string;
  side?: "left" | "bottom";
};

function isFinePointer(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
}

function isElementVisibleInBounds(el: HTMLElement, bounds: DOMRect | { left: number; top: number; right: number; bottom: number }): boolean {
  if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return cx >= bounds.left && cx <= bounds.right && cy >= bounds.top && cy <= bounds.bottom;
}

function resolveAltTargets(): HTMLElement[] {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vp = { left: 0, top: 0, right: vw, bottom: vh };

  const settingsRail = document.querySelector<HTMLElement>(".df-settings-rail");
  if (settingsRail && isElementVisibleInBounds(settingsRail, vp)) {
    const railRect = settingsRail.getBoundingClientRect();
    const items = Array.from(settingsRail.querySelectorAll<HTMLElement>('[data-alt-select="settings-nav"]'))
      .filter((el) => isElementVisibleInBounds(el, railRect));
    if (items.length) return items.slice(0, 9);
  }

  const candidateList = document.querySelector<HTMLElement>(".df-candidate-list");
  if (candidateList && isElementVisibleInBounds(candidateList, vp)) {
    const listRect = candidateList.getBoundingClientRect();
    const clipped = {
      left: Math.max(0, listRect.left),
      top: Math.max(0, listRect.top),
      right: Math.min(vw, listRect.right),
      bottom: Math.min(vh, listRect.bottom),
    };
    const items = Array.from(candidateList.querySelectorAll<HTMLElement>('[data-alt-select="candidate"]'))
      .filter((el) => isElementVisibleInBounds(el, clipped));
    if (items.length) return items.slice(0, 9);
  }

  const timeline = document.getElementById("df-execute-timeline");
  if (timeline && isElementVisibleInBounds(timeline, vp)) {
    const timelineRect = timeline.getBoundingClientRect();
    const items = Array.from(timeline.querySelectorAll<HTMLElement>('[data-alt-select="timeline"]'))
      .filter((el) => isElementVisibleInBounds(el, timelineRect))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.top - rb.top || ra.left - rb.left;
      });
    if (items.length) return items.slice(0, 9);
  }

  return [];
}

function collectAltControlBadges(): AltKeyBadgeItem[] {
  const vp = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const result: AltKeyBadgeItem[] = [];
  const seenKeys = new Set<string>();
  const controls = Array.from(document.querySelectorAll<HTMLElement>("[data-shortcut-keys]"));
  for (const el of controls) {
    if (!isElementVisibleInBounds(el, vp)) continue;
    const keys = el.dataset.shortcutKeys;
    if (!keys || seenKeys.has(keys)) continue;
    seenKeys.add(keys);
    const rect = el.getBoundingClientRect();
    const inVerticalRail = Boolean(el.closest(".df-view-switch-vertical"));
    result.push(inVerticalRail ? {
      id: `${keys}-${Math.round(rect.left)}-${Math.round(rect.top)}`,
      left: Math.max(24, rect.left - 6),
      top: Math.max(12, Math.min(window.innerHeight - 12, rect.top + rect.height / 2)),
      keys,
      side: "left",
    } : {
      id: `${keys}-${Math.round(rect.left)}-${Math.round(rect.top)}`,
      left: Math.max(18, Math.min(window.innerWidth - 18, rect.left + rect.width / 2)),
      top: Math.max(2, Math.min(window.innerHeight - 24, rect.bottom)),
      keys,
      side: "bottom",
    });
  }
  return result;
}

function activateAltTarget(el: HTMLElement): void {
  el.scrollIntoView?.({ block: "nearest" });
  const focusTarget = el.matches("button, a, [tabindex]")
    ? el
    : el.querySelector<HTMLElement>("article[tabindex], button:not(.df-block-check):not(.df-duration-pill)") || el;
  focusTarget.focus?.({ preventScroll: true });
  focusTarget.click?.();
}

function scopeTitle(scope: ShortcutScope, lang: Language): string {
  if (lang === "zh") {
    if (scope === "global") return "全局";
    if (scope === "timeline") return "时间轴";
    if (scope === "mode") return "模式";
    return "计时";
  }
  if (scope === "global") return "Global";
  if (scope === "timeline") return "Timeline";
  if (scope === "mode") return "Mode";
  return "Timer";
}

export default function ShortcutAssistLayer({
  lang,
  cheatsheetOpen,
  onCloseCheatsheet,
  onOpenCheatsheet,
  onOpenSettingsShortcuts,
}: {
  lang: Language;
  cheatsheetOpen: boolean;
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

  const [altOverlay, setAltOverlay] = useState<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[] } | null>(null);
  const altOverlayRef = useRef<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[] } | null>(null);
  const altTimerRef = useRef<number | null>(null);
  const altConsumedRef = useRef(false);
  altOverlayRef.current = altOverlay;

  const [nudge, setNudge] = useState<ShortcutDefinition | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const nudgeHoverRef = useRef(false);

  const [progress, setProgress] = useState(() => getShortcutHabitProgress());
  useEffect(() => subscribeShortcutHabits(() => setProgress(getShortcutHabitProgress())), []);

  // 1. Linear-style hover/focus shortcut tooltip (fine pointers only)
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
    const scheduleShow = (target: HTMLElement, immediate: boolean) => {
      const label = target.dataset.shortcutTip;
      if (!label) return;
      const keys = target.dataset.shortcutKeys;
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
      const target = (e.target as Element | null)?.closest<HTMLElement>("[data-shortcut-tip]");
      if (target) scheduleShow(target, false);
    };
    const onOut = (e: PointerEvent) => {
      const from = (e.target as Element | null)?.closest<HTMLElement>("[data-shortcut-tip]");
      if (!from) return;
      const to = (e.relatedTarget as Element | null)?.closest<HTMLElement>("[data-shortcut-tip]");
      if (to === from) return;
      hide();
      if (to) scheduleShow(to, true);
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = (e.target as Element | null)?.closest<HTMLElement>("[data-shortcut-tip]");
      if (target && target.matches(":focus-visible")) scheduleShow(target, true);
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
      if (cheatsheetOpen) return;
      const prefix = apple ? "⌥+" : "Alt+";
      const targets = resolveAltTargets();
      const items: AltBadgeItem[] = targets.map((el, index) => {
        const rect = el.getBoundingClientRect();
        return {
          id: `${index}-${Math.round(rect.left)}-${Math.round(rect.top)}`,
          left: Math.max(8, Math.min(window.innerWidth - 52, rect.left)),
          top: Math.max(14, Math.min(window.innerHeight - 14, rect.top + Math.min(rect.height / 2, 22))),
          text: `${prefix}${index + 1}`,
        };
      });
      const controls = collectAltControlBadges();
      if (items.length || controls.length) {
        setTooltip(null);
        const nextOverlay = { items, controls };
        altOverlayRef.current = nextOverlay;
        setAltOverlay(nextOverlay);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingContext(e.target)) {
        hideAlt();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        hideAlt();
        return;
      }
      if (e.key === "Alt") {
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
        const digitMatch = /^Digit([1-9])$/.exec(e.code);
        if (digitMatch) {
          const index = Number(digitMatch[1]) - 1;
          const targets = resolveAltTargets();
          const chosen = targets[index];
          if (chosen) {
            e.preventDefault();
            e.stopPropagation();
            altConsumedRef.current = true;
            hideAlt();
            activateAltTarget(chosen);
            recordShortcutKeyUsed("alt-select");
          }
          return;
        }
        hideAlt();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        if (!isTypingContext(e.target)) e.preventDefault();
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
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearAltTimer();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [apple, cheatsheetOpen]);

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

  if (typeof document === "undefined") return null;

  const altLabel = apple ? "Option" : "Alt";
  const groups = groupShortcutsByScope(SHORTCUTS);

  return (
    <>
      {tooltip && !altOverlay && createPortal(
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
            <ShortcutKeys combo={`${altLabel}+1–9`} />
            <span>{zh ? "快速选中 · 松开隐藏 · 按" : "Quick-select · Release to hide ·"}</span>
            <ShortcutKeys combo="?" />
            <span>{zh ? "查看全部快捷键" : "All shortcuts"}</span>
          </div>
        </div>,
        document.body,
      )}

      {nudge && !altOverlay && !cheatsheetOpen && createPortal(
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
            onCloseCheatsheet();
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
        <div className="ui-shortcut-modal-body">
          {groups.map((group) => (
            <section key={group.scope} className="ui-shortcut-modal-group">
              <h3>{scopeTitle(group.scope, lang)}</h3>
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
