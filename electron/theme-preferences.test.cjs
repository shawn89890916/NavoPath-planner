const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  normalizeThemeSource,
  readThemeSource,
  writeThemeSource,
  resolveWindowBackgroundColor,
  resolveTitleBarOverlayOptions,
  DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT,
} = require("./theme-preferences.cjs");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-theme-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "userData", "theme-preferences.json");
}

test("stores only the selected source and replaces the file atomically", (t) => {
  const file = fixture(t);
  for (const themeSource of ["dark", "light", "system"]) {
    writeThemeSource(file, themeSource);
    assert.equal(readThemeSource(file), themeSource);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { themeSource });
    assert.equal(fs.existsSync(file + ".tmp"), false);
  }
});

test("invalid IPC values leave the last good file intact", (t) => {
  const file = fixture(t);
  writeThemeSource(file, "system");
  for (const value of [null, undefined, "auto", "Dark", {}, ["dark"], 1]) {
    assert.equal(normalizeThemeSource(value), "light");
    assert.throws(() => writeThemeSource(file, value), TypeError);
    assert.equal(readThemeSource(file), "system");
  }
});

test("missing or corrupt preferences fall back to light", (t) => {
  const file = fixture(t);
  assert.equal(readThemeSource(file), "light");
  writeThemeSource(file, "dark");
  for (const content of ["{", "null", '{"themeSource":"wrong"}']) {
    fs.writeFileSync(file, content);
    assert.equal(readThemeSource(file), "light");
  }
});

test("window backgrounds match boot colors", () => {
  assert.equal(resolveWindowBackgroundColor(true), "#171717");
  assert.equal(resolveWindowBackgroundColor(false), "#F5F1E8");
});

test("title bar overlay options adapt to theme and custom height", () => {
  assert.deepEqual(resolveTitleBarOverlayOptions(false), {
    color: "#00000000",
    symbolColor: "#27231E",
    height: DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  });
  assert.deepEqual(resolveTitleBarOverlayOptions(true), {
    color: "#00000000",
    symbolColor: "#ECECEC",
    height: DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  });
  assert.deepEqual(resolveTitleBarOverlayOptions(false, DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT), {
    color: "#00000000",
    symbolColor: "#27231E",
    height: DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT,
  });
});
