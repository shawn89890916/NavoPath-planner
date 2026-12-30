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
      ? "任务与课程重叠时的底色不透明度。"
      : "Task fill opacity when overlapping a class.",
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
