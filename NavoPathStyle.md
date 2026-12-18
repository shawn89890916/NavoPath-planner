# NavoPath Style

**Appearance 2.0 · 外观规范 2.0**

This document is the source of truth for visual design work in the NavoPath
repository. Read it before changing application, product-site, authentication,
or portfolio interfaces.

## Design Position

NavoPath is an editorial planning tool.

NavoPath should feel like a clean editorial paper planner rendered as software.
It helps users turn candidate tasks into an executable day through paper-like
structure, precise time layout, and restrained annotation.

Use quiet paper-like surfaces, precise rules, deliberate typography, and
restrained annotation color.

Prefer information hierarchy, spacing, fine rules, and type over stacked cards,
decorative effects, excessive containers, or saturated project colors.

The interface should feel calm enough for planning and precise enough for daily
execution.

NavoPath is not:
- a colorful task dashboard
- a card-heavy project board
- a literal notebook simulation
- a scrapbook interface
- a generic SaaS productivity app

## Brand And Theme

Appearance 2.0 pairs **Warm Editorial Paper** (暖纸面) with **Zero-Tint Neutral Charcoal** (纯中性炭灰). Both modes preserve task order, grouping, typography settings, timeline scale, resize handles, panel geometry and input behavior. Use the same semantic roles in Execute and Planning.

Use the approved standalone N from `assets/brand/v1.0/` and preserve its outline, proportions, perspective and transparent exterior. Keep the combination wordmark for its separately approved uses. See the [Brand V1.0 specification](https://app.notion.com/p/4293b677169a81849f22eabfbe2b0f53). In the workspace header and standalone authentication header, use the original image in light mode and `filter: invert(1) opacity(0.88)` in dark mode. Scope this treatment to those two placements. On dark roots use `-webkit-font-smoothing: antialiased` where supported.

### Theme preference and startup

| Input | Account update | Device result |
| --- | --- | --- |
| Explicit Light or Dark | Save both `baseMode` and the matching legacy `theme` for older clients | Use the chosen mode until the preference changes |
| System | Save only `{ baseMode: "system" }` | Resolve the current device’s light or dark appearance |
| System appearance changes | No settings write | Recompute locally when following the system |

`baseMode` holds the account preference (`light`, `dark` or `system`). `effectiveTheme` is the device’s live `light` or `dark` value. Never save the derived result to the cloud. A system appearance event must never call `saveSettings`. Two devices following the system may display different modes simultaneously.

1. Before first paint, read `navopath:theme-preference`, then `navopath:resolved-theme` as a fallback. Resolve System or a missing cache with `prefers-color-scheme`. Set the root theme, native `color-scheme` and `theme-color` immediately. Reuse the root result for the React skeleton. Keep the public home page, site introductions and product demos on their own startup treatment.
2. Once settings arrive, prefer a valid `baseMode`, then legacy `theme`, then the local cache, with light as the final settings fallback. Only refresh the local startup cache after settings are ready. Storage failures must leave rendering functional.
3. Apply `data-theme` and `data-theme-preference` to the document root. Mirror the effective mode in `body[data-navopath-base-theme]`, `body[data-theme]` and workspace theme classes. The shell, browser theme color and native window background use `#F5F1E8` or `#171717`. The dark boot skeleton uses `#1E1E1E` paper, `#2E2E2E` lines and `#262626` placeholders.
4. Electron restores the last local theme source before creating windows. Pass the preference to `nativeTheme` through trusted IPC. When returning to System, reconcile the renderer with the native result. Refresh both main and compact backgrounds on native changes, even if saving the local preference fails. On iOS, observe the root theme for status bar appearance, with the workspace class as fallback.

### Cascade and surface coverage

Apply the following layers in order of increasing priority.

**Base tokens < community theme CSS < explicit inline user preferences**

- Define defaults in `src/app.css` on the document, body and themed roots. Resolve semantic aliases at the surface that consumes them.
- Let the active community stylesheet supply its own surfaces and controls in both modes. Never use high-specificity RGB overrides to force a base palette onto a theme. The default dark desktop task list background applies only without a community stylesheet.
- Apply explicit user choices for corner radius, timeline type scale and accent at the shared roots. Clear the corresponding override on reset. Preserve theme preset values when no override is present.
- Body portals, menus, dialogs, drag previews, mobile Dock and floating actions must inherit the effective mode, active tokens, corner settings and native control scheme outside the workspace tree. Use the shared scrim and shadow tokens. Sign-in, registration, password recovery and OAuth consent must work before settings load. A standalone dark sign-in card uses the card surface and soft boundary.
- Desktop widget snapshots carry the effective mode. Dark defaults use main paper, primary text, success for the timer and danger for overrun. Preserve existing custom colors and the light widget defaults of `#F8F7F3`, `#27231E`, `#5D9B63` and `#B34F47` in that order. Apply the native control scheme to both widget and popover roots.

### Adaptive accents

Offer the accent picker in both modes, including the explicit **主题默认 / Theme default** choice and reset action. An empty preference leaves `--accent-active` and its foreground to the active theme. Store the original selection unchanged.

| Custom accent | Light | Dark |
| --- | --- | --- |
| Color | Original normalized color | Preserve OKLCH hue, clamp L to [0.70, 0.80], multiply chroma by 0.62 |
| Foreground | Choose `#27231E` or `#FFFFFF` according to brightness | `#171717` |
| Lightness minimum / maximum / chroma multiplier | 0 / 1 / 1 | 0.70 / 0.80 / 0.62 |

Use `accentColorInk` for the dark transformation. Derive washes, badges and previews with `color-mix` from `--accent-active`. The legacy RGB triplet cannot represent the transformed color. The picker preview and active controls must use the same transformation. Verify WCAG AA contrast on the rendered foreground and fill, including custom swatches and community themes.

## Annotation Color Usage

NavoPath uses color as annotation, not structure.

The workspace should be built primarily from:

- paper
- ink
- fine rules
- spacing
- typography

Use annotation colors sparingly for the following purposes. Reserve coral for the current time and use the active accent for focus.

- categorization
- focus
- current time
- small status details
- checkbox strokes
- thin annotation rules
- tiny project marks

Do not use project colors as the dominant border treatment for task rows,
schedule blocks, shared controls, or layout containers.

A good workspace color balance is approximately:

- 85% paper and ink
- 10% rules, tonal separation, and muted hierarchy
- 5% annotation color

When in doubt, reduce color strength and let spacing, type, and rules carry the
hierarchy.

## Paper Surfaces

- Dark mode uses a charcoal ground with softened neutral ink and clear surface steps.
- Light mode uses warm ivory paper with charcoal ink.
- Texture is allowed only on large surfaces and must remain extremely subtle.
- Separate regions with whitespace, fine rules, and small tonal shifts.
- Keep the default paper themes free of stacked rounded cards, glass effects, neon glow, colored shadows and decorative gradients on controls.
- Paper feeling should come from layout, rules, quiet surfaces, and typography, not from heavy decoration.

### Dark Mode Tokens And Contrast

Warm Editorial Paper uses warm ivory surfaces and brown ink. Zero-Tint Neutral Charcoal keeps **R = G = B** for default surfaces, text, neutral rules and interaction accents. Reserve chromatic cues for status, time, project identity and user choices.

The dark shell is the base. Six successive levels distinguish main paper, the desktop task list and project tree, alternating hour bands, cards, raised panels and the selected or hovered surface.

| Semantic role | Token | Warm Editorial Paper | Zero-Tint Neutral Charcoal |
| --- | --- | --- | --- |
| Shell | `--bg-app` | `#F5F1E8` | `#171717` |
| Main paper and timeline | `--surface-main`, `--timeline-paper` | `#F8F7F3` | `#1E1E1E` |
| Desktop task list and project tree | `--candidate-panel-bg` | Falls back to main paper | `#212121` |
| Alternating hour bands | `--bg-app-soft`, `--timeline-hour-band` | `#EFECE4` | `#232323` |
| Task rows, scheduled blocks, settings cards | `--surface-card` | `#FFFFFF` | `#262626` |
| Dialogs, drawers, Navo AI and details | `--surface-raised` | `#FCFBF8` | `#2C2C2C` |
| Hover and single selection | `--surface-tint` | `#EEEBE3` | `#343434` |
| Primary text and header ink | `--text-main`, `--header-fg` | `#27231E` | `#ECECEC` |
| Secondary text and header labels | `--text-muted`, `--header-fg-muted` | `#665E53` | `#A0A0A0` |
| Low-emphasis detail | `--text-faint` | `#877E72` | `#737373` |
| Dividers | `--border-subtle` | `#E7E2D8` | `rgba(255, 255, 255, 0.07)` |
| Panel and control edges | `--border-soft` | `#D4CCC0` | `rgba(255, 255, 255, 0.12)` |
| Field background | `--input-bg` | `#FCFBF8` | `#222222` |
| Field edge | `--input-border` | `#CFC6B9` | `rgba(255, 255, 255, 0.16)` |
| Header | `--header-bg` | `#F5F1E8` | `rgba(23, 23, 23, 0.96)` |
| Header divider | `--header-border` | `rgba(88, 77, 61, 0.14)` | `rgba(255, 255, 255, 0.07)` |
| Default accent | `--accent-active` | `#584D3D` | `#D4D4D4` |
| Default accent channels | `--accent-rgb` | `88, 77, 61` | `212, 212, 212` |
| Ink on accent | `--accent-on` | `#FFFFFF` | `#171717` |
| Danger | `--danger-ink`, `--danger`, `--color-danger`, `--df-danger` | `#B44B42` | `#E08C85` |
| Warning | `--warning-ink` | `#9A6B19` | `#D1B474` |
| Success and completion | `--color-success`, `--paper-complete` | `#537E4B` | `#8DB884` |
| Current time | `--navo-coral` | `#D7816A` | `#D48977` |
| Time label ink | `--coral-on` | `#27231E` | `#171717` |
| Scrim | `--backdrop-scrim` | `rgb(39 35 30 / 16%)` | `rgb(0 0 0 / 50%)` |
| Soft shadow | `--shadow-soft` | `0 12px 28px rgba(39, 35, 30, 0.10)` | `0 18px 44px rgba(0, 0, 0, 0.42)` |
| Floating shadow | `--paper-float-shadow` | `0 20px 48px rgba(39, 35, 30, 0.16)` | `0 22px 52px rgba(0, 0, 0, 0.52)` |

Dark project marks preserve hue, clamp OKLCH L to [0.60, 0.72] and multiply chroma by 0.50. Preserve the saved color and light rendering. Use secondary ink for project labels. High, medium, low and normal or unset priority marks use `#C9857C`, `#C4A96E`, `#8BA3B3` and `#8B877E`, respectively.

Require 4.5:1 for normal text and 3:1 for large text, essential icons, meaningful boundaries and focus indicators. Check the actual composited pair. Faint ink and translucent separators are insufficient as the only cue for required information. Use stronger ink where needed. Keep the 2px focus outline offset, visible and free of glow.

Alternate main paper and the hour-band token. Keep the coral line at `z-index: 5` above scheduled tasks and collapsed overlap groups, but below active drag previews. It must not capture pointer input. Use primary ink on card paper for light quick add and on the shell for dark quick add, with a soft edge. Filled confirmation actions use the accent foreground. Distinguish disabled controls through fill, ink and interaction state.

## Paper Expression

Paper feeling must come from spacing, rules, quiet surfaces, typography, and
restrained annotation color. It must not depend on heavy skeuomorphic decoration.

The core app workspace should avoid literal notebook or scrapbook styling.

Allowed:

- warm light paper or neutral dark paper
- subtle large-surface texture
- fine ruled lines
- quiet row rhythm
- editorial date typography
- restrained annotation marks
- thin paper-like borders

Avoid:

- binder holes
- torn paper labels
- tape stickers
- stitched notebook seams
- heavy paper grain
- scrapbook decoration
- excessive handwritten effects
- decorative aging, stains, or fake physical artifacts

The interface should feel calm, precise, and software-native, not like a scanned
notebook.

## Typography

- Editorial display type is used for dates, major headings, and selected task titles where the current typography setting permits it.
- Sans-serif type is used for controls and dense operational information.
- Monospace type is reserved for times, indices, compact metadata, and technical labels.
- Button labels stay concise and use medium or semibold weight.
- Do not use display type for operational buttons.
- Do not use strong handwritten styling for operational UI.
- Chinese and English text must remain readable without clipping.
- Editorial typography should create hierarchy, not decoration.

## Workspace Patterns

The main app workspace is the most important expression of the NavoPath style.

It should feel like a quiet paper planner for turning candidate tasks into an
executable day.

The workspace is not a generic card dashboard, project board, or SaaS task
manager.

### Candidate Task List

The candidate list is a compact task sheet with individually bounded task blocks, not a stack of large cards.

Candidate tasks remain individually recognizable task blocks on paper, using subtle borders and compact row geometry.

Use:

- row rhythm
- whitespace
- fine separators
- subtle paper backgrounds
- small annotation marks
- restrained checkbox states
- muted metadata

Avoid:

- thick colored card borders
- nested group-card and task-block surfaces
- large filled task containers
- saturated project outlines
- colored shadows
- strong hover surfaces
- hover lift or scale

Project color may appear only as:

- a 2px left rule
- checkbox stroke
- tiny project dot
- subtle text accent
- very faint hover wash

Candidate rows should remain visually quieter than scheduled timeline items.
The candidate list is a staging area, not the primary execution surface.

Task groups provide hierarchy, not another surface: keep group headers on the paper plane and let each task block own its single subtle border and background. Never wrap task blocks in a second bordered or filled group card.

Task checkboxes inherit `--radius-detail`, derived as one quarter of the shared workspace/card radius. Do not hard-code checkbox corner values. Group headers, task titles, duration metadata, scheduling actions, and inline add controls must share stable alignment.

Reading selection and its Add Reading action use the same control height and baseline. The bottom quick-add input, project picker, and submit action follow the same control geometry; use 38px desktop controls and at least 44px for coarse-pointer targets.

Action menus use one quiet panel outline and the shared row divider. Core
header actions use the shared icon
registry. Plugin entries use one unboxed 36px icon button with a 20px, 1.8px
stroke icon, a localized accessible name, and a hover title for context. Plugin
icons follow the NavoPath mark in their default install order; users can drag
or keyboard-reorder them, and the saved order persists. Weather uses the current
condition icon; running timers add a small status dot. The product wordmark
follows the active text theme.

Single-choice controls share the settings navigation's moving highlight.
Execute/Planning tabs, timeline ranges, planning views, and settings subtabs
keep their current selected text treatment while one quiet surface slides
between options in about 200ms. Respect reduced-motion preferences and retain
pressed/current semantics for keyboard and assistive technology.

Keep the Tasks header and its bottom rule at a fixed position within each
layout when switching views, regardless of the title or available actions.

### Schedule Timeline

The schedule timeline is the primary execution surface.

It should feel like ruled paper with precise time structure.

Use:

- thin horizontal time rules
- subtle vertical time axis
- muted hour labels
- generous whitespace
- clear but quiet current-time indication
- low-contrast grid structure

Avoid:

- heavy grid lines
- high-contrast time bars
- calendar blocks that feel like dashboard widgets
- saturated colored rectangles
- thick project-colored outlines

The timeline should communicate time through structure first, color second.

### Scheduled Blocks

Scheduled items should feel like annotated time regions on ruled paper, not
draggable dashboard widgets.

Use:

- card paper with restrained project marks and optional user-selected task fills
- 1px borders
- subtle left or top annotation rules
- restrained checkbox accents
- calm text hierarchy
- muted metadata when needed

Avoid:

- thick project-colored outlines
- large saturated block fills
- heavy rounded cards
- colored shadows
- glow
- hover lift
- scale animations

Large scheduled blocks must not become visually heavy. Longer duration should
be shown by vertical space, not by stronger color.
Scheduled titles stay inside their time blocks and truncate before they collide
with metadata or project labels. Next-step text remains in the text flow without
an extra badge border.

### Current Time Indicator

Use the theme’s coral token for the current time. Keep the marker precise.

Use:

- a thin coral rule
- a small time label when shown, with the corresponding coral foreground
- a small dot or pointer only when useful

Avoid:

- thick alert bars
- bright red status styling
- large attention-grabbing markers

The current-time line should guide the eye without dominating the schedule.

### Workspace Controls

Workspace actions such as planning suggestions, add task, filters, and compact
tools should remain visually quiet in both modes.

Use:

- transparent or lightly tinted ordinary actions, with subtle edges for distinct control surfaces
- concise labels
- small line icons
- active theme variables

Avoid:

- filled capsules
- large pill buttons
- hard-coded purple or lime
- gradients
- glow
- hover lift
- decorative icon containers

Controls should never compete visually with the timeline or task content.

## Button Language

**Ordinary buttons are borderless at rest.** Quick add, floating actions, detail controls and Navo AI suggestions may use a soft structural edge. Use typography, semantic icons, spacing and quiet fills for hierarchy. A focus ring, selected-state indicator or forced-colors boundary is a state/accessibility affordance, not a persistent decorative border. This rule does not remove the track from switches or structural boundaries from fields, task blocks, and panels.

### Primary Annotation

Use for the single most important action in a local context, such as Add, Save,
Register, or Apply.

- Use a quiet accent tint for inline actions. A filled sign-in or confirmation button pairs `--accent-active` with `--accent-on`.
- Avoid hard-coded brand fills that bypass the active accent.
- No gradient, glow, colored shadow, or hover lift.
- Primary controls should still feel like paper annotations, not SaaS buttons.

### Secondary Text

Use for cancel, navigation, filters, and low-priority actions.

- Default to text or an icon on a transparent surface. Preserve the shared structural exceptions above.
- Hover may add a light fill or change ink; it should not introduce a border.
- Keep ordinary secondary actions compact and use the shared control radius.
- Keep secondary controls visually quiet.

### Icon Tool

Use for compact workspace tools, close controls, arrows, and utility actions.

- Inline icon actions and close buttons are borderless at rest. Keep their target the same size even when the visible glyph is small.
- Hover may use a faint annotation wash; no added stroke.
- Icon-only touch targets remain at least 34px on desktop and 44px on touch layouts.
- Icons should be line-based, quiet, and functional.
- Do not use emoji as substitute icons.

### Toggle And Tab

- Option lists, tabs, and view switchers use the shared `ui-choice-list` / `ui-choice-item` pattern.
- Selected state uses a low-contrast neutral highlight and an explicit state cue where needed; no outline on unselected actions or decorative partial borders.
- Keep selection fills neutral. Accent colors remain annotations and focus indicators, not structural fills.
- Avoid hard or saturated filled capsules. Selection should stay quiet, readable, and visible through both shape and tone.
- On/off switches retain their dedicated switch treatment and do not use the option-list row pattern.

### Danger

- Use danger ink, a clear action label and, for a primary destructive action, a restrained tint. Do not substitute a red outline for clarity or confirmation.
- Do not use a bright solid red control.
- Destructive actions must remain clearly distinguishable from normal actions.
- Danger states must remain accessible, but not visually loud.

## Interaction States

- Default transitions: `150-180ms`, using the shared paper easing curve.
- Single-choice lists may use one shared neutral highlight that follows the selected row over the `240ms` layout duration; retain static selected fills when animation is unavailable or reduced motion is preferred.
- Button hover: ink color or annotation wash, with unchanged geometry and no added stroke.
- Active: `translateY(1px)` only.
- Keyboard focus-visible: a 2px theme focus ring with a clear offset. Keep it distinct from any resting treatment and visible in light, dark and forced-colors modes.
- Disabled controls use subdued, readable ink and a `not-allowed` cursor. A distinct surface can convey the disabled state at full opacity.
- Loading: quiet ink-opacity breathing; never glow, bounce, or spin purely for decoration.
- Respect `prefers-reduced-motion`.
- Keep buttons and cards flat. No hover lift, scale, bloom, neon, or decorative bounce. Only transient feedback may scale as described below.

## Accessibility And Responsive Rules

- Keep readable contrast in both paper themes and all custom accents.
- Do not communicate state with color alone; use rules, labels, icons, or shape.
- Mobile touch targets must be at least 44px.
- Preserve visible keyboard focus.
- Keep labels readable in Chinese and English without clipping.
- Dense task and timeline layouts must remain legible at smaller widths.
- Annotation color must never be the only signal for priority, selection, or completion.

## Interface Copy

Apply these rules to new or changed application views, dialogs, settings,
official plugin surfaces, and widgets.

- Give each visible string a job: identify a control or result, distinguish
  items, explain a consequence, or give the user a next step. Remove slogans,
  decorative numbering, repeated labels, and descriptions that restate a
  heading or control. Keep Chinese and English equally concise.
- If removing copy makes the next step unclear, move the existing action next
  to the relevant content, group related controls, or clarify the selected
  state. Empty states show what is empty and an action when one is available.
  Put instructions for non-obvious gestures in the onboarding step that
  teaches them. Keep contextual feedback during the gesture.
- Keep information needed for a decision where it applies: field names,
  units, dates, errors and recovery steps, conflicts, permission scope,
  destructive consequences, and undo. Use stable accessible names, native
  controls, programmatic states, and live status where appropriate. The
  primary action must be discoverable by keyboard, touch, and in the
  accessibility tree.
- Reuse the existing component, navigation target, and action handler
  when the interaction already exists. Remove unused strings and selectors
  after checking their other callers. Verify the same user flow and agent
  entry point after the layout changes.

On Statistics, put the view switcher in the title bar and the filter next to Close.
Lead with the result and its unit; a label such as “Measured time” replaces a
paragraph explaining that planned time is not measured time. Expand source or
calculation details on demand; leave errors and important consent visible.

Use the Tasks empty state with its nearby add action, the Planning view
settings link to plugin management, and the current AI conversation row
as references for these patterns.

## Product Site And Portfolio Interfaces

Product-site, authentication, and portfolio pages may use stronger editorial
composition than the core app workspace, but they must still follow the same
paper, ink, and annotation principles.

- Use brand color with restraint.
- Avoid generic SaaS landing-page gloss.
- Avoid glassmorphism, neon effects, gradient-heavy buttons, and decorative shadows.
- Product and portfolio pages should feel connected to the core planner, not like a separate brand.

## Forbidden Patterns

- Hover lift or scale.
- Neon or bloom effects.
- Colored drop shadows.
- Gradient button fills.
- Fully filled accent capsules for tabs and toggles.
- Bottom-only or partially wrapped selected states for option lists, tabs, and view switchers.
- Hard-coded purple/lime on shared application controls.
- Hard-coded structural tints that override the active palette. Use the semantic paper and surface tokens.
- Emoji used as substitute icons.
- Thick colored outlines on candidate task rows.
- Nested group-card and task-block stacks.
- Large saturated schedule blocks.
- Project color used as the main structural border.
- Hard-coded surface colors in high-specificity rules that override community CSS.
- Saving a device’s resolved system appearance as an account preference.
- Dashboard-style task widgets.
- Overly literal notebook decoration in the core workspace.
- Torn-paper labels in primary app navigation.
- Binder holes, tape, stickers, or scrapbook effects in the main planner.
- Strong handwritten styling for operational UI.
- Any visual treatment that makes the app feel more like a themed dashboard than a quiet paper planner.

## Design Checklist

Before adding or changing a control:

1. Identify whether it is Primary Annotation, Secondary Text, Icon Tool, Toggle/Tab, or Danger.
2. Confirm it reads the correct local or active theme variables.
3. Verify ordinary buttons are borderless at rest, structural edges are quiet and keyboard focus is unmistakable. Check hover, active, disabled and loading states.
4. Confirm there is no glow, gradient, scale, colored shadow, or hover lift.
5. Verify desktop and mobile target sizes.
6. Check both modes and System, accent customization and reset, community themes, and reduced motion.
7. Confirm project color is used as annotation, not structure.
8. Confirm candidate tasks remain distinct compact blocks without nested group surfaces.
9. Confirm scheduled blocks read as annotated time regions, not dashboard widgets.
10. Confirm that the workspace retains its editorial hierarchy.
11. Check cold startup, system changes on two devices, authentication, body portals, mobile controls, desktop window backgrounds and widget defaults.
12. Verify that enabled Navo AI and add actions are available in day, three-day, week and month views. While Navo AI is open, keep its send button unobstructed.

## Shared UI Tokens And Primitives

Base tokens and theme scopes live in `src/app.css`. Shared controls live in
`src/components/UiPrimitives.tsx` and `src/ui-primitives.css`. New application
controls should use these tokens and primitives instead of adding page-level
visual values.

| Token group | Canonical values |
| --- | --- |
| Spacing | `4 / 8 / 12 / 16 / 24 / 32px` (`--space-1` to `--space-6`) |
| Radius | Active theme radius for cards and overlays, shared action radius for controls, quarter radius for details |
| Icon and touch size | icon `16px`; desktop hit area `34px`; touch target `44px` |
| Motion | instant `90ms`, fast `140ms`, base `180ms`, layout `240ms` |
| Borders | `--border-subtle` for separators, `--border-soft` for panels and structural controls, `--input-border` for fields, and a distinct keyboard focus ring. |

### Border Semantics

- Task group containers remain borderless. Candidate task blocks may use one subtle outline and paper surface; avoid wrapping them in a second group surface.
- Inputs, popovers, and modals may use a subtle or default border to express structure.
- Workspace dropdowns use the same raised paper, text, radius, quiet edge,
  shadow and option density as the task right-click menu. Use
  `navo-menu-surface` / `navo-menu-option` for new custom choice lists
  rather than adding a second wrapper or outlining each row. Ordinary
  selects remain semantic HTML controls: style their native picker when
  supported, and keep the operating system's usable fallback otherwise.
  Escape dismisses the picker before its containing drawer.
- Contiguous menu options and rows on a shared surface are borderless. Use one
  `1px` line in `--border-subtle` per boundary, with no extra line above the first
  row or below the last. Use `ui-divided-list` for stacked rows and apply the
  same single-divider rule to horizontal groups.
- Hover and selection in these lists use a subtle background or text change.
  Keep the keyboard focus ring on the focused control.
- Inline project creation uses an underlined name field with an accent-colored
  underline on focus. Center the shared check icon in a borderless button and
  align its drawn strokes with the vertical center of the field and optional
  color swatch.
- Selected and drag-and-drop states may use the active accent as a one-pixel ring.
- Do not use a persistent outline to signal that an action is clickable. Use a clear label or icon, consistent interaction feedback and a sized target. A visible boundary in a high-contrast mode may be necessary.

### Shared Component Rules

- Compose existing components and tokens across views and screen sizes. Keep
  shared geometry, typography, icons, focus, and interaction states in the
  component that owns them. Express layout differences through composition or
  an existing variant. Follow the [reuse-first implementation rules](AGENTS.md#reuse-first-ui-implementation)
  when extending or replacing a shared component.
- Use `Button`, `IconButton`, `CloseButton`, `Input`, `Surface`, `Divider`, `Popover`, and `Modal` for shared controls.
- All close actions use the Lucide `X` icon through `CloseButton`; do not add a new close selector or a text `×`/`✕` implementation.
- Buttons may change ink or use a faint wash on hover; do not add a stroke or change geometry. Active state is limited to `translateY(1px)`.
- Focus-visible uses the shared focus ring. Disabled controls retain a readable label and expose their disabled state.
- `TaskBlock` remains the shared task structure for candidate tasks, planning tasks, and timeline blocks. `SettingsControls` composes the shared button, input, and divider primitives.

### Workspace tool panels

- A workspace toolbar has one active panel at a time. A second activation of the same entry closes its panel. Activating another entry replaces the current panel. Running timers and plugin data follow their own lifecycle.
- The host owns panel bounds, scrolling, the backdrop, and the selected outline. Use the shared workspace panel treatment on wide and compact layouts. Use the shared panel width in landscape and the available width in portrait. Keep toolbar launchers reachable. Hide desktop floating add and Navo AI actions while the chat panel is open or closing. Reserve the enabled AI entry during startup and allow interaction after plugin activation.
- Use one rectangular selected outline on the launcher. The host draws the launcher from the plugin’s icon and status data. Settings pages and Tasks views use their existing navigation surfaces.
- Each plugin registers one workspace page with `ui.registerPage`. The host mounts that content in both orientations. The portrait More button opens an anchored launcher menu above the dock. Use fluid widths, allow content to wrap, and return cleanup when mounting listeners or resources. Leave viewport positioning and opening state to the host.

### Settings and motion ownership

- Keep core settings and dynamically contributed plugin settings in one navigation surface. Show one entry per enabled configurable plugin, keyed by owner. The plugin management page owns install, enable, update and permissions; direct settings links open the same native/declarative/custom content. Add plugins follows the plugin settings list and uses the existing market. Compact layouts use the same entries on the settings home.

- Center the content column in the available settings pane (maximum 620px), not the entire workspace. Keep category titles and rows aligned, with stable header actions and close affordance. Use container width for complex control wrapping. Batch extension updates expose actual processed counts, preserve individual controls and report failures for retry.

- Workspace cards, controls, and overlays read the same radius from Appearance. Resolve the saved radius per theme and preset through `themeCorners`. Every appearance preset defaults to 32 px except Retro 98, which defaults to 0 px. Existing 64 px settings move to 32 px once on upgrade, and other custom values remain unchanged. The range is 0–64 px, extended to 80 px for glass surfaces. Small details such as checkbox corners use one quarter of that value. Circular indicators and edge-to-edge joins retain their geometry.

- Settings primitives own `src/components/SettingsControls.css`; pages compose them without redefining row typography or geometry. Settings navigation, section titles and controls use the sans-serif operational font; monospace is reserved for time and numeric metadata.
- Setting rows use 14px labels, 12px supporting text, 56px minimum height and shared spacing tokens. Narrow rows respond to the content container, placing wide controls below their description.
- Every top-level semantic settings section and standalone disclosure uses the same quiet surface, 1px border, external 13px headings (when needed), 16px insets and 24px separation. The DOM hierarchy owns the surface: nested sections and disclosures use flat subsections without an extra border, background or inset, even inside mounted plugin content. Legacy plain/grouped arguments cannot change this contract. Page-level tools and status text remain outside frames. Settings groups, navigation, ordinary fields, buttons and overlays inherit the same workspace R; do not derive settings-only radius ratios. CSS naturally constrains curvature by element dimensions. Keep workspace and task geometry unchanged; switch tracks, knobs and color swatches retain functional circular geometry. Align all section labels, use a shared 220px maximum field column, and reserve the trailing switch independently of wrapping plugin actions. Core settings, plugin preferences and theme management share the same primitives. Prefer the visible workspace as live feedback; use small inline examples only for effects that cannot be observed directly. Align selects, numeric inputs and color controls along the same edge. Put units inside their fields and show color swatches alongside their hex values.
- Keep pending button labels stable and expose `aria-busy` through `Button.pending`; status details belong in the existing live status region.
- Candidate completion keeps the checked state visible before the row folds away over 320ms. Reduced motion commits immediately.
- Use `/dev/ui-review.html` during development to inspect the actual shared controls in light/dark themes and both languages. This page is excluded from the production entrypoints.

## Motion system

- Use the sampled damped oscillator in `motion.ts` with CSS `linear()` and the paper easing fallback. Smooth is critically damped with zero bounce. Settings disclosures use it for reversible grid height, chevron rotation, opacity and a 4px offset (320ms Standard, 340ms Rich). Release clipping once open. Search waits for every enclosing panel to settle before focusing and scrolling.
- Reserve spring scale for transient action banners and save feedback. Pop enters from 0.88 and 8px below over 390/420ms. Overshoot is 20/24% of the 0.12 travel, or 2.4/2.88% of final size. Smooth exits to 0.90 and 4px below in 190ms. Anchor scale at the dock edge and center independently. Off and system reduced motion switch immediately.
- Never lift or scale buttons or cards on hover. Never scale, rotate or bounce tasks during drag or reordering. Decorative bounce remains prohibited.

- Keep the established 90/140/180/240/320/520ms tokens and shared paper easing. Device-local Off, Standard and Rich preferences never override system reduced motion.
- Animate committed task layout changes only: exact presentation keys first, unique shared task identity second. Different scheduled occurrences retain distinct keys.
- Task block visual invariance is mandatory: preserve the actual TaskBlock DOM/CSS context, font, checkbox and actions, engagement stripe, colors, borders, radius, size and spacing throughout drag and layout motion. Use translation on original elements for displacement; never use a reconstructed text card or detached task clone for reflow. Logical drag geometry is read without temporary translation; cancel visual effects on interruption. No layout motion may block persistence.
- Standard uses 240ms layout motion and at most 12 simultaneous changes; Rich uses 320ms and at most 24. Larger batches settle without movement. Avoid decoration, hover lift and bouncing. When target representations differ in size, settle directly into the native target layout; never scale, rotate, dim or restyle a task block as a motion effect. Drag source placeholders and actual user-driven resizing remain separate interaction states.
- Existing navigation, popovers, task drag preview, selection indicator and task operation undo remain canonical. New motion should compose with them rather than introduce parallel systems.
