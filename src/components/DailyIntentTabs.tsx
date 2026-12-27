import type { Language } from "../types";
import { intents, intentLabel, type Intent } from "../utils/dailyIntent";
import { Button } from "./UiPrimitives";

export function DailyIntentTabs({ lang, active, target, onSelect }: {
  lang: Language; target?: Intent; active?: Intent; onSelect: (intent: Intent) => void;
}) {
  return <div className="df-intent-tabs ui-choice-list" role="group" aria-label={lang === "zh" ? "计划日期" : "Planned date"}>
    {intents.map(intent => <Button key={intent} variant="ghost" className="ui-choice-item"
      aria-pressed={active === intent} data-intent={intent} data-drop-target={target === intent || undefined} onClick={() => onSelect(intent)}>
      {intentLabel(intent, lang)}
    </Button>)}
  </div>;
}
