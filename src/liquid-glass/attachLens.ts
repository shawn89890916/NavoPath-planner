import { drawAround, drawDom } from "./dom-snapshot";
import { SPRINGS, clamp, getGlassEngine, lerp, stepSpring, surfaceColorOf, type GlassView, type Rgb, type Spring } from "./engine";
import type { LiveLiquidGlassConfig } from "./attachLayer";

const OPTION_UNITS = 80;
const OPTICS = (OPTION_UNITS * 1.35) / 120;
const TRAVEL_W = 0.12;
const TRAVEL_H = 0.35;
const HOLD = 100;
const GRACE = 80;
const CLICK_SECONDS = .28;

type Box = { x: number; y: number; w: number; h: number; r: number | null };

function cornerOf(el: Element, w: number, h: number) {
  const v = getComputedStyle(el).borderTopLeftRadius;
  return v.endsWith("%") ? (Math.min(w, h) * parseFloat(v)) / 100 : parseFloat(v) || 0;
}

const ITEM_SELECTOR = "button, .ui-choice-item, [role='radio'], [role='tab']";

export interface GlassLensController {
  updateConfig(config: LiveLiquidGlassConfig): void;
  dispose(): void;
}

export function attachGlassLens(root: HTMLElement, initialConfig: LiveLiquidGlassConfig): GlassLensController | null {
  const engine = getGlassEngine();
  if (!engine) return null;

  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;z-index:1;max-width:none;pointer-events:none;width:0;height:0;left:0;top:0;";
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let config = initialConfig;
  let target: Box | null = null;
  let active = false;
  let pressed = false;
  let finger = -1;
  let start: { x: number; y: number; open: () => void } | null = null;
  const ownSelection = !root.hasAttribute("data-np-segmented");
  let byKey = false;
  let plainClick = false;
  let flight: { from: number[]; elapsed: number } | null = null;
  let dragX: number | null = null;
  let dragY: number | null = null;
  let apart = false;
  let leaving = false;
  let wasTraveling = false;
  let holdTimer = 0;
  let graceTimer = 0;
  let color: Rgb = [1, 1, 1];
  let surface: Rgb = [1, 1, 1];

  const mx: Spring = { x: 0, v: 0 };
  const my: Spring = { x: 0, v: 0 };
  const mw: Spring = { x: 0, v: 0 };
  const mh: Spring = { x: 0, v: 0 };
  const mr: Spring = { x: 0, v: 0 };
  const press: Spring = { x: 0, v: 0 };
  const bud: Spring = { x: 1, v: 0 };

  const vertical = root.dataset.axis === "vertical" || root.classList.contains("df-view-switch-vertical");
  const items = () =>
    Array.from(root.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el.matches(ITEM_SELECTOR) && !el.matches(":disabled, [aria-disabled='true']"),
    );

  const activeItem = () =>
    items().find(
      (el) =>
        el.classList.contains("active") ||
        el.getAttribute("aria-pressed") === "true" ||
        el.getAttribute("aria-checked") === "true" ||
        el.getAttribute("aria-selected") === "true",
    ) ?? null;

  const boxOf = (el: HTMLElement): Box => {
    const rb = root.getBoundingClientRect();
    const eb = el.getBoundingClientRect();
    const w = eb.width;
    const h = eb.height;
    const r = cornerOf(el, w, h);
    const pill = r >= Math.min(w, h) / 2 - 0.5;
    return {
      x: eb.left - rb.left + w / 2,
      y: eb.top - rb.top + h / 2,
      w,
      h,
      r: pill ? null : r,
    };
  };

  const options = () => items().map((el) => ({ el, ...boxOf(el) }));

  const nearest = (x: number, y: number) => {
    let best: (Box & { el: HTMLElement }) | null = null;
    let bestDist = Infinity;
    for (const o of options()) {
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  };

  const stop = () => {
    active = false;
    flight = null;
    apart = false;
    leaving = false;
    wasTraveling = false;
    delete root.dataset.glassMoving;
    delete root.dataset.glassTraveling;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  let trackFill = "transparent";
  const sampleColors = (chosen: HTMLElement | null) => {
    const s = engine.resolveColor(surfaceColorOf(root));
    surface = [s[0], s[1], s[2]];
    trackFill = surfaceColorOf(root);
    const st = getComputedStyle(chosen ?? root);
    const fill = engine.resolveColor(st.getPropertyValue("--surface-tint").trim() || st.getPropertyValue("--surface-raised").trim());
    color = fill[3] > 0 ? [fill[0], fill[1], fill[2]] : surface;
  };

  const sync = (slide: boolean, click = false) => {
    const chosen = activeItem();
    if (!chosen) {
      target = null;
      stop();
      return;
    }
    const next = boxOf(chosen);
    if (next.w < 2 || next.h < 2) return;
    sampleColors(chosen);
    const same = target && Math.abs(target.x - next.x) < 1 && Math.abs(target.y - next.y) < 1 &&
      Math.abs(target.w - next.w) < 1 && Math.abs(target.h - next.h) < 1;
    target = next;
    if (!slide || config.reducedMotion) {
      mx.x = next.x;
      my.x = next.y;
      mw.x = next.w;
      mh.x = next.h;
      mr.x = next.r ?? next.h / 2;
      mx.v = my.v = mw.v = mh.v = mr.v = 0;
      stop();
      return;
    }
    if (!same) {
      // A click is a continuous trip from the current visual position, not a drag or a new lens at the destination.
      flight = click ? { from: [mx.x, my.x, mw.x, mh.x, mr.x], elapsed: 0 } : null;
      active = true;
      apart = false;
      leaving = false;
      bud.x = 1;
      bud.v = 0;
      press.x = Math.max(press.x, .72);
      root.dataset.glassMoving = "";
      view.dirty = true;
      engine.wake();
    }
  };

  const view: GlassView = {
    canvas,
    ctx,
    dirty: false,
    visible: false,
    step: (dt, still) => {
      if (!active || !target) return false;
      if (still || config.reducedMotion) {
        stop();
        return false;
      }
      let goal: Box = target;
      if (dragX !== null) {
        const all = options();
        const y = dragY ?? my.x;
        const near = nearest(dragX, y);
        if (near && all.length) {
          const positions = all.map((o) => vertical ? o.y : o.x);
          const position = clamp(vertical ? y : dragX, Math.min(...positions), Math.max(...positions));
          goal = { x: vertical ? near.x : position, y: vertical ? position : near.y, w: near.w, h: near.h, r: near.r };
        }
      } else if (apart) {
        goal = { x: mx.x, y: my.x, w: mw.x, h: mh.x, r: target.r };
      }
      const gliding = flight !== null;
      let geometryMoving = false;
      if (flight) {
        flight.elapsed = Math.min(CLICK_SECONDS, flight.elapsed + dt);
        const t = flight.elapsed / CLICK_SECONDS;
        const eased = t * t * (3 - 2 * t);
        [mx, my, mw, mh, mr].forEach((axis, i) => {
          axis.x = lerp(flight!.from[i], [goal.x, goal.y, goal.w, goal.h, goal.r ?? goal.h / 2][i], eased);
          axis.v = 0;
        });
        geometryMoving = t < 1;
        if (!geometryMoving) flight = null;
      } else {
        const spring = dragX !== null ? SPRINGS.drag : SPRINGS.slide;
        const a = stepSpring(mx, goal.x, spring, dt);
        const b = stepSpring(my, goal.y, spring, dt);
        const c = stepSpring(mw, goal.w, spring, dt);
        const d = stepSpring(mh, goal.h, spring, dt);
        const f = goal.r !== null && stepSpring(mr, goal.r, spring, dt);
        geometryMoving = a || b || c || d || f;
      }
      const traveling = gliding ? geometryMoving : dragX === null && Math.hypot(mx.x - goal.x, my.x - goal.y) > Math.max(target.w, 12) * 0.06;
      if (wasTraveling && !traveling && !pressed && !apart && !leaving) engine.light(view, { brief: true });
      wasTraveling = traveling;
      const open = pressed || traveling || apart;
      if (!open || leaving) delete root.dataset.glassTraveling;
      else if ("glassMoving" in root.dataset) root.dataset.glassTraveling = "";
      const e = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt);
      const g = stepSpring(bud, leaving ? 0 : 1, SPRINGS.press, dt);
      if (leaving && bud.x < 0.02) {
        stop();
        return false;
      }
      const moving = geometryMoving || e || g;
      if (!moving && !pressed && !apart && !engine.lit(view)) stop();
      return moving;
    },
    lens: () => {
      if (!active || !target || !root.isConnected) return null;
      const s = clamp(bud.x, 0, 1.15);
      if (s < 0.02) return null;
      const p = clamp(press.x, -0.12, 1.15);
      const pc = clamp(press.x);
      const frost = 1 - pc;
      const padX = 16;
      const tall = Math.max(target.h, mh.x);
      const padTop = Math.round(tall * 0.3 + 6);
      const padBottom = Math.round(tall * 1.1 + 8);
      const unit = (mh.x / OPTION_UNITS) * s;
      const swell = 1 + TRAVEL_H * p;
      const hx = (mw.x / 2) * (1 + TRAVEL_W * p) * s;
      const hy = (mh.x / 2) * swell * s;
      const bevel = lerp(OPTION_UNITS * 0.42, 62 * OPTICS, pc);
      const pill = target.r === null;
      const radius = pill ? 999 : Math.min(mr.x * swell * s, hx, hy);
      const rb = root.getBoundingClientRect();
      return {
        left: -padX,
        top: -padTop,
        width: root.offsetWidth + 2 * padX,
        height: root.offsetHeight + padTop + padBottom,
        unit,
        cx: padX + mx.x,
        cy: padTop + my.x,
        hx,
        hy,
        radius,
        bodyX: 0,
        bevel: pill ? bevel : Math.min(bevel, (radius / unit) * 1.2),
        band: pill ? undefined : bevel * 0.35,
        shadow: 0.12 * lerp(0.55, 1, pc),
        shadowSoftness: 34 * OPTICS * lerp(0.6, 1, pc),
        shadowOffset: 22 * OPTICS * lerp(0.5, 1, pc),
        strength: pc,
        color,
        surface,
        edgeClear: 0,
        cursorLight: true,
        screenX: rb.left + mx.x,
        screenY: rb.top + my.x,
        refraction: {
          paint: (back) => {
            back.fillStyle = trackFill;
            back.fillRect(0, 0, root.offsetWidth + 2 * padX, root.offsetHeight + padTop + padBottom);
            if (pc < .05) return;
            const left = rb.left - padX, top = rb.top - padTop;
            drawDom(back, document.body, {
              origin: { left, top },
              region: { left, top, right: rb.right + padX, bottom: rb.bottom + padBottom },
              skip: (el) => el === root || el.hasAttribute("data-glass-canvas"),
            });
          },
          refract: lerp(6, 26, pc) * OPTICS * lerp(0.06, 1, pc) * config.refraction,
          magnify: 0.12 * pc,
          dispersion: config.dispersion * pc,
          blurCenter: lerp(0.35, 4, frost),
          blurEdge: lerp(2.2, 4, frost),
          frost,
        },
        reflection: {
          height: mh.x,
          live: false,
          paint: (around, reach) => {
            const box = { left: rb.left - padX, top: rb.top - padTop, width: root.offsetWidth + 2 * padX, height: root.offsetHeight + padTop + padBottom };
            drawAround(around, document.body, box, reach, {
              skip: (el) => el === root || el.hasAttribute("data-glass-canvas"),
              onStale: () => {
                view.dirty = true;
                engine.wake();
              },
            });
          },
        },
      };
    },
    lost: () => stop(),
  };

  root.dataset.glassHost = "";
  root.appendChild(canvas);

  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || finger !== -1) return;
    const hit = e.target instanceof Element ? e.target.closest<HTMLElement>(ITEM_SELECTOR) : null;
    if (!hit || !items().includes(hit)) return;
    finger = e.pointerId;
    byKey = plainClick = false;
    clearTimeout(holdTimer);
    clearTimeout(graceTimer);
    const rb = root.getBoundingClientRect();
    const x = e.clientX - rb.left;
    const y = e.clientY - rb.top;
    const current = activeItem();
    if (config.reducedMotion) {
      pressed = true;
      return;
    }
    if (hit === current) {
      pressed = true;
      sync(false);
      active = true;
      root.dataset.glassMoving = "";
      engine.wake();
    } else {
      const open = () => {
        if (finger !== e.pointerId || pressed) return;
        const b = boxOf(hit);
        mx.x = b.x;
        my.x = b.y;
        mw.x = b.w;
        mh.x = b.h;
        mr.x = b.r ?? b.h / 2;
        bud.x = 0.05;
        apart = true;
        leaving = false;
        pressed = true;
        active = true;
        dragX = x;
        dragY = y;
        root.dataset.glassMoving = "";
        engine.wake();
      };
      start = { x: e.clientX, y: e.clientY, open };
      // The shared control distinguishes click and drag at the same 6px gesture threshold.
      // A stationary hold on a different segment must never pre-position the click lens.
      if (ownSelection) holdTimer = window.setTimeout(open, HOLD);
    }
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    if (!pressed && !ownSelection && start && Math.abs(vertical ? e.clientY - start.y : e.clientX - start.x) >= 6) start.open();
    if (!pressed) return;
    flight = null;
    const rb = root.getBoundingClientRect();
    dragX = e.clientX - rb.left;
    dragY = e.clientY - rb.top;
    engine.wake();
  };

  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    clearTimeout(holdTimer);
    plainClick = !ownSelection && e.type === "pointerup" && Boolean(start) && !pressed;
    start = null;
    finger = -1;
    if (ownSelection && e.type !== "pointercancel" && pressed && dragX !== null) {
      const near = nearest(dragX, dragY ?? my.x);
      if (near && near.el !== activeItem()) near.el.click();
    }
    pressed = false;
    dragX = null;
    dragY = null;
    if (apart) {
      graceTimer = window.setTimeout(() => {
        if (apart) {
          leaving = true;
          engine.wake();
        }
      }, GRACE);
    }
    engine.wake();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && finger !== -1) {
      clearTimeout(holdTimer);
      start = null;
      finger = -1;
      pressed = false;
      dragX = dragY = null;
      stop();
      sync(false);
    }
    byKey = true;
    if (!ownSelection || !vertical || e.defaultPrevented || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    const choices = items();
    const index = choices.findIndex((choice) => choice === e.target);
    if (index < 0) return;
    e.preventDefault();
    const next = choices[(index + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length];
    next.focus();
    next.click();
  };

  let lastKey = "";
  const checkSelection = () => {
    const chosen = activeItem();
    const key = chosen ? `${chosen.textContent}:${chosen.offsetLeft}:${chosen.offsetTop}` : "";
    if (key !== lastKey) {
      const had = lastKey !== "";
      lastKey = key;
      sync(had && !byKey, plainClick);
      byKey = plainClick = false;
    }
  };

  const io = new IntersectionObserver(([entry]) => {
    view.visible = entry.isIntersecting;
    if (entry.isIntersecting) engine.wake();
  });
  io.observe(root);

  const ro = new ResizeObserver(() => {
    if (target) {
      const chosen = activeItem();
      if (chosen) target = boxOf(chosen);
    }
    view.dirty = true;
    engine.wake();
  });
  ro.observe(root);

  const mo = new MutationObserver(checkSelection);
  mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-checked", "aria-selected"] });

  root.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  root.addEventListener("keydown", onKeyDown);

  sync(false);
  checkSelection();
  engine.add(view);

  return {
    updateConfig(next: LiveLiquidGlassConfig) {
      config = next;
      const chosen = activeItem();
      if (chosen) sampleColors(chosen);
      view.dirty = true;
      engine.wake();
    },
    dispose() {
      clearTimeout(holdTimer);
      clearTimeout(graceTimer);
      engine.remove(view);
      io.disconnect();
      ro.disconnect();
      mo.disconnect();
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      root.removeEventListener("keydown", onKeyDown);
      delete root.dataset.glassHost;
      delete root.dataset.glassMoving;
      delete root.dataset.glassTraveling;
      canvas.remove();
    },
  };
}
