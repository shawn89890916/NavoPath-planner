import type { ExtensionPackage, ThemeIconStyle } from "../extensions/model";
import { validateManifest } from "../extensions/packages";
import { isProtectedBrandIconId, isValidNavoIconId } from "../icons/registry";
import {
  validateMonochromeSvgIcon,
  parseSanitizedSvgPrimitives,
} from "../icons/svgSanitize";
import manifest0 from "../../community-plugins/graphite/manifest.json?raw";
import css0 from "../../community-plugins/graphite/styles.css?raw";
import manifest1 from "../../community-plugins/linen/manifest.json?raw";
import css1 from "../../community-plugins/linen/styles.css?raw";
import manifest2 from "../../community-plugins/liquid-glass/manifest.json?raw";
import css2 from "../../community-plugins/liquid-glass/styles.css?raw";
import manifest3 from "../../community-plugins/minimal/manifest.json?raw";
import css3 from "../../community-plugins/minimal/styles.css?raw";
import manifest4 from "../../community-plugins/ocean/manifest.json?raw";
import css4 from "../../community-plugins/ocean/styles.css?raw";
import manifest5 from "../../community-plugins/sage/manifest.json?raw";
import css5 from "../../community-plugins/sage/styles.css?raw";
import manifest6 from "../../community-plugins/typewriter/manifest.json?raw";
import css6 from "../../community-plugins/typewriter/styles.css?raw";
const file = (data: string) => ({ encoding: "utf8" as const, data });
export const themeCatalog: ExtensionPackage[] = [
  [manifest0, css0],
  [manifest1, css1],
  [manifest2, css2],
  [manifest3, css3],
  [manifest4, css4],
  [manifest5, css5],
  [manifest6, css6],
].map(([raw, css]) => {
  // The simulator bundles styles only, without marketplace thumbnails.
  const { preview, previews, ...declaration } = JSON.parse(raw);
  const manifest = validateManifest(declaration);
  return { manifest, files: { [manifest.styles!]: file(css) } };
});
export type Overrides = Record<string, string>;
export function parseOverride(id: string, svg: string) {
  if (isProtectedBrandIconId(id))
    throw new Error("Brand V1.0 · 受保护 / Protected");
  if (!isValidNavoIconId(id) || !validateMonochromeSvgIcon(svg))
    throw new Error("请使用 24×24 单色 SVG / Use a 24×24 monochrome SVG");
  const primitives = parseSanitizedSvgPrimitives(svg);
  if (!primitives) throw new Error("无效图形 / Invalid SVG");
  return primitives;
}
export function exportTheme(
  css: string,
  style: ThemeIconStyle,
  custom: Overrides,
): ExtensionPackage {
  const files: ExtensionPackage["files"] = { "styles.css": file(css) };
  const overrides: Record<string, string> = {};
  for (const [id, svg] of Object.entries(custom)) {
    parseOverride(id, svg);
    const path = "icons/" + id + ".svg";
    overrides[id] = path;
    files[path] = file(svg);
  }
  return {
    manifest: validateManifest({
      kind: "theme",
      apiVersion: 1,
      id: "studio-theme",
      name: "Studio theme",
      description: "Custom styles and icons",
      author: "You",
      version: "1.0.0",
      minAppVersion: "2.2.3-beta.32",
      platforms: ["desktop", "web", "mobile"],
      styles: "styles.css",
      icons: { style, overrides },
    }),
    files,
  };
}
