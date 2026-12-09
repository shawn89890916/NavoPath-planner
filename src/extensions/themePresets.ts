import type { ExtensionManifest } from "./model";

export function isNavoLiquidGlass(manifest?: ExtensionManifest) {
  return manifest?.kind === "theme" && manifest.id === "liquid-glass" && manifest.surfaceEngine === "liquid-glass";
}

/** Old Liquid Glass packages are still installed on some devices. Render the
 * remaining Paper style over their saved Frost choice without rewriting it. */
export function compatibleThemeOptions(manifest: ExtensionManifest, options: Record<string, unknown>) {
  if (isNavoLiquidGlass(manifest) && (options.preset === "frost" || options.preset == null)) return { ...options, preset: "paper" };
  return options;
}
