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
) {
  const outset = 1.25;
  roundRect(bg, x - width / 2 - outset, y - height / 2 - outset, width + outset * 2, height + outset * 2, height / 2 + outset);
  bg.strokeStyle = getComputedStyle(host).getPropertyValue("--lg-control-edge").trim();
  bg.lineWidth = 1.5;
  bg.stroke();
}

// ── Switch (Flip) ────────────────────────────────────────────────────────────
const SWITCH_TRACK = { w: 137, h: 60 };
const SWITCH_KNOB = { w: 81, h: 51 };
const SWITCH_PAD = (SWITCH_TRACK.h - SWITCH_KNOB.h) / 2;
const SWITCH_MARGIN = { x: 60, top: 50, bottom: 130 };
const SWITCH_FLICK = { speed: 0.11, window: 80 };

export function attachGlassSwitch(button: HTMLButtonElement, initialConfig: LiveLiquidGlassConfig): GlassControlController {
  let config = initialConfig;
  let disposed = false;
  let viewHandle: GlassViewHandle | null = null;

  const h = Math.max(22, button.offsetHeight ? Math.min(28, button.offsetHeight - 8) : 24);
  const unit = h / SWITCH_TRACK.h;
  const w = SWITCH_TRACK.w * unit;
  const travel = SWITCH_TRACK.w - SWITCH_KNOB.w - SWITCH_PAD * 2;
  const leftOffset = (button.offsetWidth - w) / 2;
  const topOffset = (button.offsetHeight - h) / 2;

  const isOn = () => button.getAttribute("aria-checked") === "true" || button.dataset.state === "on";
  const sim = {
    pos: { x: isOn() ? 1 : 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    pressed: false,
    dragPos: null as number | null,
  };
  let drag: { id: number; startX: number; startPos: number; moved: boolean; trail: { x: number; t: number }[] } | null = null;

  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = `position:absolute;pointer-events:none;left:${leftOffset - SWITCH_MARGIN.x * unit}px;top:${topOffset - SWITCH_MARGIN.top * unit}px;width:${(SWITCH_TRACK.w + SWITCH_MARGIN.x * 2) * unit}px;height:${(SWITCH_TRACK.h + SWITCH_MARGIN.top + SWITCH_MARGIN.bottom) * unit}px;`;
  button.appendChild(canvas);

  const localX = (e: PointerEvent) => e.clientX - button.getBoundingClientRect().left - leftOffset;
  const onDown = (e: PointerEvent) => {
    if (button.disabled || e.button !== 0 || drag) return;
    sim.pressed = true;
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
    sim.dragPos = saturate(drag.startPos + dx / (travel * unit));
    viewHandle?.invalidate();
  };
  const onUp = (e: PointerEvent) => {
    if (drag && e.pointerId !== drag.id) return;
    const activeDrag = drag;
    drag = null;
    sim.pressed = false;
    if (activeDrag && activeDrag.moved && e.type !== "pointercancel") {
      const first = activeDrag.trail[0];
      const span = e.timeStamp - first.t;
      const speed = span > 0 && span <= SWITCH_FLICK.window * 2 ? (localX(e) - first.x) / span : 0;
      const next = Math.abs(speed) >= SWITCH_FLICK.speed ? speed > 0 : (sim.dragPos ?? 0) > 0.5;
      if (next !== isOn()) button.click();
    }
    sim.dragPos = null;
    viewHandle?.invalidate();
  };

  button.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  const mo = new MutationObserver(() => viewHandle?.invalidate());
  mo.observe(button, { attributes: true, attributeFilter: ["aria-checked", "data-state", "disabled"] });

  void getGlassRuntime()
    .then((runtime) =>
      runtime.createView(canvas, () => ({
        width: (SWITCH_TRACK.w + SWITCH_MARGIN.x * 2) * unit,
        height: (SWITCH_TRACK.h + SWITCH_MARGIN.top + SWITCH_MARGIN.bottom) * unit,
        unit,
        cursorLight: true,
        step(dt, reducedMotion) {
          const target = sim.dragPos ?? (isOn() ? 1 : 0);
          if (reducedMotion || config.reducedMotion) {
            sim.pos = { x: target, v: 0 };
            sim.press = { x: sim.pressed ? 1 : 0, v: 0 };
            return false;
          }
          const travelling = sim.dragPos === null && Math.abs(sim.pos.x - target) > 0.08;
          const a = sim.dragPos !== null ? stepSpring(sim.pos, target, 40, 1, dt) : stepSpring(sim.pos, target, 15, 0.7, dt);
          const b = stepSpring(sim.press, sim.pressed || travelling ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
          return a || b;
        },
        draw(bg, _fg, tokens) {
          const accent = readThemeAccent(button, tokens.accent);
          button.style.setProperty("--glass-surface", readThemeSurface(button, tokens.surface));
          const edge = getComputedStyle(button).getPropertyValue("--lg-control-edge").trim();
          drawTrack(bg, {
            x: SWITCH_MARGIN.x * unit,
            y: (SWITCH_MARGIN.top + SWITCH_TRACK.h / 2) * unit,
            length: w,
            height: h,
            fillEnd: (SWITCH_MARGIN.x + SWITCH_TRACK.w) * unit,
            track: edge,
            accent,
            fillOpacity: saturate(sim.pos.x),
          });
          const lensScale = 1.55;
          const k = (SWITCH_KNOB.h * lensScale) / 120;
          const o = { ...scaleOptics(sliderOptics, k), refraction: 26 * config.refraction, dispersion: config.dispersion, cornerRadius: 999 };
          const lens = pressedLens(sim.press.x, SWITCH_KNOB, { w: SWITCH_KNOB.w * lensScale, h: SWITCH_KNOB.h * lensScale }, 1, o);
          const x = SWITCH_MARGIN.x + SWITCH_PAD + SWITCH_KNOB.w / 2 + sim.pos.x * travel;
          const y = SWITCH_MARGIN.top + SWITCH_TRACK.h / 2;
          drawControlEdge(bg, button, x * unit, y * unit, lens.hx * 2 * unit, lens.hy * 2 * unit);
          return {
            ...lens,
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
      button.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      delete button.dataset.glassControlReady;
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
