import { isNavoLiquidGlass } from "./themePresets";
import { pluginMcpGrant, SCHEDULE_TEMPLATE_PLUGIN, type PluginMcpAccess } from "../../shared/pluginMcp";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Language } from "../types";
import { SettingActionButton, SettingNotice, SettingColorInput, SettingNumberInput, SettingRow, SettingSection, SettingDisclosure, SettingSelect, SettingSlider, SettingTextInput, SettingToggle, useSettingsSearchAnchors } from "../components/SettingsControls";
import { EmptyState } from "../components/EmptyState";
import { ActionDisclosure, Button, CloseButton, IconButton, Modal } from "../components/UiPrimitives";
import { UiLinkIcon, UiPlusIcon, UiRefreshIcon, UiRotateCcwIcon, UiSearchIcon, UiTrashIcon } from "../components/UiIcons";
import { PluginMarketIdentity } from "./PluginMarketIdentity";
import { extensionService } from "./service";
import marketZh from "./marketLocaleZh.json";
import type { CatalogEntry, CompactPluginPlacement, ExtensionKind, ThemeOption, PluginSettingOption } from "./types";
import { getAppHeaderPlugins } from "./compactDock";
import { COMPACT_DOCK_LIMITS, DEFAULT_COMPACT_DOCK_LIMIT } from "./packages";
import { installedPluginSettings, isOfficialClassTimetable } from "./classTimetableSetting";
import { normalizeCourseOverlapOpacity } from "../utils/courseBackground";
import { ExtensionMount } from "./ExtensionMount";
import { pluginDisplayName } from "./pluginDisplayName";
import { pluginTier, groupPluginTiers, type PluginTier } from "./pluginTier";
import { pluginSettingsPages, pluginOptionAnchor, pluginPageAnchor } from "../pluginSettingsNavigation";
import { normalizePomodoroClockFont, pomodoroClockFonts, POMODORO_EXTENSION_KEY } from "../widget/pomodoroAppearance";
import "./ExtensionSettings.css";

function ExtensionOptionControl({ option, value, onChange, disabled }: { option: ThemeOption | PluginSettingOption; value: unknown; onChange: (value: unknown) => void; disabled?: boolean }) {
  if (option.type === "select") return <SettingSelect value={option.choices.some(choice => choice.value === value) ? String(value) : option.default} options={option.choices} ariaLabel={option.label} disabled={disabled} onChange={onChange} />;
  if (option.type === "boolean") return <SettingToggle checked={typeof value === "boolean" ? value : Boolean(option.default)} ariaLabel={option.label} disabled={disabled} onChange={onChange} />;
  if (option.type === "color") return <SettingColorInput value={typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : String(option.default)} ariaLabel={option.label} disabled={disabled} onChange={onChange} />;
  if (option.type === "number") {
    const numValue = typeof value === "number" && Number.isFinite(value) ? value : Number(option.default);
    const step = "step" in option ? option.step : undefined;
    if (option.min !== undefined && option.max !== undefined && typeof step === "number" && step > 0) {
      return <SettingSlider value={numValue} min={option.min} max={option.max} step={step} ariaLabel={option.label} displayValue={String(Number(numValue.toFixed(2)))} onChange={next => onChange(Math.min(option.max!, Math.max(option.min!, next)))} />;
    }
    return <SettingNumberInput value={numValue} min={option.min} max={option.max} step={step} ariaLabel={option.label} disabled={disabled} commitOnBlur onChange={next => onChange(Math.min(option.max ?? Infinity, Math.max(option.min ?? -Infinity, next)))} />;
  }
  return <SettingTextInput value={typeof value === "string" ? value : String(option.default)} ariaLabel={option.label} disabled={disabled} onChange={next => onChange(next.slice(0, 10000))} />;
}

type PreviewMode = "split" | "light" | "dark";
function catalogStats(entry: CatalogEntry, lang: Language) {
  const downloads = typeof entry.downloads === "number" && Number.isFinite(entry.downloads) && entry.downloads >= 0
    ? new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US").format(entry.downloads)
    : lang === "zh" ? "暂无数据" : "Unavailable";
  const published = entry.publishedAt && Number.isFinite(Date.parse(entry.publishedAt))
    ? new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { dateStyle: "medium" }).format(new Date(entry.publishedAt))
    : lang === "zh" ? "暂无记录" : "Unavailable";
  return { downloads, published };
}
function ThemePreviewImage({ entry, lang, mode }: { entry: CatalogEntry; lang: Language; mode: "light" | "dark" }) {
  const [fallback, setFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const path = entry.manifest.previews?.[mode] || entry.manifest.preview;
  const local = entry.sourceId === "official" && path ? `${import.meta.env.BASE_URL}extensions/previews/${entry.manifest.id}${entry.manifest.previews ? `-${mode}` : ""}.${path.split(".").pop()}` : undefined;
  const remote = entry.previewUrls?.[mode] || entry.previewUrl;
  const source = fallback ? remote : local || remote;
  return <div className={`df-extension-preview-image df-extension-preview-image--${mode}`}>{source && !failed ? <img src={source} alt={lang === "zh" ? `${entry.manifest.name} ${mode === "light" ? "浅色" : "深色"}预览` : `${entry.manifest.name} ${mode} preview`} loading="lazy" referrerPolicy="no-referrer" onError={() => { if (local && !fallback && remote) setFallback(true); else setFailed(true); }} /> : <span>{lang === "zh" ? "暂无预览" : "No preview provided"}</span>}</div>;
}
function ThemePreview({ entry, lang, mode }: { entry: CatalogEntry; lang: Language; mode: PreviewMode }) {
  const paired = Boolean(entry.manifest.previews || entry.previewUrls);
  const split = mode === "split" && paired;
  return <div className={`df-extension-preview${split ? " df-extension-preview--split" : ""}`}>
    {(split || mode !== "dark") && <ThemePreviewImage key={`${entry.sourceId}:${entry.manifest.id}:light`} entry={entry} lang={lang} mode="light" />}
    {(split || mode === "dark") && <ThemePreviewImage key={`${entry.sourceId}:${entry.manifest.id}:dark`} entry={entry} lang={lang} mode="dark" />}
    {paired && <><span className="df-extension-preview-label df-extension-preview-label--light" hidden={mode === "dark"}>{lang === "zh" ? "浅色" : "Light"}</span><span className="df-extension-preview-label df-extension-preview-label--dark" hidden={mode === "light"}>{lang === "zh" ? "深色" : "Dark"}</span></>}
  </div>;
}

export function ExtensionSettings({ lang, kind, settingsPageId, onSelectPage, mcpAccess, onMcpAccessChange, inlineSettings, inlineTarget, inlineAnchor, settingsOwner, settingsAnchor, openMarket, onCloseMarket, onSelectOwner, onManageConnection, themePresetManaged, appearanceCatalog, legacyLiquidGlass, onThemeSelection }: {
  lang: Language;
  kind: ExtensionKind;
  themePresetManaged?: boolean;
  appearanceCatalog?: boolean;
  legacyLiquidGlass?: boolean;
  onThemeSelection?: (key: string | null) => void;
  settingsPageId?: string | null;
  onSelectPage?: (id: string | null) => void;
  settingsOwner?: string;
  settingsAnchor?: string;
  openMarket?: boolean;
  onCloseMarket?: () => void;
  onSelectOwner?: (owner: string) => void;
  onManageConnection?: () => void;
  inlineSettings?: Readonly<Record<string, ReactNode>>;
  inlineTarget?: string;
  inlineAnchor?: string;
  mcpAccess?: PluginMcpAccess;
  onMcpAccessChange?: (owner: string, grant: string | false) => void;
}) {
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const { preferences, busy, safeMode, catalogLoading, checkingUpdates } = snapshot;
  const zh = lang === "zh", plugin = kind === "plugin";
  const text = (cn: string, en: string) => zh ? cn : en;
  const displayName = (item: Parameters<typeof pluginDisplayName>[0]) => pluginDisplayName(item, lang);
  const [marketQuery, setMarketQuery] = useState("");
  const [installedQuery, setInstalledQuery] = useState("");
  const [view, setView] = useState<"installed" | "market" | "sources" | "url">(openMarket ? "market" : "installed");
  const query = view === "market" || appearanceCatalog ? marketQuery : installedQuery;
  const setQuery = view === "market" || appearanceCatalog ? setMarketQuery : setInstalledQuery;
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [packageUrl, setPackageUrl] = useState("");
  const [expandedInline, setExpandedInline] = useState<string | undefined>(inlineTarget);
  const inlineRoot = useRef<HTMLDivElement>(null);
  const themeCatalogRoot = useRef<HTMLElement>(null);
  const installedThemeRoot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (inlineTarget) setExpandedInline(inlineTarget); }, [inlineTarget, inlineAnchor]);
  useEffect(() => {
    if (!inlineTarget || expandedInline !== inlineTarget || !inlineAnchor) return;
    const id = window.requestAnimationFrame(() => {
      const element = [...(inlineRoot.current?.querySelectorAll<HTMLElement>("[data-settings-anchor]") ?? [])].find(node => node.dataset.settingsAnchor === inlineAnchor);
      if (element) { element.scrollIntoView({ block: "nearest" }); element.focus({ preventScroll: true }); }
    });
    return () => window.cancelAnimationFrame(id);
  }, [expandedInline, inlineTarget, inlineAnchor]);
  const [localPageId, setLocalPageId] = useState<string | null>(null);
  const pageId = settingsPageId === undefined ? localPageId : settingsPageId;
  const setPageId = onSelectPage || setLocalPageId;
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [marketSort, setMarketSort] = useState(kind === "theme" ? "featured" : "name");
  const marketSummary = (entry: CatalogEntry) =>
    isNavoLiquidGlass(entry.manifest) ? text("带折射和交互动效的清透主题。", "A clear theme with refractive interactions.") : zh && entry.sourceId === "official" && Object.hasOwn(marketZh, entry.manifest.id)
      ? (marketZh as Record<string, string>)[entry.manifest.id] : entry.manifest.description;
  const [marketTier, setMarketTier] = useState<"all" | PluginTier>("all");
  const [previewMode, setPreviewMode] = useState<PreviewMode>("split");
  const [selectedCatalogKey, setSelectedCatalogKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [fallbackSettingsKey, setFallbackSettingsKey] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const searchAnchors = useSettingsSearchAnchors();
  const installed = Object.values(preferences.installed).filter((item) => item.manifest.kind === kind);
  const mcpPlugins = installed.flatMap((item) => {
    if (item.key === SCHEDULE_TEMPLATE_PLUGIN) return [{ item, grant: "enabled" }];
    const grant = pluginMcpGrant(item);
    return grant ? [{ item, grant }] : [];
  });
  const toolbarOwners = plugin ? getAppHeaderPlugins(snapshot).owners : undefined;
  const searchAliases: Record<string, string> = {
    pomodoro: "专注 计时 番茄 倒计时 心流 focus timer countdown flowtime",
    metrics: "时间 统计 分析 趋势 time analytics stats",
    "desktop-widget": "悬浮 计时 小组件 floating timer widget",
    "class-timetable": "课程 课表 schedule class timetable",
    reading: "书籍 书架 微信读书 阅读 book library weread",
    habits: "习惯 打卡 连续 habit streak",
    "quick-capture": "快速 收集 录入 capture inbox",
    "schedule-templates": "日程 模板 规划 template schedule",
    "daily-overview": "每日 概览 今日 总结 daily overview summary",
    kanban: "看板 分组 列 board kanban",
    matrix: "矩阵 四象限 重要 紧急 matrix eisenhower",
    list: "列表 清单 list",
    weather: "天气 weather",
    "navo-ai": "ai 助手 对话 assistant chat",
    engagement: "专注度 投入 评分 engagement rating",
    "cloud-drive-sync": "云盘 同步 备份 sync backup",
    "super-productivity-sync": "sp 同步 super productivity sync",
  };
  const matchesFor = (item: (typeof installed)[number] | CatalogEntry, rawQuery: string) => {
    const q = rawQuery.trim().toLocaleLowerCase();
    if (!q) return true;
    const id = item.manifest.id;
    const localized = item.sourceId === "official" ? (marketZh as Record<string, string>)[id] || "" : "";
    const glassText = item.sourceId === "official" && isNavoLiquidGlass(item.manifest) ? "液态玻璃 半透明 磨砂 liquid glass" : "";
    const alias = item.sourceId === "official" ? searchAliases[id] || "" : "";
    return `${id} ${item.manifest.name} ${pluginDisplayName(item, "zh")} ${item.manifest.description} ${localized} ${glassText} ${alias} ${item.manifest.author}`.toLocaleLowerCase().includes(q);
  };
  const filtered = appearanceCatalog ? installed : installed.filter((item) => matchesFor(item, installedQuery));
  const featuredRank = (entry: CatalogEntry) => {
    const index = entry.sourceId === "official" ? ["retro-98", "neumorphic", "liquid-glass"].indexOf(entry.manifest.id) : -1;
    return index < 0 ? 3 : index;
  };
  const catalog = snapshot.catalog.filter(entry => entry.manifest.kind === kind && (!plugin || marketTier === "all" || pluginTier(entry) === marketTier) && matchesFor(entry, marketQuery) && (!onlyInstalled || installed.some(item => item.sourceId === entry.sourceId && item.manifest.id === entry.manifest.id))).sort((a, b) =>
    marketSort === "featured" ? featuredRank(a) - featuredRank(b) || displayName(a).localeCompare(displayName(b), lang)
      : marketSort === "downloads" ? (b.downloads ?? -1) - (a.downloads ?? -1)
      : marketSort === "updated" ? (Date.parse(b.publishedAt || "") || 0) - (Date.parse(a.publishedAt || "") || 0)
      : marketSort === "author" ? a.manifest.author.localeCompare(b.manifest.author, lang) : displayName(a).localeCompare(displayName(b), lang));
  const installedGroups = plugin ? groupPluginTiers(filtered) : [{ tier: "community" as const, items: filtered }];
  const marketGroups = plugin ? groupPluginTiers(catalog) : [{ tier: "community" as const, items: catalog }];
  const tierLabel = (tier: PluginTier) => tier === "official" ? text("官方插件", "Official plugins") : text("社区插件", "Community plugins");
  const selectedCatalog = snapshot.catalog.find(entry => `${entry.sourceId}:${entry.manifest.id}` === selectedCatalogKey && entry.manifest.kind === kind);
  const page = snapshot.settingsPages.find((item) => item.id === pageId);
  const active = installed.find((item) => item.key === preferences.activeTheme);
  const installedGlass = installed.find(item => item.sourceId === "official" && isNavoLiquidGlass(item.manifest));
  const legacyGlass = legacyLiquidGlass && !preferences.activeTheme && !installedGlass;
  const chooseTheme = async (key: string | null) => {
    await extensionService.selectTheme(key);
    onThemeSelection?.(key);
  };
  const updateCount = installed.filter((item) => snapshot.updates[item.key]).length;
  const batch = snapshot.updateBatch?.kind === kind ? snapshot.updateBatch : undefined;
  const batchRunning = Boolean(snapshot.updateBatch?.running);
  const updatingItem = batch?.running ? installed.find(item => item.key === batch.current) : undefined;
  const retryCount = batch?.failures.filter(failure => snapshot.updates[failure.key]).length ?? 0;
  const updateLabel = text("全部更新", "Update all");
  const checkLabel = text("检查更新", "Check updates");
  const formatCheckTime = (value?: string) => {
    if (!value) return text("暂无成功在线检查记录", "No successful online check yet");
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : text("暂无成功在线检查记录", "No successful online check yet");
  };
  const catalogStatusLabel = () => {
    switch (snapshot.catalogStatus) {
      case "loading": return text("正在检查插件目录…", "Checking extension catalogs…");
      case "fresh": return updateCount > 0 ? text("目录已成功刷新", "Catalog refreshed successfully") : text("检查完成，没有可用更新", "Check complete · no updates available");
      case "partial": return text("部分插件来源不可用，结果可能不完整", "Some extension sources are unavailable; results may be incomplete");
      case "offline": return text("当前使用离线目录，结果可能不是最新版", "Using the offline catalog; results may be outdated");
      case "error": return text("插件目录检查失败，保留上次可用结果", "Catalog check failed; previous results were retained");
      default: return "";
    }
  };
  const lastSuccessfulCheckLabel = snapshot.catalogLastSuccessAt
    ? text(`上次成功检查：${formatCheckTime(snapshot.catalogLastSuccessAt)}`, `Last successful check: ${formatCheckTime(snapshot.catalogLastSuccessAt)}`)
    : text("尚无成功在线检查记录", "No successful online check yet");
  async function run(action: () => Promise<unknown>, label = "") {
    setError(""); setNotice(""); if (label) setPending(label);
    try { await action(); } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { if (label) setPending(current => current === label ? "" : current); }
  }
  function navigate(next: typeof view) { if (view === "market" && next !== "market" && openMarket) onCloseMarket?.(); if (next === "market" && view !== "market") setMarketQuery(""); setView(next); setMarketTier("all"); setSelectedCatalogKey(null); setConfirmation(null); setError(""); setNotice(""); }
  function browseMarket() {
    if (appearanceCatalog) {
      setSelectedCatalogKey(null);
      themeCatalogRoot.current?.scrollIntoView({ block: "start" });
    } else navigate("market");
    void run(() => extensionService.refreshCatalog());
  }
  function manageInstalled() {
    if (!appearanceCatalog) { navigate("installed"); return; }
    setSelectedCatalogKey(null);
    installedThemeRoot.current?.scrollIntoView({ block: "start" });
  }
  useEffect(() => {
    if (appearanceCatalog) void extensionService.refreshCatalog().catch(caught => setError(String(caught)));
  }, [appearanceCatalog]);
  useEffect(() => { if (openMarket) { setView("market"); setSelectedCatalogKey(null); void extensionService.refreshCatalog().catch(caught => setError(String(caught))); } }, [openMarket]);
  const feedback = <SettingNotice error={error || snapshot.error} status={pending || notice || ((view === "market" || appearanceCatalog) && catalogLoading ? text("正在刷新市场…", "Refreshing catalog…") : undefined)} />;
  const checkUpdatesButton = <SettingActionButton pending={Boolean(checkingUpdates)} disabled={batchRunning} onClick={() => void run(() => extensionService.checkUpdates())}>{checkLabel}</SettingActionButton>;
  const updateControls = (inMarket: boolean) => <div className="df-extension-update-strip">
    <div className="df-extension-update-copy" role="status" aria-live="polite">
      {batch?.running ? <><strong>{text("正在更新", "Updating")} {batch.processed}/{batch.total}</strong><span>{updatingItem ? displayName(updatingItem) : text("准备中…", "Preparing…")}</span><progress aria-label={text("批量更新进度", "Batch update progress")} value={batch.processed} max={batch.total} /></>
        : batch && batch.failures.length > 0 ? <><strong>{text(`已更新 ${batch.updated} 项 · ${batch.failures.length} 项失败`, `${batch.updated} updated · ${batch.failures.length} failed`)}</strong>{batch.failures.map(failure => <span className="df-extension-update-failure" key={failure.key}>{failure.name}: {failure.error}</span>)}</>
        : updateCount ? <strong>{text(`${updateCount} 个可用更新`, `${updateCount} updates available`)}</strong>
        : batch ? <span>{text(`更新完成 · ${batch.updated} 项已更新`, `Finished · ${batch.updated} updated`)}</span>
        : snapshot.catalogStatus === "fresh" ? <strong>{catalogStatusLabel()}</strong> : null}
      {snapshot.catalogStatus && snapshot.catalogStatus !== "idle" && snapshot.catalogStatus !== "fresh" && <span className="df-extension-meta">{catalogStatusLabel()}</span>}
      {snapshot.catalogStatus && snapshot.catalogStatus !== "idle" && <span className="df-extension-meta">{lastSuccessfulCheckLabel}</span>}
    </div>
    <div className="df-extension-update-actions">
      {inMarket && checkUpdatesButton}
      {retryCount > 0 && !batch?.running && <SettingActionButton disabled={busy || batchRunning || Boolean(checkingUpdates)} onClick={() => void run(() => extensionService.updateAll(kind, true))}>{text("重试失败项", "Retry failed")}</SettingActionButton>}
      {updateCount > 0 && !batch?.running && <SettingActionButton tone="primary" disabled={busy || batchRunning || Boolean(checkingUpdates)} onClick={() => void run(() => extensionService.updateAll(kind))}>{updateLabel}</SettingActionButton>}
    </div>
  </div>;
  function statusLabel(value: string) { const parts = value.split(" / "); return parts.length === 2 ? parts[zh ? 0 : 1] : value; }
  useEffect(() => { if (pageId && !page) setPageId(null); }, [pageId, page]);
  const renderSearch = (scope: "market" | "installed") => {
    const value = scope === "market" ? marketQuery : installedQuery;
    const onChange = scope === "market" ? setMarketQuery : setInstalledQuery;
    const placeholder = scope === "market"
      ? (plugin ? text("搜索插件…", "Search plugins…") : text("搜索名称、作者或描述…", "Search name, author or description…"))
      : text(plugin ? "搜索已安装的插件…" : "搜索已安装的主题…", plugin ? "Search installed plugins…" : "Search installed themes…");
    return <label className="df-extension-search"><UiSearchIcon size={16} /><SettingTextInput value={value} placeholder={placeholder} ariaLabel={text("搜索扩展", "Search extensions")} onChange={onChange} /></label>;
  };
  const marketSortControl = <SettingSelect value={marketSort} ariaLabel={text("市场排序", "Sort market")} options={[
    ...(!plugin ? [{ value: "featured", label: text("推荐", "Featured") }] : []),
    { value: "name", label: text("按名称", "Name") }, { value: "author", label: text("按作者", "Author") },
    ...(plugin ? [{ value: "downloads", label: text("下载量", "Downloads") }, { value: "updated", label: text("最近上传", "Latest upload") }] : []),
  ]} onChange={setMarketSort} />;
  const marketInstalledFilter = <div className="df-extension-market-filter">
    <span>{text("仅显示已安装", "Installed only")}</span>
    <SettingToggle checked={onlyInstalled} ariaLabel={text("仅显示已安装", "Installed only")} onChange={setOnlyInstalled} />
  </div>;
  const marketCount = <span className="df-extension-market-count" role="status">{text(`${catalog.length} 个${plugin ? "插件" : "主题"}`, `${catalog.length} ${plugin ? "plugin" : "theme"}${catalog.length === 1 ? "" : "s"}`)}</span>;
  const back = <div className="df-extension-back"><SettingActionButton onClick={() => navigate("installed")}>{text(plugin ? "返回插件" : "返回主题", plugin ? "Back to plugins" : "Back to themes")}</SettingActionButton></div>;

  const ownerItem = settingsOwner ? installed.find(item => item.key === settingsOwner) : undefined;
  const ownerRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!settingsOwner || !settingsAnchor || ownerRoot.current?.closest(".df-settings-content")) return;
    const frame = window.requestAnimationFrame(() => {
      const anchor = Array.from(ownerRoot.current?.querySelectorAll<HTMLElement>("[data-settings-anchor]") ?? []).find(node => node.dataset.settingsAnchor === settingsAnchor);
      if (anchor) { anchor.scrollIntoView({ block: "nearest" }); anchor.focus({ preventScroll: true }); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [settingsOwner, settingsAnchor, busy]);
  function declaredSettings(item: typeof installed[number]) {
    const declared = plugin ? installedPluginSettings(item, lang) : undefined;
    if (!declared?.length) return null;
    const config = extensionService.getConfig(item.key);
    return <>
      {declared.map(option => {
        const save = (value: unknown) => void run(() => extensionService.saveConfig(item.key, { [option.key]: value }), text("正在保存…", "Saving…"));
        const value = config[option.key] ?? option.default;
        const control = isOfficialClassTimetable(item) && option.key === "overlapTaskOpacity"
          ? <SettingSelect value={String(normalizeCourseOverlapOpacity(value))} options={[80, 85, 90, 95, 100].map(percent => ({ value: String(percent), label: percent + "%" }))} ariaLabel={option.label} disabled={busy || Boolean(pending)} onChange={next => save(normalizeCourseOverlapOpacity(next))} />
          : <ExtensionOptionControl option={option} value={value} disabled={busy} onChange={save} />;
        return <SettingRow key={option.key} anchor={pluginOptionAnchor(option.key)} title={option.label} description={option.description} control={control} />;
      })}
      <SettingRow title={text("恢复插件默认选项", "Restore plugin defaults")} control={<SettingActionButton disabled={busy} onClick={() => void run(() => extensionService.saveConfig(item.key, Object.fromEntries(declared.map(option => [option.key, option.default]))), text("正在保存…", "Saving…"))}>{text("恢复默认", "Reset")}</SettingActionButton>} />
    </>;
  }
  if (ownerItem) {
    const pages = pluginSettingsPages(snapshot, ownerItem);
    const native = inlineSettings?.[ownerItem.key];
    const hasDeclared = installedPluginSettings(ownerItem, lang).length > 0;
    const focusClockFont = ownerItem.key === POMODORO_EXTENSION_KEY ? normalizePomodoroClockFont(extensionService.getConfig(ownerItem.key).clockFont) : undefined;
    const fontLabel = text("计时数字字体", "Clock font");
    return <div className="df-extensions" ref={ownerRoot} aria-label={displayName(ownerItem)}>
      {feedback}
      {safeMode ? <p className="df-extension-note">{text("受限模式已开启，插件运行时暂停。", "Restricted mode is on; plugin runtime is paused.")}</p> : null}
      {native}
      {hasDeclared && <SettingSection variant="grouped">{declaredSettings(ownerItem)}</SettingSection>}
      {focusClockFont && <SettingSection><SettingRow title={fontLabel} control={<><span className="df-focus-font-preview" data-focus-clock-font={focusClockFont} aria-hidden="true">23:00</span><SettingSelect ariaLabel={fontLabel} value={focusClockFont} disabled={busy} options={pomodoroClockFonts.map(option => ({ value: option.value, label: option[lang] }))} onChange={value => void run(() => extensionService.saveConfig(ownerItem.key, { clockFont: normalizePomodoroClockFont(value) }), fontLabel)} /></>} /></SettingSection>}
      {pages.map(contribution => <SettingSection key={contribution.id} anchor={pluginPageAnchor(contribution.id)} title={pages.length > 1 || native || hasDeclared ? contribution.name : undefined}><ExtensionMount contribution={contribution} lang={lang} /></SettingSection>)}
      {!native && !hasDeclared && !pages.length && <SettingSection title={text("关于插件","About plugin")}><SettingRow title={displayName(ownerItem)} description={ownerItem.manifest.description} control={<span>v{ownerItem.manifest.version}</span>} /><SettingRow title={text("设置","Settings")} description={busy ? text("正在重新加载插件设置…", "Reloading plugin settings…") : text("此插件未提供可配置选项。", "This plugin has no configurable options.")} /></SettingSection>}
    </div>;
  }
  if (page) {
    const focusClockFont = page.owner === POMODORO_EXTENSION_KEY
      ? normalizePomodoroClockFont(extensionService.getConfig(page.owner).clockFont)
      : undefined;
    const fontLabel = text("计时数字字体", "Clock font");
    return <div className="df-extensions" aria-label={page.name}><SettingSection title={settingsPageId === undefined ? page.name : undefined}>
      {!onSelectOwner && <div className="df-extension-back"><SettingActionButton onClick={() => setPageId(null)}>{text("返回插件", "Back to plugins")}</SettingActionButton></div>}
      {focusClockFont && <SettingRow title={fontLabel} control={<>
        <span className="df-focus-font-preview" data-focus-clock-font={focusClockFont} aria-hidden="true">23:00</span>
        <SettingSelect ariaLabel={fontLabel} value={focusClockFont} disabled={pending === fontLabel}
          options={pomodoroClockFonts.map(option => ({ value: option.value, label: option[lang] }))}
          onChange={(value) => void run(() => extensionService.saveConfig(page.owner, { clockFont: normalizePomodoroClockFont(value) }), fontLabel)} />
      </>} />}
      {feedback}
      <ExtensionMount contribution={page} lang={lang} />
    </SettingSection></div>;
  }

  const marketContent = <>
      {!plugin && <label className="df-extension-preview-control"><span>{text("预览外观", "Preview appearance")}</span><SettingSelect value={previewMode} ariaLabel={text("预览外观", "Preview appearance")} options={[{ value: "split", label: text("浅色与深色", "Light and dark") }, { value: "light", label: text("浅色", "Light") }, { value: "dark", label: text("深色", "Dark") }]} onChange={value => setPreviewMode(value as PreviewMode)} /></label>}
      {!selectedCatalog && <div className="df-extension-market-toolbar">
        {renderSearch("market")}
        {plugin ? <div className="df-extension-market-tools">
          <IconButton label={checkLabel} icon={<UiRefreshIcon size={18} />} disabled={Boolean(checkingUpdates) || batchRunning} onClick={() => void run(() => extensionService.checkUpdates())} />
          <ActionDisclosure label={text("筛选和排序", "Filter and sort")}>
            <div className="df-extension-market-filter-fields">
              <SettingSelect value={marketTier} ariaLabel={text("插件分类", "Plugin category")} options={[{ value: "all", label: text("全部插件", "All plugins") }, { value: "official", label: text("官方", "Official") }, { value: "community", label: text("社区", "Community") }]} onChange={value => setMarketTier(value as "all" | PluginTier)} />
              {marketSortControl}
              {marketInstalledFilter}
            </div>
          </ActionDisclosure>
        </div> : <>{marketInstalledFilter}{marketSortControl}{marketCount}</>}
      </div>}
      {!appearanceCatalog && updateControls(!plugin || Boolean(selectedCatalog))}
      <div className="df-extension-market-body">
        {selectedCatalog ? <article className="df-extension-detail">
          <Button onClick={() => setSelectedCatalogKey(null)}>{text("返回市场", "Back to market")}</Button>
          {!plugin && <ThemePreview entry={selectedCatalog} lang={lang} mode={previewMode} />}
          <div className="df-extension-plugin-heading">{plugin && <PluginMarketIdentity entry={selectedCatalog} />}<div><h3>{displayName(selectedCatalog)}</h3><p className="df-extension-meta">{selectedCatalog.manifest.author} · v{selectedCatalog.manifest.version}{plugin && ` · ${tierLabel(pluginTier(selectedCatalog))}`}</p></div></div>
          <p>{marketSummary(selectedCatalog)}</p>
          <dl>{plugin && (() => { const stats = catalogStats(selectedCatalog, lang); return <><div><dt>{text("下载量", "Downloads")}</dt><dd>{stats.downloads}</dd></div><div><dt>{text("最新版上传", "Latest upload")}</dt><dd>{stats.published}</dd></div></>; })()}<div><dt>{text("来源", "Source")}</dt><dd>{preferences.sources.find(source => source.id === selectedCatalog.sourceId)?.name ?? selectedCatalog.sourceId}</dd></div><div><dt>{text("最低应用版本", "Requires NavoPath")}</dt><dd>{selectedCatalog.manifest.minAppVersion}</dd></div><div><dt>{text("支持平台", "Platforms")}</dt><dd>{selectedCatalog.manifest.platforms.join(" · ")}</dd></div></dl>
          {installed.some(item => item.sourceId === selectedCatalog.sourceId && item.manifest.id === selectedCatalog.manifest.id) ? <Button onClick={manageInstalled}>{text("管理已安装", "Manage installed")}</Button> : <Button variant="primary" disabled={busy} onClick={() => void run(() => extensionService.install(selectedCatalog), text(`正在安装 ${displayName(selectedCatalog)}…`, `Installing ${displayName(selectedCatalog)}…`))}>{text("安装", "Install")}</Button>}
        </article> : <>
          {plugin && catalog.length === 0 && <div hidden>{marketCount}</div>}
          {catalog.length === 0 && !catalogLoading && !error && !snapshot.error && (
            <EmptyState announce title={marketQuery.trim() || onlyInstalled || (plugin && marketTier !== "all") ? text("没有找到匹配的扩展", "No matching extensions") : text("暂无可用扩展", "No extensions available")}>
              {marketQuery.trim() || onlyInstalled || (plugin && marketTier !== "all")
                ? <Button onClick={() => { setMarketQuery(""); setOnlyInstalled(false); setMarketTier("all"); }}>{text("清除筛选", "Clear filters")}</Button>
                : <Button onClick={() => navigate("sources")}>{text("管理来源", "Manage sources")}</Button>}
            </EmptyState>
          )}
          {marketGroups.map((group, index) => <section key={group.tier} className="df-extension-tier" aria-label={plugin ? tierLabel(group.tier) : undefined}>
            {plugin && <div className="df-extension-market-list-head"><h3 className="df-extension-tier-title">{tierLabel(group.tier)}</h3>{index === 0 && marketCount}</div>}
            <div className={plugin ? "df-extension-market-list" : "df-extension-market-grid"}>{group.items.map(entry => {
            const key = `${entry.sourceId}:${entry.manifest.id}`;
            const existing = installed.find(item => item.sourceId === entry.sourceId && item.manifest.id === entry.manifest.id);
            const source = preferences.sources.find(source => source.id === entry.sourceId)?.name ?? entry.sourceId;
            return <article className={plugin ? "df-extension-market-row" : "df-extension-market-card"} key={key}>
              <button type="button" className="df-extension-market-open" aria-label={text(`查看 ${displayName(entry)}`, `View ${displayName(entry)}`)} onClick={() => setSelectedCatalogKey(key)}>
                {!plugin && <ThemePreview entry={entry} lang={lang} mode={previewMode} />}
                {plugin ? <div className="df-extension-plugin-heading"><PluginMarketIdentity entry={entry} /><div>
                  <h3>{displayName(entry)}</h3>
                  <p>{marketSummary(entry)}</p>
                </div></div> : <><h3>{displayName(entry)}</h3><span className="df-extension-meta">{entry.manifest.author} · v{entry.manifest.version}</span>{!appearanceCatalog && <p>{marketSummary(entry)}</p>}</>}
              </button>
              <footer>{(!plugin) && <span className="df-extension-state">{existing ? text("已安装", "Installed") : source}</span>}{existing && snapshot.updates[existing.key] ? <Button disabled={busy || batchRunning} onClick={() => void run(() => extensionService.update(existing.key), text("正在更新…", "Updating…"))}>{batch?.running ? (batch.current === existing.key ? text("更新中…", "Updating…") : text("等待中", "Queued")) : text("更新", "Update")}</Button> : existing ? <Button onClick={manageInstalled}>{text("管理", "Manage")}</Button> : plugin ? <IconButton icon={<UiPlusIcon size={18} />} label={text(`安装 ${displayName(entry)}`, `Install ${displayName(entry)}`)} disabled={busy} onClick={() => setSelectedCatalogKey(key)} /> : <Button variant="primary" disabled={busy} onClick={() => void run(() => extensionService.install(entry), text(`正在安装 ${displayName(entry)}…`, `Installing ${displayName(entry)}…`))}>{text("安装", "Install")}</Button>}</footer>
            </article>;
          })}</div></section>)}
        </>}
      </div>
  </>;

  return <div className="df-extensions" data-search-filter={searchAnchors ? "true" : undefined}>
    <input ref={fileInput} className="df-extension-file" type="file" accept=".zip,.navopackage.json,application/zip,application/json" aria-label={text("导入扩展包", "Import extension package")} onChange={(event) => { const file = event.target.files?.[0]; if (file) void run(() => extensionService.importFile(file, kind), text("正在导入…", "Importing…")); event.target.value = ""; }} />
    {feedback}
    {(view === "installed" || view === "market") && <>
      <div data-settings-anchor={plugin ? "plugins" : appearanceCatalog ? undefined : "themes"} tabIndex={-1} ref={!plugin ? installedThemeRoot : undefined} className={plugin ? "df-settings-extension-tools df-installed-plugin-tools" : "df-settings-extension-tools"}>
        {!appearanceCatalog && <span data-settings-anchor={plugin ? "plugin-market" : undefined} tabIndex={plugin ? -1 : undefined}><SettingActionButton tone="primary" onClick={browseMarket}>{text("浏览市场", "Browse market")}</SettingActionButton></span>}
        <SettingActionButton onClick={() => fileInput.current?.click()}>{text("导入", "Import")}</SettingActionButton>
        <SettingActionButton pending={Boolean(checkingUpdates)} disabled={batchRunning} onClick={() => void run(async () => {
          await extensionService.checkUpdates();
          const status = extensionService.getSnapshot().catalogStatus;
          setNotice(status === "fresh" ? text("更新检查完成。", "Update check complete.")
            : status === "offline" ? text("当前使用离线目录，结果可能不是最新版。", "Using the offline catalog; results may be outdated.")
            : status === "partial" ? text("部分插件来源不可用，结果可能不完整。", "Some extension sources are unavailable; results may be incomplete.")
            : text("插件目录检查失败，已保留上次可用结果。", "Catalog check failed; previous results were retained."));
        })}>{text("检查更新", "Check updates")}</SettingActionButton>
        <ActionDisclosure label={text("更多安装方式", "More installation options")}><SettingActionButton onClick={() => navigate("url")}><UiLinkIcon size={15} /><span>{text("从网址安装", "Install from URL")}</span></SettingActionButton></ActionDisclosure>
      </div>
      {plugin && safeMode && <SettingRow title={text("受限模式已开启", "Restricted mode is on")} description={text("所有插件已暂停，安装与配置仍保留。", "Plugins are paused; installations and settings are preserved.")} control={<SettingActionButton onClick={() => void run(() => extensionService.setSafeMode(false))}>{text("退出受限模式", "Resume plugins")}</SettingActionButton>} />}
      {!plugin && <SettingSection title={text("主题", "Theme")}>
        <SettingRow anchor="surface-style" title={text("当前主题", "Current theme")} controlLayout="inline"
          control={<SettingSelect value={preferences.activeTheme ?? (legacyLiquidGlass ? installedGlass?.key ?? "legacy-glass" : "")}
            disabled={busy} ariaLabel={text("当前主题", "Current theme")} options={[
              { value: "", label: text("NavoPath 默认", "NavoPath default") },
              ...(legacyGlass ? [{ value: "legacy-glass", label: "Liquid Glass" }] : []),
              ...installed.map(item => ({ value: item.key, label: displayName(item) })),
            ]} onChange={key => { if (key !== "legacy-glass") void run(() => chooseTheme(key || null), text("正在切换主题…", "Applying theme…")); }} />} />
      </SettingSection>}
      {(updateCount > 0 || batch || (!appearanceCatalog && snapshot.catalogStatus && snapshot.catalogStatus !== "idle")) && updateControls(false)}
      <SettingSection variant="grouped" anchor={plugin ? "installed-plugin-list" : "installed-theme-list"} title={text(plugin ? "已安装插件" : "已安装主题", plugin ? "Installed plugins" : "Installed themes")}>
        {!appearanceCatalog && installed.length > 0 && renderSearch("installed")}
        <div className="df-extension-list">
          {filtered.length === 0 && !error && !snapshot.error && (
            <EmptyState announce title={installedQuery.trim() ? text("没有找到匹配项", "No matches found")
              : text(plugin ? "还没有安装插件" : "还没有安装社区主题", plugin ? "No plugins installed yet" : "No community themes installed yet")}>
              {installedQuery.trim()
                ? <Button onClick={() => setInstalledQuery("")}>{text("清除搜索", "Clear search")}</Button>
                : appearanceCatalog ? null : <Button variant="primary" onClick={browseMarket}>{text("浏览市场", "Browse market")}</Button>}
            </EmptyState>
          )}
          {installedGroups.map(group => <section key={group.tier} className="df-extension-tier" aria-label={plugin ? tierLabel(group.tier) : undefined}>
            {plugin && <h3 className="df-extension-tier-title">{tierLabel(group.tier)}</h3>}
            <div className="df-extension-list">{group.items.map((item) => {
            const pages = item.enabled ? pluginSettingsPages(snapshot, item) : [];
            const selected = preferences.activeTheme === item.key;
            const backupDownloadPending = snapshot.status[item.key] === "插件包待下载 / Package download pending";
            const inline = item.enabled ? (inlineSettings?.[item.key] ?? declaredSettings(item)) : undefined;
            const directSettings = Boolean(plugin && onSelectOwner && item.enabled);
            return <div className="df-extension-installed-item" key={item.key}><SettingRow layout={plugin ? "actions" : "default"} trailing={plugin ? <SettingToggle checked={item.enabled} disabled={busy || safeMode || confirmation === item.key} ariaLabel={`${text("启用", "Enable")} ${displayName(item)}`} onChange={(enabled) => void run(() => extensionService.toggle(item.key, enabled))} /> : undefined} title={displayName(item)} description={<>{!plugin && item.manifest.description}<span className="df-extension-meta">v{item.manifest.version}{!plugin && <> · {item.manifest.author} · {preferences.sources.find(source => source.id === item.sourceId)?.name ?? item.sourceId}</>}</span>{(backupDownloadPending || !plugin || (item.enabled && snapshot.status[item.key] && snapshot.status[item.key] !== "运行中 / Running")) && <span className="df-extension-state">{backupDownloadPending ? text("插件包待下载", "Package download pending") : plugin ? statusLabel(snapshot.status[item.key]) : selected ? text("使用中", "Active") : text("已安装", "Installed")}</span>}</>} control={confirmation === item.key ? <><SettingActionButton disabled={busy} tone="danger" onClick={() => void run(async () => { await extensionService.uninstall(item.key); setConfirmation(null); }, text("正在卸载…", "Uninstalling…"))}>{text("确认卸载", "Confirm uninstall")}</SettingActionButton><SettingActionButton onClick={() => setConfirmation(null)}>{text("取消", "Cancel")}</SettingActionButton></> : <>
              {plugin && item.key === "official:super-productivity-sync" && onManageConnection ? <SettingActionButton ariaLabel={text("管理连接", "Manage connection")} onClick={onManageConnection}>{text("管理连接", "Connection")}</SettingActionButton> : directSettings ? <SettingActionButton ariaLabel={text(`${displayName(item)} 设置`, `${displayName(item)} settings`)} onClick={() => onSelectOwner?.(item.key)}>{text("设置", "Settings")}</SettingActionButton> : <>{inline && <SettingActionButton ariaLabel={text(`${displayName(item)} 设置`, `${displayName(item)} settings`)} onClick={() => setExpandedInline(current => current === item.key ? undefined : item.key)}>{expandedInline === item.key ? text("收起", "Collapse") : text("设置", "Settings")}</SettingActionButton>}
              {pages.length > 0 ? pages.map((contribution) => <SettingActionButton key={contribution.id} ariaLabel={text(`${displayName(item)} ${inline ? "高级设置" : "设置"}`, `${displayName(item)} ${inline ? "advanced settings" : "settings"}`)} onClick={() => setPageId(contribution.id)}>{pages.length === 1 ? text(inline ? "高级设置" : "设置", inline ? "Advanced settings" : "Settings") : contribution.name}</SettingActionButton>) : plugin && item.enabled && !inline && <SettingActionButton ariaLabel={text(`${displayName(item)} 设置`, `${displayName(item)} settings`)} onClick={() => setFallbackSettingsKey(item.key)}>{text("设置", "Settings")}</SettingActionButton>}</>}
              {!plugin && !selected && <SettingActionButton disabled={busy} onClick={() => void run(() => chooseTheme(item.key), text("正在切换主题…", "Applying theme…"))}>{text("使用", "Use theme")}</SettingActionButton>}
              {snapshot.updates[item.key] && <SettingActionButton pending={pending === (zh ? "正在更新…" : "Updating…")} disabled={busy || batchRunning} onClick={() => void run(() => extensionService.update(item.key), text("正在更新…", "Updating…"))}>{pending === (zh ? "正在更新…" : "Updating…") ? text("正在更新…", "Updating…") : text("更新", "Update")}</SettingActionButton>}
              {backupDownloadPending && !safeMode ? <SettingActionButton disabled={busy} onClick={() => void run(() => extensionService.retryBackupPackage(item.key))}>{text("重试下载", "Retry download")}</SettingActionButton> : plugin && item.enabled && !safeMode && snapshot.status[item.key] && snapshot.status[item.key] !== "运行中 / Running" && <SettingActionButton disabled={busy} onClick={() => void run(() => extensionService.toggle(item.key, true))}>{text("重试", "Retry")}</SettingActionButton>}
              <ActionDisclosure label={text(`${displayName(item)} 更多操作`, `More actions for ${displayName(item)}`)}>
                {item.previous && <SettingActionButton disabled={busy} onClick={() => void run(() => extensionService.rollback(item.key), text("正在回退…", "Rolling back…"))}><UiRotateCcwIcon size={15} /><span>{text("回退", "Roll back")} {item.previous.manifest.version}</span></SettingActionButton>}
                <SettingActionButton disabled={busy} tone="danger" onClick={() => setConfirmation(item.key)}><UiTrashIcon size={15} /><span>{text("卸载", "Uninstall")}</span></SettingActionButton>
              </ActionDisclosure>
              
            </>} />{!directSettings && inline && expandedInline === item.key && <div className="df-settings-inline-plugin" ref={inlineRoot}>{inline}</div>}</div>;
          })}</div></section>)}
        </div>
        {plugin && <SettingActionButton onClick={browseMarket}>{text("添加插件", "Add plugins")}</SettingActionButton>}
      </SettingSection>
      {inlineTarget && !installed.some(item => item.key === inlineTarget) && <p className="df-extension-note">{text("请先安装对应插件。", "Install the corresponding plugin to configure it.")}</p>}
      <SettingDisclosure title={text(plugin ? "插件管理偏好" : "主题管理偏好", plugin ? "Plugin management preferences" : "Theme management preferences")}>
        {plugin && <SettingRow title={text("受限模式", "Restricted mode")} description={text("开启后暂停插件，保留安装与配置。", "Pause plugins while keeping installations and settings.")} control={<SettingToggle checked={safeMode} ariaLabel={text("受限模式", "Restricted mode")} onChange={next => void run(() => extensionService.setSafeMode(next))} />} />}
        <SettingRow title={text("自动检查更新", "Check updates automatically")} control={<SettingToggle checked={preferences.autoCheckUpdates} disabled={busy} ariaLabel={text("自动检查更新", "Check updates automatically")} onChange={(autoCheckUpdates) => void run(() => extensionService.setPreference({ autoCheckUpdates }))} />} />
        <SettingRow title={text("自动安装更新", "Install updates automatically")} control={<SettingToggle checked={preferences.autoUpdate} disabled={busy} ariaLabel={text("自动安装更新", "Install updates automatically")} onChange={(autoUpdate) => void run(() => extensionService.setPreference({ autoUpdate }))} />} />
        <SettingRow title={text("扩展来源", "Extension sources")} description={text(`${preferences.sources.length} 个市场源`, `${preferences.sources.length} catalog sources`)} control={<SettingActionButton onClick={() => navigate("sources")}>{text("管理来源", "Manage sources")}</SettingActionButton>} />
        {plugin && snapshot.runtimeV2Preview !== undefined && (
          <SettingDisclosure title={text("开发者实验项", "Developer preview")}>
            <SettingRow
              title={text("Runtime 2 本地预览", "Local Runtime 2 preview")}
              description={text("在本地工作区显示并运行兼容的 Runtime 2 插件。", "Show and run compatible Runtime 2 plugins in the local workspace.")}
              control={<SettingToggle checked={snapshot.runtimeV2Preview} disabled={busy || safeMode}
                ariaLabel={text("Runtime 2 本地预览", "Local Runtime 2 preview")}
                onChange={enabled => void run(() => extensionService.setRuntimeV2Preview(enabled))} />}
            />
          </SettingDisclosure>
        )}

      {plugin && <SettingSection title={text("插件工具入口", "Plugin tool placement")}>
        <SettingRow title={text("插件快捷栏数量", "Plugin dock slots")} control={<SettingSelect
          disabled={busy}
          value={String(preferences.compactDockLimit ?? DEFAULT_COMPACT_DOCK_LIMIT)}
          ariaLabel={text("插件快捷栏数量", "Plugin dock slots")}
          options={COMPACT_DOCK_LIMITS.map((count) => ({ value: String(count), label: String(count) }))}
          onChange={(value) => void run(() => extensionService.setPreference({ compactDockLimit: Number(value) }))}
        />} />
        {installed.filter((item) => item.enabled && toolbarOwners?.has(item.key)).map((item) => <SettingRow key={`placement:${item.key}`} title={displayName(item)} control={<SettingSelect disabled={safeMode || busy} value={preferences.compactPlacements?.[item.key] || "auto"} ariaLabel={text(`${displayName(item)} 的入口位置`, `${displayName(item)} placement`)} options={[{ value: "auto", label: text("自动", "Automatic") }, { value: "bottom", label: text("底栏", "Dock") }, { value: "more", label: text("更多", "More") }, { value: "settings", label: text("仅设置", "Settings only") }]} onChange={(value) => void run(() => extensionService.setCompactPlacement(item.key, value as CompactPluginPlacement))} />} />)}
      </SettingSection>}

      </SettingDisclosure>
      {plugin && onMcpAccessChange && mcpPlugins.length > 0 && <SettingSection variant="grouped" title={text("MCP 权限", "MCP access")}>
        {mcpPlugins.map(({ item, grant }) => {
          const official = item.key === SCHEDULE_TEMPLATE_PLUGIN;
          const fields = item.manifest.mcp?.settings;
          const read = fields?.read?.join(", ");
          const write = fields?.write?.join(", ");
          const description = official
            ? text("允许 Agent 列出、新建和编辑日程模板。", "Let agents list, create, and edit schedule templates.")
            : [read && text("读取 " + read, "Read " + read), write && text("修改 " + write, "Write " + write)].filter(Boolean).join(" · ");
          const checked = official ? mcpAccess?.[item.key] !== false : mcpAccess?.[item.key] === grant;
          return <SettingRow key={item.key} title={displayName(item)} description={description}
            control={<SettingToggle checked={checked} disabled={!item.enabled || busy}
              ariaLabel={text(displayName(item) + " MCP 权限", displayName(item) + " MCP access")}
              onChange={(enabled) => onMcpAccessChange(item.key, enabled ? grant : false)} />} />;
        })}
      </SettingSection>}
      {!plugin && active && Boolean(active.manifest.options?.length) && <SettingSection variant="grouped" title={text("主题选项", "Theme options")}>
        {active.manifest.options!.filter(option => !themePresetManaged || option.key !== "preset").map((option) => <SettingRow key={option.key} title={option.label} control={<ExtensionOptionControl option={option} value={extensionService.getConfig(active.key)[option.key] ?? option.default} onChange={(value) => void run(() => extensionService.saveConfig(active.key, { [option.key]: value }))} />} />)}
        <SettingRow title={text("恢复主题选项", "Restore theme options")} control={<SettingActionButton onClick={() => void run(() => extensionService.saveConfig(active.key, Object.fromEntries(active.manifest.options!.map((option) => [option.key, option.default]))))}>{text("恢复默认", "Restore defaults")}</SettingActionButton>} />
      </SettingSection>}
    </>}
    {(() => { const item = installed.find(candidate => candidate.key === fallbackSettingsKey); return <Modal open={Boolean(plugin && item)} label={item ? displayName(item) : text("插件设置", "Plugin settings")} className="df-extension-info" onClose={() => setFallbackSettingsKey(null)}><header><h2>{item ? displayName(item) : ""}</h2><CloseButton label={text("关闭", "Close")} onClick={() => setFallbackSettingsKey(null)} /></header>{item && <><p>{item.manifest.description}</p><dl><div><dt>{text("版本", "Version")}</dt><dd>{item.manifest.version}</dd></div><div><dt>{text("作者", "Author")}</dt><dd>{item.manifest.author}</dd></div><div><dt>{text("支持平台", "Platforms")}</dt><dd>{item.manifest.platforms.join(" · ")}</dd></div></dl><p className="df-extension-meta">{text("此插件没有可配置选项。它的入口和功能会显示在应用顶栏。", "This plugin has no configurable options. Its entry and features appear in the app toolbar.")}</p></>}</Modal>; })()}
    {appearanceCatalog && view === "installed" && <section ref={themeCatalogRoot} className="df-extension-market df-extension-market--inline" data-settings-anchor="themes" data-search-match={searchAnchors?.has("themes") ? "true" : undefined} tabIndex={-1} aria-label={text("社区外观", "Community appearance")}>
      <SettingSection title={text("社区外观", "Community appearance")}>{marketContent}</SettingSection>
    </section>}
    <Modal open={!appearanceCatalog && view === "market"} label={text(plugin ? "插件市场" : "社区主题市场", plugin ? "Plugin market" : "Community theme market")} className={plugin ? "df-extension-market df-extension-market--plugins" : "df-extension-market"} onClose={() => navigate("installed")} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); navigate("installed"); } }}>
      <header className="df-extension-market-head"><div><h2>{text(plugin ? "插件市场" : "社区主题", plugin ? "Plugin market" : "Community themes")}</h2></div><CloseButton label={text("关闭市场", "Close market")} onClick={() => navigate("installed")} /></header>
      {marketContent}
    </Modal>
    {view === "url" && <SettingSection title={text("从网址安装", "Install from URL")} description={text("输入 HTTPS 扩展包地址或 GitHub 仓库地址。", "Enter an HTTPS package URL or GitHub repository URL.")}>
      {back}
      <SettingRow layout="stacked" title={text("扩展包或仓库地址", "Package or repository URL")} control={<div className="df-extension-form"><SettingTextInput value={packageUrl} placeholder="https://github.com/author/extension" ariaLabel={text("扩展包或仓库地址", "Package or repository URL")} onChange={setPackageUrl} /><SettingActionButton tone="primary" disabled={busy || !packageUrl.trim()} onClick={() => void run(async () => { await extensionService.installFromUrl(packageUrl.trim(), kind); setPackageUrl(""); navigate("installed"); }, text("正在安装…", "Installing…"))}>{text("安装", "Install")}</SettingActionButton></div>} />
    </SettingSection>}
    {view === "sources" && <SettingSection title={text("扩展来源", "Extension sources")} description={text("添加你信任的社区市场。来源名称会显示在每个扩展旁。", "Add catalogs you trust. Each package shows where it comes from.")}>
      {back}
      <div className="df-extension-sources">{preferences.sources.map((source) => <SettingRow key={source.id} title={source.name} description={source.url} control={source.id === "official" ? <span className="df-extension-state">{text("默认来源", "Default source")}</span> : <SettingActionButton disabled={busy} tone="danger" onClick={() => void run(() => extensionService.removeSource(source.id))}>{text("移除来源", "Remove source")}</SettingActionButton>} />)}</div>
      <SettingRow layout="stacked" title={text("添加来源", "Add source")} control={<div className="df-extension-form">
        <SettingTextInput value={sourceName} placeholder={text("名称（选填）", "Name (optional)")} ariaLabel={text("来源名称", "Source name")} onChange={setSourceName} />
        <SettingTextInput value={sourceUrl} placeholder="https://example.com/catalog.json" ariaLabel={text("市场地址", "Catalog URL")} onChange={setSourceUrl} />
        <SettingActionButton tone="primary" disabled={busy || !sourceUrl.trim()} onClick={() => void run(async () => { await extensionService.addSource(sourceUrl.trim(), sourceName.trim() || undefined); setSourceUrl(""); setSourceName(""); }, text("正在添加来源…", "Adding source…"))}>{text("添加来源", "Add source")}</SettingActionButton>
      </div>} />
    </SettingSection>}
    {plugin && <p className="df-extension-guide"><a href="/guidelines">{text("插件 API、设计规范与 MCP 文档", "Plugin API, design standards and MCP docs")}</a></p>}
  </div>;
}
