import { drawAround, drawDom } from "./dom-snapshot";
import {
  DESIGN_HEIGHT,
  PULL,
  SPRINGS,
  clamp,
  cohesionSoftness,
  getGlassEngine,
  lerp,
  mixRgb,
  rgbCss,
  stepSpring,
  surfaceColorOf,
  type GlassView,
  type Rgb,
  type Spring,
} from "./engine";

export type GlassMaterial = "clear" | "tinted";

export type GlassOptics = {
  tintColor?: string;
  borderColor?: string;
  borderAlpha?: number;
  borderWidth?: number;
  outlineColor?: string;
  outlineAlpha?: number;
  outlineWidth?: number;
  frostMix?: number;
  frostEdge?: number;
  saturation?: number;
  clearBlur?: number;
  clearBlurEdge?: number;
  refraction?: number;
  bendMode?: "edge" | "radial" | "bezel";
  bendDepth?: number;
  bendCurve?: number;
  dispersion?: number;
  magnify?: number;
  zoom?: number;
  rimShine?: number;
  light?: number;
  rim?: number;
  rimWidth?: number;
  bevel?: number;
  fresnel?: number;
  inner?: number;
  reflection?: number;
  caustic?: number;
  mirror?: number;
  cursorLight?: boolean;
  shadow?: number;
  shadowSoftness?: number;
  shadowOffset?: number;
  shadowFlush?: boolean;
  dark?: {
    tintColor?: string;
    tint?: number;
    borderColor?: string;
    borderAlpha?: number;
    outlineColor?: string;
    outlineAlpha?: number;
  };
};

export type GlassLayerPreset = "button-press" | "button-tinted" | "card" | "dialog" | "toast";

export type LiveLiquidGlassConfig = {
  refraction: number;
  frost: number;
  dispersion: number;
  saturation: number;
  pull: boolean;
  reducedMotion: boolean;
};

/** Exact GlassCard optics from `glass-card.tsx` */
const CARD_OPTICS: GlassOptics = {
  bendMode: "radial",
  borderColor: "#756b60",
  borderAlpha: 0.26,
  borderWidth: 0.95,
  outlineColor: "#000000",
  outlineAlpha: 0,
  outlineWidth: 0.1,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  cursorLight: false,
  shadow: 0.75,
  shadowFlush: true,
  dark: {
    tint: 0.83,
    borderColor: "#ad9f90",
    borderAlpha: 0.42,
    outlineColor: "#000000",
    outlineAlpha: 0.17,
  },
};

const HOVER_GROW = 0.06;
const HOVER_SCALE = 1.018;
const PRESS_SCALE = 1.09;
const MAX_GROW_PX = 8;

const PRESET_CONFIG: Record<
  GlassLayerPreset,
  { material: GlassMaterial; tint: number; blur: number; swell: boolean; pull: boolean; live: boolean; shadow: boolean }
> = {
  "button-press": { material: "clear", tint: 0.32, blur: 0, swell: true, pull: false, live: false, shadow: false },
  "button-tinted": { material: "tinted", tint: 0.6, blur: 0, swell: true, pull: true, live: false, shadow: true },
  card: { material: "clear", tint: 0.85, blur: 3, swell: false, pull: false, live: false, shadow: false },
  dialog: { material: "clear", tint: 0.86, blur: 7, swell: false, pull: false, live: false, shadow: false },
  toast: { material: "clear", tint: 0.82, blur: 4, swell: false, pull: false, live: true, shadow: false },
};

const SETTLE = { gap: 45, after: 140 };
let settling: number | null = null;
const settleQueue: Array<() => void> = [];

function whenSettled(hold: (timer: number) => void, take: () => void) {
  const flush = () => {
    settling = null;
    const next = settleQueue.shift();
    if (next) next();
  };
  const run = () => {
    if (settling !== null) {
      settleQueue.push(run);
      return;
    }
    settling = window.setTimeout(flush, SETTLE.gap);
    take();
  };
  hold(window.setTimeout(run, SETTLE.after));
}

function resolveRadii(host: HTMLElement, w: number, h: number): { corner: number | null; corners: [number, number, number, number] | null } {
  const st = getComputedStyle(host);
  const parse = (raw: string) => {
    if (raw.endsWith("%")) return (Math.min(w, h) * parseFloat(raw)) / 100;
    return parseFloat(raw) || 0;
  };
  const tl = parse(st.borderTopLeftRadius);
  const tr = parse(st.borderTopRightRadius);
  const br = parse(st.borderBottomRightRadius);
  const bl = parse(st.borderBottomLeftRadius);
  const max = Math.min(w, h) / 2;
  if (tl >= max - 0.5 && tr >= max - 0.5 && br >= max - 0.5 && bl >= max - 0.5) {
    return { corner: null, corners: null };
  }
  if (Math.abs(tl - tr) < 0.5 && Math.abs(tl - br) < 0.5 && Math.abs(tl - bl) < 0.5) {
    return { corner: Math.min(tl, max), corners: null };
  }
  return { corner: Math.min(tl, max), corners: [Math.min(tl, max), Math.min(tr, max), Math.min(br, max), Math.min(bl, max)] };
}

export interface GlassLayerController {
  updateConfig(config: LiveLiquidGlassConfig): void;
  invalidate(): void;
  dispose(): void;
}

export function attachGlassLayer(
  host: HTMLElement,
  preset: GlassLayerPreset,
  initialConfig: LiveLiquidGlassConfig,
  options: { startPressed?: boolean } = {},
): GlassLayerController | null {
  if (host instanceof HTMLInputElement || host instanceof HTMLSelectElement || host instanceof HTMLTextAreaElement) {
    return null;
  }
  const engine = getGlassEngine();
  if (!engine) return null;

  const spec = PRESET_CONFIG[preset];
  const pressOnly = preset === "button-press";
  const clear = spec.material === "clear";
  const canvas = document.createElement("canvas");
  canvas.dataset.glassCanvas = "true";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;z-index:-1;max-width:none;pointer-events:none;width:0;height:0;left:0;top:0;";

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let config = initialConfig;
  let w = 0;
  let h = 0;
  let corner: number | null = null;
  let corners: [number, number, number, number] | null = null;
  let surface: Rgb = [1, 1, 1];
  let color: [Rgb, Rgb] = [[1, 1, 1], [1, 1, 1]];
  let border: [Rgb, Rgb] | null = null;
  let borderAlpha = 1;
  let outline: { color: Rgb; alpha: number } | null = null;
  let darkGlass = false;
  let colorT = 1;
  let unpaintable = false;
  let sampled = false;
  let pressed = Boolean(options.startPressed);
  let pressUntil = 0, releaseTimer = 0;
  let hovered = false;
  let ready = false;
  let unstretched = "";
  let unstretchedAt = "";

  const press: Spring = { x: 0, v: 0 };
  const growX: Spring = { x: 0, v: 0 };
  const growY: Spring = { x: 0, v: 0 };
  const scale: Spring = { x: 1, v: 0 };

  const page = {
    canvas: document.createElement("canvas"),
    ctx: null as CanvasRenderingContext2D | null,
    key: "",
    at: 0,
    stale: true,
    fill: "",
    size: "",
    lx: 0,
    ly: 0,
    sx: 0,
    sy: 0,
    pinned: [] as Element[],
    painted: [] as Element[],
    pins: [] as { left: number; top: number; right: number; bottom: number }[],
    rigid: false,
    read: "",
    scrolled: false,
    timer: 0,
    near: undefined as Element[] | undefined,
  };

  const isCardLike = preset === "card" || preset === "dialog" || preset === "toast";

  const resolvedOptics = (): GlassOptics => {
    if (isCardLike) {
      return {
        ...CARD_OPTICS,
        refraction: config.refraction,
        saturation: Math.max(0.8, config.saturation * 1.1),
      };
    }
    return {
      refraction: config.refraction,
      dispersion: config.dispersion,
      saturation: config.saturation,
    };
  };

  const effectiveBlur = () => {
    if (preset === "dialog") return Math.max(5, config.frost * 1.8);
    if (preset === "card" || preset === "toast") return config.frost;
    return 0;
  };

  const isDisabled = () =>
    host.matches(":disabled, [disabled], [aria-disabled='true'], [data-disabled='true']");

  host.dataset.glassHost = "";
  host.appendChild(canvas);

  const dirty = () => {
    view.dirty = true;
    engine.wake();
  };

  const invalidateBackdrop = () => {
    sampled = false;
    page.stale = true;
    view.dirty = true;
    view.repaint = true;
    engine.wake();
  };

  const maxScale = () => 1 + (2 * MAX_GROW_PX) / Math.max(w, 1);

  const view: GlassView = {
    canvas,
    ctx,
    dirty: true,
    visible: false,
    button: spec.swell,
    pull: spec.pull && spec.swell && config.pull,
    grow: 1,
    step: (dt, still) => {
      if (pressOnly && !pressed && !view.held && Math.abs(press.x) < .001 && Math.abs(press.v) < .001 && ready) {
        ready = false;
        delete host.dataset.glassReady;
        view.dirty = true;
      }
      const reduced = still || config.reducedMotion;
      if (reduced) {
        press.x = growX.x = growY.x = press.v = growX.v = growY.v = 0;
        scale.x = 1;
        view.grow = 1;
        if (colorT !== 1) view.dirty = true;
        colorT = 1;
        return false;
      }
      const hov = hovered ? 1 : 0;
      const down = pressed || (spec.swell && view.held === true);
      const target = down ? Math.min(PRESS_SCALE, maxScale()) : hov ? Math.min(HOVER_SCALE, maxScale()) : 1;
      const a = stepSpring(press, down ? 1 : 0, SPRINGS.press, dt);
      const b = stepSpring(growX, hov, SPRINGS.hoverX, dt);
      const c = stepSpring(growY, hov, SPRINGS.hoverY, dt);
      const d = stepSpring(scale, target, SPRINGS.press, dt);
      view.grow = scale.x;
      const fading = 1 - colorT > 0.004;
      colorT = fading ? clamp(colorT + dt * 10) : 1;
      if (fading) view.dirty = true;
      return a || b || c || d || fading;
    },
    lens: (refresh: boolean) => {
      if (!host.isConnected) return null;
      if (pressOnly && (config.reducedMotion || (!pressed && !view.held && Math.abs(press.x) < .001 && Math.abs(press.v) < .001))) {
        ready = false;
        delete host.dataset.glassReady;
        return null;
      }
      if (refresh || !sampled) {
        w = host.offsetWidth;
        h = host.offsetHeight;
        if (w < 2 || h < 2) return null;
        const resolved = resolveRadii(host, w, h);
        corner = resolved.corner;
        corners = resolved.corners;
        const s = engine.resolveColor(surfaceColorOf(host.parentElement));
        surface = [s[0], s[1], s[2]];
        const o = resolvedOptics();
        if (clear) {
          const luminance = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2];
          const isDarkTheme = Boolean(
            host.closest(".theme-dark, [data-theme='dark']") ||
              document.documentElement?.dataset?.theme === "dark" ||
              document.body?.dataset?.navopathBaseTheme === "dark",
          );
          const lightSurface = !isDarkTheme && luminance > 0.5;
          const custom =
            o.tintColor ||
            getComputedStyle(host).getPropertyValue("--glass-tint").trim() ||
            (lightSurface ? "" : o.dark?.tintColor ?? "");
          const t = custom ? engine.resolveColor(custom) : null;
          const themeTint = engine.resolveColor(getComputedStyle(host).getPropertyValue("--surface-raised").trim() ||
            (lightSurface ? "#f8f7f3" : "#191919"));
          const tc: Rgb = t ? [t[0], t[1], t[2]] : [themeTint[0], themeTint[1], themeTint[2]];
          const tone = 0.2126 * tc[0] + 0.7152 * tc[1] + 0.0722 * tc[2] > 0.5 ? "light" : "dark";
          if (host.dataset.glassTone !== tone) host.dataset.glassTone = tone;
          darkGlass = tone === "dark";
          color = [tc, tc];
          const line = darkGlass ? { ...o, ...o.dark } : o;
          const bc = line.borderColor && (line.borderAlpha ?? 0) > 0 ? engine.resolveColor(line.borderColor) : null;
          border = bc ? [[bc[0], bc[1], bc[2]], [bc[0], bc[1], bc[2]]] : null;
          borderAlpha = bc ? clamp((line.borderAlpha ?? 0) * bc[3]) : 1;
          const oc = (line.outlineAlpha ?? 0) > 0 ? engine.resolveColor(line.outlineColor || "#000000") : null;
          outline = oc ? { color: [oc[0], oc[1], oc[2]], alpha: clamp((line.outlineAlpha ?? 0) * oc[3]) } : null;
          colorT = 1;
          unpaintable = false;
          sampled = true;
        } else {
          const had = "glassReady" in host.dataset;
          const transition = host.style.transition;
          host.style.transition = "none";
          if (had) delete host.dataset.glassReady;
          const st = getComputedStyle(host);
          const fill = engine.resolveColor(st.backgroundColor);
          const bw = st.borderTopStyle === "solid" ? parseFloat(st.borderTopWidth) || 0 : 0;
          const bc = engine.resolveColor(st.borderTopColor);
          const cannot = st.backgroundImage !== "none" || (st.borderTopStyle !== "solid" && st.borderTopStyle !== "none");
          if (had) {
            host.dataset.glassReady = "";
            void getComputedStyle(host).backgroundColor;
          }
          host.style.transition = transition;
          const next = mixRgb(surface, [fill[0], fill[1], fill[2]], fill[3]);
          const nextBorder: Rgb | null = bw > 0 && bc[3] > 0.02 ? mixRgb(next, [bc[0], bc[1], bc[2]], bc[3]) : null;
          unpaintable = cannot || (fill[3] < 0.02 && !nextBorder);
          const now = sampled ? mixRgb(color[0], color[1], colorT) : next;
          const nowBorder = sampled && border ? mixRgb(border[0], border[1], colorT) : nextBorder ?? next;
          const changed = sampled && (now.some((v, i) => Math.abs(v - next[i]) > 0.004) || !!border !== !!nextBorder);
          color = [now, next];
          border = nextBorder ? [nowBorder, nextBorder] : null;
          colorT = changed ? 0 : 1;
          sampled = true;
          if (changed) engine.wake();
        }
      }
      if (w < 2 || h < 2) return null;
      if (unpaintable) {
        if (ready) {
          ready = false;
          delete host.dataset.glassReady;
        }
        return null;
      }

      const o = resolvedOptics();
      const tint = spec.tint;
      const blur = effectiveBlur();
      const p = clamp(press.x, -0.12, 1.15);
      const s = Math.max(0.5, scale.x);
      const k = lerp(1, Math.min(PRESS_SCALE, maxScale()), p) / s;
      const grow = (h * HOVER_GROW) / s;
      const sh = Math.max(1, h);
      const hy = (h / 2) * k + grow * growY.x;
      const px = view.pulled?.sx ?? 1;
      const py = view.pulled?.sy ?? 1;
      const most = px === 1 && py === 1 ? 0 : Math.max(w, h) <= PULL.smallUntil ? PULL.smallStretchMax : PULL.stretchMax;
      const melt = spec.swell ? Math.ceil(cohesionSoftness(h) / 4) + 3 : 0;
      const cast = (o.shadow ?? 1) > 0;
      const softly = (spec.swell ? 34 : 34 * 0.6) * Math.max(0.05, o.shadowSoftness ?? 1) * 1.5;
      const below = ((spec.swell ? 22 : 22 * 0.5) * Math.max(0, o.shadowOffset ?? 1) * 1.6 + softly) / DESIGN_HEIGHT;
      const padX = Math.max(8, Math.ceil(((w / 2) * k + grow * growX.x) * (1 + most) - w / 2 + 2), melt);
      const above = Math.max(10, Math.ceil(hy * (1 + most) - h / 2 + 2), melt);
      const padBottom = !cast ? above : Math.round(sh * Math.max(0.8, below + 0.08) + 4);

      const origin = `${padX + w / 2}px ${above + h / 2}px`;
      const undo = px === 1 && py === 1 ? "" : `${(1 / px).toFixed(6)} ${(1 / py).toFixed(6)}`;
      if (undo !== unstretched || (undo && origin !== unstretchedAt)) {
        canvas.style.transformOrigin = unstretchedAt = origin;
        canvas.style.scale = unstretched = undo;
      }

      const rect = host.getBoundingClientRect();
      const pc = clamp(press.x);
      const unit = sh / DESIGN_HEIGHT;
      const bevel = lerp(DESIGN_HEIGHT * 0.42, 62, pc);
      const radius = corner === null ? 999 : corner * (hy / (h / 2));
      const each = corners ? (corners.map((r) => r * (hy / (h / 2))) as [number, number, number, number]) : undefined;
      const strength = Math.max(clamp(o.light ?? 1, 0, 3), 1e-4);

      return {
        left: -padX - host.clientLeft,
        top: -above - host.clientTop,
        width: w + 2 * padX,
        height: h + above + padBottom,
        unit,
        cx: padX + w / 2,
        cy: above + h / 2,
        hx: ((w / 2) * k + grow * growX.x) * px,
        hy: hy * py,
        radius,
        corners: each,
        bodyX: 0,
        bevel: (corner === null ? bevel : Math.min(bevel, (radius / unit) * 1.2)) * Math.max(0.05, o.bevel ?? 1),
        band: corner === null ? undefined : bevel * 0.35 * Math.max(0.05, o.bendDepth ?? 1),
        shadow: (0.12 * lerp(0.55, 1, pc) * Math.max(0, o.shadow ?? 1)) / strength,
        shadowSoftness: 34 * lerp(0.6, 1, pc) * Math.max(0.05, o.shadowSoftness ?? 1),
        shadowOffset: 22 * lerp(0.5, 1, pc) * Math.max(0, o.shadowOffset ?? 1),
        shadowFlush: o.shadowFlush,
        strength,
        tune: {
          rim: o.rim,
          rimWidth: o.rimWidth,
          fresnel: o.fresnel,
          inner: o.inner,
          reflection: o.reflection,
          caustic: o.caustic,
          mirror: o.mirror,
          bendCurve: o.bendCurve,
          bendDepth: o.bendDepth,
          saturation: o.saturation,
          frostEdge: o.frostEdge,
        },
        color: mixRgb(color[0], color[1], colorT),
        border: border ? mixRgb(border[0], border[1], colorT) : undefined,
        borderAlpha: clear ? borderAlpha : undefined,
        borderWidth: clear ? o.borderWidth : undefined,
        outline: clear && outline ? { ...outline, width: Math.max(0, o.outlineWidth ?? 1) } : undefined,
        surface,
        edgeClear: 0.2,
        cursorLight: o.cursorLight ?? true,
        pointerLight: true,
        reflection: !clear
          ? undefined
          : {
              height: sh,
              live: spec.live,
              paint: (around, reach) => {
                const r = host.getBoundingClientRect();
                const box = {
                  left: r.left + (r.width - w) / 2 - padX,
                  top: r.top + (r.height - h) / 2 - above,
                  width: w + 2 * padX,
                  height: h + above + padBottom,
                };
                drawAround(around, document.body, box, reach, {
                  skip: (el) => el === host || el.hasAttribute("data-glass-skip") || el.hasAttribute("data-glass-canvas"),
                  onStale: dirty,
                });
              },
            },
        refraction: clear
          ? {
              paint: (back) => {
                back.translate(padX, above);
                const fill = rgbCss(surface);
                const recoloured = fill !== page.fill;
                page.fill = fill;
                back.fillStyle = fill;
                back.fillRect(-padX, -above, w + 2 * padX, h + above + padBottom);
                const r = host.getBoundingClientRect();
                const lx = r.left + (r.width - w) / 2;
                const ly = r.top + (r.height - h) / 2;
                const target = back.canvas;
                const key = `${target.width}:${target.height}:${Math.round(lx * 2)}:${Math.round(ly * 2)}:${Math.round(scrollX)}:${Math.round(scrollY)}`;
                const now = performance.now();
                if (!page.ctx) page.ctx = page.canvas.getContext("2d");
                const region = { left: lx - padX, top: ly - above, right: lx + w + padX, bottom: ly + h + padBottom };
                const dx = lx - page.lx + scrollX - page.sx;
                const dy = ly - page.ly + scrollY - page.sy;
                const touching = page.pinned.filter((el) => {
                  const b = el.getBoundingClientRect();
                  return b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom;
                });
                const still =
                  scrollX === page.sx && scrollY === page.sy
                    ? touching.every((el) => page.painted.includes(el))
                    : page.rigid && !touching.length && !page.pins.some((b) => b.right > dx - padX && b.left < dx + w + padX && b.bottom > dy - above && b.top < dy + h + padBottom);
                const rides = !spec.live && still && page.size === `${target.width}:${target.height}` && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05;
                const byScroll = page.scrolled;
                page.scrolled = false;
                if (page.near !== view.near) {
                  page.near = view.near;
                  page.stale = true;
                }
                const aged = now - page.at > (spec.live ? 12 : 120);
                const carried = rides && byScroll;
                const moved = key !== page.key;
                const again = !!page.ctx && (page.stale || (moved && !rides) || (aged && !carried) || recoloured);
                clearTimeout(page.timer);
                page.timer = 0;
                if (page.ctx && again) {
                  page.stale = false;
                  page.key = key;
                  page.at = now;
                  page.size = `${target.width}:${target.height}`;
                  page.lx = lx;
                  page.ly = ly;
                  page.sx = scrollX;
                  page.sy = scrollY;
                  const at = back.getTransform();
                  if (page.canvas.width !== target.width || page.canvas.height !== target.height) {
                    page.canvas.width = target.width;
                    page.canvas.height = target.height;
                  }
                  const pc2 = page.ctx;
                  pc2.setTransform(1, 0, 0, 1, 0, 0);
                  pc2.clearRect(0, 0, page.canvas.width, page.canvas.height);
                  pc2.setTransform(at.a, at.b, at.c, at.d, at.e, at.f);
                  const found = { pinned: [] as Element[], touched: false, loose: false };
                  drawDom(pc2, document.body, {
                    origin: { left: lx, top: ly },
                    region,
                    pinnedIn: region,
                    skip: (el) => el === host || el.hasAttribute("data-glass-skip") || el.hasAttribute("data-glass-canvas") || !!view.near?.includes(el),
                    onStale: () => {
                      page.stale = true;
                      view.dirty = true;
                      engine.wake();
                    },
                    found,
                  });
                  page.pinned = found.pinned;
                  page.rigid = !found.loose;
                  page.painted = [];
                  page.pins = [];
                  for (const el of found.touched ? found.pinned : []) {
                    const b = el.getBoundingClientRect();
                    if (!(b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom)) continue;
                    page.painted.push(el);
                    page.pins.push({ left: b.left - lx, top: b.top - ly, right: b.right - lx, bottom: b.bottom - ly });
                  }
                }
                back.save();
                back.setTransform(1, 0, 0, 1, 0, 0);
                back.drawImage(page.canvas, 0, 0);
                back.restore();
                if (carried && aged && !again) {
                  whenSettled(
                    (timer) => (page.timer = timer),
                    () => {
                      page.stale = true;
                      view.repaint = true;
                      engine.wake();
                    },
                  );
                }
                const read = `${target.width}:${target.height}:${Math.round(lx)}:${Math.round(ly)}`;
                const shifted = read !== page.read;
                page.read = read;
                return again || recoloured || shifted;
              },
              refract: lerp(44, 37, pc) * Math.max(0, o.refraction ?? 1),
              magnify: Math.max(0, o.magnify ?? 0),
              dispersion: Math.max(0, o.dispersion ?? 0.12),
              blurCenter: Math.max(0, o.clearBlur ?? 0.35),
              blurEdge: Math.max(0, o.clearBlurEdge ?? 2.2),
              frost: clamp(darkGlass ? o.dark?.tint ?? tint : tint),
              blur,
              blurMix: o.frostMix,
              radial: o.bendMode === "radial" ? 0.065 * Math.max(0, o.refraction ?? 1) : undefined,
            }
          : undefined,
        screenX: rect.left + rect.width / 2,
        screenY: rect.top + rect.height / 2,
      };
    },
    drawn: () => {
      if (ready) return;
      ready = true;
      host.dataset.glassReady = "";
    },
    lost: () => {
      ready = false;
      delete host.dataset.glassReady;
    },
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !spec.swell || isDisabled()) return;
    pressed = true;
    if (pressOnly) {
      clearTimeout(releaseTimer);
      pressUntil = performance.now() + 125;
      invalidateBackdrop();
    }
    else engine.wake();
  };
  const onUp = (event?: Event) => {
    clearTimeout(releaseTimer);
    const rest = () => { pressed = false; engine.wake(); };
    if (!pressed) return;
    if (pressOnly && event?.type !== "pointercancel" && event?.type !== "blur" && performance.now() < pressUntil) {
      releaseTimer = window.setTimeout(rest, pressUntil - performance.now());
    } else rest();
  };
  const onEnter = (e: PointerEvent) => {
    if (pressOnly || !spec.swell || e.pointerType !== "mouse" || isDisabled()) return;
    hovered = true;
    dirty();
  };
  const onLeave = () => {
    pressed = false;
    hovered = false;
    dirty();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!pressOnly || e.repeat || isDisabled() || (e.key !== " " && e.key !== "Enter")) return;
    pressed = true;
    clearTimeout(releaseTimer);
    pressUntil = performance.now() + 125;
    invalidateBackdrop();
  };
  const onKeyUp = (e: KeyboardEvent) => { if (e.key === " " || e.key === "Enter") onUp(); };
  if (pressOnly) {
    host.addEventListener("keydown", onKeyDown);
    host.addEventListener("keyup", onKeyUp);
    host.addEventListener("blur", onUp);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointerup", onUp);
  host.addEventListener("pointercancel", onUp);
  host.addEventListener("pointerenter", onEnter);
  host.addEventListener("pointerleave", onLeave);

  const io = new IntersectionObserver(
    ([entry]) => {
      view.visible = entry.isIntersecting;
      dirty();
    },
    { rootMargin: "120px" },
  );
  io.observe(host);

  const ro = new ResizeObserver(dirty);
  ro.observe(host);

  const mo = new MutationObserver(dirty);
  mo.observe(host, {
    childList: false,
    attributes: true,
    attributeFilter: ["class", "disabled", "aria-pressed", "aria-checked", "aria-selected", "aria-expanded", "data-state"],
  });

  const onScroll = (e: Event) => {
    const box = e.target instanceof Element ? e.target : null;
    if (!box) page.scrolled = true;
    else if (box.contains(host)) page.stale = true;
    else {
      const a = box.getBoundingClientRect();
      const b = canvas.getBoundingClientRect();
      if (!(a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)) return;
    }
    view.repaint = true;
    engine.wake();
  };
  if (clear) window.addEventListener("scroll", onScroll, { passive: true, capture: true });

  engine.add(view);

  return {
    updateConfig(next: LiveLiquidGlassConfig) {
      config = next;
      view.pull = spec.pull && spec.swell && config.pull;
      invalidateBackdrop();
    },
    invalidate: invalidateBackdrop,
    dispose() {
      engine.remove(view);
      clearTimeout(page.timer);
      clearTimeout(releaseTimer);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      io.disconnect();
      ro.disconnect();
      mo.disconnect();
      if (clear) window.removeEventListener("scroll", onScroll, { capture: true });
      if (pressOnly) {
        host.removeEventListener("keydown", onKeyDown);
        host.removeEventListener("keyup", onKeyUp);
        host.removeEventListener("blur", onUp);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      }
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onUp);
      host.removeEventListener("pointerenter", onEnter);
      host.removeEventListener("pointerleave", onLeave);
      delete host.dataset.glassHost;
      delete host.dataset.glassReady;
      delete host.dataset.glassTone;
      canvas.remove();
    },
  };
}
