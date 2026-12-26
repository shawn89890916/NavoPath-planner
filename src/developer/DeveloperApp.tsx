import { useState, useEffect } from "react";
import {
  AppearanceControlBar,
  appearanceVars,
  defaults,
  type Appearance,
} from "./AppearanceControlBar";
import { Icons } from "./Icons";
import { Playground } from "./Playground";
import { Studio, Editor, useLiveCss } from "./Studio";
import { Docs } from "./Docs";
import { LanguageContext } from "./shared";
import { brandSrc } from "./iconCatalogMeta";
import { UiCloseIcon, UiPaletteIcon } from "../components/UiIcons";
const pages = [
  ["/icons", "图标库", "Icons"],
  ["/components", "控件", "Components"],
  ["/css-studio", "CSS 工作台", "CSS studio"],
  ["/docs", "文档", "Docs"],
];
export function DeveloperApp({
  initialPath = typeof location === "undefined" ? "/" : location.pathname,
}: {
  initialPath?: string;
}) {
  const [path, go] = useState(initialPath),
    [lang, setLang] = useState<"zh" | "en">(() => {
      try {
        return localStorage.getItem("navopath-developer-language") === "en"
          ? "en"
          : "zh";
      } catch {
        return "zh";
      }
    }),
    [a, set] = useState<Appearance>(() => ({
      ...defaults,
      mode:
        typeof document !== "undefined" &&
        document.documentElement.dataset.theme === "dark"
          ? "dark"
          : "light",
    })),
    [drawer, toggle] = useState(false),
    [css, setCss] = useState("");
  const [collapsed, collapse] = useState(false);
  const [enabled, enable] = useState(true);
  const unsupported = useLiveCss(enabled ? css : "");
  const patch = (x: Partial<Appearance>) => set((old) => ({ ...old, ...x }));
  const editor = { a, css, setCss, unsupported, enabled, enable };
  const route = pages.find(([p]) => p === path)?.[0] ?? "/icons";
  useEffect(() => {
    const onPop = () => go(location.pathname);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("navopath-developer-language", lang);
    } catch {}
    document.title =
      lang === "zh"
        ? "NavoPath Developer · 品牌图标库、UI 控件与开发者文档"
        : "NavoPath Developer · Icons, components & documentation";
  }, [lang]);
  return (
    <LanguageContext.Provider value={lang}>
      <div className="dv-site" style={appearanceVars(a)}>
        <header className="dv-width dv-head">
          <a className="dv-sign" href="/">
            <img src={brandSrc("brand.navopath-mark")} alt="" />
            NavoPath <span>Developer</span>
          </a>
          <nav>
            {pages.map(([p, zh, en]) => (
              <a
                key={p}
                href={p}
                aria-current={route === p ? "page" : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  history.pushState(null, "", p);
                  go(p);
                  toggle(false);
                  window.scrollTo(0, 0);
                }}
              >
                {lang === "zh" ? zh : en}
              </a>
            ))}
          </nav>
          <button
            aria-label={lang === "zh" ? "外观工具条" : "Appearance toolbar"}
            aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}
          >
            <UiPaletteIcon size={17} />
          </button>
          <button onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            {lang === "zh" ? "EN" : "中文"}
          </button>
        </header>
        <AppearanceControlBar
          collapsed={collapsed}
          a={a}
          patch={patch}
          drawer={drawer}
          toggle={() => toggle(!drawer)}
          reset={() => {
            set(defaults);
            if (css) enable(false);
          }}
        />
        <div className="dv-width dv-body">
          <div
            className={`df-app mode-execute theme-${a.mode} type-${a.font} dv-stage ${route === "/css-studio" ? "" : "dv-preview"}`}
            style={appearanceVars(a)}
          >
            {route === "/docs" ? (
              <Docs />
            ) : route === "/components" ? (
              <Playground a={a} />
            ) : route === "/css-studio" ? (
              <Studio {...editor} />
            ) : (
              <Icons
                overrides={a.overrides}
                update={(overrides) => patch({ overrides })}
              />
            )}
          </div>
        </div>
        {drawer && (
          <aside className="dv-detail dv-drawer">
            <div className="dv-heading">
              <strong>Live CSS</strong>
              <button aria-label="Close CSS" onClick={() => toggle(false)}>
                <UiCloseIcon />
              </button>
            </div>
            <Editor {...editor} />
          </aside>
        )}
      </div>
    </LanguageContext.Provider>
  );
}
