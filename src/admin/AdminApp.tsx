import { lazy, Suspense, useEffect, useState } from "react";
import { Button, IconButton } from "../components/UiPrimitives";
import { UiMetricsIcon, UiCircleUserRoundIcon, UiPuzzleIcon, UiWorkflowIcon, UiSettingsIcon,
  UiCableIcon, UiRefreshIcon, UiMoonIcon, UiSunIcon } from "../components/UiIcons";
import { AdminAuthGate, Brand } from "./AdminAuthGate";
import { initialLanguage, messages } from "./i18n";
import type { AdminTab } from "./types";
import { OverviewView } from "./views/OverviewView";
import { UsersQuotaView } from "./views/UsersQuotaView";

const sections = {
  extensions: lazy(() => import("./views/ExtensionsView")),
  diagnostics: lazy(() => import("./views/DiagnosticsView")),
  operations: lazy(() => import("./views/OperationsView")),
  devtools: lazy(() => import("./views/DevToolsView")),
};
const icons = {
  overview: UiMetricsIcon, users: UiCircleUserRoundIcon, extensions: UiPuzzleIcon,
  diagnostics: UiWorkflowIcon, operations: UiSettingsIcon, devtools: UiCableIcon,
};
const tabs = Object.keys(icons) as AdminTab[];
function currentTab() {
  return tabs.find(tab => location.pathname.replace(/\/$/, "") === "/" + tab) ?? "overview";
}
export function AdminApp() {
  const [lang, setLang] = useState(initialLanguage);
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const [tab, setTab] = useState(currentTab);
  const [revision, setRevision] = useState(0);
  const t = messages[lang];
  const Section = tab === "overview" || tab === "users" ? null : sections[tab];
  useEffect(() => {
    const change = () => setTab(currentTab());
    window.addEventListener("popstate", change);
    return () => window.removeEventListener("popstate", change);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = "NavoPath Admin · " + (lang === "zh" ? "开发者后台" : "Developer console");
  }, [lang]);
  function navigate(next: AdminTab, queue = false) {
    if (next === tab) return;
    history.pushState(null, "", "/" + next + (queue ? "?view=submissions" : ""));
    setTab(next);
    window.scrollTo(0, 0);
  }
  const tools = <>
    <Button variant="ghost" onClick={() => {
      const next = lang === "zh" ? "en" : "zh";
      localStorage.setItem("navopath-admin-lang", next);
      setLang(next);
    }}>{lang === "zh" ? "EN" : "中文"}</Button>
    <IconButton label={dark ? t.light : t.dark} icon={dark ? <UiSunIcon /> : <UiMoonIcon />} onClick={() => {
      const theme = dark ? "light" : "dark";
      document.documentElement.dataset.theme = theme;
      document.documentElement.style.colorScheme = theme;
      localStorage.setItem("navopath-admin-theme", theme);
      setDark(!dark);
    }} />
  </>;
  return <AdminAuthGate t={t} tools={tools}>{(session, logout) =>
    <div className="workspace" key={session.actor.userId}>
      <aside>
        <Brand />
        <nav>{tabs.map(id => {
          const Icon = icons[id];
          return <Button variant="ghost" key={id} aria-current={id === tab ? "page" : undefined}
            onClick={() => navigate(id)}><Icon size={18} />{t[id]}</Button>;
        })}</nav>
        <select aria-label={t.sections} value={tab} onChange={event => navigate(event.target.value as AdminTab)}>
          {tabs.map(id => <option key={id} value={id}>{t[id]}</option>)}
        </select>
      </aside>
      <main><p role="status">Workspace event retries and sync bridge diagnostics are not enabled. 工作区事件重试和同步桥诊断暂未启用</p>
        <header className="topbar">
          <h1>{t[tab]}</h1>
          <div className="tools">
            <IconButton label={t.refresh} icon={<UiRefreshIcon />} onClick={() => setRevision(n => n + 1)} />
            {tools}
          </div>
          <div className="identity"><span>{session.actor.email || session.actor.userId}</span><small>{session.actor.role}</small>
            <Button variant="text" onClick={logout}>{t.logout}</Button>
          </div>
        </header>
        {tab === "overview" ? <OverviewView t={t} revision={revision} navigate={navigate} /> :
          tab === "users" ? <UsersQuotaView t={t} revision={revision} actor={session.actor} /> :
          Section && <Suspense fallback={<p role="status">{t.loading}</p>}>
            <Section t={t} session={session} revision={revision} openQueue={() => navigate("extensions", true)} />
          </Suspense>}
      </main>
    </div>}
  </AdminAuthGate>;
}
