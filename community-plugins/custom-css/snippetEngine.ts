export type SnippetScope = "cloud" | "device";

export interface CssSnippet {
  id: string;
  name: string;
  css: string;
  enabled: boolean;
  scope: SnippetScope;
  updatedAt: string;
}

export interface CssDiagnostic {
  level: "error" | "warning" | "info";
  code:
    | "unclosed-comment"
    | "unclosed-brace"
    | "extra-brace"
    | "unsafe-import"
    | "https-import"
    | "oversized"
    | "lockout-risk";
  message: string;
}

export interface CssAnalysis {
  sanitizedCss: string;
  diagnostics: CssDiagnostic[];
  isLockoutRisk: boolean;
  lockoutReasons: string[];
  hasSyntaxError: boolean;
}

export const MAX_SNIPPETS = 40;
export const MAX_SNIPPET_BYTES = 64 * 1024;
export const STYLE_ATTR = "data-navopath-custom-css";
export const STYLE_SCOPE_ATTR = "data-navopath-custom-css-scope";

const LOCKOUT_PROP_RE =
  /(?:^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?=\s*(?:;|!|$))|pointer-events\s*:\s*none)\b/gi;
// Consume comments and quoted text intact so only live imports have a capture.
const IMPORT_RE = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@import\s+([^;]+);/gi;
const ROOT_RE = /(?:^|[\s,(])(html|body|#root|\.df-app|\.df-header)(?=$|[\s.,#:[)])/i;

function isSafeHttpsImport(target: string): boolean {
  const m = target.trim().match(/^(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)|(?:"([^"]*)"|'([^']*)'))/i);
  return /^https:\/\//i.test((m?.[1] ?? m?.[2] ?? m?.[3] ?? m?.[4] ?? m?.[5] ?? "").trim());
}

/** Advance past a quoted string literal starting at `i` (inclusive). */
function skipQuoted(s: string, i: number): number {
  const q = s[i++];
  while (i < s.length) {
    if (s[i] === "\\") i += 2;
    else if (s[i++] === q) break;
  }
  return i;
}

function stripAndCheck(css: string) {
  let out = "", i = 0, depth = 0, extraBrace = false, unclosedComment = false;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(css, i);
      out += css.slice(i, end);
      i = end;
    } else if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      out += " ";
      if (end < 0) { unclosedComment = true; break; }
      i = end + 2;
    } else {
      if (ch === "{") depth += 1;
      else if (ch === "}") { if (depth === 0) extraBrace = true; else depth -= 1; }
      out += ch;
      i += 1;
    }
  }
  return { stripped: out, unclosedComment, unclosedBrace: depth > 0, extraBrace };
}

function splitTopLevel(input: string, sep: string): string[] {
  const parts: string[] = [];
  let start = 0, paren = 0, bracket = 0, i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '"' || ch === "'") { i = skipQuoted(input, i); continue; }
    if (ch === "(") paren += 1;
    else if (ch === ")" && paren > 0) paren -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]" && bracket > 0) bracket -= 1;
    else if (ch === sep && !paren && !bracket) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function rightmostCompound(selector: string): string {
  let paren = 0, bracket = 0, start = 0, i = 0;
  while (i < selector.length) {
    const ch = selector[i];
    if (ch === '"' || ch === "'") { i = skipQuoted(selector, i); continue; }
    if (ch === "(") paren += 1;
    else if (ch === ")" && paren > 0) paren -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]" && bracket > 0) bracket -= 1;
    else if (!paren && !bracket && (ch === ">" || ch === "+" || ch === "~" || /\s/.test(ch))) start = i + 1;
    i += 1;
  }
  return selector.slice(start).trim();
}

function compoundTargetsRoot(compound: string): string | null {
  const c = compound.replace(/::?[a-z-]+(?:\([^)]*\))?/gi, (m) => m.match(/^:(?:is|where)\((.+)\)$/i)?.[1] ?? "");
  const r = c.match(/\[\s*data-navo-region\s*=\s*["']?(toolbar|workspace)["']?\s*\]/i);
  if (r) return `[data-navo-region="${r[1].toLowerCase()}"]`;
  return c.match(ROOT_RE)?.[1]?.toLowerCase() ?? null;
}

function scanLockoutRisks(css: string, reasons: Set<string>): void {
  let i = 0;
  while (i < css.length) {
    let start = i, open = -1;
    while (i < css.length) {
      const ch = css[i];
      if (ch === '"' || ch === "'") { i = skipQuoted(css, i); continue; }
      if (ch === ";" || ch === "}") start = i + 1;
      else if (ch === "{") { open = i; break; }
      i += 1;
    }
    if (open < 0) break;
    const prelude = css.slice(start, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth > 0) {
      const ch = css[j];
      if (ch === '"' || ch === "'") { j = skipQuoted(css, j); continue; }
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, Math.max(open + 1, j - 1));
    if (prelude.startsWith("@")) {
      if (/^@(?:media|supports|layer|container|scope|document)\b/i.test(prelude)) scanLockoutRisks(body, reasons);
    } else if (prelude) {
      const hits = [...new Set(splitTopLevel(prelude, ",").map((s) => compoundTargetsRoot(rightmostCompound(s))).filter((x): x is string => Boolean(x)))];
      if (hits.length) {
        LOCKOUT_PROP_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = LOCKOUT_PROP_RE.exec(body)) !== null) {
          const decl = m[1].replace(/\s+/g, " ").toLowerCase();
          for (const target of hits) reasons.add(`${target} { ${decl} }`);
        }
      }
    }
    i = j;
  }
}

export function analyzeCustomCss(css: string): CssAnalysis {
  const source = typeof css === "string" ? css : "";
  const diagnostics: CssDiagnostic[] = [];
  const lockoutSet = new Set<string>();
  const oversized = source.length > MAX_SNIPPET_BYTES;
  if (oversized) diagnostics.push({ level: "error", code: "oversized", message: "Exceeds 64 KB limit / 超过 64 KB 上限" });

  let blocked = 0, hasHttps = false;
  const sanitizedCss = source.replace(IMPORT_RE, (full, target?: string) => {
    if (target === undefined) return full;
    if (isSafeHttpsImport(target)) { hasHttps = true; return full; }
    blocked += 1;
    return "";
  });
  if (blocked) diagnostics.push({ level: "warning", code: "unsafe-import", message: `Blocked ${blocked} non-HTTPS @import / 已拦截 ${blocked} 条非 HTTPS @import` });
  if (hasHttps) diagnostics.push({ level: "info", code: "https-import", message: "External HTTPS @import / 检测到外部 HTTPS @import" });

  const syntax = stripAndCheck(sanitizedCss);
  if (syntax.unclosedComment) diagnostics.push({ level: "error", code: "unclosed-comment", message: "Unclosed /* comment / 未闭合注释" });
  if (syntax.unclosedBrace) diagnostics.push({ level: "error", code: "unclosed-brace", message: "Unclosed { brace / 未闭合 {" });
  if (syntax.extraBrace) diagnostics.push({ level: "error", code: "extra-brace", message: "Unexpected } brace / 多余 }" });

  scanLockoutRisks(syntax.stripped, lockoutSet);
  const lockoutReasons = [...lockoutSet];
  if (lockoutReasons.length) {
    diagnostics.push({ level: "warning", code: "lockout-risk", message: `Lockout risk (${lockoutReasons.slice(0, 2).join(", ")}) / 可能锁定界面` });
  }
  return {
    sanitizedCss,
    diagnostics,
    isLockoutRisk: lockoutReasons.length > 0,
    lockoutReasons,
    hasSyntaxError: syntax.unclosedComment || syntax.unclosedBrace || syntax.extraBrace || oversized,
  };
}

export function normalizeSnippets(raw: unknown, scope: SnippetScope): CssSnippet[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), out: CssSnippet[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<CssSnippet>;
    const id = typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(r.id) ? r.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : "Untitled snippet",
      css: typeof r.css === "string" ? r.css.slice(0, MAX_SNIPPET_BYTES + 1024) : "",
      enabled: r.enabled === true,
      scope,
      updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : new Date(0).toISOString(),
    });
    if (out.length >= MAX_SNIPPETS) break;
  }
  return out;
}

export function mergeScopedSnippets(cloud: readonly CssSnippet[], device: readonly CssSnippet[]): CssSnippet[] {
  const seen = new Set<string>(), out: CssSnippet[] = [];
  for (const list of [cloud, device]) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (out.length >= MAX_SNIPPETS) return out;
    }
  }
  return out;
}

export function syncInjectedStyles(doc: Document, snippets: readonly CssSnippet[], suspended: boolean): void {
  const head = doc?.head;
  if (!head) return;
  const existing = new Map<string, HTMLStyleElement>();
  for (const node of Array.from(head.querySelectorAll(`style[${STYLE_ATTR}]`))) {
    const id = node.getAttribute(STYLE_ATTR);
    if (id) existing.set(id, node as HTMLStyleElement);
  }
  if (suspended) { for (const n of existing.values()) n.remove(); return; }
  const active = new Set<string>(), desired: HTMLStyleElement[] = [];
  for (const s of snippets) {
    if (!s.enabled) continue;
    const css = analyzeCustomCss(s.css).sanitizedCss;
    if (!css.trim()) continue;
    active.add(s.id);
    let el = existing.get(s.id);
    if (!el) { el = doc.createElement("style"); el.setAttribute(STYLE_ATTR, s.id); }
    el.setAttribute(STYLE_SCOPE_ATTR, s.scope);
    if (el.textContent !== css) el.textContent = css;
    desired.push(el);
  }
  for (const [id, n] of existing.entries()) if (!active.has(id)) n.remove();
  for (const n of desired) head.appendChild(n);
}

export function clearInjectedStyles(doc: Document): void {
  syncInjectedStyles(doc, [], true);
}
