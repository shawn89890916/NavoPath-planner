import { containsSearchMatch, highlightTextInNode, renderHighlightedTitle } from "./searchHighlight";
import React, { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Input } from "./UiPrimitives";
import { UiChevronDownIcon } from "./UiIcons";
import { SegmentedControl } from "./SegmentedControl";
import { useFeedbackPresence } from "../useMotionPresence";
import "./SettingsControls.css";

type SettingsSearchState = { query: string; anchors: ReadonlySet<string>; matchBasis?: ReadonlyMap<string, string>; insideMatch: boolean };
const SettingsSearchContext = createContext<SettingsSearchState | null>(null);

function highlight(text: ReactNode, ctx: SettingsSearchState | null) {
  return ctx && ctx.query ? highlightTextInNode(text, ctx.query) : text;
}

function renderMatchBasis(anchor: string | undefined, matched: boolean, title: ReactNode, description: ReactNode, ctx: SettingsSearchState | null) {
  if (!matched || !ctx || !anchor || !ctx.query.trim()) return null;
  const basis = ctx.matchBasis?.get(anchor);
  if (!basis) return null;
  if (containsSearchMatch(title, ctx.query) || containsSearchMatch(description, ctx.query)) return null;
  return <span className="df-settings-match-basis">{renderHighlightedTitle(basis, ctx.query, false)}</span>;
}

export function SettingsSearchScope({ anchors, query = "", matchBasis, children }: { query?: string; anchors: ReadonlySet<string>; matchBasis?: ReadonlyMap<string, string>; children: ReactNode }) {
  const value = useMemo(() => ({ anchors, query, matchBasis, insideMatch: false }), [anchors, query, matchBasis]);
  return <SettingsSearchContext.Provider value={value}>{children}</SettingsSearchContext.Provider>;
}

export function useSettingsSearchAnchors(): ReadonlySet<string> | null {
  const ctx = useContext(SettingsSearchContext);
  return ctx && !ctx.insideMatch ? ctx.anchors : null;
}

export function SettingAnchor({ anchor, children }: { anchor: string; children: ReactNode }) {
  const ctx = useContext(SettingsSearchContext);
  const matched = Boolean(ctx && !ctx.insideMatch && ctx.anchors.has(anchor));
  const filter = Boolean(ctx && !ctx.insideMatch && !matched);
  const content = matched && ctx
    ? <SettingsSearchContext.Provider value={{ ...ctx, insideMatch: true }}>{children}</SettingsSearchContext.Provider>
    : children;
  return (
    <div
      className="df-settings-anchor"
      data-settings-anchor={anchor}
      data-search-match={matched ? "true" : undefined}
      data-search-filter={filter ? "true" : undefined}
      tabIndex={-1}
    >
      {content}
    </div>
  );
}

/**
 * SettingsControls — the unified setting-row primitive system for the NavoPath
 * settings page. Every setting item in every section must be rendered through
 * these components so the visual rhythm, borders, typography, and interaction
 * states stay consistent. No section should hand-roll its own label + control
 * markup.
 *
 * Visual language follows NavoPathStyle.md: paper-like surfaces, fine rules,
 * restrained annotation color, no dashboard feel, no hover lift, no glow.
 *
 * Exported primitives:
 *   - SettingSection      (titled group with optional description)
 *   - SettingRow          (title + description + control slot, single fine rule)
 *   - SettingToggle       (sliding switch, neutral ink + paper track)
 *   - SettingSelect       (native select for longer or dynamic option lists)
 *   - SettingSegments     (shared segmented switch for short fixed choices)
 *   - SettingNumberInput  (number input with optional min/max/step)
 *   - SettingTextInput    (text input)
 *   - SettingActionButton (secondary or danger action button)
 *   - SettingDisclosure   (expandable setting row)
 *   - SettingDescription  (small muted description text)
 */

export function SettingSection({
  title,
  description,
  children,
  tone = "normal",
  anchor,
}: {
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  tone?: "normal" | "danger";
  /** Legacy callers may still pass variant; section depth now determines the surface. */
  variant?: "plain" | "grouped";
  anchor?: string;
}) {
  const ctx = useContext(SettingsSearchContext);
  const matched = Boolean(ctx && !ctx.insideMatch && anchor && ctx.anchors.has(anchor));
  const filter = Boolean(ctx && !ctx.insideMatch && !matched);
  const content = matched && ctx
    ? <SettingsSearchContext.Provider value={{ ...ctx, insideMatch: true }}>{children}</SettingsSearchContext.Provider>
    : children;
  return (
    <section
      className={`df-settings-group df-settings-group--grouped${tone === "danger" ? " df-settings-group--danger" : ""}`}
      data-settings-anchor={anchor}
      data-search-match={matched ? "true" : undefined}
      data-search-filter={filter ? "true" : undefined}
      tabIndex={anchor ? -1 : undefined}
    >
      {(title || description) && <header className="df-settings-group-head">
        {title && <h3 className="df-settings-group-title">{highlight(title, ctx)}</h3>}
        {description ? <p className="df-settings-group-desc">{highlight(description, ctx)}</p> : null}
      </header>}
      <div className="df-settings-group-body">{content}</div>
    </section>
  );
}

export function SettingRow({
  title,
  description,
  control,
  disabled,
  children,
  anchor,
  layout = "default",
  controlLayout,
  trailing,
}: {
  title: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  disabled?: boolean;
  children?: ReactNode;
  anchor?: string;
  layout?: "default" | "stacked" | "actions";
  /** Size the control slot by its intent, not the markup inside it. */
  controlLayout?: "inline" | "field" | "compound" | "range";
  trailing?: ReactNode;
}) {
  const ctx = useContext(SettingsSearchContext);
  const matched = Boolean(ctx && !ctx.insideMatch && anchor && ctx.anchors.has(anchor));
  const filter = Boolean(ctx && !ctx.insideMatch && !matched);
  return (
    <div
      className={`df-settings-row${layout === "stacked" ? " df-settings-row--stacked" : layout === "actions" ? " df-settings-row--actions" : ""}`}
      data-control-layout={layout === "default" ? controlLayout : undefined}
      data-disabled={disabled ? "true" : undefined}
      data-settings-anchor={anchor}
      data-search-match={matched ? "true" : undefined}
      data-search-filter={filter ? "true" : undefined}
      tabIndex={anchor ? -1 : undefined}
    >
      <div className="df-settings-row-label">
        <span className="df-settings-row-title">{highlight(title, ctx)}</span>
        {description ? <span className="df-settings-row-desc">{highlight(description, ctx)}</span> : null}
        {renderMatchBasis(anchor, matched, title, description, ctx)}
      </div>
      <div className="df-settings-row-control">{control ?? children}</div>
      {trailing != null && <div className="df-settings-row-trailing">{trailing}</div>}
    </div>
  );
}

export function SettingToggle({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={`df-settings-toggle${checked ? " is-on" : ""}`}
      data-state={checked ? "on" : "off"}
      data-disabled={disabled ? "true" : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="df-settings-toggle-knob" />
    </button>
  );
}

export function SettingDisclosure({ title, description, children, anchor, open, onToggle }: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  anchor?: string;
  open?: boolean;
  onToggle?: (open: boolean) => void;
}) {
  const id = useId();
  const [localOpen, setLocalOpen] = useState(false);
  const ctx = useContext(SettingsSearchContext);
  const matched = Boolean(ctx && !ctx.insideMatch && anchor && ctx.anchors.has(anchor));
  const passthrough = Boolean(ctx && !ctx.insideMatch && !matched);
  const expanded = passthrough ? true : (open ?? localOpen);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || !expanded) return;
    if (passthrough) {
      node.dataset.settled = "true";
      return () => { delete node.dataset.settled; };
    }
    // Only clip while the grid track is moving. Reversals cancel stale releases.
    let cancelled = false;
    const animations = node.getAnimations?.() ?? [];
    const release = () => { if (!cancelled) node.dataset.settled = "true"; };
    if (animations.length) void Promise.allSettled(animations.map(a => a.finished)).then(release);
    else release();
    return () => { cancelled = true; delete node.dataset.settled; };
  }, [expanded, passthrough]);

  const content = matched && ctx
    ? <SettingsSearchContext.Provider value={{ ...ctx, insideMatch: true }}>{children}</SettingsSearchContext.Provider>
    : children;

  return (
    <div
      className="df-settings-disclosure"
      data-settings-anchor={anchor}
      data-search-match={matched ? "true" : undefined}
      data-search-passthrough={passthrough ? "true" : undefined}
      tabIndex={anchor ? -1 : undefined}
    >
      <button type="button" className="df-settings-disclosure-toggle" aria-expanded={expanded}
        aria-controls={id} onClick={() => {
          if (open === undefined) setLocalOpen(!expanded);
          onToggle?.(!expanded);
        }}>
        <span className="df-settings-row-label">
          <span className="df-settings-row-title">{highlight(title, ctx)}</span>
          {description && <span className="df-settings-row-desc">{highlight(description, ctx)}</span>}
          {renderMatchBasis(anchor, matched, title, description, ctx)}
        </span>
        <UiChevronDownIcon size={16} />
      </button>
      <div ref={panel} id={id} className="df-settings-disclosure-panel" inert={!expanded} aria-hidden={!expanded}>
        <div className="df-settings-disclosure-clip">
          <div className="df-settings-disclosure-body">{content}</div>
        </div>
      </div>
    </div>
  );
}

export function SettingSelect<T extends string>({
  id,
  value,
  onChange,
  options,
  disabled,
  ariaLabel,
}: {
  id?: string;
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: ReactNode }[];
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <select id={id}
      className="df-settings-select"
      value={value}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label as any}
        </option>
      ))}
    </select>
  );
}

/** Use for short sets of mutually exclusive settings, not independent toggles. */
export function SettingSegments<T extends string>({
  value, onChange, options, disabled, ariaLabel,
}: {
  value: T;
  onChange: (next: T) => void;
  options: readonly { value: T; label: ReactNode; icon?: ReactNode }[];
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <SegmentedControl
      className="df-settings-segments"
      label={ariaLabel}
      value={value}
      onChange={onChange}
      items={disabled ? options.map(option => ({ ...option, disabled })) : options}
    />
  );
}

/** The workspace is the live preview; the normal settings save pipeline batches writes. */
export function SettingSlider({ value, min, max, step = 1, onChange, ariaLabel, displayValue }: {
  value: number; min: number; max: number; step?: number;
  onChange: (value: number) => void; ariaLabel: string; displayValue?: ReactNode;
}) {
  return <span className="df-settings-range-control">
    <input type="range" className="df-settings-range" min={min} max={max} step={step} value={value} aria-label={ariaLabel}
      onChange={event => onChange(Number(event.currentTarget.value))} />
    {displayValue !== undefined && <span className="df-settings-number-suffix">{displayValue}</span>}
  </span>;
}

export function SettingNumberInput({
  value,
  onChange,
  min,
  max,
  step,
  disabled,
  ariaLabel,
  suffix,
  commitOnBlur = false,
  invalidValueMessage,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  suffix?: ReactNode;
  commitOnBlur?: boolean;
  invalidValueMessage?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  function commit(input: HTMLInputElement) {
    if (draft === null) return;
    const next = input.valueAsNumber;
    if (invalidValueMessage && (!Number.isFinite(next) || !input.validity.valid)) {
      setInvalid(true);
      return;
    }
    setDraft(null);
    setInvalid(false);
    if (Number.isFinite(next) && next !== value) onChange(next);
  }
  const field = (
    <span className="df-settings-number-wrap">
      <Input
        type="number"
        className="df-settings-number df-utility-input"
        value={draft ?? value}
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        disabled={disabled}
        onChange={(e) => {
          if (commitOnBlur) {
            setDraft(e.currentTarget.value);
            if (invalid && Number.isFinite(e.currentTarget.valueAsNumber) && e.currentTarget.validity.valid) setInvalid(false);
            return;
          }
          const n = Number(e.currentTarget.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
        onBlur={commitOnBlur ? (event) => commit(event.currentTarget) : undefined}
        onKeyDown={commitOnBlur ? (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (invalidValueMessage) commit(event.currentTarget);
            else event.currentTarget.blur();
          } else if (event.key === "Escape" && invalidValueMessage && draft !== null) {
            event.stopPropagation();
            setDraft(null);
            setInvalid(false);
          }
        } : undefined}
      />
      {suffix ? <span className="df-settings-number-suffix" aria-hidden="true">{suffix}</span> : null}
    </span>
  );
  return invalidValueMessage ? (
    <span className="df-settings-number-feedback">
      {field}
      {invalid && <span id={errorId} className="df-settings-number-error" role="alert">{invalidValueMessage}</span>}
    </span>
  ) : field;
}

export function SettingTextInput({
  activeDescendant,
  value,
  onChange,
  disabled,
  ariaLabel,
  placeholder,
  type = "text",
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  activeDescendant?: string;
  type?: "text" | "password" | "time" | "email";
}) {
  return (
    <Input
      aria-activedescendant={activeDescendant}
      type={type}
      className="df-settings-input df-utility-input"
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function SettingColorInput({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <label className="df-settings-color-field">
      <span className="df-settings-color-swatch" style={{ backgroundColor: value }} aria-hidden="true" />
      <span aria-hidden="true">{value.toUpperCase()}</span>
      <input
        type="color"
        className="df-settings-color-input"
        value={value}
        aria-label={ariaLabel}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
      />
    </label>
  );
}

export function SettingActionButton({
  children,
  onClick,
  disabled,
  pending,
  tone = "secondary",
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pending?: boolean;
  tone?: "secondary" | "primary" | "danger";
  ariaLabel?: string;
}) {
  return (
    <Button
      variant={tone}
      className="df-settings-action"
      aria-label={ariaLabel}
      disabled={disabled}
      pending={pending}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** Actionable feedback shares the same leading axis and is silent when empty. */
export function SettingNotice({ error, status }: { error?: string; status?: string }) {
  const text = error || status;
  const { content, closing } = useFeedbackPresence(text ? { text, role: error ? "alert" : "status" } : null);
  return content && (
    <div className="df-settings-notice-slot" data-motion-closing={closing || undefined}>
      <div>
        <p key={content.text} className="df-settings-notice" role={content.role}
          data-motion-closing={closing || undefined}>{content.text}</p>
      </div>
    </div>
  );
}

export function SettingDescription({ children }: { children: ReactNode }) {
  return <p className="df-settings-group-desc">{children}</p>;
}
