import { TEMPO_CSS } from "./engine";

/** Verbatim glass host & animation stylesheet from Liquid Glass UI (`glass-layer.tsx`). */
export const GLASS_CSS = `
${TEMPO_CSS}
@layer components{:where([data-glass-host]){position:relative;isolation:isolate}}
[data-glass-host],[data-glass-anchor]{-webkit-tap-highlight-color:transparent}
[data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes glass-marquee{to{transform:translateX(-50%)}}
[data-glass-marquee]{animation:glass-marquee var(--glass-marquee-duration,5s) linear infinite}
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
[data-glass-in]{animation:glass-in var(--glass-swap-time,.38s) var(--glass-swap-ease,cubic-bezier(.2,.8,.2,1)) both}
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-draw{from{stroke-dashoffset:25}}
[data-glass-draw]{stroke-dasharray:25;animation:glass-draw .42s cubic-bezier(.65,0,.35,1) .12s both}
@keyframes glass-spin{to{transform:rotate(1turn)}}
[data-glass-spin]{animation:glass-spin .8s linear infinite}
[data-glass-ready] [data-glass-fallback]{visibility:hidden}
[data-glass-ready] [data-glass-fallback] [data-glass-marquee]{animation:none}
@keyframes glass-fade{from{opacity:0}}
@keyframes glass-breathe{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){[data-glass-marquee],[data-glass-draw]{animation:none}[data-glass-in],[data-glass-letter]{animation:glass-fade .15s ease-out both}[data-glass-spin]{animation:glass-breathe 1.6s ease-in-out infinite}}
`;

/**
 * Orthogonal Liquid Glass surface layer for NavoPath.
 * Works atop NavoPath's default palette AND any color theme (Ocean, Graphite,
 * Linen, Sage, Typewriter, Minimal, or Liquid Glass), strictly following
 * liquidglass.onemorethink.dev/docs/layout.md:
 * - Plain, readable content panels with real-DOM atmospheric gradients behind controls
 * - Glass reserved for controls, popovers, modals, segmented lenses, toasts, and dock
 * - Capsule / generous glass radii, >= 8px gap between toolbar glass buttons
 * - Graceful CSS backdrop-filter fallback before WebGL2 readiness or without WebGL2
 */
export const BASE_LIQUID_GLASS_CSS = `
html[data-navopath-theme-engine="liquid-glass"] {
  --lg-pill-radius: 999px;
  --lg-card-radius: 26px;
  --lg-dialog-radius: 28px;
  --lg-input-radius: 14px;
}

/* Real-DOM atmospheric backdrops so dom-snapshot.ts refracts light and color (never ::before/::after). */
html[data-navopath-theme-engine="liquid-glass"] .df-app {
  background-color: var(--bg-app);
  background-image:
    radial-gradient(64% 52% at 14% 6%, color-mix(in srgb, var(--accent-active) 16%, transparent) 0%, transparent 72%),
    radial-gradient(52% 48% at 88% 12%, color-mix(in srgb, var(--accent-active) 12%, var(--surface-raised)) 0%, transparent 74%),
    radial-gradient(58% 46% at 52% 96%, color-mix(in srgb, var(--accent-active) 10%, transparent) 0%, transparent 76%),
    linear-gradient(160deg, var(--bg-app) 0%, var(--bg-app-soft) 55%, var(--bg-app) 100%);
}

html[data-navopath-theme-engine="liquid-glass"] .df-header {
  background-color: transparent;
  background-image: linear-gradient(
    180deg,
    color-mix(in srgb, var(--bg-app) 84%, transparent) 0%,
    color-mix(in srgb, var(--bg-app) 46%, transparent) 78%,
    transparent 100%
  );
  border-bottom-color: color-mix(in srgb, var(--border-subtle) 55%, transparent);
}

html[data-navopath-theme-engine="liquid-glass"] .df-header-fade {
  opacity: 0;
}

/* Plain, high-contrast workspace panels with subtle translucent polish */
html[data-navopath-theme-engine="liquid-glass"] .df-candidate-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-timeline-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-utility-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-drawer {
  background-color: color-mix(in srgb, var(--surface-main) 90%, transparent);
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-group--grouped > .df-settings-group-body,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-home-card,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-disclosure:not(:where(.df-settings-group-body *, .df-settings-disclosure *)) {
  background: color-mix(in srgb, var(--settings-group-surface, var(--surface-card)) 88%, transparent);
  border-radius: 20px;
}

/* Tinted FAB and confirmation fills sampled by GlassLayer. */
html[data-navopath-theme-engine="liquid-glass"] :is(
  .df-add-fab, .df-ai-fab, .df-mobile-quick-add-fab, .ui-button--primary
)[data-glass-host] {
  border-radius: var(--lg-pill-radius);
  background: var(--accent-active);
  border-color: var(--accent-active);
  color: var(--accent-on, #ffffff);
}

/* Ensure label/icon content renders cleanly above the -1 z-index glass canvas */
html[data-navopath-theme-engine="liquid-glass"] [data-glass-host] {
  z-index: 0;
}

html[data-navopath-theme-engine="liquid-glass"] [data-glass-host][data-glass-tone="dark"] {
  color: #ffffff;
}

html[data-navopath-theme-engine="liquid-glass"] [data-glass-host][data-glass-tone="light"] {
  color: var(--text-main);
}

html[data-navopath-theme-engine="liquid-glass"] :is(.ui-button--primary, .df-add-fab, .df-ai-fab, .df-mobile-quick-add-fab)[data-glass-host] {
  color: var(--accent-on, #ffffff);
}

/* Hold (GlassCard) & Rise (GlassDialog) surfaces */
html[data-navopath-theme-engine="liquid-glass"] :is(.ui-popover, .ui-action-disclosure-panel, .df-brand-dock-menu, .df-mobile-more-menu, .df-toast) {
  border-radius: var(--lg-card-radius);
  corner-shape: round;
  backdrop-filter: blur(14px) saturate(1.5);
  -webkit-backdrop-filter: blur(14px) saturate(1.5);
}

html[data-navopath-theme-engine="liquid-glass"] :is(.ui-modal, .df-dialog) {
  border-radius: var(--lg-dialog-radius);
  corner-shape: round;
  backdrop-filter: blur(20px) saturate(1.5);
  -webkit-backdrop-filter: blur(20px) saturate(1.5);
}

html[data-navopath-theme-engine="liquid-glass"] .df-mobile-dock {
  border-radius: var(--lg-pill-radius);
  background-image: linear-gradient(
    180deg,
    color-mix(in srgb, var(--surface-raised) 80%, transparent),
    color-mix(in srgb, var(--surface-main) 72%, transparent)
  );
  backdrop-filter: blur(14px) saturate(1.45);
  -webkit-backdrop-filter: blur(14px) saturate(1.45);
}

/* Native input shape and invalid feedback. */
@keyframes navopath-glass-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-5px); }
  40% { transform: translateX(4px); }
  60% { transform: translateX(-3px); }
  80% { transform: translateX(2px); }
}

html[data-navopath-theme-engine="liquid-glass"] :is(.ui-input, .df-settings-select, .df-settings-input, .df-settings-number) {
  border-radius: var(--lg-input-radius);
  corner-shape: round;
}

html[data-navopath-theme-engine="liquid-glass"] :is(.ui-input, .df-settings-input, .df-settings-number)[aria-invalid="true"] {
  animation: navopath-glass-shake 0.34s cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
}

@media (prefers-reduced-motion: reduce) {
  html[data-navopath-theme-engine="liquid-glass"] :is(.ui-input, .df-settings-input, .df-settings-number)[aria-invalid="true"] {
    animation: none;
  }
}

html[data-navopath-theme-engine="liquid-glass"] :is(.df-extension-search, .df-settings-color-field) {
  border-radius: var(--lg-input-radius);
  corner-shape: round;
}

html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-settings-number-wrap:has(.df-settings-number-suffix) .df-settings-number {
  padding-inline-end: 2.6em;
}

/* Travel (GlassLens) on segmented switchers */
html[data-navopath-theme-engine="liquid-glass"] :is(.df-view-switch-vertical, .df-segment, .df-widget-mode-switch) {
  border-radius: var(--lg-pill-radius);
  padding: 4px;
}

html[data-navopath-theme-engine="liquid-glass"] :is(.df-view-switch-vertical, .df-segment, .df-widget-mode-switch) > :is(button, .ui-choice-item) {
  position: relative;
  z-index: 2;
  border-radius: var(--lg-pill-radius);
}

html[data-navopath-theme-engine="liquid-glass"] [data-glass-moving] > .ui-selection-indicator {
  opacity: 0;
  transition: none;
}

/* Controls (WebGL2 Switch and RangeSlider) */
html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-ready] {
  overflow: visible;
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-ready]::before,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-ready] > .df-settings-toggle-knob {
  opacity: 0;
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-range-control[data-glass-control-ready] {
  position: relative;
  overflow: visible;
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-range-control[data-glass-control-ready] > input[type="range"] {
  position: relative;
  z-index: 2;
  opacity: 0;
  cursor: grab;
  margin: 0;
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-range-control[data-glass-control-ready] > input[type="range"]:active {
  cursor: grabbing;
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-range-control[data-glass-control-ready]:has(input:focus-visible) {
  outline: 2px solid var(--border-focus, var(--accent-active));
  outline-offset: 4px;
  border-radius: 999px;
}

/* Desktop Widget atmospheric backdrop */
html[data-navopath-theme-engine="liquid-glass"] .df-widget-root,
html[data-navopath-theme-engine="liquid-glass"] .df-widget-popover-root {
  background-image:
    radial-gradient(80% 70% at 15% 15%, color-mix(in srgb, var(--accent-active) 18%, transparent), transparent 72%),
    radial-gradient(70% 70% at 88% 85%, color-mix(in srgb, var(--accent-active) 12%, transparent), transparent 74%);
}
`;
