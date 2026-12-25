import type { Language } from "../types";
import { useEffect, useRef, useState } from "react";
import { useMotionPresence } from "../useMotionPresence";
import { monthTitle } from "../i18n";
import { localIsoDate } from "../utils/localDate";
import { UiChevronLeftIcon, UiChevronRightIcon } from "./UiIcons";
import { Button, IconButton } from "./UiPrimitives";

export type DateQuickPickerProps = {
  open?: boolean;
  month: string;
  selectedDate: string;
  today: string;
  minDate?: string;
  maxDate?: string;
  weekStartsOn: 0 | 1;
  lang: Language;
  onMonthChange: (month: string) => void;
  onSelect: (date: string) => void;
};

export function DateQuickPicker({ open = true, month, selectedDate, today, minDate, maxDate, weekStartsOn, lang, onMonthChange, onSelect }: DateQuickPickerProps) {
  const presence = useMotionPresence(open);
  const monthTarget = useRef(month);
  const monthButton = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocusDate = useRef<string | null>(null);
  const [direction, setDirection] = useState("forward");
  const [mode, setMode] = useState<"days" | "months" | "years">("days");
  const [activeDate, setActiveDate] = useState(selectedDate || today);
  useEffect(() => { monthTarget.current = month; }, [month]);
  useEffect(() => {
    if (open) {
      setMode("days");
      const target = selectedDate || today;
      setActiveDate(target);
      pendingFocusDate.current = target;
    }
  }, [open, selectedDate, today]);
  useEffect(() => {
    if (!open || mode !== "days" || !pendingFocusDate.current) return;
    const target = pendingFocusDate.current;
    const frame = requestAnimationFrame(() => {
      const btn = gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${target}"]:not(:disabled)`)
        ?? gridRef.current?.querySelector<HTMLButtonElement>(`button[tabindex="0"]:not(:disabled)`);
      if (btn) {
        btn.focus({ preventScroll: true });
        pendingFocusDate.current = null;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, mode, month]);
  if (!presence.present) return null;
  const [year, monthNumber] = month.split("-").map(Number);
  const zh = lang === "zh";
  const monthLabels = Array.from({ length: 12 }, (_, index) => monthTitle(lang, year, index + 1).replace(zh ? `${year}年` : ` ${year}`, ""));
  const firstYear = Math.floor(year / 12) * 12;
  const first = new Date(year, monthNumber - 1, 1);
  const offset = (first.getDay() - weekStartsOn + 7) % 7;
  const weekdayLabels = lang === "zh"
    ? ["日", "一", "二", "三", "四", "五", "六"]
    : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const orderedWeekdays = Array.from({ length: 7 }, (_, index) => weekdayLabels[(index + weekStartsOn) % 7]);
  const moveMonth = (delta: number) => {
    const [targetYear, targetMonth] = monthTarget.current.split("-").map(Number);
    const date = new Date(targetYear, targetMonth - 1 + delta, 1);
    monthTarget.current = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    setDirection(delta < 0 ? "backward" : "forward");
    onMonthChange(monthTarget.current);
  };
  const selectPeriod = (nextYear: number, nextMonth: number) => {
    moveMonth((nextYear - year) * 12 + nextMonth - monthNumber);
    setMode(mode === "years" ? "months" : "days");
    monthButton.current?.focus();
  };
  const outsideRange = (start: string, end = start) => Boolean((minDate && end < minDate) || (maxDate && start > maxDate));
  const navigationStep = mode === "days" ? 1 : mode === "months" ? 12 : 144;
  const navigationLabels = {
    days: zh ? ["上个月", "下个月"] : ["Previous month", "Next month"],
    months: zh ? ["上一年", "下一年"] : ["Previous year", "Next year"],
    years: zh ? ["上一组年份", "下一组年份"] : ["Previous years", "Next years"],
  }[mode];
  const periodLabel = (period: "months" | "years") => period === "months" ? (zh ? "选择月份" : "Choose month") : (zh ? "选择年份" : "Choose year");

  const dayDates = mode === "days" ? Array.from({ length: 42 }, (_, index) =>
    localIsoDate(new Date(year, monthNumber - 1, index - offset + 1))) : [];
  const defaultFocusDate = dayDates.includes(activeDate)
    ? activeDate
    : dayDates.includes(selectedDate)
      ? selectedDate
      : dayDates.includes(today)
        ? today
        : dayDates.find(d => d.slice(0, 7) === month) || dayDates[0];

  const shiftFocusDate = (baseIso: string, deltaDays: number, deltaMonths = 0) => {
    const [y, m, d] = baseIso.split("-").map(Number);
    const next = new Date(y, m - 1 + deltaMonths, d + deltaDays);
    const nextIso = localIsoDate(next);
    if (outsideRange(nextIso)) return;
    setActiveDate(nextIso);
    pendingFocusDate.current = nextIso;
    if (nextIso.slice(0, 7) !== month) {
      const nextMonthDiff = (next.getFullYear() - year) * 12 + (next.getMonth() + 1 - monthNumber);
      moveMonth(nextMonthDiff);
    } else {
      requestAnimationFrame(() => {
        gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${nextIso}"]:not(:disabled)`)?.focus({ preventScroll: true });
        pendingFocusDate.current = null;
      });
    }
  };

  const handleSectionKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && mode !== "days") {
      event.preventDefault();
      event.stopPropagation();
      setMode("days");
      monthButton.current?.focus();
    }
  };

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (mode !== "days") return;
    const target = event.target as HTMLElement | null;
    const currentIso = target?.closest<HTMLButtonElement>("button[data-date]")?.dataset.date || defaultFocusDate;
    if (!currentIso) return;
    const dayOfWeek = new Date(`${currentIso}T00:00:00`).getDay();
    const startDelta = -((dayOfWeek - weekStartsOn + 7) % 7);
    switch (event.key) {
      case "ArrowLeft": event.preventDefault(); shiftFocusDate(currentIso, -1); break;
      case "ArrowRight": event.preventDefault(); shiftFocusDate(currentIso, 1); break;
      case "ArrowUp": event.preventDefault(); shiftFocusDate(currentIso, -7); break;
      case "ArrowDown": event.preventDefault(); shiftFocusDate(currentIso, 7); break;
      case "Home": event.preventDefault(); shiftFocusDate(currentIso, startDelta); break;
      case "End": event.preventDefault(); shiftFocusDate(currentIso, startDelta + 6); break;
      case "PageUp": event.preventDefault(); shiftFocusDate(currentIso, 0, -1); break;
      case "PageDown": event.preventDefault(); shiftFocusDate(currentIso, 0, 1); break;
    }
  };

  return (
    <section className="df-mobile-date-picker" data-motion-closing={presence.closing || undefined} inert={presence.closing} aria-label={lang === "zh" ? "快速选择日期" : "Quick date picker"} onKeyDown={handleSectionKeyDown}>
      <header>
        <IconButton icon={<UiChevronLeftIcon size={18} />} label={navigationLabels[0]} onClick={() => moveMonth(-navigationStep)} />
        <div className="df-mobile-date-heading">
          {(zh ? ["years", "months"] as const : ["months", "years"] as const).map((period) => (
            <Button
              key={period}
              ref={period === "months" ? monthButton : undefined}
              variant="ghost"
              aria-label={periodLabel(period)}
              aria-expanded={mode === period}
              onClick={() => setMode(mode === period ? "days" : period)}
            >{period === "months" ? monthLabels[monthNumber - 1] : `${mode === "years" ? `${firstYear}–${firstYear + 11}` : year}${zh ? "年" : ""}`}</Button>
          ))}
        </div>
        <IconButton icon={<UiChevronRightIcon size={18} />} label={navigationLabels[1]} onClick={() => moveMonth(navigationStep)} />
      </header>
      {mode === "days" && <div className="df-mobile-date-weekdays" aria-hidden="true">
        {orderedWeekdays.map((label) => <span key={label}>{label}</span>)}
      </div>}
      <div ref={gridRef} key={`${mode}-${month}`} className="df-mobile-date-grid" data-selection-mode={mode === "days" ? undefined : mode} data-motion-direction={direction} role={mode === "days" ? "grid" : "group"} aria-label={mode === "days" ? undefined : periodLabel(mode)} onKeyDown={handleGridKeyDown}>
        {Array.from({ length: mode === "days" ? 42 : 12 }, (_, index) => {
          const optionYear = mode === "years" ? firstYear + index : year;
          const optionMonth = mode === "years" ? 0 : mode === "months" ? index : monthNumber - 1;
          const date = mode === "days" ? dayDates[index] : localIsoDate(new Date(optionYear, optionMonth, 1));
          const end = mode === "days" ? date : localIsoDate(new Date(optionYear, mode === "years" ? 12 : index + 1, 0));
          const selected = mode === "days" ? date === selectedDate : mode === "years" ? optionYear === year : index + 1 === monthNumber;
          const isToday = mode === "days" && date === today;
          const isRovingTab = mode === "days" ? date === defaultFocusDate : true;
          return <Button
            key={date}
            variant="ghost"
            data-date={mode === "days" ? date : undefined}
            tabIndex={mode === "days" ? (isRovingTab ? 0 : -1) : undefined}
            className={mode === "days" && date.slice(0, 7) !== month ? "outside" : undefined}
            aria-pressed={selected}
            aria-current={isToday ? "date" : undefined}
            aria-label={mode === "days" ? date : undefined}
            disabled={outsideRange(date, end)}
            onFocus={mode === "days" ? () => setActiveDate(date) : undefined}
            onClick={() => mode === "days" ? onSelect(date) : selectPeriod(optionYear, mode === "years" ? monthNumber : index + 1)}
          >{mode === "days" ? Number(date.slice(8, 10)) : mode === "years" ? optionYear : monthLabels[index]}</Button>;
        })}
      </div>
    </section>
  );
}
