import type { PluginMcpDeclaration } from "../../shared/pluginMcp";

export type ExtensionKind = "plugin" | "theme";
export type ExtensionPlatform = "desktop" | "web" | "mobile";
export type ThemeSurfaceEngine = "liquid-glass";
export interface ThemeIconStyle {
  strokeWidth?: number;
  linecap?: "round" | "butt" | "square";
  brandMarks?: "color" | "monochrome";
}
export interface ThemeIconConfig {
  style?: ThemeIconStyle;
  overrides?: Record<string, string>;
}
type SelectOption = { type: "select"; default: string; choices: { value: string; label: string }[] };
export type ThemeOption = { key: string; label: string; variable: string } & (
  | { type: "color" | "number" | "string" | "boolean"; default: string | number | boolean; min?: number; max?: number; step?: number }
  | SelectOption
);
/** Optional host-rendered plugin preferences. Secret values must not be declared here. */
export type PluginSettingOption = { key: string; label: string; description?: string } & (
  | { type: "boolean"; default: boolean }
  | { type: "number"; default: number; min?: number; max?: number; step?: number }
  | { type: "string" | "color"; default: string }
  | SelectOption
);
export interface ExtensionManifest {
  id: string; name: string; description: string; author: string; version: string;
  kind: ExtensionKind; apiVersion: number; minAppVersion: string; platforms: ExtensionPlatform[];
  /** Protocol-specific capabilities; validated by the runtime before execution. */
  permissions?: string[];
  main?: string; desktop?: string; styles?: string; preview?: string; previews?: { light: string; dark: string }; options?: ThemeOption[];
  /** Optional declarative surface renderer for themes (never executable code). */
  surfaceEngine?: ThemeSurfaceEngine;
  /** Optional declarative icon styling and monochrome SVG overrides for themes. */
  icons?: ThemeIconConfig;
  /** Simple plugin options use the same native controls as core settings. */
  settingsOptions?: PluginSettingOption[];
  /** Optional square, single-color SVG used by the market and host launcher. */
  icon?: string;
  repository?: string; license?: string;
  mcp?: PluginMcpDeclaration;
}
export interface PackageFile { encoding: "utf8" | "base64"; data: string }
export interface ExtensionPackage { manifest: ExtensionManifest; files: Record<string, PackageFile> }
export interface ExtensionSource { id: string; name: string; url: string }
export interface CatalogEntry { manifest: ExtensionManifest; downloadUrl: string; sha256: string; sourceId: string; previewUrl?: string; previewUrls?: { light: string; dark: string }; iconUrl?: string; downloads?: number; publishedAt?: string }
export interface InstalledExtension {
  key: string; sourceId: string; manifest: ExtensionManifest; sha256: string; downloadUrl?: string;
  enabled: boolean; installedAt: string; updatedAt?: string; previous?: { manifest: ExtensionManifest; sha256: string; downloadUrl?: string };
}
export type CompactPluginPlacement = "auto" | "bottom" | "more" | "settings";
export interface ExtensionPreferences {
  version: 1; sources: ExtensionSource[]; installed: Record<string, InstalledExtension>;
  removed: Record<string, string>; activeTheme: string | null; autoCheckUpdates: boolean; autoUpdate: boolean;
  headerOrder?: string[]; compactPlacements?: Record<string, CompactPluginPlacement>; compactDockLimit?: number;
  migratedLegacy?: boolean; migratedPlanningViews?: boolean; migratedShelfViews?: boolean; migratedTimers?: boolean; migratedNativeFeatures?: boolean; migratedDesktopWidget?: boolean; migratedCloudDriveSync?: boolean; updatedAt?: string;
}
