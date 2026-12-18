import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { anchorPlacement, observeAnchor, viewportBounds } from "../motion/anchor";
import "./ConnectionCatalog.css";
import { UiInfoIcon } from "./UiIcons";

/** Optional, read-only help. Required actions and their consequences stay in the row. */
export function ConnectionHelp({ label, children }: { label: string; children: string }) {
  const id = useId(), owner = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null);
  const pinned = useRef(false), closeTimer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  function cancelClose() { window.clearTimeout(closeTimer.current); }
  function hide() { cancelClose(); pinned.current = false; setOpen(false); }
  function show() { cancelClose(); setOpen(true); }
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!owner.current?.contains(e.target as Node)) hide(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); hide(); } };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      cancelClose();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !tip.current || !button.current) return;
    const el = tip.current, trigger = button.current;
    el.showPopover?.();
    const stop = observeAnchor([el, trigger], () => {
      const point = anchorPlacement(trigger.getBoundingClientRect(), viewportBounds(), el.offsetWidth, el.offsetHeight, 4);
      el.style.left = point.left + "px"; el.style.top = point.top + "px";
    });
    return () => { stop(); el.hidePopover?.(); };
  }, [open]);
  return <span ref={owner} className="df-connection-info"
    onPointerEnter={e => { if (e.pointerType !== "touch") show(); }}
    onPointerLeave={() => { if (!pinned.current && !button.current?.matches(":focus-visible")) closeTimer.current = window.setTimeout(hide, 140); }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) hide(); }}>
    <button type="button" ref={button} aria-label={label} aria-expanded={open}
      aria-describedby={open ? id : undefined} onFocus={e => { if (e.currentTarget.matches(":focus-visible")) show(); }}
      onClick={() => { if (pinned.current) hide(); else { pinned.current = true; show(); } }}><UiInfoIcon size={16} /></button>
    {open && <span ref={tip} popover="manual" id={id} role="tooltip" className="df-connection-tip ui-popover">{children}</span>}
  </span>;
}
