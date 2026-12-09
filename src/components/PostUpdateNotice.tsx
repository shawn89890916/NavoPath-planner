import { useEffect, useState } from "react";
import type { SettingsTarget } from "../settingsNavigationCore";
import type { Language } from "../types";
import { formatVersionLabel } from "../versionLabel";
import { UpdateHighlightList } from "./UpdateHighlightList";
import { Button, Modal } from "./UiPrimitives";
import "./PostUpdateNotice.css";

type Notice = { version: string; highlights: { zh: string[]; en: string[] } };
type PostUpdateBridge = { takePostUpdateNotice?: () => Promise<Notice | null> };

export default function PostUpdateNotice({ lang, onNavigate }: { lang: Language; onNavigate: (target: SettingsTarget) => void }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    let active = true;
    let pending = false;
    let shown = false;
    const check = async () => {
      if (shown || pending || document.hidden) return;
      pending = true;
      try {
        const next = await (window.desktopApi as PostUpdateBridge | undefined)?.takePostUpdateNotice?.();
        if (active && next) { shown = true; setNotice(next); }
      } catch {
        // A release note should never prevent the workspace from opening.
      } finally {
        pending = false;
      }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    void check();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (!notice) return null;
  const zh = lang === "zh";
  const close = () => setNotice(null);
  const title = zh ? "更新完成" : "Update complete";
  return <Modal className="df-post-update-notice df-update-highlights" labelledBy="navo-post-update-title"
    portalContainer={document.querySelector(".df-app")} onClose={close}
    onKeyDown={event => {
      if (event.key === "Escape") { event.stopPropagation(); close(); }
    }}>
    <h2 id="navo-post-update-title">{title}</h2>
    <p>{formatVersionLabel(notice.version)}</p>
    <UpdateHighlightList lang={lang} points={notice.highlights[zh ? "zh" : "en"]} onNavigate={target => { close(); onNavigate(target); }} />
    <footer><Button variant="primary" onClick={close}>{zh ? "知道了" : "Done"}</Button></footer>
  </Modal>;
}
