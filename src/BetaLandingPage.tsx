import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ProductMenu, SiteLanguageSwitch } from "./components/ProductMenu";
import { ProductIcon } from "./ProductIcon";
import LandingPortals from "./LandingPortals";
import LandingPortalPanel from "./LandingPortalPanel";
import { useLandingCover } from "./useLandingCover";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASES_URL } from "./downloads";
import ProductDemoFrame from "./ProductDemoFrame";
import { featureHref, principleHref, siteHref, siteLanguage } from "./productSite";
import type { Language } from "./types";
import meta from "./betaHomeMeta.json";
import "./landing.css";
import "./beta-landing.css";

const BetaPluginMarket = lazy(() => import("./BetaPluginMarket"));

const github = "https://github.com/shawn89890916/NavoPath-planner";

const copy = {
  zh: {
    workspace: "工作区", market: "插件市场", principles: "设计原理", web: "打开网页版",
    title: "挑任务、排时间、临时改，都在同一页",
    intro: "左边是待安排的任务，右边是今天的时间轴。",
    downloadNow: "现在下载", reset: "重置试玩",
    marketTitle: "需要什么，就加什么",
    marketBody: "日常排程用默认工作区。想导入课表、快速记下想法，再到插件市场添加。",
    dock: "Windows 停靠",
    download: "下载 Windows 客户端",
    changelog: "更新日志", privacy: "隐私政策", issues: "问题反馈", sitemap: "页脚导航",
  },
  en: {
    workspace: "Workspace", market: "Plugin Market", principles: "Design Notes", web: "Open web app",
    title: "Pick tasks, block time, and shift plans—all on one page.",
    intro: "Tasks on the left, today’s timeline on the right.",
    downloadNow: "Download now", reset: "Reset demo",
    marketTitle: "Add what you need",
    marketBody: "Use the default workspace to plan your day. Add plugins when you want to bring in your class timetable or capture ideas on the fly.",
    dock: "Windows Dock",
    download: "Download for Windows",
    changelog: "Changelog", privacy: "Privacy Policy", issues: "Report an issue", sitemap: "Footer navigation",
  },
} as const;

export default function BetaLandingPage() {
  const { coverStyle, portalExit, entrance } = useLandingCover({ fadeWithPortals: true });
  const [lang, setLang] = useState(() => siteLanguage(location.search, navigator.language));
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openPortal, setOpenPortal] = useState<{ href: string; opener: HTMLAnchorElement } | null>(null);
  const closePortal = useCallback(() => setOpenPortal(null), []);
  const c = copy[lang];
  const marketPage = featureHref("plugins", lang);
  const notesPage = principleHref("index", lang);

  useEffect(() => {
    document.documentElement.classList.add("beta-landing-document");
    // On a direct link the browser may resolve the fragment before React mounts its section.
    const target = document.getElementById(location.hash.slice(1));
    if (target && window.scrollY === 0) {
      const scrollMargin = parseFloat(getComputedStyle(target).scrollMarginBlockStart) || 0;
      window.scrollTo({ top: target.getBoundingClientRect().top - scrollMargin, behavior: "instant" });
    }
    return () => document.documentElement.classList.remove("beta-landing-document");
  }, []);

  useEffect(() => {
    const language = lang === "zh" ? "zh-CN" : "en";
    document.documentElement.lang = language;
    document.title = meta[lang].title;
    const setMeta = (attribute: "name" | "property", name: string, value: string) => {
      let node = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`);
      if (!node) {
        node = document.createElement("meta");
        node.setAttribute(attribute, name);
        document.head.appendChild(node);
      }
      node.content = value;
    };
    setMeta("name", "description", meta[lang].description);
    setMeta("property", "og:title", meta[lang].title);
    setMeta("property", "og:description", meta[lang].share);
    const url = new URL(location.href);
    if (url.searchParams.get("lang") !== lang) {
      url.pathname = siteHref("/");
      url.searchParams.set("lang", lang);
      history.replaceState(null, "", url);
    }
  }, [lang]);

  return <div className={`landing beta-landing${entrance.entering ? " landing--entering" : ""}`} lang={lang} data-portal-open={openPortal ? "" : undefined} {...entrance.events}>
    <nav className="landing-nav" aria-label="NavoPath">
      <a className="landing-brand" href={siteHref(`/?lang=${lang}`)}><ProductIcon compact /><span>NavoPath</span></a>
      <div className="landing-nav-links">
        <ProductMenu lang={lang} productLinks={{ workspace: "#workspace", plugins: "#plugins" }} />
        <ProductMenu lang={lang} kind="principles" />
        <ProductMenu lang={lang} kind="support" includeGitHub />
      </div>
      <div className="landing-nav-actions">
        <SiteLanguageSwitch lang={lang} onChange={(next) => { setReady(false); setLang(next); }} />
        <a className="np-start-link" href="/app">{c.web}</a>
      </div>
    </nav>

    <main>
      <section className="landing-cover beta-hero" id="top">
        <LandingPortals lang={lang} recede={portalExit} covered={!!openPortal} openPortal={(href, opener) => setOpenPortal({ href, opener })} />
        <div className="landing-cover-content" style={coverStyle} inert={!!openPortal}>
          <div className="landing-cover-logo"><ProductIcon /></div>
          <div className="landing-brand-copy">
            <p className="landing-product-name">NavoPath</p>
            <h1 className="landing-slogan">{c.title}</h1>
            <p className="beta-hero-intro">{c.intro}</p>
            <a className="beta-primary" href={siteHref("/download")} inert={portalExit === 1}>{c.downloadNow}</a>
          </div>
        </div>
      </section>

      <section className="landing-product-rise beta-workspace-window" id="workspace" aria-label={c.workspace} tabIndex={-1}>
        <ProductDemoFrame key={`${lang}-${attempt}`} feature="execute" lang={lang} home={{ onReady: setReady }} />
        {ready && <div className="beta-container beta-demo-controls">
          <button type="button" onClick={() => { setReady(false); setAttempt(value => value + 1); }}>{c.reset}</button>
        </div>}
      </section>

      <div className="beta-container">
        <section className="beta-market" id="plugins" aria-labelledby="beta-market-title">
          <div className="beta-market-copy">
            <h2 id="beta-market-title">{c.marketTitle}</h2>
            <p>{c.marketBody}</p>
          </div>
          <div className="beta-market-preview" id="plugin-catalog" tabIndex={-1}>
            <Suspense fallback={null}><BetaPluginMarket lang={lang} /></Suspense>
          </div>
        </section>

        <div className="beta-final-actions">
          <a className="beta-primary" href="/app">{c.web}</a>
          <a className="beta-link-button" href={DESKTOP_DOWNLOAD_URL}>{c.download}</a>
          <div className="beta-secondary-links">
            <a href={featureHref("ai", lang)}>Navo AI</a>
            <a href={featureHref("workspace", lang)}>{c.dock}</a>
          </div>
        </div>
      </div>
    </main>

    {openPortal && <LandingPortalPanel {...openPortal} lang={lang} onClose={closePortal} />}

    <footer className="beta-container beta-footer">
      <nav aria-label={c.sitemap}>
        <a href="#workspace">{c.workspace}</a>
        <a href={marketPage}>{c.market}</a>
        <a href={notesPage}>{c.principles}</a>
        <a href={DESKTOP_RELEASES_URL}>{c.changelog}</a>
        <a href={siteHref(`/privacy?lang=${lang}`)}>{c.privacy}</a>
        <a href={github}>GitHub</a>
        <a href={`${github}/issues`}>{c.issues}</a>
      </nav>
    </footer>
  </div>;
}
