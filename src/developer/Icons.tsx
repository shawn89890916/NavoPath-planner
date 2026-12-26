import { useState, type CSSProperties } from "react";
import {
  UiDownloadIcon,
  UiSearchIcon,
  UiCloseIcon,
} from "../components/UiIcons";
import {
  iconCatalogMeta,
  brandSrc,
  masters,
  type IconMeta,
} from "./iconCatalogMeta";
import { parseOverride, type Overrides } from "./themeCatalog";
import { Copy, useText } from "./shared";
const originalSvg = new Map<string, string>();
const example =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="8"/></svg>';
function Detail({
  item,
  close,
  overrides,
  update,
}: {
  item: IconMeta;
  close: () => void;
  overrides: Overrides;
  update: (o: Overrides) => void;
}) {
  const { id } = item,
    t = useText();
  const [draft, setDraft] = useState(overrides[id] || ""),
    [error, setError] = useState(""),
    [source, setSource] = useState(originalSvg.get(id) || "");
  const master = masters[id as keyof typeof masters];
  const edit = (svg: string) => {
    setDraft(svg);
    setError("");
    const next = { ...overrides };
    if (!svg.trim()) {
      delete next[id];
      update(next);
      return;
    }
    try {
      parseOverride(id, svg);
      update({ ...next, [id]: svg });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const readSvg = (node: HTMLDivElement | null) => {
    if (!node || master || source) return;
    const svg = node.querySelector("svg")?.cloneNode(true) as
      | SVGElement
      | undefined;
    if (!svg) return;
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.setAttribute("width", "24");
    svg.setAttribute("height", "24");
    if (svg.getAttribute("stroke")) svg.setAttribute("stroke-width", "1.8");
    svg.removeAttribute("style");
    originalSvg.set(id, svg.outerHTML);
    setSource(svg.outerHTML);
  };
  return (
    <aside
      className="dv-detail"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      aria-label={id}
    >
      <div className="dv-heading">
        <strong>{t(item.zh, item.en)}</strong>
        <button autoFocus onClick={close} aria-label="Close">
          <UiCloseIcon />
        </button>
      </div>
      <div className="dv-large" ref={readSvg}>
        {item.render(68)}
      </div>
      <Copy value={id} />
      <Copy value={item.jsx} label={t("组件 JSX", "Component JSX")} />
      <Copy
        value={`[data-navo-icon="${id}"]`}
        label={t("CSS 选择器", "CSS selector")}
      />
      <Copy value={master || source} label={t("原始 SVG", "Original SVG")} />
      {master ? (
        <p role="status">
          {t(
            "Brand V1.0 受保护，图标包无法覆盖 brand.*。请使用未修改的原稿。",
            "Brand V1.0 is protected. Overrides for brand.* are blocked. Use the original artwork.",
          )}
        </p>
      ) : (
        <>
          <Copy
            label="manifest.icons.overrides"
            value={JSON.stringify(
              { icons: { overrides: { [id]: "icons/" + id + ".svg" } } },
              null,
              2,
            )}
          />
          <h3>{t("试穿单色 SVG", "Try a monochrome SVG")}</h3>
          <textarea
            aria-label="SVG"
            spellCheck={false}
            placeholder={example}
            value={draft}
            onChange={(e) => edit(e.target.value)}
          />
          {error ? (
            <p role="alert">{error}</p>
          ) : (
            <small>
              {overrides[id]
                ? t("已应用到全站预览", "Applied across previews")
                : t(
                    "粘贴 24 × 24 SVG 即时预览",
                    "Paste a 24 × 24 SVG for a live preview",
                  )}
            </small>
          )}
          <div className="dv-line">
            <button onClick={() => edit("")}>
              {t("清除此项", "Clear this")}
            </button>
            <button
              onClick={() => {
                setDraft("");
                setError("");
                update({});
              }}
            >
              {t("全部清除", "Clear all")} ({Object.keys(overrides).length})
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
export function Icons({
  overrides,
  update,
}: {
  overrides: Overrides;
  update: (o: Overrides) => void;
}) {
  const t = useText();
  const [board, bg] = useState("paper"),
    [q, search] = useState(""),
    [group, filter] = useState(""),
    [size, resize] = useState(24),
    [item, select] = useState<IconMeta>();
  const results = iconCatalogMeta.filter(
    (x) =>
      (!group || x.category === group) &&
      q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((k) => x.keywords.includes(k)),
  );
  const brands = iconCatalogMeta.filter((i) => i.category === "brand");
  return (
    <>
      <div className="dv-heading">
        <h1>{t("品牌与图标", "Brand & icons")}</h1>
        <div className="dv-pair">
          {[
            ["paper", t("纸面", "Paper")],
            ["coal", t("炭灰", "Charcoal")],
            ["grid", t("透明", "Transparent")],
          ].map(([k, text]) => (
            <button key={k} aria-pressed={board === k} onClick={() => bg(k)}>
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="dv-assets" data-board={board}>
        {brands.map((x, i) => (
          <div className="dv-master" key={x.id}>
            <button onClick={() => select(x)} aria-label={x.id}>
              <img src={brandSrc(x.id as keyof typeof masters)} alt={x.en} />
            </button>
            <footer>
              <span>{t(x.zh, x.en)}</span>
              <a
                download={
                  i
                    ? "navopath-wordmark-transparent.svg"
                    : "navopath-icon-transparent.svg"
                }
                href={brandSrc(x.id as keyof typeof masters)}
              >
                <UiDownloadIcon size={14} /> SVG
              </a>
            </footer>
          </div>
        ))}
        <div className="dv-brand-note">
          <strong>Brand V1.0</strong>
          <p>
            {t(
              "保留原始轮廓、比例与透视。独立标志与组合字标请分别使用，不可重绘或替换。",
              "Preserve proportions, contours and perspective. Use each master independently. Do not redraw or substitute either mark.",
            )}
          </p>
          <div className="dv-swatches">
            {["#242321", "#F8F7F3", "#F4F0E6", "#F5F1E8"].map((c) => (
              <div key={c}>
                <i style={{ background: c }} />
                <Copy value={c} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="dv-heading dv-filter">
        <h2>
          {t("图标库", "Icon library")} <small>{results.length}</small>
        </h2>
        <label className="dv-search">
          <UiSearchIcon />
          <input
            type="search"
            aria-label="Search icons"
            placeholder={t("搜索名称、关键词或 ID", "Search icons or IDs")}
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          {t("尺寸", "Size")}
          <input
            type="range"
            aria-label="Size"
            min="14"
            max="36"
            value={size}
            onChange={(e) => resize(+e.target.value)}
          />
          {size}px
        </label>
      </div>
      <div className="dv-line dv-tabs">
        {[
          ["", t("全部", "All")],
          ["ui", t("界面", "UI")],
          ["workspace", t("工作空间", "Workspace")],
          ["weather", t("天气", "Weather")],
          ["connection", t("品牌连接", "Connections")],
          ["brand", t("品牌资产", "Brand")],
        ].map(([key, text]) => (
          <button
            key={key}
            onClick={() => filter(key)}
            aria-pressed={key === group}
          >
            {text}
          </button>
        ))}
      </div>
      <div
        className="dv-grid"
        style={{ "--icon-size": size + "px" } as CSSProperties}
      >
        {results.map((x) => (
          <button
            key={x.id}
            title={x.id}
            aria-label={x.id}
            aria-pressed={item === x}
            onClick={() => select(x)}
          >
            {x.render(size)}
            <span>{t(x.zh, x.en)}</span>
          </button>
        ))}
      </div>
      {!results.length && (
        <p>
          {t(
            "没有匹配的图标，试试其他关键词。",
            "No matching icons. Try another keyword.",
          )}
        </p>
      )}
      {item && (
        <Detail
          key={item.id}
          item={item}
          close={() => select(undefined)}
          overrides={overrides}
          update={update}
        />
      )}
    </>
  );
}
