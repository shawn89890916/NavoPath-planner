import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ProductMenu, SiteLanguageSwitch } from "./components/ProductMenu";
import { ProductIcon } from "./ProductIcon";
import LandingPortals from "./LandingPortals";
import LandingPortalPanel from "./LandingPortalPanel";
import { useLandingCover } from "./useLandingCover";
import ProductDemoFrame from "./ProductDemoFrame";
import BetaFeatureOverview from "./BetaFeatureOverview";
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
    downloadNow: "现在下载", features: "功能介绍",
    marketTitle: "插件市场",
    closeHeading: "从一件要做的事开始。", skip: "跳到主要内容",
    changelog: "更新日志", privacy: "隐私政策", issues: "问题反馈", sitemap: "页脚导航",
  },
  en: {
    workspace: "Workspace", market: "Plugin Market", principles: "Design Notes", web: "Open web app",
    title: "Pick tasks, block time, and shift plans—all on one page.",
    downloadNow: "Download now", features: "Features",
    marketTitle: "Plugin Market",
    closeHeading: "Start with one thing you need to do.", skip: "Skip to main content",
    changelog: "Changelog", privacy: "Privacy Policy", issues: "Report an issue", sitemap: "Footer navigation",
  },
} as const;

export default function BetaLandingPage() {
  const { coverStyle, portalExit, entrance } = useLandingCover({ fadeWithPortals: true });
  const [lang, setLang] = useState(() => siteLanguage(location.search, navigator.language));
  const [openPortal, setOpenPortal] = useState<{ href: string; opener: HTMLAnchorElement } | null>(null);
  const closePortal = useCallback(() => setOpenPortal(null), []);
  const c = copy[lang];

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
    <a className="beta-skip" href="#main-content">{c.skip}</a>
    <nav className="landing-nav" aria-label="NavoPath">
      <a className="landing-brand" href={siteHref(`/?lang=${lang}`)}><ProductIcon compact /><span>NavoPath</span></a>
      <div className="landing-nav-links">
        <ProductMenu lang={lang} productLinks={{ workspace: "#workspace", plugins: "#plugins" }} />
        <ProductMenu lang={lang} kind="principles" />
        <ProductMenu lang={lang} kind="support" includeGitHub />
      </div>
      <div className="landing-nav-actions">
        <SiteLanguageSwitch lang={lang} onChange={setLang} />
        <a className="np-start-link" href="/app">{c.web}</a>
      </div>
    </nav>

    <main id="main-content">
      <section className="landing-cover beta-hero" id="top">
        <LandingPortals lang={lang} recede={portalExit} covered={!!openPortal} openPortal={(href, opener) => setOpenPortal({ href, opener })} />
        <div className="landing-cover-content" style={coverStyle} inert={!!openPortal}>
          <div className="landing-cover-logo"><ProductIcon /></div>
          <div className="landing-brand-copy">
            <p className="landing-product-name">NavoPath</p>
            <h1 className="landing-slogan">{c.title}</h1>
            <a className="beta-primary" href={siteHref("/download")} inert={portalExit === 1}>{c.downloadNow}</a>
          </div>
        </div>
      </section>

      <section className="landing-product-rise beta-workspace-window" id="workspace" aria-label={c.workspace} tabIndex={-1}>
        <ProductDemoFrame key={lang} feature="execute" lang={lang} home />
      </section>

      <div className="beta-container">
        <BetaFeatureOverview lang={lang} />
        <section className="beta-market" id="plugins" aria-labelledby="beta-market-title">
          <div className="beta-market-copy">
            <h2 id="beta-market-title">{c.marketTitle}</h2>
          </div>
          <div className="beta-market-preview" id="plugin-catalog" tabIndex={-1}>
            <Suspense fallback={<p className="beta-market-status" role="status">{lang === "zh" ? "正在加载插件市场…" : "Loading plugin market…"}</p>}><BetaPluginMarket lang={lang} /></Suspense>
          </div>
        </section>

        <section className="beta-final-actions" aria-labelledby="beta-end-title">
          <h2 id="beta-end-title">{c.closeHeading}</h2>
          <div>
            <a className="beta-primary" href="/app">{c.web}</a>
            <a className="beta-link-button" href={siteHref("/download")}>{c.downloadNow}</a>
          </div>
        </section>
      </div>
    </main>

    {openPortal && <LandingPortalPanel {...openPortal} lang={lang} onClose={closePortal} />}

    <footer className="beta-container beta-footer">
      <a className="beta-brand" href={siteHref(`/?lang=${lang}`)}><ProductIcon compact /><span>NavoPath</span></a>
      <nav aria-label={c.sitemap}>
        <a href="#workspace">{c.workspace}</a>
        <a href={featureHref("plugins", lang)}>{c.market}</a>
        <a href={principleHref("index", lang)}>{c.principles}</a>
        <a href="/changelog">{c.changelog}</a>
        <a href={siteHref(`/privacy?lang=${lang}`)}>{c.privacy}</a>
        <a href={github}>GitHub</a>
        <a href={`${github}/issues`}>{c.issues}</a>
      </nav>
    </footer>
  </div>;
}
