import { useEffect, useState, type FocusEvent, type KeyboardEvent } from "react";
import type { DesktopUpdateState, Language } from "../types";
import { formatVersionLabel } from "../versionLabel";
import { UiArrowRightIcon, UiCloseIcon } from "./UiIcons";
import "./DesktopUpdateAction.css";

export default function DesktopUpdateAction({ lang }: { lang: Language }) {
  const api = typeof window !== "undefined" ? window.desktopApi : undefined;
  const [state, setState] = useState<DesktopUpdateState | null>(null);
  const [installing, setInstalling] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!api?.getUpdateState || !api?.onUpdateState) return;
    let active = true;
    void api.getUpdateState().then((next) => {
      if (active) setState(next);
    }).catch(() => {});
    const unsubscribe = api.onUpdateState((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [api]);

  useEffect(() => {
    if (state?.status === "error" || state?.status === "idle" || state?.status === "current") {
      setInstalling(false);
    }
  }, [state?.status]);

  const isDownloaded = state?.status === "downloaded";
  const isDownloading = state?.status === "downloading";
  const isAvailable = state?.status === "available" && !state.manualDownload;
  const isManualAvailable = state?.status === "available" && Boolean(state.manualDownload);
  const readyKey = state?.availableVersion || "__ready__";
  if (!api?.installUpdate || (!isDownloaded && !isDownloading && !isAvailable && !isManualAvailable) || (!isDownloading && dismissedVersion === readyKey)) {
    return null;
  }

  const zh = lang === "zh";
  const versionLabel = state.availableVersion ? formatVersionLabel(state.availableVersion) : "";
  const label = isManualAvailable
    ? (zh ? "下载更新" : "Download update")
    : isDownloading
      ? (zh ? `正在更新 ${state.progress}%` : `Updating ${state.progress}%`)
      : (zh ? "更新并重启" : "Update & restart");
  const description = isManualAvailable
    ? (zh
      ? `${versionLabel ? `${versionLabel} ` : ""}已发布，点击下载 macOS 安装包（.dmg）并拖入“应用程序”覆盖更新`
      : `${versionLabel ? `${versionLabel} ` : ""}is available. Click to download the macOS installer (.dmg) and drag it into Applications to replace.`)
    : isDownloading
      ? (zh
        ? `正在下载${versionLabel ? ` ${versionLabel}` : "更新"}（${state.progress}%），完成后将自动重启`
        : `Downloading${versionLabel ? ` ${versionLabel}` : " update"} (${state.progress}%). Will restart automatically when finished.`)
      : (zh
        ? `${versionLabel ? `${versionLabel} ` : ""}已检测到更新，点击下载并重启更新`
        : `${versionLabel ? `${versionLabel} ` : ""}is available. Click to download and restart to update`);
  const showManualGuide = isManualAvailable && (hovered || focused);

  async function handleClick() {
    if (installing || isDownloading || !api?.installUpdate) return;
    setInstalling(true);
    try {
      const ok = await api.installUpdate();
      if (isManualAvailable || !ok) setInstalling(false);
    } catch {
      setInstalling(false);
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocused(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && (hovered || focused)) {
      event.stopPropagation();
      setHovered(false);
      setFocused(false);
    }
  }

  return (
    <div
      className="df-desktop-update-wrap"
      data-desktop-update-wrap="true"
      data-manual-guide-open={showManualGuide ? "true" : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className="df-desktop-update-action"
        data-desktop-update-action="true"
        disabled={installing || isDownloading}
        aria-label={description}
        data-tooltip={!isManualAvailable && versionLabel
          ? isDownloading
            ? (zh ? `正在下载 ${versionLabel}，完成后自动重启` : `Downloading ${versionLabel}, restarting automatically`)
            : (zh ? `发现新版本 · ${versionLabel}` : `Update available · ${versionLabel}`)
          : undefined}
        onClick={() => { void handleClick(); }}
      >
        <span>{label}</span>
        <UiArrowRightIcon size={14} strokeWidth={2} />
      </button>
      {!isDownloading && (
        <button
          type="button"
          className="df-desktop-update-close"
          data-desktop-update-close="true"
          aria-label={zh ? "关闭更新提示" : "Dismiss update prompt"}
          data-tooltip={zh ? "关闭" : "Dismiss"}
          onClick={() => {
            setHovered(false);
            setFocused(false);
            setDismissedVersion(readyKey);
          }}
        >
          <UiCloseIcon size={10} strokeWidth={2.4} />
        </button>
      )}
      {showManualGuide && (
        <div
          className="df-desktop-update-popover"
          role="region"
          aria-label={zh ? "macOS 更新说明" : "How to update on macOS"}
        >
          <div className="df-desktop-update-popover-head">
            <strong>{zh ? "macOS 更新方式" : "How to update on macOS"}</strong>
            {versionLabel && <span>{versionLabel}</span>}
          </div>
          <ol className="df-desktop-update-popover-steps">
            {zh ? (
              <>
                <li>点击「下载更新」，在浏览器下载新版 .dmg 安装包。</li>
                <li>打开安装包，将 NavoPath 拖入「应用程序」并选择「替换」。</li>
                <li>重新打开应用；若系统拦截，前往「系统设置 → 隐私与安全性」点击「仍要打开」。</li>
              </>
            ) : (
              <>
                <li>Click “Download update” to download the new .dmg installer in your browser.</li>
                <li>Open the .dmg, drag NavoPath into Applications, and choose Replace.</li>
                <li>Reopen NavoPath; if macOS blocks launch, open System Settings → Privacy &amp; Security and click Open Anyway.</li>
              </>
            )}
          </ol>
        </div>
      )}
    </div>
  );
}
