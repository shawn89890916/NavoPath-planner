import { useLayoutEffect, useRef, type ReactNode } from "react";
import { CloseButton } from "./UiPrimitives";

export function RightUtilityPanel({
  label,
  closeLabel,
  onClose,
  children,
  className = "",
  focusOnOpen = false,
}: {
  label: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  focusOnOpen?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (focusOnOpen) ref.current?.focus({ preventScroll: true });
  }, [focusOnOpen]);
  return <aside ref={ref} tabIndex={-1} className={`df-utility-panel ${className}`} role="dialog" aria-label={label}>
    <div className="df-utility-head"><h2>{label}</h2><CloseButton label={closeLabel} onClick={() => onClose()} /></div>
    <div className="df-utility-body">{children}</div>
  </aside>;
}
