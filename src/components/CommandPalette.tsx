import { useEffect, useMemo, useRef, useState } from "react";
import type { Language, PlannerData, Settings } from "../types";
import { buildCommandSearchIndex, searchCommands, type CommandSearchResult } from "../utils/commandSearch";
import { EmptyState } from "./EmptyState";
import { Button, CloseButton } from "./UiPrimitives";
import { UiSearchIcon } from "./UiIcons";

export default function CommandPalette(props: {
  closing: boolean;
  query: string;
  data?: PlannerData | null;
  settings?: Settings | null;
  lang: Language;
  onQuery: (value: string) => void;
  onClose: () => void;
  onChoose: (result: CommandSearchResult) => void;
}) {
  const {data,settings,query}=props;
  const index=useMemo(()=>data&&settings?buildCommandSearchIndex(data,settings):[],[data,settings]);
  const results=useMemo(()=>searchCommands(index,query),[index,query]);
  const [activeIndex, setActiveIndex] = useState(0);
  const zh = props.lang === "zh";
  const searchLabel = zh ? "搜索工作区" : "Search workspace";
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);
  useEffect(() => {
    if (!props.closing) window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [props.closing]);
  const moveActive = (next: number) => {
    if (!results.length) return;
    const bounded = (next + results.length) % results.length;
    setActiveIndex(bounded);
    itemRefs.current[bounded]?.scrollIntoView?.({ block: "nearest" });
  };
  const kindLabel = (kind: CommandSearchResult["kind"]) => {
    if (props.lang === "zh") {
      if (kind === "action") return "操作";
      if (kind === "task") return "任务";
      if (kind === "project") return "项目";
      if (kind === "habit") return "习惯";
      if (kind === "setting") return "设置";
      return "备注";
    }
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  };
  const activeResult = results[activeIndex] ?? results[0];
  return (
    <>
      <button className="df-command-backdrop" data-workspace-backdrop="transparent" data-motion-closing={props.closing || undefined} disabled={props.closing} type="button" aria-label={props.lang === "zh" ? "关闭搜索" : "Close search"} onClick={props.onClose} />
      <section className="df-command-palette" data-workspace-panel data-motion-closing={props.closing || undefined} inert={props.closing} role="dialog" aria-label={props.lang === "zh" ? "搜索" : "Search"}>
        <div className="df-command-input-row">
          <UiSearchIcon size={20} />
          <input
            ref={inputRef}
            type="search"
            aria-label={searchLabel}
            aria-activedescendant={activeResult ? `cmd-opt-${activeIndex}` : undefined}
            value={props.query}
            onChange={(event) => props.onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                props.onClose();
              } else if (event.key === "ArrowDown" && results.length) {
                event.preventDefault();
                moveActive(activeIndex + 1);
              } else if (event.key === "ArrowUp" && results.length) {
                event.preventDefault();
                moveActive(activeIndex - 1);
              } else if (event.key === "Home" && results.length) {
                event.preventDefault();
                setActiveIndex(0);
                itemRefs.current[0]?.scrollIntoView?.({ block: "nearest" });
              } else if (event.key === "End" && results.length) {
                event.preventDefault();
                const last = results.length - 1;
                setActiveIndex(last);
                itemRefs.current[last]?.scrollIntoView?.({ block: "nearest" });
              } else if (event.key === "Enter" && activeResult) {
                event.preventDefault();
                props.onChoose(activeResult);
              }
            }}
            placeholder={searchLabel}
          />
          <CloseButton label={props.lang === "zh" ? "关闭搜索" : "Close search"} onClick={props.onClose} />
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
              onClick={() => props.onChoose(result)}
            >
              <span className="df-command-kind">{kindLabel(result.kind)}</span>
              <span className="df-command-main">
                <strong>{result.title}</strong>
                {result.subtitle && <small>{result.subtitle}</small>}
              </span>
            </button>
          ))}
          {results.length === 0 && (props.query.trim()
            ? <EmptyState compact announce title={zh ? "没有匹配结果" : "No matching results"}>
                <Button onClick={() => { props.onQuery(""); inputRef.current?.focus(); }}>{zh ? "清除搜索" : "Clear search"}</Button>
              </EmptyState>
            : <EmptyState compact title={zh ? "搜索任务、项目或设置" : "Find tasks, projects, or settings"} />)}
        </div>
      </section>
    </>
  );
}
