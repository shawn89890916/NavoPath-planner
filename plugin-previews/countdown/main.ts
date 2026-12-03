import type { PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";
import { countdownMode } from "./mode";

export default {
  onload(context) { context.timers.registerMode(countdownMode); },
} satisfies PluginModuleV2;
