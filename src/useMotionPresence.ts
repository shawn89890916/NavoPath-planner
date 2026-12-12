import { useEffect, useState } from "react";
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
