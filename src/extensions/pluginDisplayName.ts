import type { Language } from "../types";
import type { ExtensionManifest } from "./model";

const chineseNames: Readonly<Partial<Record<string, string>>> = {
  "class-timetable": "课表",
  "cloud-drive-sync": "云盘同步",
  countdown: "倒计时",
  "daily-overview": "每日概览",
  "desktop-widget": "桌面小组件",
  engagement: "投入度",
  flowtime: "正计时",
  habits: "习惯",
  kanban: "看板",
  list: "列表",
  matrix: "四象限",
  metrics: "统计",
  "navo-ai": "Navo AI 助手",
  pomodoro: "番茄钟",
  "quick-capture": "快速记录",
  reading: "阅读",
  "schedule-templates": "排程模板",
  "super-productivity-sync": "Super Productivity 同步",
  typewriter: "打字机",
  weather: "天气",
};

type NamedExtension = { sourceId: string; manifest: Pick<ExtensionManifest, "id" | "kind" | "name"> };

/** Keep package identity and uncurated names unchanged; localize only presentation. */
export function pluginDisplayName({ sourceId, manifest }: NamedExtension, lang: Language): string {
  if (lang === "zh" && sourceId === "official" && manifest.kind === "plugin" && Object.hasOwn(chineseNames, manifest.id)) {
    return chineseNames[manifest.id] ?? manifest.name;
  }
  return manifest.name;
}
