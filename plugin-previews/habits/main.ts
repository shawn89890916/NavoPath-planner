import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";
import { habitEditor } from "./editor";
import { habitRules } from "./rules";

export default {
  onload(context) {
    return context.recurrence.registerRules({ ...habitRules, editor: habitEditor, name: context.language === "zh" ? "习惯" : habitRules.name });
  },
} satisfies PluginModuleV2;
