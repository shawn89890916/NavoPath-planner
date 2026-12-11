import { drawTrack, roundRect, scaleOptics } from "./controls/glass/draw";
import { PRESS, pressedLens, saturate, sliderOptics, stepSpring, type Spring } from "./controls/glass/physics";
import { getGlassRuntime, type GlassViewHandle } from "./controls/glass/runtime";
import type { LiveLiquidGlassConfig } from "./attachLayer";

export interface GlassControlController {
  updateConfig(config: LiveLiquidGlassConfig): void;
  dispose(): void;
}

function colorToHex(input: string, fallback: string): string {
  const value = input.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(value);
  if (!rgb) return fallback;
  const toHex = (n: string) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, "0");
  return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
}

function readThemeAccent(el: HTMLElement, fallback: string): string {
  const st = getComputedStyle(el);
  const accent = st.getPropertyValue("--accent-active").trim();
  return colorToHex(accent || st.color, fallback);
}

function readThemeSurface(el: HTMLElement, fallback: string): string {
  const st = getComputedStyle(el);
  const surface = st.getPropertyValue("--surface-card").trim() || st.getPropertyValue("--surface-main").trim();
  return colorToHex(surface, fallback);
}

function drawControlEdge(
  bg: CanvasRenderingContext2D,
  host: HTMLElement,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = height / 2,
) {
  const outset = 1.25;
  roundRect(bg, x - width / 2 - outset, y - height / 2 - outset, width + outset * 2, height + outset * 2, radius + outset);
  bg.strokeStyle = getComputedStyle(host).getPropertyValue("--lg-control-edge").trim();
  bg.lineWidth = 1.5;
  bg.stroke();
}

// ── Switch (Flip) ────────────────────────────────────────────────────────────
const SWITCH_MARGIN = { x: 60, top: 50, bottom: 130 };
const SWITCH_FLICK = { speed: 0.11, window: 80 };
const SWITCH_GLASS = { travelSpeed: 12, travelDamping: 0.79, pressSpeed: 13, pressDamping: 0.75, releaseHold: 0.14, lensScale: 1.28, refraction: 30 };

export function attachGlassSwitch(button: HTMLButtonElement, initialConfig: LiveLiquidGlassConfig): GlassControlController {
  let config = initialConfig;
  let disposed = false;
  let viewHandle: GlassViewHandle | null = null;

  const measure = () => {
    const style = getComputedStyle(button);
    const read = (key: string, fallback: number) => parseFloat(style.getPropertyValue(key)) || fallback;
    const w = read("--switch-width", 55);
    const h = read("--switch-track", 24);
    const knob = { w: read("--switch-thumb-width", 32), h: read("--switch-thumb-height", 20) };
    const pad = read("--switch-inset", 2);
    const unit = h / 60;
    return {
      w, h, knob, pad, unit,
      travel: Math.max(1, w - knob.w - 2 * pad),
      left: (button.offsetWidth - w) / 2 - SWITCH_MARGIN.x * unit,
      top: (button.offsetHeight - h) / 2 - SWITCH_MARGIN.top * unit,
      canvasWidth: w + 2 * SWITCH_MARGIN.x * unit,
      canvasHeight: h + (SWITCH_MARGIN.top + SWITCH_MARGIN.bottom) * unit,
    };
  };
  let metrics = measure();

  const isOn = () => button.getAttribute("aria-checked") === "true" || button.dataset.state === "on";
  const sim = {
    pos: { x: isOn() ? 1 : 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    pressed: false,
    dragPos: null as number | null,
    releaseHold: 0,
  };
  let drag: { id: number; startX: number; startPos: number; moved: boolean; trail: { x: number; t: number }[] } | null = null;

  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;pointer-events:none;visibility:hidden";
  const sizeCanvas = () => Object.assign(canvas.style, {
    left: `${metrics.left}px`, top: `${metrics.top}px`,
    width: `${metrics.canvasWidth}px`, height: `${metrics.canvasHeight}px`,
  });
  sizeCanvas();
  button.appendChild(canvas);

  const localX = (e: PointerEvent) => e.clientX - button.getBoundingClientRect().left;
  let suppressClick = false;
  const onClickCapture = (e: MouseEvent) => {
    if (suppressClick && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const onDown = (e: PointerEvent) => {
    suppressClick = false;
    if (config.reducedMotion || button.disabled || e.button !== 0 || drag) return;
    sim.pressed = true;
    sim.releaseHold = 0;
    const x = localX(e);
    drag = { id: e.pointerId, startX: x, startPos: isOn() ? 1 : 0, moved: false, trail: [{ x, t: e.timeStamp }] };
    viewHandle?.invalidate();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const x = localX(e);
    drag.trail.push({ x, t: e.timeStamp });
    while (drag.trail.length > 2 && e.timeStamp - drag.trail[0].t > SWITCH_FLICK.window) drag.trail.shift();
    const dx = x - drag.startX;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag.moved = true;
    sim.dragPos = saturate(drag.startPos + dx / metrics.travel);
    viewHandle?.invalidate();
  };
  const onUp = (e: PointerEvent) => {
    if (drag && e.pointerId !== drag.id) return;
    const activeDrag = drag;
    drag = null;
    sim.pressed = false;
    if (activeDrag) sim.releaseHold = e.type === "pointercancel" ? 0 : SWITCH_GLASS.releaseHold;
    if (activeDrag && activeDrag.moved && e.type !== "pointercancel") {
      suppressClick = true;
      const first = activeDrag.trail[0];
      const span = e.timeStamp - first.t;
      const speed = span > 0 && span <= SWITCH_FLICK.window * 2 ? (localX(e) - first.x) / span : 0;
      const next = Math.abs(speed) >= SWITCH_FLICK.speed ? speed > 0 : (sim.dragPos ?? 0) > 0.5;
      if (next !== isOn()) button.click();
    }
    sim.dragPos = null;
    viewHandle?.invalidate();
  };

  button.addEventListener("click", onClickCapture, true);
  button.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  const mo = new MutationObserver(() => viewHandle?.invalidate());
  mo.observe(button, { attributes: true, attributeFilter: ["aria-checked", "data-state", "disabled"] });
  const ro = new ResizeObserver(() => {
    metrics = measure();
    sizeCanvas();
    viewHandle?.invalidate();
  });
  ro.observe(button);


  void getGlassRuntime()
    .then((runtime) =>
      runtime.createView(canvas, () => ({
        width: metrics.canvasWidth,
        height: metrics.canvasHeight,
        unit: metrics.unit,
        cursorLight: true,
        step(dt, reducedMotion) {
          const target = sim.dragPos ?? (isOn() ? 1 : 0);
          if (reducedMotion || config.reducedMotion) {
            sim.pos = { x: target, v: 0 };
            sim.press = { x: 0, v: 0 };
            sim.releaseHold = 0;
            delete button.dataset.glassControlMoving;
            canvas.style.visibility = "hidden";
            return false;
          }
          const travelling = sim.dragPos === null && Math.abs(sim.pos.x - target) > 0.08;
          const a = sim.dragPos !== null ? stepSpring(sim.pos, target, 40, 1, dt) : stepSpring(sim.pos, target, SWITCH_GLASS.travelSpeed, SWITCH_GLASS.travelDamping, dt);
          const holdingGlass = sim.releaseHold > 0;
          sim.releaseHold = Math.max(0, sim.releaseHold - dt);
          const b = stepSpring(sim.press, sim.pressed || travelling || holdingGlass ? 1 : 0, SWITCH_GLASS.pressSpeed, SWITCH_GLASS.pressDamping, dt);
          const moving = sim.pressed || holdingGlass || a || b;
          if (viewHandle && moving) button.dataset.glassControlMoving = "";
          else delete button.dataset.glassControlMoving;
          canvas.style.visibility = viewHandle && moving ? "" : "hidden";
          return holdingGlass || a || b;
        },
        draw(bg, _fg, tokens) {
          const { w, h, knob, pad, unit, travel } = metrics;
          const accent = readThemeAccent(button, tokens.accent);
          button.style.setProperty("--glass-surface", readThemeSurface(button, tokens.surface));
          const style = getComputedStyle(button);
          const edge = style.getPropertyValue("--lg-control-edge").trim();
          const trackRadius = parseFloat(getComputedStyle(button, "::before").borderTopLeftRadius) || 0;
          const thumb = button.querySelector(".df-settings-toggle-knob");
          const thumbRadius = thumb ? parseFloat(getComputedStyle(thumb).borderTopLeftRadius) || 0 : Math.max(0, trackRadius - pad);
          drawTrack(bg, {
            x: SWITCH_MARGIN.x * unit,
            y: SWITCH_MARGIN.top * unit + h / 2,
            length: w,
            height: h,
            radius: trackRadius,
            fillEnd: SWITCH_MARGIN.x * unit + w,
            track: edge,
            accent,
            fillOpacity: saturate(sim.pos.x),
          });
          const lensScale = SWITCH_GLASS.lensScale;
          const k = (knob.h * lensScale) / (120 * unit);
          const o = { ...scaleOptics(sliderOptics, k), refraction: SWITCH_GLASS.refraction * config.refraction, dispersion: config.dispersion, cornerRadius: 999 };
          const rest = { w: knob.w / unit, h: knob.h / unit };
          const lens = pressedLens(sim.press.x, rest, { w: rest.w * lensScale, h: rest.h * lensScale }, 1, o);
          const x = SWITCH_MARGIN.x + (pad + knob.w / 2 + sim.pos.x * travel) / unit;
          const y = SWITCH_MARGIN.top + h / (2 * unit);
          drawControlEdge(bg, button, x * unit, y * unit, lens.hx * 2 * unit, lens.hy * 2 * unit, thumbRadius);
          return {
            ...lens,
            radius: Math.min(lens.hx, lens.hy, thumbRadius / unit),
            x,
            y,
            stretchX: 1,
            stretchY: 1,
            shiftX: 0,
            frostCenter: "#ffffff",
            frostEdge: "#e9ebef",
          };
        },
      })),
    )
    .then((handle) => {
      if (disposed) {
        handle.dispose();
        return;
      }
      viewHandle = handle;
      button.dataset.glassControlReady = "";
    })
    .catch(() => {
      // Keep native CSS switch fallback when WebGL2 is unavailable
    });

  return {
    updateConfig(next) {
      config = next;
      viewHandle?.invalidate();
    },
    dispose() {
      disposed = true;
      viewHandle?.dispose();
      viewHandle = null;
      mo.disconnect();
      ro.disconnect();
      button.removeEventListener("click", onClickCapture, true);
      button.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      delete button.dataset.glassControlReady;
      delete button.dataset.glassControlMoving;
      button.style.removeProperty("--glass-surface");
      canvas.remove();
    },
  };
}

// ── RangeSlider (Slide) ──────────────────────────────────────────────────────
const SLIDER_TRACK = 32;
const SLIDER_LENS = { w: 245, h: 120 };
const SLIDER_REST = { w: 132, h: 68 };
const SLIDER_PRESS_LEAD = 22;
const SLIDER_MARGIN = { x: 80, top: 80, bottom: 220 };

export function attachGlassSlider(input: HTMLInputElement, initialConfig: LiveLiquidGlassConfig): GlassControlController {
  let config = initialConfig;
  let disposed = false;
  let viewHandle: GlassViewHandle | null = null;
  const host = input.parentElement;
  if (!host) return { updateConfig() {}, dispose() {} };

  const trackHeight = 10;
  const unit = trackHeight / SLIDER_TRACK;
  const areaH = SLIDER_REST.h * unit + 8;

  const readFraction = () => {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const val = Number(input.value || min);
    return max > min ? saturate((val - min) / (max - min)) : 0;
  };

  const sim = {
    value: { x: readFraction(), v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    stretch: 0,
    pressed: false,
  };

  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const syncSize = () => {
    const areaW = Math.max(input.offsetWidth, 64);
    const left = input.offsetLeft - SLIDER_MARGIN.x * unit;
    const top = input.offsetTop + input.offsetHeight / 2 - SLIDER_MARGIN.top * unit;
    canvas.style.cssText = `position:absolute;pointer-events:none;left:${left}px;top:${top}px;width:${areaW + SLIDER_MARGIN.x * 2 * unit}px;height:${(SLIDER_MARGIN.top + SLIDER_MARGIN.bottom) * unit}px;`;
    viewHandle?.invalidate();
  };

  const onInput = () => viewHandle?.invalidate();
  const onDown = () => {
    sim.pressed = true;
    viewHandle?.invalidate();
  };
  const onUp = () => {
    sim.pressed = false;
    viewHandle?.invalidate();
  };

  input.addEventListener("input", onInput);
  input.addEventListener("change", onInput);
  input.addEventListener("pointerdown", onDown);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  const ro = new ResizeObserver(syncSize);
  ro.observe(input);
  ro.observe(host);
  syncSize();

  void getGlassRuntime()
    .then((runtime) =>
      runtime.createView(canvas, () => {
        const areaW = Math.max(input.offsetWidth, 64);
        const length = Math.max(areaW / unit, 1);
        return {
          width: areaW + SLIDER_MARGIN.x * 2 * unit,
          height: (SLIDER_MARGIN.top + SLIDER_MARGIN.bottom) * unit,
          unit,
          cursorLight: true,
          step(dt, reducedMotion) {
            const fraction = readFraction();
            const pressTarget = sim.pressed ? 1 : 0;
            if (reducedMotion || config.reducedMotion) {
              sim.value = { x: fraction, v: 0 };
              sim.press = { x: pressTarget, v: 0 };
              sim.stretch = 0;
              return false;
            }
            const moving = stepSpring(sim.value, fraction, 30, 1, dt);
            const speed = sim.value.v * length;
            const stretch = Math.max(-0.04, Math.min(0.04, speed * 3e-5 * 3));
            sim.stretch += (stretch - sim.stretch) * Math.min(1, dt * 18);
            const pressing = stepSpring(sim.press, pressTarget, PRESS.omega, PRESS.zeta, dt);
            return moving || pressing || Math.abs(sim.stretch) > 1e-4;
          },
          draw(bg, _fg, tokens) {
            const accent = readThemeAccent(host, tokens.accent);
            host.style.setProperty("--glass-surface", readThemeSurface(host, tokens.surface));
            drawTrack(bg, {
              x: SLIDER_MARGIN.x * unit,
              y: SLIDER_MARGIN.top * unit,
              length: areaW,
              height: trackHeight * 0.6,
              fillEnd: (SLIDER_MARGIN.x + sim.value.x * length) * unit,
              track: getComputedStyle(host).getPropertyValue("--lg-control-edge").trim(),
              accent,
            });
            const optics = {
              ...sliderOptics,
              refraction: 37 * config.refraction,
              dispersion: config.dispersion,
              rimIntensity: 0.55,
              magnification: 0,
            };
            const lens = pressedLens(sim.press.x, SLIDER_REST, SLIDER_LENS, 1, optics);
            const pc = saturate(sim.press.x);
            const inset = lens.hx * (1 - 0.44 * pc);
            const x = Math.min(length - inset, Math.max(inset, sim.value.x * length - SLIDER_PRESS_LEAD * pc));
            const stretchX = 1 + Math.abs(sim.stretch);
            const stretchY = 1 - Math.abs(sim.stretch) * 0.45;
            drawControlEdge(bg, host, (SLIDER_MARGIN.x + x) * unit, SLIDER_MARGIN.top * unit, lens.hx * 2 * unit * stretchX, lens.hy * 2 * unit * stretchY);
            return {
              ...lens,
              x: SLIDER_MARGIN.x + x,
              y: SLIDER_MARGIN.top,
              stretchX,
              stretchY,
              shiftX: sim.stretch * -60,
              frostCenter: "#ffffff",
              frostEdge: "#e9ebef",
            };
          },
        };
      }),
    )
    .then((handle) => {
      if (disposed) {
        handle.dispose();
        return;
      }
      viewHandle = handle;
      host.dataset.glassControlReady = "";
      host.style.minHeight = `${areaH}px`;
    })
    .catch(() => {
      // Keep native range slider fallback
    });

  return {
    updateConfig(next) {
      config = next;
      viewHandle?.invalidate();
    },
    dispose() {
      disposed = true;
      viewHandle?.dispose();
      viewHandle = null;
      ro.disconnect();
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onInput);
      input.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      delete host.dataset.glassControlReady;
      host.style.removeProperty("--glass-surface");
      host.style.removeProperty("min-height");
      canvas.remove();
    },
  };
}
