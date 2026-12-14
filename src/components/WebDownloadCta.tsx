import { useState } from "react";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASES_PAGE_URL, isMacBrowser } from "../downloads";
import type { Language } from "../types";
import { UiCloseIcon, UiDownloadIcon } from "./UiIcons";
import "./WebDownloadCta.css";

export const WEB_DOWNLOAD_CTA_DISMISSED_KEY = "navopath-web-download-cta-dismissed";

export function isWebDesktopBrowser(): boolean {
  if (typeof window === "undefined") return false;
  if ((window as { desktopApi?: unknown }).desktopApi) return false;
  if (typeof location !== "undefined" && /^(capacitor|ionic):/i.test(location.protocol)) return false;
  if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return false;
  return true;
}

function readDismissedState(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(WEB_DOWNLOAD_CTA_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function WebDownloadCta({ lang }: { lang: Language }) {
  const [dismissed, setDismissed] = useState(readDismissedState);

  if (!isWebDesktopBrowser() || dismissed) return null;

  const mac = isMacBrowser();
  const href = mac ? DESKTOP_RELEASES_PAGE_URL : DESKTOP_DOWNLOAD_URL;
  const label = lang === "zh" ? "下载桌面端" : "Download";
  const tooltip = mac
    ? lang === "zh" ? "下载 macOS 客户端" : "Download NavoPath for macOS"
    : lang === "zh" ? "下载桌面客户端" : "Download NavoPath desktop app";

  function handleDismiss() {
    setDismissed(true);
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(WEB_DOWNLOAD_CTA_DISMISSED_KEY, "1");
      }
    } catch {
      // Ignore storage errors; component state still hides it for this session.
    }
  }

  return (
    <div className="df-web-download-cta" data-web-download-cta="true">
      <a
        className="df-web-download-cta-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={tooltip}
        aria-label={tooltip}
      >
        <UiDownloadIcon size={14} strokeWidth={2} />
        <span>{label}</span>
      </a>
      <button
        type="button"
        className="df-web-download-cta-close"
        aria-label={lang === "zh" ? "关闭下载提示" : "Dismiss download button"}
        title={lang === "zh" ? "关闭" : "Dismiss"}
        onClick={handleDismiss}
      >
        <UiCloseIcon size={10} strokeWidth={2.4} />
      </button>
    </div>
  );
}
