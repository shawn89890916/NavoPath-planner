import { useEffect, useMemo, useRef, useState } from "react";
import type { Language, PlannerData, Settings } from "../types";
import { buildCommandSearchIndex, searchCommands, type CommandSearchBook, type CommandSearchResult } from "../utils/commandSearch";
import { EmptyState } from "./EmptyState";
import { Button, CloseButton } from "./UiPrimitives";
import { UiCommandKindIcon, UiSearchIcon } from "./UiIcons";
import { ShortcutKeys } from "./ShortcutKeys";

function renderHighlightedTitle(title: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return title;
  const idx = title.toLowerCase().indexOf(trimmed.toLowerCase());
  if (idx < 0) return title;
  // Center the visible snippet around late matches in long titles so match tokens are never hidden by ellipsis.
  const startOffset = idx > 28 ? Math.max(0, idx - 16) : 0;
  const prefix = startOffset > 0 ? "…" : "";
  const visible = title.slice(startOffset);
  const localIdx = idx - startOffset;
  return (
    <>
      {prefix}
      {visible.slice(0, localIdx)}
      <mark className="df-command-mark">{visible.slice(localIdx, localIdx + trimmed.length)}</mark>
      {visible.slice(localIdx + trimmed.length)}
    </>
  );
}

export default function CommandPalette({
  closing,
  query,
  data,
  settings,
  readingBooks,
  lang,
  onQuery,
  onClose,
  onChoose,
}: {
  closing: boolean;
  query: string;
  data?: PlannerData | null;
  settings?: Settings | null;
  readingBooks?: readonly CommandSearchBook[];
  lang: Language;
  onQuery: (value: string) => void;
  onClose: () => void;
  onChoose: (result: CommandSearchResult) => void;
}) {
  const index = useMemo(() => (data && settings ? buildCommandSearchIndex(data, settings, readingBooks) : []), [data, settings, readingBooks]);
  const results = useMemo(() => searchCommands(index, query), [index, query]);
  const [activeIndex, setActiveIndex] = useState(0);
  const zh = lang === "zh";
  const searchLabel = zh ? "搜索工作区" : "Search workspace";
  const closeLabel = zh ? "关闭搜索" : "Close search";
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);
  useEffect(() => {
    if (!closing) window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [closing]);
  const moveActive = (next: number) => {
    if (!results.length) return;
    const bounded = (next + results.length) % results.length;
    setActiveIndex(bounded);
    document.getElementById(`cmd-opt-${bounded}`)?.scrollIntoView?.({ block: "nearest" });
  };
  const kindLabel = (kind: CommandSearchResult["kind"]) =>
    zh ? ({ action: "操作", task: "任务", project: "项目", habit: "习惯", course: "课程", book: "书籍", setting: "设置", note: "备注" } as const)[kind]
      : kind[0].toUpperCase() + kind.slice(1);
  const iconKind = (kind: CommandSearchResult["kind"]) =>
    kind === "course" ? "action" : kind === "book" ? "note" : kind;
  const activeResult = results[activeIndex] ?? results[0];
  return (
    <>
      <button className="df-command-backdrop" data-workspace-backdrop="transparent" data-motion-closing={closing || undefined} disabled={closing} type="button" aria-label={closeLabel} onClick={onClose} />
      <section className="df-command-palette" data-workspace-panel data-motion-closing={closing || undefined} inert={closing} role="dialog" aria-label={zh ? "搜索" : "Search"}>
        <div className="df-command-input-row">
          <UiSearchIcon size={20} />
          <input
            ref={inputRef}
            type="search"
            aria-label={searchLabel}
            aria-activedescendant={activeResult ? `cmd-opt-${activeIndex}` : undefined}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (results.length && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                moveActive(event.key === "Home" ? 0 : event.key === "End" ? -1 : activeIndex + (event.key === "ArrowDown" ? 1 : -1));
              } else if (event.key === "Enter" && activeResult) {
                event.preventDefault();
                onChoose(activeResult);
              }
            }}
            placeholder={searchLabel}
          />
          <ShortcutKeys combo="Esc" variant="inline" />
          <CloseButton label={closeLabel} onClick={onClose} />
        </div>
        <div className="df-command-results" role="listbox">
          {results.map((result, idx) => (
            <button
              key={result.id}
              id={`cmd-opt-${idx}`}
              role="option"
              aria-selected={idx === activeIndex}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => onChoose(result)}
              title={result.title}
            >
              <span className="df-command-kind"><UiCommandKindIcon kind={iconKind(result.kind)} />{kindLabel(result.kind)}</span>
              <span className="df-command-main">
                <strong>{renderHighlightedTitle(result.title, query)}</strong>
                {result.subtitle && <small>{result.subtitle}</small>}
              </span>
              {result.shortcut && <ShortcutKeys combo={result.shortcut} />}
            </button>
          ))}
          {results.length === 0 && <EmptyState compact announce={!!query.trim()}
            title={query.trim() ? (zh ? "没有匹配结果" : "No matching results") : (zh ? "可搜索任务、项目、习惯、课表、书架与设置" : "Search tasks, projects, habits, classes, books, or settings")}
            description={query.trim() ? (zh ? "范围涵盖任务、项目、习惯（含已停用）、课表课程、书架与设置" : "Searches tasks, projects, habits (including disabled), classes, books, and settings") : undefined}>
            {query.trim() && <Button onClick={() => { onQuery(""); inputRef.current?.focus(); }}>{zh ? "清除搜索" : "Clear search"}</Button>}
          </EmptyState>}
        </div>
        <div className="df-command-footer" aria-hidden="true">
          <div className="df-command-footer-group">
            <span className="df-command-footer-item"><kbd className="ui-kbd">↑↓</kbd>{zh ? "移动" : "Navigate"}</span>
            <span className="df-command-footer-item"><kbd className="ui-kbd">↵</kbd>{zh ? "打开" : "Open"}</span>
            <span className="df-command-footer-item"><kbd className="ui-kbd">Esc</kbd>{zh ? "关闭" : "Close"}</span>
          </div>
          <span className="df-command-footer-item"><kbd className="ui-kbd">?</kbd>{zh ? "全部快捷键" : "Shortcuts"}</span>
        </div>
      </section>
    </>
  );
}
