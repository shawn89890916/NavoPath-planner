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
  --lg-card-radius: clamp(8px, var(--workspace-corner-radius, 20px), 32px);
  --lg-dialog-radius: clamp(12px, calc(var(--workspace-corner-radius, 20px) + 4px), 36px);
  --lg-input-radius: clamp(4px, var(--workspace-corner-radius, 14px), 24px);
  --lg-control-edge: #756b60;
}

html[data-navopath-theme-engine="liquid-glass"]:is([data-theme="dark"], :has(body[data-navopath-base-theme="dark"])),
html[data-navopath-theme-engine="liquid-glass"] :is(.theme-dark, [data-theme="dark"]) {
  --lg-control-edge: #ad9f90;
}

/* Real-DOM atmospheric backdrops so dom-snapshot.ts refracts light and color (never ::before/::after). */
html[data-navopath-theme-engine="liquid-glass"] .df-app {
  background-color: var(--bg-app);
  background-image:
    radial-gradient(64% 52% at 14% 6%, color-mix(in srgb, var(--accent-active) 6%, transparent), transparent 72%),
    linear-gradient(160deg, var(--bg-app), var(--bg-app-soft), var(--bg-app));
}

html[data-navopath-theme-engine="liquid-glass"] .df-header {
  background-color: var(--bg-app);
  border-bottom-color: var(--border-subtle);
}

html[data-navopath-theme-engine="liquid-glass"] .df-header-fade {
  opacity: 0;
}

/* Plain, high-contrast workspace panels with subtle translucent polish */
html[data-navopath-theme-engine="liquid-glass"] .df-candidate-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-timeline-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-utility-panel,
html[data-navopath-theme-engine="liquid-glass"] .df-drawer {
  background-color: var(--surface-main);
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-group--grouped > .df-settings-group-body,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-home-card,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-disclosure:not(:where(.df-settings-group-body *, .df-settings-disclosure *)) {
  background: var(--settings-group-surface, var(--surface-card));
  border-radius: var(--lg-card-radius);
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

/* Keep the search label and trailing filter legible in the existing settings rail. */
@media (min-width: 981px) and (orientation: landscape) {
  html[data-navopath-theme-engine="liquid-glass"] .df-app .df-settings-shell {
    grid-template-columns: 188px minmax(0, 1fr);
  }
}

html[data-navopath-theme-engine="liquid-glass"] .df-settings-search-bar {
  --lg-settings-search-height: 38px;
  gap: 4px;
}

html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-settings-search-bar > .df-settings-input {
  block-size: var(--lg-settings-search-height);
  padding-inline: 6px;
  font-size: 12px;
}

html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-settings-search-bar > .ui-icon-button {
  inline-size: var(--lg-settings-search-height);
  block-size: var(--lg-settings-search-height);
}

html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-quick-add {
  --lg-quick-add-height: 38px;
  align-items: center;
}

html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-quick-add > input,
html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-quick-add :is(.df-quick-project-trigger, .df-quick-add-submit) {
  height: var(--lg-quick-add-height);
  min-height: var(--lg-quick-add-height);
  margin-block: 0;
}

@media (pointer: coarse) {
  html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-quick-add {
    --lg-quick-add-height: 44px;
  }
  html[data-navopath-theme-engine="liquid-glass"] .df-settings-search-bar {
    --lg-settings-search-height: 44px;
  }
}

/* The DOM owns the control labels and resting selection. The lens draws behind them while moving. */
html[data-navopath-theme-engine="liquid-glass"] #root .df-app .df-view-switch-vertical[data-glass-host] {
  align-self: start;
  height: max-content;
  overflow: visible;
  padding: 4px;
  border-radius: var(--lg-card-radius);
  background: var(--surface-main);
  box-shadow: 0 0 0 1px var(--border-subtle);
}

html[data-navopath-theme-engine="liquid-glass"] :is(.df-view-switch-vertical, .df-segment, .df-widget-mode-switch)[data-glass-host]
  > :is(button, .ui-choice-item) {
  position: relative;
  z-index: 2;
}

html[data-navopath-theme-engine="liquid-glass"] .df-view-switch-vertical[data-glass-host] > button {
  pointer-events: auto;
  border-radius: min(var(--lg-card-radius), 16px);
}

html[data-navopath-theme-engine="liquid-glass"] .df-view-switch-vertical[data-glass-host] > .ui-choice-selection-indicator {
  border-radius: min(var(--lg-card-radius), 16px);
  background: var(--surface-tint, var(--surface-raised));
}

html[data-navopath-theme-engine="liquid-glass"] [data-glass-moving] > .ui-choice-selection-indicator {
  opacity: 0;
  transition: none;
}

html[data-navopath-theme-engine="liquid-glass"] :is([data-glass-host], [data-glass-control-host], [data-glass-host] button):focus-visible {
  outline: 2px solid var(--border-focus, var(--accent-active));
  outline-offset: 2px;
  box-shadow: none;
}

html[data-navopath-theme-engine="liquid-glass"][data-motion-preference="off"] :is(
  [data-glass-host], [data-glass-control-host], [data-glass-host] .ui-choice-selection-indicator
) {
  animation: none;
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
    radial-gradient(80% 70% at 15% 15%, color-mix(in srgb, var(--accent-active) 6%, transparent), transparent 72%),
    radial-gradient(70% 70% at 88% 85%, color-mix(in srgb, var(--accent-active) 4%, transparent), transparent 74%);
}
`;
