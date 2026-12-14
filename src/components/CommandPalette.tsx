import { useEffect, useMemo, useRef, useState } from "react";
import type { Language, PlannerData, Settings } from "../types";
import { buildCommandSearchIndex, searchCommands, type CommandSearchResult } from "../utils/commandSearch";
import { EmptyState } from "./EmptyState";
import { Button, CloseButton } from "./UiPrimitives";
import { UiCommandKindIcon, UiSearchIcon } from "./UiIcons";

export default function CommandPalette({
  closing,
  query,
  data,
  settings,
  lang,
  onQuery,
  onClose,
  onChoose,
}: {
  closing: boolean;
  query: string;
  data?: PlannerData | null;
  settings?: Settings | null;
  lang: Language;
  onQuery: (value: string) => void;
  onClose: () => void;
  onChoose: (result: CommandSearchResult) => void;
}) {
  const index = useMemo(() => (data && settings ? buildCommandSearchIndex(data, settings) : []), [data, settings]);
  const results = useMemo(() => searchCommands(index, query), [index, query]);
  const [activeIndex, setActiveIndex] = useState(0);
  const zh = lang === "zh";
  const searchLabel = zh ? "搜索工作区" : "Search workspace";
  const closeLabel = zh ? "关闭搜索" : "Close search";
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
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
    itemRefs.current[bounded]?.scrollIntoView?.({ block: "nearest" });
  };
  const kindLabel = (kind: CommandSearchResult["kind"]) =>
    zh ? ({ action: "操作", task: "任务", project: "项目", habit: "习惯", setting: "设置", note: "备注" } as const)[kind]
      : kind[0].toUpperCase() + kind.slice(1);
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
              } else if (!results.length) {
                return;
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                moveActive(activeIndex + (event.key === "ArrowDown" ? 1 : -1));
              } else if (event.key === "Home" || event.key === "End") {
                event.preventDefault();
                moveActive(event.key === "Home" ? 0 : -1);
              } else if (event.key === "Enter" && activeResult) {
                event.preventDefault();
                onChoose(activeResult);
              }
            }}
            placeholder={searchLabel}
          />
          <CloseButton label={closeLabel} onClick={onClose} />
        </div>
        <div className="df-command-results" role="listbox">
          {results.map((result, idx) => (
            <button
              key={result.id}
              id={`cmd-opt-${idx}`}
              ref={(node) => { itemRefs.current[idx] = node; }}
              role="option"
              aria-selected={idx === activeIndex}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => onChoose(result)}
            >
              <span className="df-command-kind"><UiCommandKindIcon kind={result.kind} />{kindLabel(result.kind)}</span>
              <span className="df-command-main">
                <strong>{result.title}</strong>
                {result.subtitle && <small>{result.subtitle}</small>}
              </span>
            </button>
          ))}
          {results.length === 0 && (query.trim()
            ? <EmptyState compact announce title={zh ? "没有匹配结果" : "No matching results"}>
                <Button onClick={() => { onQuery(""); inputRef.current?.focus(); }}>{zh ? "清除搜索" : "Clear search"}</Button>
              </EmptyState>
            : <EmptyState compact title={zh ? "搜索任务、项目或设置" : "Find tasks, projects, or settings"} />)}
        </div>
      </section>
    </>
  );
}
