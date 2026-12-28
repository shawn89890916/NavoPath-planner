const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const dockHandleHtml = fs.readFileSync(path.join(__dirname, "dock-handle.html"), "utf8");
const { createDockWindowService, dockWindowBounds, dockHandleBounds, normalizeDockPreferences } = require("./dock-window.cjs");

class FakeWindow extends EventEmitter {
  constructor({ maximized = false, fullScreen = false } = {}) {
    super();
    this.bounds = { x: -1400, y: 60, width: 1200, height: 740 };
    this.normalBounds = { ...this.bounds };
    this.minimumSize = [1180, 720];
    this.maximized = maximized;
    this.fullScreen = fullScreen;
    this.resizable = this.movable = this.maximizable = this.fullScreenable = true;
    this.visible = true;
    this.alwaysOnTop = false;
  }
  assertLive() { if (this.destroyed) throw new TypeError("Object has been destroyed"); }
  isDestroyed() { return Boolean(this.destroyed); }
  getBounds() { this.assertLive(); return { ...this.bounds }; }
  getNormalBounds() { this.assertLive(); return { ...this.normalBounds }; }
  getMinimumSize() { this.assertLive(); return [...this.minimumSize]; }
  isMaximized() { this.assertLive(); return this.maximized; }
  isFullScreen() { this.assertLive(); return this.fullScreen; }
  isResizable() { this.assertLive(); return this.resizable; }
  isMovable() { this.assertLive(); return this.movable; }
  isMaximizable() { this.assertLive(); return this.maximizable; }
  isFullScreenable() { this.assertLive(); return this.fullScreenable; }
  isAlwaysOnTop() { this.assertLive(); return this.alwaysOnTop; }
  isVisible() { this.assertLive(); return this.visible; }
  isMinimized() { this.assertLive(); return Boolean(this.minimized); }
  restore() { this.assertLive(); this.minimized = false; }
  moveTop() { this.assertLive(); this.raised = this.visible; }
  setAlwaysOnTop(value) { this.assertLive(); this.alwaysOnTop = value; }
  setShape(rectangles) { this.assertLive(); this.shape = rectangles; }
  hide() { this.assertLive(); this.visible = false; }
  showInactive() { this.assertLive(); this.visible = true; }
  show() { this.assertLive(); this.visible = true; }
  focus() { this.assertLive(); this.focused = true; }
  destroy() { this.assertLive(); this.destroyed = true; this.emit("closed"); }
  setResizable(value) { this.assertLive(); this.resizable = value; }
  setMovable(value) { this.assertLive(); this.movable = value; }
  setMaximizable(value) { this.assertLive(); this.maximizable = value; }
  setFullScreenable(value) { this.assertLive(); this.fullScreenable = value; }
  setMinimumSize(...size) { this.assertLive(); this.minimumSize = size; }
  setFullScreen(value) { this.assertLive(); this.fullScreen = value; }
  maximize() { this.assertLive(); this.maximized = true; }
  unmaximize() { this.assertLive(); this.maximized = false; }
  setBounds(bounds) {
    this.assertLive();
    this.bounds = { ...bounds,
      width: Math.max(bounds.width, this.minimumSize[0]),
      height: Math.max(bounds.height, this.minimumSize[1]),
    };
    this.normalBounds = { ...this.bounds };
  }
}

function setup(options, saved = {}, isQuitting = () => false, platform = "win32") {
  const win = new FakeWindow(options);
  const handlers = new Map();
  const screen = new EventEmitter();
  screen.displays = [
    { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { id: 2, workArea: { x: -1600, y: 40, width: 1600, height: 860 } },
  ];
  screen.getAllDisplays = () => screen.displays;
  screen.point = { x: 800, y: 400 };
  screen.getCursorScreenPoint = () => screen.point;
  let poll = null;
  let clock = 0;
  const handles = [];
  const handleHandlers = new Map();
  screen.getDisplayMatching = (bounds) => screen.displays.find((display) => (
    bounds.x >= display.workArea.x && bounds.x < display.workArea.x + display.workArea.width
  )) || screen.displays[0];
  const service = createDockWindowService({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    screen,
    platform,
    canControl: (event) => event.role === "app",
    getWindow: (event) => event.win,
    isQuitting,
    now: () => clock,
    readPreferences: () => saved,
    writePreferences: (value) => { saved = value; },
    handleIpcMain: { handle: (channel, handler) => handleHandlers.set(channel, handler) },
    createHandle: () => {
      const handle = new FakeWindow();
      handle.minimumSize = [0, 0];
      handle.webContents = { mainFrame: {}, sent: [], send(channel, value) { this.sent.push([channel, value]); } };
      handles.push(handle);
      return handle;
    },
    timers: {
      setInterval: (callback) => { poll = callback; return { unref() {} }; },
      clearInterval: () => { poll = null; },
    },
  });
  service.registerIpc();
  service.watchDisplays();
  const event = { role: "app", win };
  return {
    win, screen, event, handles,
    tick: (point, elapsed = 75) => { clock += elapsed; screen.point = point; poll?.(); },
    preferences: (patch, sender = event) => patch === undefined
      ? handlers.get("dock-window:get-preferences")(sender)
      : handlers.get("dock-window:set-preferences")(sender, patch),
    saved: () => saved,
    handleAction: (action, sender) => {
      const handle = handles.at(-1);
      return handleHandlers.get(`dock-handle:${action}`)(sender || { sender: handle.webContents, senderFrame: handle.webContents.mainFrame });
    },
    polling: () => Boolean(poll),
    set: (side, sender = event) => handlers.get("dock-window:set-side")(sender, side),
    undock: (sender = event) => handlers.get("dock-window:undock")(sender),
    get: (sender = event) => handlers.get("dock-window:get-side")(sender),
    restore: (role) => service.restore(win, role),
    show: () => service.show(win),
  };
}

test("dock geometry fits both edges, taskbars, negative monitor coordinates, and short screens", () => {
  const area = { x: -1600, y: 40, width: 1600, height: 860 };
  assert.deepEqual(dockWindowBounds(area, "left"), { x: -1600, y: 40, width: 420, height: 860 });
  assert.deepEqual(dockWindowBounds(area, "right"), { x: -420, y: 40, width: 420, height: 860 });
  const small = dockWindowBounds({ x: 0, y: 0, width: 300, height: 360 }, "right");
  assert.equal(small.x + small.width, 300);
  assert.ok(small.width < small.height);
});

test("docks the sender window, switches sides, and restores its original geometry and constraints", () => {
  const { win, get, set } = setup();
  const original = win.getBounds();
  assert.equal(get(), null);
  assert.equal(set(null), null);
  assert.equal(set("left"), "left");
  assert.equal(win.bounds.width, 420);
  assert.equal(win.bounds.x, -1600);
  assert.deepEqual(win.minimumSize, [0, 0]);
  assert.equal(win.resizable, false);
  assert.equal(win.movable, false);
  assert.equal(win.maximizable, false);
  assert.equal(win.fullScreenable, false);
  assert.equal(win.visible, false);
  set("right");
  set("right");
  assert.equal(get(), "right");
  assert.equal(win.bounds.x, -420);
  set(null);
  assert.deepEqual(win.bounds, original);
  assert.deepEqual(win.minimumSize, [1180, 720]);
  assert.equal(win.resizable, true);
  assert.equal(win.movable, true);
  assert.equal(win.maximizable, true);
  assert.equal(win.fullScreenable, true);
  assert.equal(win.listenerCount("closed"), 0);
  assert.equal(win.visible, true);
  assert.equal(win.focused, true);
});

test("the N restore IPC atomically undocks the sender's live native Dock state", () => {
  const { win, set, undock, get } = setup();
  assert.equal(undock(), false);
  set("right");
  assert.equal(get(), "right");
  assert.equal(undock(), true);
  assert.equal(get(), null);
  assert.equal(win.visible, true);
  assert.equal(win.focused, true);
  assert.equal(undock(), false);
});

test("restores the saved Dock side and original window after the app restarts", () => {
  const before = setup({ maximized: true }, {}, () => true);
  const original = before.win.getNormalBounds();
  assert.equal(before.restore("main"), false);
  before.set("left");
  before.set("right");
  before.preferences({ activation: "click" });
  before.win.destroy();

  const after = setup(undefined, before.saved());
  assert.equal(after.restore("main"), true);
  assert.equal(after.get(), "right");
  assert.equal(after.win.getBounds().x, -420);
  assert.equal(after.win.isVisible(), false);
  assert.equal(after.preferences().activation, "click");
  assert.equal(after.show(), true);
  assert.equal(after.win.isVisible(), true);
  assert.equal(after.handles[0].isVisible(), false);
  after.set(null);
  assert.deepEqual(after.win.getBounds(), original);
  assert.equal(after.win.isMaximized(), true);
  assert.equal(setup(undefined, after.saved()).restore("main"), false);
});

test("closing a compact window clears only that window's saved Dock mode", () => {
  const primary = setup();
  primary.restore("main");
  primary.set("left");
  const compact = setup(undefined, primary.saved());
  assert.equal(compact.restore("compact"), false);
  compact.set("right");
  compact.win.destroy();
  const restored = setup(undefined, compact.saved());
  assert.equal(restored.restore("compact"), false);
  assert.equal(restored.restore("main"), true);
  assert.equal(restored.get(), "left");
});

test("only dwelling inside the 24px edge hit target opens the panel, with a grace period on leaving", () => {
  const { win, set, tick, polling } = setup();
  set("left");
  assert.equal(polling(), true);
  tick({ x: -1500, y: 100 });
  assert.equal(win.visible, false);
  tick({ x: -1600, y: 20 });
  assert.equal(win.visible, false);
  tick({ x: -1600, y: 100 }, 500);
  assert.equal(win.visible, false);
  tick({ x: -1576, y: 580 }, 500);
  assert.equal(win.visible, false);
  tick({ x: -1577, y: 580 });
  tick({ x: -1577, y: 580 }, 199);
  assert.equal(win.visible, false);
  tick({ x: -1577, y: 580 }, 1);
  assert.equal(win.visible, true);
  assert.equal(win.focused, undefined);
  assert.equal(win.alwaysOnTop, true);
  tick({ x: -1300, y: 200 });
  assert.equal(win.visible, true);
  tick({ x: -1100, y: 200 });
  assert.equal(win.visible, true);
  tick({ x: -1100, y: 200 }, 300);
  assert.equal(win.visible, false);
  assert.equal(win.alwaysOnTop, false);
  set(null);
  assert.equal(polling(), false);
});

test("both visible screen edges still open the Dock; adjacent desktop stays interactive", () => {
  for (const [side, edge, outside] of [["left", -1600, -1576], ["right", -1, -25]]) {
    const { win, set, tick } = setup();
    set(side);
    tick({ x: outside, y: 580 });
    tick({ x: outside, y: 580 }, 600);
    assert.equal(win.visible, false, side);
    tick({ x: edge, y: 580 });
    tick({ x: edge, y: 580 }, 200);
    assert.equal(win.visible, true, side);
  }
});

test("悬停展开恢复最小化窗口，并在非激活显示后重新提升层级", () => {
  const { win, set, tick } = setup();
  set("left");
  win.minimized = true;
  win.showInactive = () => { win.visible = true; win.alwaysOnTop = false; };
  tick({ x: -1600, y: 580 });
  tick({ x: -1600, y: 580 }, 250);
  assert.equal(win.minimized, false);
  assert.equal(win.visible, true);
  assert.equal(win.alwaysOnTop, true);
  assert.equal(win.raised, true);
  assert.equal(win.focused, undefined);
});

test("right edge activation stays on its monitor and preserves an original always-on-top window", () => {
  const { win, set, tick } = setup();
  win.alwaysOnTop = true;
  set("right");
  tick({ x: 0, y: 580 }, 500);
  assert.equal(win.visible, false);
  tick({ x: -1, y: 580 });
  tick({ x: -1, y: 580 }, 300);
  assert.equal(win.visible, true);
  tick({ x: -600, y: 100 });
  tick({ x: -600, y: 100 }, 300);
  assert.equal(win.visible, false);
  assert.equal(win.alwaysOnTop, true);
  set(null);
  assert.equal(win.visible, true);
  assert.equal(win.alwaysOnTop, true);
});

test("the tab uses the work area edge beside a vertical taskbar", () => {
  const { win, screen, set, tick } = setup();
  screen.displays[1].bounds = { x: -1600, y: 0, width: 1600, height: 900 };
  screen.displays[1].workArea.x = -1550;
  screen.displays[1].workArea.width = 1550;
  set("left");
  tick({ x: -1600, y: 100 });
  tick({ x: -1600, y: 100 }, 300);
  assert.equal(win.visible, false);
  tick({ x: -1550, y: 580 });
  tick({ x: -1550, y: 580 }, 300);
  assert.equal(win.visible, true);
  tick({ x: -1570, y: 100 });
  assert.equal(win.visible, true);
  tick({ x: -1400, y: 100 });
  assert.equal(win.visible, true);
});

test("restores a maximized or fullscreen window after docking", () => {
  for (const options of [{ maximized: true }, { fullScreen: true }]) {
    const { win, set } = setup(options);
    set("right");
    assert.equal(win.maximized, false);
    assert.equal(win.fullScreen, false);
    set(null);
    assert.equal(win.maximized, Boolean(options.maximized));
    assert.equal(win.fullScreen, Boolean(options.fullScreen));
  }
});

test("adapts to work area changes and monitor removal, keeping restore reachable", () => {
  const { win, screen, set } = setup();
  set("right");
  screen.displays[1].workArea.width = 1440;
  screen.displays[1].workArea.height = 800;
  screen.emit("display-metrics-changed");
  assert.deepEqual(win.bounds, { x: -580, y: 40, width: 420, height: 800 });
  screen.displays.pop();
  screen.emit("display-removed");
  assert.deepEqual(win.bounds, { x: 1500, y: 0, width: 420, height: 1040 });
  set(null);
  assert.equal(win.bounds.x, 0);
});

test("rejects other renderer roles, missing windows, and malformed sides without changing the window", () => {
  const { win, set, get } = setup();
  const original = win.getBounds();
  assert.throws(() => set("left", { role: "widget", win }), /application window/);
  assert.throws(() => get({ role: "widget", win }), /application window/);
  assert.throws(() => set("left", { role: "app" }), /unavailable/);
  for (const value of ["top", "", undefined, {}, false]) {
    assert.throws(() => set(value), /Invalid dock side/);
  }
  assert.deepEqual(win.bounds, original);
  assert.equal(get(), null);
});

test("keeps independent application windows separate and cleans up closed windows", () => {
  const { win, screen, get, set } = setup();
  const second = new FakeWindow();
  const sender = { role: "app", win: second };
  second.resizable = false;
  set("left");
  set("right", sender);
  set(null);
  assert.equal(get(sender), "right");
  set(null, sender);
  assert.equal(second.resizable, false);
  set("left");
  win.destroyed = true;
  win.emit("closed");
  assert.doesNotThrow(() => screen.emit("display-metrics-changed"));
  assert.throws(() => get(), /unavailable/);
});

test("click mode ignores hovering, clicks focus the panel, and dragging saves position without opening", () => {
  const { win, set, tick, handles, handleAction, preferences, saved } = setup(undefined, { activation: "click" });
  set("left");
  const handle = handles[0];
  assert.equal(handle.visible, true);
  assert.deepEqual(handle.bounds, { x: -1600, y: 557, width: 24, height: 64 });
  assert.deepEqual(handle.shape, [{ x: 0, y: 0, width: 24, height: 64 }]);
  assert.ok(handle.webContents.sent.some(([channel, side]) => channel === "dock-handle:set-side" && side === "left"));
  tick({ x: -1598, y: 580 });
  tick({ x: -1598, y: 580 }, 1000);
  assert.equal(win.visible, false);
  handleAction("press");
  tick({ x: -1598, y: 200 });
  handleAction("release");
  assert.equal(win.visible, false);
  assert.equal(handle.visible, true);
  assert.ok(preferences().position < 30);
  assert.deepEqual(saved(), { ...preferences(), dockGripVersion: 1 });
  handleAction("press");
  handleAction("release");
  assert.equal(win.visible, true);
  assert.equal(win.focused, true);
  assert.equal(handle.visible, false);
  tick({ x: -900, y: 200 });
  tick({ x: -900, y: 200 }, 300);
  assert.equal(handle.visible, true);
  set(null);
  assert.equal(handle.destroyed, true);
});

test("a brief pass over the tab and a cancelled drag do not open the panel", () => {
  const { win, set, tick, handleAction, handles } = setup();
  set("left");
  tick({ x: -1600, y: 580 });
  tick({ x: -1400, y: 580 });
  tick({ x: -1600, y: 580 }, 600);
  assert.equal(win.visible, false);
  handleAction("press");
  tick({ x: -1600, y: -2000 }, 1000);
  assert.equal(handles[0].bounds.y, 40);
  handleAction("cancel");
  assert.equal(handles[0].bounds.y, 557);
  assert.equal(win.visible, false);
});

test("preferences clamp geometry, survive a new service, and retain unrelated fields", () => {
  const { win, set, preferences, saved, event } = setup();
  set("left");
  preferences({ activation: "click", handleHeight: 99999, position: -20, panelHeight: 60 });
  assert.deepEqual(preferences(), { activation: "click", handleWidth: 5, handleHeight: 8192, position: 0, panelHeight: 60 });
  assert.equal(win.bounds.height, 516);
  assert.equal(win.bounds.y, 40);
  preferences({ position: 100 });
  assert.equal(win.bounds.y + win.bounds.height, 900);
  assert.deepEqual(setup(undefined, saved()).preferences(), preferences());
  assert.deepEqual(normalizeDockPreferences(null), normalizeDockPreferences({}));
  assert.equal(normalizeDockPreferences({ panelHeight: NaN }).panelHeight, 100);
  assert.equal(normalizeDockPreferences({ handleHeight: Infinity }).handleHeight, 64);
  assert.throws(() => preferences({}, { role: "widget", win }), /application window/);
  assert.throws(() => preferences(null, event), /Invalid dock preferences/);
  const area = { x: -300, y: -200, width: 300, height: 40 };
  assert.deepEqual(dockHandleBounds(area, "right", preferences()), { x: -24, y: -200, width: 24, height: 40 });
});

test("handle IPC rejects app renderers and subframes, and closed owners destroy their handles", () => {
  const { win, set, handles, handleAction } = setup();
  set("left");
  assert.throws(() => handleAction("open", { sender: {}, senderFrame: {} }), /unavailable/);
  assert.throws(() => handleAction("press", { sender: handles[0].webContents, senderFrame: {} }), /unavailable/);
  win.destroy();
  assert.equal(handles[0].destroyed, true);
});

test("最大长度的小条自动适配不同屏幕的整条可用边缘", () => {
  for (const side of ["left", "right"]) {
    const area = { x: -1600, y: 40, width: 1600, height: 860 };
    const bounds = dockHandleBounds(area, side, normalizeDockPreferences({ handleHeight: 8192 }));
    assert.equal(bounds.y, area.y);
    assert.equal(bounds.height, area.height);
  }
  const { set, preferences, tick, win } = setup();
  preferences({ handleHeight: 8192 });
  set("right");
  tick({ x: -1, y: 50 });
  tick({ x: -1, y: 50 }, 250);
  assert.equal(win.visible, true);
});

test("advanced tab width clamps, persists, and updates the handle painting geometry", () => {
  const { set, preferences, saved, handles } = setup();
  set("right");
  preferences({ handleWidth: 12 });
  assert.equal(preferences().handleWidth, 12);
  assert.equal(saved().handleWidth, 12);
  assert.equal(handles[0].bounds.width, 24);
  assert.ok(handles[0].webContents.sent.some(([channel, value]) => channel === "dock-handle:set-geometry" && value.visibleWidth === 12 && value.width === 24));
  assert.equal(normalizeDockPreferences({ handleWidth: 0 }).handleWidth, 5);
  assert.equal(normalizeDockPreferences({ handleWidth: 999 }).handleWidth, 24);
  assert.equal(normalizeDockPreferences({ handleWidth: NaN }).handleWidth, 5);
  assert.equal(setup(undefined, saved()).preferences().handleWidth, 12);
});

test("restores the classic 5px grip for previous default widths without discarding custom settings", () => {
  const old = { handleWidth: 8, handleHeight: 128, position: 22, activation: "click", panelHeight: 75 };
  const { preferences, saved } = setup(undefined, old);
  assert.deepEqual(preferences(), { ...old, handleWidth: 5 });
  assert.equal(setup(undefined, { ...old, handleWidth: 14 }).preferences().handleWidth, 14);
  preferences({ handleWidth: 8 });
  assert.equal(setup(undefined, saved()).preferences().handleWidth, 8);
});

test("the original v1.4.11 grip is painted separately from the transparent hit corridor", () => {
  const button = dockHandleHtml.match(/\bbutton\s*\{([^}]+)}/)[1];
  const grip = dockHandleHtml.match(/button::before\s*\{([^}]+)}/)[1];
  assert.match(button, /--dock-hit-width, 24px/);
  assert.match(button, /background: transparent/);
  assert.doesNotMatch(button, /mask-image/);
  assert.match(grip, /--dock-visible-width, 5px/);
  assert.match(grip, /border: 1px solid #584d3d40; border-radius: 4px; background: #b9b3a8/);
  assert.doesNotMatch(grip, /mask-image|gradient/);
  assert.match(grip, /pointer-events: none/);
  assert.match(dockHandleHtml, /html\[data-side="right"\] button::before \{ left: auto; right: 0; \}/);
});

test("the unpainted side of the tab still opens Dock on both edges", () => {
  for (const side of ["left", "right"]) {
    for (const activation of ["hover", "click"]) {
      const { win, set, preferences, tick, handleAction, handles } = setup();
      preferences({ activation });
      set(side);
      const handle = handles.at(-1).bounds;
      const point = { x: handle.x + (side === "left" ? 22 : 10), y: handle.y + 20 };
      assert.equal(win.visible, false);
      tick(point);
      if (activation === "hover") tick(point, 250);
      else {
        handleAction("press");
        handleAction("release");
      }
      assert.equal(win.visible, true);
    }
  }
});

test("a resized Dock stays open when triggered from the part of the tab beyond the panel", () => {
  for (const side of ["left", "right"]) {
    for (const activation of ["hover", "click"]) {
      const { win, set, preferences, tick, handleAction } = setup();
      set(side);
      preferences({ activation, handleHeight: 8192, panelHeight: 50, position: 100 });
      const edge = { x: side === "left" ? -1600 : -1, y: 100 };
      assert.ok(edge.y < win.bounds.y);
      tick(edge);
      if (activation === "click") {
        handleAction("press");
        handleAction("release");
      } else {
        tick(edge, 250);
      }
      assert.equal(win.visible, true);
      tick(edge);
      tick(edge, 400);
      assert.equal(win.visible, true);
      tick({ x: edge.x, y: 650 });
      tick({ x: side === "left" ? -1500 : -100, y: 650 });
      assert.equal(win.visible, true);
      tick({ x: -800, y: 650 });
      tick({ x: -800, y: 650 }, 300);
      assert.equal(win.visible, false);
    }
  }
});


test("opening Dock reapplies its edge after Windows restores stale window bounds", () => {
  const { win, set, handleAction } = setup();
  set("right");
  const expected = win.getBounds();
  win.setBounds({ ...expected, x: 0, width: 1200 });
  win.minimized = true;
  win.showInactive = () => { win.visible = true; win.alwaysOnTop = false; };
  handleAction("open");
  assert.deepEqual(win.getBounds(), expected);
  assert.equal(win.minimized, false);
  assert.equal(win.alwaysOnTop, true);
  assert.equal(win.raised, true);
  assert.equal(win.visible, true);
});

test("showing or collapsing a Dock survives a destroyed handle and recreates the tab", () => {
  const { win, set, show, tick, handles, handleAction, screen, preferences } = setup();
  set("left");
  const firstHandle = handles[0];
  firstHandle.destroy();
  assert.throws(() => handleAction("open"), /unavailable/);
  assert.doesNotThrow(() => screen.emit("display-metrics-changed"));
  assert.doesNotThrow(() => preferences({ handleWidth: 10 }));

  assert.equal(show(), true);
  assert.equal(win.visible, true);
  assert.equal(win.focused, true);

  // Moving away collapses the panel and recreates a live edge handle.
  tick({ x: -800, y: 400 });
  tick({ x: -800, y: 400 }, 300);
  assert.equal(win.visible, false);
  assert.equal(handles.length, 2);
  const replacement = handles[1];
  assert.equal(replacement.visible, true);
  assert.ok(replacement.webContents.sent.some(([channel, side]) => channel === "dock-handle:set-side" && side === "left"));

  // Even a handle destroyed without a prior "closed" event cannot crash show() or undock().
  replacement.destroyed = true;
  assert.equal(show(), true);
  assert.equal(win.visible, true);
  assert.doesNotThrow(() => set(null));
  assert.equal(win.visible, true);

  win.destroy();
  assert.equal(show(), false);
});

test("updates titleBarOverlay height when docking and undocking on win32", () => {
  const win = new FakeWindow();
  const overlays = [];
  win.setTitleBarOverlay = (options) => overlays.push(options);
  const handlers = new Map();
  const screen = new EventEmitter();
  screen.displays = [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  screen.getAllDisplays = () => screen.displays;
  screen.getCursorScreenPoint = () => ({ x: 800, y: 400 });
  screen.getDisplayMatching = () => screen.displays[0];
  const service = createDockWindowService({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    screen,
    platform: "win32",
    canControl: () => true,
    getWindow: () => win,
    getTitleBarOverlay: (docked) => ({ color: "#00000000", symbolColor: "#27231E", height: docked ? 38 : 43 }),
    timers: { setInterval: () => ({ unref() {} }), clearInterval: () => {} },
  });
  service.registerIpc();
  handlers.get("dock-window:set-side")({}, "right");
  handlers.get("dock-window:set-side")({}, null);
  assert.deepEqual(overlays, [
    { color: "#00000000", symbolColor: "#27231E", height: 38 },
    { color: "#00000000", symbolColor: "#27231E", height: 43 },
  ]);

  // Safely no-ops when setTitleBarOverlay is absent.
  const winNoOverlay = new FakeWindow();
  const handlers2 = new Map();
  const service2 = createDockWindowService({
    ipcMain: { handle: (channel, handler) => handlers2.set(channel, handler) },
    screen,
    platform: "win32",
    canControl: () => true,
    getWindow: () => winNoOverlay,
    getTitleBarOverlay: (docked) => ({ color: "#00000000", symbolColor: "#27231E", height: docked ? 38 : 43 }),
    timers: { setInterval: () => ({ unref() {} }), clearInterval: () => {} },
  });
  service2.registerIpc();
  assert.doesNotThrow(() => handlers2.get("dock-window:set-side")({}, "left"));
  assert.doesNotThrow(() => handlers2.get("dock-window:set-side")({}, null));
});
