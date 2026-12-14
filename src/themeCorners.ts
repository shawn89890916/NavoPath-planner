import type { Settings } from "./types";
import { isNavoLiquidGlass } from "./extensions/themePresets";

export const THEME_CORNER_DEFAULT = 32;
export const THEME_CORNER_DEFAULTS_VERSION = 1;

type ThemeSettings = Pick<Settings, "extensions" | "extensionConfigs" | "surfaceStyle" | "themeCornerRadii">;

export function selectedThemePreset(settings?: ThemeSettings) {
  const extensions = settings?.extensions;
  const key = extensions?.activeTheme || "";
  const manifest = extensions?.installed[key]?.manifest;
  const option = manifest?.options?.find(option => option.key === "preset" && option.type === "select");
  const saved = settings?.extensionConfigs?.[key]?.preset;
  const options = option?.type === "select" ? option.choices.filter(choice => !isNavoLiquidGlass(manifest) || choice.value !== "frost") : [];
  const value = options.find(choice => choice.value === saved)?.value ?? (option?.type === "select" ? options.find(choice => choice.value === option.default)?.value ?? options[0]?.value : "") ?? "";
  return { key, manifest, options, value };
}

export function themeCorners(settings?: ThemeSettings) {
  const { key, manifest, value } = selectedThemePreset(settings);
  const glass = settings?.surfaceStyle === "liquid-glass" || manifest?.surfaceEngine === "liquid-glass";
  const id = key && manifest ? "theme/" + key + (value ? "/" + value : "") : glass ? "liquid-glass" : "flat";
  const max = glass ? 80 : 64;
  const themeId = manifest?.kind === "theme" ? manifest.id : undefined;
  const defaultValue = themeId === "retro-98" ? 0 : THEME_CORNER_DEFAULT;
  const oldFrostRadius = isNavoLiquidGlass(manifest) && settings?.extensionConfigs?.[key]?.preset === "frost"
    ? settings.themeCornerRadii?.[`theme/${key}/frost`] : undefined;
  return { id, max, value: Math.min(max, settings?.themeCornerRadii?.[id] ?? oldFrostRadius ?? (isNavoLiquidGlass(manifest) ? settings?.themeCornerRadii?.["liquid-glass"] : undefined) ?? defaultValue) };
}

const themeKey = /^(flat|liquid-glass|theme\/[a-z0-9._-]{1,80}:[a-z0-9._-]{1,80}(\/[a-z0-9-]{1,80})?)$/i;

export function normalizeThemeCorners(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).slice(0, 100).filter(([key, radius]) =>
    themeKey.test(key) &&
    typeof radius === "number" && Number.isFinite(radius),
  ).map(([key, radius]) => [key, Math.min(80, Math.max(0, Math.round(radius)))]));
}
