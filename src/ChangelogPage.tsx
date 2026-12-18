import { useEffect, useMemo, useState } from "react";
import changelog from "../CHANGELOG.md?raw";
import type { Language } from "./types";
import { archivedDesktopReleases, desktopVersion, verifiedDesktopReleaseUrl } from "./changelogReleaseIndex";
import "./changelog.css";

export type ChangelogBlock = { type: "h1" | "h2" | "h3" | "h4" | "li" | "p"; text: string; id?: string };
type LanguageStorage = Pick<Storage, "getItem" | "key" | "length">;
type StoredLanguage = { language: Language; savedAt: string };

export type ChangelogCategoryGroup = {
  category: string;
  entries: string[];
};

export type ChangelogComponentGroup = {
  component: string;
  categories: ChangelogCategoryGroup[];
  archive?: "release" | "tag" | "missing";
};

export type ChangelogDateSection = {
  date: string;
  id: string;
  components: ChangelogComponentGroup[];
};

export type StructuredChangelog = {
  title: string;
  dates: ChangelogDateSection[];
  blocks: ChangelogBlock[];
};

const hasChinese = (value: string) => /\p{Script=Han}/u.test(value);

function uniqueHeadingId(text: string, seenIds: Set<string>) {
  const slug = text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "section";
  const base = `release-${slug}`;
  let candidate = base;
  let suffix = 2;
  while (seenIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  seenIds.add(candidate);
  return candidate;
}

export function localizeChangelog(source: string, language: Language) {
  const lines = source.split(/\r?\n/);
  const sectionStarts = lines.flatMap((line, index) => /^#{1,2} /.test(line) ? [index] : []);
  const chapterTitles = new Set<string>();
  let sectionLanguage: Language = "zh";
  let mixedArchive = false;

  const sections = sectionStarts.flatMap((start, index) => {
    const line = lines[start];
    if (line.startsWith("# ")) {
      sectionLanguage = hasChinese(line) ? "zh" : "en";
      mixedArchive = chapterTitles.has(line);
      chapterTitles.add(line);
      return [];
    }
    const end = sectionStarts[index + 1] ?? lines.length;
    const heading = line.slice(3).trim();
    // Legacy compatibility: repeated chapter headings introduced mixed-language H2 sections.
    const entryLanguage = mixedArchive && !/^\d{4}-\d{2}-\d{2}$/.test(heading)
      ? hasChinese(heading) ? "zh" : "en"
      : sectionLanguage;
    return [{ heading, body: lines.slice(start + 1, end).join("\n").trim(), entryLanguage }];
  });

  const seen = new Set<string>();
  const selected = sections.flatMap(({ heading, body, entryLanguage }) => {
    if (heading === "本轮补充 / Current update") {
      const bodyLines = body.split("\n");
      const subsectionStarts = bodyLines.flatMap((line, index) => line.startsWith("### ") ? [index] : []);
      const subsections = subsectionStarts.flatMap((start, index) => {
        const end = subsectionStarts[index + 1] ?? bodyLines.length;
        const title = bodyLines[start].slice(4).trim();
        if (hasChinese(title) !== (language === "zh")) return [];
        return [bodyLines.slice(start, end).join("\n").trim()];
      });
      if (!subsections.length) return [];
      const localizedHeading = language === "zh" ? "历史补充记录" : "Earlier updates";
      return [`## ${localizedHeading}\n\n${subsections.join("\n\n")}`];
    }

    if (entryLanguage !== language) return [];
    const section = `## ${heading}\n\n${body}`.trim();
    if (seen.has(section)) return [];
    seen.add(section);
    return [section];
  });

  const title = language === "zh" ? "# NavoPath 更新日志" : "# NavoPath Changelog";
  return [title, ...selected].join("\n\n");
}

export function parseStructuredChangelog(source: string, language: Language): StructuredChangelog {
  const localized = localizeChangelog(source, language);
  const blocks: ChangelogBlock[] = [];
  const dates: ChangelogDateSection[] = [];
  const seenIds = new Set<string>();

  let title = language === "zh" ? "NavoPath 更新日志" : "NavoPath Changelog";
  let currentDate: ChangelogDateSection | null = null;
  let currentComponent: ChangelogComponentGroup | null = null;
  let currentCategory: ChangelogCategoryGroup | null = null;

  for (const rawLine of localized.split(/\r?\n/)) {
    const value = rawLine.trim();
    if (!value) continue;
    if (value.startsWith("#### ")) {
      const text = value.slice(5).trim();
      blocks.push({ type: "h4", text });
      if (currentDate) {
        if (!currentComponent) {
          currentComponent = { component: "General", categories: [] };
          currentDate.components.push(currentComponent);
        }
        currentCategory = { category: text, entries: [] };
        currentComponent.categories.push(currentCategory);
      }
      continue;
    }
    if (value.startsWith("### ")) {
      const text = value.slice(4).trim();
      blocks.push({ type: "h3", text });
      if (currentDate) {
        currentComponent = { component: text, categories: [] };
        currentDate.components.push(currentComponent);
        currentCategory = null;
      }
      continue;
    }
    if (value.startsWith("## ")) {
      const text = value.slice(3).trim();
      const id = uniqueHeadingId(text, seenIds);
      blocks.push({ type: "h2", text, id });
      currentDate = { date: text, id, components: [] };
      dates.push(currentDate);
      currentComponent = null;
      currentCategory = null;
      continue;
    }
    if (value.startsWith("# ")) {
      title = value.slice(2).trim();
      blocks.push({ type: "h1", text: title });
      continue;
    }
    if (value.startsWith("- ")) {
      const text = value.slice(2).trim();
      blocks.push({ type: "li", text });
      if (currentDate) {
        if (!currentComponent) {
          currentComponent = { component: "General", categories: [] };
          currentDate.components.push(currentComponent);
        }
        if (!currentCategory) {
          currentCategory = { category: "", entries: [] };
          currentComponent.categories.push(currentCategory);
        }
        currentCategory.entries.push(text);
      }
      continue;
    }
    blocks.push({ type: "p", text: value });
  }

  return { title, dates, blocks };
}

function parseStoredObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function resolveChangelogLanguage(
  search: string,
  storage: LanguageStorage,
  browserLanguage: string,
): Language {
  const requested = new URLSearchParams(search).get("lang");
  if (requested === "zh" || requested === "en") return requested;

  const cached: StoredLanguage[] = [];
  let storageLength = 0;
  try {
    storageLength = storage.length;
  } catch {
    // Continue to the browser-language fallback when storage is unavailable.
  }
  for (let index = 0; index < storageLength; index += 1) {
    try {
      const key = storage.key(index);
      if (!key?.startsWith("navopath-bootstrap:")) continue;
      const value = parseStoredObject(storage.getItem(key));
      const settings = value?.settings;
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) continue;
      const language = (settings as Record<string, unknown>).language;
      if (language !== "zh" && language !== "en") continue;
      cached.push({
        language,
        savedAt: typeof value.savedAt === "string" ? value.savedAt : "",
      });
    } catch {
      // One unreadable cache entry must not hide the other accounts.
    }
  }
  cached.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  if (cached[0]) return cached[0].language;

  try {
    const preview = parseStoredObject(storage.getItem("planner-preview-settings"));
    if (preview?.language === "zh" || preview?.language === "en") return preview.language;
  } catch {
    // Fall through to the browser language when storage is unavailable.
  }
  return browserLanguage.toLowerCase().startsWith("zh") ? "zh" : "en";
}

function accountLanguage(): Language {
  if (typeof window === "undefined") return "en";
  try {
    return resolveChangelogLanguage(window.location.search, localStorage, navigator.language);
  } catch {
    return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
  }
}

const channels = ["desktop", "beta", "web", "plugins", "integrations", "all"] as const;
export type ChangelogChannel = typeof channels[number];
const betaHeadingPattern = /^Desktop · (\d+\.\d+\.\d+) Beta (\d+)$/;
// These Git tags were never public packaged prereleases; their original notes remain in All/date history.
const tagOnlyBeta = new Set(["2.2.2-beta.3", "2.2.2-beta.4"]);

export function mergeDesktopArchive(dates: ChangelogDateSection[], language: Language) {
  const byDate = new Map(dates.map(day => [day.date, day]));
  const represented = new Set(dates.flatMap(day => day.components.map(note => desktopVersion(note.component))));
  for (const [version, date, archive] of archivedDesktopReleases) {
    if (represented.has(version)) continue;
    const day = byDate.get(date) ?? { date, id: `release-${date}`, components: [] };
    const component = "Desktop · " + version.replace("-beta.", " Beta ");
    const brief = archive === "missing"
      ? (language === "zh" ? "原始更新说明不可核实" : "Original notes could not be verified")
      : (language === "zh" ? "原始说明见 GitHub" : "See the original notes on GitHub");
    byDate.set(date, { ...day, components: [...day.components, { component, archive, categories: [{ category: "", entries: [brief] }] }] });
    represented.add(version);
  }
  return [...byDate.values()].sort((a, b) => {
    const dated = (day: ChangelogDateSection) => /^\d{4}-/.test(day.date);
    return Number(dated(b)) - Number(dated(a)) || b.date.localeCompare(a.date);
  });
}

export function getChangelogChannel(search: string, hash = ""): ChangelogChannel {
  const channel = new URLSearchParams(search).get("channel");
  if (channels.find(candidate => candidate === channel)) return channel as ChangelogChannel;
  return hash.startsWith("#release-beta-") ? "beta" : hash.startsWith("#release-") ? "all" : "desktop";
}

export function filterChangelogDates(dates: ChangelogDateSection[], channel: ChangelogChannel) {
  if (channel === "all") return dates;
  return dates.flatMap(day => {
    const components = day.components.filter(({ component }) => {
      switch (channel) {
        case "desktop": return /^Desktop · \d+\.\d+\.\d+$/.test(component);
        case "beta": return betaHeadingPattern.test(component);
        case "web": return component === "Web" || component === "Cloud";
        case "plugins": return /^(Plugin|Theme) · /.test(component);
        case "integrations": return /^Integration · /.test(component);
      }
    });
    return components.length ? [{ ...day, components }] : [];
  });
}

export function splitWebChannels(selected: ChangelogDateSection[], opposite: ChangelogDateSection[], language: Language): ChangelogDateSection[] {
  const dates = new Map(opposite.map(day => [day.date, day]));
  const labels = language === "zh" ? ["官网", "网页版 App", "网页历史", "云端服务"] : ["Product website", "Web app", "Web history", "Cloud services"];
  return selected.map(day => {
    const otherWeb = dates.get(day.date)?.components.filter(row => row.component === "Web") ?? [];
    let webIndex = 0;
    const byKind: ChangelogCategoryGroup[][] = [[], [], [], []];
    for (const component of day.components) {
      if (component.component === "Cloud") {
        byKind[3].push(...component.categories);
        continue;
      }
      const translated = otherWeb[webIndex++];
      component.categories.forEach(({ category, entries }, i) => {
        const groups: string[][] = [[], [], []];
        entries.forEach((entry, j) => {
          const text = entry + " " + (translated?.categories[i]?.entries[j] ?? "");
          const website = /官网|下载页|marketing (?:site|homepage)|product (?:site|landing page)|download page|official website/i.test(text);
          const app = /app\.navopath\.com|网页版\s*App|网页版工作区|(?:the|browser-based|installed) web app/i.test(text);
          groups[website && !app ? 0 : app && !website ? 1 : 2].push(entry);
        });
        groups.forEach((entries, k) => { if (entries.length) byKind[k].push({ category, entries }); });
      });
    }
    return { ...day, components: byKind.flatMap((categories, k) => categories.length ? [{ component: labels[k], categories }] : []) };
  });
}

export function groupChangelogBetas(dates: ChangelogDateSection[]) {
  type Entry = { notes: Array<ChangelogComponentGroup & { date: string }>; beta: number; id: string; releaseUrl?: string };
  const bySeries = new Map<string, Map<number, Entry>>();
  for (const day of dates) for (const component of day.components) {
    const match = betaHeadingPattern.exec(component.component);
    if (!match) continue;
    const [, version, betaText] = match;
    const beta = Number(betaText);
    const tag = `${version}-beta.${beta}`;
    if (tagOnlyBeta.has(tag)) continue;
    const matching = bySeries.get(version) ?? new Map<number, Entry>();
    bySeries.set(version, matching);
    if (!matching.has(beta)) matching.set(beta, {
      beta, id: `release-beta-${version.replaceAll(".", "-")}-${beta}`, notes: [],
      releaseUrl: verifiedDesktopReleaseUrl(tag),
    });
    matching.get(beta)!.notes.push({ ...component, date: day.date });
  }
  return Array.from(bySeries, ([version, matching]) => {
    const entries = [...matching.values()].sort((a, b) => b.notes[0].date.localeCompare(a.notes[0].date) || b.beta - a.beta);
    return { version, id: "release-beta-" + version.replaceAll(".", "-"), entries };
  });
}

const shortNotes: Record<string, [string, string]> = {
  "Desktop · 2.2.1": ["新云端账号可连接 MCP 和日历", "New cloud accounts can connect MCP and calendars"],
  "Desktop · 2.2.0": ["桌面版恢复了注册、登录和跨设备同步", "Desktop restores sign-up, sign-in and cross-device sync"],
  "Desktop · 2.0.0": ["你可以把任务拖到时间轴上排程", "You can drag tasks onto the timeline to plan them"],
  "Desktop · 1.7.0": ["关闭统计面板不再崩溃", "Closing the metrics panel no longer crashes the app"],
  "Desktop · 1.6.3": ["你可以从插件市场安装看板", "You can install a Kanban board from the plugin marketplace"],
  "Desktop · 1.6.2": ["课表插件可以导入课程和自习安排", "The timetable plugin can import classes and self-study sessions"],
  "Desktop · 2.2.2 Beta 11": ["你可以把项目拖到时间轴上安排时间", "You can schedule time by dragging a project onto the timeline"],
  "Desktop · 2.2.2 Beta 10": ["你可以在导入前预览 Linear 等应用的任务", "You can preview Linear tasks before importing them"],
  "Desktop · 2.2.1 Beta 7": ["Navo AI 统一了界面图标", "Navo AI now uses the same icon across its screens"],
  "Desktop · 2.2.0 Beta 25": ["桌面版恢复了账号注册、登录和同步", "Desktop restores sign-up, sign-in and workspace sync"],
  "Desktop · 2.1.1 Beta 1": ["从备份恢复时会找回插件和设置", "Restoring a backup brings back plugins and their settings"],
  "Desktop · 2.0.1 Beta 5": ["按右方向键只会展开菜单，不会误删内容", "The right arrow opens submenus without accidentally deleting items"],
  "Desktop · 2.0.0 Beta 47": ["登录和注册共用一个表单", "Sign-in and sign-up now share one form"],
  "Desktop · 1.7.0 Beta 153": ["预览版的每日概览会自动刷新任务和日程", "In preview, Daily Overview refreshes tasks and calendar events automatically"],
  "Desktop · 1.6.3 Beta 15": ["竖屏的规划侧栏延伸到了内容顶部", "The planning sidebar reaches the top of the content in portrait mode"],
  "Desktop · 1.5.2 Beta 2": ["插件工具栏统一了图标大小和点击区域", "The plugin toolbar now uses consistent icon and button sizes"],
  "Web": ["你可以先看简短的更新摘要，再展开原始记录", "You can scan a short update summary before opening the original notes"],
};

export function changelogSummary(note: ChangelogComponentGroup, language: Language, date?: string) {
  const curated = note.component === "Web" && date !== "2026-12-18" ? undefined : shortNotes[note.component];
  if (curated) return curated[language === "zh" ? 0 : 1];
  const sentences = note.categories.flatMap(({ entries }) => entries.flatMap(text => text
    .split(/(?<=[。！？])|(?<=[.!?])\s+(?=[A-Z])/u)
    .map(sentence => sentence.trim()).filter(Boolean)));
  const limit = language === "zh" ? 48 : 108;
  return sentences.find(text => text.length <= limit) ?? sentences[0] ?? "";
}

function ComponentNotes({ categories }: Pick<ChangelogComponentGroup, "categories">) {
  return <>{categories.map(({ category, entries }, index) => <div key={index}>
    {category && <h4>{category}</h4>}
    {entries.map((text, entryIndex) => <p className="entry" key={entryIndex}>{text}</p>)}
  </div>)}</>;
}

function componentLabel(component: string, language: Language) {
  if (component.startsWith("Desktop · ")) return component.slice("Desktop · ".length);
  if (language === "en") return component;
  if (component === "Web") return "网页";
  if (component === "Cloud") return "云端";
  return component.replace(/^Plugin · /, "插件 · ").replace(/^Theme · /, "主题 · ").replace(/^Integration · /, "集成 · ");
}

function fragmentId(hash: string) {
  const raw = hash.slice(1);
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export default function ChangelogPage() {
  const [language, setLanguage] = useState<Language>(accountLanguage);
  const [channel, setChannel] = useState<ChangelogChannel>(() => typeof window === "undefined"
    ? "desktop" : getChangelogChannel(window.location.search, window.location.hash));
  const [target, setTarget] = useState(() => typeof window === "undefined" ? "" : fragmentId(window.location.hash));
  const labels: Record<ChangelogChannel, string> = language === "zh"
    ? { desktop: "正式版", beta: "Beta", web: "网页与云端", plugins: "插件", integrations: "集成", all: "全部" }
    : { desktop: "Stable", beta: "Beta", web: "Web & Cloud", plugins: "Plugins", integrations: "Integrations", all: "All" };
  const detailsLabel = language === "zh" ? "详情" : "Details";
  const { title, dates } = useMemo(() => {
    const parsed = parseStructuredChangelog(changelog, language);
    return { title: parsed.title, dates: mergeDesktopArchive(parsed.dates, language) };
  }, [language]);
  const releaseLinkLabel = language === "zh" ? "打开 GitHub 发布页" : "Open GitHub release";
  const selected = useMemo(() => {
    const filtered = filterChangelogDates(dates, channel);
    return channel === "web" ? splitWebChannels(filtered, parseStructuredChangelog(changelog, language === "zh" ? "en" : "zh").dates, language) : filtered;
  }, [dates, channel, language]);
  const beta = useMemo(() => channel === "beta" ? groupChangelogBetas(selected) : [], [channel, selected]);
  const toc = channel === "beta" ? beta.map(({ id, version }) => ({ id, label: version }))
    : selected.map(({ id, date }) => ({ id, label: date }));

  function chooseChannel(next: ChangelogChannel) {
    if (next === channel) return;
    const url = new URL(window.location.href);
    if (next === "desktop") url.searchParams.delete("channel"); else url.searchParams.set("channel", next);
    url.hash = "";
    window.history.pushState(null, "", url);
    setTarget("");
    setChannel(next);
  }
  function chooseVersion(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("channel", "beta");
    url.hash = id;
    window.history.replaceState(null, "", url);
    setTarget(id);
  }
  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);
  useEffect(() => {
    const read = () => {
      setChannel(getChangelogChannel(window.location.search, window.location.hash));
      setTarget(fragmentId(window.location.hash));
    };
    window.addEventListener("popstate", read);
    window.addEventListener("hashchange", read);
    return () => { window.removeEventListener("popstate", read); window.removeEventListener("hashchange", read); };
  }, []);
  useEffect(() => {
    if (!target.startsWith("release-")) return;
    const element = document.getElementById(target);
    if (!element) return;
    if (element instanceof HTMLDetailsElement) element.open = true;
    const ancestor = element.closest("details");
    if (ancestor) ancestor.open = true;
    const date = element.parentElement?.matches(".np-changelog-day") ? element.parentElement : null;
    if (date) for (const note of date.querySelectorAll("details")) note.open = true;
    if (!element.contains(document.activeElement) && !ancestor?.contains(document.activeElement)) element.scrollIntoView();
  }, [channel, target]);

  const tocLinks = toc.map(({ id, label }) => <a key={id} href={`#${id}`} onClick={event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("channel") === channel) return;
    url.searchParams.set("channel", channel);
    window.history.replaceState(null, "", url);
  }}>{label}</a>);
  return <main className="np-changelog">
    <nav>
      <a href="/" aria-label={language === "zh" ? "返回 NavoPath" : "Back to NavoPath"}>&larr; NavoPath</a>
      <div className="np-changelog-tools">
        <a href="/download">{language === "zh" ? "下载" : "Download"}</a>
        <div className="np-changelog-language" aria-label={language === "zh" ? "日志语言" : "Changelog language"}>
          <button type="button" aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>中文</button>
          <button type="button" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
        </div>
      </div>
    </nav>
    <article>
      <h1>{title}</h1>
      <div className="np-changelog-channels" role="group" aria-label={language === "zh" ? "发布渠道" : "Release channels"}>
        {channels.map(key => <button type="button" key={key} aria-pressed={channel === key} onClick={() => chooseChannel(key)}>{labels[key]}</button>)}
      </div>
      <details className="np-changelog-toc">
        <summary>{channel === "beta" ? (language === "zh" ? "跳到版本" : "Jump to a version") : (language === "zh" ? "跳到日期" : "Jump to a date")}</summary>
        <nav aria-label={language === "zh" ? "更新日志目录" : "Changelog contents"}>{tocLinks}</nav>
      </details>
      {channel === "beta" ? beta.map(({ version, id, entries }) => {
        const latest = entries.find(entry => entry.notes.some(note => !note.archive)) ?? entries[0];
        const active = entries.find(entry => entry.id === target) ?? entries[0];
        return <details className="np-changelog-item" key={id} id={id}>
          <summary className="np-changelog-summary">
            <strong>{version} Beta</strong>
            <span className="np-changelog-summary-line">{changelogSummary(latest.notes[0], language, latest.notes[0].date)}</span>
            <span className="np-changelog-details-label" aria-hidden="true">{detailsLabel}</span>
          </summary>
          <div className="np-changelog-detail-body">
            <div className="np-changelog-version-toolbar">
              <label>{language === "zh" ? "版本" : "Version"} <select value={active.id} onChange={event => chooseVersion(event.target.value)}>
                {entries.map(entry => <option key={entry.id} value={entry.id}>Beta {entry.beta} · {entry.notes[0].date}</option>)}
              </select></label>
              {active.releaseUrl && <a href={active.releaseUrl}>{releaseLinkLabel}</a>}
            </div>
            <div id={active.id}>
              {active.notes.map((note, index) => <div key={index}>
                {active.notes.length > 1 && <h3>{note.date}</h3>}
                {!note.archive && <ComponentNotes categories={note.categories} />}
                {note.archive === "tag" && <a href={`https://github.com/shawn89890916/NavoPath-planner/blob/v${desktopVersion(note.component)}/CHANGELOG.md`}>
                  {language === "zh" ? "查看原始版本记录" : "Read the original tagged notes"}
                </a>}
              </div>)}
            </div>
          </div>
        </details>;
      }) : selected.map(day => <section className="np-changelog-day" key={day.id}>
        <h2 id={day.id}>{day.date}</h2>
        {day.components.map((note, index) => {
          const release = verifiedDesktopReleaseUrl(desktopVersion(note.component));
          return <details className="np-changelog-item" key={index}>
          <summary className="np-changelog-summary">
            <strong>{componentLabel(note.component, language)}</strong>
            <span className="np-changelog-summary-line">{changelogSummary(note, language, day.date)}</span>
            <span className="np-changelog-details-label" aria-hidden="true">{detailsLabel}</span>
          </summary>
          <div className="np-changelog-detail-body">
            {!note.archive && <ComponentNotes categories={note.categories} />}
            {release && <a href={release}>{releaseLinkLabel}</a>}
          </div>
        </details>;
        })}
      </section>)}
    </article>
  </main>;
}
