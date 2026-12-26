import { useState, useRef, useEffect } from "react";
import { analyzeCustomCss } from "../../community-plugins/custom-css/snippetEngine";
import {
  CSS_PRESETS,
  SELECTOR_GROUPS,
} from "../../community-plugins/custom-css/presets";
import { exportTheme } from "./themeCatalog";
import { iconCatalogMeta } from "./iconCatalogMeta";
import { readPackage } from "../extensions/packages";
import { Button } from "../components/UiPrimitives";
import { MiniShell, Primitives } from "./Playground";
import type { Appearance } from "./AppearanceControlBar";
import { Copy, download, useText } from "./shared";
import { BUILTIN_TOOLBAR_ITEM_IDS } from "../toolbar/toolbarModel";

const tokens = [
  ...new Set([
    ...SELECTOR_GROUPS.flatMap((g) => g.items),
    "--border-subtle",
    "--border-strong",
    "--mode-primary",
    "--accent-on",
    "--workspace-corner-radius",
    "--paper-sans",
    "--np-icon-linejoin",
    '[data-task-pane-side="left"]',
    ...BUILTIN_TOOLBAR_ITEM_IDS.map((id) => `[data-navo-toolbar-item="${id}"]`),
    ...iconCatalogMeta.map((i) => `[data-navo-icon="${i.id}"]`),
  ]),
];
// Parse in a detached sheet. Only style rules and conditional groups enter
// the preview scope. Never concatenate user text into a global stylesheet.
function scopedRules(rules: CSSRuleList): string {
  return Array.from(rules)
    .map((rule) => {
      if (rule instanceof CSSStyleRule) {
        const selector = rule.selectorText.replace(
          /(^|,\s*)(?:html\s+body|html|body|:root|#root)(?=[\s,>]|$)/g,
          "$1:scope",
        );
        return selector + rule.cssText.slice(rule.selectorText.length);
      }
      if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule)
        return (
          (rule instanceof CSSMediaRule ? "@media " : "@supports ") +
          rule.conditionText +
          "{" +
          scopedRules(rule.cssRules) +
          "}"
        );
      return "";
    })
    .join("\n");
}
export function useLiveCss(css: string) {
  const [message, set] = useState(false);
  useEffect(() => {
    set(false);
    const result = analyzeCustomCss(css);
    if (!css || result.hasSyntaxError || result.isLockoutRisk) return;
    const node = document.createElement("style");
    document.head.append(node);
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(result.sanitizedCss);
      node.sheet!.insertRule(
        "@scope (.dv-preview) {" + scopedRules(sheet.cssRules) + "}",
      );
    } catch {
      set(true);
    }
    return () => node.remove();
  }, [css]);
  return message;
}
export type EditorProps = {
  a: Appearance;
  css: string;
  setCss: (value: string) => void;
  unsupported: boolean;
  enabled: boolean;
  enable: (value: boolean) => void;
};
export function Editor({
  a,
  css,
  setCss,
  unsupported,
  enabled,
  enable,
}: EditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null),
    [q, search] = useState(""),
    [error, report] = useState(""),
    t = useText();
  const result = analyzeCustomCss(css);
  function insert(value: string) {
    const el = ref.current!;
    const snippet = value.startsWith("--")
      ? `var(${value})`
      : value + " {\n  \n}";
    el.setRangeText(snippet, el.selectionStart, el.selectionEnd, "end");
    enable(true);
    setCss(el.value);
    el.focus();
  }
  async function pack() {
    try {
      const content = JSON.stringify(
        exportTheme(css, a.style, a.overrides),
        null,
        2,
      );
      await readPackage(new TextEncoder().encode(content));
      download("studio-theme.navopackage.json", content);
      report("");
    } catch (e) {
      report((e as Error).message);
    }
  }
  return (
    <div className="dv-editor">
      <div className="dv-line">
        <select
          value=""
          aria-label="Preset"
          onChange={(e) => {
            const p = CSS_PRESETS.find((x) => x.id === e.target.value);
            if (p) {
              enable(true);
              setCss(p.css);
            }
          }}
        >
          <option value="">{t("加载预设…", "Load preset…")}</option>
          {CSS_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {t(p.zhName, p.enName)}
            </option>
          ))}
        </select>
        <button onClick={() => setCss("")}>{t("清空", "Clear")}</button>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => enable(!enabled)}
          />
          {t("预览", "Preview")}
        </label>
      </div>
      <textarea
        aria-label="CSS"
        ref={ref}
        spellCheck={false}
        placeholder={
          '[data-navo-region="task-pane"] {\n  color: var(--accent-active);\n}'
        }
        value={css}
        onChange={(e) => {
          enable(true);
          setCss(e.target.value);
        }}
      />
      <div aria-live="polite">
        {result.diagnostics.map((d) => (
          <p key={d.code} data-level={d.level}>
            {d.message}
          </p>
        ))}
        {!enabled ? (
          <small>
            {t(
              "预览已关闭，编辑内容仍保留。",
              "Preview off. Your draft is preserved.",
            )}
          </small>
        ) : unsupported || result.isLockoutRisk || result.hasSyntaxError ? (
          <p role="alert">
            {t(
              "预览已暂停。请修正规则或检查浏览器对 @scope 的支持。",
              "Preview paused. Check the rules and browser support for @scope.",
            )}
          </p>
        ) : (
          <small>
            {t(
              "实时预览仅限展示区，外部导入不加载。",
              "Live in preview areas only. External imports are not loaded.",
            )}
          </small>
        )}
      </div>
      <div className="dv-line">
        <Button onClick={() => download("navopath.css", css)}>
          {t("导出", "Export")} .css
        </Button>
        <Button
          variant="primary"
          disabled={
            result.hasSyntaxError ||
            result.isLockoutRisk ||
            result.diagnostics.some((d) => d.code === "unsafe-import")
          }
          onClick={pack}
        >
          {t("导出主题包", "Export package")}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <details open>
        <summary>{t("设计令牌与稳定选择器", "Tokens & selectors")}</summary>
        <input
          type="search"
          aria-label="Tokens"
          value={q}
          placeholder={t("搜索令牌或选择器", "Search tokens or selectors")}
          onChange={(e) => search(e.target.value)}
        />
        <div className="dv-tokens">
          {tokens
            .filter((x) => x.toLowerCase().includes(q.toLowerCase()))
            .map((x) => (
              <div key={x}>
                <Copy value={x} />
                <button
                  onClick={() => insert(x)}
                  aria-label={t("插入 ", "Insert ") + x}
                >
                  ＋
                </button>
              </div>
            ))}
        </div>
      </details>
    </div>
  );
}
export function Studio(props: EditorProps) {
  const t = useText();
  return (
    <>
      <h1>{t("CSS 工作台", "CSS studio")}</h1>
      <div className="dv-studio">
        <Editor {...props} />
        <div className="dv-preview">
          <MiniShell a={props.a} />
          <Primitives />
        </div>
      </div>
    </>
  );
}
