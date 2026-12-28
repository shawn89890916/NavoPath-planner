import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AllDayQuickAdd, DragCreateState } from "../main";
import type { Language, Project, Subtask } from "../types";
import { workspaceNow } from "../workspaceEnvironment";
import { TaskBlock, TaskBlockRow, TaskCheckbox } from "./TaskBlock";
import { UiCheckIcon } from "./UiIcons";

const MobileTimelineDraftSheet = lazy(() => import("../MobileTaskSummary").then((module) => ({ default: module.MobileTimelineDraftSheet })));

const stripProjectTag = (value: string) => value.replace(/#[^\s#]+/g, "").trim();

function useQuickScheduleTitle(projects: Project[], onCancel: () => void) {
  const [input, setInput] = useState("");
  const [selectedProject, setProject] = useState<Project | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedProjectRef = useRef<Project | null>(null);
  const selectProject = (project: Project | null) => { selectedProjectRef.current = project; setProject(project); };
  const appendProject = (project: Project) => {
    selectProject(project);
    const base = input.replace(/#[^\s#]*$/, "").trimEnd();
    setInput(`${base}${base ? " " : ""}#${project.title}`);
    inputRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onCancel]);
  const showProjectMenu = input.includes("#") && !input.endsWith(" ");
  const projectQuery = input.match(/#([^\s#]*)$/)?.[1]?.toLowerCase() || "";
  const filtered = showProjectMenu ? projects.filter(project => !project.archivedAt && project.title.toLowerCase().includes(projectQuery)) : [];
  return { input, setInput, inputRef, selectedProject, selectedProjectRef, selectProject, appendProject, filtered };
}

/** Quick-add popover for all-day bar clicks. */
export function AllDayQuickAddPopover({ add, projects, onSave, onCancel, absolute }: { add: NonNullable<AllDayQuickAdd>; projects: Project[]; onSave: (title: string, projectId: string | null) => void; onCancel: () => void; absolute?: boolean }) {
  const { input, setInput, inputRef, selectedProject, appendProject, filtered } = useQuickScheduleTitle(projects, onCancel);
  const inputBoxRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (inputBoxRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      onCancel();
    };
    const timer = window.setTimeout(() => document.addEventListener("mousedown", handler), 0);
    return () => { window.clearTimeout(timer); document.removeEventListener("mousedown", handler); };
  }, [onCancel]);

  const handleSave = () => {
    const title = stripProjectTag(input);
    if (title) onSave(title, selectedProject?.id || null);
  };

  // Align popover with the column
  const INPUT_H = 36;
  let pos: "absolute" | "fixed" | "relative" = "fixed";
  let top: number | undefined;
  let left: number | string | undefined;
  let width: number | string = "100%";
  if (absolute) {
    pos = "relative";
    top = undefined;
    left = undefined;
    width = "100%";
  } else {
    pos = "fixed";
    top = add.top;
    left = add.left;
    width = add.width;
    if (top! + INPUT_H + 60 > window.innerHeight) {
      top = add.top - INPUT_H - 8;
    }
    top = Math.max(top!, 8);
  }

  // Compact mode
  const compact = !absolute && typeof width === "number" && width < 110;
  const placeholder = compact ? "任务名" : "输入任务名，#选择项目";

  // Menu position (independent sibling layer)
  const menuTop = typeof top === "number" ? top + INPUT_H + 6 : 0;
  const menuWidth = typeof width === "number" ? Math.max(220, width) : 220;
  let menuLeft = typeof left === "number" ? left : 8;
  if (menuLeft + menuWidth > window.innerWidth - 8) {
    menuLeft = window.innerWidth - menuWidth - 8;
  }

  const popup = (
    <>
      <div ref={inputBoxRef} className="df-quick-add-input-box"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        style={{ position: pos, top, left, width, height: INPUT_H, zIndex: 999999 } as React.CSSProperties}
      >
        <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
          enterKeyHint="done"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSave(); } if (e.key === "Escape") onCancel(); }}
          placeholder={placeholder} />
        <button onClick={handleSave}
          disabled={!input.trim()}
          className="df-quick-add-confirm">✓</button>
      </div>
      {filtered.length > 0 && (
        <div ref={menuRef} className="df-quick-add-project-menu ui-divided-list"
          style={{
            position: "fixed", top: menuTop, left: menuLeft, width: menuWidth, zIndex: 1000000,
          }}
        >
          {filtered.map((p) => (
            <button key={p.id} onMouseDown={(e) => { e.preventDefault(); appendProject(p); }}
            >#{p.title}</button>
          ))}
        </div>
      )}
    </>
  );

  if (absolute) return popup;
  return createPortal(popup, document.getElementById("df-portal-target") || document.body);
}


export function dragCreatePlaceholder(width: number, lang: Language): string {
  if (lang === "zh") {
    if (width < 120) return "任务";
    if (width < 300) return "任务名称";
    return "任务名称（Enter 保存 · Esc 取消）";
  }
  if (width < 130) return "Task";
  if (width < 330) return "Task title";
  return "Task title (Enter save · Esc cancel)";
}

/** Quick‑add input shown on top of a drag‑created preview block. */
export function DragCreateQuickAdd({ state, projects, onSave, onMore, onCancel, onRangeChange, sheet = false, lang = "zh" }: {
  state: NonNullable<DragCreateState>;
  projects: Project[];
  onSave: (title: string, projectId: string | null, subtasks: Subtask[], completed?: boolean) => void;
  onMore?: (title: string, projectId: string | null, subtasks: Subtask[]) => void;
  onCancel: () => void;
  onRangeChange?: (edge: "start" | "end", minutes: number) => void;
  sheet?: boolean;
  lang?: Language;
}) {
  const [completed, setCompleted] = useState(false);
  const { input, setInput, inputRef, selectedProject, selectedProjectRef, selectProject, appendProject, filtered } = useQuickScheduleTitle(projects, onCancel);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [emptyHint, setEmptyHint] = useState(false);
  const containerRef = useRef<HTMLFormElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const container = sheet ? sheetRef.current : containerRef.current;
      if (!container || container.contains(e.target as Node) || (e.target as Element).closest(".df-timeline-draft-handle")) return;
      if (cleanTitle()) handleSave();
      else onCancel();
    };
    const timer = window.setTimeout(() => document.addEventListener("mousedown", handler), 0);
    return () => { window.clearTimeout(timer); document.removeEventListener("mousedown", handler); };
  }, [onCancel, sheet]);

  const cleanTitle = () => stripProjectTag(inputRef.current?.value || input);

  function handleSave(openDetails = false) {
    const title = cleanTitle();
    if (savingRef.current) return;
    if (!title) {
      setEmptyHint(true);
      inputRef.current?.focus();
      return;
    }
    setEmptyHint(false);
    savingRef.current = true;
    (openDetails && onMore ? onMore : onSave)(title, selectedProjectRef.current?.id || null, subtasks, completed);
  }

  function addSubtask() {
    const title = subtaskTitle.trim();
    if (!title) return;
    const now = workspaceNow().toISOString();
    setSubtasks((current) => [...current, {
      id: `subtask_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
      title,
      completed: false,
      createdAt: now,
      order: Date.now(),
      subtasks: [],
    }]);
    setSubtaskTitle("");
    setAddingSubtask(false);
  }

  if (sheet) return (
    <div ref={sheetRef} className="df-timeline-draft-sheet-host"><Suspense fallback={null}><MobileTimelineDraftSheet
      lang={lang}
      title={input}
      onTitleChange={setInput}
      onClose={onCancel}
      onSwipeDown={() => cleanTitle() ? handleSave() : onCancel()}
      onMore={() => handleSave(true)}
      onSubmit={() => handleSave()}
      projects={projects}
      projectId={selectedProject?.id || ""}
      onProjectChange={(id) => { selectProject(projects.find((item) => String(item.id) === id) || null); }}
      startMinutes={state.startMinutes}
      endMinutes={state.endMinutes}
      onRangeChange={(edge, minutes) => onRangeChange?.(edge, minutes)}
      date={state.date}
      subtasks={subtasks}
      addingSubtask={addingSubtask}
      subtaskTitle={subtaskTitle}
      onStartSubtask={() => setAddingSubtask(true)}
      onSubtaskTitleChange={setSubtaskTitle}
      onAddSubtask={addSubtask}
      onCancelSubtask={() => { setAddingSubtask(false); setSubtaskTitle(""); }}
    /></Suspense></div>
  );

  return (
    <form ref={containerRef} className="drag-create-quick-add"
      onSubmit={(event) => { event.preventDefault(); handleSave(); }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}>
      <TaskBlock as="div" variant="scheduled" appearance="calm" className="df-time-block df-time-block-draft" lang={lang}
        checked={completed} projectColor={selectedProject?.color || "var(--accent-active)"}
        density={state.height < 56 ? "compact" : "normal"}
        dataAttrs={{ kind: "task", "schedule-size": state.height < 56 ? "short" : state.height >= 120 ? "tall" : "normal" }}>
        <div className="df-time-card-shell">
          <TaskBlockRow className="df-time-card-row" align="start">
            <TaskCheckbox lang={lang} checked={completed} tone={completed ? "done" : "muted"}
              onMouseDown={event => event.preventDefault()}
              onClick={event => { event.stopPropagation(); setCompleted(!completed); inputRef.current?.focus(); }}>
              {completed && <UiCheckIcon size={12} strokeWidth={4.5} />}
            </TaskCheckbox>
        <input ref={inputRef} value={input} onChange={(e) => { setInput(e.target.value); if (emptyHint && e.target.value.trim()) setEmptyHint(false); }}
          enterKeyHint="done"
          aria-invalid={emptyHint || undefined}
          title={lang === "zh" ? "Enter 保存 · Esc 取消" : "Enter to save · Esc to cancel"}
          onBlur={() => {
            window.setTimeout(() => {
              if (document.activeElement?.closest(".drag-create-quick-add,.df-timeline-draft-handle")) return;
              if (cleanTitle()) handleSave();
            }, 0);
          }}
          aria-label={lang === "zh" ? "任务名称" : "Task title"}
          placeholder={dragCreatePlaceholder(state.width, lang)}
        />
          </TaskBlockRow>
        </div>
      </TaskBlock>
      {emptyHint && <span role="alert" style={{ display: "block", fontSize: 11, color: "var(--danger-ink, #B34F47)", padding: "2px 6px", background: "var(--surface-card)" }}>{lang === "zh" ? "请输入任务名称" : "Enter a task title"}</span>}
      {filtered.length > 0 && (
        <div className="df-quick-add-project-menu drag-create-project-menu ui-divided-list"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}>
          {filtered.map((p) => (
            <button type="button" key={p.id} onClick={() => appendProject(p)}># {p.title}</button>
          ))}
        </div>
      )}
    </form>
  );
}
