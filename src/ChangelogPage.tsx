import { useEffect, useMemo, useState } from "react";
import changelog from "../CHANGELOG.md?raw";
import type { Language } from "./types";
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
const releaseRepository = "https://github.com/shawn89890916/NavoPath-planner/releases";
// Tag-only records remain in All/date history, not among packaged Beta releases.
const tagOnlyBeta = new Set(["2.2.2-beta.3", "2.2.2-beta.4"]);
// Confirmed published GitHub release records with non-source assets.
// This is positive evidence only: entries omitted here remain historical notes.
const publicBetaReleases: Record<string, readonly number[]> = {
  "2.2.1": [2, 3, 4, 5, 6, 7],
  "2.2.0": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
  "2.0.1": [1, 2, 4, 5],
  "2.0.0": [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 45, 46, 47],
  "1.7.0": [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 47, 48, 49, 50, 51, 52, 53, 54, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 69, 70, 71, 73, 75, 77, 78, 79, 80, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 110, 111, 112, 116, 118, 122, 123, 125, 126, 127, 130, 132, 133, 136, 137, 139, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153],
  "1.6.3": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  "1.5.2": [1, 2],
  "2.2.2": [1, 2, 5, 6, 7, 8, 9, 10, 11],
};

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

export function splitWebChannels(selected: ChangelogDateSection[], opposite: ChangelogDateSection[], language: Language) {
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
      releaseUrl: publicBetaReleases[version]?.includes(beta) ? `${releaseRepository}/tag/v${tag}` : undefined,
    });
    matching.get(beta)!.notes.push({ ...component, date: day.date });
  }
  return Array.from(bySeries, ([version, matching]) => {
    const entries = [...matching.values()].sort((a, b) => b.notes[0].date.localeCompare(a.notes[0].date) || b.beta - a.beta);
    const summary = [...new Set(entries.flatMap(entry => entry.notes.flatMap(note => note.categories.flatMap(category => category.entries))))].slice(0, 2);
    return { version, id: "release-beta-" + version.replaceAll(".", "-"), entries, summary };
  });
}

function ComponentNotes({ categories }: Pick<ChangelogComponentGroup, "categories">) {
  return <>{categories.map(({ category, entries }, index) => <div key={index}>
    {category && <h4>{category}</h4>}
    {entries.map((text, entryIndex) => <p className="entry" key={entryIndex}>{text}</p>)}
  </div>)}</>;
}

export default function ChangelogPage() {
  const [language, setLanguage] = useState<Language>(accountLanguage);
  const [channel, setChannel] = useState<ChangelogChannel>(() => typeof window === "undefined"
    ? "desktop" : getChangelogChannel(window.location.search, window.location.hash));
  const labels: Record<ChangelogChannel, string> = language === "zh"
    ? { desktop: "桌面正式版", beta: "桌面 Beta", web: "网页与云端", plugins: "插件与主题", integrations: "集成", all: "全部" }
    : { desktop: "Desktop", beta: "Desktop Beta", web: "Web & Cloud", plugins: "Plugins & Themes", integrations: "Integrations", all: "All" };
  const { title, dates } = useMemo(() => parseStructuredChangelog(changelog, language), [language]);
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
    setChannel(next);
  }
  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);
  useEffect(() => {
    const read = () => setChannel(getChangelogChannel(window.location.search, window.location.hash));
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith("release-")) return;
    let id = hash;
    try { id = decodeURIComponent(hash); } catch { /* Invalid URL fragment. */ }
    const element = document.getElementById(id);
    if (element instanceof HTMLDetailsElement) element.open = true;
    const ancestor = element?.parentElement?.closest("details");
    if (ancestor) ancestor.open = true;
    element?.scrollIntoView();
  }, [channel]);

  const tocLinks = toc.map(({ id, label }) => <a key={id} href={`#${id}`} onClick={event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("channel") === channel) return;
    url.searchParams.set("channel", channel);
    window.history.replaceState(null, "", url);
  }}>{label}</a>);
  const tocLabel = language === "zh" ? "更新日志目录" : "Changelog contents";
  return <main className="np-changelog">
    <nav>
      <a href="/">&larr; {language === "zh" ? "返回 NavoPath 工作区" : "Back to NavoPath"}</a>
      <div className="np-changelog-tools">
        <span>{language === "zh" ? "更新日志" : "RELEASE NOTES"}</span>
        <div className="np-changelog-language" aria-label={language === "zh" ? "日志语言" : "Changelog language"}>
          <button type="button" className={language === "zh" ? "active" : ""} aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>中文</button>
          <button type="button" className={language === "en" ? "active" : ""} aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
        </div>
      </div>
    </nav>
    <div className="np-changelog-layout">
      <article>
        <h1>{title}</h1>
        <div className="np-changelog-channels" role="group" aria-label={language === "zh" ? "发布渠道" : "Release channels"}>
          {channels.map(key => <button type="button" key={key} aria-pressed={channel === key} onClick={() => chooseChannel(key)}>{labels[key]}</button>)}
        </div>
        {channel === "beta" && <p className="np-changelog-channel-note">
          {language === "zh" ? "按版本系列查看 Beta 更新记录。有安装包的版本以 " : "Beta notes by version series. For available installers, see "}
          <a href={releaseRepository}>GitHub Releases</a>
          {language === "zh" ? " 为准。" : "."}
        </p>}
        <details className="np-changelog-mobile-toc">
          <summary>{language === "zh" ? "本页快速目录" : "On this page"}</summary>
          <nav aria-label={tocLabel}>{tocLinks}</nav>
        </details>
        {channel === "beta" ? beta.map(({ version, id, entries, summary }) => <section key={id}>
          <h2 id={id}>{version} Beta</h2>
          {summary.map(text => <p className="entry" key={text}>{text}</p>)}
          <details className="np-changelog-versions">
            <summary>{language === "zh" ? `查看 ${entries.length} 个版本的记录` : `View notes for ${entries.length} versions`}</summary>
            {([true, false] as const).map(verified => {
              const items = entries.filter(entry => Boolean(entry.releaseUrl) === verified);
              if (!items.length) return null;
              return <div key={String(verified)}>
                <h3 className="np-changelog-archive-label">{verified
                  ? (language === "zh" ? "GitHub 已发布" : "Published on GitHub")
                  : (language === "zh" ? "历史记录" : "Historical notes")}</h3>
                {items.map(entry => <details key={entry.id} id={entry.id}>
                  <summary><span>Beta {entry.beta}</span><span title={language === "zh" ? "记录日期" : "Notes date"}>{entry.notes[0].date}</span></summary>
                  {entry.releaseUrl && <a className="np-changelog-release-link" href={entry.releaseUrl}>{language === "zh" ? "打开 GitHub 发布页" : "Open GitHub release"} →</a>}
                  {entry.notes.map((note, index) => <div key={index}>
                    {entry.notes.length > 1 && <h4>{note.date}</h4>}
                    <ComponentNotes categories={note.categories} />
                  </div>)}
                </details>)}
              </div>;
            })}
          </details>
        </section>) : selected.map(day => <section key={day.id}>
          <h2 id={day.id}>{day.date}</h2>
          {day.components.map(({ component, categories }, index) => <div key={index}>
            <h3>{component}</h3><ComponentNotes categories={categories} />
          </div>)}
        </section>)}
      </article>
      <aside className="np-changelog-toc">
        <nav className="np-changelog-desktop-toc" aria-label={tocLabel}>
          <span>{language === "zh" ? "本页内容" : "ON THIS PAGE"}</span>
          {tocLinks}
        </nav>
      </aside>
    </div>
  </main>;
}
