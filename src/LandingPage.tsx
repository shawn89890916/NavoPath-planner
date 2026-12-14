import { ProductMenu, SiteLanguageSwitch } from "./components/ProductMenu";
import { type CSSProperties, useEffect, useState } from "react";
import { ProductIcon } from "./WorkspacePresentation";
import LandingPortals from "./LandingPortals";
import { prefersReducedMotion } from "./motion";
import { PERSONAL_SITE_URL, PRODUCT_FEATURES, featureHref, featureNames, principleHref } from "./productSite";
import "./landing.css";

type Lang = "en" | "zh";

const copy = {
  en: {
    productName: "NavoPath",
    title: "See what to do today — and when to do it.",
    scroll: "Scroll to explore", start: "Start now", download: "Download Desktop (Windows / macOS)",
    productKicker: "Execute / Today", productLabel: "Candidates · Timeline",
    stepsKicker: "Execute", stepsTitle: "Shape your day and focus on the next realistic step.",
    steps: [
      ["01", "Pick Today's Candidates", "Focus on what actually fits today instead of crowding the screen with everything."],
      ["02", "Find open time", "Fit tasks into real openings alongside existing commitments to keep pacing realistic."],
      ["03", "Focus on the next action", "A clear timeline keeps the next useful action visible without second-guessing."],
    ],
    planningKicker: "Planning", planningTitle: "Break long-term goals into clear, actionable steps.",
    planningBody: "Organize related work into project trees so priorities stay clear over time.",
    ctaTitle: "Do one thing well today.", ctaBody: "Open NavoPath and start planning your day.",
  },
  zh: {
    productName: "NavoPath",
    title: "今天要做的事，排得清清楚楚",
    scroll: "向下浏览", start: "立即开始", download: "下载桌面端（Windows / macOS）",
    productKicker: "今日执行", productLabel: "今日候选 · 时间轴",
    stepsKicker: "执行", stepsTitle: "理清任务节奏，从容推进每天的安排。",
    steps: [
      ["01", "筛选今日候选", "不必把所有任务堆在眼前。今天切实能推进的事，先挑出来。"],
      ["02", "排入时间空档", "结合已有的日程安排，把任务放进合适的空闲时段，直观把握节奏。"],
      ["03", "专注于当下", "清晰的时间轴指引下一步操作，减少反复纠结与犹豫。"],
    ],
    planningKicker: "规划", planningTitle: "把长期目标，拆解为可以落地的日常任务。",
    planningBody: "用项目树梳理任务脉络，何时推进哪一步，一目了然。",
    ctaTitle: "从今天开始，理清节奏。", ctaBody: "打开 NavoPath，开始规划你的每日日程。",
  },
} as const;

function ProductPreview({ lang }: { lang: Lang }) {
  const c = copy[lang];
  return <section className="landing-product-rise" aria-label={c.productKicker}>
    <img
      className="landing-product-screenshot"
      src={lang === "zh" ? "/navopath-execute-zh-v2.png" : "/navopath-execute-en-v2.png"}
      width={2880}
      height={1620}
      loading="eager"
      decoding="async"
      alt={lang === "zh" ? "NavoPath 中文执行工作区：今日候选、习惯与时间轴" : "NavoPath Execute workspace in English: candidates, habits, and timeline"}
    />
  </section>;
}

function PlanningPreview({ lang }: { lang: Lang }) {
  const c = copy[lang];
  return <section className="landing-planning-preview" aria-label={c.planningTitle}>
    <img
      className="landing-planning-screenshot"
      src={lang === "zh" ? "/navopath-planning-zh-v2.png" : "/navopath-planning-en-v2.png"}
      width={2880}
      height={1620}
      loading="lazy"
      decoding="async"
      alt={lang === "zh" ? "NavoPath 中文规划工作区：目标拆解、项目树与多视图" : "NavoPath Planning workspace in English: project trees, views, and goal decomposition"}
    />
  </section>;
}

export default function LandingPage({ archive = false }: { archive?: boolean }) {
  const [lang, setLang] = useState<Lang>("en");
  const [coverRecede, setCoverRecede] = useState(0);
  const [portalExit, setPortalExit] = useState(0);
  const [entering, setEntering] = useState(() => !prefersReducedMotion() && window.scrollY < 1 && !location.hash);
  const c = copy[lang];

  useEffect(() => {
    document.documentElement.classList.add("landing-document");
    const nodes = [document.documentElement, document.body, document.getElementById("root")].filter(Boolean) as HTMLElement[];
    const previous = nodes.map((node) => node.getAttribute("style"));
    nodes.forEach((node) => {
      node.style.setProperty("height", "auto", "important");
      node.style.setProperty("min-height", "100%", "important");
      node.style.setProperty("overflow-y", "auto", "important");
      node.style.setProperty("overflow-x", "clip", "important");
      node.style.setProperty("touch-action", "pan-y", "important");
      node.style.setProperty("overscroll-behavior-y", "auto", "important");
    });
    return () => {
      document.documentElement.classList.remove("landing-document");
      nodes.forEach((node, index) => {
        const style = previous[index];
        if (style === null) node.removeAttribute("style");
        else node.setAttribute("style", style);
      });
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const endEntrance = () => setEntering(false);
    const update = () => {
      frame = 0;
      const viewport = Math.max(window.innerHeight, 1);
      if (window.scrollY > 0) setEntering(false);
      const distance = Math.min(1, Math.max(0, (window.scrollY - viewport * .1) / (viewport * 1.4)));
      const progress = distance ** .34;
      setCoverRecede((current) => Math.abs(current - progress) < .01 ? current : progress);
      const exit = Math.min(1, Math.max(0, window.scrollY / (viewport * .58)));
      setPortalExit(current => Math.abs(current - exit) < .004 ? current : exit);
    };
    const requestUpdate = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    requestUpdate();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    reduced.addEventListener("change", endEntrance);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      reduced.removeEventListener("change", endEntrance);
    };
  }, []);

  const coverStyle = {
    "--landing-cover-scale": String(1 - coverRecede * .16),
    "--landing-cover-gray": String(coverRecede * .98),
    "--landing-cover-brightness": String(1 - coverRecede * .22),
    "--landing-cover-opacity": String(1 - coverRecede * .56),
  } as CSSProperties;

  return <div className={`landing${entering ? " landing--entering" : ""}`} lang={lang} onPointerDownCapture={() => setEntering(false)} onKeyDownCapture={() => setEntering(false)} onFocusCapture={() => setEntering(false)} onAnimationEnd={event => { if (event.animationName === "landing-preview-arrive") setEntering(false); }}>
    <nav className="landing-nav" aria-label="NavoPath">
      <a className="landing-brand" href={archive ? "/old-version/1" : "/"}><ProductIcon compact /><span>NavoPath</span></a>
      <div className="landing-nav-links"><ProductMenu lang={lang} /><ProductMenu lang={lang} kind="principles" /><ProductMenu lang={lang} kind="support" includeGitHub /></div>
      <div className="landing-nav-actions"><SiteLanguageSwitch lang={lang} onChange={setLang} /><a className="np-start-link" href="/app">{lang === "zh" ? "立即开始" : "Start now"}</a></div>
    </nav>
    <main>
      <section className="landing-cover" id="top"><LandingPortals lang={lang} recede={portalExit} /><div className="landing-cover-content" style={coverStyle}><div className="landing-cover-logo"><ProductIcon /></div><div className="landing-brand-copy"><p className="landing-product-name">{c.productName}</p><h1 className="landing-slogan">{c.title}</h1></div></div><span className="landing-product-scroll-cue" aria-hidden="true"><i>↑</i>{c.scroll}</span></section>
      <ProductPreview lang={lang} />
      <section className="landing-steps" id="how-it-works"><div className="landing-steps-intro"><span>01 / {c.stepsKicker}</span><h2>{c.stepsTitle}</h2></div><ol>{c.steps.map(([number, title, body]) => <li key={number}><span>{number}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}</ol></section>
      <section className="landing-planning" id="planning"><div className="landing-planning-copy"><span>02 / {c.planningKicker}</span><h2>{c.planningTitle}</h2><p>{c.planningBody}</p></div><PlanningPreview lang={lang} /></section>
      <section className="landing-cta"><span>03 / NAVOPATH</span><h2>{c.ctaTitle}</h2><p>{c.ctaBody}</p><div className="landing-actions"><a className="np-start-link" href="/app">{c.start}</a><a className="landing-button quiet" href="/download">{c.download}<span>→</span></a></div></section>
    </main>
    <footer className="landing-footer"><nav aria-label={lang === "zh" ? "产品功能" : "Features"}>{PRODUCT_FEATURES.map(feature => <a key={feature} href={featureHref(feature, lang)}>{featureNames[lang][feature]}</a>)}<a href={`/privacy?lang=${lang}`}>{lang === "zh" ? "隐私政策" : "Privacy Policy"}</a><a href={`/terms?lang=${lang}`}>{lang === "zh" ? "服务条款" : "Terms"}</a></nav><a className="landing-footer-author" href={PERSONAL_SITE_URL} target="_blank" rel="noreferrer">© 2026 Xiaoyang Chen</a><a className="landing-footer-principles" href={principleHref("jev", lang)}>{lang === "zh" ? "设计原理" : "Principles"}</a></footer>
  </div>;
}
