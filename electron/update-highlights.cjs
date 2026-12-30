const MAX_HIGHLIGHTS = 3;
const MAX_HIGHLIGHT_TOKENS = 20;
const HIGHLIGHT_TOKEN_RE = /\p{Script=Han}|[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)?|[^\s]/gu;

// Plain text only. Release notes may contain Markdown; never send release markup
// to a renderer or reuse arbitrary URLs for the update dialog.
function sanitizePlainText(value) {
  if (typeof value !== "string" || value.length > 4000) return "";
  return value
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]{0,500}>/g, "")
    .replace(/https?:\/\/[^\s）)]+/gi, "")
    .replace(/[`*_~]/g, "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countHighlightTokens(value) {
  const text = sanitizePlainText(value);
  return text ? (text.match(HIGHLIGHT_TOKEN_RE) || []).length : 0;
}

function plainText(value, maxTokens = MAX_HIGHLIGHT_TOKENS) {
  const text = sanitizePlainText(value);
  if (!text) return "";
  const matches = Array.from(text.matchAll(HIGHLIGHT_TOKEN_RE));
  if (matches.length <= maxTokens) return text;
  const keepCount = Math.max(1, maxTokens - 1);
  const last = matches[keepCount - 1];
  const cut = text.slice(0, last.index + last[0].length).replace(/[\s,;:，；：。、\-–—/]+$/, "");
  return cut + "…";
}

function normalizeUpdateHighlights(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = {};
  for (const lang of ["zh", "en"]) {
    const entries = Array.isArray(value[lang]) ? value[lang].slice(0, 12) : [];
    result[lang] = [...new Set(entries.map(line => plainText(line, MAX_HIGHLIGHT_TOKENS)).filter(Boolean))].slice(0, MAX_HIGHLIGHTS);
  }
  return result.zh.length && result.en.length ? result : null;
}

function readInstalledHighlights(raw, version) {
  if (typeof raw !== "string" || raw.length > 8192) return null;
  try {
    const notes = JSON.parse(raw);
    return notes?.version === version ? normalizeUpdateHighlights(notes.highlights) : null;
  } catch {
    return null;
  }
}

module.exports = {
  MAX_HIGHLIGHTS,
  MAX_HIGHLIGHT_TOKENS,
  countHighlightTokens,
  normalizeUpdateHighlights,
  plainText,
  readInstalledHighlights,
  sanitizePlainText,
};
