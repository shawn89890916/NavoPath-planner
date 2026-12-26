import { defineConfig, mergeConfig } from "vitest/config";
import app from "./vite.config";

// Vitest otherwise replaces even the simulator's raw CSS assets with empty modules.
export default mergeConfig(
  app,
  defineConfig({
    test: { css: { include: [/community-plugins\/[^/]+\/styles\.css\?raw/] } },
  }),
);
