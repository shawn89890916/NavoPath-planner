import type { ThemeSurfaceController } from "../extensions/themeSurface";
import { attachGlassCheckbox, attachGlassSlider, attachGlassSwitch, type GlassControlController } from "./attachControls";
import { attachGlassLayer, type GlassLayerController, type GlassLayerPreset, type LiveLiquidGlassConfig } from "./attachLayer";
import { attachGlassLens, type GlassLensController } from "./attachLens";
import { setGlassTempo } from "./engine";
import { BASE_LIQUID_GLASS_CSS, GLASS_CSS } from "./styles";

type MountedBinding = {
  kind: "layer" | "lens" | "switch" | "slider" | "checkbox";
  controller: GlassLayerController | GlassLensController | GlassControlController;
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
  return {
    refraction: numOption(options, "refraction", 1, 0.4, 1.8),
    frost: numOption(options, "frost", 3, 0, 12),
    dispersion: numOption(options, "dispersion", 0.14, 0, 0.4),
    saturation: numOption(options, "saturation", 1.35, 0.8, 2),
    pull: boolOption(options, "pull", true),
    reducedMotion: isReducedMotion(),
  };
}

function classifyElement(el: Element): { kind: MountedBinding["kind"]; preset?: GlassLayerPreset } | null {
  if (!(el instanceof HTMLElement)) return null;
  if (el.hasAttribute("data-glass-canvas") || el.closest("[data-glass-skip]")) return null;

  // Nested menu items inside GlassCard popovers must NOT receive individual glass layers (layout.md).
  if (
    el.matches(".ui-action-disclosure-panel > .ui-button, .df-mobile-menu-item, .ui-button--text, .ui-selection-indicator")
  ) {
    return null;
  }

  if (el.matches(".df-settings-toggle[role='switch']") && el instanceof HTMLButtonElement) {
    return { kind: "switch" };
  }
  if (el.matches(".df-settings-range") && el instanceof HTMLInputElement) {
    return { kind: "slider" };
  }
  if (el.matches(".df-task-block-check") && el instanceof HTMLButtonElement) {
    return { kind: "checkbox" };
  }
  if (el.matches(".df-view-switch-vertical, .df-segment, .df-widget-mode-switch")) {
    return { kind: "lens" };
  }
  if (el.matches(".ui-modal, .df-dialog")) {
    return { kind: "layer", preset: "dialog" };
  }
  if (el.matches(".df-toast")) {
    return { kind: "layer", preset: "toast" };
  }
  if (el.matches(".ui-popover, .ui-action-disclosure-panel, .df-brand-dock-menu, .df-mobile-more-menu, .df-mobile-dock")) {
    return { kind: "layer", preset: "card" };
  }
  if (el.matches(".df-extension-search, .df-settings-color-field, .df-quick-composer")) {
    return { kind: "layer", preset: "input" };
  }
  if (el.matches(".ui-button--primary, .ui-button--danger, .df-add-fab, .df-ai-fab, .df-mobile-quick-add-fab, .df-quick-add-submit")) {
    return { kind: "layer", preset: "button-tinted" };
  }
  if (el.matches(".ui-icon-button, .df-user-avatar, .df-extension-header-launcher, .df-brand-ai-button")) {
    return { kind: "layer", preset: "icon-clear" };
  }
  if (el.matches(".ui-button--secondary, .ui-button--ghost, .df-quick-project-trigger")) {
    return { kind: "layer", preset: "button-clear" };
  }
  return null;
}

const TARGET_SELECTOR = [
  ".ui-button",
  ".ui-icon-button",
  ".df-user-avatar",
  ".df-extension-header-launcher",
  ".df-brand-ai-button",
  ".df-add-fab",
  ".df-ai-fab",
  ".df-mobile-quick-add-fab",
  ".df-quick-add-submit",
  ".df-quick-project-trigger",
  ".ui-popover",
  ".ui-action-disclosure-panel",
  ".df-brand-dock-menu",
  ".df-mobile-more-menu",
  ".df-mobile-dock",
  ".df-toast",
  ".ui-modal",
  ".df-dialog",
  ".df-extension-search",
  ".df-settings-color-field",
  ".df-quick-composer",
  ".df-view-switch-vertical",
  ".df-segment",
  ".df-widget-mode-switch",
  ".df-settings-toggle[role='switch']",
  ".df-settings-range",
  ".df-task-block-check",
].join(",");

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

  const bindElement = (el: HTMLElement) => {
    if (bindings.has(el)) return;
    const spec = classifyElement(el);
    if (!spec) return;
    let controller: MountedBinding["controller"] | null = null;
    if (spec.kind === "layer" && spec.preset) {
      controller = attachGlassLayer(el, spec.preset, config);
    } else if (spec.kind === "lens") {
      controller = attachGlassLens(el, config);
    } else if (spec.kind === "switch" && el instanceof HTMLButtonElement) {
      controller = attachGlassSwitch(el, config);
    } else if (spec.kind === "slider" && el instanceof HTMLInputElement) {
      controller = attachGlassSlider(el, config);
    } else if (spec.kind === "checkbox" && el instanceof HTMLButtonElement) {
      controller = attachGlassCheckbox(el, config);
    }
    if (controller) bindings.set(el, { kind: spec.kind, controller });
  };

  const unbindSubtree = (node: Node) => {
    if (!(node instanceof HTMLElement)) return;
    const direct = bindings.get(node);
    if (direct) {
      direct.controller.dispose();
      bindings.delete(node);
    }
    for (const child of node.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
      const bound = bindings.get(child);
      if (bound) {
        bound.controller.dispose();
        bindings.delete(child);
      }
    }
  };

  const scanSubtree = (root: ParentNode) => {
    if (root instanceof HTMLElement && root.matches(TARGET_SELECTOR)) {
      bindElement(root);
    }
    for (const el of root.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
      bindElement(el);
    }
  };

  scanSubtree(document.body);

  let pendingScan = false;
  const queuedRoots = new Set<ParentNode>();
  const flushScan = () => {
    pendingScan = false;
    for (const root of queuedRoots) {
      if ((root as Node).isConnected) scanSubtree(root);
    }
    queuedRoots.clear();
  };

  const domObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const removed of mutation.removedNodes) unbindSubtree(removed);
      for (const added of mutation.addedNodes) {
        if (added instanceof HTMLElement && !added.hasAttribute("data-glass-canvas")) {
          queuedRoots.add(added);
        }
      }
    }
    if (queuedRoots.size && !pendingScan) {
      pendingScan = true;
      window.requestAnimationFrame(flushScan);
    }
  });
  domObserver.observe(document.body, { childList: true, subtree: true });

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
      if (invalidateRaf) window.cancelAnimationFrame(invalidateRaf);
      if (settleTimer) window.clearTimeout(settleTimer);
      domObserver.disconnect();
      themeObserver.disconnect();
      reducedMedia?.removeEventListener?.("change", invalidateAll);
      queuedRoots.clear();
      for (const { controller } of bindings.values()) {
        controller.dispose();
      }
      bindings.clear();
      setGlassTempo("default");
      coreStyle.remove();
      baseStyle.remove();
    },
  };
}
