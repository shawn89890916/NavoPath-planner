import { useId, useRef, useState } from "react";
import type { Language } from "../i18n";
import type { Task, TimelineRecord } from "../types";
import { canRateEngagement, engagementFor, engagementMinutes, engagementPatch, explicitEngagement } from "../utils/engagement";
import { timelineRecordDurationMinutes } from "../utils/timelineRecords";
import { Popover } from "./UiPrimitives";

export function EngagementRating({ task, record, lang, onUpdate }: {
  task: Task;
  record?: TimelineRecord | null;
  lang: Language;
  onUpdate: (taskId: string, patch: Partial<Task>) => void;
}) {
  const tooltipId = useId();
  const pendingDefault = useRef<{ key: string; pointerId: number } | null>(null);
  const [activeHelp, setActiveHelp] = useState<string | null>(null);
  const records = record ? [record] : task.timelineRecords?.length ? task.timelineRecords : [null];
  const rateable = records.filter(canRateEngagement);
  if (!rateable.length) return null;
  const zh = lang === "zh";
  return <section className="df-engagement-rating" aria-label={zh ? "投入度评分" : "Engagement rating"}>
    {rateable.map((item) => {
      const score = engagementFor(task, item);
      const unrated = explicitEngagement(item ? item.engagement : task.engagement) === undefined;
      const minutes = item?.scheduledStart ? timelineRecordDurationMinutes(item) : (task.estimatedHours || .5) * 60;
      const label = item ? `${item.scheduledDate} ${item.scheduledStart}`.trim() : task.title;
      const key = item?.id || task.id;
      const helpId = `${tooltipId}-${key}`;
      const saveScore = (value: number) => onUpdate(task.id, engagementPatch(task, value, item));
      return <div key={key}>
        {rateable.length > 1 && <span className="df-engagement-caption">{label}</span>}
        <div className="df-engagement-row">
          <span className="df-engagement-help" onPointerLeave={(event) => { if (!event.currentTarget.contains(document.activeElement)) setActiveHelp(null); }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setActiveHelp(null); }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setActiveHelp(null); } }}>
            <button type="button" className="df-engagement-label" aria-describedby={activeHelp === key ? helpId : undefined} onPointerEnter={(event) => { if (event.pointerType !== "touch") setActiveHelp(key); }} onFocus={() => setActiveHelp(key)} onClick={() => setActiveHelp(key)}>{zh ? "投入度" : "Engagement"}</button>
            {activeHelp === key && <Popover role="tooltip" id={helpId} className="df-engagement-tooltip">
              <span>{zh ? "投入度是你自己标记的专注程度。开始时显示 80%，标记后才计入统计。" : "Engagement is how focused you felt. The slider starts at 80%, but only values you select count in statistics."}</span>
              {!unrated && <span>{zh ? "投入时长" : "Engaged time"}: {minutes} × {score}% = {Math.round(engagementMinutes(minutes, score) * 10) / 10} {zh ? "分钟" : "min"}</span>}
            </Popover>}
          </span>
          <input type="range" min="10" max="100" step="10" value={score} aria-label={`${zh ? "投入度" : "Engagement"} · ${label}`} aria-valuetext={`${score}%`} onChange={(event) => {
            pendingDefault.current = null;
            saveScore(Number(event.target.value));
          }} onPointerDown={(event) => {
            if (unrated && event.isPrimary && event.button === 0) pendingDefault.current = { key, pointerId: event.pointerId };
          }} onPointerCancel={() => { pendingDefault.current = null; }}
          onPointerLeave={() => { pendingDefault.current = null; }}
          onPointerUp={(event) => {
            const pending = pendingDefault.current;
            pendingDefault.current = null;
            if (unrated && pending?.key === key && pending.pointerId === event.pointerId && event.currentTarget.valueAsNumber === score) saveScore(score);
          }}
          onKeyDown={(event) => {
            if (unrated && event.key === "Enter" && !event.repeat) {
              event.preventDefault();
              event.stopPropagation();
              saveScore(score);
            }
          }} />
          <span className="df-engagement-score">{score}%</span>
        </div>
      </div>;
    })}
  </section>;
}
