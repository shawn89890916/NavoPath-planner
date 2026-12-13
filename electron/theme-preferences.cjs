const fs = require("node:fs");
const path = require("node:path");

const THEME_BACKGROUND_LIGHT = "#F5F1E8";
const THEME_BACKGROUND_DARK = "#171717";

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

module.exports = {
  THEME_BACKGROUND_LIGHT, THEME_BACKGROUND_DARK, normalizeThemeSource,
  readThemeSource, writeThemeSource, resolveWindowBackgroundColor,
};
