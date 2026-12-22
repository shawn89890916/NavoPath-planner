import { shareDismissals, noticeHistory } from "./noticeHistory";
import { useEffect, useRef, useState } from "react";
type Notice = { revision: string; zh: string | null; en: string | null; severity: "info" | "warning" | "critical"; endsAt: string | null };
const refreshMs = 5 * 60_000;
export function PlatformAnnouncement({ lang, desktop, owner, history, save }: {
  lang: string; desktop: boolean; owner?: string;
  history?: import("./types").Settings["dismissedAnnouncements"];
  save?: (patch: Partial<import("./types").Settings>) => Promise<void>;
}) {
  const latest = useRef(history);
  latest.current = history;
  const key = "navopath.dismissedAnnouncement." + (owner || (desktop ? "desktop" : "web"));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dismissed, dismiss] = useState(() => { try { return localStorage.getItem(key); } catch { return null; } });
  useEffect(() => {
    const base = import.meta.env.VITE_NAVO_ANNOUNCEMENT_URL || (!desktop ? import.meta.env.VITE_SUPABASE_URL : "");
    const apiKey = import.meta.env.VITE_NAVO_ANNOUNCEMENT_PUBLIC_KEY || (!desktop ? import.meta.env.VITE_SUPABASE_ANON_KEY : "");
    if (base?.replace(/\/+$/, "") !== "https://qbfqiruwgyaxbzdyshdf.supabase.co" || !apiKey || (desktop && !apiKey.startsWith("sb_publishable_"))) return;
    const abort = new AbortController();
    let lastAttempt = 0;
    let expires: ReturnType<typeof setTimeout> | undefined;
    const fetchNotice = async () => {
      if (document.visibilityState === "hidden" || Date.now() - lastAttempt < refreshMs - 1000) return;
      lastAttempt = Date.now();
      try {
        const resp = await fetch(base.replace(/\/+$/, "") + "/rest/v1/rpc/active_navopath_announcement?p_platform=" + (desktop ? "desktop" : "web"), {
          headers: { apikey: apiKey }, signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer",
        });
        if (!resp.ok || abort.signal.aborted) return;
        const value = await resp.json() as Notice | null;
        if (abort.signal.aborted) return;
        clearTimeout(expires);
        const left = value?.endsAt ? Date.parse(value.endsAt) - Date.now() : Infinity;
        if (value && left > 0) {
          const entries = latest.current || [];
          const shared = await noticeHistory(owner,entries).catch(()=>entries);
          if (abort.signal.aborted) return;
          if (shared.some(entry=>entry.revision===value.revision)) {
            setNotice(null);
            return;
          }
        }
        setNotice(left <= 0 ? null : value);
        if (left > 0 && left <= 2_147_483_647) expires = setTimeout(() => setNotice(null), left);
      } catch { /* Keep the last valid result, and let its expiration remove it. */ }
    };
    void fetchNotice();
    const timer = setInterval(fetchNotice, refreshMs);
    document.addEventListener("visibilitychange", fetchNotice);
    return () => { abort.abort(); clearInterval(timer); clearTimeout(expires); document.removeEventListener("visibilitychange", fetchNotice); };
  }, [desktop,owner]);
  const [expanded, setExpanded] = useState(false);
  const message = notice && (lang === "zh" ? notice.zh || notice.en : notice.en || notice.zh);
  if (!notice || !message || notice.revision === dismissed || history?.some(item => item.revision === notice.revision)) return null;
  return <aside className="df-platform-announcement" data-severity={notice.severity} role="status">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3 9h5l12-5v16L8 15H3zM8 9v6l2 6H6l-2-6"/></svg>
    <span tabIndex={0} role="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpanded(!expanded); } }}>{message}</span>
    <button type="button" aria-label={lang === "zh" ? "关闭公告" : "Dismiss announcement"} onClick={() => {
      dismiss(notice.revision);
      const {revision,zh,en} = notice;
      void shareDismissals(owner,[{revision,zh,en}]).catch(()=>{});
      void save?.({ dismissedAnnouncements: [{revision,zh,en}, ...(history || [])] });
      try { localStorage.setItem(key, notice.revision); } catch { /* Dismiss until the tab closes. */ }
    }}>×</button>
  </aside>;
}