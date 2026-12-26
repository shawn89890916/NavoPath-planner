export type SanitizedSvgTag = "path" | "circle" | "rect" | "line" | "polyline" | "polygon";

export interface SanitizedSvgPrimitive {
  tag: SanitizedSvgTag;
  attrs: Record<string, string>;
}

export const MAX_MONOCHROME_SVG_BYTES = 64 * 1024;

const ALLOWED_TAGS = new Set<string>(["path", "circle", "rect", "line", "polyline", "polygon"]);
const ALLOWED_ATTRS = new Set<string>([
  "d", "cx", "cy", "r", "x", "y", "width", "height", "rx", "ry",
  "x1", "y1", "x2", "y2", "points", "fill", "stroke", "stroke-width",
  "fill-rule", "clip-rule", "opacity",
]);
const NUMERIC_ATTRS = new Set<string>([
  "cx", "cy", "r", "x", "y", "width", "height", "rx", "ry",
  "x1", "y1", "x2", "y2", "stroke-width", "opacity",
]);
const FORBIDDEN_RE = /<(?:script|foreignObject|image|iframe|style|object|embed|use|a|animate\w*|set)\b|\bon[a-z]+\s*=|\b(?:xlink:)?href\s*=|\burl\s*\(|\bstyle\s*=/i;
const ATTR_RE = /\s*([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const NUM_RE = /^-?(?:\d+\.?\d*|\.\d+)$/;
const PATH_D_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/;
const POINTS_RE = /^[0-9.,\s+-]+$/;

function parseAttributes(raw: string): Record<string, string> | null {
  const attrs: Record<string, string> = {};
  ATTR_RE.lastIndex = 0;
  let pos = 0;
  while (pos < raw.length) {
    if (/^\s+$/.test(raw.slice(pos))) break;
    ATTR_RE.lastIndex = pos;
    const match = ATTR_RE.exec(raw);
    if (!match || match.index !== pos) return null;
    attrs[match[1]] = match[2] ?? match[3] ?? "";
    pos = ATTR_RE.lastIndex;
  }
  return attrs;
}

function validMonochromeColor(value: string): boolean {
  return value === "none" || value === "currentColor";
}

function parseSvgCore(source: string): SanitizedSvgPrimitive[] | null {
  if (typeof source !== "string" || !source.length || source.length > MAX_MONOCHROME_SVG_BYTES) return null;
  if (source.includes("<!") || FORBIDDEN_RE.test(source)) return null;
  const rootMatch = source.match(/^\s*<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/i);
  if (!rootMatch) return null;
  const [, rawRootAttrs, body] = rootMatch;
  if (/<svg\b/i.test(body)) return null;

  const rootAttrs = parseAttributes(rawRootAttrs);
  if (!rootAttrs || typeof rootAttrs.viewBox !== "string") return null;
  const vb = rootAttrs.viewBox.trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb[0] !== 0 || vb[1] !== 0 || vb[2] !== 24 || vb[3] !== 24) return null;
  if (rootAttrs.fill !== undefined && !validMonochromeColor(rootAttrs.fill)) return null;
  if (rootAttrs.stroke !== undefined && !validMonochromeColor(rootAttrs.stroke)) return null;

  const rootFill = rootAttrs.fill === "currentColor" ? "currentColor" : undefined;
  const rootStroke = rootAttrs.stroke === "none" ? "none" : undefined;

  const primitives: SanitizedSvgPrimitive[] = [];
  const tagRe = /\s*<([a-zA-Z][\w:-]*)(\s[^>]*)?(?:\/>|>\s*<\/\1>)/g;
  let pos = 0;
  while (pos < body.length) {
    if (/^\s+$/.test(body.slice(pos))) break;
    tagRe.lastIndex = pos;
    const match = tagRe.exec(body);
    if (!match || match.index !== pos) return null;
    const tag = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return null;
    const rawAttrs = match[2] ?? "";
    const parsed = parseAttributes(rawAttrs);
    if (!parsed) return null;

    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (key === "fill" || key === "stroke") {
        if (!validMonochromeColor(value)) return null;
        clean[key] = value;
        continue;
      }
      if (!ALLOWED_ATTRS.has(key)) continue;
      if (key === "fill-rule" || key === "clip-rule") {
        if (value !== "nonzero" && value !== "evenodd") return null;
        clean[key] = value;
      } else if (NUMERIC_ATTRS.has(key)) {
        if (!NUM_RE.test(value.trim())) return null;
        clean[key] = value.trim();
      } else if (key === "d") {
        if (!value.trim() || !PATH_D_RE.test(value)) return null;
        clean[key] = value;
      } else if (key === "points") {
        if (!value.trim() || !POINTS_RE.test(value)) return null;
        clean[key] = value;
      }
    }
    if (rootFill && clean.fill === undefined) clean.fill = rootFill;
    if (rootStroke && clean.stroke === undefined) clean.stroke = rootStroke;
    primitives.push({ tag: tag as SanitizedSvgTag, attrs: clean });
    pos = tagRe.lastIndex;
  }

  return primitives.length > 0 ? primitives : null;
}

/** Validates a standalone, square (0 0 24 24), monochrome currentColor SVG without DOM APIs. */
export function validateMonochromeSvgIcon(source: string): boolean {
  return parseSvgCore(source) !== null;
}

/** Extracts whitelisted vector primitives for safe React rendering without dangerouslySetInnerHTML. */
export function parseSanitizedSvgPrimitives(source: string): SanitizedSvgPrimitive[] | null {
  return parseSvgCore(source);
}
