import { Fragment } from "react";
import { formatShortcutSteps } from "../utils/shortcutFormat";

export function ShortcutKeys({
  combo,
  keys,
  variant = "default",
  className,
}: {
  combo?: string;
  keys?: readonly string[];
  variant?: "default" | "inline";
  className?: string;
}) {
  const rawCombos = keys?.length ? keys : combo ? [combo] : [];
  const combos = rawCombos.flatMap((entry) => entry.includes(" / ") ? entry.split(/\s+\/\s+/) : [entry]);
  if (!combos.length) return null;
  const cls = ["ui-kbd-group", variant === "inline" ? "ui-kbd-group--inline" : "", className || ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={cls} aria-hidden="true">
      {combos.map((entry, idx) => (
        <Fragment key={entry}>
          {idx > 0 && <span className="ui-kbd-sep">/</span>}
          {formatShortcutSteps(entry).map((parts, stepIdx) => (
            <Fragment key={`${entry}-step-${stepIdx}`}>
              {stepIdx > 0 && <span className="ui-kbd-then">→</span>}
              {parts.map((part, partIdx) => (
                <kbd key={`${entry}-${stepIdx}-${partIdx}`} className="ui-kbd">{part}</kbd>
              ))}
            </Fragment>
          ))}
        </Fragment>
      ))}
    </span>
  );
}
