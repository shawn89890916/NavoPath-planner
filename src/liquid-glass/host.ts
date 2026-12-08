import type { ThemeSurfaceController } from "../extensions/themeSurface";
import { attachGlassSlider, attachGlassSwitch, type GlassControlController } from "./attachControls";
import { attachGlassLayer, type GlassLayerController, type GlassLayerPreset, type LiveLiquidGlassConfig } from "./attachLayer";
import { attachGlassLens, type GlassLensController } from "./attachLens";
import { setGlassTempo } from "./engine";
import { BASE_LIQUID_GLASS_CSS, GLASS_CSS } from "./styles";

type MountedBinding = {
  controller: GlassLayerController | GlassLensController | GlassControlController;
  spec: GlassBinding;
};

function numOption(options: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const n = Number(options[key]);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function boolOption(options: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = options[key];
  return typeof v === "boolean" ? v : fallback;
}

function isReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  const media = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pref = document.documentElement?.dataset?.motionPreference === "off";
  return Boolean(media || pref);
}

function buildConfig(options: Record<string, unknown>): LiveLiquidGlassConfig {
  const frostPreset = options.preset === "frost";
  return {
    refraction: numOption(options, "refraction", frostPreset ? 0.95 : 0.75, 0.4, 1.8),
    frost: numOption(options, "frost", 3, 0, 12),
    dispersion: numOption(options, "dispersion", frostPreset ? 0.11 : 0.05, 0, 0.4),
    saturation: numOption(options, "saturation", frostPreset ? 1.12 : 1, 0.8, 2),
    pull: boolOption(options, "pull", true),
    reducedMotion: isReducedMotion(),
  };
}

const FAB_SELECTOR = ".df-add-fab, .df-ai-fab, .df-mobile-quick-add-fab";
const CONFIRM_SELECTOR = ":is(.ui-modal, .df-dialog, .df-empty-state-actions) .ui-button--primary";
const CARD_SELECTOR = ".ui-popover, .ui-action-disclosure-panel, .df-brand-dock-menu, .df-mobile-more-menu, .df-mobile-dock";
const DIALOG_SELECTOR = ".ui-modal, .df-dialog";
const LENS_SELECTOR = ".df-view-switch-vertical, .df-segment, .df-widget-mode-switch";
const SWITCH_SELECTOR = "button.df-settings-toggle[role='switch']";
const SLIDER_SELECTOR = "input.df-settings-range[type='range']";
const DISABLED_SELECTOR = ':disabled, [aria-disabled="true"]';
const HOST_SELECTOR = "[data-glass-host], [data-glass-control-host]";

const TARGET_SELECTOR = [
  FAB_SELECTOR, CONFIRM_SELECTOR, CARD_SELECTOR, DIALOG_SELECTOR, ".df-toast",
  LENS_SELECTOR, SWITCH_SELECTOR, SLIDER_SELECTOR,
].join(",");

type GlassBinding =
  | { kind: "layer"; preset: GlassLayerPreset }
  | { kind: "lens" | "switch" | "slider" };

function classifyElement(el: HTMLElement): GlassBinding | null {
  if (el.closest("[data-glass-skip], .df-quick-composer") || el.matches(DISABLED_SELECTOR)) return null;
  if (el.parentElement?.closest(HOST_SELECTOR)) return null;

  if (el.matches(SWITCH_SELECTOR)) return { kind: "switch" };
  if (el.matches(SLIDER_SELECTOR)) return { kind: "slider" };
  if (el.matches(LENS_SELECTOR)) return { kind: "lens" };
  if (el.matches(DIALOG_SELECTOR)) return { kind: "layer", preset: "dialog" };
  if (el.matches(".df-toast")) return { kind: "layer", preset: "toast" };
  if (el.matches(CARD_SELECTOR)) return { kind: "layer", preset: "card" };
  if (el.matches(FAB_SELECTOR) || el.matches(CONFIRM_SELECTOR)) return { kind: "layer", preset: "button-tinted" };
  return null;
}

export function mountLiquidGlassHost(initialOptions: Record<string, unknown> = {}): ThemeSurfaceController {
  if (typeof document === "undefined") {
    return { updateOptions() {}, dispose() {} };
  }

  let currentOptions = { ...initialOptions };
  let config = buildConfig(currentOptions);
  setGlassTempo(boolOption(currentOptions, "quick-tempo", false) ? "quick" : "default");

  const coreStyle = document.createElement("style");
  coreStyle.dataset.navopathLiquidGlassStyles = "true";
  coreStyle.textContent = GLASS_CSS;

  const baseStyle = document.createElement("style");
  baseStyle.dataset.navopathLiquidGlassBase = "true";
  baseStyle.textContent = BASE_LIQUID_GLASS_CSS;
  document.head.append(coreStyle, baseStyle);

  const bindings = new Map<HTMLElement, MountedBinding>();

  const unbindElement = (el: HTMLElement) => {
    const binding = bindings.get(el);
    if (!binding) return;
    binding.controller.dispose();
    delete el.dataset.glassControlHost;
    bindings.delete(el);
  };

  const reconcileElement = (el: HTMLElement) => {
    const spec = classifyElement(el);
    const bound = bindings.get(el);
    if (!spec) {
      unbindElement(el);
      return;
    }
    if (bound?.spec.kind === spec.kind && (spec.kind !== "layer" || (bound.spec.kind === "layer" && bound.spec.preset === spec.preset))) return;
    if (bound) unbindElement(el);

    let controller: MountedBinding["controller"] | null = null;
    if (spec.kind === "layer") {
      controller = attachGlassLayer(el, spec.preset, config);
    } else if (spec.kind === "lens") {
      controller = attachGlassLens(el, config);
    } else if (spec.kind === "switch" && el instanceof HTMLButtonElement) {
      controller = attachGlassSwitch(el, config);
    } else if (spec.kind === "slider" && el instanceof HTMLInputElement) {
      controller = attachGlassSlider(el, config);
    }
    if (!controller) return;
    if (spec.kind === "switch" || spec.kind === "slider") el.dataset.glassControlHost = "";
    bindings.set(el, { controller, spec });
  };

  const scanSubtree = (root: ParentNode) => {
    if (root instanceof HTMLElement && (bindings.has(root) || root.matches(TARGET_SELECTOR))) {
      reconcileElement(root);
    }
    for (const el of root.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
      reconcileElement(el);
    }
    for (const el of bindings.keys()) {
      if (root.contains(el) && !el.matches(TARGET_SELECTOR)) unbindElement(el);
    }
  };

  scanSubtree(document.body);

  let scanRaf = 0;
  const queuedRoots = new Set<HTMLElement>();
  const flushScan = () => {
    scanRaf = 0;
    for (const el of bindings.keys()) {
      if (!el.isConnected) unbindElement(el);
    }
    for (const root of queuedRoots) {
      if (root.isConnected) scanSubtree(root);
    }
    queuedRoots.clear();
  };

  const domObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes" && mutation.target instanceof HTMLElement) {
        queuedRoots.add(mutation.target);
      }
      for (const removed of mutation.removedNodes) {
        if (!(removed instanceof HTMLElement) || removed.hasAttribute("data-glass-canvas")) continue;
        for (const el of bindings.keys()) {
          if (removed.contains(el)) unbindElement(el);
        }
      }
      for (const added of mutation.addedNodes) {
        if (added instanceof HTMLElement && !added.hasAttribute("data-glass-canvas")) {
          queuedRoots.add(added);
        }
      }
    }
    if (queuedRoots.size && !scanRaf) scanRaf = window.requestAnimationFrame(flushScan);
  });
  domObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-disabled", "disabled", "role", "type", "data-glass-skip"],
  });

  let invalidateRaf = 0;
  let settleTimer = 0;
  const runInvalidate = () => {
    config = buildConfig(currentOptions);
    for (const { controller } of bindings.values()) {
      controller.updateConfig(config);
    }
  };
  const invalidateAll = () => {
    if (!invalidateRaf) {
      invalidateRaf = window.requestAnimationFrame(() => {
        invalidateRaf = 0;
        runInvalidate();
      });
    }
    if (settleTimer) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      runInvalidate();
    }, 220);
  };

  const themeObserver = new MutationObserver(invalidateAll);
  if (document.body) {
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ["data-navopath-base-theme"] });
  }
  if (document.documentElement) {
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-motion-preference"] });
  }
  const appEl = document.querySelector(".df-app");
  if (appEl) {
    themeObserver.observe(appEl, { attributes: true, attributeFilter: ["class"] });
  }
  if (document.head) {
    themeObserver.observe(document.head, { childList: true });
  }

  const reducedMedia = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  reducedMedia?.addEventListener?.("change", invalidateAll);

  return {
    updateOptions(nextOptions: Record<string, unknown>) {
      currentOptions = { ...nextOptions };
      setGlassTempo(boolOption(currentOptions, "quick-tempo", false) ? "quick" : "default");
      config = buildConfig(currentOptions);
      for (const { controller } of bindings.values()) {
        controller.updateConfig(config);
      }
    },
    dispose() {
      if (scanRaf) window.cancelAnimationFrame(scanRaf);
      if (invalidateRaf) window.cancelAnimationFrame(invalidateRaf);
      if (settleTimer) window.clearTimeout(settleTimer);
      domObserver.disconnect();
      themeObserver.disconnect();
      reducedMedia?.removeEventListener?.("change", invalidateAll);
      queuedRoots.clear();
      for (const el of bindings.keys()) unbindElement(el);
      setGlassTempo("default");
      coreStyle.remove();
      baseStyle.remove();
    },
  };
}
