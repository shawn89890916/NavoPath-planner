import "./UpdateHighlightList.css";
import { desktopHighlightNavigation } from "../desktopHighlightNavigation";
import type { SettingsTarget } from "../settingsNavigationCore";
import type { Language } from "../types";

export function UpdateHighlightList({ lang, points, onNavigate }: {
  lang: Language;
  points: string[];
  onNavigate?: (target: SettingsTarget) => void;
}) {
  return <ul>{points.map(point => {
    const nav = onNavigate && desktopHighlightNavigation(point, lang === "zh" ? "zh" : "en");
    return <li key={point}>{nav ? <>{nav.before}<button type="button" className="df-update-highlight-link" onClick={() => onNavigate?.(nav.target)}>{nav.label}</button>{nav.after}</> : point}</li>;
  })}</ul>;
}
