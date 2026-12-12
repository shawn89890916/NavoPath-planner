import { useEffect, useRef, useState } from "react";
import { Button } from "./components/UiPrimitives";
import type { Language } from "./i18n";

export default function BetaTimelineControls({ lang }: { lang: Language }) {
  const [active, setActive] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const zh = lang === "zh";
  useEffect(() => {
    const reset = (event: Event) => {
      setActive(false);
      if ((event as CustomEvent<boolean>).detail) toggle.current?.focus({ preventScroll: true });
    };
    window.addEventListener("navopath-beta-timeline-reset", reset);
    return () => window.removeEventListener("navopath-beta-timeline-reset", reset);
  }, []);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("navopath-beta-timeline-mode", { detail: active }));
    return () => { window.dispatchEvent(new CustomEvent("navopath-beta-timeline-mode", { detail: false })); };
  }, [active]);
  return <div className="np-beta-timeline-controls" role="group" aria-label={zh ? "时间轴滚动设置" : "Timeline scrolling controls"}>
    <Button ref={toggle} variant="ghost" aria-pressed={active} onClick={() => setActive(value => !value)}>
      {zh ? "滚动时间轴" : "Scroll timeline"}
    </Button>
    <span className="np-beta-wheel-hint">{zh ? <>按住 <kbd>CTRL</kbd> 滚动</> : <>Hold <kbd>Ctrl</kbd> to scroll</>}</span>
  </div>;
}
