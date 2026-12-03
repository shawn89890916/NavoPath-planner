import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkHistoryProtection,
  compactChangelog,
  desktopTagToDisplayVersion,
  extractDesktopReleaseNotes,
  extractPluginReleaseNotes,
  parseChangelog,
  readBaselineFromGit,
  readChangedFilesFromGit,
  validateChangelog,
  verifyReleaseEntry,
} from "./changelog-maintain.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const VALID_STANDARD_FIXTURE = `# NavoPath 更新日志

## 2026-12-03

### Desktop · 2.0.0 Beta 21

#### 新增

- 在设置中支持导出本地快照。

#### 修复

- 修复桌面贴边栏的边界命中问题。

### Plugin · reading · 2.1.2

#### 改进

- 微信读书导入预览支持快速筛选。

### Theme · sage · 1.1.0

#### 改进

- 调整深色模式分割线对比度。

### Web

#### 修复

- 修复更新日志页面窄屏目录定位。

### Cloud

#### 安全与兼容性

- 收紧外部日历同步令牌校验边界。

### Integration · super-productivity-navopath · 1.1.2

#### 弃用与迁移

- 停止支持旧版无版本号同步协议。

## 2026-10-13

### Desktop · 版本待核

#### 修复

- 修复未打标历史构建的桌面图标路径。

# NavoPath Changelog

## 2026-12-03

### Desktop · 2.0.0 Beta 21

#### Added

- Added local snapshot export in Settings.

#### Fixed

- Fixed desktop Dock edge hit-target handling.

### Plugin · reading · 2.1.2

#### Improved

- Added fast filtering to the WeRead import preview.

### Theme · sage · 1.1.0

#### Improved

- Adjusted dark-mode divider contrast.

### Web

#### Fixed

- Fixed changelog mobile table-of-contents positioning.

### Cloud

#### Security & Compatibility

- Tightened external calendar token validation.

### Integration · super-productivity-navopath · 1.1.2

#### Deprecations & Migration

- Retired the legacy unversioned sync protocol.

## 2026-10-13

### Desktop · Version TBD

#### Fixed

- Fixed the desktop build icon path on an untagged historical commit.
`;

test("validates multi-component Standard 1.0 fixture and real repository CHANGELOG.md", () => {
  const parsed = validateChangelog(VALID_STANDARD_FIXTURE);
  assert.equal(parsed.zh.dates.length, 2);
  assert.equal(parsed.en.dates.length, 2);
  assert.equal(parsed.zh.dates[0].components.length, 6);

  const realChangelog = fs.readFileSync(path.join(REPO_ROOT, "CHANGELOG.md"), "utf8");
  const realParsed = validateChangelog(realChangelog);
  assert.ok(realParsed.zh.dates.length >= 100);
});

test("rejects legacy mixed formats, repeated H1s, and non-canonical headings", () => {
  const legacyThreeH1 = `# NavoPath 更新日志

## 2026-12-01

### Web

#### 新增

- 中文更新

# NavoPath Changelog

## 2026-12-01

### Web

#### Added

- English update

# NavoPath Changelog

## 本轮补充 / Current update

### 新增

- 补充内容
`;
  assert.throws(() => validateChangelog(legacyThreeH1), /Expected exactly 2 H1/);

  const categoryAtH3 = `# NavoPath 更新日志

## 2026-12-01

### 新增

- 中文更新

# NavoPath Changelog

## 2026-12-01

### Added

- English update
`;
  assert.throws(() => validateChangelog(categoryAtH3), /Invalid component heading/);
});

test("rejects category synonyms, out-of-order categories, and empty categories", () => {
  const synonym = VALID_STANDARD_FIXTURE.replace("#### Added", "#### Improvements").replace("#### 新增", "#### 改进");
  assert.throws(() => validateChangelog(synonym), /Invalid category/);

  const outOfOrder = `# NavoPath 更新日志

## 2026-12-01

### Web

#### 修复

- 修复问题。

#### 新增

- 新增功能。

# NavoPath Changelog

## 2026-12-01

### Web

#### Fixed

- Fixed issue.

#### Added

- Added feature.
`;
  assert.throws(() => validateChangelog(outOfOrder), /out of canonical order/);

  const emptyCat = `# NavoPath 更新日志

## 2026-12-01

### Web

#### 新增

#### 修复

- 修复问题。

# NavoPath Changelog

## 2026-12-01

### Web

#### Added

#### Fixed

- Fixed issue.
`;
  assert.throws(() => validateChangelog(emptyCat), /Empty category/);
});

test("rejects invalid dates, ascending dates, duplicate dates, and fabricated/bad versions", () => {
  const invalidDate = VALID_STANDARD_FIXTURE.replaceAll("2026-12-03", "2026-02-30");
  assert.throws(() => validateChangelog(invalidDate), /Invalid H2 date/);

  const ascendingDates = `# NavoPath 更新日志

## 2026-12-01

### Web

#### 修复

- 第一条。

## 2026-12-02

### Web

#### 修复

- 第二条。

# NavoPath Changelog

## 2026-12-01

### Web

#### Fixed

- First item.

## 2026-12-02

### Web

#### Fixed

- Second item.
`;
  assert.throws(() => validateChangelog(ascendingDates), /strictly descending/);

  for (const badComp of [
    "### Web · 1.0.0",
    "### Cloud · 2.0.0",
    "### Desktop · 2.0.0 Beta 0",
    "### Desktop · 01.0.0",
    "### Plugin · Reading · 1.0.0",
    "### Theme · sage",
  ]) {
    const mutated = VALID_STANDARD_FIXTURE.replaceAll("### Web", badComp);
    assert.throws(() => validateChangelog(mutated), /Invalid component heading/, `Expected failure for ${badComp}`);
  }

  // Version TBD is forbidden on new dates (>= 2026-12-03)
  const tbdOnNewDate = VALID_STANDARD_FIXTURE
    .replace("### Desktop · 2.0.0 Beta 21", "### Desktop · 版本待核")
    .replace("### Desktop · 2.0.0 Beta 21", "### Desktop · Version TBD");
  assert.throws(() => validateChangelog(tbdOnNewDate), /Invalid component heading/);
});

test("rejects bilingual mismatches, untranslated lines, duplicates, nested bullets, and mojibake", () => {
  // Missing EN component
  const missingEnComp = VALID_STANDARD_FIXTURE.replace("### Cloud\n\n#### Security & Compatibility\n\n- Tightened external calendar token validation.\n\n", "");
  assert.throws(() => validateChangelog(missingEnComp), /missing from EN/);

  // Bullet count mismatch
  const extraZhBullet = VALID_STANDARD_FIXTURE.replace("- 修复桌面贴边栏的边界命中问题。", "- 修复桌面贴边栏的边界命中问题。\n- 额外一条中文说明。");
  assert.throws(() => validateChangelog(extraZhBullet), /Bullet count mismatch/);

  // Untranslated English in ZH
  const englishInZh = VALID_STANDARD_FIXTURE.replace("- 在设置中支持导出本地快照。", "- Added local snapshot export in Settings.");
  assert.throws(() => validateChangelog(englishInZh), /Untranslated|lacks Chinese/);

  // Untranslated Chinese in EN
  const chineseInEn = VALID_STANDARD_FIXTURE.replace("- Added local snapshot export in Settings.", "- 在设置中支持导出本地快照（Settings）。");
  assert.throws(() => validateChangelog(chineseInEn), /untranslated/);

  // Duplicate bullet in same category
  const duplicateBullet = VALID_STANDARD_FIXTURE
    .replace("- 在设置中支持导出本地快照。", "- 在设置中支持导出本地快照。\n- 在设置中支持导出本地快照。")
    .replace("- Added local snapshot export in Settings.", "- Added local snapshot export in Settings.\n- Added local snapshot export in Settings.");
  assert.throws(() => validateChangelog(duplicateBullet), /Duplicate bullet/);

  // Nested sub-bullet
  const nestedBullet = VALID_STANDARD_FIXTURE
    .replace("- 在设置中支持导出本地快照。", "- 在设置中支持导出本地快照。\n  - 子条目。")
    .replace("- Added local snapshot export in Settings.", "- Added local snapshot export in Settings.\n  - Sub-item.");
  assert.throws(() => validateChangelog(nestedBullet), /Nested sub-bullets/);

  // Mojibake
  assert.throws(() => validateChangelog(VALID_STANDARD_FIXTURE.replace("导出", "鏇存柊")), /mojibake/);
  assert.throws(() => validateChangelog(VALID_STANDARD_FIXTURE.replace("导出", "\uFFFD")), /mojibake/);
});

test("enforces history protection, additive cross-branch sync, sourced amendments, and one-time migration bounds", () => {
  const baseline = VALID_STANDARD_FIXTURE;

  const [zhPart, enPart] = baseline.split("# NavoPath Changelog");

  // Adding a new entry for today (2026-12-04) passes
  const withToday =
    zhPart.replace("## 2026-12-03", "## 2026-12-04\n\n### Web\n\n#### 新增\n\n- 新增网页端快捷键。\n\n## 2026-12-03") +
    "# NavoPath Changelog" +
    enPart.replace("## 2026-12-03", "## 2026-12-04\n\n### Web\n\n#### Added\n\n- Added new web shortcut.\n\n## 2026-12-03");
  assert.equal(checkHistoryProtection(withToday, baseline, { today: "2026-12-04" }).mode, "standard-protected");

  // Modifying an existing past-date entry (2026-12-03 when today=2026-12-04) fails
  const modifiedPast = baseline.replace("修复桌面贴边栏的边界命中问题。", "偷偷修改历史记录。");
  assert.throws(
    () => checkHistoryProtection(modifiedPast, baseline, { today: "2026-12-04" }),
    /immutable/,
  );

  // Additive cross-branch sync (adding a new past-date component block without modifying existing records) passes
  const crossBranchAdditive =
    zhPart.replace("## 2026-10-13", "## 2026-11-16\n\n### Web\n\n#### 新增\n\n- 登录页支持通过注册邮箱重置密码。\n\n## 2026-10-13") +
    "# NavoPath Changelog" +
    enPart.replace("## 2026-10-13", "## 2026-11-16\n\n### Web\n\n#### Added\n\n- Reset your password using your registered email from the sign-in screen.\n\n## 2026-10-13");
  assert.equal(checkHistoryProtection(crossBranchAdditive, baseline, { today: "2026-12-04" }).verified, true);

  // Sourced historical amendment passes; unsourced amendment fails
  assert.equal(
    checkHistoryProtection(modifiedPast, baseline, {
      today: "2026-12-04",
      amendments: [{ date: "2026-12-03", component: "Desktop · 2.0.0 Beta 21", source: "commit abc1234", reason: "Fix typo" }],
    }).verified,
    true,
  );
  assert.throws(
    () =>
      checkHistoryProtection(modifiedPast, baseline, {
        today: "2026-12-04",
        amendments: [{ date: "2026-12-03", component: "Desktop · 2.0.0 Beta 21", source: "   " }],
      }),
    /non-empty source/,
  );

  // The one-time migration accepts only the audited legacy baseline and reviewed output.
  const legacyBaseline = `# NavoPath 更新日志\n## 2026-12-03\n### 改进\n- 旧格式\n# NavoPath Changelog\n## 2026-12-03\n### Improved\n- Legacy`;
  assert.throws(() => checkHistoryProtection(baseline, legacyBaseline, { today: "2026-12-04" }), /requires --audit-migration/);
  const hash = (source) => createHash("sha256").update(source, "utf8").digest("hex");
  const auditSource = [
    "```json changelog-migration-v1",
    JSON.stringify({ legacySha256: hash(legacyBaseline), migratedSha256: hash(baseline) }),
    "```",
  ].join("\n");

  assert.throws(
    () => checkHistoryProtection(baseline, legacyBaseline, { auditMigration: true, auditSource: "# Audit exists" }),
    /exactly one/,
  );
  assert.throws(
    () => checkHistoryProtection(baseline, legacyBaseline, { auditMigration: true, auditSource: auditSource + "\n" + auditSource }),
    /exactly one/,
  );
  assert.throws(
    () => checkHistoryProtection(baseline, legacyBaseline + "\n- A late historical entry", { auditMigration: true, auditSource }),
    /does not match the legacy baseline/,
  );
  const truncated = `# NavoPath 更新日志

## 2026-12-03

### Web

#### 修复

- 修复更新日志页面窄屏目录定位。

# NavoPath Changelog

## 2026-12-03

### Web

#### Fixed

- Fixed changelog navigation on narrow screens.
`;
  validateChangelog(truncated);
  assert.throws(
    () => checkHistoryProtection(truncated, legacyBaseline, { auditMigration: true, auditSource }),
    /does not match the migrated output/,
  );
  assert.throws(
    () => checkHistoryProtection(modifiedPast, legacyBaseline, { auditMigration: true, auditSource }),
    /does not match the migrated output/,
  );
  assert.equal(checkHistoryProtection(
    baseline.replaceAll("\n", "\r\n"),
    legacyBaseline.replaceAll("\n", "\r\n"),
    { auditMigration: true, auditSource: auditSource.replaceAll("\n", "\r\n") },
  ).mode, "one-time-migration");
  assert.equal(
    checkHistoryProtection(baseline, legacyBaseline, { today: "2026-12-04", auditMigration: true, auditSource }).mode,
    "one-time-migration",
  );
  // Once baseline is Standard 1.0, --audit-migration MUST fail so it cannot become a daily bypass!
  assert.throws(
    () => checkHistoryProtection(modifiedPast, baseline, { today: "2026-12-04", auditMigration: true, auditSource }),
    /cannot be used once the baseline already conforms/,
  );
  assert.throws(
    () => checkHistoryProtection(modifiedPast, baseline, { today: "2026-12-04", auditMigration: true, auditMigrationIfLegacy: true, auditSource }),
    /immutable/,
  );
  assert.equal(
    checkHistoryProtection(baseline, legacyBaseline, { today: "2026-12-04", auditMigration: true, auditMigrationIfLegacy: true, auditSource }).mode,
    "one-time-migration",
  );
});

test("uses an explicit committed baseline and fails closed when a shallow diff base is missing", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "changelog-baseline-regression-"));
  const git = (args) => execFileSync("git", args, { cwd: temp, stdio: "ignore" });
  try {
    git(["init", "-q"]);
    git(["config", "user.name", "Changelog Regression Test"]);
    git(["config", "user.email", "changelog-regression@example.invalid"]);
    fs.writeFileSync(path.join(temp, "CHANGELOG.md"), VALID_STANDARD_FIXTURE, "utf8");
    git(["add", "CHANGELOG.md"]);
    git(["commit", "-q", "-m", "baseline"]);
    const baselineSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: temp, encoding: "utf8" }).trim();

    const rewritten = VALID_STANDARD_FIXTURE.replace("修复桌面贴边栏的边界命中问题。", "已提交的历史改写。");
    fs.writeFileSync(path.join(temp, "CHANGELOG.md"), rewritten, "utf8");
    git(["add", "CHANGELOG.md"]);
    git(["commit", "-q", "-m", "rewrite committed history"]);
    const baseline = readBaselineFromGit(baselineSha, temp);
    assert.throws(() => checkHistoryProtection(rewritten, baseline, { today: "2026-12-04" }), /immutable/);

    assert.throws(() => readBaselineFromGit("HEAD^^", temp), /Unable to load CHANGELOG baseline/);
    assert.throws(() => readChangedFilesFromGit("HEAD^^..HEAD", temp), /diff base is unavailable/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("verifies tag/manifest mapping and extracts bilingual release notes", () => {
  assert.equal(desktopTagToDisplayVersion("v2.0.0-beta.21"), "2.0.0 Beta 21");
  assert.equal(desktopTagToDisplayVersion("v1.6.3"), "1.6.3");
  assert.equal(desktopTagToDisplayVersion("invalid"), null);

  const parsed = parseChangelog(VALID_STANDARD_FIXTURE);
  verifyReleaseEntry(parsed, { tag: "v2.0.0-beta.21", packageVersion: "2.0.0-beta.21" });
  assert.throws(
    () => verifyReleaseEntry(parsed, { tag: "v2.0.0-beta.21", packageVersion: "2.0.0-beta.22" }),
    /does not match package\.json/,
  );
  assert.throws(
    () => verifyReleaseEntry(parsed, { tag: "v2.0.0-beta.99", packageVersion: "2.0.0-beta.99" }),
    /missing mirrored entry/,
  );

  verifyReleaseEntry(parsed, {
    tag: "plugin-v2/reading/v2.1.2",
    pluginManifest: { id: "reading", version: "2.1.2" },
  });
  assert.throws(
    () =>
      verifyReleaseEntry(parsed, {
        tag: "plugin-v2/reading/v2.1.2",
        pluginManifest: { id: "reading", version: "2.1.1" },
      }),
    /does not match manifest/,
  );

  const desktopNotes = extractDesktopReleaseNotes(VALID_STANDARD_FIXTURE, "v2.0.0-beta.21", { packageVersion: "2.0.0-beta.21" });
  assert.match(desktopNotes, /## NavoPath 2\.0\.0 Beta 21/);
  assert.match(desktopNotes, /### 中文（2026-12-03）/);
  assert.match(desktopNotes, /### English \(2026-12-03\)/);
  assert.match(desktopNotes, /Added local snapshot export in Settings\./);

  const pluginNotes = extractPluginReleaseNotes(VALID_STANDARD_FIXTURE, "reading", "2.1.2");
  assert.match(pluginNotes, /^## 2\.1\.2/m);
  assert.match(pluginNotes, /### 中文[\s\S]+微信读书导入预览支持快速筛选。[\s\S]+### English[\s\S]+Added fast filtering/);

  assert.equal(compactChangelog("a  \r\n- x\n- x\n\n\n\nb"), "a\n- x\n\nb\n");
});

test("detects user-visible paths without false positives on docs or test files", async () => {
  const { requiresChangelogForChangedFiles, checkChangelogDiff } = await import("./changelog-maintain.mjs");

  assert.equal(requiresChangelogForChangedFiles(["docs/changelog-standard.md", "AGENTS.md"]), false);
  assert.equal(requiresChangelogForChangedFiles(["src/ChangelogPage.test.ts", "scripts/changelog-maintain.mjs"]), false);
  assert.equal(requiresChangelogForChangedFiles(["plugin-previews/reading/CHANGELOG.md", "integrations/obs/README.md"]), false);
  assert.equal(requiresChangelogForChangedFiles([".github/workflows/deploy.yml", "README.md"]), false);

  assert.equal(requiresChangelogForChangedFiles(["src/ChangelogPage.tsx"]), true);
  assert.equal(requiresChangelogForChangedFiles(["electron/main.cjs"]), true);
  assert.equal(requiresChangelogForChangedFiles(["supabase/migrations/20261202_init.sql"]), true);
  assert.equal(requiresChangelogForChangedFiles(["mcp-worker/src/index.ts"]), true);
  assert.equal(requiresChangelogForChangedFiles(["plugin-previews/reading/manifest.json"]), true);
  assert.equal(requiresChangelogForChangedFiles(["community-plugins/sample/manifest.json"]), true);
  assert.equal(requiresChangelogForChangedFiles(["integrations/navopath-mcp/manifest.json"]), true);

  assert.doesNotThrow(() => checkChangelogDiff(["src/ChangelogPage.test.ts", "docs/terminology.md"]));
  assert.doesNotThrow(() => checkChangelogDiff(["src/ChangelogPage.tsx", "CHANGELOG.md"]));
  assert.throws(
    () => checkChangelogDiff(["supabase/functions/sync/index.ts", "mcp-worker/src/index.ts"]),
    /require updating root CHANGELOG\.md/,
  );
});

test("extracts Web and Cloud deployment summary and verifies real stable and beta desktop releases", async () => {
  const { extractDeploySummary } = await import("./changelog-maintain.mjs");
  const { readFileSync } = await import("node:fs");
  const realMd = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  const deploySummary = extractDeploySummary(realMd, "2026-12-02");
  assert.match(deploySummary, /^## NavoPath Web \/ Cloud Deployment \(2026-12-02\)/);
  assert.match(deploySummary, /#### Cloud/);
  assert.match(deploySummary, /#### Web/);
  assert.doesNotMatch(deploySummary, /#### Desktop/);

  const stableNotes = extractDesktopReleaseNotes(realMd, "v1.6.3", { packageVersion: "1.6.3" });
  assert.match(stableNotes, /^## NavoPath 1\.6\.3\n\n### 中文（2026-11-05）/);
  assert.match(stableNotes, /### English \(2026-11-05\)/);

  const betaNotes = extractDesktopReleaseNotes(realMd, "v2.0.0-beta.21", { packageVersion: "2.0.0-beta.21" });
  assert.match(betaNotes, /^## NavoPath 2\.0\.0 Beta 21\n\n### 中文（2026-12-02）/);
  assert.match(betaNotes, /### English \(2026-12-02\)/);
  assert.throws(
    () => extractDesktopReleaseNotes(realMd, "v2.0.0-beta.999", { packageVersion: "2.0.0-beta.999" }),
    /missing mirrored entry/,
  );
});
