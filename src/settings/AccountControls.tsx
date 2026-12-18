import { ConnectionHelp } from "../components/ConnectionHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { SettingActionButton, SettingDisclosure, SettingRow, SettingSelect } from "../components/SettingsControls";
import { Button, Input } from "../components/UiPrimitives";
import { APP_VERSION } from "../extensions/packages";
import { t } from "../i18n";
import { SYNC_INTERVAL_PRESETS, formatLastSyncedAt, presetForMinutes } from "../sync";
import type { ExternalCalendarSource, Language, Settings } from "../types";
import { formatVersionLabel } from "../versionLabel";
import { workspaceNow } from "../workspaceEnvironment";

const DONATION_URL = "https://afdian.com/a/233cxy/plan";

export function calendarFeedErrorMessage(caught: unknown, lang: Language) {
  const message = caught instanceof Error ? caught.message : String(caught);
  if (/schema cache|connection pool|time(?:d )?out|failed to fetch|503/i.test(message)) {
    return lang === "zh"
      ? "云服务暂时不可用，本地数据不会丢失。请稍后重试。"
      : "The cloud service is temporarily unavailable. Your local data is safe; please try again shortly.";
  }
  return message;
}

export function ExternalCalendarManager({ lang }: { lang: Language }) {
  const api = window.plannerApi;
  const supported = Boolean(api.listExternalCalendars && api.connectExternalCalendar && api.refreshExternalCalendar && api.removeExternalCalendar);
  const [sources, setSources] = useState<ExternalCalendarSource[]>([]);
  const [loading, setLoading] = useState(supported);
  const calendarNameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busyId, setBusyId] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!api.listExternalCalendars) return;
    setLoading(true);
    try {
      const result = await api.listExternalCalendars();
      setSources(result.sources);
      setError("");
    } catch (caught) {
      setError(calendarFeedErrorMessage(caught, lang));
    } finally {
      setLoading(false);
    }
  }, [api, lang]);
  useEffect(() => {
    if (supported) void load();
  }, [load, supported]);
  const changed = () => window.dispatchEvent(new CustomEvent("navopath:external-calendar-changed"));
  return (
    <section className="df-external-calendar-settings">
      <strong>{lang === "zh" ? "外部 ICS 日历（只读）" : "External ICS calendars (read-only)"}
        {supported && <ConnectionHelp label={lang === "zh" ? "日历来源说明" : "Calendar source details"}>{lang === "zh"
          ? "最多 10 个 HTTPS ICS 地址。日程仅用于忙闲冲突检测和 AI 规划，不导入任务，也不写回日历。"
          : "Use up to 10 HTTPS ICS URLs. Events count as busy time for conflicts and AI planning; no tasks are imported or written back."}</ConnectionHelp>}
      </strong>
      {supported && !loading && !error && sources.length === 0 && (
        <EmptyState compact announce title={lang === "zh" ? "尚未连接外部日历" : "No external calendars connected"}>
          <Button onClick={() => calendarNameRef.current?.focus()}>{lang === "zh" ? "添加日历" : "Add calendar"}</Button>
        </EmptyState>
      )}
      {supported && (
        <div className="df-external-calendar-connect">
          <Input
            ref={calendarNameRef}
            aria-label={lang === "zh" ? "日历名称" : "Calendar name"}
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            placeholder={lang === "zh" ? "日历名称" : "Calendar name"}
          />
          <Input aria-label={lang === "zh" ? "ICS 日历网址" : "ICS calendar URL"} value={url} type="url" inputMode="url" onChange={(event) => setUrl(event.target.value)} placeholder="https://…/calendar.ics" />
          <Button
            variant="primary"
            disabled={Boolean(busyId) || sources.length >= 10 || !name.trim() || !url.trim()}
            onClick={async () => {
              if (!api.connectExternalCalendar) return;
              setBusyId("connect");
              setError("");
              try {
                await api.connectExternalCalendar({ name: name.trim(), url: url.trim() });
                setName("");
                setUrl("");
                await load();
                changed();
              } catch (caught) {
                setError(calendarFeedErrorMessage(caught, lang));
              } finally {
                setBusyId("");
              }
            }}
          >
            {busyId === "connect" ? (lang === "zh" ? "连接中…" : "Connecting…") : lang === "zh" ? "连接" : "Connect"}
          </Button>
        </div>
      )}
      {error && (
        <p className="df-mcp-status error" role="alert">
          {error}
        </p>
      )}
      {!supported && <p className="df-mcp-status muted">{lang === "zh" ? "日历服务当前不可用；请先确认已登录云端账户。" : "Calendar service unavailable. Check that you are signed in to a cloud account."}</p>}
      {loading && (
        <p className="df-mcp-status" role="status">
          {lang === "zh" ? "正在读取外部日历…" : "Loading external calendars…"}
        </p>
      )}
      <div className="df-external-calendar-list">
        {sources.map((source) => (
          <article key={source.id} className={`df-external-calendar-source ${source.syncStatus}`}>
            <div>
              <strong>{source.name}</strong>
              <code>{source.displayUrl}</code>
              <small>
                {source.syncStatus === "error"
                  ? source.syncError
                  : source.lastSyncedAt
                    ? `${lang === "zh" ? "上次同步" : "Last synced"} ${new Date(source.lastSyncedAt).toLocaleString()}`
                    : lang === "zh"
                      ? "等待首次同步"
                      : "Waiting for first sync"}
              </small>
            </div>
            <div>
              <Button
                disabled={Boolean(busyId)}
                onClick={async () => {
                  if (!api.refreshExternalCalendar) return;
                  setBusyId(source.id);
                  setError("");
                  try {
                    await api.refreshExternalCalendar(source.id, true);
                    await load();
                    changed();
                  } catch (caught) {
                    setError(calendarFeedErrorMessage(caught, lang));
                  } finally {
                    setBusyId("");
                  }
                }}
              >
                {busyId === source.id ? "…" : lang === "zh" ? "同步" : "Sync"}
              </Button>
              {confirmRemoveId === source.id ? (
                <>
                  <Button onClick={() => setConfirmRemoveId("")}>{lang === "zh" ? "取消" : "Cancel"}</Button>
                  <Button
                    variant="danger"
                    disabled={Boolean(busyId)}
                    onClick={async () => {
                      if (!api.removeExternalCalendar) return;
                      setBusyId(source.id);
                      try {
                        await api.removeExternalCalendar(source.id);
                        setConfirmRemoveId("");
                        await load();
                        changed();
                      } catch (caught) {
                        setError(calendarFeedErrorMessage(caught, lang));
                      } finally {
                        setBusyId("");
                      }
                    }}
                  >
                    {lang === "zh" ? "确认移除" : "Confirm removal"}
                  </Button>
                </>
              ) : (
                <Button onClick={() => setConfirmRemoveId(source.id)}>{lang === "zh" ? "移除" : "Remove"}</Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function SyncSettingsControl({
  settings,
  lang,
  cloudReady,
  isManualSyncing,
  onChange,
  onSyncNow,
}: {
  settings: Settings;
  lang: Language;
  cloudReady: boolean;
  isManualSyncing: boolean;
  onChange: (patch: Partial<Settings>) => void;
  onSyncNow?: (direction?: "push" | "pull" | "both") => Promise<boolean> | void;
}) {
  const [now, setNow] = useState(() => workspaceNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(workspaceNow()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const presetKey = presetForMinutes(settings.syncIntervalMinutes);
  const lastSyncedLabel = formatLastSyncedAt(settings.lastSyncedAt, lang, now);
  const lastSyncedAbsolute = settings.lastSyncedAt
    ? new Date(settings.lastSyncedAt).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  return (
    <>
      {!cloudReady && <p className="df-settings-sync-note">{t(lang, "sync.requiresAccount")}</p>}
      <SettingRow
        title={t(lang, "sync.lastSynced")}
        description={[lastSyncedLabel, lastSyncedAbsolute !== lastSyncedLabel && lastSyncedAbsolute].filter(Boolean).join(" · ")}
        control={
          <SettingActionButton disabled={!cloudReady || isManualSyncing} onClick={() => void onSyncNow?.("both")}>
            {isManualSyncing ? t(lang, "sync.syncing") : t(lang, "sync.syncNow")}
          </SettingActionButton>
        }
      />
      <SettingDisclosure title={lang === "zh" ? "进阶同步设置" : "Advanced sync settings"}>
        <SettingRow
          title={t(lang, "sync.frequency")}
          control={
            <SettingSelect
              value={presetKey}
              disabled={!cloudReady}
              ariaLabel={t(lang, "sync.frequency")}
              onChange={(key) => {
                const preset = SYNC_INTERVAL_PRESETS.find((item) => item.key === key);
                if (preset) onChange({ syncIntervalMinutes: preset.minutes });
              }}
              options={SYNC_INTERVAL_PRESETS.map((preset) => ({
                value: preset.key,
                label:
                  preset.minutes === 0
                    ? t(lang, "sync.manual")
                    : preset.minutes === 15
                      ? t(lang, "sync.every15m")
                      : preset.minutes === 60
                        ? t(lang, "sync.every1h")
                        : preset.minutes === 360
                          ? t(lang, "sync.every6h")
                          : t(lang, "sync.every24h"),
              }))}
            />
          }
        />

        {(["push", "pull"] as const).map((direction) => (
          <SettingRow
            key={direction}
            title={t(lang, direction === "push" ? "sync.pushHint" : "sync.pullHint")}
            control={
              <SettingActionButton disabled={!cloudReady || isManualSyncing} onClick={() => void onSyncNow?.(direction)}>
                {t(lang, direction === "push" ? "sync.push" : "sync.pull")}
              </SettingActionButton>
            }
          />
        ))}
      </SettingDisclosure>
    </>
  );
}

export function SubscriptionPanel({ lang }: { lang: Language }) {
  const tiers =
    lang === "zh"
      ? [
          {
            name: "Free",
            price: "¥0",
            note: "当前启用",
            items: ["本地任务与项目规划", "核心时间轴与日/周/月视图", "基础导入导出", "官方内置插件预览"],
          },
          {
            name: "Supporter",
            price: "爱发电支持",
            note: "适合支持持续开发",
            items: ["支持者身份入口", "优先体验实验性插件", "更多 AI / 同步额度预留", "公开路线图优先反馈"],
          },
          {
            name: "Pro",
            price: "即将推出",
            note: "开发测试期暂时开放核心权益",
            items: ["多设备云端同步", "Navo AI 对话与记忆", "MCP 远程访问", "高级导入导出与备份"],
          },
        ]
      : [
          {
            name: "Free",
            price: "$0",
            note: "Active now",
            items: ["Local tasks and projects", "Core timeline and calendar views", "Basic import and export", "Official built-in plugin preview"],
          },
          {
            name: "Supporter",
            price: "Donation",
            note: "For supporting ongoing work",
            items: [
              "Supporter entry point",
              "Early experimental plugin access",
              "Reserved AI / sync quota framing",
              "Priority feedback on the roadmap",
            ],
          },
          {
            name: "Pro",
            price: "Coming soon",
            note: "Core benefits are open during dev preview",
            items: ["Multi-device cloud sync", "Navo AI chat and memory", "Remote MCP access", "Advanced import/export and backups"],
          },
        ];
  return (
    <SettingDisclosure title={lang === "zh" ? "当前方案 · Free" : "Current plan · Free"}>
      <small>
        {lang === "zh"
          ? "开发测试期会暂时开放部分 Pro 权益；正式权限以后端开通为准。"
          : "Some Pro-like benefits are open during the dev preview; final access will follow backend entitlement."}
      </small>
      {tiers.map((tier) => (
        <SettingRow key={tier.name} title={tier.name} description={[tier.note, ...tier.items].join(" · ")} control={tier.price} />
      ))}
      <a className="df-donation-link" href={DONATION_URL} target="_blank" rel="noreferrer">
        <span>{lang === "zh" ? "通过爱发电支持 NavoPath" : "Support NavoPath on Afdian"}</span>
        <small>
          {lang === "zh"
            ? "捐赠不会立即改变当前账户权限，但会支持后续服务和插件维护。"
            : "Donation does not immediately change account access, but supports ongoing service and plugin maintenance."}
        </small>
      </a>
    </SettingDisclosure>
  );
}

export function AccountMoreSection({ lang, onShowAbout }: { lang: Language; onShowAbout: () => void }) {
  return (
    <SettingDisclosure title={lang === "zh" ? "关于与隐私" : "About and privacy"}>
      <SettingRow
        title={t(lang, "settings.about")}
        control={<SettingActionButton onClick={onShowAbout}>{formatVersionLabel(APP_VERSION)}</SettingActionButton>}
      />
      <a href={`https://navopath.com/privacy?lang=${lang}`} target="_blank" rel="noopener noreferrer">
        {lang === "zh" ? "隐私政策" : "Privacy Policy"}
      </a>
    </SettingDisclosure>
  );
}
