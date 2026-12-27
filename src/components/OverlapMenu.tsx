import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Task, Project, Language } from "../types";
import { isEventDisplayTask, taskBlockPriorityFor } from "../WorkspacePresentation";
import { normalizeTaskCheckTone } from "../utils/productivityModel";
import { TaskBlock, TaskBlockRow, TaskBlockContent, TaskCheckbox } from "./TaskBlock";
import { UiCheckIcon } from "./UiIcons";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";

export default function OverlapMenu({ items, projects, lang, style, onSelect, onToggle }: {
  items: Task[]; projects: Project[]; lang: Language; style: CSSProperties;
  onSelect: (task: Task) => void; onToggle: (id: string) => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<"hover" | "focus" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => clear, []);
  const close = () => { clear(); setOpen(null); };
  const leave = () => {
    clear();
    if (open === "hover") timer.current = window.setTimeout(close, 220);
  };
  const label = items.length + (lang === "zh" ? " 项重叠" : " overlapping");
  const project = (item: Task) => projects.find(p => p.id === item.projectId);
  const colors = [...new Set(items.map(item => project(item)?.color || "var(--text-muted)"))];
  return <>
    <button type="button" className="df-overlap-trigger" ref={anchor} style={style} aria-expanded={!!open}
      aria-label={label} onPointerEnter={event => {
        clear();
        if (event.pointerType === "mouse" && !event.buttons && !open) timer.current = window.setTimeout(() => setOpen("hover"), 130);
      }} onPointerLeave={leave} onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); clear(); setOpen(open === "focus" ? null : "focus"); }}
      onKeyDown={event => { if (event.key === "Escape") close(); }}>
      {Number(style.width) < (lang === "zh" ? 70 : 92) ? items.length + (lang === "zh" ? " 项" : " items") : label}
      {Number(style.height) >= 36 && <span aria-hidden="true">{colors.slice(0, 5).map(color => <i key={color} style={{ background: color }} />)}</span>}
    </button>
    <AnchoredNarrowMenu open={!!open} anchorRef={anchor} label={label} focusOnOpen={open === "focus"} onClose={close} className="df-overlap-menu">
      <div onPointerEnter={clear} onPointerLeave={leave} onFocus={e => { clear(); if (e.target.matches(":focus-visible")) setOpen("focus"); }} onPointerDown={e => e.stopPropagation()}>
        {items.map(item => {
          const owner = project(item);
          const toggle = lang === "zh" ? (item.completed ? "标为未完成" : "标为完成") : (item.completed ? "Mark incomplete" : "Mark complete");
          return <TaskBlock key={item.id} as="div" className="df-overlap-item" variant="candidate" appearance="calm"
            checked={item.completed} projectColor={owner?.color} priority={taskBlockPriorityFor(item.priority)}>
            <TaskBlockRow>
            {!isEventDisplayTask(item) && <TaskCheckbox lang={lang} checked={item.completed} tone={normalizeTaskCheckTone(item)}
              priority={item.priority} ariaLabel={toggle + " · " + item.title}
              onClick={e => { e.stopPropagation(); onToggle(item.id); }}>
              {item.completed && <UiCheckIcon size={12} strokeWidth={4.5} />}
            </TaskCheckbox>}
            <button type="button" onClick={event => { event.stopPropagation(); close(); onSelect(item); }}>
              <TaskBlockContent title={item.title}>
                <small>{owner?.title || (lang === "zh" ? "未归属" : "Unassigned")}</small>
                <time>{item.scheduledStart}–{item.scheduledEnd}</time>
              </TaskBlockContent>
            </button>
            </TaskBlockRow>
          </TaskBlock>;
        })}
      </div>
    </AnchoredNarrowMenu>
  </>;
}
