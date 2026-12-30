import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { gt } = require("semver");
const { MAX_HIGHLIGHTS, MAX_HIGHLIGHT_TOKENS, countHighlightTokens } = require("../electron/update-highlights.cjs");
const HIGHLIGHT_TOKEN_POLICY_SINCE = "2.2.3-beta.53";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CHANGELOG_PATH = path.join(REPO_ROOT, "CHANGELOG.md");
const DEFAULT_AUDIT_PATH = path.join(REPO_ROOT, "docs", "changelog-migration-audit.md");
const DEFAULT_AMENDMENTS_PATH = path.join(REPO_ROOT, "docs", "changelog-amendments.json");

export const H1_ZH = "# NavoPath 更新日志";
export const H1_EN = "# NavoPath Changelog";

export const CATEGORY_PAIRS = [
  { key: "Added", zh: "新增", en: "Added" },
  { key: "Improved", zh: "改进", en: "Improved" },
  { key: "Fixed", zh: "修复", en: "Fixed" },
  { key: "Security & Compatibility", zh: "安全与兼容性", en: "Security & Compatibility" },
  { key: "Deprecations & Migration", zh: "弃用与迁移", en: "Deprecations & Migration" },
];

const ZH_TO_CAT = new Map(CATEGORY_PAIRS.map((c, idx) => [c.zh, { ...c, order: idx }]));
const EN_TO_CAT = new Map(CATEGORY_PAIRS.map((c, idx) => [c.en, { ...c, order: idx }]));

const SEMVER_CORE = "(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)";
const DESKTOP_VERSION_RE = new RegExp(`^(?:${SEMVER_CORE}(?: Beta [1-9]\\d*)?|版本待核|Version TBD)$`);
const PKG_SEMVER_RE = new RegExp(`^${SEMVER_CORE}(?:-[0-9a-zA-Z.-]+)?$`);
const KEBAB_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function getShanghaiDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
}

export function hasMojibake(value) {
  return value.includes("\uFFFD") || /鏇存柊|鏂板姛|浠诲姟/.test(value);
}

export function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function desktopTagToDisplayVersion(tag) {
  const m = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-beta\.([1-9]\d*))?$/.exec(tag);
  if (!m) return null;
  return m[2] ? `${m[1]} Beta ${m[2]}` : m[1];
}

export function desktopDisplayVersionToSemver(version) {
  const m = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?: Beta ([1-9]\d*))?$/.exec(String(version || "").trim());
  if (!m) return null;
  return m[2] ? `${m[1]}-beta.${m[2]}` : m[1];
}

export function parseComponentHeading(heading, lang, date) {
  const trimmed = heading.trim();
  if (trimmed === "Web" || trimmed === "Cloud") {
    return { key: trimmed, type: trimmed, id: null, version: null, tbd: false };
  }
  const parts = trimmed.split(" · ");
  const kind = parts[0];
  if (kind === "Desktop") {
    if (parts.length !== 2) return null;
    const ver = parts[1];
    if (!DESKTOP_VERSION_RE.test(ver)) return null;
    if (ver === "版本待核" && lang !== "zh") return null;
    if (ver === "Version TBD" && lang !== "en") return null;
    const tbd = ver === "版本待核" || ver === "Version TBD";
    if (tbd && (date === "日期待核" || date === "Date TBD" || date >= "2026-12-03")) return null;
    const normVer = tbd ? "Version TBD" : ver;
    return { key: `Desktop · ${normVer}`, type: "Desktop", id: null, version: normVer, tbd };
  }
  if (kind === "Plugin" || kind === "Theme") {
    if (parts.length !== 3) return null;
    const [, id, ver] = parts;
    if (!KEBAB_ID_RE.test(id)) return null;
    const isTbd = (ver === "版本待核" && lang === "zh") || (ver === "Version TBD" && lang === "en");
    if (isTbd && (date === "日期待核" || date === "Date TBD" || date >= "2026-12-03")) return null;
    if (!isTbd && !PKG_SEMVER_RE.test(ver)) return null;
    const normVer = isTbd ? "Version TBD" : ver;
    return { key: `${kind} · ${id} · ${normVer}`, type: kind, id, version: normVer, tbd: isTbd };
  }
  if (kind === "Integration") {
    if (parts.length !== 2 && parts.length !== 3) return null;
    const id = parts[1];
    if (!KEBAB_ID_RE.test(id)) return null;
    if (parts.length === 2) {
      return { key: `Integration · ${id}`, type: "Integration", id, version: null, tbd: false };
    }
    const ver = parts[2];
    if (!PKG_SEMVER_RE.test(ver)) return null;
    return { key: `Integration · ${id} · ${ver}`, type: "Integration", id, version: ver, tbd: false };
  }
  return null;
}

export function parseChangelog(source) {
  const normalized = source.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const errors = [];

  const h1Indices = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("# ")) h1Indices.push(i);
  }
  if (h1Indices.length !== 2) {
    errors.push(`Expected exactly 2 H1 language partitions (${H1_ZH} and ${H1_EN}), found ${h1Indices.length}.`);
    return { zh: null, en: null, errors };
  }
  if (lines[h1Indices[0]] !== H1_ZH || lines[h1Indices[1]] !== H1_EN) {
    errors.push(`H1 partitions must be "${H1_ZH}" followed by "${H1_EN}".`);
    return { zh: null, en: null, errors };
  }
  for (let i = 0; i < h1Indices[0]; i++) {
    if (lines[i].trim() !== "") {
      errors.push(`Unexpected content before ${H1_ZH} at line ${i + 1}.`);
      break;
    }
  }

  function parsePartition(startLine, endLine, lang) {
    const dates = [];
    const seenDates = new Set();
    let curDate = null;
    let curComp = null;
    let curCat = null;
    let sawTbdDate = false;

    for (let i = startLine + 1; i < endLine; i++) {
      const line = lines[i];
      const lineNum = i + 1;
      if (line.trim() === "") continue;

      if (line.startsWith("## ")) {
        const heading = line.slice(3).trim();
        const isTbdDate = (lang === "zh" && heading === "日期待核") || (lang === "en" && heading === "Date TBD");
        if (!isTbdDate && !isValidCalendarDate(heading)) {
          errors.push(`Invalid H2 date "${heading}" in ${lang} section at line ${lineNum}.`);
          continue;
        }
        if (isTbdDate) {
          sawTbdDate = true;
        } else {
          if (sawTbdDate) errors.push(`Dated entry "${heading}" cannot appear after TBD date section at line ${lineNum}.`);
          const prevDated = [...dates].reverse().find((d) => d.date !== "Date TBD");
          if (prevDated && heading >= prevDated.date) {
            errors.push(`Dates in ${lang} section must be strictly descending: "${heading}" after "${prevDated.date}" at line ${lineNum}.`);
          }
        }
        const dateKey = isTbdDate ? "Date TBD" : heading;
        if (seenDates.has(dateKey)) {
          errors.push(`Duplicate H2 date "${heading}" in ${lang} section at line ${lineNum}.`);
        }
        seenDates.add(dateKey);
        if (curComp && curComp.categories.length === 0) {
          errors.push(`Component "${curComp.raw}" on ${curDate.raw} has no categories.`);
        }
        if (curCat && curCat.bullets.length === 0) {
          errors.push(`Empty category "${curCat.raw}" under ${curComp?.raw} on ${curDate?.raw}.`);
        }
        curDate = { date: dateKey, raw: heading, line: lineNum, components: [], seenComponents: new Set() };
        dates.push(curDate);
        curComp = null;
        curCat = null;
      } else if (line.startsWith("### ")) {
        if (!curDate) {
          errors.push(`Component heading "${line}" appears before any H2 date at line ${lineNum}.`);
          continue;
        }
        if (curCat && curCat.bullets.length === 0) {
          errors.push(`Empty category "${curCat.raw}" under ${curComp?.raw} on ${curDate.raw}.`);
        }
        if (curComp && curComp.categories.length === 0) {
          errors.push(`Component "${curComp.raw}" on ${curDate.raw} has no categories.`);
        }
        const raw = line.slice(4).trim();
        const parsed = parseComponentHeading(raw, lang, curDate.date);
        if (!parsed) {
          errors.push(`Invalid component heading "### ${raw}" in ${lang} on ${curDate.raw} (line ${lineNum}).`);
          curComp = null;
          curCat = null;
          continue;
        }
        if (curDate.seenComponents.has(parsed.key)) {
          errors.push(`Duplicate component "${raw}" on ${curDate.raw} in ${lang} (line ${lineNum}).`);
        }
        curDate.seenComponents.add(parsed.key);
        curComp = { ...parsed, raw, line: lineNum, categories: [], seenCategories: new Set(), lastOrder: -1 };
        curDate.components.push(curComp);
        curCat = null;
      } else if (line.startsWith("#### ")) {
        if (!curDate || !curComp) {
          errors.push(`Category heading "${line}" must appear inside an H3 component block at line ${lineNum}.`);
          continue;
        }
        if (curCat && curCat.bullets.length === 0) {
          errors.push(`Empty category "${curCat.raw}" under ${curComp.raw} on ${curDate.raw}.`);
        }
        const raw = line.slice(5).trim();
        const catInfo = (lang === "zh" ? ZH_TO_CAT : EN_TO_CAT).get(raw);
        if (!catInfo) {
          errors.push(`Invalid category "#### ${raw}" in ${lang} on ${curDate.raw} (line ${lineNum}).`);
          curCat = null;
          continue;
        }
        if (curComp.seenCategories.has(catInfo.key)) {
          errors.push(`Duplicate category "#### ${raw}" under ${curComp.raw} on ${curDate.raw} (line ${lineNum}).`);
        }
        if (catInfo.order < curComp.lastOrder) {
          errors.push(`Category "#### ${raw}" is out of canonical order under ${curComp.raw} on ${curDate.raw} (line ${lineNum}).`);
        }
        curComp.seenCategories.add(catInfo.key);
        curComp.lastOrder = catInfo.order;
        curCat = { key: catInfo.key, raw, line: lineNum, bullets: [], seenBullets: new Set() };
        curComp.categories.push(curCat);
      } else if (line.startsWith("- ")) {
        if (!curDate || !curComp || !curCat) {
          errors.push(`Bullet item at line ${lineNum} must be placed inside an H2 date, H3 component, and H4 category.`);
          continue;
        }
        const text = line.slice(2).trim();
        if (!text) {
          errors.push(`Empty bullet item at line ${lineNum}.`);
          continue;
        }
        if (curCat.seenBullets.has(text)) {
          errors.push(`Duplicate bullet in ${curDate.raw} / ${curComp.raw} / ${curCat.raw} at line ${lineNum}.`);
        }
        curCat.seenBullets.add(text);
        curCat.bullets.push(text);
      } else if (/^\s+- /.test(line)) {
        errors.push(`Nested sub-bullets are not permitted in Standard 1.0 (line ${lineNum}).`);
      } else {
        errors.push(`Unexpected line format at line ${lineNum}: "${line.slice(0, 60)}".`);
      }
    }

    if (curCat && curCat.bullets.length === 0) {
      errors.push(`Empty category "${curCat.raw}" under ${curComp?.raw} on ${curDate?.raw}.`);
    }
    if (curComp && curComp.categories.length === 0) {
      errors.push(`Component "${curComp.raw}" on ${curDate?.raw} has no categories.`);
    }
    for (const d of dates) {
      if (d.components.length === 0) {
        errors.push(`Date "${d.raw}" in ${lang} section has no component entries.`);
      }
    }
    return { dates };
  }

  const zh = parsePartition(h1Indices[0], h1Indices[1], "zh");
  const en = parsePartition(h1Indices[1], lines.length, "en");
  return { zh, en, errors };
}

function isReasonableEnglishBullet(text) {
  if (!/[A-Za-z]/.test(text)) return false;
  const hanCount = (text.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  return hanCount === 0 || (hanCount < 16 && hanCount * 3 < latinCount);
}

export function validateChangelog(source, options = {}) {
  if (hasMojibake(source)) {
    throw new Error("CHANGELOG.md contains mojibake and must be repaired before delivery.");
  }

  const parsed = parseChangelog(source);
  if (parsed.errors.length > 0) {
    throw new Error(`CHANGELOG.md validation failed:\n- ${parsed.errors.join("\n- ")}`);
  }

  const { zh, en } = parsed;
  const parityErrors = [];

  if (zh.dates.length !== en.dates.length) {
    parityErrors.push(`Date section count mismatch: ZH has ${zh.dates.length}, EN has ${en.dates.length}.`);
  }

  const enByDate = new Map(en.dates.map((d) => [d.date, d]));
  const zhByDate = new Map(zh.dates.map((d) => [d.date, d]));

  for (let i = 0; i < Math.min(zh.dates.length, en.dates.length); i++) {
    if (zh.dates[i].date !== en.dates[i].date) {
      parityErrors.push(`Date order mismatch at index ${i}: ZH "${zh.dates[i].raw}" vs EN "${en.dates[i].raw}".`);
    }
  }

  for (const zDate of zh.dates) {
    const eDate = enByDate.get(zDate.date);
    if (!eDate) {
      parityErrors.push(`Date "${zDate.raw}" in ZH is missing from EN.`);
      continue;
    }
    const eComps = new Map(eDate.components.map((c) => [c.key, c]));
    const zComps = new Map(zDate.components.map((c) => [c.key, c]));

    for (const zComp of zDate.components) {
      const eComp = eComps.get(zComp.key);
      if (!eComp) {
        parityErrors.push(`Component "${zComp.raw}" on ${zDate.date} in ZH is missing from EN.`);
        continue;
      }
      const eCats = new Map(eComp.categories.map((c) => [c.key, c]));
      const zCats = new Map(zComp.categories.map((c) => [c.key, c]));

      for (const zCat of zComp.categories) {
        const eCat = eCats.get(zCat.key);
        if (!eCat) {
          parityErrors.push(`Category "${zCat.raw}" under ${zComp.key} on ${zDate.date} in ZH is missing from EN.`);
          continue;
        }
        if (zCat.bullets.length !== eCat.bullets.length) {
          parityErrors.push(
            `Bullet count mismatch on ${zDate.date} / ${zComp.key} / ${zCat.key}: ZH has ${zCat.bullets.length}, EN has ${eCat.bullets.length}.`,
          );
          continue;
        }
        for (let b = 0; b < zCat.bullets.length; b++) {
          const zText = zCat.bullets[b];
          const eText = eCat.bullets[b];
          if (zText === eText) {
            parityErrors.push(`Untranslated identical ZH/EN bullet on ${zDate.date} / ${zComp.key} / ${zCat.key}: "${zText.slice(0, 60)}".`);
          }
          if (!/\p{Script=Han}/u.test(zText)) {
            parityErrors.push(`ZH bullet lacks Chinese characters on ${zDate.date} / ${zComp.key} / ${zCat.key}: "${zText.slice(0, 60)}".`);
          }
          if (!isReasonableEnglishBullet(eText)) {
            parityErrors.push(`EN bullet appears untranslated on ${zDate.date} / ${zComp.key} / ${zCat.key}: "${eText.slice(0, 60)}".`);
          }
        }
      }
      for (const eCat of eComp.categories) {
        if (!zCats.has(eCat.key)) {
          parityErrors.push(`Category "${eCat.raw}" under ${eComp.key} on ${zDate.date} in EN is missing from ZH.`);
        }
      }
    }
    for (const eComp of eDate.components) {
      if (!zComps.has(eComp.key)) {
        parityErrors.push(`Component "${eComp.raw}" on ${zDate.date} in EN is missing from ZH.`);
      }
    }
  }
  for (const eDate of en.dates) {
    if (!zhByDate.has(eDate.date)) {
      parityErrors.push(`Date "${eDate.raw}" in EN is missing from ZH.`);
    }
  }

  if (parityErrors.length > 0) {
    throw new Error(`CHANGELOG.md bilingual parity check failed:\n- ${parityErrors.join("\n- ")}`);
  }

  const highlightErrors = [];
  for (const zDate of zh.dates) {
    const eDate = enByDate.get(zDate.date);
    if (!eDate) continue;
    const eComps = new Map(eDate.components.map((c) => [c.key, c]));
    for (const zComp of zDate.components) {
      if (zComp.type !== "Desktop" || zComp.tbd) continue;
      const semverVer = desktopDisplayVersionToSemver(zComp.version);
      if (!semverVer || !gt(semverVer, HIGHLIGHT_TOKEN_POLICY_SINCE)) continue;
      const eComp = eComps.get(zComp.key);
      if (!eComp) continue;
      const candidates = selectDesktopHighlightsFromEntry(zComp, eComp, MAX_HIGHLIGHTS);
      for (const lang of ["zh", "en"]) {
        for (const bullet of candidates[lang]) {
          const tokenCount = countHighlightTokens(bullet);
          if (tokenCount > MAX_HIGHLIGHT_TOKENS) {
            highlightErrors.push(
              `In-app update highlight under ${zComp.raw} (${lang.toUpperCase()}) exceeds ${MAX_HIGHLIGHT_TOKENS} tokens (${tokenCount} tokens): "${bullet.slice(0, 60)}".`,
            );
          }
        }
      }
    }
  }
  if (highlightErrors.length > 0) {
    throw new Error(`CHANGELOG.md in-app update highlight check failed:\n- ${highlightErrors.join("\n- ")}`);
  }

  if (options.requireDate) {
    const reqDate = options.requireDate === "today" ? getShanghaiDate() : options.requireDate;
    if (!zhByDate.has(reqDate) || !enByDate.has(reqDate)) {
      throw new Error(`CHANGELOG.md must contain mirrored Chinese and English entries for ${reqDate}.`);
    }
  }

  if (options.releaseTarget) {
    verifyReleaseEntry(parsed, options.releaseTarget);
  }

  return parsed;
}

export function verifyReleaseEntry(parsed, { tag, packageVersion, pluginManifest } = {}) {
  if (!tag) throw new Error("Release verification requires a tag.");
  if (tag.startsWith("v")) {
    const displayVersion = desktopTagToDisplayVersion(tag);
    if (!displayVersion) throw new Error(`Invalid Desktop release tag "${tag}".`);
    if (packageVersion && tag !== `v${packageVersion}`) {
      throw new Error(`Desktop release tag "${tag}" does not match package.json version "${packageVersion}".`);
    }
    const targetKey = `Desktop · ${displayVersion}`;
    const zhHit = findComponentAcrossDates(parsed.zh, targetKey);
    const enHit = findComponentAcrossDates(parsed.en, targetKey);
    if (!zhHit || !enHit) {
      throw new Error(`CHANGELOG.md is missing mirrored entry for "${targetKey}" (tag ${tag}).`);
    }
    return { componentKey: targetKey, zh: zhHit, en: enHit };
  }

  const pluginMatch = /^plugin-v2\/([a-z0-9-]+)\/v(.+)$/.exec(tag);
  if (pluginMatch) {
    const [, id, version] = pluginMatch;
    if (pluginManifest) {
      if (pluginManifest.id !== id || pluginManifest.version !== version) {
        throw new Error(
          `Plugin release tag "${tag}" does not match manifest (${pluginManifest.id}@${pluginManifest.version}).`,
        );
      }
    }
    const targetKey = `Plugin · ${id} · ${version}`;
    const zhHit = findComponentAcrossDates(parsed.zh, targetKey);
    const enHit = findComponentAcrossDates(parsed.en, targetKey);
    if (!zhHit || !enHit) {
      throw new Error(`CHANGELOG.md is missing mirrored entry for "${targetKey}" (tag ${tag}).`);
    }
    return { componentKey: targetKey, zh: zhHit, en: enHit };
  }

  throw new Error(`Unsupported release tag format "${tag}".`);
}

function findComponentAcrossDates(partition, componentKey) {
  for (const d of partition.dates) {
    const comp = d.components.find((c) => c.key === componentKey);
    if (comp) return { date: d.date, component: comp };
  }
  return null;
}

// One point per category before taking another from the same category.
function selectDesktopHighlightsFromEntry(zhComponent, enComponent, limit = 12) {
  const result = {};
  const priority = ["Security & Compatibility", "Added", "Fixed", "Improved"];
  const rank = name => { const i = priority.indexOf(name); return i < 0 ? priority.length : i; };
  for (const [lang, comp] of [["zh", zhComponent], ["en", enComponent]]) {
    const groups = [...comp.categories].sort((a, b) => rank(a.key) - rank(b.key));
    result[lang] = [];
    const length = Math.max(0, ...groups.map(group => group.bullets.length));
    for (let i = 0; i < length && result[lang].length < limit; i++) {
      for (const group of groups) {
        if (group.bullets[i] && result[lang].length < limit) result[lang].push(group.bullets[i]);
      }
    }
  }
  return result;
}

export function extractDesktopHighlightCandidates(source, tag) {
  const entry = verifyReleaseEntry(validateChangelog(source), { tag });
  return selectDesktopHighlightsFromEntry(entry.zh.component, entry.en.component, 12);
}

export function extractDesktopReleaseNotes(source, tag, options = {}) {
  const parsed = validateChangelog(source);
  const { zh, en } = verifyReleaseEntry(parsed, { tag, packageVersion: options.packageVersion });
  const lines = [
    `## NavoPath ${zh.component.version}`,
    "",
    `### 中文（${zh.date}）`,
    "",
  ];
  for (const cat of zh.component.categories) {
    lines.push(`#### ${cat.raw}`, "");
    for (const b of cat.bullets) lines.push(`- ${b}`);
    lines.push("");
  }
  lines.push(`### English (${en.date})`, "");
  for (const cat of en.component.categories) {
    lines.push(`#### ${cat.raw}`, "");
    for (const b of cat.bullets) lines.push(`- ${b}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function extractPluginReleaseNotes(source, id, version) {
  const parsed = validateChangelog(source);
  const { zh, en } = verifyReleaseEntry(parsed, { tag: `plugin-v2/${id}/v${version}` });
  const lines = [`## ${version}`, "", "### 中文", ""];
  for (const cat of zh.component.categories) {
    for (const b of cat.bullets) lines.push(`- ${b}`);
  }
  lines.push("", "### English", "");
  for (const cat of en.component.categories) {
    for (const b of cat.bullets) lines.push(`- ${b}`);
  }
  return lines.join("\n").trimEnd() + "\n";
}

function buildHistoricalIndex(parsed, today) {
  // Map<date, Map<componentKey, Map<catKey, Array<{zh, en}>>>>
  const index = new Map();
  const enDateMap = new Map(parsed.en.dates.map((d) => [d.date, d]));
  for (const zDate of parsed.zh.dates) {
    if (zDate.date !== "Date TBD" && zDate.date >= today) continue;
    const eDate = enDateMap.get(zDate.date);
    const compMap = new Map();
    index.set(zDate.date, compMap);
    const eCompMap = new Map(eDate.components.map((c) => [c.key, c]));
    for (const zComp of zDate.components) {
      const eComp = eCompMap.get(zComp.key);
      const catMap = new Map();
      compMap.set(zComp.key, catMap);
      const eCatMap = new Map(eComp.categories.map((c) => [c.key, c]));
      for (const zCat of zComp.categories) {
        const eCat = eCatMap.get(zCat.key);
        const pairs = zCat.bullets.map((zb, idx) => ({ zh: zb, en: eCat.bullets[idx] }));
        catMap.set(zCat.key, pairs);
      }
    }
  }
  return index;
}

export function checkHistoryProtection(currentSource, baselineSource, options = {}) {
  const today = options.today || getShanghaiDate();
  const currentParsed = validateChangelog(currentSource);
  const amendments = options.amendments || [];

  let baselineParsed;
  try {
    baselineParsed = validateChangelog(baselineSource);
  } catch {
    if (options.auditMigration && options.hasAuditManifest) {
      return { mode: "one-time-migration", verified: true };
    }
    throw new Error(
      "CHANGELOG.md baseline does not conform to Standard 1.0; historical migration requires --audit-migration with docs/changelog-migration-audit.md.",
    );
  }

  if (options.auditMigration && !options.auditMigrationIfLegacy) {
    throw new Error(
      "One-time migration mode cannot be used once the baseline already conforms to NavoPath Changelog Standard 1.0.",
    );
  }

  const baseIdx = buildHistoricalIndex(baselineParsed, today);
  const curIdx = buildHistoricalIndex(currentParsed, today);

  for (const a of amendments) {
    if (!a || typeof a.date !== "string" || typeof a.component !== "string" || typeof a.source !== "string" || !a.source.trim()) {
      throw new Error("Every historical amendment entry must specify date, component, and a non-empty source.");
    }
  }

  const isAmended = (date, component) =>
    amendments.some((a) => a.date === date && a.component === component && a.source.trim().length > 0);

  for (const [date, baseComps] of baseIdx) {
    const curComps = curIdx.get(date);
    if (!curComps) {
      if (isAmended(date, "*")) continue;
      throw new Error(`CHANGELOG.md entries before today are immutable (historical date "${date}" was removed).`);
    }
    for (const [compKey, baseCats] of baseComps) {
      if (isAmended(date, compKey)) continue;
      const curCats = curComps.get(compKey);
      if (!curCats) {
        throw new Error(`CHANGELOG.md entries before today are immutable (${date} / ${compKey} was removed).`);
      }
      for (const [catKey, basePairs] of baseCats) {
        const curPairs = curCats.get(catKey);
        if (!curPairs) {
          throw new Error(`CHANGELOG.md entries before today are immutable (${date} / ${compKey} / ${catKey} was removed).`);
        }
        for (const pair of basePairs) {
          const found = curPairs.some((cp) => cp.zh === pair.zh && cp.en === pair.en);
          if (!found) {
            throw new Error(
              `CHANGELOG.md entries before today are immutable (${date} / ${compKey} / ${catKey} modified or deleted: "${pair.zh.slice(0, 40)}").`,
            );
          }
        }
      }
    }
  }

  return { mode: "standard-protected", verified: true };
}

export function compactChangelog(source) {
  return (
    source
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/g, ""))
      .filter((line, index, lines) => !line.startsWith("- ") || line !== lines[index - 1])
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trimEnd() + "\n"
  );
}

function decodeBaseline(value) {
  try {
    const iconv = require("iconv-lite");
    const gbkBytes = iconv.encode(value, "gbk");
    return iconv.decode(gbkBytes, "utf-8", { stripBOM: true });
  } catch {
    return value;
  }
}

export function readBaselineFromGit(baselineRef = "HEAD^", cwd = REPO_ROOT) {
  try {
    execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, stdio: "ignore" });
  } catch {
    return null;
  }
  let baseline;
  try {
    baseline = execFileSync("git", ["show", `${baselineRef}:CHANGELOG.md`], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\r\n/g, "\n");
  } catch {
    throw new Error(`Unable to load CHANGELOG baseline "${baselineRef}"; history protection requires an explicit, available base commit.`);
  }
  if (hasMojibake(baseline)) {
    baseline = decodeBaseline(baseline);
  }
  return baseline;
}

function readAmendments() {
  if (!fs.existsSync(DEFAULT_AMENDMENTS_PATH)) return [];
  const raw = JSON.parse(fs.readFileSync(DEFAULT_AMENDMENTS_PATH, "utf8"));
  if (!Array.isArray(raw)) throw new Error("docs/changelog-amendments.json must be a JSON array.");
  return raw;
}

const USER_VISIBLE_PREFIX_RE =
  /^(src|shared|electron|functions|supabase|mcp-worker|plugin-previews|community-plugins|integrations|sync-bridge|public)\//i;
const EXCLUDED_CHANGE_PATH_RE =
  /(^|\/)(__tests__|__mocks__|fixtures|test-fixtures)\/|^src\/test\/|\.(test|spec|node-test)\.[cm]?[jt]sx?$|\.md$|(^|\/)(vitest\.config|tsconfig|playwright\.config)/i;

export function requiresChangelogForChangedFiles(files) {
  return files.some((rawPath) => {
    const normalized = String(rawPath || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized) return false;
    if (EXCLUDED_CHANGE_PATH_RE.test(normalized)) return false;
    return USER_VISIBLE_PREFIX_RE.test(normalized) || normalized === "index.html";
  });
}

export function checkChangelogDiff(files) {
  if (!requiresChangelogForChangedFiles(files)) return;
  const hasRootChangelog = files.some(
    (rawPath) => String(rawPath || "").trim().replace(/\\/g, "/").replace(/^\.\//, "") === "CHANGELOG.md",
  );
  if (!hasRootChangelog) {
    throw new Error("User-visible product or extension changes require updating root CHANGELOG.md.");
  }
}

export function extractDeploySummary(source, targetDate) {
  const parsed = validateChangelog(source);
  const date = targetDate || parsed.zh.dates[0]?.date;
  if (!date) {
    throw new Error("CHANGELOG.md does not contain any release dates.");
  }
  const zhSection = parsed.zh.dates.find((entry) => entry.date === date);
  const enSection = parsed.en.dates.find((entry) => entry.date === date);
  if (!zhSection || !enSection) {
    throw new Error(`CHANGELOG.md does not contain mirrored date section ${date}.`);
  }
  const renderDeployBlock = (section, headingLabel) => {
    const relevant = section.components.filter((comp) => comp.type === "Web" || comp.type === "Cloud");
    if (relevant.length === 0) {
      return [headingLabel, "", "- No dedicated Web or Cloud entries recorded on this date.", ""].join("\n");
    }
    const lines = [headingLabel, ""];
    for (const comp of relevant) {
      lines.push(`#### ${comp.raw}`, "");
      for (const cat of comp.categories) {
        lines.push(`##### ${cat.raw}`, "");
        for (const bullet of cat.bullets) lines.push(`- ${bullet}`);
        lines.push("");
      }
    }
    return lines.join("\n");
  };
  return [
    `## NavoPath Web / Cloud Deployment (${date})`,
    "",
    renderDeployBlock(zhSection, "### 中文"),
    renderDeployBlock(enSection, "### English"),
  ].join("\n").trimEnd() + "\n";
}

function writeCliOutput(content, outPath) {
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), content, "utf8");
    return;
  }
  process.stdout.write(content);
}

export function readChangedFilesFromGit(rangeSpec = "HEAD^..HEAD", cwd = REPO_ROOT) {
  const range = rangeSpec && rangeSpec !== "true" ? rangeSpec : "HEAD^..HEAD";
  const rangeBase = range.split(/\.\.\.?/)[0];
  try {
    execFileSync("git", ["rev-parse", "--verify", `${rangeBase}^{commit}`], { cwd, stdio: "ignore" });
  } catch {
    throw new Error(`Unable to determine changed files from "${range}"; the diff base is unavailable (the checkout may be shallow).`);
  }
  const diffArgs = range.includes("..") ? ["diff", "--name-only", range] : ["diff", "--name-only", range, "HEAD"];
  const output = execFileSync("git", diffArgs, { cwd, encoding: "utf8" });
  return output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function runCli() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes("--check");
  const auditMigration = args.includes("--audit-migration");
  const auditMigrationIfLegacy = args.includes("--audit-migration-if-legacy");
  const requireDateArg = args.find((a) => a.startsWith("--require-date="))?.split("=")[1];
  const releaseTagArg = args.find((a) => a.startsWith("--release-tag="))?.split("=")[1];
  const packageVersionArg = args.find((a) => a.startsWith("--package-version="))?.split("=")[1];
  const outArg = args.find((a) => a.startsWith("--out="))?.split("=")[1];
  const extractDesktopArg = args.find((a) => a.startsWith("--extract-desktop="))?.split("=")[1];
  const extractPluginArg = args.find((a) => a.startsWith("--extract-plugin="))?.split("=")[1];
  const extractDeployArg = args.find((a) => a === "--extract-deploy-summary" || a.startsWith("--extract-deploy-summary="));
  const checkDiffArg = args.find((a) => a === "--check-diff" || a.startsWith("--check-diff="));
  const baselineRefArg = args.find((a) => a.startsWith("--baseline-ref="))?.slice("--baseline-ref=".length);

  const source = fs.readFileSync(DEFAULT_CHANGELOG_PATH, "utf8").replace(/\r\n/g, "\n");

  if (extractDesktopArg) {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    const notes = extractDesktopReleaseNotes(source, extractDesktopArg, {
      packageVersion: packageVersionArg ?? pkg.version,
    });
    writeCliOutput(notes, outArg);
    return;
  }
  if (extractPluginArg) {
    const [id, version] = extractPluginArg.split("@");
    if (!id || !version) throw new Error("Use --extract-plugin=<id>@<version>");
    writeCliOutput(extractPluginReleaseNotes(source, id, version), outArg);
    return;
  }
  if (extractDeployArg) {
    const targetDate = extractDeployArg.includes("=") ? extractDeployArg.split("=")[1] : undefined;
    writeCliOutput(extractDeploySummary(source, targetDate), outArg);
    return;
  }

  let releaseTarget;
  if (releaseTagArg) {
    if (releaseTagArg.startsWith("v")) {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
      releaseTarget = { tag: releaseTagArg, packageVersion: packageVersionArg ?? pkg.version };
    } else {
      const m = /^plugin-v2\/([a-z0-9-]+)\/v(.+)$/.exec(releaseTagArg);
      const manifestPath = m ? path.join(REPO_ROOT, "plugin-previews", m[1], "manifest.json") : null;
      const pluginManifest = manifestPath && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : undefined;
      releaseTarget = { tag: releaseTagArg, pluginManifest };
    }
  }

  validateChangelog(source, { requireDate: requireDateArg, releaseTarget });

  if (checkDiffArg) {
    const rangeSpec = checkDiffArg.includes("=") ? checkDiffArg.split("=")[1] : undefined;
    const changedFiles = readChangedFilesFromGit(rangeSpec);
    checkChangelogDiff(changedFiles);
  }

  try {
    const baseline = readBaselineFromGit(baselineRefArg || "HEAD^");
    if (baseline !== null) {
      checkHistoryProtection(source, baseline, {
        auditMigration: auditMigration || auditMigrationIfLegacy,
        auditMigrationIfLegacy,
        hasAuditManifest: fs.existsSync(DEFAULT_AUDIT_PATH),
        amendments: readAmendments(),
      });
    }
  } catch (error) {
    if (error instanceof Error && (
      error.message.includes("immutable") ||
      error.message.includes("migration") ||
      error.message.includes("amendment") ||
      error.message.includes("Standard 1.0") ||
      error.message.includes("baseline")
    )) {
      throw error;
    }
    // Allow structural checks when running inside a git-less source archive.
  }

  const compact = compactChangelog(source);
  if (checkOnly && compact !== source) {
    throw new Error("Run node scripts/changelog-maintain.mjs to compact trailing whitespace or duplicate lines.");
  }
  if (!checkOnly) {
    fs.writeFileSync(DEFAULT_CHANGELOG_PATH, compact, "utf8");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
