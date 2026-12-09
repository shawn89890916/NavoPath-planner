import { attachGlassLayer, type GlassLayerController, type LiveLiquidGlassConfig } from "./attachLayer";

// Allocate a shared-engine view only for the checkbox currently being pressed.
let releaseActive: (() => void) | undefined;

export function attachGlassCheckbox(button: HTMLButtonElement, initialConfig: LiveLiquidGlassConfig): GlassLayerController {
  const win = button.ownerDocument.defaultView;
  let config = initialConfig;
  let layer: GlassLayerController | null = null;
  let cleanupListeners: AbortController | undefined;
  let hideTimer = 0;

  function stop() {
    win?.clearTimeout(hideTimer);
    cleanupListeners?.abort();
    cleanupListeners = undefined;
    layer?.dispose();
    layer = null;
    delete button.dataset.glassCheckboxPress;
    if (releaseActive === stop) releaseActive = undefined;
  }

  function start() {
    if (!win || config.reducedMotion || button.matches(":disabled,[aria-disabled='true']")) return null;
    releaseActive?.();
    button.dataset.glassCheckboxPress = "";
    layer = attachGlassLayer(button, "button-press", config, { startPressed: true });
    if (!layer) {
      delete button.dataset.glassCheckboxPress;
      return null;
    }
    releaseActive = stop;
    cleanupListeners = new AbortController();
    win.addEventListener("blur", stop, { signal: cleanupListeners.signal });
    return cleanupListeners.signal;
  }

  function finish() {
    if (win) {
      win.clearTimeout(hideTimer);
      // Keep a brief visual response for taps that finish before the renderer's first frame.
      hideTimer = win.setTimeout(stop, 190);
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    const signal = start();
    if (!signal || !win) return;
    win.addEventListener("pointerup", e => { if (e.pointerId === event.pointerId) finish(); }, { capture: true, signal });
    win.addEventListener("pointercancel", e => { if (e.pointerId === event.pointerId) stop(); }, { capture: true, signal });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.repeat || (event.key !== " " && event.key !== "Enter")) return;
    const signal = start();
    if (!signal || !win) return;
    win.addEventListener("keyup", e => { if (e.key === event.key) finish(); }, { capture: true, signal });
    button.addEventListener("blur", stop, { once: true, signal });
  }

  button.addEventListener("pointerdown", onPointerDown);
  button.addEventListener("keydown", onKeyDown);

  return {
    updateConfig(next) {
      config = next;
      if (next.reducedMotion) stop();
      else layer?.updateConfig(next);
    },
    invalidate() { layer?.invalidate(); },
    dispose() {
      stop();
      button.removeEventListener("pointerdown", onPointerDown);
      button.removeEventListener("keydown", onKeyDown);
    },
  };
}
