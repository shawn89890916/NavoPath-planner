import { useMenuBindings } from "./WorkspaceMenus";
import type { Task } from "../types";
import type { Scope } from "../utils/taskSelection";
import React, { type CSSProperties, type ReactNode } from "react";
import type { Language } from "../types";
import { MOTION, MOTION_EASE, prefersReducedMotion } from "../motion";
import { projectColorInk } from "../utils/presentationColor";
import { UiChevronDownIcon } from "./UiIcons";

export type TaskBlockVariant = "course" | "candidate" | "planning" | "scheduled" | "allDay" | "compact" | "habit-child";
export type TaskBlockDensity = "normal" | "compact" | "dense";
export type TaskBlockAppearance = "calm" | "medium" | "custom";
export type TaskBlockPriority = "low" | "normal" | "medium" | "high";
export type TaskBlockDragState = "overlay" | "source-placeholder";

export type TaskBlockClassOptions = {
  variant?: TaskBlockVariant;
  appearance?: TaskBlockAppearance;
  priority?: TaskBlockPriority;
  checked?: boolean;
  selected?: boolean;
  dragging?: boolean;
  dragState?: TaskBlockDragState;
  disabled?: boolean;
  className?: string;
};

export type TaskBlockStyleOptions = {
  engagement?: number;
  projectColor?: string;
  density?: TaskBlockDensity;
  style?: CSSProperties;
};

const DEFAULT_APPEARANCE: TaskBlockAppearance = "calm";

export function taskBlockClassNames(options: TaskBlockClassOptions) {
  return [
    "df-task-block",
    `df-task-block--${options.variant || "candidate"}`,
    `df-task-block--appearance-${options.appearance || DEFAULT_APPEARANCE}`,
    options.priority ? `df-task-block--priority-${options.priority}` : "",
    options.checked ? "is-checked" : "",
    options.selected ? "is-selected" : "",
    options.dragging ? "is-dragging" : "",
    options.disabled ? "is-disabled" : "",
    options.className || "",
  ].filter(Boolean).join(" ");
}

export function taskBlockStyle(options: TaskBlockStyleOptions): CSSProperties {
  const projectColor = projectColorInk(options.projectColor || "var(--accent-active)");
  return {
    "--task-project-color": projectColor,
    "--cat": projectColor,
    "--task-block-density": options.density || "normal",
    ...options.style,
    ...(options.engagement === undefined ? {} : {
      "--task-engagement": `${options.engagement}%`,
      borderLeftColor: "var(--task-border)",
    }),
  } as CSSProperties;
}

export function taskBlockDataAttrs(options: TaskBlockClassOptions): Record<string, string | undefined> {
  return {
    "data-task-appearance": options.appearance || DEFAULT_APPEARANCE,
    "data-task-variant": options.variant || "candidate",
    "data-task-priority": options.priority,
    "data-task-checked": options.checked ? "true" : undefined,
    "data-task-selected": options.selected ? "true" : undefined,
    "data-drag-state": options.dragState,
  };
}

type TaskBlockProps = TaskBlockClassOptions & TaskBlockStyleOptions & {
  menuTask?: Task;
  menuScope?: Exclude<Scope,"subtasks">;
  selectionBindings?: ReturnType<NonNullable<ReturnType<typeof useMenuBindings>>["selectable"]> | (ReturnType<NonNullable<ReturnType<typeof useMenuBindings>>["bind"]> & { selected?: boolean });
  as?: "article" | "div" | "button" | "section";
  id?: string;
  children?: ReactNode;
  leading?: ReactNode;
  main?: ReactNode;
  trailing?: ReactNode;
  accent?: ReactNode;
  role?: string;
  title?: string;
  lang?: "zh" | "en";
  type?: "button" | "submit" | "reset";
  tabIndex?: number;
  draggable?: boolean;
  dataAttrs?: Record<string, string | undefined>;
  ariaLabel?: string;
  ariaPressed?: boolean;
  ariaSelected?: boolean;
  ariaGrabbed?: boolean;
  onClick?: React.MouseEventHandler<HTMLElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLElement>;
  onContextMenu?: React.MouseEventHandler<HTMLElement>;
  onDoubleClick?: React.MouseEventHandler<HTMLElement>;
  onMouseEnter?: React.MouseEventHandler<HTMLElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLElement>;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
  onPointerEnter?: React.PointerEventHandler<HTMLElement>;
  onPointerLeave?: React.PointerEventHandler<HTMLElement>;
  onPointerMove?: React.PointerEventHandler<HTMLElement>;
  onPointerUp?: React.PointerEventHandler<HTMLElement>;
  onPointerCancel?: React.PointerEventHandler<HTMLElement>;
  onDragStart?: React.DragEventHandler<HTMLElement>;
  onDragEnd?: React.DragEventHandler<HTMLElement>;
};

export const TaskBlock = React.forwardRef<HTMLElement, TaskBlockProps>(function TaskBlock({
  as = "article",
  children,
  leading,
  main,
  trailing,
  accent,
  dataAttrs,
  ariaLabel,
  ariaPressed,
  ...props
}: TaskBlockProps, ref) {
  const Component = as;
  const menus = useMenuBindings();
  const bindings = props.selectionBindings ?? (props.menuTask && props.menuScope && !props.dragState ? menus?.task(props.menuTask, props.menuScope) : undefined);
  const {selected,...events} = bindings || {};
  if (selected) props = { ...props, selected };
  const className = taskBlockClassNames(props);
  const style = taskBlockStyle(props);
  const baseData = taskBlockDataAttrs(props);
  const extraData = Object.fromEntries(
    Object.entries(dataAttrs || {}).map(([key, value]) => [`data-${key}`, value])
  );

  return (
    <Component
      ref={ref as never}
      id={props.id}
      className={className}
      style={style}
      role={props.role}
      title={props.title}
      type={props.type}
      {...events}
      tabIndex={props.tabIndex ?? bindings?.tabIndex}
      draggable={props.draggable}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      aria-selected={props.ariaSelected}
      aria-grabbed={props.ariaGrabbed}
      onClick={props.onClick}
      onKeyDown={e=>{bindings?.onKeyDown?.(e);if(!e.defaultPrevented)props.onKeyDown?.(e)}}
      onContextMenu={props.onContextMenu ?? bindings?.onContextMenu}
      onDoubleClick={props.onDoubleClick}
      onMouseEnter={props.onMouseEnter}
      onMouseLeave={props.onMouseLeave}
      onPointerDown={props.onPointerDown}
      onPointerEnter={props.onPointerEnter}
      onPointerLeave={props.onPointerLeave}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
      {...baseData}
      {...extraData}
      data-engagement={props.engagement}
    >
      {accent ?? <span className="df-task-block-accent" aria-hidden="true" title={props.engagement === undefined ? undefined : `${props.lang === "zh" ? "投入度：" : "Engagement: "}${props.engagement}%`} />}
      {children || (
        <span className="df-task-block-grid">
          {leading ? <span className="df-task-block-leading">{leading}</span> : null}
          <span className="df-task-block-main">{main}</span>
          {trailing ? <span className="df-task-block-trailing">{trailing}</span> : null}
        </span>
      )}
    </Component>
  );
});

/**
 * TaskBlockRow — the shared grid anatomy: [ checkbox ][ content ][ duration ][ actions ].
 * Layout stays consistent across variants; only visual intensity changes via appearance tokens.
 */
export function TaskBlockRow({
  children,
  className,
  align = "center",
}: {
  children?: ReactNode;
  className?: string;
  align?: "center" | "start";
}) {
  return (
    <span
      className={["df-task-block-row", align === "start" ? "is-align-start" : "", className || ""].filter(Boolean).join(" ")}
    >
      {children}
    </span>
  );
}

/**
 * TaskBlockContent — title + optional metadata/tags. min-width: 0 so title can truncate.
 */
export function TaskBlockContent({
  children,
  className,
  title,
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
}) {
  return (
    <span className={["df-task-block-content", className || ""].filter(Boolean).join(" ")}>
      {title != null ? <span className="df-task-block-title" title={typeof title === "string" ? title : undefined}>{title}</span> : null}
      {children}
    </span>
  );
}

/**
 * TaskBlockDuration — right-aligned, nowrap duration pill.
 */
export function TaskBlockDuration({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  if (children == null) return null;
  return <span className={["df-task-block-duration", className || ""].filter(Boolean).join(" ")}>{children}</span>;
}

/**
 * TaskBlockActions — inline-flex action group, aligned center, no shrink.
 */
export function TaskActions({ children, className, onClick }: { children?: ReactNode; className?: string; onClick?: React.MouseEventHandler<HTMLSpanElement> }) {
  if (!children) return null;
  return <span className={["df-task-actions", "df-task-block-actions", className || ""].filter(Boolean).join(" ")} onClick={onClick}>{children}</span>;
}

export function TaskSubtaskShelf({
  label,
  progress,
  expanded,
  expandLabel,
  collapseLabel,
  onToggle,
}: {
  label: string;
  progress: string;
  expanded: boolean;
  expandLabel: string;
  collapseLabel: string;
  onToggle: () => void;
}) {
  const actionLabel = expanded ? collapseLabel : expandLabel;
  return (
    <button
      type="button"
      className="df-task-subtask-shelf"
      aria-expanded={expanded}
      aria-label={`${label}: ${progress}`}
      title={actionLabel}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <span className="df-task-subtask-shelf-progress">{progress}</span>
      <UiChevronDownIcon size={14} style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
    </button>
  );
}

/**
 * TaskBlockAccent — project accent visual layer (bottom line / full border / left rule).
 * Rendered separately from content so project color never dominates title/duration/icons.
 */
export function TaskBlockAccent({ position = "bottom" }: { position?: "bottom" | "left" | "full" }) {
  return <span className={`df-task-block-accent df-task-block-accent--${position}`} aria-hidden="true" />;
}

/**
 * TaskGroup — flat semantic grouping for related tasks.
 * The header provides hierarchy; each child TaskBlock owns its single surface.
 */
export function TaskGroup({
  children,
  className,
  title,
  count,
  dotColor,
  expanded,
  onToggleExpand,
  onClick,
  ariaLabel,
  headerMenu,
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
  count?: ReactNode;
  dotColor?: string;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClick?: React.MouseEventHandler<HTMLElement>;
  ariaLabel?: string;
  headerMenu?: Pick<React.HTMLAttributes<HTMLElement>, "tabIndex" | "onContextMenu" | "onKeyDown">;
}) {
  return (
    <section className={["df-task-group", className || ""].filter(Boolean).join(" ")} onClick={onClick} aria-label={ariaLabel}>
      {(title != null || count != null) && (
        <header className="df-task-group-header" {...headerMenu}>
          {title != null ? (
            <span className="df-task-group-title">
              {dotColor && <span className="df-project-group-dot" style={{ background: dotColor }} />}
              {onToggleExpand ? (
                <button
                  type="button"
                  className="df-project-group-name df-project-group-toggle"
                  aria-expanded={expanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleExpand();
                  }}
                >
                  <span>{title}</span>
                  <UiChevronDownIcon size={14} style={{ transform: expanded ? undefined : "rotate(-90deg)" }} />
                </button>
              ) : title}
            </span>
          ) : null}
          {count != null ? <span className="df-task-group-count">{count}</span> : null}
        </header>
      )}
      {expanded !== false && <div className="df-task-group-list">{children}</div>}
    </section>
  );
}

export function TaskCheckbox({
  lang = "en",
  checked,
  tone = "muted",
  returned,
  disabled,
  priority,
  children,
  className,
  title,
  ariaLabel,
  onClick,
  onMouseDown,
  onPointerDown,
}: {
  lang?: Language;
  checked?: boolean;
  tone?: string;
  returned?: boolean;
  disabled?: boolean;
  priority?: "high" | "medium" | "low" | null;
  children?: ReactNode;
  className?: string;
  title?: string;
  ariaLabel?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  onMouseDown?: React.MouseEventHandler<HTMLButtonElement>;
  onPointerDown?: React.PointerEventHandler<HTMLButtonElement>;
}) {
  const checkboxRef = React.useRef<HTMLButtonElement>(null);
  const previousChecked = React.useRef(Boolean(checked));
  React.useLayoutEffect(() => {
    const changed = previousChecked.current !== Boolean(checked);
    previousChecked.current = Boolean(checked);
    const node = checkboxRef.current;
    if (!changed || !node || prefersReducedMotion(node.ownerDocument.defaultView) || typeof node.animate !== "function") return;
    const animation = node.animate([{ opacity: .5 }, { opacity: 1 }], { duration: MOTION.base, easing: MOTION_EASE });
    return () => animation.cancel();
  }, [checked]);
  const priorityColor = `var(--task-priority-${priority || "normal"})`;
  const rest = !checked && !returned;
  const checkBase = rest ? "var(--navo-check-surface, var(--task-check-base, transparent))" : "transparent";
  const priorityFill = priority
    ? `color-mix(in srgb, ${priorityColor} ${priority === "medium" ? 10 : priority === "high" ? 9 : 6}%, ${checkBase})`
    : checkBase;
  const stroke = rest && !priority ? `var(--navo-check-stroke, ${priorityColor})` : priorityColor;
  const priorityLabel = priority === undefined ? undefined : lang === "zh"
    ? `优先级：${priority === "high" ? "高" : priority === "medium" ? "中" : priority === "low" ? "低" : "未设置"}`
    : `Priority: ${priority === "high" ? "High" : priority === "medium" ? "Medium" : priority === "low" ? "Low" : "Unset"}`;
  const actionLabel = ariaLabel || title || (lang === "zh" ? (checked ? "标记为未完成" : "标记为完成") : (checked ? "Mark incomplete" : "Mark complete"));
  return (
    <span className="df-task-checkbox-wrap" data-priority={priority || "normal"}>
      <button
        ref={checkboxRef}
        type="button"
        className={[
          "df-block-check",
          "df-task-block-check",
          `check-${tone}`,
          checked ? "completed" : "",
          returned ? "returned-unfinished" : "",
          className || "",
        ].filter(Boolean).join(" ")}
        style={{
          "--task-checkbox-color": priorityColor,
          borderColor: stroke,
          color: priorityColor,
          backgroundColor: priorityFill,
        } as CSSProperties}
        title={[title, priorityLabel].filter(Boolean).join(" · ") || undefined}
        aria-label={[actionLabel, priorityLabel].filter(Boolean).join(" · ")}
        aria-pressed={checked}
        disabled={disabled}
        onClick={onClick}
        onMouseDown={onMouseDown}
        onPointerDown={onPointerDown}
      >
        {children}
      </button>
    </span>
  );
}
