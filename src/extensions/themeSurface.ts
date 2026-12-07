import type { ThemeSurfaceEngine } from "./model";

export interface ThemeSurfaceController {
  updateOptions(options: Record<string, unknown>): void;
  dispose(): void;
}

export interface ThemeSurfaceState {
  preferenceEngine: ThemeSurfaceEngine | null;
  themeEngine: ThemeSurfaceEngine | null;
  themeId: string | null;
  options: Record<string, unknown>;
}

const listeners = new Set<() => void>();
let state: ThemeSurfaceState = {
  preferenceEngine: null,
  themeEngine: null,
  themeId: null,
  options: {},
};
let activeController: ThemeSurfaceController | null = null;
let mountRevision = 0;

export function getEffectiveSurfaceEngine(): ThemeSurfaceEngine | null {
  return state.preferenceEngine ?? state.themeEngine;
}

export function getThemeSurfaceState(): ThemeSurfaceState {
  return state;
}

export function subscribeThemeSurface(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener();
}

function syncDocumentAttribute(effective: ThemeSurfaceEngine | null) {
  if (typeof document === "undefined" || !document.documentElement?.dataset) return;
  if (effective) {
    document.documentElement.dataset.navopathThemeEngine = effective;
  } else {
    delete document.documentElement.dataset.navopathThemeEngine;
  }
}

function syncEngineLifecycle() {
  const effective = getEffectiveSurfaceEngine();
  syncDocumentAttribute(effective);
  const revision = ++mountRevision;
  if (effective === "liquid-glass") {
    if (activeController) {
      activeController.updateOptions(state.options);
      return;
    }
    void import("../liquid-glass/host")
      .then(({ mountLiquidGlassHost }) => {
        if (revision !== mountRevision || getEffectiveSurfaceEngine() !== "liquid-glass") return;
        activeController = mountLiquidGlassHost(state.options);
      })
      .catch((error) => {
        console.warn("[liquid-glass] host load failed", error);
      });
    return;
  }
  if (activeController) {
    activeController.dispose();
    activeController = null;
  }
}

export function setPreferenceSurfaceEngine(engine: ThemeSurfaceEngine | null) {
  if (state.preferenceEngine === engine) return;
  state = { ...state, preferenceEngine: engine };
  syncEngineLifecycle();
  notify();
}

export function setExtensionThemeSurface(
  engine: ThemeSurfaceEngine | null,
  themeId: string | null,
  options: Record<string, unknown>,
) {
  state = {
    ...state,
    themeEngine: engine,
    themeId,
    options: { ...options },
  };
  syncEngineLifecycle();
  notify();
}

export function updateExtensionThemeSurfaceOptions(options: Record<string, unknown>) {
  state = { ...state, options: { ...options } };
  if (activeController && getEffectiveSurfaceEngine() === "liquid-glass") {
    activeController.updateOptions(state.options);
  }
  notify();
}
