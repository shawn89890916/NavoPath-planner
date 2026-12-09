import { attachGlassCheckbox } from "./attachCheckbox";
import type { ThemeSurfaceController } from "../extensions/themeSurface";
import { attachGlassSwitch, type GlassControlController } from "./attachControls";
import { attachGlassLayer, type GlassLayerController, type LiveLiquidGlassConfig } from "./attachLayer";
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

const BUTTON_SELECTOR = ".df-add-fab, .df-ai-fab, .df-mobile-quick-add-fab, .ui-button--primary, [data-glass-press]";
const LENS_SELECTOR = ".np-segmented, .df-view-switch-vertical, .df-segment, .df-widget-mode-switch";
const SWITCH_SELECTOR = "button.df-settings-toggle[role='switch']";
const CHECKBOX_SELECTOR = "button.df-task-block-check";
const TARGET_SELECTOR = [BUTTON_SELECTOR, LENS_SELECTOR, SWITCH_SELECTOR, CHECKBOX_SELECTOR].join(",");
const ROW_PRESS_SELECTOR = "button.ui-choice-item, button.df-settings-home-entry, .ui-narrow-menu > button, .ui-action-disclosure-panel > button";
const HOST_SELECTOR = "[data-glass-host], [data-glass-control-host]";

type GlassBinding = { kind: "press" | "lens" | "switch" | "checkbox" };

function classifyElement(el: HTMLElement): GlassBinding | null {
  if (el.closest("[data-glass-skip], .df-quick-composer") || el.matches(':disabled,[aria-disabled="true"]')) return null;
  if (el.parentElement?.closest(HOST_SELECTOR)) return null;
  if (el.matches(CHECKBOX_SELECTOR)) return { kind: "checkbox" };
  if (el.matches(SWITCH_SELECTOR)) return { kind: "switch" };
  if (el.matches(LENS_SELECTOR)) return { kind: "lens" };
  if (el.matches(BUTTON_SELECTOR)) return { kind: "press" };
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
    if (bound?.spec.kind === spec.kind) return;
    if (bound) unbindElement(el);

    let controller: MountedBinding["controller"] | null = null;
    if (spec.kind === "press") {
      controller = attachGlassLayer(el, "button-press", config);
    } else if (spec.kind === "lens") {
      controller = attachGlassLens(el, config);
    } else if (spec.kind === "switch" && el instanceof HTMLButtonElement) {
      controller = attachGlassSwitch(el, config);
    } else if (spec.kind === "checkbox" && el instanceof HTMLButtonElement) {
      controller = attachGlassCheckbox(el, config);
    }
    if (!controller) return;
    if (spec.kind === "switch") el.dataset.glassControlHost = "";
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

  // Large task/menu lists should not allocate a renderer for every idle row.
  // Attach a single existing press layer in capture, before the interaction reaches the button.
  let rowPress: GlassLayerController | null = null;
  let rowPressTimer = 0;
  const clearRowPress = () => {
    if (rowPressTimer) window.clearTimeout(rowPressTimer);
    rowPressTimer = 0;
    rowPress?.dispose();
    rowPress = null;
  };
  const startRowPress = (event: PointerEvent | KeyboardEvent) => {
    if (config.reducedMotion || window.matchMedia?.("(forced-colors: active)").matches) return;
    if (event.type === "pointerdown" && (event as PointerEvent).button !== 0) return;
    if (event.type === "keydown") {
      const key = event as KeyboardEvent;
      if (key.repeat || (key.key !== " " && key.key !== "Enter")) return;
    }
    const row = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(ROW_PRESS_SELECTOR) : null;
    if (!row || row.matches(":disabled,[aria-disabled='true']") || row.closest("[data-glass-skip], .df-quick-composer")) return;
    clearRowPress();
    if (row.closest(HOST_SELECTOR) || row.matches(BUTTON_SELECTOR)) return;
    rowPress = attachGlassLayer(row, "button-press", config);
    if (rowPress) rowPressTimer = window.setTimeout(clearRowPress, 2_000);
  };
  const finishRowPress = (event: Event) => {
    if (!rowPress) return;
    if (event.type === "keyup" && ![" ", "Enter"].includes((event as KeyboardEvent).key)) return;
    if (rowPressTimer) window.clearTimeout(rowPressTimer);
    rowPressTimer = window.setTimeout(clearRowPress, 480);
  };
  window.addEventListener("pointerdown", startRowPress, true);
  window.addEventListener("keydown", startRowPress, true);
  window.addEventListener("pointerup", finishRowPress, true);
  window.addEventListener("pointercancel", finishRowPress, true);
  window.addEventListener("keyup", finishRowPress, true);
  window.addEventListener("blur", clearRowPress);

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
    if (config.reducedMotion) clearRowPress(); else rowPress?.updateConfig(config);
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
      if (config.reducedMotion) clearRowPress(); else rowPress?.updateConfig(config);
      for (const { controller } of bindings.values()) {
        controller.updateConfig(config);
      }
    },
    dispose() {
      if (scanRaf) window.cancelAnimationFrame(scanRaf);
      if (invalidateRaf) window.cancelAnimationFrame(invalidateRaf);
      if (settleTimer) window.clearTimeout(settleTimer);
      window.removeEventListener("pointerdown", startRowPress, true);
      window.removeEventListener("keydown", startRowPress, true);
      window.removeEventListener("pointerup", finishRowPress, true);
      window.removeEventListener("pointercancel", finishRowPress, true);
      window.removeEventListener("keyup", finishRowPress, true);
      window.removeEventListener("blur", clearRowPress);
      clearRowPress();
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
