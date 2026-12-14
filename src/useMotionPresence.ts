import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MOTION, prefersReducedMotion, scheduleMotionCommit } from "./motion";

/** Keep an exiting surface mounted; reopening cancels its pending removal. */
export function useMotionPresence(open: boolean, duration: number = MOTION.fade, reducedDuration = 0) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (reducedDuration && prefersReducedMotion()) {
      const timer = window.setTimeout(() => setMounted(false), reducedDuration);
      return () => window.clearTimeout(timer);
    }
    const exit = scheduleMotionCommit(() => setMounted(false), duration);
    return exit.cancel;
  }, [open, mounted, duration, reducedDuration]);
  return { present: open || mounted, closing: !open && mounted };
}

/** Retain the committed message, actions and semantics through the exit. */
export function useFeedbackPresence<T>(value: T | null) {
  const { present, closing } = useMotionPresence(value !== null, MOTION.feedbackExit);
  const last = useRef(value);
  useLayoutEffect(() => {
    if (value !== null || !present) last.current = value;
  }, [value, present]);
  if (closing && prefersReducedMotion()) return { content: null, closing: false };
  return { content: present ? value ?? last.current : null, closing };
}
