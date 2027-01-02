import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Language, PlannerData, Settings, Task } from "../types";
import type { AiSemanticSearchMatch } from "../aiAssistantApi";
import { buildCommandSearchIndex, searchCommands, type CommandSearchBook, type CommandSearchResult } from "../utils/commandSearch";
import type { AnnotatedSearchResult, HybridSearchGroups } from "../utils/aiSemanticSearch";
import { EmptyState } from "./EmptyState";
import { TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox, type TaskBlockPriority } from "./TaskBlock";
import { Button, CloseButton } from "./UiPrimitives";
import { UiCheckIcon, UiCommandKindIcon, UiSearchIcon, UiSparklesIcon } from "./UiIcons";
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

function formatSearchDuration(minutes?: number): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1).replace(/\.0$/, "")}h`;
}

function toTaskPriority(priority?: Task["priority"]): TaskBlockPriority | undefined {
  if (priority === "high" || priority === "medium" || priority === "low") return priority;
  return undefined;
}

type SearchAnchorState = {
  embedded: boolean;
  style: CSSProperties;
};

function measureEmbeddedAnchor(embeddedInput: boolean): SearchAnchorState {
  if (!embeddedInput || typeof window === "undefined" || typeof document === "undefined" || typeof document.querySelector !== "function") {
    return { embedded: false, style: {} };
  }
  const viewportWidth = window.innerWidth || 0;
  if (!viewportWidth || viewportWidth <= 760) return { embedded: false, style: {} };
  const header = document.querySelector(".df-header");
  const shell = document.querySelector('.df-toolbar-search-shell[data-expanded="true"]');
  if (!header || !shell || typeof header.getBoundingClientRect !== "function" || typeof shell.getBoundingClientRect !== "function") {
    return { embedded: false, style: {} };
  }
  const headerRect = header.getBoundingClientRect();
  const shellRect = shell.getBoundingClientRect();
  if (headerRect.height <= 0 || shellRect.width <= 0) return { embedded: false, style: {} };
  const width = Math.min(viewportWidth - 24, Math.max(Math.round(shellRect.width), 420));
  const left = Math.max(12, Math.min(Math.round(shellRect.left), viewportWidth - width - 12));
  return {
    embedded: true,
    style: {
      "--search-top": `${Math.round(headerRect.bottom)}px`,
      "--search-left": `${left}px`,
      "--search-width": `${width}px`,
    } as CSSProperties,
  };
}

type SearchSection = {
  id: "promoted" | "instant" | "ai";
  label?: string;
  isAi?: boolean;
  items: AnnotatedSearchResult[];
};

const AI_DEBOUNCE_MS = 280;

export default function CommandPalette({
  closing,
  query,
  data,
  settings,
  readingBooks,
  lang,
  embeddedInput = false,
  aiEnabled = false,
  onQuery,
  onClose,
  onChoose,
  onToggleTask,
  registerKeyHandler,
}: {
  closing: boolean;
  query: string;
  data?: PlannerData | null;
  settings?: Settings | null;
  readingBooks?: readonly CommandSearchBook[];
  lang: Language;
  embeddedInput?: boolean;
  aiEnabled?: boolean;
  onQuery: (value: string) => void;
  onClose: () => void;
  onChoose: (result: CommandSearchResult) => void;
  onToggleTask?: (taskId: string) => void;
  registerKeyHandler?: (handler: ((event: ReactKeyboardEvent<HTMLInputElement>) => void) | null) => void;
}) {
  const index = useMemo(() => (data && settings ? buildCommandSearchIndex(data, settings, readingBooks) : []), [data, settings, readingBooks]);
  const indexById = useMemo(() => new Map(index.map((item) => [item.id, item])), [index]);
  const taskById = useMemo(() => new Map((data?.tasks || []).map((task) => [task.id, task])), [data?.tasks]);
  const instantResults = useMemo(() => searchCommands(index, query), [index, query]);
  const fingerprint = useMemo(() => `${index.length}:${(data?.tasks || []).length}:${(data?.projects || []).length}`, [index.length, data?.tasks, data?.projects]);

  const [aiMatches, setAiMatches] = useState<AiSemanticSearchMatch[]>([]);
  const [aiMerger, setAiMerger] = useState<((instant: readonly CommandSearchResult[], matches: readonly AiSemanticSearchMatch[], map: Map<string, CommandSearchResult>) => HybridSearchGroups) | null>(null);
  const [aiStatus, setAiStatus] = useState<"idle" | "loading" | "done">("idle");
  const [anchor, setAnchor] = useState<SearchAnchorState>(() => measureEmbeddedAnchor(embeddedInput));
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const lastQueryRef = useRef(query);

  const zh = lang === "zh";
  const searchLabel = zh ? "搜索任务、项目或指令…" : "Search tasks, projects, or commands…";
  const closeLabel = zh ? "关闭搜索" : "Close search";
  const clearLabel = zh ? "清除" : "Clear";
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (closing) return;
    let raf = 0;
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    const sync = () => setAnchor(measureEmbeddedAnchor(embeddedInput));
    const tick = () => {
      sync();
      const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
      if (elapsed < 340 && typeof window.requestAnimationFrame === "function") {
        raf = window.requestAnimationFrame(tick);
      }
    };
    sync();
    if (embeddedInput && typeof window.requestAnimationFrame === "function") {
      raf = window.requestAnimationFrame(tick);
    }
    window.addEventListener?.("resize", sync);
    const flow = typeof document.querySelector === "function" ? document.querySelector(".df-toolbar-flow") : null;
    flow?.addEventListener?.("transitionend", sync);
    const shell = typeof document.querySelector === "function"
      ? document.querySelector('.df-toolbar-search-shell[data-expanded="true"]')
      : null;
    const observer = typeof ResizeObserver === "function" && shell ? new ResizeObserver(sync) : null;
    if (observer && shell) observer.observe(shell);
    return () => {
      if (raf) window.cancelAnimationFrame?.(raf);
      window.removeEventListener?.("resize", sync);
      flow?.removeEventListener?.("transitionend", sync);
      observer?.disconnect();
    };
  }, [closing, embeddedInput]);

  useEffect(() => {
    if (!closing && !anchor.embedded) window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [closing, anchor.embedded]);

  // Concurrent AI fuzzy search (debounced, abortable, silent fallback).
  useEffect(() => {
    const trimmed = query.trim();
    if (!aiEnabled || closing || trimmed.length < 2 || index.length === 0) {
      setAiMatches([]);
      setAiStatus("idle");
      return;
    }
    const controller = new AbortController();
    setAiStatus("loading");
    const timer = window.setTimeout(() => {
      void import("../utils/aiSemanticSearch")
        .then((mod) => {
          if (controller.signal.aborted) return;
          setAiMerger(() => mod.mergeHybridSearchResults);
          return mod.runAiSemanticSearch({
            query: trimmed,
            index,
            lang,
            signal: controller.signal,
            fingerprint,
          });
        })
        .then((matches) => {
          if (!matches || controller.signal.aborted) return;
          setAiMatches(matches);
          setAiStatus(matches.length > 0 ? "done" : "idle");
        })
        .catch(() => {
          if (!controller.signal.aborted) setAiStatus("idle");
        });
    }, AI_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [aiEnabled, closing, query, index, lang, fingerprint]);

  const trimmedQuery = query.trim();
  const hybrid = useMemo(
    () => (trimmedQuery.length >= 2 && aiMatches.length > 0 && aiMerger
      ? aiMerger(instantResults, aiMatches, indexById)
      : {
          promoted: [] as AnnotatedSearchResult[],
          instant: instantResults.map((item): AnnotatedSearchResult => ({ ...item, source: "instant" })),
          aiFuzzy: [] as AnnotatedSearchResult[],
        }),
    [trimmedQuery.length, aiMatches, aiMerger, instantResults, indexById],
  );

  const sections = useMemo<SearchSection[]>(() => {
    const hasAiSections = hybrid.promoted.length > 0 || hybrid.aiFuzzy.length > 0;
    const list: SearchSection[] = [];
    if (hybrid.promoted.length > 0) {
      list.push({ id: "promoted", label: zh ? "AI 最佳匹配" : "AI Top Match", isAi: true, items: hybrid.promoted });
    }
    if (hybrid.instant.length > 0) {
      list.push({ id: "instant", label: hasAiSections && trimmedQuery ? (zh ? "即时匹配" : "Instant") : undefined, items: hybrid.instant });
    }
    if (hybrid.aiFuzzy.length > 0) {
      list.push({ id: "ai", label: zh ? "AI 语义联想" : "AI Fuzzy", isAi: true, items: hybrid.aiFuzzy });
    }
    return list;
  }, [hybrid, zh, trimmedQuery]);

  const orderedResults = useMemo(() => sections.flatMap((section) => section.items), [sections]);

  useEffect(() => {
    const queryChanged = lastQueryRef.current !== query;
    lastQueryRef.current = query;
    if (queryChanged || !activeId || !orderedResults.some((item) => item.id === activeId)) {
      setActiveId(orderedResults[0]?.id);
    }
  }, [query, orderedResults, activeId]);

  const activeIndex = useMemo(() => {
    if (!orderedResults.length) return -1;
    const found = activeId ? orderedResults.findIndex((item) => item.id === activeId) : 0;
    return found >= 0 ? found : 0;
  }, [orderedResults, activeId]);

  const activeResult = activeIndex >= 0 ? orderedResults[activeIndex] : undefined;

  const moveActive = (next: number) => {
    if (!orderedResults.length) return;
    const bounded = (next + orderedResults.length) % orderedResults.length;
    const target = orderedResults[bounded];
    if (target) setActiveId(target.id);
    document.getElementById(`cmd-opt-${bounded}`)?.scrollIntoView?.({ block: "nearest" });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (orderedResults.length && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      moveActive(event.key === "Home" ? 0 : event.key === "End" ? -1 : activeIndex + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && activeResult) {
      event.preventDefault();
      onChoose(activeResult);
    }
  };

  useEffect(() => {
    if (!registerKeyHandler) return;
    registerKeyHandler(handleKeyDown);
    return () => registerKeyHandler(null);
  });

  const kindLabel = (kind: CommandSearchResult["kind"]) =>
    zh ? ({ action: "操作", task: "任务", project: "项目", habit: "习惯", course: "课程", book: "书籍", setting: "设置", note: "备注" } as const)[kind]
      : kind[0].toUpperCase() + kind.slice(1);
  const iconKind = (kind: CommandSearchResult["kind"]) =>
    kind === "course" ? "action" : kind === "book" ? "note" : kind;

  const showAiLoadingRow = aiEnabled && trimmedQuery.length >= 2 && aiStatus === "loading";
  const showEmpty = orderedResults.length === 0 && !showAiLoadingRow;
  let flatCursor = 0;

  return (
    <>
      <button
        className="df-command-backdrop"
        data-workspace-backdrop="transparent"
        data-motion-closing={closing || undefined}
        disabled={closing}
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
      />
      <section
        className={`df-command-palette${anchor.embedded ? " is-embedded" : ""}`}
        data-workspace-panel
        data-motion-closing={closing || undefined}
        style={anchor.style}
        inert={closing}
        role="dialog"
        aria-label={zh ? "搜索" : "Search"}
      >
        {!anchor.embedded && (
          <div className="df-command-input-row">
            <span className="df-command-search-icon" aria-hidden="true">
              <UiSearchIcon size={17} />
            </span>
            <input
              ref={inputRef}
              type="search"
              aria-label={searchLabel}
              aria-activedescendant={activeResult && activeIndex >= 0 ? `cmd-opt-${activeIndex}` : undefined}
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={searchLabel}
            />
            <span className="df-command-input-actions">
              {showAiLoadingRow && (
                <span className="df-command-ai-badge" aria-label={zh ? "AI 语义检索中" : "AI fuzzy searching"}>
                  <UiSparklesIcon size={14} />
                </span>
              )}
              {query && (
                <button
                  type="button"
                  className="df-command-clear-btn"
                  onClick={() => {
                    onQuery("");
                    inputRef.current?.focus();
                  }}
                >
                  {clearLabel}
                </button>
              )}
              <ShortcutKeys combo="Esc" variant="inline" />
              <CloseButton label={closeLabel} onClick={onClose} />
            </span>
          </div>
        )}

        <div className="df-command-results" role="listbox" aria-label={zh ? "搜索结果" : "Search results"}>
          {sections.map((section, sectionIdx) => {
            const hasTasks = section.items.some((item) => item.kind === "task" && item.taskId && taskById.has(item.taskId));
            return (
              <Fragment key={section.id}>
                {sectionIdx > 0 && <hr className="df-command-divider" aria-hidden="true" />}
                <div className="df-command-section" data-section={section.id}>
                  {section.label && (
                    <div className="df-command-section-head">
                      {section.isAi && <UiSparklesIcon size={12} aria-hidden="true" />}
                      <span>{section.label}</span>
                    </div>
                  )}
                  <div className={`df-command-section-list${hasTasks ? " has-tasks" : ""}`}>
                    {section.items.map((result) => {
                      const idx = flatCursor++;
                      const isActive = idx === activeIndex;
                      const task = result.kind === "task" && result.taskId ? taskById.get(result.taskId) : undefined;
                      if (task) {
                        const durationText = formatSearchDuration(result.durationMinutes);
                        const metaParts = [
                          result.projectTitle,
                          result.isArchived ? (zh ? "已归档" : "Archived") : "",
                          result.scheduledLabel,
                          result.dueLabel,
                          task.completed ? (zh ? "已完成" : "Done") : "",
                        ].filter(Boolean);
                        return (
                          <TaskBlock
                            key={result.id}
                            id={`cmd-opt-${idx}`}
                            as="div"
                            variant="candidate"
                            appearance="calm"
                            priority={toTaskPriority(task.priority)}
                            checked={Boolean(task.completed)}
                            selected={isActive}
                            projectColor={result.projectColor || "var(--accent-active)"}
                            className="df-command-task-block"
                            role="option"
                            ariaSelected={isActive}
                            tabIndex={-1}
                            title={result.title}
                            lang={lang}
                            dataAttrs={{ "command-option": "true", "command-source": result.source }}
                            onMouseEnter={() => setActiveId(result.id)}
                            onClick={() => onChoose(result)}
                          >
                            <TaskBlockRow>
                              <TaskCheckbox
                                lang={lang}
                                checked={Boolean(task.completed)}
                                priority={task.priority}
                                tone={task.completed ? "done" : "muted"}
                                disabled={!onToggleTask}
                                title={task.completed ? (zh ? "标记为未完成" : "Mark incomplete") : (zh ? "标记为完成" : "Mark complete")}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onToggleTask?.(task.id);
                                }}
                              >
                                {task.completed ? <UiCheckIcon size={10} /> : null}
                              </TaskCheckbox>
                              <TaskBlockContent>
                                <span className="df-task-block-title">{renderHighlightedTitle(result.title, query)}</span>
                                {(metaParts.length > 0 || result.aiReason) && (
                                  <span className="df-command-task-meta">
                                    {metaParts.length > 0 && <span>{metaParts.join(" · ")}</span>}
                                    {result.aiReason && (
                                      <span className="df-command-ai-reason">
                                        <UiSparklesIcon size={11} aria-hidden="true" />
                                        {result.aiReason}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </TaskBlockContent>
                              {durationText && <TaskBlockDuration>{durationText}</TaskBlockDuration>}
                            </TaskBlockRow>
                          </TaskBlock>
                        );
                      }
                      return (
                        <button
                          key={result.id}
                          id={`cmd-opt-${idx}`}
                          className="df-command-row"
                          role="option"
                          aria-selected={isActive}
                          data-command-source={result.source}
                          type="button"
                          onMouseEnter={() => setActiveId(result.id)}
                          onClick={() => onChoose(result)}
                          title={result.title}
                        >
                          <span className="df-command-kind">
                            <UiCommandKindIcon kind={iconKind(result.kind)} />
                            {kindLabel(result.kind)}
                          </span>
                          <span className="df-command-main">
                            <strong>{renderHighlightedTitle(result.title, query)}</strong>
                            {(result.subtitle || result.aiReason) && (
                              <small>
                                {result.subtitle}
                                {result.subtitle && result.aiReason ? " · " : ""}
                                {result.aiReason && (
                                  <span className="df-command-ai-reason">
                                    <UiSparklesIcon size={11} aria-hidden="true" />
                                    {result.aiReason}
                                  </span>
                                )}
                              </small>
                            )}
                          </span>
                          {result.shortcut && <ShortcutKeys combo={result.shortcut} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Fragment>
            );
          })}

          {showAiLoadingRow && (
            <>
              {orderedResults.length > 0 && <hr className="df-command-divider" aria-hidden="true" />}
              <div className="df-command-ai-status" role="status" aria-live="polite">
                <UiSparklesIcon size={13} aria-hidden="true" />
                <span>{zh ? "AI 正在模糊检索…" : "AI fuzzy searching…"}</span>
              </div>
            </>
          )}

          {showEmpty && (
            <EmptyState
              compact
              announce={!!trimmedQuery}
              title={trimmedQuery ? (zh ? "没有匹配结果" : "No matching results") : (zh ? "可搜索任务、项目、习惯、课表、书架与设置" : "Search tasks, projects, habits, classes, books, or settings")}
              description={trimmedQuery ? (zh ? "范围涵盖任务、项目、习惯（含已停用）、课表课程、书架与设置" : "Searches tasks, projects, habits (including disabled), classes, books, and settings") : undefined}
            >
              {trimmedQuery && <Button onClick={() => { onQuery(""); inputRef.current?.focus(); }}>{zh ? "清除搜索" : "Clear search"}</Button>}
            </EmptyState>
          )}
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
