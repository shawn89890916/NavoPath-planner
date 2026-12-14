const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  readTrayCloseHintShown,
  writeTrayCloseHintShown,
} = require("./device-preferences.cjs");
const {
  buildRecoveryPageDataUrl,
  buildSafeModeTarget,
  createCrashLoopGuard,
} = require("./window-recovery.cjs");

test("createCrashLoopGuard allows bounded auto-reloads then switches to recovery", () => {
  let now = 1000;
  const guard = createCrashLoopGuard({ maxCrashes: 2, windowMs: 15_000, now: () => now });
  assert.deepEqual(guard.recordCrash(), { crashCount: 1, shouldAutoReload: true });
  now += 2000;
  assert.deepEqual(guard.recordCrash(), { crashCount: 2, shouldAutoReload: true });
  now += 2000;
  assert.deepEqual(guard.recordCrash(), { crashCount: 3, shouldAutoReload: false });
  now += 20_000;
  assert.deepEqual(guard.recordCrash(), { crashCount: 1, shouldAutoReload: true });
});

test("buildSafeModeTarget adds safe-mode=1 without breaking existing query params", () => {
  assert.equal(
    buildSafeModeTarget("http://127.0.0.1:5173/app?compactWindow=1"),
    "http://127.0.0.1:5173/app?compactWindow=1&safe-mode=1",
  );
  assert.equal(
    buildSafeModeTarget("file:///D:/NavoPath/dist/index.html"),
    "file:///D:/NavoPath/dist/index.html?safe-mode=1",
  );
});

test("buildRecoveryPageDataUrl escapes reason text and encodes reload/safe-mode links", () => {
  const dataUrl = buildRecoveryPageDataUrl({
    zh: true,
    reason: "<script>alert(1)</script>",
    reloadUrl: "file:///D:/NavoPath/dist/index.html",
  });
  assert.ok(dataUrl.startsWith("data:text/html;charset=utf-8,"));
  const html = decodeURIComponent(dataUrl.slice("data:text/html;charset=utf-8,".length));
  assert.ok(html.includes("页面加载遇到问题"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("file:///D:/NavoPath/dist/index.html?safe-mode=1"));
});

test("readTrayCloseHintShown and writeTrayCloseHintShown persist once-only tray hint state", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-tray-hint-"));
  const filePath = path.join(dir, "tray-close-hint.json");
  try {
    assert.equal(readTrayCloseHintShown(filePath), false);
    writeTrayCloseHintShown(filePath, true);
    assert.equal(readTrayCloseHintShown(filePath), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
