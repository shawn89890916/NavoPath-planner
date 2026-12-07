# Liquid Glass

WebGL2 optical refraction, chromatic rim dispersion, travelling lens tabs, and spring-physics glass controls paired with luminous Daylight and Obsidian backdrops.

Built strictly following [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs):

- **Press** (`GlassButton`): clear & tinted buttons swell under the pointer, catch cursor rim light, reflect neighboring colors, and stretch along pointer drag with gel spring-back.
- **Travel** (`GlassLens`): segmented controls and timeline view switchers slide a magnifying optical lens across labels.
- **Hold** (`GlassCard`) & **Rise** (`GlassDialog`): popovers, menus, dock, widget, toasts, and modals refract their edges radially with high-contrast frost.
- **Flip**, **Slide**, & **Tick**: WebGL2 optical lenses for switches, range sliders, and task checkboxes.
- **Coexists with any palette**: You can also turn on **Liquid Glass** independently in **Settings → Appearance → Surface style** atop Ocean, Graphite, Linen, Sage, Typewriter, Minimal, or Default NavoPath.

## Options

- **Light / Dark accent tint**: Customizes primary action fill and lens highlights.
- **Rim refraction** (`0.4–1.8`): Tunes edge bending intensity.
- **Surface frost** (`0–12 px`): Adjusts Gaussian backdrop blur on cards, popovers, and inputs.
- **Chromatic dispersion** (`0–0.4`): Controls RGB prism split along refracted edges.
- **Backdrop vibrancy** (`0.8–2.0`): Adjusts saturation of refracted content.
- **Gel drag-pull physics** & **Snappy spring tempo**: Controls pointer-pull elasticity and spring timing.

MIT licensed. WebGL2 engine and spring optics from `bilalgursen/liquid-glass` (MIT).
