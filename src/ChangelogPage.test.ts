import { describe, expect, it } from "vitest";
import realChangelog from "../CHANGELOG.md?raw";
import { localizeChangelog, parseStructuredChangelog, resolveChangelogLanguage } from "./ChangelogPage";

describe("localizeChangelog", () => {
  const legacySource = [
    "# NavoPath 更新日志",
    "## 2026-11-23",
    "### 1.7.0 Beta 66",
    "- 中文更新",
    "## 2026-11-04 · 1.6.3 Beta 7",
    "- 中文旧版",
    "# NavoPath Changelog",
    "## 2026-11-23",
    "### 1.7.0 Beta 66",
    "- English update",
    "## 2026-11-04 · 1.6.3 Beta 7",
    "- Older English release",
    "# NavoPath Changelog",
    "## 2026-08-30 · 中文归档",
    "- 中文历史",
    "## 2026-08-30 · English archive",
    "- English history",
    "## 本轮补充 / Current update",
    "### 新增",
    "- 中文补充",
    "### Added",
    "- English supplement",
  ].join("\n");

  it("renders date headings in their own language and retains mixed-language archives", () => {
    const zh = localizeChangelog(legacySource, "zh");
    expect(zh).toContain("## 2026-11-23\n\n### 1.7.0 Beta 66\n- 中文更新");
    expect(zh).toContain("## 2026-11-04 · 1.6.3 Beta 7\n\n- 中文旧版");
    expect(zh).toContain("## 2026-08-30 · 中文归档");
    expect(zh).toContain("## 历史补充记录\n\n### 新增\n- 中文补充");
    expect(zh).not.toContain("English");

    const en = localizeChangelog(legacySource, "en");
    expect(en).toContain("## 2026-11-23\n\n### 1.7.0 Beta 66\n- English update");
    expect(en).toContain("## 2026-11-04 · 1.6.3 Beta 7\n\n- Older English release");
    expect(en).toContain("## 2026-08-30 · English archive");
    expect(en).toContain("## Earlier updates\n\n### Added\n- English supplement");
    expect(en).not.toContain("中文");
    expect(en.match(/^# NavoPath Changelog$/gm)).toHaveLength(1);
  });
});

describe("parseStructuredChangelog", () => {
  const standardSource = [
    "# NavoPath 更新日志",
    "",
    "## 2026-12-03",
    "",
    "### Desktop · 2.0.0 Beta 21",
    "",
    "#### 修复",
    "",
    "- 修复桌面贴边栏问题。",
    "",
    "### Plugin · reading · 2.1.2",
    "",
    "#### 改进",
    "",
    "- 微信读书导入支持筛选。",
    "",
    "### Theme · sage · 1.1.0",
    "",
    "#### 改进",
    "",
    "- 优化深色模式对比度。",
    "",
    "### Web",
    "",
    "#### 新增",
    "",
    "- 网页端支持快捷键。",
    "",
    "### Cloud",
    "",
    "#### 安全与兼容性",
    "",
    "- 收紧令牌校验。",
    "",
    "# NavoPath Changelog",
    "",
    "## 2026-12-03",
    "",
    "### Desktop · 2.0.0 Beta 21",
    "",
    "#### Fixed",
    "",
    "- Fixed desktop Dock edge issue.",
    "",
    "### Plugin · reading · 2.1.2",
    "",
    "#### Improved",
    "",
    "- Added filtering to WeRead import.",
    "",
    "### Theme · sage · 1.1.0",
    "",
    "#### Improved",
    "",
    "- Refined dark-mode contrast.",
    "",
    "### Web",
    "",
    "#### Added",
    "",
    "- Added web keyboard shortcuts.",
    "",
    "### Cloud",
    "",
    "#### Security & Compatibility",
    "",
    "- Tightened token validation.",
  ].join("\n");

  it("parses multi-component Standard 1.0 updates without cross-language leakage", () => {
    const zh = parseStructuredChangelog(standardSource, "zh");
    expect(zh.dates).toHaveLength(1);
    expect(zh.dates[0].id).toBe("release-2026-12-03");
    expect(zh.dates[0].components.map((c) => c.component)).toEqual([
      "Desktop · 2.0.0 Beta 21",
      "Plugin · reading · 2.1.2",
      "Theme · sage · 1.1.0",
      "Web",
      "Cloud",
    ]);
    expect(zh.dates[0].components[1].categories[0]).toEqual({
      category: "改进",
      entries: ["微信读书导入支持筛选。"],
    });
    expect(zh.blocks.some((b) => b.text.includes("Fixed desktop"))).toBe(false);

    const en = parseStructuredChangelog(standardSource, "en");
    expect(en.dates).toHaveLength(1);
    expect(en.dates[0].components.map((c) => c.component)).toEqual(
      zh.dates[0].components.map((c) => c.component),
    );
    expect(en.blocks.some((b) => b.text.includes("修复桌面"))).toBe(false);
  });

  it("parses the full migrated repository CHANGELOG.md with unique anchors and descending dates", () => {
    const zh = parseStructuredChangelog(realChangelog, "zh");
    const en = parseStructuredChangelog(realChangelog, "en");

    expect(zh.dates.length).toBeGreaterThanOrEqual(100);
    expect(zh.dates.map((d) => d.date)).toEqual(en.dates.map((d) => d.date));

    const zhIds = zh.dates.map((d) => d.id);
    expect(new Set(zhIds).size).toBe(zhIds.length);
    for (let i = 1; i < zh.dates.length; i += 1) {
      expect(zh.dates[i].date < zh.dates[i - 1].date).toBe(true);
    }

    const dec02Zh = zh.dates.find((d) => d.date === "2026-12-02");
    expect(dec02Zh?.components.some((c) => c.component === "Desktop · 2.0.0 Beta 21")).toBe(true);
    expect(dec02Zh?.components.some((c) => c.component === "Plugin · schedule-templates · 2.0.0")).toBe(true);
    expect(dec02Zh?.components.some((c) => c.component === "Cloud")).toBe(true);
    expect(dec02Zh?.components.some((c) => c.component === "Web")).toBe(true);
  });

  it("deduplicates heading anchor ids when legacy fixtures contain colliding titles", () => {
    const colliding = [
      "# NavoPath 更新日志",
      "## 2026-08-30",
      "### Web",
      "#### 新增",
      "- 第一条",
      "## 2026-08-30",
      "### Web",
      "#### 修复",
      "- 第二条",
    ].join("\n");
    const parsed = parseStructuredChangelog(colliding, "zh");
    expect(parsed.dates.map((d) => d.id)).toEqual(["release-2026-08-30", "release-2026-08-30-2"]);
  });
});

function createStorage(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return {
    get length() {
      return keys.length;
    },
    key(index: number) {
      return keys[index] ?? null;
    },
    getItem(key: string) {
      return entries[key] ?? null;
    },
  };
}

describe("resolveChangelogLanguage", () => {
  it("uses an explicit supported query language without reading storage", () => {
    const storage = {
      get length(): number {
        throw new Error("storage unavailable");
      },
      key: () => null,
      getItem: () => null,
    };

    expect(resolveChangelogLanguage("?lang=en", storage, "zh-CN")).toBe("en");
  });

  it("ignores malformed entries and selects the newest valid account cache", () => {
    const storage = createStorage({
      "navopath-bootstrap:broken": "{",
      "navopath-bootstrap:older": JSON.stringify({
        savedAt: "2026-07-01T08:00:00.000Z",
        settings: { language: "en" },
      }),
      "navopath-bootstrap:newer": JSON.stringify({
        savedAt: "2026-07-02T08:00:00.000Z",
        settings: { language: "zh" },
      }),
    });

    expect(resolveChangelogLanguage("", storage, "en-US")).toBe("zh");
  });

  it("uses preview settings when account caches are malformed", () => {
    const storage = createStorage({
      "navopath-bootstrap:broken": "not-json",
      "planner-preview-settings": JSON.stringify({ language: "en" }),
    });

    expect(resolveChangelogLanguage("", storage, "zh-CN")).toBe("en");
  });

  it("falls back to the browser language when storage cannot be read", () => {
    const storage = {
      get length(): number {
        throw new Error("storage unavailable");
      },
      key: () => null,
      getItem: () => {
        throw new Error("storage unavailable");
      },
    };

    expect(resolveChangelogLanguage("", storage, "zh-Hans")).toBe("zh");
    expect(resolveChangelogLanguage("", storage, "fr-FR")).toBe("en");
  });
});
