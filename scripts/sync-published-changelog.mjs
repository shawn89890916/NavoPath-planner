import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATEGORY_PAIRS,
  H1_EN,
  H1_ZH,
  compactChangelog,
  desktopTagToDisplayVersion,
  getShanghaiDate,
  isValidCalendarDate,
  validateChangelog,
} from "./changelog-maintain.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CHANGELOG_PATH = path.join(REPO_ROOT, "CHANGELOG.md");
const DEFAULT_INDEX_PATH = path.join(REPO_ROOT, "src", "changelogReleaseIndex.ts");
const DEFAULT_REPO = "shawn89890916/NavoPath-planner";

const DESKTOP_TAG_RE = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-beta\.([1-9]\d*))?$/;
const BINARY_ASSET_RE = /\.(exe|dmg)$/i;
const HAN_RE = /\p{Script=Han}/u;

const CAT_BY_ZH = new Map(CATEGORY_PAIRS.map((pair, order) => [pair.zh, { ...pair, order }]));
const CAT_BY_EN = new Map(CATEGORY_PAIRS.map((pair, order) => [pair.en, { ...pair, order }]));

function resolveAuthToken() {
  const envToken = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  if (envToken) return envToken;
  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export async function fetchGitHubReleases({
  repo = process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
  token = resolveAuthToken(),
  maxPages = 20,
} = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "navopath-changelog-sync",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const url = `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`;
    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`GitHub Releases API returned ${response.status} for page ${page}.`);
    }
    const items = await response.json();
    if (!Array.isArray(items)) {
      throw new Error(`Unexpected GitHub Releases API response for page ${page}.`);
    }
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

export function filterVerifiedDesktopReleases(releases) {
  const seen = new Set();
  const verified = [];

  for (const release of releases || []) {
    if (!release || release.draft !== false) continue;
    const tag = typeof release.tag_name === "string" ? release.tag_name.trim() : "";
    const match = DESKTOP_TAG_RE.exec(tag);
    if (!match) continue;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const hasBinary = assets.some(
      (asset) => typeof asset?.name === "string" && BINARY_ASSET_RE.test(asset.name),
    );
    if (!hasBinary) continue;

    const version = match[2] ? `${match[1]}-beta.${match[2]}` : match[1];
    if (seen.has(version)) continue;
    seen.add(version);

    const displayVersion = desktopTagToDisplayVersion(tag);
    if (!displayVersion) continue;

    verified.push({
      tag,
      version,
      displayVersion,
      componentKey: `Desktop · ${displayVersion}`,
      publishedAt: release.published_at || release.created_at || "",
      body: typeof release.body === "string" ? release.body : "",
    });
  }

  return verified.sort((a, b) => compareDesktopVersions(b.version, a.version));
}

function parseDesktopVersionParts(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    beta: m[4] ? Number(m[4]) : Number.POSITIVE_INFINITY,
  };
}

export function compareDesktopVersions(a, b) {
  const pa = parseDesktopVersionParts(a);
  const pb = parseDesktopVersionParts(b);
  if (!pa || !pb) return a.localeCompare(b);
  return (
    pa.major - pb.major ||
    pa.minor - pb.minor ||
    pa.patch - pb.patch ||
    pa.beta - pb.beta
  );
}

function expandRanges(rangeText) {
  const result = [];
  for (const raw of String(rangeText || "").split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const [startRaw, endRaw] = part.split("-");
    const start = Number(startRaw);
    const end = endRaw === undefined ? start : Number(endRaw);
    if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) {
      throw new Error(`Invalid numeric range "${part}" in changelogReleaseIndex.ts.`);
    }
    for (let n = start; n <= end; n += 1) result.push(n);
  }
  return result;
}

export function formatRanges(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const ranges = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    const n = sorted[i];
    if (n === end + 1) {
      end = n;
    } else {
      ranges.push(start === end ? String(start) : `${start}-${end}`);
      start = n;
      end = n;
    }
  }
  ranges.push(start === end ? String(start) : `${start}-${end}`);
  return ranges.join(",");
}

function compareSeriesKeys(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function parseRecordBlock(source, constName) {
  const re = new RegExp(`const ${constName}: Record<string, string> = \\{([\\s\\S]*?)\\};`);
  const match = re.exec(source);
  if (!match) throw new Error(`Could not locate "${constName}" in src/changelogReleaseIndex.ts.`);
  const map = new Map();
  for (const lineMatch of match[1].matchAll(/"([^"]+)":\s*"([^"]+)"/g)) {
    map.set(lineMatch[1], new Set(expandRanges(lineMatch[2])));
  }
  return { map, match };
}

function parseArchivedVersions(source) {
  const match = /export const archivedDesktopReleases = \[([\s\S]*?)\] as const;/.exec(source);
  if (!match) return new Set();
  const versions = new Set();
  for (const entryMatch of match[1].matchAll(/\[\s*"([^"]+)"/g)) {
    versions.add(entryMatch[1]);
  }
  return versions;
}

export function parseReleaseIndex(source) {
  const normalized = source.replace(/\r\n/g, "\n");
  const { map: stableMap } = parseRecordBlock(normalized, "stablePatches");
  const { map: betaMap } = parseRecordBlock(normalized, "betaNumbers");
  const archivedVersions = parseArchivedVersions(normalized);

  const versions = new Set();
  for (const [series, patches] of stableMap) {
    for (const patch of patches) versions.add(`${series}.${patch}`);
  }
  for (const [series, betas] of betaMap) {
    for (const beta of betas) versions.add(`${series}-beta.${beta}`);
  }

  return { stableMap, betaMap, archivedVersions, versions };
}

function serializeRecordBlock(constName, map) {
  const entries = [...map.entries()]
    .sort(([a], [b]) => compareSeriesKeys(a, b))
    .map(([series, nums]) => `  "${series}": "${formatRanges(nums)}",`);
  return `const ${constName}: Record<string, string> = {\n${entries.join("\n")}\n};`;
}

export function updateReleaseIndexSource(source, verifiedReleases, { today = getShanghaiDate() } = {}) {
  const normalized = source.replace(/\r\n/g, "\n");
  const { stableMap, betaMap, versions } = parseReleaseIndex(normalized);
  const missingInIndex = [];

  for (const rel of verifiedReleases) {
    if (versions.has(rel.version)) continue;
    missingInIndex.push(rel.version);
    versions.add(rel.version);

    const m = /^(\d+\.\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(rel.version);
    if (!m) continue;
    if (m[3]) {
      const series = `${m[1]}.${m[2]}`;
      if (!betaMap.has(series)) betaMap.set(series, new Set());
      betaMap.get(series).add(Number(m[3]));
    } else {
      const series = m[1];
      if (!stableMap.has(series)) stableMap.set(series, new Set());
      stableMap.get(series).add(Number(m[2]));
    }
  }

  missingInIndex.sort(compareDesktopVersions);
  if (missingInIndex.length === 0) {
    return { source: normalized, missingInIndex, versions };
  }

  let updated = normalized
    .replace(
      /const stablePatches: Record<string, string> = \{[\s\S]*?\};/,
      serializeRecordBlock("stablePatches", stableMap),
    )
    .replace(
      /const betaNumbers: Record<string, string> = \{[\s\S]*?\};/,
      serializeRecordBlock("betaNumbers", betaMap),
    )
    .replace(
      /^(\/\/ Verified public GitHub Desktop releases \()\d{4}-\d{2}-\d{2}(\),)/m,
      `$1${today}$2`,
    );

  return { source: updated, missingInIndex, versions };
}

function isReasonableEnglishBullet(text) {
  if (!/[A-Za-z]/.test(text)) return false;
  const hanCount = (text.match(/\p{Script=Han}/gu) || []).length;
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  return hanCount === 0 || (hanCount < 16 && hanCount * 3 < latinCount);
}

function parseCategorySections(lines, catLookup) {
  const categories = new Map();
  let current = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#### ")) {
      const name = line.slice(5).trim();
      const cat = catLookup.get(name);
      if (!cat) return null;
      current = categories.get(cat.key) ?? { ...cat, bullets: [] };
      categories.set(cat.key, current);
      continue;
    }
    if (line.startsWith("- ")) {
      if (!current) return null;
      const text = line.slice(2).replace(/\s+/g, " ").trim();
      if (text) current.bullets.push(text);
    }
  }
  return categories;
}

function parseStandardReleaseBody(body, fallbackDate) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  const zhHeadingRe = /^###\s+中文\s*[（(]\s*(\d{4}-\d{2}-\d{2})\s*[)）]\s*$/;
  const enHeadingRe = /^###\s+English\s*[（(]\s*(\d{4}-\d{2}-\d{2})\s*[)）]\s*$/;

  const zhIdx = lines.findIndex((line) => zhHeadingRe.test(line.trim()));
  const enIdx = lines.findIndex((line) => enHeadingRe.test(line.trim()));
  if (zhIdx === -1 || enIdx === -1) return null;

  const zhDateMatch = zhHeadingRe.exec(lines[zhIdx].trim());
  const enDateMatch = enHeadingRe.exec(lines[enIdx].trim());
  const date = isValidCalendarDate(zhDateMatch?.[1])
    ? zhDateMatch[1]
    : isValidCalendarDate(enDateMatch?.[1])
      ? enDateMatch[1]
      : fallbackDate;
  if (!isValidCalendarDate(date)) return null;

  const zhEnd = enIdx > zhIdx ? enIdx : lines.length;
  const enEnd = zhIdx > enIdx ? zhIdx : lines.length;
  const zhCats = parseCategorySections(lines.slice(zhIdx + 1, zhEnd), CAT_BY_ZH);
  const enCats = parseCategorySections(lines.slice(enIdx + 1, enEnd), CAT_BY_EN);
  if (!zhCats || !enCats || zhCats.size === 0 || zhCats.size !== enCats.size) return null;

  const ordered = [];
  for (const pair of CATEGORY_PAIRS) {
    const zc = zhCats.get(pair.key);
    const ec = enCats.get(pair.key);
    if (!zc && !ec) continue;
    if (!zc || !ec || zc.bullets.length === 0 || zc.bullets.length !== ec.bullets.length) {
      return null;
    }
    for (let i = 0; i < zc.bullets.length; i += 1) {
      const zText = zc.bullets[i];
      const eText = ec.bullets[i];
      if (zText === eText || !HAN_RE.test(zText) || !isReasonableEnglishBullet(eText)) {
        return null;
      }
    }
    ordered.push({ key: pair.key, zhLabel: pair.zh, enLabel: pair.en, zhBullets: zc.bullets, enBullets: ec.bullets });
  }

  return ordered.length > 0 ? { date, categories: ordered, format: "standard" } : null;
}

export function parseReleaseBody(release) {
  const publishedDate = release.publishedAt ? new Date(release.publishedAt) : new Date();
  const fallbackDate = Number.isNaN(publishedDate.getTime())
    ? getShanghaiDate()
    : getShanghaiDate(publishedDate);

  const standard = parseStandardReleaseBody(release.body, fallbackDate);
  if (standard) return standard;

  const zhLines = [];
  const enLines = [];
  for (const rawLine of String(release.body || "").replace(/\r\n/g, "\n").split("\n")) {
    let line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,6}\s+/.test(line)) continue;
    if (/^[-*_]{3,}$/.test(line)) continue;
    if (/^https?:\/\/\S+$/.test(line)) continue;
    line = line.replace(/^[-*]\s+/, "").replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (HAN_RE.test(line)) {
      zhLines.push(line);
    } else if (/[A-Za-z]/.test(line)) {
      enLines.push(line);
    }
  }

  const fallbackZh = `发布 NavoPath ${release.displayVersion} 桌面端版本。`;
  const fallbackEn = `Published NavoPath ${release.displayVersion} for desktop.`;

  let zhBullets;
  let enBullets;
  if (zhLines.length > 0 && enLines.length > 0 && zhLines.length === enLines.length) {
    zhBullets = zhLines;
    enBullets = enLines.map((line) => (isReasonableEnglishBullet(line) ? line : fallbackEn));
  } else if (zhLines.length > 0 && enLines.length > 0) {
    const joinedEn = enLines.join(" ");
    zhBullets = [zhLines.join(" ")];
    enBullets = [isReasonableEnglishBullet(joinedEn) ? joinedEn : fallbackEn];
  } else {
    zhBullets = [zhLines.length > 0 ? zhLines.join(" ") : fallbackZh];
    const joinedEn = enLines.join(" ");
    enBullets = [enLines.length > 0 && isReasonableEnglishBullet(joinedEn) ? joinedEn : fallbackEn];
  }

  return {
    date: fallbackDate,
    format: "fallback",
    categories: [
      {
        key: "Improved",
        zhLabel: "改进",
        enLabel: "Improved",
        zhBullets,
        enBullets,
      },
    ],
  };
}

function renderComponentBlock(componentKey, categories, lang) {
  const lines = [`### ${componentKey}`, ""];
  for (const cat of categories) {
    const label = lang === "zh" ? cat.zhLabel : cat.enLabel;
    const bullets = lang === "zh" ? cat.zhBullets : cat.enBullets;
    lines.push(`#### ${label}`, "");
    for (const bullet of bullets) lines.push(`- ${bullet}`);
    lines.push("");
  }
  return lines;
}

function desktopVersionFromComponentHeading(heading) {
  const m = /^### Desktop · (\d+\.\d+\.\d+)(?: Beta (\d+))?$/.exec(heading.trim());
  if (!m) return null;
  return m[2] ? `${m[1]}-beta.${m[2]}` : m[1];
}

function insertIntoPartition(lines, startIdx, endIdx, lang, date, release, categories) {
  const tbdLabel = lang === "zh" ? "日期待核" : "Date TBD";
  const dateHeading = `## ${date}`;

  let dateIdx = -1;
  let insertDateBeforeIdx = endIdx;
  for (let i = startIdx + 1; i < endIdx; i += 1) {
    const line = lines[i];
    if (!line.startsWith("## ")) continue;
    const heading = line.slice(3).trim();
    if (heading === date) {
      dateIdx = i;
      break;
    }
    if (heading === tbdLabel) {
      insertDateBeforeIdx = i;
      break;
    }
    if (isValidCalendarDate(heading) && heading < date) {
      insertDateBeforeIdx = i;
      break;
    }
  }

  const entryLines = renderComponentBlock(release.componentKey, categories, lang);
  const copy = [...lines];

  if (dateIdx === -1) {
    const block = ["", dateHeading, "", ...entryLines];
    // Ensure clean separation from any preceding non-blank content and following section.
    let at = insertDateBeforeIdx;
    while (at > startIdx + 1 && copy[at - 1].trim() === "") at -= 1;
    copy.splice(at, 0, ...block);
    return copy;
  }

  // Locate the end of this date section.
  let dateEnd = endIdx;
  for (let i = dateIdx + 1; i < endIdx; i += 1) {
    if (copy[i].startsWith("## ")) {
      dateEnd = i;
      break;
    }
  }

  // Collect component heading positions inside this date section.
  const components = [];
  for (let i = dateIdx + 1; i < dateEnd; i += 1) {
    if (copy[i].startsWith("### ")) {
      components.push({
        start: i,
        desktopVersion: desktopVersionFromComponentHeading(copy[i]),
      });
    }
  }
  for (let i = 0; i < components.length; i += 1) {
    components[i].end = i + 1 < components.length ? components[i + 1].start : dateEnd;
  }

  let insertAt = -1;
  let lastDesktopEnd = -1;
  for (const comp of components) {
    if (!comp.desktopVersion) continue;
    if (compareDesktopVersions(release.version, comp.desktopVersion) > 0) {
      insertAt = comp.start;
      break;
    }
    lastDesktopEnd = comp.end;
  }

  if (insertAt === -1) {
    if (lastDesktopEnd !== -1) {
      insertAt = lastDesktopEnd;
    } else {
      insertAt = dateIdx + 1;
      while (insertAt < dateEnd && copy[insertAt].trim() === "") insertAt += 1;
    }
  }

  copy.splice(insertAt, 0, ...entryLines);
  return copy;
}

function collectRepresentedDesktopVersions(parsedChangelog, archivedVersions) {
  const represented = new Set(archivedVersions);
  for (const dateEntry of parsedChangelog.zh.dates) {
    for (const comp of dateEntry.components) {
      if (comp.type !== "Desktop" || !comp.version || comp.tbd) continue;
      const m = /^(\d+\.\d+\.\d+)(?: Beta (\d+))?$/.exec(comp.version);
      if (m) represented.add(m[2] ? `${m[1]}-beta.${m[2]}` : m[1]);
    }
  }
  return represented;
}

export function syncChangelogAndIndex({ changelogSource, indexSource, releases, today = getShanghaiDate() }) {
  const normalizedChangelog = changelogSource.replace(/\r\n/g, "\n");
  const normalizedIndex = indexSource.replace(/\r\n/g, "\n");

  const parsedChangelog = validateChangelog(normalizedChangelog);
  const { archivedVersions } = parseReleaseIndex(normalizedIndex);
  const verified = filterVerifiedDesktopReleases(releases);

  const represented = collectRepresentedDesktopVersions(parsedChangelog, archivedVersions);
  const missingReleases = verified
    .filter((rel) => !represented.has(rel.version))
    .sort((a, b) => compareDesktopVersions(a.version, b.version));

  let updatedChangelog = normalizedChangelog;
  const missingInChangelog = [];

  for (const rel of missingReleases) {
    const parsedBody = parseReleaseBody(rel);
    let lines = updatedChangelog.split("\n");
    const zhH1 = lines.findIndex((line) => line === H1_ZH);
    const enH1 = lines.findIndex((line) => line === H1_EN);
    if (zhH1 === -1 || enH1 === -1) {
      throw new Error("CHANGELOG.md is missing H1 language partitions.");
    }
    // Insert into EN first so ZH indices stay valid.
    lines = insertIntoPartition(lines, enH1, lines.length, "en", parsedBody.date, rel, parsedBody.categories);
    const updatedEnH1 = lines.findIndex((line) => line === H1_EN);
    lines = insertIntoPartition(lines, zhH1, updatedEnH1, "zh", parsedBody.date, rel, parsedBody.categories);
    updatedChangelog = lines.join("\n");
    missingInChangelog.push(rel.version);
  }

  if (missingInChangelog.length > 0) {
    updatedChangelog = compactChangelog(updatedChangelog);
    validateChangelog(updatedChangelog);
  }

  const indexResult = updateReleaseIndexSource(normalizedIndex, verified, { today });
  const changed = missingInChangelog.length > 0 || indexResult.missingInIndex.length > 0;

  const latestVerifiedVersion = [...indexResult.versions].sort(compareDesktopVersions).at(-1) || "";
  const verifiedCount = indexResult.versions.size;
  const fingerprint = computeChangelogFingerprint(updatedChangelog, indexResult.source);

  const allMissing = [...new Set([...missingInChangelog, ...indexResult.missingInIndex])].sort(compareDesktopVersions);
  const summary = allMissing.length > 0
    ? allMissing.map((v) => `v${v}`).join(", ")
    : "up to date";

  return {
    changed,
    missingInChangelog: missingInChangelog.sort(compareDesktopVersions),
    missingInIndex: indexResult.missingInIndex,
    summary,
    latestVerifiedVersion,
    verifiedCount,
    fingerprint,
    changelogSource: updatedChangelog,
    indexSource: indexResult.source,
  };
}

export function computeChangelogFingerprint(changelogSource, indexSource) {
  const normalized = `${changelogSource.replace(/\r\n/g, "\n")}\n---\n${indexSource.replace(/\r\n/g, "\n")}`;
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

function buildVersionMetadata(changelogSource, indexSource) {
  const parsed = parseReleaseIndex(indexSource);
  const latestVerifiedVersion = [...parsed.versions].sort(compareDesktopVersions).at(-1) || "";
  return {
    fingerprint: computeChangelogFingerprint(changelogSource, indexSource),
    latestVerifiedVersion,
    verifiedCount: parsed.versions.size,
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const checkMode = args.includes("--check");
  const writeMode = args.includes("--write");
  const releasesJsonArg = args.find((a) => a.startsWith("--releases-json="))?.slice("--releases-json=".length);
  const writeVersionFileArg = args.find((a) => a.startsWith("--write-version-file="))?.slice("--write-version-file=".length);

  const changelogSource = fs.readFileSync(DEFAULT_CHANGELOG_PATH, "utf8");
  const indexSource = fs.readFileSync(DEFAULT_INDEX_PATH, "utf8");

  if (writeVersionFileArg) {
    const outPath = path.resolve(process.cwd(), writeVersionFileArg);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const meta = buildVersionMetadata(changelogSource, indexSource);
    fs.writeFileSync(outPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
    process.stdout.write(`${JSON.stringify(meta)}\n`);
    return;
  }

  if (!checkMode && !writeMode) {
    throw new Error("Specify --check, --write, or --write-version-file=<path>.");
  }

  const releases = releasesJsonArg
    ? JSON.parse(fs.readFileSync(path.resolve(process.cwd(), releasesJsonArg), "utf8"))
    : await fetchGitHubReleases();

  const result = syncChangelogAndIndex({ changelogSource, indexSource, releases });

  if (writeMode && result.changed) {
    fs.writeFileSync(DEFAULT_CHANGELOG_PATH, result.changelogSource, "utf8");
    fs.writeFileSync(DEFAULT_INDEX_PATH, result.indexSource, "utf8");
  }

  const payload = {
    changed: result.changed,
    missingInChangelog: result.missingInChangelog,
    missingInIndex: result.missingInIndex,
    summary: result.summary,
    latestVerifiedVersion: result.latestVerifiedVersion,
    verifiedCount: result.verifiedCount,
    fingerprint: result.fingerprint,
  };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
