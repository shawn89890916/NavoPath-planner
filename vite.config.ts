import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";
import { compressChangelogBrowserSource } from "./scripts/changelog-browser-asset.mjs";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/",
  plugins: [react(), {
    name: "compact-changelog",
    apply: "build",
    enforce: "pre",
    async load(id) {
      if (!id.endsWith("/CHANGELOG.md?raw")) return;
      const source = compressChangelogBrowserSource(await readFile(id.slice(0, -4), "utf8"));
      const refId = this.emitFile({ type: "asset", name: "changelog.deflate", source });
      return `import {inflateSync} from "fflate";
let cached;
export default async function loadChangelog() {
  if (cached !== undefined) return cached;
  const response = await fetch(import.meta.ROLLUP_FILE_URL_${refId});
  if (!response.ok) throw new Error("Failed to load changelog");
  cached = new TextDecoder().decode(inflateSync(new Uint8Array(await response.arrayBuffer())));
  return cached;
}`;
    },
  }],
  server: {
    host: "127.0.0.1",
    port: 5173
  },
  build: {
    manifest: true,
    minify: "terser",
    terserOptions: {
      ecma: 2020,
      compress: { passes: 5, hoist_vars: true },
      format: { comments: false },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("vite/preload-helper") ||
            id.includes("src/extensions/themePresets.ts") ||
            id.includes("src/icons/iconPackStore.ts") ||
            id.includes("src/icons/NavoSvgIcon.tsx")
          ) {
            return "themePresets";
          }
          if (
            id.includes("src/extensions/packages.ts") ||
            id.includes("src/extensions/v2PreviewPolicy.ts") ||
            id.includes("shared/pluginMcp.ts") ||
            id.includes("src/icons/svgSanitize.ts") ||
            id.includes("src/icons/registry.ts")
          ) {
            return "packages";
          }
          if (
            id.includes("node_modules/react-dom/") || id.includes("node_modules/react/")
          ) {
            return "react-vendor";
          }
          if (id.includes("node_modules/@supabase/")) {
            return "supabase-vendor";
          }
          if (id.includes("node_modules/pdfjs-dist/")) {
            return "pdfjs-vendor";
          }
          if (
            id.includes("node_modules/mammoth/") ||
            id.includes("node_modules/jszip/") ||
            id.includes("node_modules/pako/") ||
            id.includes("node_modules/lie/") ||
            id.includes("node_modules/immediate/") ||
            id.includes("node_modules/underscore/") ||
            id.includes("node_modules/@xmldom/") ||
            id.includes("node_modules/saxes/")
          ) {
            return "docx-vendor";
          }
        },
      },
    },
    chunkSizeWarningLimit: 550,
    target: "es2020",
  },
});
