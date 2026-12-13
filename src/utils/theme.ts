import type { EffectiveTheme, ThemePreference } from "../types";
export type { EffectiveTheme, ThemePreference } from "../types";

type ThemeSettings = { baseMode?: unknown; theme?: unknown } | null | undefined;

export const THEME_PREFERENCE_STORAGE_KEY = "navopath:theme-preference";
export const RESOLVED_THEME_STORAGE_KEY = "navopath:resolved-theme";
export const THEME_COLOR_LIGHT = "#F5F1E8";
export const THEME_COLOR_DARK = "#171717";
const query = "(prefers-color-scheme: dark)";

function isTheme(value: unknown): value is EffectiveTheme {
  return value === "dark" || value === "light";
}

function preferenceOf(settings: ThemeSettings): ThemePreference | undefined {
  const mode = settings?.baseMode;
  if (mode === "system" || isTheme(mode)) return mode;
  if (isTheme(settings?.theme)) return settings.theme;
}

function cachedPreference() {
  try {
    return preferenceOf({
      baseMode: localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY),
      theme: localStorage.getItem(RESOLVED_THEME_STORAGE_KEY),
    });
  } catch { return undefined; }
}

export function getThemePreference(settings: ThemeSettings): ThemePreference {
  return preferenceOf(settings) ?? cachedPreference() ?? "light";
}

export function resolveEffectiveTheme(settings: ThemeSettings, systemPrefersDark = false): EffectiveTheme {
  const mode = preferenceOf(settings) ?? "light";
  return mode === "system" ? (systemPrefersDark ? "dark" : "light") : mode;
}

export function systemIsDark() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches);
}

export function resolveInitialBootTheme(systemPrefersDark = systemIsDark()): EffectiveTheme {
  const initial = typeof document !== "undefined" && document.documentElement.dataset.theme;
  if (isTheme(initial)) return initial;
  return resolveEffectiveTheme({ baseMode: cachedPreference() ?? "system" }, systemPrefersDark);
}

export function buildThemePreferencePatch(preference: ThemePreference) {
  return preference === "system" ? { baseMode: preference } : { baseMode: preference, theme: preference };
}

export function applyDocumentTheme(effective: EffectiveTheme, preference: ThemePreference = effective, options?: { persist?: boolean }) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = effective;
  root.dataset.themePreference = preference;
  root.style.colorScheme = effective;
  if (document.body) {
    document.body.dataset.navopathBaseTheme = effective;
    document.body.dataset.theme = effective;
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.head?.appendChild(document.createElement("meta"));
  if (meta) {
    meta.name = "theme-color";
    meta.content = effective === "dark" ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
  }
  if (options?.persist === false) return;
  try {
    localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, preference);
    localStorage.setItem(RESOLVED_THEME_STORAGE_KEY, effective);
  } catch { /* Private browsing may disable storage. */ }
}

export function subscribeSystemTheme(listener: (dark: boolean) => void) {
  const media = typeof window !== "undefined" && window.matchMedia?.(query);
  if (!media) return () => {};
  const change = (event: MediaQueryListEvent) => listener(event.matches);
  if (media.addEventListener) {
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }
  media.addListener(change);
  return () => media.removeListener(change);
}

export function accentColorInk(color: string) {
  return `oklch(from ${color} clamp(var(--accent-color-lightness-min, 0), l, var(--accent-color-lightness-max, 1)) calc(c * var(--accent-color-chroma, 1)) h)`;
}
