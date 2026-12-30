import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language } from "../types";
import type { TimelineBackgroundSlice } from "../utils/courseBackground";
import { UiCloseIcon } from "./UiIcons";
import "./CourseQuickPopover.css";

export interface CourseQuickPopoverProps {
  background: TimelineBackgroundSlice;
  anchor: { x: number; y: number };
  initialMode?: "actions" | "reschedule";
  lang: Language;
  onClose: () => void;
  onSkip: () => void;
  onMarkHoliday: () => void;
  onReschedule: (target: { date: string; startTime: string; endTime: string; details?: string; scope: "single" | "series" }) => void;
  onOpenTimetable?: () => void;
}

export default function CourseQuickPopover({
  background,
  anchor,
  initialMode = "actions",
  lang,
  onClose,
  onSkip,
  onMarkHoliday,
  onReschedule,
  onOpenTimetable,
}: CourseQuickPopoverProps) {
  const zh = lang === "zh";
  const panelRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"actions" | "reschedule">(initialMode);
  const [date, setDate] = useState(background.scheduledDate);
  const [startTime, setStartTime] = useState(background.scheduledStart || "09:00");
  const [endTime, setEndTime] = useState(background.scheduledEnd || "10:00");
  const [details, setDetails] = useState(background.details || "");
  const [scope, setScope] = useState<"single" | "series">("single");
  const [error, setError] = useState("");
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({ left: anchor.x, top: anchor.y }));

  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 12;
    const left = Math.max(margin, Math.min(anchor.x, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(anchor.y, window.innerHeight - rect.height - margin));
    setPos({ left, top });
  }, [anchor.x, anchor.y, mode]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  const submitReschedule = (event: React.FormEvent) => {
    event.preventDefault();
    if (!date || !startTime || !endTime || endTime <= startTime) {
      setError(zh ? "结束时间需晚于开始时间" : "End time must be after start time");
      return;
    }
    setError("");
    onReschedule({ date, startTime, endTime, details, scope });
  };

  const weekdayLabels = zh ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const swapTag = background.swappedFromWeekday !== undefined
    ? (zh ? `按${weekdayLabels[background.swappedFromWeekday]}` : `As ${weekdayLabels[background.swappedFromWeekday]}`)
    : background.isRescheduled
      ? (zh ? "已调课" : "Moved")
      : "";

  return createPortal(
    <div
      ref={panelRef}
      className="df-course-popover"
      role="dialog"
      aria-label={background.title}
      style={{ left: pos.left, top: pos.top, ["--df-course-color" as string]: background.timetableColor || "var(--accent-active)" }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="df-course-popover-head">
        <div className="df-course-popover-title-wrap">
          <span className="df-course-popover-dot" aria-hidden="true" />
          <div className="df-course-popover-heading">
            <strong>{background.title}</strong>
            <span className="df-course-popover-meta">
              {background.scheduledDate} · {background.scheduledStart}–{background.scheduledEnd}
              {background.details ? ` · ${background.details}` : ""}
              {swapTag ? ` · ${swapTag}` : ""}
            </span>
          </div>
        </div>
        <button type="button" className="df-course-popover-close" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>
          <UiCloseIcon size={14} />
        </button>
      </div>

      {mode === "actions" ? (
        <div className="df-course-popover-actions">
          <button type="button" className="df-course-popover-btn df-course-popover-btn--primary" onClick={() => setMode("reschedule")}>
            {zh ? "调课" : "Reschedule"}
          </button>
          <button type="button" className="df-course-popover-btn" onClick={onSkip}>
            {zh ? "停这节" : "Skip class"}
          </button>
          <button type="button" className="df-course-popover-btn" onClick={onMarkHoliday}>
            {zh ? "这天放假" : "Day off"}
          </button>
          {onOpenTimetable && (
            <button type="button" className="df-course-popover-link" onClick={() => { onOpenTimetable(); onClose(); }}>
              {zh ? "打开课表" : "Open timetable"}
            </button>
          )}
        </div>
      ) : (
        <form className="df-course-popover-form" onSubmit={submitReschedule}>
          <div className="df-course-popover-grid">
            <label className="df-course-popover-field df-course-popover-field--wide">
              <span>{zh ? "日期" : "Date"}</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="df-course-popover-field">
              <span>{zh ? "开始" : "Start"}</span>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </label>
            <label className="df-course-popover-field">
              <span>{zh ? "结束" : "End"}</span>
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
            </label>
            <label className="df-course-popover-field df-course-popover-field--wide">
              <span>{zh ? "地点" : "Location"}</span>
              <input type="text" value={details} maxLength={120} placeholder={zh ? "可选" : "Optional"} onChange={(e) => setDetails(e.target.value)} />
            </label>
          </div>

          {background.isRecurring && background.swappedFromWeekday === undefined && (
            <div className="df-course-popover-scope" role="group" aria-label={zh ? "生效范围" : "Scope"}>
              <button type="button" className={scope === "single" ? "is-active" : ""} onClick={() => setScope("single")}>
                {zh ? "仅本次" : "This once"}
              </button>
              <button type="button" className={scope === "series" ? "is-active" : ""} onClick={() => setScope("series")}>
                {zh ? "此后每周" : "All future"}
              </button>
            </div>
          )}

          {error && <p className="df-course-popover-error" role="alert">{error}</p>}

          <div className="df-course-popover-foot">
            <button type="button" className="df-course-popover-btn" onClick={() => setMode("actions")}>
              {zh ? "返回" : "Back"}
            </button>
            <button type="submit" className="df-course-popover-btn df-course-popover-btn--primary">
              {zh ? "确定" : "Save"}
            </button>
          </div>
        </form>
      )}
    </div>,
    document.body,
  );
}
