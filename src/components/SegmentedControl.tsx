import { useRef, type ReactNode, type ButtonHTMLAttributes } from "react";
import "../controlRadii.css";
import "./SegmentedControl.css";

type Segment<T extends string> = { value: T; label: ReactNode; icon?: ReactNode; disabled?: boolean; tooltip?: string; shortcut?: string; shortcutId?: string; pointer?: Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onFocus" | "onPointerEnter" | "onPointerMove" | "onPointerLeave"> };
type Props<T extends string> = {
  label: string;
  value: T;
  items: readonly Segment<T>[];
  onReselect?: () => void;
  onChange: (value: T) => void;
  className?: string;
  vertical?: boolean;
  inert?: boolean;
  tabs?: { idPrefix: string; panelId: string };
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
};

export function SegmentedControl<T extends string>({ label, value, items, onReselect, onChange, className, vertical, inert, tabs, onContextMenu }: Props<T>) {
  const indicator = useRef<HTMLSpanElement>(null);
  const watch = useRef<{ id: number; start: number; moved: boolean } | null>(null);
  const suppress = useRef(false);
  const axis = (e: { clientX: number; clientY: number }) => vertical ? e.clientY : e.clientX;
  const hit = (p: Element | null, root: HTMLDivElement) => {
    const b = p?.closest<HTMLButtonElement>("button:not(:disabled)");
    if (b?.parentElement === root) return b;
  };
  const clear = (root: HTMLDivElement) => {
    watch.current = null;
    delete root.dataset.segmentDragging;
  };
  const choose = (b?: HTMLButtonElement) => {
    b?.focus();
    b?.click();
  };
  return <div className={["np-segmented", className].filter(Boolean).join(" ")}
    inert={inert} data-np-segmented="" data-axis={vertical ? "vertical" : "horizontal"}
    role={tabs ? "tablist" : "radiogroup"} aria-label={label}
    onContextMenu={onContextMenu}
    onKeyDown={e => {
      const root = e.currentTarget;
      if (e.key === "Escape" && watch.current?.moved) {
        e.preventDefault(); e.stopPropagation(); clear(root); return;
      }
      const all = Array.from(root.querySelectorAll<HTMLButtonElement>(":scope > button:not(:disabled)"));
      const i = all.indexOf(e.target as HTMLButtonElement);
      const key = e.key;
      const delta = key === (vertical ? "ArrowDown" : "ArrowRight") ? 1 : key === (vertical ? "ArrowUp" : "ArrowLeft") ? -1 : 0;
      const next = key === "Home" ? all[0] : key === "End" ? all.at(-1) : delta && i >= 0 ? all[(i + delta + all.length) % all.length] : undefined;
      if (next) { e.preventDefault(); choose(next); }
    }}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      const b = hit(e.target as Element, e.currentTarget);
      if (!b) return;
      b.setPointerCapture(e.pointerId);
      suppress.current = false;
      watch.current = { id: e.pointerId, start: axis(e), moved: false };
    }}
    onPointerMove={e => {
      const g = watch.current, root = e.currentTarget, thumb = indicator.current;
      if (!thumb || !g || g.id !== e.pointerId || !g.moved && Math.abs(axis(e) - g.start) < 6) return;
      const b = hit(document.elementFromPoint(e.clientX, e.clientY), root) ?? root.querySelector<HTMLButtonElement>(".active");
      if (!b) return;
      g.moved = suppress.current = true;
      root.dataset.segmentDragging = "";
      const r = root.getBoundingClientRect(), span = vertical ? b.offsetHeight : b.offsetWidth;
      const pos = Math.max(4, Math.min(axis(e) - (vertical ? r.top : r.left) - span / 2, (vertical ? root.clientHeight : root.clientWidth) - span - 4));
      thumb.style.cssText = `width:${b.offsetWidth}px;height:${b.offsetHeight}px;transform:translate(${vertical ? b.offsetLeft : pos + root.scrollLeft}px,${vertical ? pos : b.offsetTop}px)`;
    }}
    onPointerUp={e => {
      if (watch.current?.id !== e.pointerId) return;
      const b = watch.current.moved ? hit(document.elementFromPoint(e.clientX, e.clientY), e.currentTarget) : undefined;
      clear(e.currentTarget);
      choose(b);
    }}
    onLostPointerCapture={e => { if (watch.current?.id === e.pointerId) clear(e.currentTarget); }}
    onPointerCancel={e => { if (watch.current?.id === e.pointerId) clear(e.currentTarget); }}
    onClickCapture={e => {
      if (suppress.current && e.detail) { suppress.current = false; e.stopPropagation(); }
    }}>
    <span ref={indicator} className="np-segmented-indicator ui-choice-selection-indicator" aria-hidden="true" />
    {items.map(item => {
      const active = value === item.value;
      return <button key={item.value} type="button" role={tabs ? "tab" : "radio"}
        id={tabs && `${tabs.idPrefix}-${item.value}`} aria-controls={tabs?.panelId}
        aria-selected={tabs ? active : undefined} aria-checked={tabs ? undefined : active}
        tabIndex={active ? 0 : -1} className={active ? "np-segmented-option active" : "np-segmented-option"}
        {...item.pointer} data-mode={item.value} data-shortcut-tip={item.tooltip} data-shortcut-keys={item.shortcut} data-shortcut-id={item.shortcutId} disabled={item.disabled} onClick={() => { if (active) onReselect?.(); else onChange(item.value); }}>
        {item.icon && <span className="np-segmented-icon" aria-hidden="true">{item.icon}</span>}
        {item.label}
      </button>;
    })}
  </div>;
}
