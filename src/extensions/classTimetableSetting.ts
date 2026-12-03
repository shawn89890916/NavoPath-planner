import type { Language } from "../types";
import type { InstalledExtension, PluginSettingOption } from "./model";

export function isOfficialClassTimetable(item: InstalledExtension): boolean {
  return item.key === "official:class-timetable" && item.manifest.id === "class-timetable";
}

export function classTimetableOverlapOption(lang: Language): PluginSettingOption {
  return {
    key: "overlapTaskOpacity",
    type: "number",
    label: lang === "zh" ? "重叠任务不透明度" : "Overlapping task opacity",
    description: lang === "zh"
      ? "只调整与课程时间重叠的任务底色。100% 为完全不透明，课程底色不变。"
      : "Only changes the fill of tasks that overlap a class. At 100%, tasks are opaque. Class backgrounds stay solid.",
    default: 100,
    min: 80,
    max: 100,
    step: 5,
  };
}

export function installedPluginSettings(item: InstalledExtension, lang: Language): PluginSettingOption[] {
  const options = item.manifest.settingsOptions ?? [];
  if (!isOfficialClassTimetable(item)) return options;
  // The installed 1.0.4 package has no host settings declaration. Its import
  // page already uses the same preference, so no migration or reinstall is needed.
  return [classTimetableOverlapOption(lang), ...options.filter(option => option.key !== "overlapTaskOpacity")];
}
