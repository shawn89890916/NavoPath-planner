import { Fragment, useEffect, useMemo, useState } from "react";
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
  try {
    return resolveChangelogLanguage(window.location.search, localStorage, navigator.language);
  } catch {
    return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
  }
}

export default function ChangelogPage() {
  const [language, setLanguage] = useState<Language>(accountLanguage);
  const loader = changelog as unknown as string | (() => Promise<string>);
  const [source, setSource] = useState<string>(() => (typeof loader === "string" ? loader : ""));
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (typeof loader === "string") return;
    let active = true;
    setLoadError(false);
    void loader().then(
      (text) => { if (active) setSource(text); },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, [loader]);

  const { blocks, dates } = useMemo(() => parseStructuredChangelog(source, language), [source, language]);

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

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
    {!source ? (
      <div className="np-changelog-layout">
        <article>
          <h1>{language === "zh" ? "NavoPath 更新日志" : "NavoPath Changelog"}</h1>
          <p>{loadError
            ? (language === "zh" ? "更新日志暂时无法加载，请刷新页面重试。" : "Release notes could not be loaded. Refresh to try again.")
            : (language === "zh" ? "正在加载更新日志…" : "Loading release notes…")}</p>
        </article>
      </div>
    ) : (
      <div className="np-changelog-layout">
        <article>{blocks.map((block, index) => {
          if (block.type === "h1") return <Fragment key={index}>
            <h1>{block.text}</h1>
            <details className="np-changelog-mobile-toc">
              <summary>{language === "zh" ? "本页快速目录" : "On this page"}</summary>
              <nav aria-label={language === "zh" ? "更新日志目录" : "Changelog contents"}>
                {dates.map(({ id, date }) => <a key={id} href={`#${id}`}>{date}</a>)}
              </nav>
            </details>
          </Fragment>;
          if (block.type === "h2") return <h2 id={block.id} key={index}>{block.text}</h2>;
          if (block.type === "h3") return <h3 key={index}>{block.text}</h3>;
          if (block.type === "h4") return <h4 key={index}>{block.text}</h4>;
          if (block.type === "li") return <p className="entry" key={index}>{block.text}</p>;
          return <p key={index}>{block.text}</p>;
        })}</article>
        <aside className="np-changelog-toc">
          <nav className="np-changelog-desktop-toc" aria-label={language === "zh" ? "更新日志目录" : "Changelog contents"}>
            <span>{language === "zh" ? "本页内容" : "ON THIS PAGE"}</span>
            {dates.map(({ id, date }) => <a key={id} href={`#${id}`}>{date}</a>)}
          </nav>
        </aside>
      </div>
    )}
  </main>;
}
