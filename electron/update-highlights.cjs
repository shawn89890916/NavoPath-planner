const MAX_HIGHLIGHTS = 3;
const MAX_CHARS = { zh: 76, en: 126 };

// Plain text only. Release notes may contain Markdown; never send release markup
// to a renderer or reuse arbitrary URLs for the update dialog.
function plainText(value, max) {
  if (typeof value !== "string" || value.length > 4000) return "";
  const text = value
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]{0,500}>/g, "")
    .replace(/https?:\/\/[^\s）)]+/gi, "")
    .replace(/[`*_~]/g, "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if ([...text].length <= max) return text;
  let cut = [...text].slice(0, max - 1).join("").trimEnd();
  if (max === MAX_CHARS.en && cut.lastIndexOf(" ") >= max - 20) cut = cut.slice(0, cut.lastIndexOf(" "));
  return cut.replace(/[\s,;:，；：。]+$/, "") + "…";
}

function normalizeUpdateHighlights(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = {};
  for (const lang of ["zh", "en"]) {
    const entries = Array.isArray(value[lang]) ? value[lang].slice(0, 12) : [];
    result[lang] = [...new Set(entries.map(line => plainText(line, MAX_CHARS[lang])).filter(Boolean))].slice(0, MAX_HIGHLIGHTS);
  }
  return result.zh.length && result.en.length ? result : null;
}

function formatUpdateDetail(highlights, zh, { manualDownload = false } = {}) {
  const end = manualDownload
    ? (zh
      ? "确认后将在浏览器下载新版 macOS 安装包（.dmg），打开后拖入“应用程序”覆盖即可。"
      : "Confirm to download the new macOS installer (.dmg) in your browser, then drag NavoPath into Applications to replace it.")
    : (zh
      ? "确认后将自动下载并安装更新，完成后重启 NavoPath。"
      : "Confirm to download and install the update automatically, then restart NavoPath.");
  const lines = normalizeUpdateHighlights(highlights)?.[zh ? "zh" : "en"];
  if (!lines?.length) return end;
  return [zh ? "本次更新" : "What's new", ...lines.map(line => "• " + line), "", end].join("\n");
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

module.exports = { MAX_HIGHLIGHTS, normalizeUpdateHighlights, formatUpdateDetail, plainText, readInstalledHighlights };
