import { lazy, Suspense, useEffect, useState } from "react";
import { ProductMenu, SiteLanguageSwitch } from "./components/ProductMenu";
import { ProductIcon } from "./ProductIcon";
import { UiCalendarClockIcon, UiPencilIcon, UiTimerIcon } from "./components/UiIcons";
import ProductDemoFrame from "./ProductDemoFrame";
import BetaFeatureOverview from "./BetaFeatureOverview";
import { featureHref, principleHref, siteHref, siteLanguage } from "./productSite";
import type { Language } from "./types";
import meta from "./betaHomeMeta.json";
import "./beta-landing.css";

const BetaPluginMarket = lazy(() => import("./BetaPluginMarket"));
const github = "https://github.com/shawn89890916/NavoPath-planner";
const pluginIcons = [UiTimerIcon, UiCalendarClockIcon, UiPencilIcon];

const copy = {
  zh: {
    workspace: "工作区", market: "插件市场", principles: "设计原理", web: "打开网页版",
    title: "给要做的事，留出时间。",
    intro: "左边整理任务，右边安排时间。计划有变，拖一下就能调整。",
    downloadNow: "现在下载", features: "功能介绍", skip: "跳到主要内容",
    plugins: [
      ["番茄钟", "开始一段专注，把计时留在工作区。"],
      ["课表", "把重复课程放进时间轴，先看清哪些时段能用。"],
      ["快速收集", "先记下念头，有空再补项目和时间。"],
    ],
    more: "展开全部插件", close: "收起插件目录", loading: "正在加载插件目录…",
    closeHeading: "从一件要做的事开始。",
    changelog: "更新日志", privacy: "隐私政策", issues: "问题反馈", sitemap: "页脚导航",
  },
  en: {
    workspace: "Workspace", market: "Plugin Market", principles: "Design Notes", web: "Open web app",
    title: "Make time for what needs doing.",
    intro: "Organize tasks on the left and give them time on the right. When plans change, drag to adjust.",
    downloadNow: "Download now", features: "Features", skip: "Skip to main content",
    plugins: [
      ["Pomodoro", "Start a focus session without leaving your workspace."],
      ["Class Timetable", "Put recurring classes on the timeline and see what time is actually free."],
      ["Quick Capture", "Jot the thought down now. Choose a project and time later."],
    ],
    more: "Browse all plugins", close: "Collapse plugin catalog", loading: "Loading the plugin catalog…",
    closeHeading: "Start with one thing you need to do.",
    changelog: "Changelog", privacy: "Privacy Policy", issues: "Report an issue", sitemap: "Footer navigation",
  },
} as const;

export default function BetaLandingPage() {
  const [lang, setLang] = useState<Language>(() => siteLanguage(location.search, navigator.language));
  const [marketOpen, setMarketOpen] = useState(false);
  const c = copy[lang];

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("beta-landing-document");
    const target = document.getElementById(location.hash.slice(1));
    if (target && window.scrollY === 0) target.scrollIntoView({ behavior: "instant" });
    return () => root.classList.remove("beta-landing-document");
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = meta[lang].title;
    for (const [attribute, name, value] of [
      ["name", "description", meta[lang].description],
      ["property", "og:title", meta[lang].title],
      ["property", "og:description", meta[lang].share],
    ]) {
      let element = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`);
      if (!element) {
        element = document.createElement("meta");
        element.setAttribute(attribute, name);
        document.head.appendChild(element);
      }
      element.content = value;
    }
    const url = new URL(location.href);
    if (url.searchParams.get("lang") !== lang) {
      url.pathname = siteHref("/");
      url.searchParams.set("lang", lang);
      history.replaceState(null, "", url);
    }
  }, [lang]);

  return <div className="beta-landing" lang={lang}>
    <a className="beta-skip" href="#main-content">{c.skip}</a>
    <header className="landing-nav beta-site-header">
      <nav className="beta-container beta-nav-shell" aria-label="NavoPath">
        <a className="beta-brand" href={siteHref(`/?lang=${lang}`)}><ProductIcon compact /><span>NavoPath</span></a>
        <div className="beta-nav-links">
          <a href="#features">{c.features}</a>
          <ProductMenu lang={lang} kind="principles" />
          <ProductMenu lang={lang} kind="support" includeGitHub />
        </div>
        <div className="beta-nav-actions">
          <SiteLanguageSwitch lang={lang} onChange={setLang} />
          <a className="beta-nav-web" href="/app">{c.web}</a>
        </div>
      </nav>
    </header>

    <main id="main-content">
      <section className="beta-container beta-hero" aria-labelledby="beta-hero-title">
        <h1 id="beta-hero-title">{c.title}</h1>
        <div className="beta-hero-actions">
          <p>{c.intro}</p>
          <a className="beta-primary" href={siteHref("/download")}>{c.downloadNow}<span aria-hidden="true">↓</span></a>
        </div>
      </section>

      <section className="beta-container beta-workspace" id="workspace" aria-label={c.workspace} tabIndex={-1}>
        <div className="beta-workspace-window">
          <ProductDemoFrame key={lang} feature="execute" lang={lang} home />
        </div>
      </section>

      <div className="beta-container">
        <BetaFeatureOverview lang={lang} />
        <section className="beta-market" id="plugins" aria-labelledby="beta-market-title">
          <header className="beta-section-heading beta-market-heading">
            <h2 id="beta-market-title">{c.market}</h2>
            <button className="beta-link-button" type="button" aria-expanded={marketOpen} aria-controls="plugin-catalog" onClick={() => setMarketOpen(open => !open)}>{marketOpen ? c.close : c.more}</button>
          </header>
          <div className="beta-plugin-picks">
            {c.plugins.map(([name, description], index) => {
              const Icon = pluginIcons[index];
              return <article key={name} className="beta-plugin-pick">
                <Icon size={23} aria-hidden="true" />
                <div><h3>{name}</h3><p>{description}</p></div>
              </article>;
            })}
          </div>
          <div className="beta-market-preview" id="plugin-catalog" hidden={!marketOpen}>
            {marketOpen && <Suspense fallback={<p role="status">{c.loading}</p>}><BetaPluginMarket lang={lang} /></Suspense>}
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
