import { useEffect, useMemo, useState } from "react";
import { ExtensionSettings } from "./extensions/ExtensionSettings";
import { OFFICIAL_SOURCE } from "./extensions/packages";
import type { CatalogEntry } from "./extensions/types";
import { siteHref } from "./productSite";
import type { Language } from "./types";

// Display copy for the public preview only. Catalog and install manifests stay unchanged.
const descriptions: ReadonlyMap<string, Record<Language, string>> = new Map([
  ["class-timetable", { zh: "将每周课表与自习时段导入为时间轴背景，方便在空档直接排入任务。", en: "Import weekly classes and study blocks as timeline backgrounds, then schedule tasks around them." }],
  ["daily-overview", { zh: "一屏汇总当前待办、逾期任务、活跃项目与已保存的日历日程。", en: "View current tasks, overdue items, active projects, and saved calendar events in one read-only summary." }],
  ["kanban", { zh: "按阶段拆分工作流，拖动卡片即可更新任务状态。", en: "Track tasks across workflow stages and drag cards to update status." }],
  ["list", { zh: "以高密度列表快速浏览、筛选并调整任务顺序。", en: "Scan, filter, and reorder tasks in a compact list view." }],
  ["matrix", { zh: "按重要程度与紧急程度划分象限，快速排定优先级。", en: "Sort tasks by importance and urgency to focus on what counts first." }],
  ["metrics", { zh: "统计已排程时长、完成率与各项目的时间分配。", en: "Track scheduled hours, completion rates, and time spent per project." }],
  ["pomodoro", { zh: "贴合截止时间的专注计时，支持长短休息并自动记录实际工时。", en: "Run deadline-aware focus sessions with short and long breaks, logging actual work time automatically." }],
  ["quick-capture", { zh: "随时记下临时想法，直接落入今日任务池，支持预设默认项目。", en: "Jot down ideas straight into today's task pool, with an optional default project." }],
  ["schedule-templates", { zh: "将常用的每日时间安排存为模板，一键套用到任意日期。", en: "Save recurring daily routines as templates and apply them to any date." }],
  ["tree", { zh: "以可编辑的层级树整理项目与子任务，理清拆分结构。", en: "Organize projects and subtasks in an editable hierarchy." }],
  ["weather", { zh: "接入 Open-Meteo，显示实时天气、每日最高最低温与降水预报。", en: "Show live weather, daily highs and lows, and precipitation forecasts via Open-Meteo." }],
]);

export default function BetaPluginMarket({ lang }: { lang: Language }) {
  const [catalog, setCatalog] = useState<CatalogEntry[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const zh = lang === "zh";

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        // Browse the official listing here. Installation belongs to the full workspace.
        const response = await fetch(siteHref("/extensions/catalog.json"), { signal: request.signal });
        if (!response.ok) throw new Error("Could not load the plugin catalog.");
        const document: { packages: Array<Omit<CatalogEntry, "sourceId">> } = await response.json();
        if (!request.signal.aborted) setCatalog(document.packages.map(entry => ({ ...entry, sourceId: OFFICIAL_SOURCE.id })));
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => request.abort();
  }, [attempt]);

  const localizedCatalog = useMemo(() => catalog?.map(entry => {
    const description = entry.manifest.kind === "plugin" ? descriptions.get(entry.manifest.id)?.[lang] : undefined;
    return description ? { ...entry, manifest: { ...entry.manifest, description } } : entry;
  }), [catalog, lang]);

  if (failed) return <div className="beta-market-status" role="status">
    <p>{zh ? "插件市场未能加载。" : "The plugin market could not load."}</p>
    <button type="button" className="beta-link-button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{zh ? "重试" : "Retry"}</button>
  </div>;
  if (!localizedCatalog) return <p className="beta-market-status" role="status">{zh ? "正在加载插件市场…" : "Loading plugin market…"}</p>;
  return <ExtensionSettings lang={lang} kind="plugin" previewCatalog={localizedCatalog} />;
}
