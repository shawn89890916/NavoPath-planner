const test = require("node:test");
const assert = require("node:assert/strict");
const { acceleratorToVirtualKeys, createHoldWatcher, createVoiceHudService, normalizeShortcut } = require("./voice-hud-window.cjs");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");

function createFakeHarness({ platform = "win32", nowSeq = [0, 400], deferLoad = false } = {}) {
  const sent = [];
  const mainSent = [];
  let showMainCalls = 0;
  let registered = new Map();
  let ipcHandlers = new Map();
  let ipcListeners = new Map();
  let watcher = null;
  let lastWindow = null;
  let nowIdx = 0;

  class FakeWindow {
    constructor() {
      this.destroyed = false;
      this.shown = false;
      this._finishLoad = null;
      lastWindow = this;
      this.webContents = {
        on: (event, fn) => {
          if (event === "did-finish-load") {
            this._finishLoad = fn;
            if (!deferLoad) setImmediate(fn);
          }
        },
        send: (channel, payload) => sent.push({ channel, payload }),
      };
      this.ignoreMouseCalls = [];
      this.focusableCalls = [];
      this.boundsCalls = [];
    }
    triggerLoad() { this._finishLoad?.(); }
    isDestroyed() { return this.destroyed; }
    on() {}
    setBounds(b) { this.boundsCalls.push(b); }
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setIgnoreMouseEvents(...args) { this.ignoreMouseCalls.push(args); }
    setFocusable(val) { this.focusableCalls.push(val); }
    focus() {}
    showInactive() { this.shown = true; }
    show() { this.shown = true; }
    hide() { this.shown = false; }
    loadFile() { return Promise.resolve(); }
    close() { this.destroyed = true; }
  }

  const service = createVoiceHudService({
    platform,
    BrowserWindow: FakeWindow,
    screen: {
      getCursorScreenPoint: () => ({ x: 100, y: 100 }),
      getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }),
      getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }),
    },
    globalShortcut: {
      register: (acc, fn) => { registered.set(acc, fn); return true; },
      unregister: (acc) => registered.delete(acc),
    },
    ipcMain: {
      handle: (channel, fn) => ipcHandlers.set(channel, fn),
      on: (channel, fn) => ipcListeners.set(channel, fn),
    },
    getPrimaryWindow: () => ({
      isDestroyed: () => false,
      webContents: { send: (channel, payload) => mainSent.push({ channel, payload }) },
    }),
    showMainWindow: () => { showMainCalls += 1; },
    now: () => nowSeq[Math.min(nowIdx++, nowSeq.length - 1)],
    createHoldWatcher: (opts) => {
      watcher = {
        watching: false,
        vks: [],
        watch(vks) { this.watching = true; this.vks = vks; },
        cancel() { this.watching = false; },
        dispose() { this.watching = false; },
        emitRelease() { opts.onRelease(); },
        emitUnavailable() { opts.onUnavailable?.(); },
      };
      return watcher;
    },
    readPreferences: () => ({ enabled: true, shortcut: "Alt+N" }),
    writePreferences: () => {},
  });

  return { service, sent, mainSent, registered, ipcHandlers, ipcListeners, getWatcher: () => watcher, getWindow: () => lastWindow, getShowMainCalls: () => showMainCalls };
}

test("normalizes shortcuts and converts accelerators to virtual keys", () => {
  assert.equal(normalizeShortcut("alt+n"), "Alt+N");
  assert.equal(normalizeShortcut(""), "Alt+N");
  assert.deepEqual(acceleratorToVirtualKeys("Alt+N"), [0x12, 0x4e]);
  assert.deepEqual(acceleratorToVirtualKeys("Ctrl+Shift+Space"), [0x11, 0x10, 0x20]);
});

test("long press (>=260ms) stops and submits on release", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1450] });
  h.service.registerIpc();
  const status = h.service.initShortcut();
  assert.equal(status.ok, true);
  assert.equal(h.registered.has("Alt+N"), true);

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.service.getPhase(), "holding");
  assert.deepEqual(h.getWatcher().vks, [0x12, 0x4e]);

  // OS key repeat must be ignored while holding
  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "holding");

  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "processing");
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:stop-and-submit"), true);
  h.service.dispose();
  assert.equal(h.registered.size, 0);
});

test("short tap (<260ms) enters keyboard input mode without starting mic", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1120] });
  h.service.registerIpc();
  h.service.initShortcut();

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.service.getPhase(), "holding");

  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "typing");
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:mode" && item.payload.mode === "fallback-text"), true);

  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "holding-inline");
  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "idle");
  h.service.dispose();
});

test("release before did-finish-load cancels pending long-press and switches short-tap to typing", async () => {
  const longHarness = createFakeHarness({ nowSeq: [1000, 1450], deferLoad: true });
  longHarness.service.registerIpc();
  longHarness.service.initShortcut();
  longHarness.service.triggerShortcutForTest();
  assert.equal(longHarness.service.getPhase(), "holding");

  longHarness.getWatcher().emitRelease();
  assert.equal(longHarness.service.getPhase(), "idle");
  assert.equal(longHarness.getWindow().shown, false);
  longHarness.getWindow().triggerLoad();
  assert.equal(longHarness.sent.some((item) => item.channel === "voice-hud:start"), false);
  longHarness.service.dispose();

  const shortHarness = createFakeHarness({ nowSeq: [1000, 1120], deferLoad: true });
  shortHarness.service.registerIpc();
  shortHarness.service.initShortcut();
  shortHarness.service.triggerShortcutForTest();
  shortHarness.getWatcher().emitRelease();
  assert.equal(shortHarness.service.getPhase(), "typing");
  shortHarness.getWindow().triggerLoad();
  assert.equal(shortHarness.sent.some((item) => item.channel === "voice-hud:start" && item.payload.mode === "fallback-text"), true);
  shortHarness.service.dispose();
});

test("hold watcher crash/exit triggers onUnavailable and recovers holding phase", async () => {
  let unavailableCalls = 0;
  let releaseCalls = 0;
  const fakeChild = new EventEmitter();
  fakeChild.stdin = new PassThrough();
  fakeChild.stdout = new PassThrough();
  fakeChild.killed = false;
  fakeChild.kill = () => { fakeChild.killed = true; };

  const watcher = createHoldWatcher({
    platform: "win32",
    spawnImpl: () => fakeChild,
    onRelease: () => { releaseCalls += 1; },
    onUnavailable: () => { unavailableCalls += 1; },
  });

  watcher.watch([0x12, 0x4e]);
  fakeChild.stdout.write("up 999\n");
  assert.equal(releaseCalls, 0);
  fakeChild.emit("exit", 1);
  assert.equal(unavailableCalls, 1);

  const h = createFakeHarness({ nowSeq: [1000, 1120] });
  h.service.registerIpc();
  h.service.initShortcut();
  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.service.getPhase(), "holding");
  h.getWatcher().emitUnavailable();
  assert.equal(h.service.getPhase(), "typing");
  h.service.dispose();
});

test("holding Alt+N while result card is open stays visible with inline-holding mode", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1450, 2000, 2100] });
  h.service.registerIpc();
  h.service.initShortcut();

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  const setPhase = h.ipcListeners.get("voice-hud:set-phase");
  const sender = { sender: h.getWindow().webContents };
  setPhase(sender, "result");
  assert.equal(h.service.getPhase(), "result");

  // Long hold while result card is visible -> stays shown, emits inline-holding, submits on release
  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "holding-inline");
  assert.equal(h.getWindow().shown, true);
  assert.equal(
    h.sent.some((item) => item.channel === "voice-hud:mode" && item.payload.mode === "inline-holding"),
    true,
  );

  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "processing");
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:stop-and-submit"), true);

  // Short tap while result card is visible -> focuses follow-up instead of closing
  setPhase(sender, "result");
  h.sent.length = 0;
  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "holding-inline");
  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "result");
  assert.equal(h.getWindow().shown, true);
  assert.equal(
    h.sent.some((item) => item.channel === "voice-hud:mode" && item.payload.mode === "focus-followup"),
    true,
  );
  h.service.dispose();
});

test("voice-hud:set-interactive passes false without forward flag when interactive is true", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1120] });
  h.service.registerIpc();
  h.service.initShortcut();

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  const win = h.getWindow();
  win.ignoreMouseCalls.length = 0;

  const setInteractive = h.ipcListeners.get("voice-hud:set-interactive");
  const sender = { sender: win.webContents };
  setInteractive(sender, true);
  assert.deepEqual(win.ignoreMouseCalls.at(-1), [false]);

  setInteractive(sender, false);
  assert.deepEqual(win.ignoreMouseCalls.at(-1), [true, { forward: true }]);
  h.service.dispose();
});

test("voice-hud status fallback-text sets typing phase, holding-inline disables focusable, resize hugs card, and focus-entity shows main window", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1450] });
  h.service.registerIpc();
  h.service.initShortcut();
  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  const win = h.getWindow();
  const sender = { sender: win.webContents };

  h.ipcListeners.get("voice-hud:status")(sender, { phase: "fallback-text" });
  assert.equal(h.service.getPhase(), "typing");
  assert.deepEqual(win.ignoreMouseCalls.at(-1), [false]);
  assert.equal(win.focusableCalls.at(-1), true);

  win.focusableCalls.length = 0;
  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "holding-inline");
  assert.equal(win.focusableCalls[0], false);

  h.ipcListeners.get("voice-hud:resize")(sender, { width: 240, height: 80 });
  assert.equal(win.boundsCalls.at(-1).width, 240);
  assert.equal(win.boundsCalls.at(-1).height, 80);

  h.ipcListeners.get("voice-hud:action")(sender, { type: "focus-entity", entity: "task", targetId: "t1" });
  assert.equal(h.getShowMainCalls(), 1);
  h.ipcListeners.get("voice-hud:action")(sender, { type: "open-settings", category: "plugins", anchor: "ai-provider" });
  assert.equal(h.getShowMainCalls(), 2);

  h.ipcListeners.get("voice-hud:hide")(sender);
  assert.equal(h.service.getPhase(), "idle");
  assert.equal(h.mainSent.some((item) => item.channel === "voice-hud:state" && item.payload.active === true && item.payload.phase === "holding"), true);
  assert.equal(h.mainSent.some((item) => item.channel === "voice-hud:state" && item.payload.active === false && item.payload.phase === "idle"), true);
  h.service.dispose();
});

test("temporary Escape global shortcut registers only while holding or processing and cancels active run", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1450] });
  h.service.registerIpc();
  h.service.initShortcut();
  assert.equal(h.registered.has("Escape"), false);

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.service.getPhase(), "holding");
  assert.equal(h.registered.has("Escape"), true);

  // Move to typing -> Escape unregistered so user can type normally
  const sender = { sender: h.getWindow().webContents };
  h.ipcListeners.get("voice-hud:status")(sender, { phase: "fallback-text" });
  assert.equal(h.registered.has("Escape"), false);

  // Move to processing -> Escape registered again
  h.ipcListeners.get("voice-hud:submit-text")(sender, { text: "测试" });
  assert.equal(h.service.getPhase(), "processing");
  assert.equal(h.registered.has("Escape"), true);

  // Press global Escape -> sends cancel to main, cancel-dismiss to HUD, and unregisters Escape
  h.registered.get("Escape")();
  assert.equal(h.service.getPhase(), "idle");
  assert.equal(h.registered.has("Escape"), false);
  assert.equal(h.mainSent.some((item) => item.channel === "voice-hud:action" && item.payload.type === "cancel"), true);
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:mode" && item.payload.mode === "cancel-dismiss"), true);

  h.service.dispose();
  assert.equal(h.registered.has("Escape"), false);
});

if (process.platform === "win32") {
  test("live win32 hold watcher detects released Alt+N without Add-Type temp DLL", { timeout: 25_000 }, async () => {
    const start = Date.now();
    let released = false;
    let unavailable = false;
    const watcher = createHoldWatcher({
      platform: "win32",
      onRelease: () => { released = true; },
      onUnavailable: () => { unavailable = true; },
    });
    try {
      watcher.watch([0x12, 0x4e]);
      const deadline = Date.now() + 15_000;
      while (!released && !unavailable && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(unavailable, false, "watcher should not crash/exit");
      assert.equal(released, true, `expected release within 15s (elapsed ${Date.now() - start}ms)`);
    } finally {
      watcher.dispose();
    }
  });
}
