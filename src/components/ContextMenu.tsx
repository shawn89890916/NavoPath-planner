import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { anchorPlacement, viewportBounds } from "../motion/anchor";
import { useMotionPresence } from "../useMotionPresence";
import { isPointInTriangle } from "../utils/triangle";
import { projectColorInk } from "../utils/presentationColor";
import { Button } from "./UiPrimitives";
import { UiCheckIcon, UiChevronRightIcon } from "./UiIcons";
import { ShortcutKeys } from "./ShortcutKeys";

export type ContextMenuItem = {
  type: "header" | "separator" | "action" | "submenu";
  label?: string;
  accessory?: React.ReactNode;
  icon?: typeof UiCheckIcon;
  checked?: boolean;
  keepOpen?: boolean;
  shortcut?: string;
  meta?: string;
  danger?: boolean;
  disabled?: boolean;
  colorDot?: string;
  submenu?: ContextMenuItem[];
  action?: () => void;
};
export type Menu = { items: ContextMenuItem[]; x: number; y: number; trigger: HTMLElement };
type Branch = { item: ContextMenuItem; button: HTMLButtonElement; keyboard: boolean };

function Panel({
  items,
  x,
  y,
  branch,
  collapse,
  close,
}: Pick<Menu, "items" | "x" | "y"> & {
  branch?: Branch;
  collapse?: () => void;
  close: (restore?: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const child = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Branch>();
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  const last = useRef<{ x: number; y: number } | undefined>(undefined);
  const delay = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(delay.current);
  useEffect(() => cancel, []);
  useEffect(() => { setToggled({}); }, [items]);
  const enabled = () => Array.from(panel.current!.querySelectorAll<HTMLButtonElement>("button:enabled"));
  useLayoutEffect(() => {
    const el = panel.current!;
    const b = viewportBounds(),
      w = el.offsetWidth,
      h = el.offsetHeight;
    const a = anchorPlacement({ left: x, right: x, top: y, bottom: y }, b, w, h, 0, 8);
    const r = branch?.button.getBoundingClientRect();
    const left = r ? (r.right + w < b.right - 8 ? r.right : r.left - w) : x + w > b.right - 8 ? x - w : a.left;
    el.style.left = Math.max(b.left + 8, Math.min(left, b.right - w - 8)) + "px";
    el.style.top = Math.max(b.top + 8, Math.min(r ? r.top - 4 : a.top, b.bottom - h - 8)) + "px";
    if (!branch || branch.keyboard) (enabled()[0] ?? el).focus({ preventScroll: true });
  }, [branch, x, y]);

  function hover(event: React.MouseEvent<HTMLButtonElement>, item: ContextMenuItem) {
    cancel();
    const button = event.currentTarget;
    const point = { x: event.clientX, y: event.clientY };
    const next = () => {
      last.current = point;
      if (item === active?.item) return;
      button.focus({ preventScroll: true });
      setActive(item.submenu && !item.disabled ? { item, button, keyboard: false } : undefined);
    };
    const r = child.current?.firstElementChild?.getBoundingClientRect();
    const prev = last.current;
    if (r && prev && item !== active?.item) {
      const edge = r.left > prev.x ? r.left : r.right;
      if (
        Math.abs(point.x - edge) < Math.abs(prev.x - edge) &&
        isPointInTriangle(point, prev, { x: edge, y: r.top - 6 }, { x: edge, y: r.bottom + 6 })
      ) {
        delay.current = window.setTimeout(next, 320);
        return;
      }
    }
    next();
  }

  const hasLeading = items.some((entry) => entry.type !== "header" && Boolean(entry.icon || entry.colorDot));
  return (
    <>
      <div
        className="ui-context-panel ui-popover"
        role="menu"
        aria-label={branch?.item.label ?? items.find((i) => i.type === "header")?.label}
        ref={panel}
        tabIndex={-1}
        onScroll={() => {
          cancel();
          setActive(undefined);
        }}
        onKeyDown={(event) => {
          const keys = [
            "ArrowDown",
            "ArrowUp",
            "Home",
            "End",
            "ArrowLeft",
            "ArrowRight",
            "Escape",
            "Enter",
            " ",
            "Tab",
          ];
          if (!keys.includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          cancel();
          const rows = enabled(),
            index = rows.indexOf(document.activeElement as HTMLButtonElement);
          if (event.key === "Escape") return collapse ? collapse() : close(true);
          if (event.key === "ArrowLeft") return collapse?.();
          if (event.key === "Tab") return close(true);
          const row = rows[index];
          if (event.key === "ArrowRight") {
            if (row?.getAttribute("aria-haspopup") === "menu") row.click();
            return;
          }
          if (event.key === "Enter" || event.key === " ") return row?.click();
          setActive(undefined);
          rows[
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? rows.length - 1
                : (index + (event.key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length
          ]?.focus();
        }}
      >
        {items
          .reduce<ContextMenuItem[][]>(
            (groups, item) => {
              if (item.type === "separator") groups.push([]);
              else groups[groups.length - 1].push(item);
              return groups;
            },
            [[]],
          )
          .filter((g) => g.length)
          .map((group, i) => (
            <React.Fragment key={i}>
              {!!i && <div role="separator" className="ui-divider" />}
              <div className="ui-divided-list" role="group">
                {group.map((item, k) => {
                  const Icon = item.icon;
                  const itemIndex = items.indexOf(item);
                  const checked = item.checked === undefined ? undefined : (toggled[itemIndex] ?? item.checked);
                  return item.accessory ? <React.Fragment key={k}>{item.accessory}</React.Fragment> : item.type === "header" ? (
                    <div key={k} className="ui-context-heading">
                      {item.label}
                    </div>
                  ) : (
                    <Button
                      key={k}
                      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
                      aria-checked={checked}
                      tabIndex={-1}
                      aria-haspopup={item.submenu ? "menu" : undefined}
                      aria-expanded={item.submenu ? active?.item === item : undefined}
                      disabled={item.disabled}
                      data-danger={item.danger}
                      onMouseMove={(e) => hover(e, item)}
                      onClick={(e) => {
                        cancel();
                        if (item.submenu) setActive({ item, button: e.currentTarget, keyboard: true });
                        else if (item.keepOpen) {
                          if (checked !== undefined) setToggled((prev) => ({ ...prev, [itemIndex]: !checked }));
                          item.action?.();
                        } else {
                          close(true);
                          item.action?.();
                        }
                      }}
                    >
                      {hasLeading && (
                        <span className="ui-context-leading" aria-hidden="true">
                          {Icon ? <Icon size={15} /> : item.colorDot ? <i style={{ background: projectColorInk(item.colorDot) }} /> : null}
                        </span>
                      )}
                      <span>{item.label}</span>
                      {item.meta && <span className="ui-context-meta">{item.meta}</span>}
                      {item.shortcut && <ShortcutKeys combo={item.shortcut} />}
                      {checked && <UiCheckIcon size={15} />}
                      {item.submenu && <UiChevronRightIcon size={15} />}
                    </Button>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
      </div>
      {active && (
        <div ref={child} onMouseMove={cancel} key={items.indexOf(active.item)}>
          <Panel
            items={active.item.submenu!}
            x={x}
            y={y}
            branch={active}
            close={close}
            collapse={() => {
              active.button.focus();
              setActive(undefined);
            }}
          />
        </div>
      )}
    </>
  );
}

export function ContextMenu({ menu, onClose }: { menu: Menu | null; onClose: () => void }) {
  const { present, closing } = useMotionPresence(!!menu);
  const saved = useRef(menu);
  const version = useRef(0);
  if (menu && saved.current !== menu) {
    if (saved.current?.trigger !== menu.trigger || !menu.items.some(item => item.accessory)) version.current++;
    saved.current = menu;
  }
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    function outside(e: Event) {
      if (!(e.target instanceof Node && root.current?.contains(e.target))) onClose();
    }
    const events = ["pointerdown", "mousedown", "click", "contextmenu", "scroll", "resize"] as const;
    events.forEach((name) => window.addEventListener(name, outside, true));
    window.addEventListener("blur", onClose);
    return () => {
      events.forEach((name) => window.removeEventListener(name, outside, true));
      window.removeEventListener("blur", onClose);
    };
  }, [menu, onClose]);
  const m = saved.current;
  return present && m
    ? createPortal(
        <div
          ref={root}
          className="ui-context-root"
          aria-hidden={closing}
          data-motion-closing={closing || undefined}
          onClick={(e) => e.stopPropagation()}
        >
          <Panel
            key={version.current}
            {...m}
            close={(restore) => {
              onClose();
              if (restore) m.trigger.focus({ preventScroll: true });
            }}
          />
        </div>,
        document.getElementById("df-portal-target") || document.body,
      )
    : null;
}
