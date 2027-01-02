export type VoiceJumpRect = { left: number; top: number; width: number; height: number };

export type VoiceJumpFlight = {
  title?: string;
  fromRect?: VoiceJumpRect;
  hudRect?: VoiceJumpRect;
};

export function highlightTaskLocation(node: HTMLElement, options?: { variant?: "default" | "arrival" }) {
  for (const animation of node.getAnimations?.() || []) {
    if (animation.id === "task-location") animation.cancel();
  }
  if (typeof node.animate !== "function") return;
  const style = getComputedStyle(node);
  const accent = style.getPropertyValue("--accent-active").trim() || "currentColor";
  const coral = style.getPropertyValue("--navo-coral").trim() || accent;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (options?.variant === "arrival") {
    const halo = `0 0 0 2px ${coral}, 0 0 0 7px color-mix(in srgb, ${coral} 22%, transparent)`;
    const keyframes: Keyframe[] = reducedMotion
      ? [{ borderColor: coral, boxShadow: halo, offset: 0 }, { borderColor: coral, boxShadow: halo, offset: 1 }]
      : [
          { borderColor: coral, boxShadow: halo, transform: "scale(1)", offset: 0 },
          { borderColor: coral, boxShadow: halo, transform: "scale(1.018)", offset: 0.14 },
          { borderColor: coral, boxShadow: `0 0 0 2px ${accent}, 0 0 0 4px color-mix(in srgb, ${accent} 14%, transparent)`, transform: "scale(1)", offset: 0.52 },
          { borderColor: style.borderColor, boxShadow: style.boxShadow, transform: "scale(1)", offset: 1 },
        ];
    const animation = node.animate(keyframes, { duration: reducedMotion ? 1400 : 1900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    animation.id = "task-location";
    return;
  }
  const border = { borderColor: accent, boxShadow: `inset 0 0 0 2px ${accent}` };
  const animation = node.animate([
    { ...border, offset: 0 },
    { ...border, offset: reducedMotion ? 1 : 0.7 },
    ...(reducedMotion ? [] : [{ borderColor: style.borderColor, boxShadow: style.boxShadow, offset: 1 }]),
  ], { duration: 1800, easing: "ease-out" });
  animation.id = "task-location";
}

export function launchVoiceJumpTransition(params: {
  targetNode: HTMLElement;
  title?: string;
  fromRect?: VoiceJumpRect;
  hudRect?: VoiceJumpRect;
}) {
  highlightTaskLocation(params.targetNode, { variant: "arrival" });
}

export function locateAndHighlightTaskNode(params: {
  container: HTMLElement | null;
  targetDate: string;
  taskId?: string;
  recordId?: string;
  placement?: "timeline" | "allDay" | "candidate";
  flight?: VoiceJumpFlight;
}) {
  const { container, targetDate, taskId, recordId, placement, flight } = params;
  const findNode = (): HTMLElement | null => {
    const escapedTask = taskId ? CSS.escape(taskId) : "";
    const escapedRec = recordId ? CSS.escape(recordId) : "";
    const escapedDate = CSS.escape(targetDate);
    if (placement === "candidate" && escapedTask) {
      return document.querySelector<HTMLElement>(`[data-candidate-task-id="${escapedTask}"]`);
    }
    if (placement === "allDay") {
      return (escapedRec ? document.querySelector<HTMLElement>(`.df-all-day-block[data-task-id="${escapedRec}"]`) : null)
        || (escapedTask ? document.querySelector<HTMLElement>(`.df-all-day-block[data-task-id="${escapedTask}"]`) : null)
        || (escapedTask ? document.querySelector<HTMLElement>(`[data-task-id="${escapedTask}"]`) : null);
    }
    return (escapedRec ? container?.querySelector<HTMLElement>(`.df-time-block[data-task-id="${escapedRec}"]`) || null : null)
      || (escapedTask ? container?.querySelector<HTMLElement>(`.df-time-block[data-task-id="${escapedTask}"]`) || null : null)
      || (escapedTask ? document.querySelector<HTMLElement>(`.df-all-day-block[data-task-id="${escapedTask}"]`) : null)
      || (escapedTask ? document.querySelector<HTMLElement>(`[data-candidate-task-id="${escapedTask}"]`) : null)
      || (escapedTask ? document.querySelector<HTMLElement>(`[data-task-id="${escapedTask}"]`) : null)
      || container?.querySelector<HTMLElement>(`.df-day-header[data-date="${escapedDate}"]`)
      || container?.querySelector<HTMLElement>(`[data-date="${escapedDate}"]`)
      || null;
  };

  let attempts = 0;
  const run = () => {
    const node = findNode();
    if (!node) {
      if (attempts < 5) {
        attempts += 1;
        window.requestAnimationFrame(run);
      }
      return;
    }
    if (placement === "candidate") {
      node.scrollIntoView?.({ block: "center", behavior: "smooth" });
    } else if (placement === "allDay") {
      node.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
    } else if (container && typeof node.getBoundingClientRect === "function") {
      const cRect = container.getBoundingClientRect();
      const nRect = node.getBoundingClientRect();
      const outOfComfortableBand = nRect.top < cRect.top + 48 || nRect.bottom > cRect.bottom - 48;
      if (outOfComfortableBand) {
        const delta = (nRect.top + nRect.height / 2) - (cRect.top + cRect.height * 0.42);
        container.scrollTo({ top: Math.max(0, container.scrollTop + delta), behavior: "smooth" });
      }
    }
    if (flight) launchVoiceJumpTransition({ targetNode: node, ...flight });
    else highlightTaskLocation(node);
  };
  run();
}
