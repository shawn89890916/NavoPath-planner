import { afterEach, expect, it, vi } from "vitest";
import {
  accentColorInk, applyDocumentTheme, buildThemePreferencePatch, getThemePreference,
  resolveEffectiveTheme, resolveInitialBootTheme, subscribeSystemTheme,
  THEME_PREFERENCE_STORAGE_KEY, RESOLVED_THEME_STORAGE_KEY,
} from "./theme";

afterEach(() => vi.unstubAllGlobals());

it("resolves account preference before legacy theme, cache and fallback", () => {
  const cache = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => cache.get(key) });
  expect(getThemePreference(null)).toBe("light");
  cache.set(RESOLVED_THEME_STORAGE_KEY, "dark");
  expect(getThemePreference({ baseMode: "invalid" })).toBe("dark");
  cache.set(THEME_PREFERENCE_STORAGE_KEY, "system");
  expect(getThemePreference(null)).toBe("system");
  expect(getThemePreference({ theme: "light" })).toBe("light");
  expect(getThemePreference({ baseMode: "system", theme: "dark" })).toBe("system");
  expect(resolveInitialBootTheme(false)).toBe("light");
  vi.stubGlobal("document", { documentElement: { dataset: { theme: "dark" } } });
  expect(resolveInitialBootTheme(false)).toBe("dark");
});

it("keeps device changes out of the account patch", () => {
  const account = Object.freeze({ baseMode: "system", theme: "dark" });
  expect(buildThemePreferencePatch("system")).toStrictEqual({ baseMode: "system" });
  expect(resolveEffectiveTheme(account, false)).toBe("light");
  expect(resolveEffectiveTheme(account, true)).toBe("dark");
  for (const theme of ["light", "dark"] as const) {
    const patch = buildThemePreferencePatch(theme);
    expect(patch).toEqual({ baseMode: theme, theme });
    expect(resolveEffectiveTheme(patch, theme === "light")).toBe(theme);
  }
});

it("synchronizes document, browser chrome and local boot cache even with blocked writes", () => {
  const root = { dataset: {}, style: {} };
  const body = { dataset: {} };
  const meta = {};
  const appendChild = vi.fn(() => meta);
  vi.stubGlobal("document", {
    documentElement: root, body, head: { appendChild },
    createElement: () => meta, querySelector: () => appendChild.mock.calls.length ? meta : null,
  });
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  applyDocumentTheme("dark", "system");
  expect(root).toEqual({ dataset: { theme: "dark", themePreference: "system" }, style: { colorScheme: "dark" } });
  expect(body.dataset).toEqual({ theme: "dark", navopathBaseTheme: "dark" });
  expect(meta).toEqual({ name: "theme-color", content: "#171717" });
  expect(setItem).toHaveBeenCalledWith(THEME_PREFERENCE_STORAGE_KEY, "system");
  expect(setItem).toHaveBeenCalledWith(RESOLVED_THEME_STORAGE_KEY, "dark");
  setItem.mockImplementation(() => { throw new Error("blocked"); });
  applyDocumentTheme("light", "system");
  expect(appendChild).toHaveBeenCalledTimes(1);
  expect(meta).toMatchObject({ content: "#F5F1E8" });
});

it.each([true, false])("subscribes and unsubscribes with modern API = %s", (modern) => {
  const add = vi.fn();
  const remove = vi.fn();
  const media = modern ? { addEventListener: add, removeEventListener: remove } : { addListener: add, removeListener: remove };
  vi.stubGlobal("window", { matchMedia: () => media });
  const listener = vi.fn();
  const stop = subscribeSystemTheme(listener);
  add.mock.calls[0].at(-1)({ matches: true });
  expect(listener).toHaveBeenCalledWith(true);
  stop();
  expect(remove.mock.calls).toEqual(add.mock.calls);
});

it("keeps the accent constraints in CSS", () => {
  expect(accentColorInk("#abcdef")).toBe("oklch(from #abcdef clamp(var(--accent-color-lightness-min, 0), l, var(--accent-color-lightness-max, 1)) calc(c * var(--accent-color-chroma, 1)) h)");
});

it("updates the workspace before settings load without overwriting cached preferences or requiring a head", () => {
  const root = { dataset: {}, style: {} };
  const setItem = vi.fn();
  vi.stubGlobal("document", { documentElement: root, head: null, querySelector: () => null });
  vi.stubGlobal("localStorage", { setItem });
  applyDocumentTheme("dark", "system", { persist: false });
  expect(root.dataset).toEqual({ theme: "dark", themePreference: "system" });
  expect(setItem).not.toHaveBeenCalled();
  applyDocumentTheme("dark", "system", { persist: true });
  expect(setItem).toHaveBeenCalledTimes(2);
});
