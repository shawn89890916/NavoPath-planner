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
  const scope = el.dataset?.altSelect;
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

  const [altOverlay, setAltOverlay] = useState<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[] } | null>(null);
  const altOverlayRef = useRef<{ items: AltBadgeItem[]; controls: AltKeyBadgeItem[] } | null>(null);
  const altTimerRef = useRef<number | null>(null);
  const altConsumedRef = useRef(false);
  altOverlayRef.current = altOverlay;

  const [nudge, setNudge] = useState<ShortcutDefinition | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const nudgeHoverRef = useRef(false);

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
            <ShortcutKeys combo={`${altLabel}+1–9`} />
            <span>{zh ? "选中（再按打开）·" : "Select (twice to open) ·"}</span>
            <ShortcutKeys combo="G" />
            <span>{zh ? "跳转 ·" : "Go to ·"}</span>
            <ShortcutKeys combo="?" />
            <span>{zh ? "全部快捷键" : "All shortcuts"}</span>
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

      {kbdSelection && !altOverlay && !activeChord && !placing && !nudge && !cheatsheetOpen && createPortal(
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
