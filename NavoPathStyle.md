# NavoPath Style

This document is the source of truth for visual design work in the NavoPath
repository. Read it before changing application, product-site, authentication,
or portfolio interfaces.

## Design Position

NavoPath is an editorial planning tool, not a generic SaaS dashboard.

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

- Keep the existing product artwork in production and desktop prereleases. Use the approved standalone N and English combination wordmark in `assets/brand/v1.0/` for the stable NavoPath 2.0 cutover. Preserve their outlines, proportions, transparent exterior and palette, and use the approved inverse asset on dark surfaces. See the [Notion Brand V1.0 specification](https://app.notion.com/p/4293b677169a81849f22eabfbe2b0f53).
- Core palette: brown `#584D3D`, sage `#7EA172`, coral `#D7816A`, aubergine `#0F0326`, and neutral paper `#F8F7F3`.
- Light mode uses charcoal `#27231E` as the primary text and ink color. It is not a large filled accent.
- Dark mode uses a graphite interface with softened white text and a fixed muted-stone interaction accent.
- Execute coral `#D7816A`, Planning sage `#7EA172`, and custom project colors remain data markers; they do not tint dark-mode controls or large surfaces.
- Keep the current-time marker coral as a small temporal cue; dark interaction emphasis remains muted stone.
- Shared application controls must use the active page theme variables, especially `--accent-active`, rather than hard-coded purple or lime.
- Light mode uses charcoal ink on warm soft-white paper.
- Dark mode uses softened neutral ink on layered charcoal surfaces.
- Legacy purple and lime remain optional custom accents only.
- Product and portfolio pages map their local accent variables to the shared interaction tokens.

## Annotation Color Usage

NavoPath uses color as annotation, not structure.

The workspace should be built primarily from:

- paper
- ink
- fine rules
- spacing
- typography

Accent and project colors should be used sparingly for:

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
- Avoid stacked rounded cards, glassmorphism, neon glow, colored shadows, and decorative gradients on controls.
- Paper feeling should come from layout, rules, quiet surfaces, and typography, not from heavy decoration.

### Dark Mode Tokens And Contrast

Dark-mode surfaces use this graphite hierarchy:

- App ground: `#080808`
- Subtle ground: `#0C0C0C`
- Main surface: `#101010`
- Task/card surface: `#141414`
- Raised surface: `#191919`
- Primary text: `#D9D6CF`
- Secondary text: `#B1AEA7`
- Supporting text: `#898781`
- Subtle rule: `#2A2A2A`
- Interactive control boundary: `#555452`
- Interaction accent: muted stone `#A9A49B`, with `#1B1B1B` text on accent-filled actions
- Alert text: muted rose `#B58F88`; priority marks use subdued rose, sand and slate.
- Project display colors retain their hue with 45% of their original OKLCH chroma
  and lightness constrained to 0.55–0.68. Saved colors and light-mode rendering
  remain unchanged. Project names use secondary text rather than saturated ink.
- The current-time cue uses muted coral `#9C7C72`.

Normal text must meet WCAG AA contrast of at least 4.5:1. Large text, meaningful
control boundaries, icons, and focus indicators must reach at least 3:1. Keyboard
focus uses a 2px muted-stone outline with a visible offset, without a glow. Keep muted
text readable; do not use opacity alone to communicate a disabled or secondary state.

Dark mode preserves the light-mode page geometry, task order, candidate grouping,
desktop panel layering, resize handle, and timeline scale. The two themes share the
same layout and pointer interactions; theme switching changes their visual tokens.
Use graphite surfaces, fine neutral rules, and very subtle alternating hour bands to
retain the timeline's time structure. Dark hour bands alternate between the subtle
ground and main surface. Surface tints use `--surface-tint`, mapped to the raised
surface in dark mode, rather than mixing foreground text into large backgrounds.
Candidate groups keep their headers and
project-color markers. Schedule blocks use the raised surface with restrained
project-color edges; project colors remain data markers and do not fill large areas.
Keep the current-time line behind scheduled blocks so it never obscures their labels.

The dark interaction accent is fixed muted stone. Avoid pure-white control fills,
bright outlines, and neon glows. Saved custom accent values remain
stored and resume in light mode; hide accent selectors while dark mode is active.
Invert the original top-left product mark in dark mode, preserving its internal
light and dark details so its outline stays legible without becoming a solid-white shape.
The Execute quick-add action uses a white fill with black text in light mode and a
black fill with white text in dark mode. Keep its fill distinguishable from the surrounding surface when disabled without adding a decorative border, and use a pointer cursor on hover.

## Paper Expression

Paper feeling must come from spacing, rules, quiet surfaces, typography, and
restrained annotation color. It must not depend on heavy skeuomorphic decoration.

The core app workspace should avoid literal notebook or scrapbook styling.

Allowed:

- warm paper-like surfaces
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

- very light project-tinted fills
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

The current time indicator may use coral, but it must stay editorial and
precise.

Use:

- a thin coral rule
- a small time label
- a small dot or pointer only when useful

Avoid:

- thick alert bars
- bright red status styling
- large attention-grabbing markers

The current-time line should guide the eye without dominating the schedule.

### Workspace Controls

Workspace actions such as planning suggestions, add task, filters, and compact
tools should appear as light editorial controls.

Use:

- transparent or lightly tinted button surfaces, with no outline at rest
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

**Default: no visible button outline.** Use typography, semantic icons, spacing and quiet fills for hierarchy. A focus ring, selected-state indicator or forced-colors boundary is a state/accessibility affordance, not a persistent decorative border. This rule does not remove the track from switches or structural boundaries from fields, task blocks, and panels.

### Primary Annotation

Use for the single most important action in a local context, such as Add, Save,
Register, or Adopt.

- Use a quiet active-accent paper tint with readable ink, without a surrounding stroke.
- Never use a fully filled purple/lime rectangle.
- No gradient, glow, colored shadow, or hover lift.
- Primary controls should still feel like paper annotations, not SaaS buttons.

### Secondary Text

Use for cancel, navigation, filters, and low-priority actions.

- Use text or an icon on a transparent surface, with no border at rest.
- Hover may add a light fill or change ink; it should not introduce a border.
- Keep ordinary secondary actions compact and use the shared control radius.
- Keep secondary controls visually quiet.

### Icon Tool

Use for compact workspace tools, close controls, arrows, and utility actions.

- Icon actions and close buttons are borderless at rest. Keep their target the same size even when the visible glyph is small.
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
- Disabled: reduced opacity, no decorative effects, and a `not-allowed` cursor.
- Loading: quiet ink-opacity breathing; never glow, bounce, or spin purely for decoration.
- Respect `prefers-reduced-motion`.
- Do not use scale, hover lift, bloom, neon, or decorative bounce.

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
- Lavender or purple-tinted structural surfaces; new light-mode UI must inherit neutral paper surfaces from `--timeline-paper` or `--surface-main`.
- Emoji used as substitute icons.
- Thick colored outlines on candidate task rows.
- Nested group-card and task-block stacks.
- Large saturated schedule blocks.
- Project color used as the main structural border.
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
3. Verify buttons are borderless at rest, primary actions are distinguishable by a quiet fill, and keyboard focus is unmistakable. Check hover, active, disabled and loading states.
4. Confirm there is no glow, gradient, scale, colored shadow, or hover lift.
5. Verify desktop and mobile target sizes.
6. Check dark/light themes, Execute/Planning accents, and reduced motion.
7. Confirm project color is used as annotation, not structure.
8. Confirm candidate tasks remain distinct compact blocks without nested group surfaces.
9. Confirm scheduled blocks read as annotated time regions, not dashboard widgets.
10. Confirm the interface feels like clean paper software, not a literal notebook or generic SaaS dashboard.

## Shared UI Tokens And Primitives

The token layer lives in the `:root` block of `src/app.css`; shared controls live in
`src/components/UiPrimitives.tsx` and `src/ui-primitives.css`. New application
controls should use these tokens and primitives instead of adding page-level
visual values.

| Token group | Canonical values |
| --- | --- |
| Spacing | `4 / 8 / 12 / 16 / 24 / 32px` (`--space-1` to `--space-6`) |
| Radius | control `4px`, card `8px`, overlay `12px`, round `999px` |
| Icon and touch size | icon `16px`; desktop hit area `34px`; touch target `44px` |
| Motion | instant `90ms`, fast `140ms`, base `180ms`, layout `240ms` |
| Borders | `subtle` for inputs and separators, `default` for overlays, `strong` for structure/state, and `focus` for keyboard focus. Buttons have no visible stroke at rest. |

### Border Semantics

- Group containers remain borderless. Candidate task blocks may use one subtle outline and paper surface; avoid wrapping them in a second group surface.
- Inputs, popovers, and modals may use a subtle or default border to express structure.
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
- Focus-visible uses the shared focus ring. Disabled controls reduce opacity and retain a readable label.
- `TaskBlock` remains the shared task structure for candidate tasks, planning tasks, and timeline blocks. `SettingsControls` composes the shared button, input, and divider primitives.

### Workspace tool panels

- A workspace toolbar has one active panel at a time. A second activation of the same entry closes its panel. Activating another entry replaces the current panel. Running timers and plugin data follow their own lifecycle.
- The host owns panel bounds, scrolling, the backdrop, and the selected outline. Use the shared workspace panel treatment on wide and compact layouts. Landscape uses a right-hand panel up to 560 px wide. Portrait uses the available width. Keep the active layout's launchers outside the panel and backdrop so they remain clickable.
- Use one rectangular selected outline on the launcher. The host draws the launcher from the plugin’s icon and status data. Settings pages and Tasks views use their existing navigation surfaces.
- Each plugin registers one workspace page with `ui.registerPage`. The host mounts that content in both orientations. The portrait More button opens an anchored launcher menu above the dock. Use fluid widths, allow content to wrap, and return cleanup when mounting listeners or resources. Leave viewport positioning and opening state to the host.

### Settings and motion ownership

- Keep core settings and dynamically contributed plugin settings in one navigation surface. Show one entry per enabled configurable plugin, keyed by owner. The plugin management page owns install, enable, update and permissions; direct settings links open the same native/declarative/custom content. Add plugins follows the plugin settings list and uses the existing market. Compact layouts use the same entries on the settings home.

- Center the content column in the available settings pane (maximum 620px), not the entire workspace. Keep category titles and rows aligned, with stable header actions and close affordance. Use container width for complex control wrapping. Batch extension updates expose actual processed counts, preserve individual controls and report failures for retry.

- Workspace cards, controls, and overlays read the same radius from Appearance. The radius is adjustable from 0–64 px, with a default of 32 px. Small details such as checkbox corners use one quarter of that value. Circular indicators and edge-to-edge joins retain their geometry.

- Settings primitives own `src/components/SettingsControls.css`; pages compose them without redefining row typography or geometry. Settings navigation, section titles and controls use the sans-serif operational font; monospace is reserved for time and numeric metadata.
- Setting rows use 14px labels, 12px supporting text, 56px minimum height and shared spacing tokens. Narrow rows respond to the content container, placing wide controls below their description.
- Every top-level semantic settings section and standalone disclosure uses the same quiet surface, 1px border, external 13px headings (when needed), 16px insets and 24px separation. The DOM hierarchy owns the surface: nested sections and disclosures use flat subsections without an extra border, background or inset, even inside mounted plugin content. Legacy plain/grouped arguments cannot change this contract. Page-level tools and status text remain outside frames. Settings groups, navigation, ordinary fields, buttons and overlays inherit the same workspace R; do not derive settings-only radius ratios. CSS naturally constrains curvature by element dimensions. Keep workspace and task geometry unchanged; switch tracks, knobs and color swatches retain functional circular geometry. Align all section labels, use a shared 220px maximum field column, and reserve the trailing switch independently of wrapping plugin actions. Core settings, plugin preferences and theme management share the same primitives. Prefer the visible workspace as live feedback; use small inline examples only for effects that cannot be observed directly. Align selects, numeric inputs and color controls along the same edge. Put units inside their fields and show color swatches alongside their hex values.
- Keep pending button labels stable and expose `aria-busy` through `Button.pending`; status details belong in the existing live status region.
- Candidate completion keeps the checked state visible before the row folds away over 320ms. Reduced motion commits immediately.
- Use `/dev/ui-review.html` during development to inspect the actual shared controls in light/dark themes and both languages. This page is excluded from the production entrypoints.

## Motion system

- Keep the established 90/140/180/240/320/520ms tokens and shared paper easing. Device-local Off, Standard and Rich preferences never override system reduced motion.
- Animate committed task layout changes only: exact presentation keys first, unique shared task identity second. Different scheduled occurrences retain distinct keys.
- Task block visual invariance is mandatory: preserve the actual TaskBlock DOM/CSS context, font, checkbox and actions, engagement stripe, colors, borders, radius, size and spacing throughout drag and layout motion. Use translation on original elements for displacement; never use a reconstructed text card or detached task clone for reflow. Logical drag geometry is read without temporary translation; cancel visual effects on interruption. No layout motion may block persistence.
- Standard uses 240ms layout motion and at most 12 simultaneous changes; Rich uses 320ms and at most 24. Larger batches settle without movement. Avoid decoration, hover lift and bouncing. When target representations differ in size, settle directly into the native target layout; never scale, rotate, dim or restyle a task block as a motion effect. Drag source placeholders and actual user-driven resizing remain separate interaction states.
- Existing navigation, popovers, task drag preview, selection indicator and task operation undo remain canonical. New motion should compose with them rather than introduce parallel systems.
