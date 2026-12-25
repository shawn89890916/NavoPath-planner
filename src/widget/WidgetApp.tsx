import { nativeMenu } from "../utils/taskSelection";
import { SegmentedControl } from "../components/SegmentedControl";
import React, { type CSSProperties, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WidgetAction, WidgetBounds, WidgetResizeFixedEdges, WidgetSnapshot, WidgetTimerMode, WidgetTimerPreferences } from "../types";
import { UiIcon } from "../components/UiIconRegistry";
import { ModuleErrorBoundary } from "../components/ModuleErrorBoundary";
import {
  DEFAULT_WIDGET_APPEARANCE,
  getWidgetDensity,
  migrateLegacyWidgetAppearance,
  normalizeWidgetAppearance,
  type WidgetDensity,
} from "./widgetPreferences";
import { DEFAULT_WIDGET_TIMER_PREFERENCES } from "./widgetTimer";
import { getTimerModes } from "../extensions/timers";
import "./widget.css";

const LEGACY_WIDGET_PREFS_KEY = "navopath-widget-prefs";
const WIDGET_MIN_WIDTH = 128;
const WIDGET_MIN_HEIGHT = 56;
const WIDGET_MAX_WIDTH = 860;
const WINDOW_MARGIN = 6;

export type WidgetResizeDirection = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

const WIDGET_RESIZE_DIRECTIONS: WidgetResizeDirection[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

export function getWidgetResizeDirection(point: { x: number; y: number }, bounds: WidgetBounds, handleSize: number): WidgetResizeDirection | null {
  const west = point.x <= bounds.x + handleSize;
  const east = point.x >= bounds.x + bounds.width - handleSize;
  const north = point.y <= bounds.y + handleSize;
  const south = point.y >= bounds.y + bounds.height - handleSize;
  if (north && west) return "nw";
  if (north && east) return "ne";
  if (south && east) return "se";
  if (south && west) return "sw";
  if (north) return "n";
  if (east) return "e";
  if (south) return "s";
  if (west) return "w";
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resizeWidgetBounds(initial: WidgetBounds, direction: WidgetResizeDirection, delta: { x: number; y: number }, workArea: WidgetBounds): WidgetBounds {
  const maxWidth = Math.min(WIDGET_MAX_WIDTH, Math.max(WIDGET_MIN_WIDTH, workArea.width - WINDOW_MARGIN * 2));
  const maxHeight = Math.min(Math.max(320, Math.round(workArea.height * 0.7)), Math.max(WIDGET_MIN_HEIGHT, workArea.height - WINDOW_MARGIN * 2));
  const right = initial.x + initial.width;
  const bottom = initial.y + initial.height;
  let left = initial.x;
  let top = initial.y;
  let nextRight = right;
  let nextBottom = bottom;
  if (direction.includes("w")) left = clamp(initial.x + delta.x, Math.max(workArea.x, right - maxWidth), right - WIDGET_MIN_WIDTH);
  if (direction.includes("e")) nextRight = clamp(right + delta.x, left + WIDGET_MIN_WIDTH, Math.min(workArea.x + workArea.width - WINDOW_MARGIN, left + maxWidth));
  if (direction.includes("n")) top = clamp(initial.y + delta.y, Math.max(workArea.y, bottom - maxHeight), bottom - WIDGET_MIN_HEIGHT);
  if (direction.includes("s")) nextBottom = clamp(bottom + delta.y, top + WIDGET_MIN_HEIGHT, Math.min(workArea.y + workArea.height - WINDOW_MARGIN, top + maxHeight));
  return { x: Math.round(left), y: Math.round(top), width: Math.round(nextRight - left), height: Math.round(nextBottom - top) };
}

export function getWidgetResizeFixedEdges(direction: WidgetResizeDirection): WidgetResizeFixedEdges {
  return {
    ...(direction.includes("w") ? { horizontal: "right" as const } : direction.includes("e") ? { horizontal: "left" as const } : {}),
    ...(direction.includes("n") ? { vertical: "bottom" as const } : direction.includes("s") ? { vertical: "top" as const } : {}),
  };
}

type WidgetApiWithPopover = NonNullable<NonNullable<Window["desktopApi"]>["widget"]>;

function getWidgetApi(): WidgetApiWithPopover | undefined {
  return window.desktopApi?.widget;
}

export function formatTimer(seconds: number, precision: "minutes" | "seconds" = "seconds"): string {
  const value = Math.max(0, Math.floor(seconds));
  if (precision === "minutes") return `${Math.floor(value / 60)}min`;
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remaining = value % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`
    : `${minutes}:${String(remaining).padStart(2, "0")}`;
}

export function didWidgetPointerDrag(start: { x: number; y: number }, current: { x: number; y: number }): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > 5;
}

export function shouldToggleTimerClick(wasDragged: boolean): boolean {
  return !wasDragged;
}

export function withPopoverState(snapshot: WidgetSnapshot, popoverOpen: boolean): WidgetSnapshot {
  return { ...snapshot, popoverOpen };
}

export function opacityAction(value: number): WidgetAction {
  return { type: "updateWidgetAppearance", patch: { opacity: Math.min(1, Math.max(0, value)) } };
}

export function appearanceStyle(snapshot: WidgetSnapshot): CSSProperties {
  const appearance = normalizeWidgetAppearance(snapshot.appearance);
  const colors = appearance[snapshot.theme];
  const defaults = DEFAULT_WIDGET_APPEARANCE[snapshot.theme];
  // Existing settings have no per-field provenance; values matching the defaults
  // follow the active community theme, while saved custom values stay explicit.
  const themed = (value: string, fallback: string, token: string) => snapshot.extensionTheme && value === fallback ? `var(${token}, ${value})` : value;
  return {
    "--workspace-corner-radius": (snapshot.workspaceCornerRadius ?? 32) + "px",
    "--widget-bg": themed(colors.backgroundColor, defaults.backgroundColor, "--surface-card"),
    "--widget-opacity": String(appearance.opacity),
    "--widget-ink": themed(colors.fontColor, defaults.fontColor, "--text-main"),
    "--widget-timer": themed(colors.timerColor, defaults.timerColor, "--accent-active"),
    "--widget-overrun": themed(colors.overrunColor, defaults.overrunColor, "--danger-ink"),
    "--widget-font": themed(appearance.fontFamily, DEFAULT_WIDGET_APPEARANCE.fontFamily, "--paper-sans"),
    "--widget-font-scale": String(appearance.fontScale),
  } as CSSProperties;
}

interface WidgetViewProps {
  snapshot: WidgetSnapshot;
  density: WidgetDensity;
  onToggleTimer: () => void;
  onTogglePopover: () => void;
  onMove: (deltaX: number, deltaY: number) => void;
  onResize: (direction: WidgetResizeDirection, deltaX: number, deltaY: number) => void;
}

function WidgetResizeHandles({ onResize }: { onResize: WidgetViewProps["onResize"] }) {
  const beginResize = (event: ReactPointerEvent<HTMLDivElement>, direction: WidgetResizeDirection) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    let lastX = event.screenX;
    let lastY = event.screenY;
    handle.setPointerCapture(event.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      onResize(direction, moveEvent.screenX - lastX, moveEvent.screenY - lastY);
      lastX = moveEvent.screenX;
      lastY = moveEvent.screenY;
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };
  return <div className="df-widget-resize-layer" aria-hidden="true">
    {WIDGET_RESIZE_DIRECTIONS.map((direction) => <div key={direction} className={`df-widget-resize-handle is-${direction}`} onPointerDown={(event) => beginResize(event, direction)} />)}
  </div>;
}

export function WidgetView({ snapshot, density, onToggleTimer, onTogglePopover, onMove, onResize }: WidgetViewProps) {
  const zh = snapshot.lang === "zh";
  const [timerPrecision, setTimerPrecision] = useState<"minutes" | "seconds">("seconds");
  const [pendingModeSwitch, setPendingModeSwitch] = useState<WidgetTimerMode | null>(null);
  const pointer = useRef<{ startX: number; startY: number; lastX: number; lastY: number; dragged: boolean } | null>(null);
  const suppressNextClick = useRef(false);
  const showTask = density === "full";
  const unlinked = snapshot.timerRuntime.unlinked === true;
  const timelineActive = unlinked || snapshot.timelineState === undefined || snapshot.timelineState === "active";
  const showPrimaryControl = density === "full" && timelineActive && !(snapshot.timerRuntime.mode === "countdown" && snapshot.timerRuntime.running);
  const showMoreControl = density !== "timerOnly";
  const effectiveRunning = timelineActive && (snapshot.timerRuntime.mode === "stopwatch" ? snapshot.timerRunning : snapshot.timerRuntime.running);
  useEffect(() => {
    if (pendingModeSwitch && (!effectiveRunning || snapshot.timerRuntime.mode === pendingModeSwitch)) {
      setPendingModeSwitch(null);
    }
  }, [effectiveRunning, snapshot.timerRuntime.mode, pendingModeSwitch]);
  const controlLabel = effectiveRunning ? (zh ? "暂停计时" : "Pause timer") : (zh ? "开始计时" : "Start timer");
  const timerContext = !unlinked && snapshot.timelineState === "upcoming"
    ? (zh ? "距开始" : "Starts in")
    : snapshot.timerPhase === "overrun" ? (zh ? "已超时" : "Overdue") : "";

  const onTimerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { startX: event.screenX, startY: event.screenY, lastX: event.screenX, lastY: event.screenY, dragged: false };
  };
  const onTimerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = pointer.current;
    if (!active) return;
    if (!active.dragged && didWidgetPointerDrag({ x: active.startX, y: active.startY }, { x: event.screenX, y: event.screenY })) active.dragged = true;
    if (active.dragged) onMove(event.screenX - active.lastX, event.screenY - active.lastY);
    active.lastX = event.screenX;
    active.lastY = event.screenY;
  };
  const onTimerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointer.current) return;
    const dragged = pointer.current?.dragged ?? false;
    pointer.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    suppressNextClick.current = dragged;
    window.setTimeout(() => { suppressNextClick.current = false; }, 0);
  };
  const toggleTimerPrecision = () => {
    if (suppressNextClick.current) return;
    setTimerPrecision((precision) => precision === "seconds" ? "minutes" : "seconds");
  };
  return (
    <main onContextMenu={async event => {
      const api = getWidgetApi();
      if (!api?.contextMenu || pointer.current?.dragged || nativeMenu(event.target)) return;
      event.preventDefault();
      const mode = snapshot.timerRuntime.mode;
      const modes = (snapshot.timerModes || getTimerModes()).map(item => item.mode);
      const choice = await api.contextMenu({ zh, top:snapshot.alwaysOnTop, mode, modes });
      if (choice === "pin") api.sendAction({ type:"setAlwaysOnTop", enabled:!snapshot.alwaysOnTop });
      if (choice === "hide") void api.close();
      if (choice === "reset") api.sendAction({ type:"resetWidgetTimer", draft:snapshot.timerPreferences });
      if (choice && choice !== mode && modes.includes(choice)) {
        if (requiresRunningTimerModeConfirmation(effectiveRunning, mode, choice)) {
          setPendingModeSwitch(choice);
          return;
        }
        api.sendAction({ type:"setTimerMode", mode:choice });
      }
    }} className="df-widget-root" data-density={density} data-theme={snapshot.theme} data-phase={snapshot.timerPhase} style={appearanceStyle(snapshot)}>
      <section className="df-widget-card" aria-label={zh ? "桌面小组件" : "Desktop widget"}>
        {pendingModeSwitch ? (
          <div className="df-widget-inline-confirm df-widget-inline-confirm--card" role="alertdialog" aria-label={zh ? "确认切换模式" : "Confirm mode switch"}>
            <span>{zh ? "停止当前计时并切换？" : "Stop timer and switch?"}</span>
            <div className="df-widget-inline-confirm-actions">
              <button type="button" onClick={() => {
                const next = pendingModeSwitch;
                setPendingModeSwitch(null);
                getWidgetApi()?.sendAction({ type: "setTimerMode", mode: next });
              }}>{zh ? "确认" : "Confirm"}</button>
              <button type="button" onClick={() => setPendingModeSwitch(null)}>{zh ? "取消" : "Cancel"}</button>
            </div>
          </div>
        ) : (
          <>
            {showTask && <span className="df-widget-task-title" title={snapshot.taskTitle || (zh ? "在 NavoPath 时间轴安排任务" : "Schedule a task on the NavoPath timeline")}>{snapshot.taskTitle || (zh ? "暂无后续任务" : "No upcoming task")}</span>}
            <div className="df-widget-right">
              <div className="df-widget-timer" title={zh ? "按住拖动位置" : "Drag to move"} onPointerDown={onTimerPointerDown} onPointerMove={onTimerPointerMove} onPointerUp={onTimerPointerUp} onPointerCancel={() => { pointer.current = null; suppressNextClick.current = false; }}>
                {timerContext && <span className="df-widget-timer-context">{timerContext}</span>}
                <button type="button" className="df-widget-timer-display" aria-label={zh ? "切换分钟或秒显示" : "Toggle minute or second display"} title={zh ? "点击切换分钟或秒显示" : "Click to toggle minute or second display"} onClick={toggleTimerPrecision}>{snapshot.timelineState === "empty" && !unlinked ? "--:--" : formatTimer(snapshot.timerDisplaySeconds, timerPrecision)}</button>
              </div>
              {showPrimaryControl && <button type="button" className="df-widget-icon-btn" aria-label={controlLabel} title={controlLabel} onClick={onToggleTimer}>{effectiveRunning ? <UiIcon name="pause" size={18} /> : <UiIcon name="play" size={18} />}</button>}
              {showMoreControl && <button type="button" className="df-widget-icon-btn" aria-label={zh ? "更多" : "More"} aria-haspopup="dialog" aria-expanded={snapshot.popoverOpen} onClick={onTogglePopover}><UiIcon name="more" size={18} /></button>}
            </div>
          </>
        )}
      </section>
      <WidgetResizeHandles onResize={onResize} />
    </main>
  );
}

interface WidgetPopoverViewProps {
  snapshot: WidgetSnapshot;
  onClosePopover: () => void;
  onCloseWidget: () => void;
  onSaveTimerSettings: (draft: WidgetTimerPreferences) => void;
  onResetTimer: (draft: WidgetTimerPreferences) => void;
  onSchedule: (durationMinutes: number) => void;
  onToggleAlwaysOnTop: () => void;
  onOpacityChange: (value: number) => void;
}

export function getAdjacentTimerMode(mode: WidgetTimerMode, key: string, modes: Array<{ mode: string }> = getTimerModes()): WidgetTimerMode | null {
  const direction = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (!direction) return null;
  const index = modes.findIndex((item) => item.mode === mode);
  return modes[(index + direction + modes.length) % modes.length].mode;
}

function NumberSetting({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label className="df-widget-number-row"><span>{label}</span><input type="number" min="1" value={value} onChange={(event) => onChange(Math.max(1, Number(event.target.value) || 1))} /></label>;
}

export function getClampedTooltipPosition({ pointerX, pointerY, tooltipWidth, tooltipHeight, viewportWidth, viewportHeight, offset = 8, margin = 6 }: { pointerX: number; pointerY: number; tooltipWidth: number; tooltipHeight: number; viewportWidth: number; viewportHeight: number; offset?: number; margin?: number }) {
  const preferredLeft = pointerX + offset + tooltipWidth <= viewportWidth - margin ? pointerX + offset : pointerX - offset - tooltipWidth;
  const preferredTop = pointerY + offset + tooltipHeight <= viewportHeight - margin ? pointerY + offset : pointerY - offset - tooltipHeight;
  const maxLeft = Math.max(margin, viewportWidth - tooltipWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - tooltipHeight - margin);
  return {
    left: Math.max(margin, Math.min(preferredLeft, maxLeft)),
    top: Math.max(margin, Math.min(preferredTop, maxTop)),
  };
}

export function requiresRunningTimerModeConfirmation(running: boolean, currentMode: WidgetTimerMode, nextMode: WidgetTimerMode): boolean {
  return running && currentMode !== nextMode;
}

const formatClock = (value: Date) => `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;

function widgetTimerModeIcon(mode: string) {
  const name = mode === "stopwatch" ? "clock" : mode === "pomodoro" ? "timer" : mode === "countdown" ? "hourglass" : "zap";
  return <UiIcon name={name} size={14} />;
}

export function TimerModeTabs({ lang, mode, onSelect }: { lang: WidgetSnapshot["lang"]; mode: WidgetTimerMode; onSelect: (mode: WidgetTimerMode) => void }) {
  return <SegmentedControl className="df-widget-mode-switch" label={lang === "zh" ? "计时模式" : "Timer mode"} value={mode}
    items={getTimerModes().map(item => ({ value: item.mode, label: item[lang], icon: widgetTimerModeIcon(item.mode) }))} onChange={onSelect} />;
}

export function WidgetPopoverUtilities({ lang, alwaysOnTop, onResetTimer, onToggleAlwaysOnTop, onCloseWidget }: { lang: WidgetSnapshot["lang"]; alwaysOnTop: boolean; onResetTimer: () => void; onToggleAlwaysOnTop: () => void; onCloseWidget: () => void }) {
  const zh = lang === "zh";
  return <div className="df-widget-popover-utilities"><button type="button" className="df-widget-icon-btn" aria-label={zh ? "重置计时器" : "Reset timer"} onClick={onResetTimer}><UiIcon name="reset" size={18} /></button><button type="button" className="df-widget-icon-btn" aria-label={alwaysOnTop ? (zh ? "取消置顶小组件" : "Unpin widget") : (zh ? "置顶小组件" : "Pin widget")} aria-pressed={alwaysOnTop} onClick={onToggleAlwaysOnTop}>{alwaysOnTop ? <UiIcon name="pin-off" size={18} /> : <UiIcon name="pin" size={18} />}</button><button type="button" className="df-widget-icon-btn df-widget-close-widget-btn" aria-label={zh ? "关闭小组件" : "Close widget"} onClick={onCloseWidget}><UiIcon name="close" size={18} /></button></div>;
}

interface WidgetTimerSettingsViewProps { snapshot: WidgetSnapshot; onSave: (draft: WidgetTimerPreferences) => void; onCancel: () => void; onReset: (draft: WidgetTimerPreferences) => void; onSchedule: (durationMinutes: number) => void; }

export function WidgetTimerSettingsView({ snapshot, onSave, onSchedule }: WidgetTimerSettingsViewProps) {
  const zh = snapshot.lang === "zh";
  const [draft, setDraft] = useState(snapshot.timerPreferences);
  const [pendingModeSwitch, setPendingModeSwitch] = useState<WidgetTimerMode | null>(null);
  const [modeTooltip, setModeTooltip] = useState<{ mode: WidgetTimerMode; x: number; y: number } | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ left: number; top: number } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(String(Math.max(1, Math.round(snapshot.timerPreferences.countdownSeconds / 60))));
  const timerPreferencesSignature = JSON.stringify(snapshot.timerPreferences);
  useEffect(() => {
    setDraft(snapshot.timerPreferences);
    setDuration(String(Math.max(1, Math.round(snapshot.timerPreferences.countdownSeconds / 60))));
    setPendingModeSwitch(null);
  }, [timerPreferencesSignature]);
  useEffect(() => {
    if (pendingModeSwitch && (!snapshot.timerRuntime.running || snapshot.timerRuntime.mode === pendingModeSwitch)) {
      setPendingModeSwitch(null);
    }
  }, [snapshot.timerRuntime.running, snapshot.timerRuntime.mode, pendingModeSwitch]);
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    if (!modeTooltip || !tooltip) {
      setTooltipPosition(null);
      return;
    }
    const bounds = tooltip.getBoundingClientRect();
    setTooltipPosition(getClampedTooltipPosition({
      pointerX: modeTooltip.x,
      pointerY: modeTooltip.y,
      tooltipWidth: bounds.width,
      tooltipHeight: bounds.height,
      viewportWidth: typeof window === "undefined" ? 300 : window.innerWidth,
      viewportHeight: typeof window === "undefined" ? 156 : window.innerHeight,
    }));
  }, [modeTooltip]);
  const parsedDuration = Number(duration);
  const needsSchedule = draft.mode === "countdown"
    && snapshot.timerRuntime.countdownTargetAt === undefined
    && !snapshot.taskDueDate
    && !snapshot.taskScheduleEndAt;
  const chooseMode = (mode: WidgetTimerMode) => {
    if (requiresRunningTimerModeConfirmation(snapshot.timerRuntime.running, snapshot.timerRuntime.mode, mode)) {
      setPendingModeSwitch(mode);
      return;
    }
    setPendingModeSwitch(null);
    const next = { ...draft, mode };
    setDraft(next);
    onSave(next);
  };
  const modes = snapshot.timerModes || getTimerModes();
  return <section className="df-widget-timer-settings-view">
    <SegmentedControl className="df-widget-mode-switch" label={zh ? "计时模式" : "Timer mode"} value={draft.mode}
      items={modes.map(item => {
        const hover = (event: ReactPointerEvent<HTMLButtonElement>) => setModeTooltip({ mode: item.mode, x: event.clientX, y: event.clientY });
        return { value: item.mode, label: item[snapshot.lang], icon: widgetTimerModeIcon(item.mode), pointer: { onPointerEnter: hover, onPointerMove: hover, onPointerLeave: () => setModeTooltip(null) } };
      })} onChange={chooseMode} />
    {pendingModeSwitch && (
      <div className="df-widget-inline-confirm" role="alertdialog" aria-label={zh ? "确认切换模式" : "Confirm mode switch"}>
        <span>{zh ? "停止当前计时并切换模式？" : "Stop the current timer and switch modes?"}</span>
        <div className="df-widget-inline-confirm-actions">
          <button type="button" onClick={() => {
            const next = { ...draft, mode: pendingModeSwitch };
            setPendingModeSwitch(null);
            setDraft(next);
            onSave(next);
          }}>{zh ? "确认" : "Confirm"}</button>
          <button type="button" onClick={() => setPendingModeSwitch(null)}>{zh ? "取消" : "Cancel"}</button>
        </div>
      </div>
    )}
    {modeTooltip && <div ref={tooltipRef} className="df-widget-mode-tooltip" role="tooltip" style={{ left: tooltipPosition?.left ?? 0, top: tooltipPosition?.top ?? 0, visibility: tooltipPosition ? "visible" : "hidden" }}>{modes.find((item) => item.mode === modeTooltip.mode)?.description?.[snapshot.lang]}</div>}
    {draft.mode !== "stopwatch" && <div className="df-widget-mode-details"><div className="df-widget-mode-settings">
      {draft.mode !== "countdown" && <p className="df-widget-no-duration">{zh ? "在社区插件设置中配置此计时模式" : "Configure this mode in community plugin settings"}</p>}
      {draft.mode === "countdown" && <div className="df-widget-countdown-settings">{snapshot.taskScheduleEndAt && <p className="df-widget-deadline"><span>{zh ? "任务截止" : "Task deadline"}</span><time>{formatClock(new Date(snapshot.taskScheduleEndAt))}</time></p>}<div className="df-widget-presets">{[15, 25, 45, 60].map((minutes) => <button type="button" key={minutes} className={draft.countdownSeconds === minutes * 60 ? "is-selected" : ""} onClick={() => setDraft((current) => ({ ...current, countdownSeconds: minutes * 60 }))}>{minutes}</button>)}</div><NumberSetting label={zh ? "临时时长（秒）" : "Temporary duration"} value={draft.countdownSeconds} onChange={(countdownSeconds) => setDraft((current) => ({ ...current, countdownSeconds }))} /></div>}
    </div>
    {needsSchedule && <div className="df-widget-schedule-guidance"><label className="df-widget-number-row"><span>{zh ? "时长（分钟）" : "Duration (minutes)"}</span><input type="number" min="1" max="1440" step="1" value={duration} onChange={(event) => setDuration(event.target.value)} /></label><button type="button" className="df-widget-popover-action" disabled={!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 1_440} onClick={() => onSchedule(parsedDuration)}>{zh ? "立即安排" : "Schedule for now"}</button></div>}</div>}
  </section>;
}

export function WidgetPopoverView({ snapshot, onClosePopover, onCloseWidget, onSaveTimerSettings, onResetTimer, onSchedule, onToggleAlwaysOnTop, onOpacityChange }: WidgetPopoverViewProps) {
  const zh = snapshot.lang === "zh";
  const appearance = normalizeWidgetAppearance(snapshot.appearance);
  return <main className="df-widget-popover-root" data-theme={snapshot.theme} style={appearanceStyle(snapshot)}><section className="df-widget-popover-surface" role="dialog" aria-label={zh ? "小组件控制" : "Widget controls"}><div className="df-widget-popover-header"><div id="df-widget-opacity-label" className="df-widget-opacity-heading"><span>{zh ? "背景透明度" : "Background opacity"}</span><output>{Math.round(appearance.opacity * 100)}%</output></div><WidgetPopoverUtilities lang={snapshot.lang} alwaysOnTop={snapshot.alwaysOnTop} onResetTimer={() => onResetTimer(snapshot.timerPreferences)} onToggleAlwaysOnTop={onToggleAlwaysOnTop} onCloseWidget={onCloseWidget} /></div><label className="df-widget-opacity-row"><input type="range" min="0" max="1" step="0.01" value={appearance.opacity} aria-labelledby="df-widget-opacity-label" onChange={(event) => onOpacityChange(Number(event.target.value))} /></label><WidgetTimerSettingsView snapshot={snapshot} onSave={onSaveTimerSettings} onCancel={onClosePopover} onReset={onResetTimer} onSchedule={onSchedule} /></section></main>;
}

const EMPTY_SNAPSHOT: WidgetSnapshot = {
  taskTitle: "", elapsedSeconds: 0, timerRunning: false, candidateCount: 0, lang: "zh", alwaysOnTop: true,
  appearance: DEFAULT_WIDGET_APPEARANCE, appearanceConfigured: false, theme: "light", surfaceStyle: "flat",
  timerPreferences: DEFAULT_WIDGET_TIMER_PREFERENCES,
  timerRuntime: { mode: "stopwatch", phase: "stopwatch", running: false, round: 1, phaseStartedAt: 0, pausedAt: 0 },
  timerDisplaySeconds: 0, timerPhase: "stopwatch", popoverOpen: false,
};

function useWidgetSnapshot() {
  const [snapshot, setSnapshot] = useState<WidgetSnapshot>(EMPTY_SNAPSHOT);
  const migrationAttemptedRef = useRef(false);
  const send = useCallback((action: WidgetAction) => getWidgetApi()?.sendAction(action), []);
  const themeSignature = JSON.stringify(snapshot.extensionTheme);
  useEffect(() => {
    let cancelled = false;
    let resetSurface: (() => void) | undefined;
    if (snapshot.surfaceStyle === "liquid-glass") {
      void import("../extensions/themeSurface").then((surface) => {
        if (cancelled) return;
        surface.setPreferenceSurfaceEngine("liquid-glass");
        resetSurface = () => surface.setPreferenceSurfaceEngine(null);
      }).catch(error => console.warn("[liquid-glass] widget surface", error));
    }
    return () => { cancelled = true; resetSurface?.(); };
  }, [snapshot.surfaceStyle]);
  useEffect(() => {
    document.body.dataset.navopathBaseTheme = snapshot.theme;
    document.documentElement.dataset.theme = snapshot.theme;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    if (snapshot.extensionTheme) {
      const descriptor = snapshot.extensionTheme;
      void Promise.all([import("../extensions/cache"), import("../extensions/packages"), import("../extensions/theme")]).then(async ([cache, packages, themes]) => {
        const bytes = await cache.cacheGet<Uint8Array>(`account:${descriptor.accountId}:package:${descriptor.sha256}`);
        if (bytes && await packages.sha256(bytes) === descriptor.sha256) {
          const pkg = await packages.readPackage(bytes);
          if (!cancelled) cleanup = themes.applyExtensionTheme(pkg, descriptor.config);
        }
      }).catch(error => console.warn("[extensions] widget theme", error));
    }
    return () => { cancelled = true; cleanup?.(); };
  }, [snapshot.theme, themeSignature]);
  useEffect(() => {
    const unsubscribe = getWidgetApi()?.onSnapshot((next) => {
      setSnapshot({ ...next, appearance: normalizeWidgetAppearance(next.appearance) });
      if (!migrationAttemptedRef.current && !next.appearanceConfigured) {
        migrationAttemptedRef.current = true;
        const migrated = migrateLegacyWidgetAppearance(localStorage.getItem(LEGACY_WIDGET_PREFS_KEY), 0);
        if (migrated) send({ type: "updateWidgetAppearance", patch: migrated });
      }
    });
    send({ type: "requestSnapshot" });
    return unsubscribe;
  }, [send]);
  return { snapshot, send };
}

export function WidgetApp() {
  const { snapshot, send } = useWidgetSnapshot();
  const [density, setDensity] = useState<WidgetDensity>(() => getWidgetDensity(window.innerWidth));
  const [nativePopoverOpen, setNativePopoverOpen] = useState<boolean | null>(null);
  const geometryQueueRef = useRef(Promise.resolve());
  useEffect(() => {
    const update = () => setDensity(getWidgetDensity(window.innerWidth));
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  useEffect(() => {
    const unsubscribe = getWidgetApi()?.onPopoverState?.(setNativePopoverOpen);
    return unsubscribe;
  }, []);
  const move = (deltaX: number, deltaY: number) => {
    const api = getWidgetApi();
    if (!api) return;
    geometryQueueRef.current = geometryQueueRef.current.catch(() => undefined).then(async () => {
      const bounds = await api.getBounds();
      if (bounds) await api.setBounds({ x: bounds.x + deltaX, y: bounds.y + deltaY });
    });
  };
  const resize = (direction: WidgetResizeDirection, deltaX: number, deltaY: number) => {
    const api = getWidgetApi();
    if (!api) return;
    geometryQueueRef.current = geometryQueueRef.current.catch(() => undefined).then(async () => {
      const [bounds, workArea] = await Promise.all([api.getBounds(), api.getWorkArea()]);
      if (bounds) await api.setBounds({
        ...resizeWidgetBounds(bounds, direction, { x: deltaX, y: deltaY }, workArea),
        fixedEdges: getWidgetResizeFixedEdges(direction),
      });
    });
  };
  const renderedSnapshot = nativePopoverOpen === null ? snapshot : withPopoverState(snapshot, nativePopoverOpen);
  return <ModuleErrorBoundary lang={snapshot.lang}><WidgetView snapshot={renderedSnapshot} density={density} onToggleTimer={() => send({ type: "toggleWidgetTimer" })} onTogglePopover={() => { void getWidgetApi()?.togglePopover(); }} onMove={move} onResize={resize} /></ModuleErrorBoundary>;
}

export function WidgetPopoverApp() {
  const { snapshot, send } = useWidgetSnapshot();
  const closePopover = () => { void getWidgetApi()?.closePopover(); };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closePopover(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return <ModuleErrorBoundary lang={snapshot.lang}><WidgetPopoverView snapshot={snapshot} onClosePopover={closePopover} onCloseWidget={() => { void getWidgetApi()?.close(); }} onSaveTimerSettings={(draft) => send({ type: "saveTimerSettings", draft })} onResetTimer={(draft) => send({ type: "resetWidgetTimer", draft })} onSchedule={(durationMinutes) => send({ type: "scheduleWidgetCountdown", durationMinutes })} onToggleAlwaysOnTop={() => send({ type: "setAlwaysOnTop", enabled: !snapshot.alwaysOnTop })} onOpacityChange={(value) => send(opacityAction(value))} /></ModuleErrorBoundary>;
}
