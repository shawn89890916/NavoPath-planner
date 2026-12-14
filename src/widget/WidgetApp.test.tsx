import { readFileSync } from "node:fs";
import { Children, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { countdownMode } from "../../plugin-previews/countdown/mode";
import { provider } from "../../community-plugins/pomodoro/main";
import { registerTimerMode } from "../extensions/timers";
let removeMode: () => void;
beforeEach(() => {
  const removePomodoro = registerTimerMode(provider);
  const removeCountdown = registerTimerMode(countdownMode);
  removeMode = () => { removeCountdown(); removePomodoro(); };
});
afterEach(() => removeMode());
import type { WidgetSnapshot } from "../types";
import { appearanceStyle, TimerModeTabs, WidgetPopoverUtilities, WidgetPopoverView, WidgetTimerSettingsView, WidgetView, didWidgetPointerDrag, formatTimer, getAdjacentTimerMode, getClampedTooltipPosition, getWidgetResizeDirection, getWidgetResizeFixedEdges, opacityAction, requiresRunningTimerModeConfirmation, resizeWidgetBounds, shouldToggleTimerClick, withPopoverState } from "./WidgetApp";

const snapshot: WidgetSnapshot = {
  taskId: "task-1",
  taskTitle: "Write a long application essay title",
  elapsedSeconds: 125,
  timerRunning: true,
  candidateCount: 3,
  lang: "en",
  alwaysOnTop: true,
  appearanceConfigured: true,
  theme: "light",
  appearance: {
    light: { backgroundColor: "#F8F7F3", fontColor: "#27231E", timerColor: "#5D9B63", overrunColor: "#B34F47" },
    dark: { backgroundColor: "#1E1E1E", fontColor: "#ECECEC", timerColor: "#8DB884", overrunColor: "#E08C85" },
    opacity: 0.96,
    fontFamily: "system-ui, sans-serif",
    fontScale: 1,
    version: 2,
  },
  timerPreferences: { mode: "pomodoro", focusMinutes: 25, breakMinutes: 5, rounds: 4, countdownSeconds: 900 },
  timerRuntime: { mode: "pomodoro", phase: "focus", running: true, round: 1, phaseStartedAt: 1, phaseEndsAt: 2 },
  timerDisplaySeconds: 125,
  timerPhase: "focus",
  popoverOpen: false,
};

it("requires confirmation only when switching away from a running mode", () => {
  expect(requiresRunningTimerModeConfirmation(true, "stopwatch", "pomodoro")).toBe(true);
  expect(requiresRunningTimerModeConfirmation(false, "stopwatch", "pomodoro")).toBe(false);
  expect(requiresRunningTimerModeConfirmation(true, "pomodoro", "pomodoro")).toBe(false);
});

it("formats widget time by minutes or seconds", () => {
  expect(formatTimer(125, "minutes")).toBe("2min");
  expect(formatTimer(125, "seconds")).toBe("2:05");
});

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean };

describe("WidgetView", () => {
  it("identifies all eight handles and keeps the opposite edge stable", () => {
    const bounds = { x: 0, y: 0, width: 400, height: 80 };
    const workArea = { x: 0, y: 0, width: 1280, height: 720 };
    expect(getWidgetResizeDirection({ x: 0, y: 0 }, bounds, 8)).toBe("nw");
    expect(getWidgetResizeDirection({ x: 399, y: 0 }, bounds, 8)).toBe("ne");
    expect(getWidgetResizeDirection({ x: 399, y: 40 }, bounds, 8)).toBe("e");
    expect(getWidgetResizeDirection({ x: 399, y: 79 }, bounds, 8)).toBe("se");
    expect(getWidgetResizeDirection({ x: 200, y: 79 }, bounds, 8)).toBe("s");
    expect(getWidgetResizeDirection({ x: 0, y: 79 }, bounds, 8)).toBe("sw");
    expect(getWidgetResizeDirection({ x: 0, y: 40 }, bounds, 8)).toBe("w");
    expect(getWidgetResizeDirection({ x: 200, y: 0 }, bounds, 8)).toBe("n");
    expect(resizeWidgetBounds({ x: 100, y: 100, width: 400, height: 80 }, "w", { x: 30, y: 0 }, workArea)).toMatchObject({ x: 130, width: 370 });
    expect(resizeWidgetBounds({ x: 100, y: 100, width: 128, height: 80 }, "w", { x: 30, y: 0 }, workArea)).toMatchObject({ x: 100, width: 128 });
  });

  it("labels the opposite edges as fixed for native resize clamping", () => {
    expect(getWidgetResizeFixedEdges("nw")).toEqual({ horizontal: "right", vertical: "bottom" });
    expect(getWidgetResizeFixedEdges("e")).toEqual({ horizontal: "left" });
    expect(getWidgetResizeFixedEdges("s")).toEqual({ vertical: "top" });
  });

  it("renders eight no-drag resize handles without a localStorage bounds loop", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={snapshot} density="full" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    for (const direction of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) expect(html).toContain(`df-widget-resize-handle is-${direction}`);
    const source = readFileSync(new URL("./WidgetApp.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("navopath-widget-bounds");
    expect(source).not.toContain("restoreStoredWidgetBounds");
  });

  it("keeps both settings reset paths aligned with the native compact default", () => {
    const mainSource = readFileSync(new URL("../main.tsx", import.meta.url), "utf8") + readFileSync(new URL("../settings/WidgetSettings.tsx", import.meta.url), "utf8");
    expect(mainSource).not.toContain('localStorage.removeItem("navopath-widget-bounds")');
    expect(mainSource.match(/setBounds\(\{ x: 80, y: 80, width: 400, height: 80 \}\)/g)).toHaveLength(2);
    expect(mainSource).not.toContain("Restore 500");
  });

  it("blocks legacy duration countdowns without an absolute task target", () => {
    const mainSource = readFileSync(new URL("../main.tsx", import.meta.url), "utf8") + readFileSync(new URL("../settings/WidgetSettings.tsx", import.meta.url), "utf8");
    expect(mainSource).toContain('if (current.mode === "countdown" && current.countdownTargetAt === undefined) break;');
  });

  it("renders task, timer, Pause, and More at full density", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={snapshot} density="full" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(html).toContain(snapshot.taskTitle);
    expect(html).toContain("2:05");
    expect(html).toContain('aria-label="Pause timer"');
    expect(html).toContain('aria-label="More"');
    expect(html).not.toContain("Working");
    expect(html).not.toContain("project-footer");
  });

  it("renders timer and More without title or primary control at timer-controls density", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={snapshot} density="timerControls" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(html).toContain("2:05");
    expect(html).toContain('aria-label="More"');
    expect(html).not.toContain(snapshot.taskTitle);
    expect(html).not.toContain('aria-label="Pause timer"');
  });

  it("renders only the timer at time-only density", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={snapshot} density="timerOnly" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(html).toContain("2:05");
    expect(html).not.toContain(snapshot.taskTitle);
    expect(html).not.toContain('aria-label="More"');
  });

  it("uses the active theme and overrun phase without replacing More", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={{ ...snapshot, theme: "dark", timerPhase: "overrun", popoverOpen: true }} density="full" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(html).toContain('data-theme="dark"');
    expect(html).toContain("--widget-bg:#1E1E1E");
    expect(html).toContain("--widget-overrun:#E08C85");
    expect(html).toContain('data-phase="overrun"');
    expect(html).toContain('aria-label="More"');
    expect(html).toContain("Overdue");
  });

  it("shows the next timeline task with a start countdown and no start control", () => {
    const html = renderToStaticMarkup(<WidgetView snapshot={{ ...snapshot, timelineState: "upcoming", timerDisplaySeconds: 300, timerRunning: false }} density="full" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(html).toContain(snapshot.taskTitle);
    expect(html).toContain("Starts in");
    expect(html).toContain("5:00");
    expect(html).not.toContain('aria-label="Start timer"');
  });

  it("lets native popover events override stale snapshot state in both directions", () => {
    expect(withPopoverState(snapshot, true).popoverOpen).toBe(true);
    expect(withPopoverState({ ...snapshot, popoverOpen: true }, false).popoverOpen).toBe(false);
  });

  it("treats movement beyond 5px as drag, but not exactly 5px", () => {
    expect(didWidgetPointerDrag({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(false);
    expect(didWidgetPointerDrag({ x: 0, y: 0 }, { x: 4, y: 4 })).toBe(true);
  });

  it("keeps drag detection separate from the Play/Pause action", () => {
    expect(shouldToggleTimerClick(false)).toBe(true);
    expect(shouldToggleTimerClick(true)).toBe(false);
    const source = readFileSync(new URL("./WidgetApp.tsx", import.meta.url), "utf8");
    expect(source).toContain('type: "toggleWidgetTimer"');
  });

  it("normalizes opacity updates into a widget action", () => {
    expect(opacityAction(2)).toEqual({ type: "updateWidgetAppearance", patch: { opacity: 1 } });
    expect(opacityAction(-1)).toEqual({ type: "updateWidgetAppearance", patch: { opacity: 0 } });
  });
});

describe("WidgetPopoverView", () => {
  const render = (next: WidgetSnapshot) => renderToStaticMarkup(<WidgetPopoverView snapshot={next} onClosePopover={() => undefined} onCloseWidget={() => undefined} onSaveTimerSettings={() => undefined} onResetTimer={() => undefined} onSchedule={() => undefined} onToggleAlwaysOnTop={() => undefined} onOpacityChange={() => undefined} />);

  it("renders Reset, Pin, PinOff, and close icon controls for the More panel", () => {
    expect(render({ ...snapshot, alwaysOnTop: false })).toContain('aria-label="Pin widget"');
    const pinnedHtml = render(snapshot);
    expect(pinnedHtml).toContain('aria-label="Unpin widget"');
    expect(pinnedHtml).toContain('aria-label="Close widget"');
    expect(pinnedHtml).toContain('aria-label="Reset timer"');
    expect(pinnedHtml.indexOf('aria-label="Reset timer"')).toBeLessThan(pinnedHtml.indexOf('aria-label="Unpin widget"'));
    const source = readFileSync(new URL("./WidgetApp.tsx", import.meta.url), "utf8");
    expect(source).toContain('name="pin"');
    expect(source).toContain('name="pin-off"');
    expect(source).toContain('name="close"');
    expect(source).toContain('name="reset"');
  });

  const countdownWithoutDeadline: WidgetSnapshot = {
    ...snapshot,
    taskId: "task-without-deadline",
    timerPreferences: { ...snapshot.timerPreferences, mode: "countdown" },
    timerRuntime: { mode: "countdown", phase: "countdown", running: false, round: 1, phaseStartedAt: 1, pausedAt: 1 },
  };

  it("renders the compact resting controls without a visible More heading", () => {
    const html = render(countdownWithoutDeadline);
    expect(html).not.toContain(">More<");
    expect(html).not.toContain("Timer settings");
    expect(html).toContain('class="df-widget-popover-utilities"');
    expect(html).toContain('class="df-widget-opacity-row"');
    expect(html).toContain('class="df-widget-popover-header"');
    expect(html.indexOf("Background opacity")).toBeLessThan(html.indexOf('class="df-widget-popover-utilities"'));
    expect(html).not.toContain('class="df-widget-mode-description"');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Stopwatch");
    expect(html).toContain("Pomodoro");
    expect(html).toContain("Countdown");
    expect(html).toContain('aria-label="Close widget"');
    expect(html).not.toContain('aria-label="Close More"');
    expect(html).not.toContain('>Reset timer<');
    expect(html).not.toContain('>Cancel<');
    expect(html).not.toContain('>Save<');
  });

  it("selects a mode through the tab interaction and reveals its inline details state", async () => {
    let selected = snapshot.timerPreferences.mode;
    let tabs!: ReactTestRenderer;
    await act(async () => { tabs = create(<TimerModeTabs lang="en" mode={selected} onSelect={mode => { selected = mode; }} />); });
    await act(async () => { tabs.root.findByProps({ "data-mode": "pomodoro" }).props.onClick(); tabs.unmount(); });
    expect(selected).toBe("pomodoro");
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={{ ...snapshot, timerPreferences: { ...snapshot.timerPreferences, mode: selected } }} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).toContain("Configure this mode in community plugin settings");
    expect(html).not.toContain("Short break");
    expect(html).not.toContain("Long break every");
  });

  it("renders authoritative running snapshots using the shared pause control", () => {
    const renderWidget = (next: WidgetSnapshot) => renderToStaticMarkup(<WidgetView snapshot={next} density="full" onToggleTimer={() => undefined} onTogglePopover={() => undefined} onMove={() => undefined} onResize={() => undefined} />);
    expect(renderWidget(snapshot)).toContain('lucide-pause');
    expect(renderWidget({ ...snapshot, timerRuntime: { ...snapshot.timerRuntime, phase: "break" }, timerPhase: "break" })).toContain('lucide-pause');
    const countdown = renderWidget({ ...snapshot, timerPreferences: { ...snapshot.timerPreferences, mode: "countdown" }, timerRuntime: { mode: "countdown", phase: "countdown", running: true, round: 1, phaseStartedAt: 1, phaseEndsAt: 2 }, timerPhase: "countdown", timerRunning: false });
    expect(countdown).not.toContain('aria-label="Pause timer"');
    expect(countdown).not.toContain('lucide-pause');
    expect(countdown).toContain('aria-label="More"');
  });

  it("previews hovered mode guidance at the pointer without changing the selected mode", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(timerSettings({ ...snapshot, timerPreferences: { ...snapshot.timerPreferences, mode: "stopwatch" } }), { createNodeMock: (element) => (element as ReactElement<{ className?: string }>).props.className === "df-widget-mode-tooltip" ? { getBoundingClientRect: () => ({ width: 100, height: 40 }) } : null }); });
    const pomodoro = renderer.root.findByProps({ "data-mode": "pomodoro" });
    await act(async () => { pomodoro.props.onPointerEnter({ clientX: 80, clientY: 42 }); });
    const tooltip = renderer.root.findByProps({ role: "tooltip" });
    expect(tooltip.children.join("")).toContain("task deadline");
    expect(tooltip.props.style).toMatchObject({ left: 88, top: 50, visibility: "visible" });
    expect(renderer.root.findByProps({ "data-mode": "stopwatch" }).props["aria-checked"]).toBe(true);
    await act(async () => { pomodoro.props.onPointerMove({ clientX: 280, clientY: 140 }); });
    expect(renderer.root.findByProps({ role: "tooltip" }).props.style).toMatchObject({ left: 172, top: 92, visibility: "visible" });
    await act(async () => { pomodoro.props.onPointerLeave(); });
    expect(renderer.root.findAllByProps({ role: "tooltip" })).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
  });

  it("flips and clamps hover guidance inside every window edge", () => {
    expect(getClampedTooltipPosition({ pointerX: 80, pointerY: 42, tooltipWidth: 100, tooltipHeight: 40, viewportWidth: 300, viewportHeight: 156 })).toEqual({ left: 88, top: 50 });
    expect(getClampedTooltipPosition({ pointerX: 280, pointerY: 140, tooltipWidth: 100, tooltipHeight: 40, viewportWidth: 300, viewportHeight: 156 })).toEqual({ left: 172, top: 92 });
    expect(getClampedTooltipPosition({ pointerX: 2, pointerY: 2, tooltipWidth: 288, tooltipHeight: 144, viewportWidth: 300, viewportHeight: 156 })).toEqual({ left: 6, top: 6 });
  });

  it("applies a timer mode immediately without a bottom save action", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    let savedMode = snapshot.timerPreferences.mode;
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<WidgetTimerSettingsView snapshot={{ ...snapshot, timerRuntime: { ...snapshot.timerRuntime, running: false } }} onSave={(next) => { savedMode = next.mode; }} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />); });
    await act(async () => { renderer.root.findByProps({ "data-mode": "countdown" }).props.onClick(); });
    expect(savedMode).toBe("countdown");
    expect(renderer.root.findAllByProps({ className: "df-widget-timer-settings-actions" })).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
  });

  it("directs extension mode configuration to the installed plugin settings", () => {
    const start = Date.now() + 60_000;
    const end = start + 70 * 60_000;
    const endDate = new Date(end);
    const endLabel = `${String(endDate.getHours()).padStart(2, "0")}:${String(endDate.getMinutes()).padStart(2, "0")}`;
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={{ ...snapshot, taskScheduleStartAt: start, taskScheduleEndAt: end, timerPreferences: { ...snapshot.timerPreferences, mode: "pomodoro" } } as WidgetSnapshot} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).toContain("Configure this mode in community plugin settings");
    expect(html).not.toContain("Focus cycles");
    expect(html).not.toContain(endLabel);
  });

  it("routes reset and close utility callbacks", () => {
    let closedWidget = false;
    let reset = false;
    const utilities = WidgetPopoverUtilities({ lang: "en", alwaysOnTop: false, onResetTimer: () => { reset = true; }, onToggleAlwaysOnTop: () => undefined, onCloseWidget: () => { closedWidget = true; } });
    const buttons = Children.toArray(utilities.props.children).filter(isValidElement) as ReactElement<{ onClick: () => void; "aria-label": string }>[];
    expect(buttons.map((button) => button.props["aria-label"])).toEqual(["Reset timer", "Pin widget", "Close widget"]);
    buttons[0].props.onClick();
    buttons[2].props.onClick();
    expect(reset).toBe(true);
    expect(closedWidget).toBe(true);
  });

  const timerSettings = (next: WidgetSnapshot) => <WidgetTimerSettingsView snapshot={next} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />;

  it("preserves unsaved mode, number, and duration edits across equal-preference rerenders", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const pausedSnapshot = { ...snapshot, timerRuntime: { ...snapshot.timerRuntime, running: false } };
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(timerSettings(pausedSnapshot)); });
    await act(async () => { renderer.root.findByProps({ "data-mode": "countdown" }).props.onClick(); });
    const inputs = renderer.root.findAllByType("input");
    await act(async () => {
      inputs[0].props.onChange({ target: { value: "1234" } });
      inputs[1].props.onChange({ target: { value: "37" } });
    });
    await act(async () => { renderer.update(timerSettings({ ...pausedSnapshot, elapsedSeconds: 126, timerPreferences: { ...pausedSnapshot.timerPreferences } })); });
    expect(renderer.root.findByProps({ "data-mode": "countdown" }).props["aria-checked"]).toBe(true);
    expect(renderer.root.findAllByType("input").map((input) => input.props.value)).toEqual([1234, "37"]);
    await act(async () => { renderer.unmount(); });
  });

  it("resets the mounted draft when timer preference primitive values change", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const pausedSnapshot = { ...snapshot, timerRuntime: { ...snapshot.timerRuntime, running: false } };
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(timerSettings(pausedSnapshot)); });
    await act(async () => { renderer.root.findByProps({ "data-mode": "countdown" }).props.onClick(); });
    const changed = { ...pausedSnapshot, timerPreferences: { ...pausedSnapshot.timerPreferences, mode: "stopwatch" as const, countdownSeconds: 1800 } };
    await act(async () => { renderer.update(timerSettings(changed)); });
    expect(renderer.root.findByProps({ "data-mode": "stopwatch" }).props["aria-checked"]).toBe(true);
    expect(renderer.root.findAllByType("input")).toHaveLength(0);
    await act(async () => { renderer.unmount(); });
  });

  it("cuts off the visible panel directly below the timer tabs", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={countdownWithoutDeadline} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    const tabs = html.indexOf('class="np-segmented df-widget-mode-switch"');
    const detailsOpen = html.indexOf('class="df-widget-mode-details"');
    const guidance = html.indexOf('class="df-widget-schedule-guidance"');
    expect(tabs).toBeLessThan(detailsOpen);
    expect(guidance).toBeGreaterThan(detailsOpen);
    expect(html).not.toContain('class="df-widget-timer-settings-actions"');
  });

  it("offers a duration and a scheduling action for a countdown without a task deadline", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={countdownWithoutDeadline} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).toContain("Duration (minutes)");
    expect(html).toContain("Schedule for now");
  });

  it("does not require scheduling when a task due date can supply a countdown target", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={{ ...countdownWithoutDeadline, taskDueDate: "2026-07-12" }} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).not.toContain("Duration (minutes)");
    expect(html).not.toContain("Schedule for now");
  });

  it("renders timer mode fields only in the draft settings view", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={snapshot} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Stopwatch");
    expect(html).toContain("Pomodoro");
    expect(html).toContain("Countdown");
    expect(html).toContain("Configure this mode in community plugin settings");
    expect(html).not.toContain("Short break");
    expect(html).not.toContain("Long break every");
    expect(render(snapshot)).toContain('aria-label="Close widget"');
    expect((html.match(/tabindex="0"/g) ?? [])).toHaveLength(1);
    expect((html.match(/tabindex="-1"/g) ?? [])).toHaveLength(2);
  });

  it("wraps radiogroup keyboard selection in both directions", async () => {
    expect(getAdjacentTimerMode("stopwatch", "ArrowRight")).toBe("pomodoro");
    expect(getAdjacentTimerMode("stopwatch", "ArrowLeft")).toBe("countdown");
    expect(getAdjacentTimerMode("pomodoro", "ArrowDown")).toBe("countdown");
    expect(getAdjacentTimerMode("pomodoro", "ArrowUp")).toBe("stopwatch");
    expect(getAdjacentTimerMode("pomodoro", "Enter")).toBeNull();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<TimerModeTabs lang="en" mode="stopwatch" onSelect={() => {}} />); });
    const group = renderer.root.findByProps({ role: "radiogroup" });
    const options = ["stopwatch", "pomodoro", "countdown"].map(name => ({ focus() {}, click: () => picked.push(name) }));
    const picked: string[] = [];
    for (const key of ["ArrowLeft", "ArrowRight"]) group.props.onKeyDown({ key, target: options[0], currentTarget: { querySelectorAll: () => options }, preventDefault() {} });
    expect(picked).toEqual(["countdown", "pomodoro"]);
    await act(async () => renderer.unmount());
  });

  it("shows countdown presets only in the timer settings view", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={{ ...snapshot, timerPreferences: { ...snapshot.timerPreferences, mode: "countdown" }, timerRuntime: { mode: "countdown", phase: "countdown", running: false, round: 1, phaseStartedAt: 1, countdownTargetAt: Date.now() + 60_000 } }} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    for (const minutes of [15, 25, 45, 60]) expect(html).toContain(`>${minutes}<`);
    expect(html).toContain("Temporary duration");
    const restingHtml = render(snapshot);
    expect(restingHtml).toContain("Background opacity");
    expect(restingHtml).toContain('aria-label="Unpin widget"');
    expect(restingHtml).not.toContain("Shadow");
    expect(restingHtml).not.toContain("Font family");
    expect(restingHtml).not.toContain("Reset position");
  });

  it("shows no duration input for stopwatch settings", () => {
    const html = renderToStaticMarkup(<WidgetTimerSettingsView snapshot={{ ...snapshot, timerPreferences: { ...snapshot.timerPreferences, mode: "stopwatch" } }} onSave={() => undefined} onCancel={() => undefined} onReset={() => undefined} onSchedule={() => undefined} />);
    expect(html).not.toContain('class="df-widget-mode-details"');
    expect(html).not.toContain('type="number"');
  });

  it("uses scoped container scaling and reduced-motion overrun styling", () => {
    const css = readFileSync(new URL("./widget.css", import.meta.url), "utf8");
    expect(css).toContain("container-type: size");
    expect(css).toMatch(/font-size:\s*clamp\([^;]*cqh/);
    expect(css).toContain("data-phase=\"overrun\"");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toMatch(/\.df-widget-number-row input\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.df-widget-presets button\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.df-widget-opacity-row input\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.df-widget-timer\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.df-widget-icon-btn\s*\{[^}]*width:\s*clamp\(44px,/);
    expect(css).toMatch(/\.df-widget-icon-btn\s*\{[^}]*height:\s*clamp\(44px,/);
  });

  it("uses a compact token-driven inline popover without purple, shadow, lift, or filled tabs", () => {
    const css = readFileSync(new URL("./widget.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.df-widget-popover-surface\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.df-widget-popover-utilities\s*\{[^}]*justify-content:\s*flex-end/);
    expect(css).toMatch(/\.df-widget-popover-header\s*\{[^}]*justify-content:\s*space-between[^}]*margin-top:\s*-8px/);
    expect(css).toMatch(/\.df-widget-opacity-row\s*\{[^}]*display:\s*flex[^}]*width:\s*100%/);
    expect(css).toMatch(/\.df-widget-opacity-row input\s*\{[^}]*width:\s*100%[^}]*appearance:\s*none[^}]*accent-color:\s*var\(--widget-ink\)/);
    expect(css).toMatch(/\.df-widget-opacity-row input::\-webkit-slider-runnable-track\s*\{[^}]*background:\s*var\(--widget-ink\)/);
    expect(css).toMatch(/\.df-widget-opacity-row input::\-webkit-slider-thumb\s*\{[^}]*\-webkit-appearance:\s*none[^}]*background:\s*var\(--widget-ink\)/);
    expect(css).toMatch(/\.df-widget-right\s*\{[^}]*align-items:\s*center/);
    expect(css).toMatch(/\.df-widget-mode-tooltip\s*\{[^}]*border:\s*1px solid var\(--widget-border\)/);
    const segmentedCss = readFileSync(new URL("../components/SegmentedControl.css", import.meta.url), "utf8");
    expect(segmentedCss).toContain("--navo-segment-selected");
    expect(css).toMatch(/\.df-widget-mode-details\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\.df-widget-timer-settings-view\s*\{[^}]*min-height:\s*0/);
    expect(css).toMatch(/\.df-widget-timer-settings-view > \.df-widget-mode-switch\s*\{[^}]*flex:\s*0 0 auto/);
    expect(css).not.toMatch(/#[a-f\d]{6}/i);
    expect(css).not.toContain("box-shadow");
    expect(css).not.toContain("translateY");
  });

  it("removes every widget shadow control and visual shadow", () => {
    const source = readFileSync(new URL("./WidgetApp.tsx", import.meta.url), "utf8");
    const css = readFileSync(new URL("./widget.css", import.meta.url), "utf8");
    const mainSource = readFileSync(new URL("../main.tsx", import.meta.url), "utf8") + readFileSync(new URL("../settings/WidgetSettings.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("shadowEnabled");
    expect(source).not.toContain("setWidgetShadow");
    expect(css).not.toContain("box-shadow");
    expect(mainSource).not.toContain("setWidgetShadow");
    expect(mainSource).not.toContain("shadowEnabled");
  });
});


describe("widget community theme precedence", () => {
  it("uses theme tokens for default fields in each mode and retains custom choices", () => {
    const extensionTheme = { accountId: "local", sha256: "test", config: {} };
    for (const theme of ["light", "dark"] as const) {
      const style = appearanceStyle({ ...snapshot, theme, extensionTheme }) as Record<string, string>;
      expect(style["--widget-bg"]).toContain("var(--surface-card,");
      expect(style["--widget-ink"]).toContain("var(--text-main,");
      expect(style["--widget-font"]).toContain("var(--paper-sans,");
      expect(style["--widget-timer"]).toContain("var(--accent-active,");
    }
    const style = appearanceStyle({ ...snapshot, extensionTheme, appearance: { ...snapshot.appearance, fontFamily: "Georgia", light: { ...snapshot.appearance.light, backgroundColor: "#123456", fontColor: "#ABCDEF", timerColor: "#FEDCBA" } } }) as Record<string, string>;
    expect(style).toMatchObject({ "--widget-bg": "#123456", "--widget-ink": "#ABCDEF", "--widget-font": "Georgia", "--widget-timer": "#FEDCBA" });
    expect((appearanceStyle(snapshot) as Record<string, string>)["--widget-bg"]).toBe("#F8F7F3");
  });
});


it("shows the shared standalone session even without an active timeline task", () => {
  for (const timelineState of ["empty", "upcoming"] as const) {
    const html = renderToStaticMarkup(<WidgetView snapshot={{ ...snapshot, timelineState, taskTitle: "No linked task", timerRuntime: { ...snapshot.timerRuntime, unlinked: true } }} density="full" onToggleTimer={() => {}} onTogglePopover={() => {}} onMove={() => {}} onResize={() => {}} />);
    expect(html).toContain("No linked task");
    expect(html).toContain("2:05");
    expect(html).toContain('aria-label="Pause timer"');
    expect(html).not.toContain("Starts in");
    expect(html).not.toContain("--:--");
  }
});

describe("WidgetApp stability and inline confirmation", () => {
  it("asks for inline confirmation instead of window.confirm when switching modes while running", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const saved: string[] = [];
    const runningSnapshot: WidgetSnapshot = {
      ...snapshot,
      timerPreferences: { ...snapshot.timerPreferences, mode: "stopwatch" },
      timerRuntime: { mode: "stopwatch", phase: "stopwatch", running: true, round: 1, phaseStartedAt: 1000 },
    };
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <WidgetTimerSettingsView
          snapshot={runningSnapshot}
          onSave={(next) => { saved.push(next.mode); }}
          onCancel={() => undefined}
          onReset={() => undefined}
          onSchedule={() => undefined}
        />,
      );
    });
    await act(async () => {
      renderer.root.findByProps({ "data-mode": "countdown" }).props.onClick();
    });
    expect(saved).toEqual([]);
    const dialog = renderer.root.findByProps({ role: "alertdialog" });
    expect(dialog.findByType("span").children.join("")).toContain("Stop the current timer and switch modes?");
    const buttons = dialog.findAllByType("button");
    await act(async () => {
      buttons[0].props.onClick();
    });
    expect(saved).toEqual(["countdown"]);
    expect(renderer.root.findAllByProps({ role: "alertdialog" })).toHaveLength(0);
    await act(async () => {
      renderer.unmount();
    });
  });

  it("keeps widget move queue operational after an IPC failure", () => {
    const source = readFileSync(new URL("./WidgetApp.tsx", import.meta.url), "utf8");
    expect(source).toContain("geometryQueueRef.current.catch(() => undefined).then");
  });
});
