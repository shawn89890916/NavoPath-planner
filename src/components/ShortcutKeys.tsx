import { Fragment } from "react";
import { formatShortcutKeys } from "../utils/shortcuts";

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
  const combos = keys?.length ? keys : combo ? [combo] : [];
  if (!combos.length) return null;
  const cls = ["ui-kbd-group", variant === "inline" ? "ui-kbd-group--inline" : "", className || ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={cls} aria-hidden="true">
      {combos.map((entry, idx) => (
        <Fragment key={entry}>
          {idx > 0 && <span className="ui-kbd-sep">/</span>}
          {formatShortcutKeys(entry).map((part, partIdx) => (
            <kbd key={`${entry}-${partIdx}`} className="ui-kbd">{part}</kbd>
          ))}
        </Fragment>
      ))}
    </span>
  );
}
