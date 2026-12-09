# Theme authoring reference

Themes may define their own palette, typography, spacing, layout and controls.
The built-in NavoPath theme is retained as a fallback. Use existing variables
first; selectors can override any part of the visible application.

| Purpose | CSS variables |
| --- | --- |
| Backgrounds | `--bg-app`, `--bg-app-soft`, `--timeline-paper` |
| Surfaces | `--surface-main`, `--surface-raised`, `--surface-card` |
| Text | `--text-main`, `--text-muted`, `--text-faint` |
| Rules | `--border-soft`, `--border-subtle` |
| Interactions | `--accent-active`, `--accent-rgb`, `--accent-on` |
| Timeline | `--timeline-font-scale`, `--timeline-slot-height` |
| Header | `--header-bg`, `--header-fg`, `--header-border` |
| Input | `--input-bg`, `--input-border` |

Use `.df-app.theme-light` / `.df-app.theme-dark` to target the main workspace.
`body[data-navopath-base-theme="light"]` / `"dark"` supplies inherited values
to portal surfaces. Widget roots use `.df-widget-root[data-theme="light"]`
and `.df-widget-popover-root[data-theme="light"]`, with matching dark selectors.
Single active theme CSS follows the base stylesheet; saved user overrides take
precedence. Keep light and dark option variables distinct, as in this template.

Package fonts and images locally and reference them with relative `url(...)`.
The host resolves their Blob URLs and revokes them when the theme is switched.
Include binary files as `encoding: "base64"` in JSON packages, or use ZIP.
Theme packages cannot declare `main` or `desktop` script entries. Dynamic
behavior can be provided by a separately installed plugin.

Verify text contrast, keyboard focus, touch targets, reduced motion, narrow
screens, both modes, widget windows, option changes and restoration to default.

The host stores the corner radius independently per active preset and normalizes it to each control’s own short side. Neumorphic appearance and pressed depth belong to a separately installed theme, not to built-in settings.

### Segmented single selection

Shared in-app segmented controls expose these optional CSS properties. Set
them on the theme's root, not on individual page selectors:

| Variable | What it styles |
| --- | --- |
| `--navo-segment-track` | Group background |
| `--navo-segment-selected` | Selection indicator fill (color or gradient) |
| `--navo-segment-selected-text` | Selected label color |
| `--navo-segment-hover` | Hover fill of unselected options |
| `--navo-segment-selected-shadow` | Optional indicator shadow |
| `--navo-segment-focus` | Keyboard focus outline color |

The host keeps each group on one axis, with horizontal scrolling when its labels do not fit. The host owns drag, click, keyboard selection and narrow layouts. Check
selection and keyboard focus separately, in both light and dark themes.

### Workspace, settings and marketplace actions

The workspace toolbar, task-row actions, settings, connections and extension dialogs share these optional variables:
`--navo-action-hover`, `--navo-action-primary`,
`--navo-action-primary-text`, `--navo-action-primary-hover`, and
`--navo-action-focus`. These style ordinary actions and primary affordances,
not input fields, task cards, drag state, selection indicators or menu rows.

### Independent choices, navigation and floating controls

- `--navo-control-focus` sets the keyboard ring for selectors and independent controls.
- `--navo-switch-on`, `--navo-switch-off`, `--navo-switch-thumb` style the independent switch. The checkbox uses the normalized host radius.
- `--navo-check-surface` controls the unchecked face; `--navo-check-stroke` controls its neutral outline. Keep them distinct with a readable outline against the row, and leave priority and completed indicators intact.
- `--navo-row-hover`, `--navo-row-selected` style actionable rows and the shared selection indicator. Arrow positions and menu semantics stay with the host.
- `--navo-float-surface`, `--navo-float-hover` style floating actions independently of the toolbar and only apply to those actions.
