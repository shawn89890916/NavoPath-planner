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

export const BASE_LIQUID_GLASS_CSS = `
html[data-navopath-theme-engine="liquid-glass"] :is(.df-app,.df-widget-root,.df-widget-popover-root,.df-mobile-dock) {
  --lg-paper:var(--surface-main,var(--widget-bg,#f9f7f2));
  --lg-ink:var(--text-main,var(--widget-ink,#26231f));
  --lg-accent-color:var(--accent-active,var(--lg-ink));
  --navo-switch-off:color-mix(in srgb,var(--lg-ink) 24%,var(--lg-paper));
  --navo-switch-thumb:var(--lg-paper);
  --navo-row-hover:color-mix(in srgb,var(--lg-ink) 6%,var(--lg-paper));
  --navo-row-selected:color-mix(in srgb,var(--lg-accent-color) 12%,var(--lg-paper));
  --navo-segment-track:color-mix(in srgb,var(--lg-ink) 7%,var(--lg-paper));
  --navo-segment-selected:color-mix(in srgb,var(--lg-accent-color) 19%,var(--lg-paper));
  --navo-segment-selected-shadow:none;
}
html[data-navopath-theme-engine="liquid-glass"] #root :is(
  .df-header,.df-tabs,.df-timeline-panel,.df-ai-panel,.df-utility-panel,.df-drawer,
  .ui-popover,.ui-action-disclosure-panel,.df-project-popover,.df-brand-dock-menu,
  .df-mobile-more-menu,.df-mobile-dock,.ui-modal,.df-dialog,.df-toast,
  .df-add-fab,.df-ai-fab,.df-mobile-quick-add-fab,.df-exit-fullscreen-btn
) {
  backdrop-filter:none;
  -webkit-backdrop-filter:none;
}
html[data-navopath-theme-engine="liquid-glass"] #root :is(
  .df-header,.df-tabs,.df-mobile-dock,.ui-popover,.ui-action-disclosure-panel,
  .df-project-popover,.df-brand-dock-menu,.df-mobile-more-menu,.ui-modal,.df-dialog,.df-toast
) {
  background-color:var(--surface-raised,var(--surface-main));
  background-image:none;
}
html[data-navopath-theme-engine="liquid-glass"] #root :is(.ui-action-disclosure-panel,.ui-narrow-menu) > button:is([aria-pressed="true"],[aria-selected="true"]) {
  background-color:var(--navo-row-selected,var(--paper-note));
}

html[data-navopath-theme-engine="liquid-glass"] {
  --lg-control-edge: #756b60;
}
html[data-navopath-theme-engine="liquid-glass"] :is(.theme-dark,[data-theme="dark"]) {
  --lg-control-edge: #ad9f90;
}
html[data-navopath-theme-engine="liquid-glass"] [data-glass-moving] > .ui-choice-selection-indicator,
html[data-navopath-theme-engine="liquid-glass"] [data-glass-moving] > .np-segmented-indicator {
  visibility: hidden;
}
html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-ready] { touch-action: pan-y pinch-zoom; }
html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-moving]::before,
html[data-navopath-theme-engine="liquid-glass"] .df-settings-toggle[data-glass-control-moving] > .df-settings-toggle-knob {
  opacity: 0;
}
html[data-navopath-theme-engine="liquid-glass"] [data-glass-host] {
  isolation: isolate;
}
html[data-navopath-theme-engine="liquid-glass"] .np-segmented[data-glass-host] > button {
  position: relative;
  z-index: 2;
}
html[data-navopath-theme-engine="liquid-glass"] :is(.ui-button--primary,.df-add-fab,.df-ai-fab,.df-mobile-quick-add-fab)[data-glass-ready] {
  color: var(--text-main);
}
html[data-navopath-theme-engine="liquid-glass"] .df-task-block-check[data-glass-checkbox-press][data-glass-ready] {
  border-color: currentColor !important;
}
html[data-navopath-theme-engine="liquid-glass"] .np-segmented[data-glass-moving] > .np-segmented-option.active {
  background: transparent;
}
`;
