import { ConnectionHelp } from "./ConnectionHelp";
import {ConnectionCatalog, ConnectionDetail, useConnections, Mark} from "./ConnectionCatalog";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Language } from "../types";
import { connectionProvider, readSpPairState, spConnectionListed, spConnectionLabel, spPluginConnection, SP_PLUGIN_KEY, SP_COMPANION_URL, type SpPairState } from "../connectionProviders";
import { extensionService } from "../extensions/service";
import { ExtensionMount } from "../extensions/ExtensionMount";
import CalendarFeedManager from "./CalendarFeedManager";
import { SettingRow, SettingSection, SettingActionButton } from "./SettingsControls";

const initialState: SpPairState = { kind: "loading", conflicts: 0 };

function useConnectionStatus(anchor?: string) {
  const [pair, setPair] = useState(initialState);
  const [apple, setApple] = useState<boolean | null>(null);
  const [shared, setShared] = useState<boolean | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    const api = window.plannerApi;
    let closed = false, running = false;
    let knownStateRevision: number | null = null;
    const readPair = async (force = false) => {
      if (running || closed || document.hidden) return;
      running = true;
      try {
        const auth = await api.getAuthState?.();
        if (closed) return;
        if (!auth?.user || auth.mode !== "cloud" || !api.requestSuperProductivitySync) {
          knownStateRevision = null;
          setPair({ kind: "unavailable", conflicts: 0 }); return;
        }
        const path = !force && knownStateRevision !== null
          ? `/state?knownStateRevision=${encodeURIComponent(String(knownStateRevision))}`
          : "/state";
        const state = await api.requestSuperProductivitySync(path) as { stateRevision?: unknown; unchanged?: unknown };
        if (closed) return;
        if (state && typeof state.stateRevision === "number") knownStateRevision = state.stateRevision;
        if (!state?.unchanged) setPair(readSpPairState(state));
      } catch (caught) {
        knownStateRevision = null;
        if (!closed) setPair({ kind: caught instanceof Error && caught.message === "Connection not found" ? "unpaired" : "unknown", conflicts: 0 });
      } finally { running = false; }
    };
    const readMetadata = async () => {
      const results = await Promise.allSettled([
        api.getCalDavCredential ? api.getCalDavCredential().then(value => Boolean(value)) : Promise.resolve(null),
        api.listCalendarFeedTokens ? api.listCalendarFeedTokens().then(value => value.length > 0) : Promise.resolve(null),
      ]);
      if (closed) return;
      setApple(results[0].status === "fulfilled" ? results[0].value as boolean | null : null);
      setShared(results[1].status === "fulfilled" ? results[1].value as boolean | null : null);
    };
    void readPair(true); void readMetadata();
    const timer = window.setInterval(() => void readPair(false), 60_000);
    const changed = () => { void readMetadata(); void readPair(true); };
    window.addEventListener("navopath:external-calendar-changed", changed);
    return () => { closed = true; window.clearInterval(timer); window.removeEventListener("navopath:external-calendar-changed", changed); };
  }, [anchor, refreshKey]);
  return { pair, apple, shared, refresh: () => setRefreshKey(value => value + 1) };
}

function SpDetail({ lang, pair, refresh, history }: { lang: Language; pair: SpPairState; refresh: () => void; history: ReactNode }) {
  const zh = lang === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const { installed, page } = spPluginConnection(snapshot);
  const enabled = Boolean(installed?.enabled && page && !snapshot.safeMode);
  const paired = ["waiting", "preview", "active", "paused"].includes(pair.kind);
  const [setup, setSetup] = useState(false);
  const [manage, setManage] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const install = async () => {
    setWorking(true); setError("");
    try {
      let current = spPluginConnection(extensionService.getSnapshot());
      if (!current.installed) {
        if (!current.catalog) { await extensionService.refreshCatalog(); current = spPluginConnection(extensionService.getSnapshot()); }
        if (!current.catalog) throw new Error(t("官方插件暂不可用，请重试。", "Official plugin unavailable. Retry."));
        if (!current.installed) await extensionService.install(current.catalog);
      }
      current = spPluginConnection(extensionService.getSnapshot());
      if (current.installed && !current.installed.enabled) await extensionService.toggle(SP_PLUGIN_KEY, true);
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setWorking(false); refresh(); }
  };
  const attention = pair.kind === "preview" || pair.kind === "waiting" || pair.kind === "paused" || pair.conflicts > 0;
  const showSetup = (!paired && setup) || (paired && !enabled);
  const showPanel = enabled && (attention || manage || (!paired && setup));
  return <SettingSection title="Super Productivity" description={<span role="status">{spConnectionLabel(pair, enabled, zh)} · {t("当前仅同步默认工作空间", "Default workspace only")}</span>}>
    {pair.kind === "unknown" && <SettingRow title={t("暂时无法验证连接", "Unable to verify connection")} control={<SettingActionButton onClick={refresh}>{t("重试", "Retry")}</SettingActionButton>} />}
    {pair.kind === "unavailable" && <p>{t("登录 NavoPath 云端账户后可连接。", "Sign in to a NavoPath cloud account to connect.")}</p>}
    {!paired && !setup && pair.kind !== "loading" && pair.kind !== "unavailable" && <SettingRow title={t("同步任务与排程", "Sync tasks and schedules")} control={<SettingActionButton tone="primary" onClick={() => setSetup(true)}>{t("连接", "Connect")}</SettingActionButton>} />}
    {showSetup && <>
      {!enabled && <SettingRow title={t("NavoPath 同步插件", "NavoPath sync plugin")} description={snapshot.safeMode ? t("安全模式中不运行插件", "Plugins do not run in safe mode") : installed?.enabled ? t("正在等待插件加载", "Waiting for plugin to load") : undefined}
        control={!installed?.enabled && <SettingActionButton tone="primary" disabled={working || snapshot.busy || snapshot.safeMode} onClick={() => void install()}>{working ? t("处理中…", "Working…") : installed ? t("启用", "Enable") : t("安装并启用", "Install and enable")}</SettingActionButton>} />}
      {error && <p className="df-mcp-status error" role="alert">{error}</p>}
      {enabled && !paired && <SettingRow title={t("SP 端插件", "SP companion")} description={t("在 SP 设置的插件页安装 ZIP；已安装可跳过。", "Install the ZIP in SP Settings → Plugins; skip if installed.")} control={<a href={SP_COMPANION_URL} target="_blank" rel="noopener noreferrer">{t("下载", "Download")}</a>} />}
    </>}
    {paired && pair.kind === "active" && !attention && enabled && <SettingRow title={t("任务与排程", "Tasks and schedules")} description={t("双向同步 · 远端在线状态未知", "Two-way sync · remote availability unknown")} />}
    {paired && pair.conflicts > 0 && <p role="status">{t(`${pair.conflicts} 项冲突需要确认`, `${pair.conflicts} conflicts need review`)}</p>}
    {paired && <SettingRow title={t("历史时间轴", "Timeline history")} description={t("可选 · 只读订阅", "Optional · read-only subscription")} control={<SettingActionButton onClick={() => setHistoryOpen(value => !value)}>{historyOpen ? t("收起", "Hide") : t("配置", "Set up")}</SettingActionButton>} />}
    {paired && historyOpen && <div>
      {history}
      <p className="df-mcp-status muted">{t("在 SP 集成与日历面板点 + → Other (iCal)，粘贴链接并关闭自动导入任务。已有订阅无需重复添加；NavoPath 无法验证 SP 是否已添加。", "In SP Integrations & Calendars, choose + → Other (iCal), paste the link and turn off auto-import. Do not add it twice; NavoPath cannot verify the remote subscription.")}</p>
    </div>}
    {paired && !attention && enabled && <SettingRow title={t("管理连接", "Manage connection")} control={<SettingActionButton onClick={() => setManage(value => !value)}>{manage ? t("收起", "Hide") : t("打开", "Open")}</SettingActionButton>} />}
    {showPanel && page && <ExtensionMount contribution={page} lang={lang} />}
  </SettingSection>;
}

export default function ConnectionProviders({ expectedOwner, switching, accountName, lang, anchor, onSelect, onReading, errorMessage, caldav, externalCalendar, mcp, bridge }: {
  expectedOwner?: string; switching?: boolean; accountName?: string;
  lang: Language; anchor?: string; onSelect: (anchor: string) => void; errorMessage: (error: unknown, lang: Language) => string;
  onReading?:()=>void; caldav: ReactNode; externalCalendar: ReactNode; mcp: ReactNode; bridge: ReactNode;
}) {
  const zh = lang === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const status = useConnectionStatus(anchor);
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const { installed, page } = spPluginConnection(snapshot);
  const spListed = spConnectionListed(status.pair, Boolean(installed));
  const selected = connectionProvider(anchor);
  const action = (target: string, title = t("打开", "Open")) => <SettingActionButton onClick={() => onSelect(target)}>{title}</SettingActionButton>;
  const sharedCalendar = <CalendarFeedManager lang={lang} errorMessage={errorMessage} />;
  const cloud=useConnections(expectedOwner, switching, accountName);
  const catalog={zh,cloud,onSelect,onReading};
  // Discard previews and credentials when the signed-in user or provider account changes.
  const account = cloud.data.links?.find(l => l.provider === selected?.id && l.provider !== "webhook")?.account;
  const isHome = !anchor || anchor === "connections";
  return <div data-settings-anchor="connections" tabIndex={-1}>
    {isHome ? <>
      <ConnectionCatalog {...catalog} home paired={spListed?spConnectionLabel(status.pair,Boolean(installed?.enabled && page && !snapshot.safeMode),zh):""} apple={status.apple===true} reading={Boolean(snapshot.preferences.installed["official:reading"]?.enabled)} />
    </> : <>
      <div data-settings-anchor={anchor} tabIndex={-1}>
        {anchor === "connection-add" ? <ConnectionCatalog {...catalog} home={false} paired={spListed?"paired":""} apple={status.apple===true} reading={Boolean(snapshot.preferences.installed["official:reading"]?.enabled)} /> : anchor === "connection-advanced" ? <SettingSection variant="grouped" title={t("高级连接", "Advanced connections")}>
          <SettingRow title={t("共享日历订阅链接", "Shared calendar subscription")} description={status.shared === true ? t("已有有效链接", "Active link exists") : undefined} control={action("calendar-feed")} />
          <SettingRow title={<Mark id="webhook">Webhook</Mark>} control={action("connection-webhook")} />
          <SettingRow title={<Mark id="mcp">MCP</Mark>} control={action("mcp")} />
          {snapshot.preferences.installed["official:cloud-drive-sync"]?.enabled && !snapshot.safeMode && <SettingRow title={t("云盘桥接", "Cloud folder bridge")} control={action("sync-bridge")} />}
        </SettingSection> : anchor === "external-calendar" ? <SettingSection title={t("外部日历", "External calendars")}>{externalCalendar}</SettingSection> : anchor === "mcp" ? <SettingSection>{mcp}</SettingSection> : anchor === "sync-bridge" ? <SettingSection title={t("云盘桥接", "Cloud folder bridge")}>{bridge}</SettingSection> : anchor === "calendar-feed" ? <SettingSection>{sharedCalendar}</SettingSection> : selected?.id === "super-productivity" ? <SpDetail lang={lang} pair={status.pair} refresh={status.refresh} history={<CalendarFeedManager lang={lang} historyOnly errorMessage={errorMessage} />} /> : selected && !selected.groups.includes("calendar") ? <ConnectionDetail {...catalog} key={JSON.stringify([cloud.owner, selected.id, account])} provider={selected}/> : selected ? <SettingSection description={selected.id === "apple-calendar" && status.apple === true ? t("已生成凭据 · 远端状态未知", "Credential issued · remote status unknown") : undefined}>
          {selected.id === "apple-calendar" ? caldav : null}
          {(selected.id==="google-calendar"||selected.id==="outlook") && <SettingRow title={<>{t("导入忙闲时间", "Import busy times")}<ConnectionHelp label={t("查找日历网址", "Find calendar URL")}>{selected.id==="google-calendar"?t("在 Google 日历设置的「整合日历」中复制 iCal 格式的私密网址，添加为外部日历。请勿公开链接。","Copy the secret iCal address under Integrate calendar. Keep it private."):t("在 Outlook 网页版的「共享日历」中发布仅显示忙闲的日历，复制 ICS 链接。持有链接者可访问。","Publish availability only in Outlook on the web under Shared calendars. Anyone with the ICS link has access.")}</ConnectionHelp></>} control={action("external-calendar",t("外部日历","External calendars"))}/>}
          <SettingRow title={<>{t("只读日历订阅", "Read-only calendar subscription")}{selected.id === "notion-calendar" || selected.id === "ticktick" ? <ConnectionHelp label={t("订阅步骤", "Subscription instructions")}>{selected.id === "notion-calendar"
            ? t("在支持网址订阅的日历账户中添加链接，再将该账户连接到 Notion Calendar。", "Subscribe by URL in a supported calendar account, then connect that account to Notion Calendar.")
            : t("在 TickTick 的日历订阅中选择通过网址添加。不会导入清单任务。", "In TickTick calendar subscriptions, add by URL. List tasks are not imported.")}</ConnectionHelp> : null}</>} control={action("calendar-feed", t("管理链接", "Manage link"))} />
        </SettingSection> : null}
      </div>
    </>}
  </div>;
}
