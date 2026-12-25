import type { V2FocusTimerPreset } from "../../integrations/navopath-plugin-api/v2";

export const flowtimePreset: V2FocusTimerPreset = {
  id: "flowtime",
  name: "Flowtime",
  label: { zh: "心流计时", en: "Flowtime" },
  note(elapsedSeconds, lang) {
    if (elapsedSeconds <= 0) {
      return lang === "zh"
        ? "开始专注，结束后将按专注时长建议休息"
        : "Start focusing to see a suggested break";
    }
    if (elapsedSeconds < 60) {
      return lang === "zh" ? "专注不到 1 分钟" : "Focused under 1m";
    }
    const focusMinutes = Math.floor(elapsedSeconds / 60);
    const breakMinutes = Math.max(5, Math.round(elapsedSeconds / 300));
    return lang === "zh"
      ? `已专注 ${focusMinutes} 分钟，建议休息 ${breakMinutes} 分钟`
      : `Focused ${focusMinutes}m, suggested break ${breakMinutes}m`;
  },
};
