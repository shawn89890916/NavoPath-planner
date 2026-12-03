import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";
import { flowtimePreset } from "./preset";

export default {
  onload(context) { context.timers.registerFocusPreset(flowtimePreset); },
} satisfies PluginModuleV2;
