import { useCallback, type RefObject } from "react";
import type { Language } from "../types";

export function useTaskExample(active: boolean, lang: Language, fieldRef?: RefObject<HTMLInputElement | null>) {
  return useCallback((field: HTMLInputElement | null) => {
    if (fieldRef) fieldRef.current = field;
    if (!field || !active) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("./OnboardingGuide").then(({ startTaskExample }) => {
      if (!disposed) stop = startTaskExample(field, lang);
    }).catch(() => { /* Keep the regular placeholder if the optional guide is unavailable. */ });
    const focusFrame = window.requestAnimationFrame(() => {
      if (field.getClientRects().length && !document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) {
        field.focus({ preventScroll: true });
      }
    });
    return () => {
      window.cancelAnimationFrame(focusFrame);
      disposed = true;
      stop?.();
      if (fieldRef) fieldRef.current = null;
    };
  }, [active, fieldRef, lang]);
}
