import type { RefObject } from "react";
import type { Language } from "../types";
import { t } from "../i18n";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";
import { DURATION_OPTIONS, SLOT_MINUTES, formatMinutes } from "../utils/presentationMinutes";

export default function CandidateDurationMenu({ open, anchorRef, onClose, lang, minutes, draft, onDraft, onCommit }: {
  open: boolean; anchorRef: RefObject<HTMLButtonElement | null>; onClose: () => void; lang: Language;
  minutes: number; draft: string; onDraft: (value: string) => void; onCommit: (minutes: number) => void;
}) {
  return <AnchoredNarrowMenu open={open} anchorRef={anchorRef} onClose={onClose} placement="below" label={t(lang, "taskCard.adjustDuration")} className="df-candidate-duration-menu">
    <label><span>{lang === "zh" ? "分钟" : "Minutes"}</span><input type="number" min={SLOT_MINUTES} max={1440} step={SLOT_MINUTES} value={draft} onChange={(event) => onDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") onCommit(Number(draft)); }} /></label>
    {DURATION_OPTIONS.map((value) => <button key={value} type="button" className={minutes === value ? "active" : ""} onClick={() => onCommit(value)}>{formatMinutes(value)}</button>)}
  </AnchoredNarrowMenu>;
}
