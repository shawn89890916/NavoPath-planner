import { archivedDesktopReleases, desktopVersion, verifiedDesktopReleaseVersions, verifiedDesktopReleaseUrl } from "./changelogReleaseIndex";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import realChangelog from "../CHANGELOG.md?raw";
import ChangelogPage, { changelogSummary, filterChangelogDates, getChangelogChannel, groupChangelogBetas, mergeDesktopArchive, localizeChangelog, parseStructuredChangelog, resolveChangelogLanguage, splitWebChannels } from "./ChangelogPage";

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

describe("release channels", () => {
  it("defaults to stable, preserves original fragments and restores Beta details links", () => {
    expect(getChangelogChannel("")).toBe("desktop");
    expect(getChangelogChannel("?lang=en", "#release-2026-12-16")).toBe("all");
    expect(getChangelogChannel("?lang=en", "#release-beta-2-2-2-5")).toBe("beta");
    expect(getChangelogChannel("?channel=web&lang=en")).toBe("web");
  });

  it("preserves the full source history, hides known tag-only builds from Beta, and groups duplicate exact versions", () => {
    for (const language of ["en", "zh"] as const) {
      const dates = parseStructuredChangelog(realChangelog, language).dates;
      expect(filterChangelogDates(dates, "all")).toEqual(dates);
      expect(filterChangelogDates(dates, "all").flatMap(day => day.components).map(c => c.component)).toContain("Desktop · 2.2.2 Beta 4");
      expect(filterChangelogDates(dates, "desktop").flatMap(day => day.components).every(c => /^Desktop · \d+\.\d+\.\d+$/.test(c.component))).toBe(true);
      const groups = groupChangelogBetas(dates);
      const current = groups.find(group => group.version === "2.2.2")!;
      expect(current.entries.map(entry => entry.beta)).toEqual([17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 2, 1]);
      expect(current.entries.find(entry => entry.beta === 5)?.releaseUrl).toMatch(/v2\.2\.2-beta\.5$/);
      const older = groups.find(group => group.version === "1.7.0")!;
      const repeated = older.entries.filter(entry => entry.beta === 148);
      expect(repeated).toHaveLength(1);
      expect(repeated[0].notes).toHaveLength(2);
      expect(repeated[0].releaseUrl).toMatch(/v1\.7\.0-beta\.148$/);
      const unpublishedEvidence = groups.find(group => group.version === "2.1.1")?.entries[0];
      expect(unpublishedEvidence?.releaseUrl).toBeUndefined();
    }
  });
});

describe("channel navigation markup", () => {
  it("offers named, native keyboard buttons with one selected channel", () => {
    const html = renderToStaticMarkup(createElement(ChangelogPage));
    expect(html).toContain('role="group" aria-label="Release channels"');
    for (const label of ["Stable", "Beta", "Web &amp; Cloud", "Plugins", "Integrations", "All"]) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).toContain('aria-pressed="true">Stable</button>');
    expect(html).not.toContain('aria-pressed="true">Beta</button>');
  });

  it("exposes verified release links and accessible native Beta disclosure controls", () => {
    vi.stubGlobal("window", { location: { search: "?channel=beta&lang=en", hash: "" } });
    try {
      const html = renderToStaticMarkup(createElement(ChangelogPage));
      expect(html).toContain('aria-pressed="true">Beta</button>');
      expect(html).toContain('id="release-beta-2-2-2-17"');
      expect(html).toContain('value="release-beta-2-2-2-14"');
      expect(html).toContain('value="release-beta-2-2-2-13"');
      expect(html).toContain('value="release-beta-2-2-2-12"');
      expect(html).toContain('value="release-beta-2-2-2-11"');
      expect(html).toContain('value="release-beta-2-2-2-5"');
      expect(html).toContain('Open habit management from the title');
      expect(html).toContain('value="release-beta-1-7-0-148"');
      expect(html).toContain("https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.2-beta.17");
      expect(html).not.toContain('https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.2-beta.5');
      expect(html).not.toContain('id="release-beta-2-2-2-4"');
      expect(html).not.toContain('Historical notes');
      expect(html).not.toContain('Published on GitHub');
      expect(html).toContain('>Beta 5 · 2026-12-16</option>');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("keeps dated website, app, Cloud, and ambiguous Web notes distinct without deleting any", () => {
  const line = (component: string, entries: string[]) => ({ component, categories: [{ category: "Improved", entries }] });
  const data = [{ id: "release-day", date: "2026-12-18", components: [
    line("Web", ["Improved the download page", "Fixed app.navopath.com startup", "Restored browser behavior", "Updated the official website and the web app"]),
    line("Cloud", ["Sync stability"]),
  ] }];
  const [day] = splitWebChannels(data, [], "en");
  expect(day.id).toBe("release-day");
  expect(day.components.map(c => [c.component, c.categories[0].entries])).toEqual([
    ["Product website", ["Improved the download page"]],
    ["Web app", ["Fixed app.navopath.com startup"]],
    ["Web history", ["Restored browser behavior", "Updated the official website and the web app"]],
    ["Cloud services", ["Sync stability"]],
  ]);
});

it("gives current releases one accurate sentence and never cuts an older entry mid-clause", () => {
  const zh = parseStructuredChangelog(realChangelog, "zh");
  const b11 = zh.dates.flatMap(day => day.components).find(note => note.component === "Desktop · 2.2.2 Beta 11")!;
  expect(changelogSummary(b11, "zh")).toBe("你可以把项目拖到时间轴上安排时间");
  const source = { component:"Desktop · 1.0.0", categories: [{ category:"Fixed", entries:["This keeps the title and date aligned for users. A second sentence stays in the details."] }] };
  expect(changelogSummary(source, "en")).toBe("This keeps the title and date aligned for users.");
  const long = "This detailed release note will not be shortened in the middle of a sentence because the original information remains important to the user.";
  expect(changelogSummary({ ...source, categories:[{category:"Fixed",entries:[long]}] }, "en")).toBe(long);
});

it("describes older visible releases in plain language without losing the preview qualifier", () => {
  const dates = parseStructuredChangelog(realChangelog, "zh").dates;
  const notes = dates.flatMap(day => day.components);
  const summary = (component: string) => changelogSummary(notes.find(note => note.component === component)!, "zh");
  expect(summary("Desktop · 1.7.0")).toBe("关闭统计面板不再崩溃");
  expect(summary("Desktop · 2.2.1 Beta 7")).toBe("Navo AI 统一了界面图标");
  expect(summary("Desktop · 1.7.0 Beta 153")).toBe("预览版的每日概览会自动刷新任务和日程");
});

describe("official desktop release archive", () => {
  it("lists every verified binary release in both languages without losing the historical baseline", () => {
    expect(verifiedDesktopReleaseVersions.size).toBeGreaterThanOrEqual(328);
    const publishedBetas = [...verifiedDesktopReleaseVersions].filter(version => version.includes("-beta."));
    expect(publishedBetas.length).toBeGreaterThanOrEqual(246);
    expect(archivedDesktopReleases.length).toBe(41);
    for (const language of ["zh", "en"] as const) {
      const canonical = parseStructuredChangelog(realChangelog, language).dates;
      const complete = mergeDesktopArchive(canonical, language);
      const official = new Set(complete.flatMap(day => day.components.flatMap(note => {
        const version = desktopVersion(note.component);
        return version && verifiedDesktopReleaseUrl(version) ? [version] : [];
      })));
      expect(official).toEqual(verifiedDesktopReleaseVersions);
      const original = complete.find(day => day.date === "2026-12-13")?.components.find(note => note.component === "Desktop · 2.1.0");
      expect(original?.archive).toBeUndefined();
      expect(original?.categories.flatMap(category => category.entries)).toHaveLength(5);
      const missing = complete.flatMap(day => day.components).find(note => note.component === "Desktop · 1.2.49");
      expect(missing?.archive).toBe("missing");
      expect(missing?.categories.flatMap(category => category.entries)).toEqual([
        language === "zh" ? "原始更新说明不可核实" : "Original notes could not be verified",
      ]);
      const beta = groupChangelogBetas(filterChangelogDates(complete, "beta")).flatMap(series => series.entries);
      expect(beta.filter(entry => entry.releaseUrl)).toHaveLength(publishedBetas.length);
      const beta14 = beta.filter(entry => entry.id === "release-beta-2-2-2-14");
      expect(beta14).toHaveLength(1);
      expect(beta14[0].notes).toHaveLength(1);
      expect(beta14[0].notes[0].archive).toBeUndefined();
      expect(beta14[0].notes[0].categories.flatMap(category => category.entries)).toHaveLength(2);
      expect(beta14[0].releaseUrl).toBe("https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.2-beta.14");
      const beta13 = beta.filter(entry => entry.id === "release-beta-2-2-2-13");
      expect(beta13).toHaveLength(1);
      expect(beta13[0].notes).toHaveLength(1);
      expect(beta13[0].notes[0].archive).toBeUndefined();
      expect(beta13[0].notes[0].categories.flatMap(category => category.entries)).toHaveLength(7);
      expect(beta13[0].releaseUrl).toBe("https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.2-beta.13");
      const beta223 = beta.filter(entry => entry.id === "release-beta-2-2-3-9");
      expect(beta223).toHaveLength(1);
      expect(beta223[0].releaseUrl).toBe("https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.3-beta.9");
      const beta223Start = beta.filter(entry => entry.id === "release-beta-2-2-3-2");
      expect(beta223Start).toHaveLength(1);
      expect(beta223Start[0].releaseUrl).toBe("https://github.com/shawn89890916/NavoPath-planner/releases/tag/v2.2.3-beta.2");
      expect(beta.find(entry => entry.id === "release-beta-2-0-0-44")?.releaseUrl).toMatch(/v2\.0\.0-beta\.44$/);
      expect(beta.find(entry => entry.id === "release-beta-1-6-4-2")?.notes[0].archive).toBe("tag");
      expect(beta.filter(entry => entry.id === "release-beta-1-7-0-148")).toHaveLength(1);
    }
  });

  it("does not link tag-only records or unrelated integration archives", () => {
    expect(verifiedDesktopReleaseUrl("2.2.2-beta.4")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("2.2.2-beta.99")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("2.2.3-beta.1")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("2.2.3-beta.4")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("2.2.3-beta.5")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("navopath-sync-v1.0.2")).toBeUndefined();
    expect(verifiedDesktopReleaseUrl("1.0.0")).toMatch(/v1\.0\.0$/);
  });
});
