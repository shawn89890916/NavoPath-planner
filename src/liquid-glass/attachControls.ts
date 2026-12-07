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
          drawTrack(bg, {
            x: SWITCH_MARGIN.x * unit,
            y: (SWITCH_MARGIN.top + SWITCH_TRACK.h / 2) * unit,
            length: w,
            height: h,
            fillEnd: (SWITCH_MARGIN.x + SWITCH_TRACK.w) * unit,
            track: tokens.track,
            accent,
            fillOpacity: saturate(sim.pos.x),
          });
          const lensScale = 1.55;
          const k = (SWITCH_KNOB.h * lensScale) / 120;
          const o = { ...scaleOptics(sliderOptics, k), refraction: 26 * config.refraction, dispersion: config.dispersion, cornerRadius: 999 };
          const lens = pressedLens(sim.press.x, SWITCH_KNOB, { w: SWITCH_KNOB.w * lensScale, h: SWITCH_KNOB.h * lensScale }, 1, o);
          return {
            ...lens,
            x: SWITCH_MARGIN.x + SWITCH_PAD + SWITCH_KNOB.w / 2 + sim.pos.x * travel,
            y: SWITCH_MARGIN.top + SWITCH_TRACK.h / 2,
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

  const trackHeight = 12;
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
              height: SLIDER_TRACK * unit,
              fillEnd: (SLIDER_MARGIN.x + sim.value.x * length) * unit,
              track: tokens.track,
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
            return {
              ...lens,
              x: SLIDER_MARGIN.x + x,
              y: SLIDER_MARGIN.top,
              stretchX: 1 + Math.abs(sim.stretch),
              stretchY: 1 - Math.abs(sim.stretch) * 0.45,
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

// ── Checkbox (Tick) ──────────────────────────────────────────────────────────
const CB_BOX = 100;
const CB_MARGIN = { x: 40, top: 40, bottom: 120 };
const CB_CAP = 1.2;
const CB_REST_BEND = 0.55;
const CB_SWELL = 1.18;

export function attachGlassCheckbox(button: HTMLButtonElement, initialConfig: LiveLiquidGlassConfig): GlassControlController {
  let config = initialConfig;
  let disposed = false;
  let viewHandle: GlassViewHandle | null = null;

  const box = Math.max(16, Math.min(26, button.offsetWidth || 18));
  const unit = box / CB_BOX;
  const radius = button.classList.contains("rounded-full") ? CB_BOX / 2 : 30;
  const isChecked = () => button.classList.contains("completed") || button.getAttribute("aria-pressed") === "true";

  const sim = {
    fill: { x: isChecked() ? 1 : 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    pressed: false,
  };

  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  const w = (CB_BOX + CB_MARGIN.x * 2) * unit;
  const h = (CB_BOX + CB_MARGIN.top + CB_MARGIN.bottom) * unit;
  const leftOffset = (button.offsetWidth - box) / 2;
  const topOffset = (button.offsetHeight - box) / 2;
  canvas.style.cssText = `position:absolute;pointer-events:none;left:${leftOffset - CB_MARGIN.x * unit}px;top:${topOffset - CB_MARGIN.top * unit}px;width:${w}px;height:${h}px;`;
  button.appendChild(canvas);

  const onDown = () => {
    if (button.disabled) return;
    sim.pressed = true;
    viewHandle?.invalidate();
  };
  const onUp = () => {
    sim.pressed = false;
    viewHandle?.invalidate();
  };

  button.addEventListener("pointerdown", onDown);
  button.addEventListener("pointerup", onUp);
  button.addEventListener("pointerleave", onUp);
  button.addEventListener("pointercancel", onUp);

  const mo = new MutationObserver(() => viewHandle?.invalidate());
  mo.observe(button, { attributes: true, attributeFilter: ["class", "aria-pressed", "style", "disabled"] });

  void getGlassRuntime()
    .then((runtime) =>
      runtime.createView(canvas, () => ({
        width: w,
        height: h,
        unit,
        cursorLight: true,
        step(dt, reducedMotion) {
          const on = isChecked();
          if (reducedMotion || config.reducedMotion) {
            sim.fill = { x: on ? 1 : 0, v: 0 };
            sim.press = { x: sim.pressed ? 1 : 0, v: 0 };
            return false;
          }
          const a = stepSpring(sim.fill, on ? 1 : 0, 18, 1, dt);
          const b = stepSpring(sim.press, sim.pressed ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
          return a || b;
        },
        draw(bg, _fg, tokens) {
          const x = CB_MARGIN.x * unit;
          const y = CB_MARGIN.top * unit;
          const r = (radius / CB_BOX) * box;
          const boxColor = colorToHex(getComputedStyle(button).color, tokens.accent);
          button.style.setProperty("--glass-surface", readThemeSurface(button, tokens.surface));

          roundRect(bg, x, y, box, box, r);
          bg.fillStyle = tokens.well;
          bg.fill();
          roundRect(bg, x + 0.5, y + 0.5, box - 1, box - 1, Math.max(0, r - 0.5));
          bg.strokeStyle = boxColor;
          bg.globalAlpha = 0.55;
          bg.lineWidth = 1.25;
          bg.stroke();
          bg.globalAlpha = 1;

          const p = saturate(sim.fill.x);
          if (p > 0) {
            bg.save();
            bg.globalAlpha = p;
            roundRect(bg, x, y, box, box, r);
            bg.fillStyle = boxColor;
            bg.fill();
            const cx = x + box / 2;
            const cy = y + box / 2;
            const pts = [
              [-0.27, 0.02],
              [-0.08, 0.2],
              [0.29, -0.2],
            ].map(([px, py]) => [cx + px * box, cy + py * box]);
            const l1 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
            const l2 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
            bg.strokeStyle = "#ffffff";
            bg.lineWidth = box * 0.13;
            bg.lineCap = "round";
            bg.lineJoin = "round";
            bg.setLineDash([l1 + l2, l1 + l2]);
            bg.lineDashOffset = (l1 + l2) * (1 - p);
            bg.beginPath();
            bg.moveTo(pts[0][0], pts[0][1]);
            bg.lineTo(pts[1][0], pts[1][1]);
            bg.lineTo(pts[2][0], pts[2][1]);
            bg.stroke();
            bg.restore();
          }
          const scaled = scaleOptics(sliderOptics, (CB_BOX * CB_CAP * CB_SWELL) / 120);
          const o = {
            ...scaled,
            refraction: scaled.refraction * config.refraction,
            dispersion: config.dispersion,
            restRefraction: scaled.refraction * CB_REST_BEND * config.refraction,
            cornerRadius: radius * CB_CAP * CB_SWELL,
          };
          const lens = pressedLens(sim.press.x, { w: CB_BOX * CB_CAP, h: CB_BOX * CB_CAP }, { w: CB_BOX * CB_CAP * CB_SWELL, h: CB_BOX * CB_CAP * CB_SWELL }, 0, o);
          lens.radius = radius * (lens.hy / (CB_BOX / 2));
          return { ...lens, x: CB_MARGIN.x + CB_BOX / 2, y: CB_MARGIN.top + CB_BOX / 2, stretchX: 1, stretchY: 1, shiftX: 0 };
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
      // Keep native checkbox fallback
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
      button.removeEventListener("pointerup", onUp);
      button.removeEventListener("pointerleave", onUp);
      button.removeEventListener("pointercancel", onUp);
      delete button.dataset.glassControlReady;
      button.style.removeProperty("--glass-surface");
      canvas.remove();
    },
  };
}
