import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";

export default {
  onload(ctx) {
    return ctx.ui.registerTaskList({
      id: "list",
      name: "List",
      arrange(items) {
        return [...items]
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt))
          .map(item => item.id);
      },
    });
  },
} satisfies PluginModuleV2;
