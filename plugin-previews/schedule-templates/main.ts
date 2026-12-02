import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";
import { scheduleTemplateEditor } from "./editor";

export default {
  onload(context) {
    return context.ui.registerTimelinePresets({
      ...scheduleTemplateEditor,
      name: context.language === "zh" ? "日程模板" : scheduleTemplateEditor.name,
    });
  },
} satisfies PluginModuleV2;
