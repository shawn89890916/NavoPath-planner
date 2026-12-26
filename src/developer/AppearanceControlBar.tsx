import { useEffect, useRef, useState, type CSSProperties } from "react";
import { applyExtensionTheme, type ThemeCleanup } from "../extensions/theme";
import { applyDocumentTheme, accentColorInk } from "../utils/theme";
import { setActiveIconPack, clearActiveIconPack } from "../icons/iconPackStore";
import type { ThemeIconStyle } from "../extensions/model";
import { themeCatalog, parseOverride, type Overrides } from "./themeCatalog";
import { useText } from "./shared";
import {
  UiSunIcon,
  UiMoonIcon,
  UiSlidersIcon,
  UiRotateCcwIcon,
  UiCodeIcon,
} from "../components/UiIcons";
export type Appearance = {
  mode: "light" | "dark";
  theme: string;
  accent: string;
  radius: number;
  font: string;
  style: Required<ThemeIconStyle>;
  options: Record<string, unknown>;
  overrides: Overrides;
};
export const defaults: Appearance = {
  mode: "light",
  theme: "",
  accent: "",
  radius: 10,
  font: "editorial",
  style: { strokeWidth: 1.8, linecap: "round", brandMarks: "color" },
  options: {},
  overrides: {},
};
export function appearanceVars(a: Appearance) {
  const ink = a.mode === "dark" ? accentColorInk(a.accent) : a.accent;
  const [r, g, b] =
    a.accent
      .slice(1)
      .match(/../g)
      ?.map((x) => parseInt(x, 16)) || [];
  const on =
    a.mode === "dark"
      ? "#171717"
      : 0.299 * r + 0.587 * g + 0.114 * b > 174
        ? "#27231E"
        : "#fff";
  return {
    "--workspace-corner-radius": a.radius + "px",
    "--np-corner": a.radius + "px",
    "--np-action-radius": a.radius + "px",
    ...(a.accent
      ? {
          "--accent-active": ink,
          "--execute-primary": ink,
          "--mode-primary": ink,
          "--execute-on-primary": on,
          "--accent-on": on,
          "--accent-rgb": [r, g, b].join(","),
        }
      : {}),
  } as CSSProperties;
}
export function useAppearance(a: Appearance) {
  const pkg = themeCatalog.find((p) => p.manifest.id === a.theme) ?? null;
  useEffect(() => {
    const root = document.documentElement;
    const { strokeWidth, linecap } = a.style;
    const vars = {
      ...appearanceVars(a),
      "--np-icon-stroke-width": strokeWidth,
      "--np-icon-linecap": linecap,
      "--np-icon-linejoin": linecap === "round" ? "round" : "miter",
    };
    for (const [key, value] of Object.entries(vars))
      root.style.setProperty(key, String(value));
    return () => {
      for (const key of Object.keys(vars)) root.style.removeProperty(key);
    };
  }, [a.radius, a.style, a.mode, a.accent]);
  const cleanup = useRef<ThemeCleanup | null>(null);
  useEffect(() => {
    applyDocumentTheme(a.mode, a.mode, { persist: false });
    document.documentElement.style.backgroundColor = "";
    try {
      localStorage.setItem("navopath-developer-theme", a.mode);
    } catch {}
  }, [a.mode]);
  useEffect(() => {
    const dispose = applyExtensionTheme(pkg, {});
    cleanup.current = dispose;
    return dispose;
  }, [pkg]);
  useEffect(
    () => cleanup.current?.updateOptions?.(a.options),
    [pkg, a.options],
  );
  useEffect(() => {
    const brandMarks = a.style.brandMarks;
    document.documentElement.dataset.navopathBrandMarks = brandMarks;
    setActiveIconPack({
      owner: "studio",
      brandMarks,
      overrides: new Map(
        Object.entries(a.overrides).map(([id, svg]) => [
          id,
          parseOverride(id, svg),
        ]),
      ),
    });
    return clearActiveIconPack;
  }, [pkg, a.style.brandMarks, a.overrides]);
  return pkg;
}
export function AppearanceControlBar({
  collapsed,
  a,
  patch,
  drawer,
  toggle,
  reset,
}: {
  collapsed: boolean;
  a: Appearance;
  patch: (x: Partial<Appearance>) => void;
  drawer: boolean;
  toggle: () => void;
  reset: () => void;
}) {
  const t = useText(),
    [open, set] = useState(false);
  const pkg = useAppearance(a);
  if (collapsed) return null;
  const style = (s: ThemeIconStyle) => patch({ style: { ...a.style, ...s } });
  return (
    <div className="dv-controls">
      <div className="dv-width">
        <div className="dv-line dv-tools">
          <div className="dv-pair">
            {(["light", "dark"] as const).map((mode) => (
              <button
                key={mode}
                aria-label={mode}
                title={mode}
                aria-pressed={mode === a.mode}
                onClick={() => patch({ mode })}
              >
                {mode === "light" ? <UiSunIcon /> : <UiMoonIcon />}
              </button>
            ))}
          </div>
          <select
            aria-label="Theme"
            value={a.theme}
            onChange={(e) => patch({ theme: e.target.value, options: {} })}
          >
            <option value="">{t("默认纸面", "Default paper")}</option>
            {themeCatalog.map((p) => (
              <option key={p.manifest.id} value={p.manifest.id}>
                {p.manifest.name}
              </option>
            ))}
          </select>
          <label className="dv-stroke">
            {t("描边", "Stroke")}
            <input
              aria-label="Stroke"
              type="range"
              min="1"
              max="2.6"
              step=".1"
              value={a.style.strokeWidth}
              onChange={(e) => style({ strokeWidth: +e.target.value })}
            />
            <output>{a.style.strokeWidth.toFixed(1)}</output>
          </label>
          <button aria-expanded={open} onClick={() => set(!open)}>
            <UiSlidersIcon />
            {t("调整外观", "Appearance")}
          </button>
          <span className="dv-grow" />
          <button
            onClick={reset}
            title={t("重置外观", "Reset appearance")}
            aria-label="Reset appearance"
          >
            <UiRotateCcwIcon />
          </button>
          <button aria-pressed={drawer} onClick={toggle}>
            <UiCodeIcon /> Live CSS
          </button>
        </div>
        {open && (
          <div className="dv-options">
            <div className="dv-line">
              {t("强调色", "Accent")}
              {["", "#A3543A", "#426D5B", "#3868A2", "#805497"].map((c) => (
                <button
                  key={c}
                  className="dv-dot"
                  aria-label={c || "Default"}
                  style={{ backgroundColor: c }}
                  aria-pressed={a.accent === c}
                  onClick={() => patch({ accent: c })}
                >
                  {!c && "∅"}
                </button>
              ))}
              <input
                type="color"
                aria-label="Accent"
                value={a.accent || "#584d3d"}
                onChange={(e) => patch({ accent: e.target.value })}
              />
            </div>
            <label>
              {t("圆角", "Radius")}
              <input
                type="range"
                min="0"
                max="20"
                value={a.radius}
                onChange={(e) => patch({ radius: +e.target.value })}
              />
              {a.radius}px
            </label>
            <label>
              {t("字体", "Type")}
              <select
                value={a.font}
                onChange={(e) => patch({ font: e.target.value })}
              >
                {["editorial", "balanced", "sans"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              {t("端点", "Line cap")}
              <select
                aria-label="Line cap"
                value={a.style.linecap}
                onChange={(e) =>
                  style({
                    linecap: e.target.value as ThemeIconStyle["linecap"],
                  })
                }
              >
                {["round", "butt", "square"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              {t("连接品牌标", "Brand marks")}
              <select
                aria-label="Brand marks"
                value={a.style.brandMarks}
                onChange={(e) =>
                  style({
                    brandMarks:
                      e.target.value === "color" ? "color" : "monochrome",
                  })
                }
              >
                <option value="color">{t("原色", "Original")}</option>
                <option value="monochrome">{t("单色", "Monochrome")}</option>
              </select>
            </label>
            {pkg?.manifest.options?.map((o) => {
              const v = a.options[o.key] ?? o.default;
              const change = (value: unknown) =>
                patch({ options: { ...a.options, [o.key]: value } });
              const [en, zh] = o.label.split(" · ");
              const translated: Record<string, string> = {
                "Dark ink": "深色墨色",
                "Dark paper": "深色纸面",
                "Light ink": "浅色墨色",
                "Light paper": "浅色纸面",
              };
              return (
                <label key={o.key} title={o.variable}>
                  {t(zh || translated[en] || en, en)}
                  {o.type === "select" ? (
                    <select
                      value={String(v)}
                      onChange={(e) => change(e.target.value)}
                    >
                      {o.choices.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  ) : o.type === "boolean" ? (
                    <input
                      type="checkbox"
                      checked={!!v}
                      onChange={(e) => change(e.target.checked)}
                    />
                  ) : o.type === "number" ? (
                    <>
                      <input
                        type="range"
                        aria-label={o.variable}
                        min={o.min}
                        max={o.max}
                        step={o.step ?? 0.01}
                        value={Number(v)}
                        onChange={(e) => change(+e.target.value)}
                      />
                      {String(v)}
                    </>
                  ) : (
                    <input
                      aria-label={o.variable}
                      type={o.type === "color" ? "color" : "text"}
                      value={String(v)}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
