import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Language } from "../types";
import { PERSONAL_SITE_URL, PRINCIPLES, PRODUCT_FEATURES, betaLandingNavigation, featureHref, featureNames, principleHref, principleNames, type ProductFeature } from "../productSite";
import "./product-menu.css";
import { preloadSitePage } from "../sitePages";

export function ProductMenu({ lang, kind = "product", includeGitHub = false, active = false, betaLanding = false, productLinks }: { lang: Language; kind?: "product" | "support" | "principles"; includeGitHub?: boolean; active?: boolean; betaLanding?: boolean; productLinks?: Partial<Record<ProductFeature, string>> }) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId(), closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const zh = lang === "zh";
  const betaCopy = betaLanding ? betaLandingNavigation[lang] : undefined;
  const reveal = () => { clearTimeout(closeTimer.current); setOpen(true); };
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!host.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const label = kind === "support" ? (zh ? "支持与文档" : "Support & Docs") : kind === "principles" ? (betaCopy?.principles ?? (zh ? "设计原理" : "Principles")) : (zh ? "产品功能" : "Features");
  useLayoutEffect(() => {
    const panel = host.current?.querySelector<HTMLElement>(".np-quick-menu");
    if (!open || !panel) return;
    const fit = () => {
      const header = host.current?.closest<HTMLElement>(".df-header, .np-site-nav, .landing-nav");
      if (header && host.current) {
        host.current.style.setProperty("--menu-drop-y", `${Math.max(0, header.getBoundingClientRect().bottom - host.current.getBoundingClientRect().bottom)}px`);
        if (header.matches(".df-header")) host.current.style.setProperty("--np-nav-background", getComputedStyle(header).backgroundColor);
      }
      panel.style.removeProperty("--menu-shift");
      const rect = panel.getBoundingClientRect();
      const shift = Math.max(12 - rect.left, Math.min(0, document.documentElement.clientWidth - 12 - rect.right));
      panel.style.setProperty("--menu-shift", `${shift}px`);
    };
    fit(); addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [open, lang]);
  const shared = { "aria-expanded": open, "aria-controls": menuId, "aria-haspopup": true as const };
  return <div className={`np-product-menu np-product-menu--${kind}${active ? " np-product-menu--active" : ""}`} ref={host}
    onPointerEnter={(event) => { if (event.pointerType === "mouse") reveal(); }}
    onPointerLeave={(event) => { if (event.pointerType === "mouse") closeTimer.current = setTimeout(() => setOpen(false), 160); }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
      if (event.key === "ArrowDown" && event.target === trigger.current) {
        event.preventDefault(); reveal(); requestAnimationFrame(() => host.current?.querySelector<HTMLAnchorElement>("nav a[href]")?.focus());
      }
    }}>
    <button ref={trigger} type="button" {...shared} onClick={(event) => { if (event.detail === 0 || matchMedia("(hover: none)").matches) setOpen(!open); else reveal(); }}>{label}</button>
    {open && <nav id={menuId} className="np-quick-menu" aria-label={kind === "support" ? (zh ? "支持与个人主页" : "Support & Personal Site") : kind === "principles" ? (zh ? "设计原理主题" : "Principle Topics") : (zh ? "全站导航" : "Site Navigation")}>
      {kind === "support" ? <><a href="https://afdian.com/a/233cxy/plan" target="_blank" rel="noreferrer">{zh ? "爱发电" : "Afdian"}</a>{includeGitHub && <a href="https://github.com/shawn89890916/NavoPath-planner" target="_blank" rel="noreferrer">GitHub</a>}<a href={PERSONAL_SITE_URL} target="_blank" rel="noreferrer">{betaCopy?.personal ?? (zh ? "个人主页" : "Personal Website")}</a></>
        : kind === "principles" ? PRINCIPLES.map(topic => <a key={topic} href={principleHref(topic, lang)} target="_top" onPointerEnter={event => { if (event.pointerType === "mouse") preloadSitePage(event.currentTarget.href); }} onFocus={event => preloadSitePage(event.currentTarget.href)}>{(betaCopy?.topics ?? principleNames[lang])[topic]}</a>)
        : PRODUCT_FEATURES.map((feature) => <a key={feature} href={productLinks?.[feature] ?? featureHref(feature, lang)} target="_top" onClick={() => { if (productLinks?.[feature]) setOpen(false); }} onPointerEnter={event => { if (event.pointerType === "mouse") preloadSitePage(event.currentTarget.href); }} onFocus={event => preloadSitePage(event.currentTarget.href)}><strong>{(betaCopy?.features ?? featureNames[lang])[feature]}</strong></a>)}
    </nav>}
  </div>;
}

export function SiteLanguageSwitch({ lang, onChange }: { lang: Language; onChange: (lang: Language) => void }) {
  return <button className="np-language-switch" type="button" role="switch" aria-checked={lang === "zh"} aria-label={lang === "zh" ? "当前语言：中文，点击切换为英文" : "Language: English, click to switch to Chinese"} onClick={() => onChange(lang === "zh" ? "en" : "zh")}><span className="np-language-thumb" aria-hidden="true" /><span aria-hidden="true">EN</span><span aria-hidden="true">中</span></button>;
}
