import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "developer-site",
  envDir: "..",
  base: "/",
  publicDir: "public",
  plugins: [react()],
  define: {
    "import.meta.env.VITE_MCP_ENDPOINT": JSON.stringify(
      "https://connect.navopath.com/mcp",
    ),
  },
  // The browser resolves ../src from the site root to /src during development.
  resolve: {
    alias: {
      "/src/developer/main.tsx": fileURLToPath(
        new URL("./src/developer/main.tsx", import.meta.url),
      ),
    },
  },
  build: {
    outDir: "../dist-developer",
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
