const test = require("node:test");
const assert = require("node:assert/strict");
const { acceleratorToVirtualKeys, createVoiceHudService, normalizeShortcut } = require("./voice-hud-window.cjs");

function createFakeHarness({ platform = "win32", nowSeq = [0, 400] } = {}) {
  const sent = [];
  const mainSent = [];
  let registered = new Map();
  let ipcHandlers = new Map();
  let ipcListeners = new Map();
  let watcher = null;
  let nowIdx = 0;

  class FakeWindow {
    constructor() {
      this.destroyed = false;
      this.shown = false;
      this.webContents = {
        on: (event, fn) => {
          if (event === "did-finish-load") setImmediate(fn);
        },
        send: (channel, payload) => sent.push({ channel, payload }),
      };
    }
    isDestroyed() { return this.destroyed; }
    on() {}
    setBounds() {}
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setIgnoreMouseEvents() {}
    setFocusable() {}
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
    now: () => nowSeq[Math.min(nowIdx++, nowSeq.length - 1)],
    createHoldWatcher: (opts) => {
      watcher = {
        watching: false,
        vks: [],
        watch(vks) { this.watching = true; this.vks = vks; },
        cancel() { this.watching = false; },
        dispose() { this.watching = false; },
        emitRelease() { opts.onRelease(); },
      };
      return watcher;
    },
    readPreferences: () => ({ enabled: true, shortcut: "Alt+N" }),
    writePreferences: () => {},
  });

  return { service, sent, mainSent, registered, ipcHandlers, ipcListeners, getWatcher: () => watcher };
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

test("short tap (<260ms) locks hands-free mode and second tap submits", async () => {
  const h = createFakeHarness({ nowSeq: [1000, 1120] });
  h.service.registerIpc();
  h.service.initShortcut();

  h.service.triggerShortcutForTest();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.service.getPhase(), "holding");

  h.getWatcher().emitRelease();
  assert.equal(h.service.getPhase(), "locked");
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:mode" && item.payload.mode === "locked"), true);

  h.service.triggerShortcutForTest();
  assert.equal(h.service.getPhase(), "processing");
  assert.equal(h.sent.some((item) => item.channel === "voice-hud:stop-and-submit"), true);
  h.service.dispose();
});
