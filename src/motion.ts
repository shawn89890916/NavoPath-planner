export const MOTION = {
  instant: 90,
  fade: 140,
  base: 180,
  layout: 240,
  complete: 320,
  story: 520,
  panelClose: 260,
  panelSwitch: 150,
  feedbackExit: 190,
} as const;

export type MotionPreference = "off" | "standard" | "rich";
export const MOTION_EASE = "cubic-bezier(.2,.75,.25,1)";
const MOTION_PREFERENCE_KEY = "navopath.motion.preference";

export function normalizeMotionPreference(value: unknown): MotionPreference {
  return value === "off" || value === "rich" ? value : "standard";
}

export function readMotionPreference(targetWindow: Window | undefined = typeof window === "undefined" ? undefined : window): MotionPreference {
  try { return normalizeMotionPreference(targetWindow?.localStorage.getItem(MOTION_PREFERENCE_KEY)); }
  catch { return "standard"; }
}

/** Unit step response from rest, sampled at equal intervals of natural time.
 * Bounce is the first peak above the target, relative to travel (not scale).
 * Stop at the target crossing after the first undershoot. */
export function springCurve(bounce = 0) {
  const decay = -Math.log(bounce);
  const ratio = bounce ? decay / Math.hypot(Math.PI, decay) : 1;
  const frequency = Math.sqrt(1 - ratio * ratio);
  // Normalize the finite critical response so tall panels never jump on the last sample.
  const end = frequency ? (3 * Math.PI - Math.acos(ratio)) / frequency : 9;
  const amplitude = frequency ? 1 : 1 - (1 + end) * Math.exp(-end);
  const samples = Array.from({ length: 61 }, (_, i) => {
    if (i === 60) return 1;
    const t = i / 60 * end;
    const displacement = frequency
      ? Math.cos(frequency * t) + ratio / frequency * Math.sin(frequency * t)
      : 1 + t;
    return Number(((1 - Math.exp(-ratio * t) * displacement) / amplitude).toFixed(5));
  });
  return `linear(${samples.join(",")})`;
}

/** Local device preference: does not alter workspace data or cloud settings. */
export function applyMotionPreference(preference: MotionPreference, targetWindow: Window | undefined = typeof window === "undefined" ? undefined : window) {
  if (!targetWindow?.document?.documentElement) return;
  const root = targetWindow.document.documentElement;
  root.dataset.motionPreference = preference;
  root.style.setProperty("--motion-feedback-exit", `${MOTION.feedbackExit}ms`);
  if (globalThis.CSS?.supports("animation-timing-function", "linear(0, 1)")) {
    root.style.setProperty("--motion-spring-smooth", springCurve());
    root.style.setProperty("--motion-spring-view", springCurve(preference === "rich" ? .055 : .035));
    root.style.setProperty("--motion-spring-pop", springCurve(preference === "rich" ? .24 : .20));
  }
  try { targetWindow.localStorage.setItem(MOTION_PREFERENCE_KEY, preference); } catch { /* Session-only when storage is unavailable. */ }
}

export function effectiveMotionPreference(targetWindow: Window | null | undefined): MotionPreference {
  if (targetWindow?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return "off";
  return normalizeMotionPreference(targetWindow?.document?.documentElement?.dataset.motionPreference);
}

export type MotionDirection = "backward" | "forward" | "neutral";
export type MotionScope = "timeline-view" | "timeline" | "workspace" | "settings" | "planning";

type ViewTransitionLike = {
  finished: Promise<unknown>;
  ready?: Promise<unknown>;
  skipTransition?: () => void;
};

type MotionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => ViewTransitionLike;
};

const activeTransitions = new WeakMap<Document, { skip?: (nextKey: object | MotionScope) => void }>();

export function prefersReducedMotion(targetWindow: Window | null | undefined = typeof window === "undefined" ? undefined : window) {
  return effectiveMotionPreference(targetWindow) === "off";
}

function clearTransitionState(root: HTMLElement) {
  if (root.dataset.motionScope === "timeline-view") {
    for (const name of ["origin-x", "origin-y", "in-x", "in-y", "in-scale", "out-x", "out-y", "out-scale"]) {
      root.style.removeProperty("--tv-" + name);
    }
  }
  delete root.dataset.motionDirection;
  delete root.dataset.motionFallback;
  delete root.dataset.motionScope;
  root.style.removeProperty("--motion-shift-x");
}

export type BeforeCapture = () => { afterCommit?: () => void; cleanup?: () => void } | void;

export async function runMotionTransition(
  update: () => void,
  options: {
    direction?: MotionDirection;
    document?: Document | null;
    duration?: number;
    scope?: MotionScope;
    beforeCapture?: BeforeCapture;
    /** Keep a foreground layer live above this animation instead of snapshotting the document. */
    inPlace?: boolean;
    /** Selections with different keys must each commit, even in the same scope. */
    key?: object;
    updates?: "latest" | "all";
  } = {},
) {
  const targetDocument = options.document === undefined
    ? (typeof document === "undefined" ? null : document)
    : options.document;
  const targetWindow = targetDocument?.defaultView;

  if (!targetDocument) {
    update();
    return;
  }

  const scope = options.scope ?? "workspace";
  const key = options.key ?? scope;
  activeTransitions.get(targetDocument)?.skip?.(key);
  const active: { skip?: (nextKey: object | MotionScope) => void } = {};
  activeTransitions.set(targetDocument, active);
  const root = targetDocument.documentElement;
  let capture: ReturnType<BeforeCapture> = undefined;
  const release = () => {
    const previous = capture;
    capture = undefined;
    previous?.cleanup?.();
  };
  const finish = () => {
    release();
    // A cancelled navigation must not clear a newer navigation's direction.
    if (activeTransitions.get(targetDocument) !== active) return;
    activeTransitions.delete(targetDocument);
    clearTransitionState(root);
  };
  if (prefersReducedMotion(targetWindow)) {
    finish();
    update();
    return;
  }

  const direction = options.direction ?? "neutral";
  const replayFallback = root.dataset.motionFallback === "true";
  if (root.dataset.motionScope === "timeline-view") clearTransitionState(root);
  delete root.dataset.motionFallback;
  // Commit the animation-free style before reusing the same CSS keyframes.
  if (replayFallback) void root.offsetWidth;
  root.dataset.motionDirection = direction;
  root.dataset.motionScope = scope;
  const distance = scope === "timeline" || scope === "workspace" && targetWindow?.matchMedia?.("(orientation: portrait)").matches
    ? "100%" : scope === "settings" || scope === "planning" ? "24px" : "6px";
  root.style.setProperty("--motion-shift-x", direction === "backward" ? `-${distance}` : direction === "forward" ? distance : "0px");

  const startViewTransition = (targetDocument as MotionDocument).startViewTransition;
  if (!options.inPlace && typeof startViewTransition === "function") {
    let committed = false;
    const commit = () => {
      if (committed || (options.updates !== "all" && activeTransitions.get(targetDocument) !== active)) return;
      committed = true;
      update();
      capture?.afterCommit?.();
    };
    try {
      capture = options.beforeCapture?.();
      const transition = startViewTransition.call(targetDocument, commit);
      // Skipping an overlapping transition rejects ready even if finished resolves.
      void transition.ready?.catch(() => undefined);
      active.skip = (nextKey) => {
        // Apply independent and relative commands before capturing their successor.
        if (options.updates === "all" || nextKey !== key) commit();
        transition.skipTransition?.();
        release();
      };
      await transition.finished;
    } catch (error) {
      // Browser animation cancellation must not interrupt the requested navigation.
      if (!(error instanceof DOMException) || !["AbortError", "TimeoutError", "InvalidStateError"].includes(error.name)) throw error;
      commit();
    } finally {
      finish();
    }
    return;
  }

  active.skip = release;
  try {
    capture = options.beforeCapture?.();
    update();
    capture?.afterCommit?.();
    root.dataset.motionFallback = "true";
    const duration = scope === "timeline-view" ? (root.dataset.motionPreference === "rich" ? 500 : 460) : scope === "timeline" ? 320 : MOTION.layout;
    if (targetWindow) await new Promise<void>(resolve => targetWindow.setTimeout(resolve, options.duration ?? duration));
  } finally {
    finish();
  }
}

export function scheduleMotionCommit(
  commit: () => void,
  duration: number = MOTION.fade,
  targetWindow: Window | null | undefined = typeof window === "undefined" ? undefined : window,
) {
  let committed = false;
  let timer: number | undefined;
  const finish = () => {
    if (committed) return;
    committed = true;
    if (timer !== undefined) targetWindow?.clearTimeout(timer);
    commit();
  };
  const cancel = () => {
    if (committed) return;
    committed = true;
    if (timer !== undefined) targetWindow?.clearTimeout(timer);
  };

  if (!targetWindow || prefersReducedMotion(targetWindow) || duration <= 0) finish();
  else timer = targetWindow.setTimeout(finish, duration);

  return { cancel, finish };
}
