import assert from "node:assert/strict";
import test from "node:test";
import { checkHistoryProtection, validateChangelog } from "./changelog-maintain.mjs";
import {
  computeChangelogFingerprint,
  filterVerifiedDesktopReleases,
  formatRanges,
  parseReleaseBody,
  syncChangelogAndIndex,
  updateReleaseIndexSource,
} from "./sync-published-changelog.mjs";

const BASE_CHANGELOG = `# NavoPath 更新日志

## 2026-12-19

### Desktop · 2.2.2

#### 新增

- 正式版新增功能。

### Desktop · 2.2.2 Beta 17

#### 改进

- 改进习惯管理入口。

# NavoPath Changelog

## 2026-12-19

### Desktop · 2.2.2

#### Added

- Added stable feature.

### Desktop · 2.2.2 Beta 17

#### Improved

- Improved habit management entry.
`;

const BASE_INDEX = `// Verified public GitHub Desktop releases (2026-12-19), excluding source-only tags and plugin assets.
export const officialReleaseRoot = "https://github.com/shawn89890916/NavoPath-planner/releases";
const stablePatches: Record<string, string> = {
  "2.2": "0-2",
};
const betaNumbers: Record<string, string> = {
  "2.2.2": "1-2,5-17",
};
export const archivedDesktopReleases = [
  ["1.2.49", "2026-07-13", "missing"],
] as const;
`;

test("filters verified public binary desktop releases only", () => {
  const filtered = filterVerifiedDesktopReleases([
    {
      tag_name: "v2.2.3-beta.9",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-21T00:54:37Z",
      body: "",
    },
    {
      tag_name: "v2.2.3-beta.5",
      draft: true,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-19T20:59:58Z",
      body: "",
    },
    {
      tag_name: "windows-store-source-v2.2.2.0",
      draft: false,
      assets: [{ name: "NavoPath-2.2.2-win-x64-store-source-candidate.zip" }],
      published_at: "2026-12-19T06:19:53Z",
      body: "",
    },
    {
      tag_name: "plugin-v2/habits/v2.0.0",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-03T14:19:50Z",
      body: "",
    },
    {
      tag_name: "v2.2.3-beta.8",
      draft: false,
      assets: [{ name: "source.zip" }],
      published_at: "2026-12-21T00:07:58Z",
      body: "",
    },
    {
      tag_name: "v2.2.3",
      draft: false,
      assets: [{ name: "NavoPath-macOS-universal.dmg" }],
      published_at: "2026-12-22T00:00:00Z",
      body: "",
    },
  ]);

  assert.deepEqual(
    filtered.map((item) => item.version),
    ["2.2.3", "2.2.3-beta.9"],
  );
});

test("parses standard bilingual release bodies and reorders categories", () => {
  const parsed = parseReleaseBody({
    displayVersion: "2.2.3 Beta 9",
    publishedAt: "2026-12-21T00:54:37Z",
    body: [
      "## NavoPath 2.2.3 Beta 9",
      "",
      "### 中文（2026-12-21）",
      "",
      "#### 修复",
      "",
      "- 修复任务完成抽搐。",
      "",
      "#### 改进",
      "",
      "- 登录自动同步本机数据。",
      "",
      "### English (2026-12-21)",
      "",
      "#### Fixed",
      "",
      "- Fixed task completion twitching.",
      "",
      "#### Improved",
      "",
      "- Automatically sync local data on sign-in.",
    ].join("\n"),
  });

  assert.equal(parsed.format, "standard");
  assert.equal(parsed.date, "2026-12-21");
  assert.deepEqual(
    parsed.categories.map((cat) => cat.key),
    ["Improved", "Fixed"],
  );
});

test("parses freeform bilingual release bodies (v2.2.3-beta.7 format) and single-language fallback", () => {
  const beta7 = parseReleaseBody({
    displayVersion: "2.2.3 Beta 7",
    publishedAt: "2026-12-20T11:56:29Z",
    body: [
      "Windows Beta 7. This prerelease is for the Windows Beta update channel only. Todoist two-way sync is not live yet; the existing integration remains read-only.",
      "",
      "Windows Beta 7 测试版。Todoist 双向同步还未上线，现有连接仍是只读。",
    ].join("\n"),
  });

  assert.equal(beta7.format, "fallback");
  assert.equal(beta7.date, "2026-12-20");
  assert.deepEqual(beta7.categories[0].zhBullets, [
    "Windows Beta 7 测试版。Todoist 双向同步还未上线，现有连接仍是只读。",
  ]);
  assert.deepEqual(beta7.categories[0].enBullets, [
    "Windows Beta 7. This prerelease is for the Windows Beta update channel only. Todoist two-way sync is not live yet; the existing integration remains read-only.",
  ]);

  const mismatched = parseReleaseBody({
    displayVersion: "2.2.3 Beta 10",
    publishedAt: "2026-12-21T02:00:00Z",
    body: [
      "Line one English.",
      "Line two English.",
      "仅有一行中文说明。",
    ].join("\n"),
  });
  assert.equal(mismatched.categories[0].zhBullets.length, 1);
  assert.equal(mismatched.categories[0].enBullets.length, 1);
  assert.equal(mismatched.categories[0].enBullets[0], "Line one English. Line two English.");

  const empty = parseReleaseBody({
    displayVersion: "2.2.3 Beta 11",
    publishedAt: "2026-12-21T03:00:00Z",
    body: "",
  });
  assert.deepEqual(empty.categories[0].zhBullets, ["发布 NavoPath 2.2.3 Beta 11 桌面端版本。"]);
  assert.deepEqual(empty.categories[0].enBullets, ["Published NavoPath 2.2.3 Beta 11 for desktop."]);
});

test("inserts missing entries in descending date and semver order, preserves history, and is idempotent", () => {
  const releases = [
    {
      tag_name: "v1.2.49",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-07-13T00:00:00Z",
      body: "Archived release should not be reinserted.",
    },
    {
      tag_name: "v2.2.3-beta.2",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-19T09:39:01Z",
      body: "### 中文（2026-12-19）\n\n#### 改进\n\n- 竖屏菜单换行。\n\n### English (2026-12-19)\n\n#### Improved\n\n- Portrait menu wraps labels.\n",
    },
    {
      tag_name: "v2.2.3-beta.3",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-19T10:30:59Z",
      body: "### 中文（2026-12-19）\n\n#### 改进\n\n- 日程模板直接编辑。\n\n### English (2026-12-19)\n\n#### Improved\n\n- Edit schedule templates directly.\n",
    },
    {
      tag_name: "v2.2.3-beta.7",
      draft: false,
      assets: [{ name: "NavoPath-Setup.exe" }],
      published_at: "2026-12-20T11:56:29Z",
      body: "Windows Beta 7. This prerelease is for the Windows Beta update channel only.\n\nWindows Beta 7 测试版。",
    },
  ];

  const first = syncChangelogAndIndex({
    changelogSource: BASE_CHANGELOG,
    indexSource: BASE_INDEX,
    releases,
    today: "2026-12-21",
  });

  assert.equal(first.changed, true);
  assert.deepEqual(first.missingInChangelog, ["2.2.3-beta.2", "2.2.3-beta.3", "2.2.3-beta.7"]);
  assert.deepEqual(first.missingInIndex, ["1.2.49", "2.2.3-beta.2", "2.2.3-beta.3", "2.2.3-beta.7"]);

  validateChangelog(first.changelogSource);
  checkHistoryProtection(first.changelogSource, BASE_CHANGELOG, { today: "2026-12-21" });

  // Same-day ordering on 2026-12-19: 2.2.3 Beta 3 -> 2.2.3 Beta 2 -> 2.2.2 -> 2.2.2 Beta 17
  const zhOnly = first.changelogSource.split("# NavoPath Changelog")[0];
  assert.ok(zhOnly.indexOf("### Desktop · 2.2.3 Beta 7") < zhOnly.indexOf("## 2026-12-19"));
  assert.ok(zhOnly.indexOf("### Desktop · 2.2.3 Beta 3") < zhOnly.indexOf("### Desktop · 2.2.3 Beta 2"));
  assert.ok(zhOnly.indexOf("### Desktop · 2.2.3 Beta 2") < zhOnly.indexOf("### Desktop · 2.2.2\n"));
  assert.ok(zhOnly.indexOf("### Desktop · 2.2.2\n") < zhOnly.indexOf("### Desktop · 2.2.2 Beta 17"));
  assert.ok(!zhOnly.includes("### Desktop · 1.2.49"));

  // Second run is a pure no-op.
  const second = syncChangelogAndIndex({
    changelogSource: first.changelogSource,
    indexSource: first.indexSource,
    releases,
    today: "2026-12-22",
  });
  assert.equal(second.changed, false);
  assert.equal(second.changelogSource, first.changelogSource);
  assert.equal(second.indexSource, first.indexSource);
  assert.equal(
    computeChangelogFingerprint(second.changelogSource, second.indexSource),
    first.fingerprint,
  );
});

test("compresses numeric ranges and keeps index date unchanged on no-op", () => {
  assert.equal(formatRanges([2, 3, 6, 7, 8, 9]), "2-3,6-9");

  const updated = updateReleaseIndexSource(
    BASE_INDEX,
    [2, 3, 6, 7, 8, 9].map((n) => ({ version: `2.2.3-beta.${n}` })),
    { today: "2026-12-21" },
  );
  assert.ok(updated.source.includes('"2.2.3": "2-3,6-9",'));
  assert.ok(updated.source.includes("(2026-12-21)"));

  const noop = updateReleaseIndexSource(
    updated.source,
    [2, 3, 6, 7, 8, 9].map((n) => ({ version: `2.2.3-beta.${n}` })),
    { today: "2026-12-30" },
  );
  assert.equal(noop.missingInIndex.length, 0);
  assert.equal(noop.source, updated.source);
  assert.ok(noop.source.includes("(2026-12-21)"));
});
