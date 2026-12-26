import type { ExtensionPackage, PackageFile, ThemeOption } from "./types";
import { compatibleThemeOptions } from "./themePresets";
import { setExtensionThemeSurface, updateExtensionThemeSurfaceOptions } from "./themeSurface";
import { parseSanitizedSvgPrimitives, type SanitizedSvgPrimitive } from "./packages";
import { clearActiveIconPack, setActiveIconPack } from "../icons/iconPackStore";

export type ThemeCleanup = (() => void) & {
  updateOptions?: (nextOptions: Record<string, unknown>) => void;
};

const MIME: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf" };

function fileBlob(path: string, file: PackageFile) {
  const type = MIME[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
  if (file.encoding === "utf8") return new Blob([file.data], { type });
  return new Blob([Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0))], { type });
}

function optionValue(option: ThemeOption, value: unknown): string {
  if (option.type === "select") {
    return option.choices.find(choice => choice.value === value)?.value ?? option.default;
  }
  if (option.type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) return String(option.default);
    return String(Math.max(option.min ?? -Infinity, Math.min(option.max ?? Infinity, number)));
  }
  if (option.type === "boolean") return value === true ? "1" : "0";
  const text = String(value);
  // Values remain a single declaration; theme options cannot inject selectors.
  return /[;{}<>]/.test(text) ? String(option.default) : text;
}

function iconStyleDeclarations(pkg: ExtensionPackage): string[] {
  const style = pkg.manifest.icons?.style;
  if (!style) return [];
  const declarations: string[] = [];
  if (typeof style.strokeWidth === "number" && Number.isFinite(style.strokeWidth) && style.strokeWidth >= 1 && style.strokeWidth <= 2.6) {
    declarations.push(`--np-icon-stroke-width:${style.strokeWidth}`);
  }
  if (style.linecap === "round" || style.linecap === "butt" || style.linecap === "square") {
    declarations.push(`--np-icon-linecap:${style.linecap}`);
    declarations.push(`--np-icon-linejoin:${style.linecap === "round" ? "round" : "miter"}`);
  }
  return declarations;
}

function customOptionsCss(pkg: ExtensionPackage, options: Record<string, unknown>): string {
  const declarations = [
    ...iconStyleDeclarations(pkg),
    ...(pkg.manifest.options ?? [])
      .filter((option) => /^--[a-zA-Z][\w-]*$/.test(option.variable))
      .map((option) => `${option.variable}:${optionValue(option, options[option.key] ?? option.default)}`),
  ];
  return `body, .df-app, .df-mobile-dock, .df-mobile-floating-actions, .df-widget-root, .df-widget-popover-root {${declarations.join(";")}}`;
}

function syncThemePreset(pkg: ExtensionPackage, options: Record<string, unknown>) {
  const dataset = document.documentElement?.dataset;
  if (!dataset) return;
  const preset = pkg.manifest.options?.find(option => option.key === "preset" && option.type === "select");
  if (preset) dataset.navopathThemePreset = optionValue(preset, options.preset);
  else delete dataset.navopathThemePreset;
}

function applyThemeIcons(pkg: ExtensionPackage) {
  const brandMarks = pkg.manifest.icons?.style?.brandMarks === "monochrome" ? "monochrome" : "color";
  const dataset = document.documentElement?.dataset;
  if (dataset) {
    if (brandMarks === "monochrome") dataset.navopathBrandMarks = "monochrome";
    else delete dataset.navopathBrandMarks;
  }
  const overrides = new Map<string, readonly SanitizedSvgPrimitive[]>();
  const rawOverrides = pkg.manifest.icons?.overrides;
  if (rawOverrides) {
    for (const [iconId, relPath] of Object.entries(rawOverrides)) {
      if (iconId.toLowerCase().startsWith("brand.")) continue;
      const file = pkg.files[relPath];
      if (!file || file.encoding !== "utf8") continue;
      const primitives = parseSanitizedSvgPrimitives(file.data);
      if (primitives) overrides.set(iconId, primitives);
    }
  }
  if (brandMarks === "monochrome" || overrides.size > 0) {
    setActiveIconPack({ owner: pkg.manifest.id, brandMarks, overrides });
  } else {
    clearActiveIconPack();
  }
}

function surfaceOptions(pkg: ExtensionPackage, options: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries((pkg.manifest.options ?? []).map(option => {
    const value = options[option.key] ?? option.default;
    if (option.type === "number") return [option.key, Number(optionValue(option, value))];
    if (option.type === "select") return [option.key, optionValue(option, value)];
    return [option.key, value];
  }));
}

/** Community CSS follows the base stylesheet; explicit workspace choices stay inline. */
export function applyExtensionTheme(pkg: ExtensionPackage | null, options: Record<string, unknown>): ThemeCleanup {
  if (!pkg || pkg.manifest.kind !== "theme" || !pkg.manifest.styles) return () => {};
  options = compatibleThemeOptions(pkg.manifest, options);
  const stylesheet = pkg.files[pkg.manifest.styles];
  if (!stylesheet || stylesheet.encoding !== "utf8") return () => {};
  const urls = new Map<string, string>();
  const base = new URL(pkg.manifest.styles, "https://navopath-package.invalid/");
  const css = stylesheet.data.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (original, _quote: string, raw: string) => {
    const path = raw.trim().replace(/^navopath-resource:\/\//, "");
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(path)) return original;
    const resolved = new URL(path, base);
    let key: string;
    try { key = decodeURIComponent(resolved.pathname.replace(/^\//, "")); } catch { return original; }
    const file = pkg.files[key];
    if (!file) return original;
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(fileBlob(key, file)));
    return `url("${urls.get(key)}${resolved.hash}")`;
  });
  const style = document.createElement("style");
  style.dataset.navopathExtensionTheme = pkg.manifest.id;
  style.textContent = css;
  const custom = document.createElement("style");
  custom.dataset.navopathExtensionOptions = pkg.manifest.id;
  custom.textContent = customOptionsCss(pkg, options);
  document.head.append(style, custom);
  syncThemePreset(pkg, options);
  applyThemeIcons(pkg);
  setExtensionThemeSurface(pkg.manifest.surfaceEngine ?? null, pkg.manifest.id, surfaceOptions(pkg, options));
  const cleanup: ThemeCleanup = () => {
    style.remove();
    custom.remove();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    if (document.documentElement?.dataset) {
      delete document.documentElement.dataset.navopathThemePreset;
      delete document.documentElement.dataset.navopathBrandMarks;
    }
    clearActiveIconPack();
    setExtensionThemeSurface(null, null, {});
  };
  cleanup.updateOptions = (nextOptions: Record<string, unknown>) => {
    nextOptions = compatibleThemeOptions(pkg.manifest, nextOptions);
    custom.textContent = customOptionsCss(pkg, nextOptions);
    syncThemePreset(pkg, nextOptions);
    updateExtensionThemeSurfaceOptions(surfaceOptions(pkg, nextOptions));
  };
  return cleanup;
}
