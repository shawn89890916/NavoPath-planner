import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "admin-site",
  envDir: "..",
  base: "/",
  publicDir: "public",
  plugins: [react()],
  optimizeDeps: { include: ["fflate"] },
  // The browser resolves ../src from the site root to /src during development.
  resolve: { alias: { "/src/admin/main.tsx": fileURLToPath(new URL("./src/admin/main.tsx", import.meta.url)) } },
  build: {
    outDir: "../dist-admin",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/react(-dom)?\//.test(id)) return "react-vendor";
          if (id.includes("node_modules/@supabase/")) return "supabase-vendor";
        },
      },
    },
  },
});
