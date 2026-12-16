import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/",
  plugins: [react(), {
    name: "compact-changelog",
    apply: "build",
    enforce: "pre",
    async load(id) {
      if (!id.endsWith("/CHANGELOG.md?raw")) return;
      // The changelog page skips blank lines. Keep the canonical Markdown intact.
      const source = await readFile(id.slice(0, -4), "utf8");
      const seen = new Map<string, number>();
      const lines = source.replace(/\r?\n(?:\r?\n)+/g, "\n").trim().split("\n");
      const packed = lines.map((line, i) => {
        if (seen.has(line)) return seen.get(line);
        seen.set(line, i);
        return line;
      });
      return "const lines=" + JSON.stringify(packed) +
        ';export default lines.map(x=>typeof x==="number"?lines[x]:x).join("\\n");';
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
      compress: { passes: 3 },
      format: { comments: false },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react-dom/") || id.includes("node_modules/react/")) {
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
