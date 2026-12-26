import { isPluginMcpDeclaration, isSafePluginConfigKey } from "../../shared/pluginMcp.ts";
import type { ExtensionManifest, ExtensionPackage, ExtensionPlatform, ExtensionPreferences, ExtensionSource, InstalledExtension } from "./types";
import type { Settings } from "../types";

import { validV2PreviewPermissions } from "./v2PreviewPolicy.ts";
import { parseSanitizedSvgPrimitives, validateMonochromeSvgIcon, type SanitizedSvgPrimitive } from "../icons/svgSanitize.ts";
import { isProtectedBrandIconId, isValidNavoIconId } from "../icons/registry.ts";
import packageInfo from "../../package.json" with { type: "json" };

export { parseSanitizedSvgPrimitives, type SanitizedSvgPrimitive };

export const APP_VERSION = packageInfo.version;
export const COMPACT_DOCK_LIMITS = [4, 5, 6, 7];
export const DEFAULT_COMPACT_DOCK_LIMIT = 5;
export const OFFICIAL_SOURCE: ExtensionSource = { id: "official", name: "NavoPath Community", url: "https://raw.githubusercontent.com/shawn89890916/NavoPath-planner/main/public/extensions/catalog.json" };
export const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
export const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
export async function readExtensionResponse(response: Response): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  if (Number(response.headers.get("content-length")) > MAX_PACKAGE_BYTES) throw new Error("Package exceeds 20 MiB");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty download");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > MAX_PACKAGE_BYTES) {
      await reader.cancel();
      throw new Error("Package exceeds 20 MiB");
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
export const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);
const safeId = (value: unknown) => typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(value) && !["constructor", "prototype", "__proto__"].includes(value);
export function safePath(path: string): boolean { return !!path && path.length < 240 && !path.startsWith("/") && !path.includes("\\") && !path.includes(":") && path.split("/").every(part => part && part !== "." && part !== ".." && !["__proto__", "constructor", "prototype"].includes(part)); }
function validSelectOption(option: Record<string, unknown>, cssTokens = false): boolean {
  if (typeof option.default !== "string" || option.default.length > 1000 ||
    !Array.isArray(option.choices) || !option.choices.length || option.choices.length > 100) return false;
  const values = new Set<string>();
  for (const choice of option.choices) {
    if (!isRecord(choice) || typeof choice.value !== "string" || choice.value.length > 1000 ||
      typeof choice.label !== "string" || choice.label.length > 200 || !choice.label.trim() ||
      values.has(choice.value) || (cssTokens && !/^[a-z][a-z0-9-]{0,79}$/.test(choice.value))) return false;
    values.add(choice.value);
  }
  return values.has(option.default);
}

function validThemeOption(option: unknown): boolean {
  if (!isRecord(option) || !safeId(option.key) || typeof option.label !== "string" ||
    typeof option.variable !== "string" || !/^--[a-z][a-z0-9-]*$/.test(option.variable)) return false;
  if (option.type === "select") return option.step === undefined && validSelectOption(option, true);
  return ["color", "number", "string", "boolean"].includes(option.type) &&
    ["string", "number", "boolean"].includes(typeof option.default) &&
    (option.step === undefined || (option.type === "number" && typeof option.step === "number" &&
      Number.isFinite(option.step) && option.step > 0));
}

function validPluginSettingOptions(input: unknown): boolean {
  if (!Array.isArray(input) || input.length > 100) return false;
  const keys = new Set<string>();
  const text = (value: unknown, max = 1000): value is string => typeof value === "string" && value.length <= max;
  for (const option of input) {
    if (!isRecord(option) || typeof option.key !== "string" || !isSafePluginConfigKey(option.key) || keys.has(option.key)
      || !text(option.label, 200) || !option.label.trim() || (option.description !== undefined && !text(option.description))) return false;
    keys.add(option.key);
    if (option.type === "boolean") { if (typeof option.default !== "boolean") return false; }
    else if (option.type === "number") {
      if (typeof option.default !== "number" || !Number.isFinite(option.default)) return false;
      for (const bound of [option.min, option.max, option.step]) if (bound !== undefined && (typeof bound !== "number" || !Number.isFinite(bound))) return false;
      if ((option.min !== undefined && option.default < option.min) || (option.max !== undefined && option.default > option.max)
        || (option.min !== undefined && option.max !== undefined && option.min > option.max) || (option.step !== undefined && option.step <= 0)) return false;
    } else if (option.type === "string") { if (!text(option.default, 10000)) return false; }
    else if (option.type === "color") { if (typeof option.default !== "string" || !/^#[0-9a-f]{6}$/i.test(option.default)) return false; }
    else if (option.type === "select") { if (!validSelectOption(option)) return false; } else return false;
  }
  return true;
}
function validateThemeIcons(input: unknown, kind: string): void {
  if (kind !== "theme") throw new Error("Theme icons are only supported for themes");
  if (!isRecord(input)) throw new Error("Invalid theme icons declaration");
  if (input.style !== undefined) {
    if (!isRecord(input.style)) throw new Error("Invalid theme icon style");
    if (input.style.strokeWidth !== undefined && (typeof input.style.strokeWidth !== "number" || !Number.isFinite(input.style.strokeWidth) || input.style.strokeWidth < 1 || input.style.strokeWidth > 2.6)) {
      throw new Error("Theme icon strokeWidth must be a finite number between 1 and 2.6");
    }
    if (input.style.linecap !== undefined && !["round", "butt", "square"].includes(input.style.linecap)) {
      throw new Error("Invalid theme icon linecap");
    }
    if (input.style.brandMarks !== undefined && !["color", "monochrome"].includes(input.style.brandMarks)) {
      throw new Error("Invalid theme icon brandMarks mode");
    }
  }
  if (input.overrides !== undefined) {
    if (!isRecord(input.overrides)) throw new Error("Invalid theme icon overrides");
    const entries = Object.entries(input.overrides);
    if (entries.length > 120) throw new Error("Too many theme icon overrides");
    for (const [iconId, path] of entries) {
      if (isProtectedBrandIconId(iconId)) throw new Error(`Protected brand icon cannot be overridden: ${iconId}`);
      if (!isValidNavoIconId(iconId)) throw new Error(`Invalid theme icon id: ${iconId}`);
      if (typeof path !== "string" || !safePath(path) || !/\.svg$/i.test(path)) throw new Error(`Invalid theme icon override path: ${iconId}`);
    }
  }
}

export function validateManifest(input: unknown): ExtensionManifest {
  if (!isRecord(input) || !safeId(input.id) || !["plugin", "theme"].includes(input.kind) || ![1, 2].includes(input.apiVersion)) throw new Error("Invalid extension manifest / 插件声明无效");
  if (input.apiVersion === 2 && (input.kind !== "plugin" || !validV2PreviewPermissions(input.permissions) || input.desktop !== undefined || input.styles !== undefined || input.mcp !== undefined || input.settingsOptions !== undefined)) throw new Error("Unsupported protocol 2 preview declaration / V2 预览声明不受支持");
  for (const key of ["name", "description", "author", "version", "minAppVersion"]) if (typeof input[key] !== "string" || !input[key].trim() || input[key].length > 2000) throw new Error(`Invalid manifest ${key}`);
  if (![input.version, input.minAppVersion].every(v => /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v))) throw new Error("Invalid extension version");
  if (!Array.isArray(input.platforms) || !input.platforms.length || !input.platforms.every((p: unknown) => ["desktop", "web", "mobile"].includes(p as string))) throw new Error("Invalid extension platforms");
  for (const key of ["main", "desktop", "styles", "icon"]) if (input[key] !== undefined && (typeof input[key] !== "string" || !safePath(input[key]))) throw new Error(`Invalid entry ${key}`);
  if (input.icon !== undefined && !/\.svg$/i.test(input.icon)) throw new Error("Plugin icon must be an SVG file");
  if (input.previews !== undefined && (!isRecord(input.previews) || typeof input.previews.light !== "string" || typeof input.previews.dark !== "string")) throw new Error("Previews require light and dark images");
  for (const preview of [input.preview, input.previews?.light, input.previews?.dark]) if (preview !== undefined && (typeof preview !== "string" || !safePath(preview) || !/\.(?:png|jpe?g|webp|avif)$/i.test(preview))) throw new Error("Preview must be a package-relative raster image");
  if (input.mcp !== undefined && (input.kind !== "plugin" || !isPluginMcpDeclaration(input.mcp))) throw new Error("Invalid MCP settings declaration");
  if (input.kind === "plugin" && !input.main) throw new Error("Plugin main.js is required");
  if (input.kind === "theme" && (input.main || input.desktop)) throw new Error("Themes contain CSS and resources only");
  if (input.surfaceEngine !== undefined && (input.kind !== "theme" || input.surfaceEngine !== "liquid-glass")) throw new Error("Invalid theme surface engine");
  if (input.icons !== undefined) validateThemeIcons(input.icons, input.kind);
  if (input.options !== undefined && (!Array.isArray(input.options) || input.options.length > 100 || input.options.some(option => !validThemeOption(option)))) throw new Error("Invalid theme options");
  if (input.settingsOptions !== undefined && (input.kind !== "plugin" || !validPluginSettingOptions(input.settingsOptions))) throw new Error("Invalid plugin settings options");
  return structuredClone(input) as ExtensionManifest;
}
export function compareVersions(a: string, b: string): number {
  const av = a.split("-")[0].split(".").map(Number), bv = b.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) if (av[i] !== bv[i]) return av[i] > bv[i] ? 1 : -1;
  const ap = a.split("-").slice(1).join("-"), bp = b.split("-").slice(1).join("-");
  if (!ap || !bp) return Number(!ap) - Number(!bp);
  const ai = ap.split("."), bi = bp.split(".");
  for (let i = 0; i < Math.max(ai.length, bi.length); i++) {
    if (ai[i] === bi[i]) continue;
    if (ai[i] === undefined || bi[i] === undefined) return ai[i] === undefined ? -1 : 1;
    const an = /^\d+$/.test(ai[i]), bn = /^\d+$/.test(bi[i]);
    if (an !== bn) return an ? -1 : 1;
    return an ? Number(ai[i]) - Number(bi[i]) : ai[i] < bi[i] ? -1 : 1;
  }
  return 0;
}
export function compatibility(manifest: ExtensionManifest, platform: ExtensionPlatform): string | null {
  if (!manifest.platforms.includes(platform)) return `Unsupported on ${platform} / 当前平台不兼容`;
  if (manifest.apiVersion === 2 && !validV2PreviewPermissions(manifest.permissions)) return "Unsupported protocol 2 capability / V2 能力不受支持";
  if (![1, 2].includes(manifest.apiVersion) || compareVersions(APP_VERSION, manifest.minAppVersion) < 0) return `Requires NavoPath ${manifest.minAppVersion}`;
  return null;
}
export function publicHttps(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || (url.port && url.port !== "443")) throw new Error("Use a public HTTPS URL / 请使用公开 HTTPS 地址");
  if (/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname) || /\.(local|internal)$/.test(url.hostname)) throw new Error("Local addresses are not supported");
  return url.href;
}
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
export async function readPackage(bytes: Uint8Array): Promise<ExtensionPackage> {
  if (bytes.length > MAX_PACKAGE_BYTES) throw new Error("Package exceeds 20 MiB");
  let pkg: ExtensionPackage;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { unzipSync, strFromU8 } = await import("fflate");
    let expanded = 0, count = 0;
    const entries = unzipSync(bytes, { filter(file) {
      if (file.name.endsWith("/")) return false;
      if (!safePath(file.name) || ++count > 512 || (expanded += file.originalSize) > MAX_EXPANDED_BYTES) throw new Error("Unsafe or oversized archive");
      return true;
    } });
    const manifestPaths = Object.keys(entries).filter(p => p === "manifest.json" || /^[^/]+\/manifest\.json$/.test(p));
    if (manifestPaths.length !== 1) throw new Error("Package needs one root manifest.json");
    const manifestPath = manifestPaths[0], prefix = manifestPath.slice(0, -"manifest.json".length);
    const files: ExtensionPackage["files"] = Object.create(null);
    for (const [path, content] of Object.entries(entries)) {
      if (!path.startsWith(prefix) || path === manifestPath) continue;
      const name = path.slice(prefix.length);
      if (/\.(?:[cm]?js|css|json|md|txt|svg)$/i.test(name)) files[name] = { encoding: "utf8", data: strFromU8(content) };
      else files[name] = { encoding: "base64", data: bytesToBase64(content) };
    }
    pkg = { manifest: JSON.parse(strFromU8(entries[manifestPath])), files };
    return validatePackage(pkg);
  }
  return parsePackage(bytes);
}
export function parsePackage(bytes: Uint8Array): ExtensionPackage {
  if (bytes.length > MAX_PACKAGE_BYTES) throw new Error("Package exceeds 20 MiB");
  return validatePackage(JSON.parse(new TextDecoder().decode(bytes)));
}
function validatePackage(pkg: ExtensionPackage): ExtensionPackage {
  if (!isRecord(pkg) || !isRecord(pkg.files) || Object.keys(pkg.files).length > 512) throw new Error("Invalid package files");
  pkg.manifest = validateManifest(pkg.manifest);
  let total = 0;
  for (const [path, file] of Object.entries(pkg.files)) {
    if (!safePath(path) || !isRecord(file) || !["utf8", "base64"].includes(file.encoding) || typeof file.data !== "string" || (total += file.data.length) > MAX_EXPANDED_BYTES) throw new Error("Invalid package resource");
    if (file.encoding === "base64" && !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)) throw new Error("Invalid base64 resource");
  }
  if (pkg.manifest.kind === "theme" && !pkg.manifest.styles) pkg.manifest.styles = "theme.css";
  for (const entry of [pkg.manifest.main, pkg.manifest.desktop, pkg.manifest.styles]) {
    if (entry && (!pkg.files[entry] || pkg.files[entry].encoding !== "utf8")) throw new Error(`Missing text entry: ${entry}`);
  }
  if (pkg.manifest.icon) {
    const icon = pkg.files[pkg.manifest.icon];
    if (!icon || icon.encoding !== "utf8" || !validateMonochromeSvgIcon(icon.data)) throw new Error("Plugin icon must be a bundled, square monochrome SVG using currentColor");
  }
  if (pkg.manifest.icons?.overrides) {
    for (const [iconId, relPath] of Object.entries(pkg.manifest.icons.overrides)) {
      const file = pkg.files[relPath];
      if (!file || file.encoding !== "utf8" || !validateMonochromeSvgIcon(file.data) || !parseSanitizedSvgPrimitives(file.data)) {
        throw new Error(`Invalid theme icon override SVG: ${iconId}`);
      }
    }
  }
  for (const preview of [pkg.manifest.preview, pkg.manifest.previews?.light, pkg.manifest.previews?.dark]) if (preview && pkg.files[preview]?.encoding !== "base64") throw new Error("Missing binary preview resource");
  return pkg;
}
export function bytesToBase64(bytes: Uint8Array): string { let text = ""; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); }
export function base64ToBytes(value: string): Uint8Array { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
export function defaultExtensionPreferences(): ExtensionPreferences { return { version: 1, sources: [OFFICIAL_SOURCE], installed: {}, removed: {}, activeTheme: null, autoCheckUpdates: true, autoUpdate: false }; }
export function normalizeExtensionPreferences(input: unknown): ExtensionPreferences {
  const defaults = defaultExtensionPreferences();
  if (!isRecord(input)) return defaults;
  const result: ExtensionPreferences = { ...defaults, autoCheckUpdates: input.autoCheckUpdates !== false, autoUpdate: input.autoUpdate === true, migratedLegacy: input.migratedLegacy === true, migratedPlanningViews: input.migratedPlanningViews === true, migratedShelfViews: input.migratedShelfViews === true, migratedTimers: input.migratedTimers === true, migratedNativeFeatures: input.migratedNativeFeatures === true, migratedDesktopWidget: input.migratedDesktopWidget === true, migratedCloudDriveSync: input.migratedCloudDriveSync === true, headerOrder: Array.isArray(input.headerOrder) ? [...new Set(input.headerOrder.filter((key): key is string => typeof key === "string" && /^[a-z0-9][a-z0-9._-]{0,79}:[a-z0-9][a-z0-9._-]{0,79}$/.test(key)))].slice(0, 100) : [], compactPlacements: {}, updatedAt: typeof input.updatedAt === "string" ? input.updatedAt : undefined };
  if (typeof input.compactDockLimit === "number" && COMPACT_DOCK_LIMITS.includes(input.compactDockLimit)) result.compactDockLimit = input.compactDockLimit;
  if (isRecord(input.compactPlacements)) for (const [key, placement] of Object.entries(input.compactPlacements).slice(0, 100)) if (/^[a-z0-9][a-z0-9._-]{0,79}:[a-z0-9][a-z0-9._-]{0,79}$/.test(key) && (placement === "auto" || placement === "bottom" || placement === "more" || placement === "settings")) result.compactPlacements![key] = placement;
  if (Array.isArray(input.sources)) result.sources = input.sources.slice(0, 30).flatMap((s: any) => { try { return isRecord(s) && safeId(s.id) && typeof s.name === "string" ? [{ id: s.id, name: s.name.slice(0, 200), url: publicHttps(s.url) }] : []; } catch { return []; } });
  if (!result.sources.some(s => s.id === "official")) result.sources.unshift(OFFICIAL_SOURCE);
  if (isRecord(input.removed)) for (const [key, value] of Object.entries(input.removed).slice(0, 1000)) if (/^[a-z0-9][a-z0-9._-]{0,79}:[a-z0-9][a-z0-9._-]{0,79}$/.test(key) && typeof value === "string" && Number.isFinite(Date.parse(value))) result.removed[key] = value;
  if (isRecord(input.installed)) for (const [key, value] of Object.entries(input.installed).slice(0, 100)) { try {
    if (!isRecord(value) || !safeId(value.sourceId) || !/^[a-f0-9]{64}$/.test(value.sha256)) continue;
    const manifest = validateManifest(value.manifest);
    if (key !== `${value.sourceId}:${manifest.id}`) continue;
    const item: InstalledExtension = { ...value, key, manifest, enabled: value.enabled === true } as InstalledExtension;
    if (value.downloadUrl) item.downloadUrl = publicHttps(value.downloadUrl);
    if (Date.parse(result.removed[key] || "") >= Date.parse(value.updatedAt || value.installedAt)) continue;
    result.installed[key] = item;
  } catch { /* Keep other valid installed extensions. */ } }
  if (typeof input.activeTheme === "string" && result.installed[input.activeTheme]?.manifest.kind === "theme") result.activeTheme = input.activeTheme;
  return result;
}
export function mergeExtensionPreferences(remote: unknown, local: unknown): ExtensionPreferences {
  const a = normalizeExtensionPreferences(remote), b = normalizeExtensionPreferences(local);
  const newer = Date.parse(a.updatedAt || "1970-01-01") > Date.parse(b.updatedAt || "1970-01-01") ? a : b;
  const older = newer === a ? b : a;
  const merged = { ...newer, migratedNativeFeatures: a.migratedNativeFeatures || b.migratedNativeFeatures, migratedDesktopWidget: a.migratedDesktopWidget || b.migratedDesktopWidget, migratedCloudDriveSync: a.migratedCloudDriveSync || b.migratedCloudDriveSync, installed: { ...a.installed }, removed: { ...a.removed }, compactDockLimit: newer.compactDockLimit ?? older.compactDockLimit, compactPlacements: { ...older.compactPlacements, ...newer.compactPlacements } };
  for (const [key, date] of Object.entries(b.removed)) if (!merged.removed[key] || date > merged.removed[key]) merged.removed[key] = date;
  for (const [key, item] of Object.entries(b.installed)) if (!merged.installed[key] || (item.updatedAt || item.installedAt) >= (merged.installed[key].updatedAt || merged.installed[key].installedAt)) merged.installed[key] = item;
  return normalizeExtensionPreferences(merged);
}
export function mergeExtensionSettings(remote: Settings, patch: Partial<Settings>): Settings {
  const merged = { ...remote, ...patch };
  if (patch.extensionMcpAccess) merged.extensionMcpAccess = { ...remote.extensionMcpAccess, ...patch.extensionMcpAccess };
  if (patch.extensions) merged.extensions = mergeExtensionPreferences(remote.extensions, patch.extensions);
  if (patch.extensionConfigs) {
    const configs = { ...remote.extensionConfigs }, dates = { ...remote.extensionConfigUpdatedAt };
    for (const [key, config] of Object.entries(patch.extensionConfigs)) {
      const incoming = patch.extensionConfigUpdatedAt?.[key] || "1970-01-01";
      if (!configs[key] || incoming >= (dates[key] || "1970-01-01")) { configs[key] = config; dates[key] = incoming; }
    }
    merged.extensionConfigs = configs; merged.extensionConfigUpdatedAt = dates;
  }
  return merged;
}
