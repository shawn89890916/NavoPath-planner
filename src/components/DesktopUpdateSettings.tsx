import { UpdateHighlightList } from "./UpdateHighlightList";
import type { SettingsTarget } from "../settingsNavigationCore";
import { readAutoLaunchState, toggleAutoLaunchState } from "../desktopAutoLaunch";
import { anchorPlacement, observeAnchor, viewportBounds } from "../motion/anchor";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DesktopUpdateState, Language, Settings } from "../types";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASES_PAGE_URL, DESKTOP_RELEASES_URL, isMacBrowser } from "../downloads";
import { formatVersionLabel } from "../versionLabel";
import { SettingActionButton, SettingNotice, SettingRow, SettingToggle } from "./SettingsControls";
import { UiExternalLinkIcon, UiInfoIcon } from "./UiIcons";

function UpdateNotesInfo({
  lang,
  highlights,
  currentHighlights,
  onNavigate,
}: {
  lang: Language;
  highlights?: string[];
  currentHighlights?: string[];
  onNavigate?: (target: SettingsTarget) => void;
}) {
  const id = useId();
  const owner = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pinned = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const label = lang === "zh" ? "更新说明" : "Update notes";

  function cancelClose() {
    window.clearTimeout(closeTimer.current);
  }
  function hide() {
    cancelClose();
    pinned.current = false;
    setOpen(false);
  }
  function show() {
    cancelClose();
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!owner.current?.contains(e.target as Node)) hide();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        hide();
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      cancelClose();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !tip.current || !button.current) return;
    const el = tip.current;
    const trigger = button.current;
    el.showPopover?.();
    const stop = observeAnchor([el, trigger], () => {
      const point = anchorPlacement(trigger.getBoundingClientRect(), viewportBounds(), el.offsetWidth, el.offsetHeight, 6);
      el.style.left = point.left + "px";
      el.style.top = point.top + "px";
    });
    return () => {
      stop();
      el.hidePopover?.();
    };
  }, [open]);

  return (
    <span
      ref={owner}
      className="df-update-info"
      onPointerEnter={(e) => { if (e.pointerType !== "touch") show(); }}
      onPointerLeave={() => {
        if (!pinned.current && !button.current?.matches(":focus-visible")) {
          closeTimer.current = window.setTimeout(hide, 140);
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hide();
      }}
    >
      <button
        type="button"
        ref={button}
        className="ui-icon-button ui-icon-button--borderless df-update-info-trigger"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) show(); }}
        onClick={() => {
          if (pinned.current) hide();
          else { pinned.current = true; show(); }
        }}
      >
        <UiInfoIcon size={16} />
      </button>
      {open && (
        <div
          ref={tip}
          popover="manual"
          id={id}
          role="dialog"
          aria-label={label}
          className="df-update-info-popover ui-popover"
          onPointerEnter={cancelClose}
        >
          {[highlights, currentHighlights].map((points, index) => points?.length ? (
            <div key={index} className="df-update-highlights">
              <strong>{index ? (lang === "zh" ? "当前版本亮点" : "Highlights in this version") : (lang === "zh" ? "本次更新" : "What's new")}</strong>
              <UpdateHighlightList
                lang={lang}
                points={points}
                onNavigate={index && onNavigate ? (target) => { hide(); onNavigate(target); } : undefined}
              />
            </div>
          ) : null)}
        </div>
      )}
    </span>
  );
}

export function DesktopUpdateControl({ lang, onNavigate }: { lang: Language; onNavigate?: (target: SettingsTarget) => void }) {
  const api = window.desktopApi;
  const [state, setState] = useState<DesktopUpdateState | null>(null);
  const updaterAvailable = Boolean(api);

  useEffect(() => {
    if (!updaterAvailable || !api) return;
    void api.getUpdateState().then(setState);
    return api.onUpdateState(setState);
  }, [api, updaterAvailable]);

  if (!updaterAvailable) {
    const mac = isMacBrowser();
    return <a className="df-download-link" href={mac ? DESKTOP_RELEASES_PAGE_URL : DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">{mac ? (lang === "zh" ? "下载 macOS 客户端（Apple 芯片 / Intel）" : "Download NavoPath for macOS") : (lang === "zh" ? "一键下载最新版 Windows 应用" : "Download the latest Windows app")}<span aria-hidden="true">↓</span></a>;
  }

  const statusText = (() => {
    if (!state) return lang === "zh" ? "正在读取版本…" : "Reading version…";
    if (state.status === "checking") return lang === "zh" ? "正在检查更新…" : "Checking for updates…";
    if (state.status === "available") {
      if (state.manualDownload) return lang === "zh" ? `发现 ${formatVersionLabel(state.availableVersion || "")}，macOS 需下载安装包覆盖更新` : `${formatVersionLabel(state.availableVersion || "")} available. macOS requires downloading the installer to replace the app.`;
      return lang === "zh" ? `发现 ${formatVersionLabel(state.availableVersion || "")}，点击更新并重启` : `${formatVersionLabel(state.availableVersion || "")} available. Click Update & restart to install.`;
    }
    if (state.status === "downloading") return lang === "zh" ? `正在下载更新 ${state.progress}%，完成后将自动重启…` : `Downloading update ${state.progress}%, restarting automatically…`;
    if (state.status === "downloaded") return lang === "zh" ? `${formatVersionLabel(state.availableVersion || "")} 已下载就绪，点击更新并重启` : `${formatVersionLabel(state.availableVersion || "")} downloaded and ready. Click Update & restart.`;
    if (state.status === "current") return lang === "zh" ? "当前已是最新版" : "You're up to date";
    if (state.status === "error") return lang === "zh" ? "暂时无法更新。请重试，或从官方页面下载安装包。" : "Could not update. Try again or download from the official releases page.";
    return "";
  })();
  const highlights = state && ["available", "downloading", "downloaded"].includes(state.status) ? state.highlights?.[lang === "zh" ? "zh" : "en"] : undefined;
  const currentHighlights = state?.currentHighlights?.[lang === "zh" ? "zh" : "en"];
  const hasUpdateNotes = Boolean(highlights?.length || currentHighlights?.length);
  const releaseNotesLabel = lang === "zh" ? "查看发布说明" : "View release notes";
  const busy = !state || state.status === "checking" || state.status === "downloading";
  const canInstall = state?.status === "available" || state?.status === "downloaded";
  const actionLabel = state?.status === "available" && state.manualDownload
    ? (lang === "zh" ? "下载安装包" : "Download update")
    : state?.status === "available" || state?.status === "downloaded"
      ? (lang === "zh" ? "更新并重启" : "Update & restart")
      : state?.status === "downloading"
        ? (lang === "zh" ? `正在更新 ${state.progress}%` : `Updating ${state.progress}%`)
        : state?.status === "error"
          ? (lang === "zh" ? "重试检查" : "Try again")
          : (lang === "zh" ? "立即检查更新" : "Check for updates");

  return <section className="df-update-card" aria-label={lang === "zh" ? "桌面应用更新" : "Desktop app updates"}>
    <div>
      <div className="df-update-version-row">
        {state?.currentVersion && <strong>{lang === "zh" ? "当前版本" : "Current version"} {formatVersionLabel(state.currentVersion)}</strong>}
        {hasUpdateNotes && (
          <UpdateNotesInfo
            lang={lang}
            highlights={highlights}
            currentHighlights={currentHighlights}
            onNavigate={onNavigate}
          />
        )}
        <a
          className="ui-icon-button ui-icon-button--borderless df-update-release-link"
          href={DESKTOP_RELEASES_URL}
          target="_blank"
          rel="noreferrer"
          aria-label={releaseNotesLabel}
          data-tooltip={releaseNotesLabel}
        >
          <UiExternalLinkIcon size={15} />
        </a>
      </div>
      {statusText && <small role={state?.status === "error" ? "alert" : "status"} data-status={state?.status}>{statusText}</small>}
    </div>
    <SettingActionButton tone="primary" disabled={busy} onClick={() => canInstall ? void api?.installUpdate() : void api?.checkForUpdates().then(setState).catch(() => setState(current => current ? { ...current, status: "error" } : { status: "error", currentVersion: "", availableVersion: "", progress: 0, message: "" }))}>{actionLabel}</SettingActionButton>
    {state?.status === "downloading" && <progress max="100" value={state.progress} />}
    {state?.manualDownload && (
      <p className="df-update-mac-guide">
        {lang === "zh"
          ? "macOS 更新方式：下载新版 .dmg 安装包后，将 NavoPath 拖入「应用程序」覆盖原应用并重新打开；如遇系统安全提示，请在「系统设置 → 隐私与安全性」中选择「仍要打开」。"
          : "How to update on macOS: download the new .dmg installer, drag NavoPath into Applications to replace the app, then reopen it. If macOS blocks launch, choose Open Anyway in System Settings → Privacy & Security."}
      </p>
    )}
    {state?.status === "error" && <a href={DESKTOP_RELEASES_PAGE_URL} target="_blank" rel="noreferrer">{lang === "zh" ? "前往官方下载页" : "Open official downloads"}</a>}
  </section>;
}

export function AutomaticUpdatePreference({ lang }: { lang: Language }) {
  const api = window.desktopApi;
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const failure = lang === "zh" ? "无法更改更新偏好，请重试。" : "Could not change update preferences. Try again.";
  useEffect(() => {
    let active = true;
    void api?.getAutomaticUpdateChecks?.().then(value => { if (active) setEnabled(value); })
      .catch(() => { if (active) setError(lang === "zh" ? "无法读取更新偏好。" : "Could not read update preferences."); });
    return () => { active = false; };
  }, [api, lang]);
  if (!api?.getAutomaticUpdateChecks || !api.setAutomaticUpdateChecks) return null;
  const label = lang === "zh" ? "自动检查更新" : "Automatically check for updates";
  return <SettingRow title={label} controlLayout="inline" description={error || undefined}
    control={<SettingToggle checked={enabled === true} disabled={enabled === null || saving} ariaLabel={label} onChange={next => {
      setSaving(true);
      setError("");
      void api.setAutomaticUpdateChecks!(next).then(setEnabled).catch(() => setError(failure)).finally(() => setSaving(false));
    }} />} />;
}

export function BetaUpdatePreference({ lang, onSave }: { lang: Language; onSave: (patch: Partial<Settings>) => void }) {
  const api = window.desktopApi;
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (api?.getAcceptBetaUpdates) void api.getAcceptBetaUpdates().then(setEnabled).catch(() => setError(lang === "zh" ? "无法读取更新偏好，请重试。" : "Could not read update preferences. Try again.")); }, [api, lang]);
  if (!api?.setAcceptBetaUpdates) return null;
  return <SettingRow anchor="beta-updates" title={lang === "zh" ? "接受 Beta 更新" : "Accept Beta updates"} description={error || undefined} controlLayout="inline" control={<SettingToggle checked={enabled} disabled={saving} ariaLabel={lang === "zh" ? "接受 Beta 更新" : "Accept Beta updates"} onChange={(next) => { setSaving(true); setError(""); void api.setAcceptBetaUpdates!(next).then(value => { setEnabled(value); onSave({ acceptBetaUpdates: value }); }).catch(() => setError(lang === "zh" ? "更新偏好保存失败，请重试。" : "Could not save update preferences. Try again.")).finally(() => setSaving(false)); }} />} />;
}


export function AutoLaunchToggle({ lang }: { lang: Language }) {
  const api = window.desktopApi;
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!api) { setLoading(false); return; }
    let active = true;
    void readAutoLaunchState(api, false).then((next) => {
      if (!active) return;
      setEnabled(next);
      setLoading(false);
    });
    return () => { active = false; };
  }, [api]);

  if (!api) return null;

  const toggleAutoLaunch = async () => {
    setLoading(true);
    setFailed(false);
    const next = await toggleAutoLaunchState(api, enabled);
    setEnabled(next);
    setFailed(next === enabled);
    setLoading(false);
  };

  return <>
    <SettingNotice error={failed ? (lang === "zh" ? "未能更改开机自启动，请重试。" : "Could not change launch at startup. Try again.") : undefined} />
    <SettingRow anchor="auto-launch" title={lang === "zh" ? "开机自启动" : "Launch at startup"}
      controlLayout="inline"
      control={<SettingToggle checked={enabled} disabled={loading} ariaLabel={lang === "zh" ? "开机自启动" : "Launch at startup"} onChange={() => { void toggleAutoLaunch(); }} />} />
  </>;
}
