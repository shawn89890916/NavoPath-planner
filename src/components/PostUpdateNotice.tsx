import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { DESKTOP_RELEASES_URL } from "../downloads";
import type { SettingsTarget } from "../settingsNavigationCore";
import type { Language } from "../types";
import { formatVersionLabel } from "../versionLabel";
import { UiCheckIcon, UiChevronDownIcon, UiCloseIcon } from "./UiIcons";
import { UpdateHighlightList } from "./UpdateHighlightList";
import "./PostUpdateNotice.css";

export const POST_UPDATE_DISMISS_MS = 6000;
export const POST_UPDATE_CLOSE_MS = 180;

type Notice = { version: string; highlights: { zh: string[]; en: string[] } };
type PostUpdateBridge = { takePostUpdateNotice?: () => Promise<Notice | null> };

export default function PostUpdateNotice({
  lang,
  compactLayout = false,
  onNavigate,
}: {
  lang: Language;
  compactLayout?: boolean;
  onNavigate: (target: SettingsTarget) => void;
}) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [closing, setClosing] = useState(false);
  const [cycle, setCycle] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const wasPausedRef = useRef(false);

  useEffect(() => {
    let active = true;
    let pending = false;
    let shown = false;
    const check = async () => {
      if (shown || pending || (typeof document !== "undefined" && document.hidden)) return;
      pending = true;
      try {
        const next = await (window.desktopApi as PostUpdateBridge | undefined)?.takePostUpdateNotice?.();
        if (active && next) {
          shown = true;
          setNotice(next);
          setHovered(false);
          setFocused(false);
          setPinned(false);
          setClosing(false);
          setCycle((current) => current + 1);
        }
      } catch {
        // A release note should never prevent the workspace from opening.
      } finally {
        pending = false;
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", check);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", check);
    }
    void check();
    return () => {
      active = false;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", check);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", check);
      }
    };
  }, []);

  const paused = hovered || focused || pinned;
  const expanded = paused;

  useEffect(() => {
    if (paused && closing) {
      setClosing(false);
    }
    if (wasPausedRef.current && !paused && notice) {
      setCycle((current) => current + 1);
    }
    wasPausedRef.current = paused;
  }, [paused, closing, notice]);

  useEffect(() => {
    if (!notice || paused) return;
    const timer = window.setTimeout(() => {
      if (closing) setNotice(null);
      else setClosing(true);
    }, closing ? POST_UPDATE_CLOSE_MS : POST_UPDATE_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice, paused, closing, cycle]);

  useEffect(() => {
    if (!expanded || typeof document === "undefined") return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!bannerRef.current?.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) {
        setHovered(false);
        setFocused(false);
        setPinned(false);
      }
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") dismissNow();
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [expanded]);

  if (!notice) return null;

  const zh = lang === "zh";
  const versionLabel = formatVersionLabel(notice.version);
  const title = zh ? "更新完成" : "Update complete";
  const points = notice.highlights[zh ? "zh" : "en"];
  const headerRight = !compactLayout && typeof document !== "undefined"
    ? document.querySelector(".df-header-right, [data-navo-toolbar-item='builtin:update-cta'], [data-navo-region='toolbar'] .df-toolbar-flow")
    : null;

  function dismissNow() {
    setHovered(false);
    setFocused(false);
    setPinned(false);
    setClosing(false);
    setNotice(null);
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !panelRef.current?.contains(event.relatedTarget as Node | null)) {
      setFocused(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab" && expanded && !event.shiftKey && bannerRef.current?.contains(event.target as Node)) {
      event.preventDefault();
      panelRef.current?.querySelector("button")?.focus();
    }
    if (event.key === "Escape") {
      event.stopPropagation();
      dismissNow();
    }
  }

  const banner = (
    <div
      ref={bannerRef}
      className={`df-post-update-banner${headerRight ? "" : " df-post-update-banner--floating"}${closing ? " is-closing" : ""}`}
      role="region"
      aria-label={title}
      data-post-update-banner="true"
      data-expanded={expanded ? "true" : undefined}
      data-closing={closing ? "true" : undefined}
      onMouseEnter={() => {
        setHovered(true);
        setClosing(false);
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        setFocused(true);
        setClosing(false);
      }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className="df-post-update-trigger"
        aria-expanded={expanded}
        aria-label={zh ? `已更新至 ${versionLabel}，悬停查看更新详情` : `Updated to ${versionLabel}. Hover for details`}
        onClick={() => setPinned((current) => !current)}
      >
        <span className="df-post-update-badge" aria-hidden="true">
          <UiCheckIcon size={13} strokeWidth={2.4} />
        </span>
        <span className="df-post-update-label">
          {zh ? `已更新至 ${versionLabel}` : `Updated to ${versionLabel}`}
        </span>
        <span className="df-post-update-chevron" aria-hidden="true">
          <UiChevronDownIcon size={13} strokeWidth={2} />
        </span>
        <span className="df-post-update-progress" aria-hidden="true">
          <span
            key={cycle}
            className="df-post-update-progress-fill"
            data-paused={paused ? "true" : undefined}
            style={{ "--post-update-dismiss-ms": `${POST_UPDATE_DISMISS_MS}ms` } as CSSProperties}
          />
        </span>
      </button>
      {expanded && createPortal(
        <div ref={panelRef} className="df-post-update-popover df-update-highlights" role="dialog" aria-label={title}
          style={{ right: Math.max(12, Math.min(window.innerWidth - 352, window.innerWidth - (bannerRef.current?.getBoundingClientRect().right ?? window.innerWidth))) }}>
          <div className="df-post-update-popover-head">
            <div>
              <strong>{title}</strong>
              <span>{versionLabel}</span>
            </div>
            <button
              type="button"
              className="df-post-update-close"
              aria-label={zh ? "关闭更新提示" : "Dismiss update notice"}
              data-tooltip={zh ? "关闭" : "Dismiss"}
              onClick={dismissNow}
            >
              <UiCloseIcon size={13} strokeWidth={2.1} />
            </button>
          </div>
          {points.length > 0 && (
            <UpdateHighlightList
              lang={lang}
              points={points}
              onNavigate={(target) => {
                dismissNow();
                onNavigate(target);
              }}
            />
          )}
          <div className="df-post-update-popover-foot">
            <a
              className="df-post-update-notes-link"
              href={DESKTOP_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              onClick={dismissNow}
            >
              {zh ? "查看发布说明" : "View release notes"}
            </a>
          </div>
        </div>, document.body
      )}
    </div>
  );

  return headerRight ? createPortal(banner, headerRight) : banner;
}
