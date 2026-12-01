import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";

export default {
  onload(ctx) {
    return ctx.ui.registerTaskBoard({
      id: "matrix",
      name: "Matrix",
      layout: "matrix",
      groups: [
        { id: "q1", label: { zh: "立即处理", en: "Focus now" }, target: { kind: "priority", important: true, urgent: true } },
        { id: "q2", label: { zh: "安排时间", en: "Plan" }, target: { kind: "priority", important: true, urgent: false } },
        { id: "q3", label: { zh: "尽快处理", en: "Handle soon" }, target: { kind: "priority", important: false, urgent: true } },
        { id: "q4", label: { zh: "稍后处理", en: "Later" }, target: { kind: "priority", important: false, urgent: false } },
      ],
    });
  },
} satisfies PluginModuleV2;
