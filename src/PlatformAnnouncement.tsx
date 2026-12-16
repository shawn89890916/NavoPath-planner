import { useEffect, useState } from "react";
type Notice = { revision: string; zh: string | null; en: string | null; severity: "info" | "warning" | "critical"; endsAt: string | null };
const refreshMs = 5 * 60_000;
export function PlatformAnnouncement({ lang, desktop }: { lang: string; desktop: boolean }) {
  const key = "navopath.dismissedAnnouncement." + (desktop ? "desktop" : "web");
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
        setNotice(left <= 0 ? null : value);
        if (left > 0 && left <= 2_147_483_647) expires = setTimeout(() => setNotice(null), left);
      } catch { /* Keep the last valid result, and let its expiration remove it. */ }
    };
    void fetchNotice();
    const timer = setInterval(fetchNotice, refreshMs);
    document.addEventListener("visibilitychange", fetchNotice);
    return () => { abort.abort(); clearInterval(timer); clearTimeout(expires); document.removeEventListener("visibilitychange", fetchNotice); };
  }, [desktop]);
  const message = notice && (lang === "zh" ? notice.zh || notice.en : notice.en || notice.zh);
  if (!notice || !message || notice.revision === dismissed) return null;
  return <aside className="df-platform-announcement" data-severity={notice.severity} role="status">
    <span>{message}</span>
    <button type="button" aria-label={lang === "zh" ? "关闭公告" : "Dismiss announcement"} onClick={() => {
      dismiss(notice.revision);
      try { localStorage.setItem(key, notice.revision); } catch { /* Dismiss until the tab closes. */ }
    }}>×</button>
  </aside>;
}