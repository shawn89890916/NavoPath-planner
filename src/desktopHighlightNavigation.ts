import type { SettingsTarget } from "./settingsNavigationCore";

const destinations: Array<{ zh: string; en: string; target: SettingsTarget }> = [
  { zh: "液态玻璃默认圆角", en: "Liquid Glass", target: { category: "appearance", anchor: "corner-radius" } },
  { zh: "应用更新", en: "App Updates", target: { category: "general", anchor: "updates" } },
  { zh: "圆角设置", en: "corner radius settings", target: { category: "appearance", anchor: "corner-radius" } },
];

// Navigation is host-owned. Release metadata is only text, never a URL,
// identifier, or command; unrecognised phrases remain unchanged.
export function desktopHighlightNavigation(point: string, lang: "zh" | "en") {
  const source = lang === "en" ? point.toLowerCase() : point;
  for (const destination of destinations) {
    const needle = destination[lang];
    const index = source.indexOf(lang === "en" ? needle.toLowerCase() : needle);
    if (index < 0) continue;
    const end = index + needle.length;
    return { before: point.slice(0,index), label: point.slice(index,end), after: point.slice(end), target: destination.target };
  }
  return null;
}
