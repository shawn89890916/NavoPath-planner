const fs = require("node:fs");
const path = require("node:path");

const THEME_BACKGROUND_LIGHT = "#F5F1E8";
const THEME_BACKGROUND_DARK = "#171717";
const DESKTOP_HEADER_HEIGHT = 44;
const DESKTOP_TITLEBAR_OVERLAY_HEIGHT = 43;
const DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT = 38;
const TITLEBAR_SYMBOL_LIGHT = "#27231E";
const TITLEBAR_SYMBOL_DARK = "#ECECEC";

function normalizeThemeSource(value) {
  return value === "light" || value === "dark" || value === "system" ? value : "light";
}

function readThemeSource(filePath) {
  try {
    return normalizeThemeSource(JSON.parse(fs.readFileSync(filePath, "utf8")).themeSource);
  } catch {
    return "light";
  }
}

function writeThemeSource(filePath, themeSource) {
  if (normalizeThemeSource(themeSource) !== themeSource) throw new TypeError("Invalid theme source");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify({ themeSource }), "utf8");
  fs.renameSync(temporaryPath, filePath);
}

function resolveWindowBackgroundColor(dark) {
  return dark ? THEME_BACKGROUND_DARK : THEME_BACKGROUND_LIGHT;
}

function resolveTitleBarOverlayOptions(dark, height = DESKTOP_TITLEBAR_OVERLAY_HEIGHT) {
  return {
    color: "#00000000",
    symbolColor: dark ? TITLEBAR_SYMBOL_DARK : TITLEBAR_SYMBOL_LIGHT,
    height,
  };
}

module.exports = {
  THEME_BACKGROUND_LIGHT, THEME_BACKGROUND_DARK,
  DESKTOP_HEADER_HEIGHT, DESKTOP_TITLEBAR_OVERLAY_HEIGHT, DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT,
  TITLEBAR_SYMBOL_LIGHT, TITLEBAR_SYMBOL_DARK,
  normalizeThemeSource, readThemeSource, writeThemeSource, resolveWindowBackgroundColor, resolveTitleBarOverlayOptions,
};
