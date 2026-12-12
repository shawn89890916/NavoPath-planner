import type { Language } from "./i18n";

export default function BetaTimelineHint({ lang }: { lang: Language }) {
  return <span className="np-beta-wheel-hint">
    {lang === "zh" ? <>按住 <kbd>CTRL</kbd> 滚动</> : <>Hold <kbd>Ctrl</kbd> to scroll</>}
  </span>;
}
