import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import dockPreferenceLimits from "../../electron/dock-preference-limits.json";
import type { DesktopDockPreferences, Language } from "../types";
import { Button, IconButton } from "./UiPrimitives";
import { UiDockLeftIcon, UiDockRightIcon, UiInfoIcon } from "./UiIcons";
import { SettingDescription, SettingDisclosure, SettingNumberInput, SettingRow, SettingSegments } from "./SettingsControls";

export interface DockPoint {
  x: number;
  y: number;
}

export interface DockRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Normalize browser event targets before passing them to DOM Node APIs. */
export function asDomNode(target: EventTarget | null): Node | null {
  if (!target || typeof target !== "object") return null;
  const candidate = target as Node;
  return typeof candidate.nodeType === "number" && typeof candidate.contains === "function"
    ? candidate
    : null;
}

const SAFE_CORRIDOR_HORIZONTAL_PAD = 4;
const SAFE_APEX_VERTICAL_SLACK = 2;
export const DOCK_SAFE_TRIANGLE_GRACE_MS = 220;

let postUndockHoverGuard: { screenX: number; screenY: number } | null = null;
export function resetPostUndockHoverGuardForTests() {
  postUndockHoverGuard = null;
}
function isSuppressedByUndockGuard(point: { screenX: number; screenY: number }): boolean {
  if (!postUndockHoverGuard) return false;
  if (Math.hypot(point.screenX - postUndockHoverGuard.screenX, point.screenY - postUndockHoverGuard.screenY) > 4) {
    postUndockHoverGuard = null;
    return false;
  }
  return true;
}

import { isPointInTriangle } from "../utils/triangle";
export { isPointInTriangle };

export function isPointInRect(point: DockPoint, rect: DockRect): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

/**
 * Evaluates whether a pointer moving from the Dock trigger toward the open
 * direction menu stays inside the trigger-to-menu safe triangle or menu box.
 * Using geometry instead of a blocking overlay preserves hover and click
 * targets on adjacent header buttons.
 */
export function isPointInDockSafeArea(
  point: DockPoint,
  anchor: DockPoint,
  triggerRect: DockRect,
  menuRect: DockRect,
): boolean {
  if (isPointInRect(point, triggerRect)) return true;

  const menuLeft = Math.min(triggerRect.left, menuRect.left) - SAFE_CORRIDOR_HORIZONTAL_PAD;
  const menuRight = Math.max(triggerRect.right, menuRect.right) + SAFE_CORRIDOR_HORIZONTAL_PAD;

  if (
    point.x >= menuLeft &&
    point.x <= menuRight &&
    point.y >= menuRect.top &&
    point.y <= menuRect.bottom
  ) {
    return true;
  }

  const apex: DockPoint = {
    x: Math.min(Math.max(anchor.x, triggerRect.left), triggerRect.right),
    y: Math.max(triggerRect.top, Math.min(anchor.y, menuRect.top) - SAFE_APEX_VERTICAL_SLACK),
  };
  return isPointInTriangle(
    point,
    apex,
    { x: menuLeft, y: menuRect.top },
    { x: menuRight, y: menuRect.top },
  );
}

export function DesktopDockSettings({ lang }: { lang: Language }) {
  const api = window.desktopApi?.dockWindow;
  const [preferences, setPreferences] = useState<DesktopDockPreferences | null>(null);
  const [pending, setPending] = useState<Partial<DesktopDockPreferences>>({});
  const [error, setError] = useState("");
  const saveQueue = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void api?.getPreferences().then((value) => { if (active) setPreferences(value); })
      .catch(() => { if (active) setError(lang === "zh" ? "无法读取贴边栏设置。" : "Could not read Dock settings."); });
    return () => { active = false; };
  }, [api, lang]);
  function save(patch: Partial<DesktopDockPreferences>) {
    if (!api) return;
    setError("");
    setPending((current) => ({ ...current, ...patch }));
    const operation = saveQueue.current.then(async () => {
      try {
        setPreferences(await api.setPreferences(patch));
      } catch {
        setError(lang === "zh" ? "无法保存贴边栏设置，请重试。" : "Could not save Dock settings. Please try again.");
      } finally {
        if (saveQueue.current === operation) setPending({});
      }
    });
    saveQueue.current = operation;
  }
  function numberRow(key: keyof typeof dockPreferenceLimits, title: string, suffix: string) {
    if (!preferences) return null;
    const { min, max } = dockPreferenceLimits[key];
    const range = suffix === "%" ? `${min}–${max}%` : `${min}–${max} ${suffix}`;
    return <SettingRow title={title} controlLayout="inline"
      control={<SettingNumberInput value={pending[key] ?? preferences[key]} min={min} max={max} step={1} suffix={suffix}
        ariaLabel={title} commitOnBlur
        invalidValueMessage={lang === "zh" ? `请输入 ${range} 范围内的整数。` : `Enter a whole number between ${min} and ${max}.`}
        onChange={(value) => save({ [key]: value })} />} />;
  }
  if (!api) return null;
  return <>
    <SettingRow controlLayout="inline" title={lang === "zh" ? "触发方式" : "Activation"}
      control={<SettingSegments value={pending.activation ?? preferences?.activation ?? "hover"} disabled={!preferences}
        ariaLabel={lang === "zh" ? "贴边栏触发方式" : "Dock activation"}
        onChange={(activation) => save({ activation })} options={[
          { value: "hover", label: lang === "zh" ? "悬停打开" : "Open on hover" },
          { value: "click", label: lang === "zh" ? "点击打开" : "Open on click" },
        ]} />} />
    {numberRow("handleHeight", lang === "zh" ? "小条长度" : "Tab height", "px")}
    {numberRow("position", lang === "zh" ? "小条位置" : "Tab position", "%")}
    {numberRow("panelHeight", lang === "zh" ? "展开窗口高度" : "Expanded panel height", "%")}
    {preferences && <SettingDisclosure title={lang === "zh" ? "高级设置" : "Advanced Settings"}>
      {numberRow("handleWidth", lang === "zh" ? "小条伸出宽度" : "Visible tab width", "px")}
    </SettingDisclosure>}
    {error && <SettingDescription>{error}</SettingDescription>}
  </>;
}

export default function DesktopDockControls({ lang, side, onSideChange, onError, trigger, workspaceLabel, workspaceCue, onWorkspace, disabled = false }: {
  workspaceLabel?: string; workspaceCue?: boolean; onWorkspace?: () => void;
  lang: Language; side: "left" | "right" | null; onSideChange: (side: "left" | "right" | null) => void; onError: (message: string) => void; trigger: ReactNode; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const controlRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<DockPoint | null>(null);
  const prevCorridorPointRef = useRef<DockPoint | null>(null);
  const enteredMenuRef = useRef(false);
  const hoverArmedRef = useRef(false);
  const graceTimerRef = useRef<number | null>(null);

  const clearGraceTimer = useCallback(() => {
    if (graceTimerRef.current !== null) {
      window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  }, []);

  const closeChoosing = useCallback(() => {
    clearGraceTimer();
    hoverArmedRef.current = false;
    enteredMenuRef.current = false;
    anchorRef.current = null;
    prevCorridorPointRef.current = null;
    setChoosing(false);
  }, [clearGraceTimer]);

  const scheduleGraceClose = useCallback(() => {
    clearGraceTimer();
    graceTimerRef.current = window.setTimeout(() => {
      graceTimerRef.current = null;
      closeChoosing();
    }, DOCK_SAFE_TRIANGLE_GRACE_MS);
  }, [clearGraceTimer, closeChoosing]);

  const evaluateHover = useCallback((point: DockPoint, target: Node | null) => {
    const triggerEl = triggerRef.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const inTrigger = Boolean(target && triggerEl.contains(target)) || isPointInRect(point, triggerRect);
    if (inTrigger) {
      clearGraceTimer();
      hoverArmedRef.current = true;
      enteredMenuRef.current = false;
      anchorRef.current = point;
      prevCorridorPointRef.current = null;
      return;
    }

    if (target && menuEl.contains(target)) {
      clearGraceTimer();
      hoverArmedRef.current = true;
      enteredMenuRef.current = true;
      prevCorridorPointRef.current = null;
      return;
    }

    if (!hoverArmedRef.current) return;
    if (enteredMenuRef.current) {
      closeChoosing();
      return;
    }

    const anchor = anchorRef.current ?? {
      x: triggerRect.left + triggerRect.width / 2,
      y: triggerRect.top + triggerRect.height / 2,
    };
    const menuRect = menuEl.getBoundingClientRect();

    if (isPointInDockSafeArea(point, anchor, triggerRect, menuRect)) {
      const prev = prevCorridorPointRef.current;
      // Keep slow diagonal glides alive while advancing toward the menu; let upward/idle pauses close.
      const advancing = !prev || point.y >= prev.y - 1;
      prevCorridorPointRef.current = point;
      if (advancing || graceTimerRef.current === null) {
        scheduleGraceClose();
      }
      return;
    }

    closeChoosing();
  }, [clearGraceTimer, closeChoosing, scheduleGraceClose]);

  useEffect(() => {
    if (disabled || side) closeChoosing();
  }, [closeChoosing, disabled, side]);

  useEffect(() => clearGraceTimer, [clearGraceTimer]);

  useEffect(() => {
    if (!choosing || side) return;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      evaluateHover({ x: event.clientX, y: event.clientY }, asDomNode(event.target));
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = asDomNode(event.target);
      if (controlRef.current && (!target || !controlRef.current.contains(target))) {
        closeChoosing();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeChoosing();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [choosing, closeChoosing, evaluateHover, side]);

  async function changeSide(next: "left" | "right" | null) {
    if (busy || !window.desktopApi?.dockWindow) return;
    setBusy(true);
    try {
      onSideChange(await window.desktopApi.dockWindow.setSide(next));
    } catch {
      onError(lang === "zh" ? "无法调整贴边窗口，请重试。" : "Could not adjust the docked window. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleTriggerClick(screenPoint: { screenX: number; screenY: number }) {
    const api = window.desktopApi?.dockWindow;
    if (busy || !api) return;
    if (onWorkspace && !side) {
      setChoosing(true);
      clearGraceTimer();
      hoverArmedRef.current = false;
      return;
    }
    postUndockHoverGuard = null;
    setBusy(true);
    try {
      const restored = await api.undock();
      if (restored) {
        postUndockHoverGuard = screenPoint;
        closeChoosing();
        onSideChange(null);
      } else {
        onSideChange(null);
        setChoosing((open) => {
          if (open) {
            clearGraceTimer();
            hoverArmedRef.current = false;
            enteredMenuRef.current = false;
            anchorRef.current = null;
            prevCorridorPointRef.current = null;
          }
          return !open;
        });
      }
    } catch {
      onError(lang === "zh" ? "无法调整贴边窗口，请重试。" : "Could not adjust the docked window. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = side
    ? (lang === "zh" ? "点击 N 恢复普通窗口" : "Click N to restore the window")
    : (lang === "zh" ? "选择贴边方向" : "Choose a Dock side");
  const help = lang === "zh"
    ? "选择贴边方向后，悬停或点击屏幕边缘即可展开；点击 Dock 窗口左上角的 N 可恢复普通窗口。"
    : "Choose an edge. Hover or click its screen tab to reopen; click N in the docked window to restore it.";

  return <div
    ref={controlRef}
    className={`df-brand-dock-control${side ? " is-docked" : ""}`}
    onMouseEnter={(event) => {
      if (side || disabled || isSuppressedByUndockGuard(event)) return;
      clearGraceTimer();
      hoverArmedRef.current = true;
      if (!choosing) {
        enteredMenuRef.current = false;
        anchorRef.current = { x: event.clientX, y: event.clientY };
        prevCorridorPointRef.current = null;
        setChoosing(true);
      }
    }}
    onMouseLeave={(event) => {
      postUndockHoverGuard = null;
      if (!choosing || side) return;
      const relatedTarget = asDomNode(event.relatedTarget);
      if (!relatedTarget) {
        closeChoosing();
        return;
      }
      evaluateHover({ x: event.clientX, y: event.clientY }, relatedTarget);
    }}
    onBlur={(event) => {
      const relatedTarget = asDomNode(event.relatedTarget);
      if (!relatedTarget || !event.currentTarget.contains(relatedTarget)) closeChoosing();
    }}
  >
    <button
      ref={triggerRef}
      className={`df-brand-ai-button df-brand-dock-trigger${side ? " is-docked" : ""}`}
      type="button"
      aria-label={label}
      title={side ? (lang === "zh" ? "取消 Dock" : "Undock") : undefined}
      aria-pressed={Boolean(side)}
      aria-expanded={choosing}
      disabled={disabled || busy}
      onMouseMove={(event) => {
        if (side || disabled || isSuppressedByUndockGuard(event)) return;
        clearGraceTimer();
        hoverArmedRef.current = true;
        enteredMenuRef.current = false;
        anchorRef.current = { x: event.clientX, y: event.clientY };
        prevCorridorPointRef.current = null;
      }}
      onClick={(event) => { event.stopPropagation(); void handleTriggerClick({ screenX: event.screenX, screenY: event.screenY }); }}
    >{trigger}{workspaceCue && !side && <span className="df-brand-workspace-dot" aria-hidden="true" />}</button>
    {choosing && !side && <div ref={menuRef} className="df-brand-dock-menu" style={{ left: Math.max(8, Math.min(triggerRef.current?.getBoundingClientRect().left ?? 8, window.innerWidth - 240)) }} role="group" aria-label={lang === "zh" ? "选择 Dock 贴边方向" : "Choose Dock side"}>
      {onWorkspace && <Button variant="ghost" onClick={() => { closeChoosing(); onWorkspace(); }}>
        {lang === "zh" ? "工作空间与账号" : "Workspaces & accounts"} ({workspaceLabel})
      </Button>}
      <div className="df-brand-dock-choices">
        <IconButton className="df-brand-dock-option" icon={<><UiDockLeftIcon size={21} /><span>{lang === "zh" ? "左侧" : "Left"}</span></>} label={lang === "zh" ? "贴到屏幕左侧" : "Dock to left edge"} disabled={busy} onClick={() => {
          closeChoosing();
          void changeSide("left");
        }} />
        <IconButton className="df-brand-dock-option" icon={<><UiDockRightIcon size={21} /><span>{lang === "zh" ? "右侧" : "Right"}</span></>} label={lang === "zh" ? "贴到屏幕右侧" : "Dock to right edge"} disabled={busy} onClick={() => {
          closeChoosing();
          void changeSide("right");
        }} />
      </div>
      <div className="df-brand-dock-menu-foot">
        <strong>{lang === "zh" ? "贴边方向" : "Dock side"}</strong>
        <span className="df-brand-dock-help-wrap">
          <button className="df-brand-dock-help" type="button" aria-label={lang === "zh" ? "Dock 使用说明" : "Dock instructions"} aria-describedby="df-brand-dock-help-tooltip">
            <UiInfoIcon size={17} />
          </button>
          <span id="df-brand-dock-help-tooltip" className="df-brand-dock-help-tooltip" role="tooltip">{help}</span>
        </span>
      </div>
    </div>}
  </div>;
}

export { default as DesktopUpdateAction } from "./DesktopUpdateAction";
export { default as PostUpdateNotice } from "./PostUpdateNotice";
