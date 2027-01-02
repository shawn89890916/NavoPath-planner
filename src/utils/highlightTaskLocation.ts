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
  const { targetNode, title, fromRect, hudRect } = params;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (reducedMotion || typeof document === "undefined" || !document.body) {
    highlightTaskLocation(targetNode, { variant: "arrival" });
    return;
  }

  document.querySelectorAll(".df-voice-jump-layer").forEach((el) => el.remove());

  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const rootEl = document.querySelector<HTMLElement>(".df-app") || document.documentElement;
  const rootStyle = getComputedStyle(rootEl);
  const bg = rootStyle.getPropertyValue("--surface-raised").trim() || "#FCFBF8";
  const edge = rootStyle.getPropertyValue("--border-soft").trim() || "#D4CCC0";
  const ink = rootStyle.getPropertyValue("--text-main").trim() || "#27231E";
  const coral = rootStyle.getPropertyValue("--navo-coral").trim() || "#D7816A";
  const font = rootStyle.getPropertyValue("--paper-sans").trim() || "sans-serif";

  const layer = document.createElement("div");
  layer.className = "df-voice-jump-layer";
  Object.assign(layer.style, {
    position: "fixed",
    inset: "0",
    pointerEvents: "none",
    zIndex: "9600",
    overflow: "hidden",
  });
  document.body.appendChild(layer);

  // 1. Expand-morph veil originating from the small HUD card to the full workspace.
  const originHud: VoiceJumpRect = hudRect && hudRect.width > 0 && hudRect.height > 0
    ? hudRect
    : { left: Math.max(16, (vw - 440) / 2), top: Math.max(16, vh - 96), width: Math.min(440, vw - 32), height: 64 };
  const veil = document.createElement("div");
  Object.assign(veil.style, {
    position: "fixed",
    left: `${originHud.left}px`,
    top: `${originHud.top}px`,
    width: `${originHud.width}px`,
    height: `${originHud.height}px`,
    borderRadius: "14px",
    border: `1px solid ${edge}`,
    background: bg,
    boxShadow: "0 18px 44px rgba(0, 0, 0, 0.14)",
    willChange: "left, top, width, height, border-radius, opacity",
  });
  layer.appendChild(veil);
  veil.animate?.(
    [
      {
        left: `${originHud.left}px`,
        top: `${originHud.top}px`,
        width: `${originHud.width}px`,
        height: `${originHud.height}px`,
        borderRadius: "14px",
        opacity: 0.72,
      },
      {
        left: "0px",
        top: "0px",
        width: `${vw}px`,
        height: `${vh}px`,
        borderRadius: "0px",
        opacity: 0,
      },
    ],
    { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
  );

  // 2. Curved-arc flying title chip from the HUD receipt to the destination block.
  const cleanTitle = String(title || "").trim();
  const targetRect = targetNode.getBoundingClientRect();
  if (cleanTitle && targetRect.width > 0 && targetRect.height > 0) {
    const originTitle: VoiceJumpRect = fromRect && fromRect.width > 0 && fromRect.height > 0
      ? fromRect
      : { left: (vw - 180) / 2, top: Math.max(24, vh - 76), width: 180, height: 28 };
    const startX = originTitle.left + Math.min(originTitle.width, 220) / 2;
    const startY = originTitle.top + originTitle.height / 2;
    const endX = targetRect.left + Math.min(targetRect.width, 240) / 2;
    const endY = targetRect.top + Math.min(targetRect.height, 44) / 2;
    const midX = (startX + endX) / 2;
    const midY = Math.min(startY, endY) - 26;

    const chip = document.createElement("div");
    Object.assign(chip.style, {
      position: "fixed",
      left: "0px",
      top: "0px",
      display: "inline-flex",
      alignItems: "center",
      gap: "6px",
      maxWidth: "260px",
      padding: "5px 12px",
      borderRadius: "999px",
      background: bg,
      color: ink,
      border: `1px solid color-mix(in srgb, ${coral} 52%, ${edge})`,
      boxShadow: "0 8px 22px rgba(0, 0, 0, 0.14)",
      fontFamily: font,
      fontSize: "13px",
      fontWeight: "560",
      lineHeight: "1.2",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      willChange: "transform, opacity",
      transformOrigin: "center center",
    });
    const dot = document.createElement("span");
    Object.assign(dot.style, {
      width: "6px",
      height: "6px",
      borderRadius: "999px",
      background: coral,
      flexShrink: "0",
    });
    const label = document.createElement("span");
    label.textContent = cleanTitle;
    Object.assign(label.style, {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    });
    chip.append(dot, label);
    layer.appendChild(chip);

    chip.animate?.(
      [
        { transform: `translate3d(${startX}px, ${startY}px, 0) translate(-50%, -50%) scale(1)`, opacity: 1, offset: 0 },
        { transform: `translate3d(${midX}px, ${midY}px, 0) translate(-50%, -50%) scale(1.06)`, opacity: 1, offset: 0.48 },
        { transform: `translate3d(${endX}px, ${endY}px, 0) translate(-50%, -50%) scale(0.94)`, opacity: 0.9, offset: 0.86 },
        { transform: `translate3d(${endX}px, ${endY}px, 0) translate(-50%, -50%) scale(0.9)`, opacity: 0, offset: 1 },
      ],
      { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
  }

  // 3. Arrival focus pulse right as the flying chip lands on the block.
  window.setTimeout(() => {
    if (targetNode.isConnected) highlightTaskLocation(targetNode, { variant: "arrival" });
  }, 320);

  window.setTimeout(() => {
    layer.remove();
  }, 540);
}
