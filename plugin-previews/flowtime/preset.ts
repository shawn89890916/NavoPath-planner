import type { V2FocusTimerPreset } from "../../integrations/navopath-plugin-api/v2";

export const flowtimePreset: V2FocusTimerPreset = {
  id: "flowtime",
  name: "Flowtime",
  label: { zh: "Flowtime", en: "Flowtime" },
  note(elapsedSeconds, lang) {
    const focusMinutes = Math.floor(elapsedSeconds / 60);
    const breakMinutes = Math.max(5, Math.round(elapsedSeconds / 300));
    return lang === "zh"
      ? `已专注 ${focusMinutes} 分钟，建议休息 ${breakMinutes} 分钟`
      : `Focused ${focusMinutes}m, suggested break ${breakMinutes}m`;
  },
};
