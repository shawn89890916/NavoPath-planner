import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";

export default {
  onload(ctx) {
    return ctx.ui.registerTaskBoard({
      id: "kanban",
      name: "Kanban",
      layout: "kanban",
      groups: [
        { id: "backlog", label: { zh: "任务", en: "Tasks" }, target: { kind: "workflow", completed: false } },
        { id: "done", label: { zh: "已完成", en: "Done" }, target: { kind: "workflow", completed: true } },
      ],
    });
  },
} satisfies PluginModuleV2;
