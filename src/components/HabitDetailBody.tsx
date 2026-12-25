import { Fragment, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { Habit, HabitDailyState, HabitTrackingType, Project } from "../types";
import type { V2HabitEditorField } from "../extensions/sdkV2";
import { habitRules } from "../utils/habits";
import { habitEditor } from "../../plugin-previews/habits/editor";
import { addDays } from "../utils/recurrence";
import { ActionDisclosure, Button, IconButton } from "./UiPrimitives";
import { EditorActionRow, EditorConversion, EditorDate, EditorNotes, EditorRemove, EditorTitle } from "./EntityEditor";
import { UiArchiveIcon, UiCheckIcon, UiChevronLeftIcon, UiChevronRightIcon, UiPlusIcon, UiReturnIcon, UiRotateCcwIcon } from "./UiIcons";
import { SettingToggle } from "./SettingsControls";
import { DateQuickPicker } from "./DateQuickPicker";
import "./habit-detail.css";

type HabitDetailBodyProps = {
  recurrence?: typeof habitRules;
  ref?: Ref<{ save: () => void }>;
  habit: Habit;
  creating?: boolean;
  projects: Project[];
  dailyStates: HabitDailyState[];
  today: string;
  weekStartsOn?: 0 | 1;
  zh: boolean;
  weekdays: string[];
  onSave: (patch: Partial<Habit>) => void;
  onToggleDay: (date: string, completed: boolean) => void;
  onDelete: () => void;
  onBack: () => void;
  onConvertTo: (targetType: "task" | "project") => void;
};

export default function HabitDetailBody({ recurrence = habitRules, ref, habit, creating = false, projects, dailyStates, today, weekStartsOn = 1, zh, weekdays, onSave, onToggleDay, onDelete, onBack, onConvertTo }: HabitDetailBodyProps) {
  const weekStartOf = (iso: string) => addDays(iso, -((new Date(`${iso}T00:00:00`).getDay() - weekStartsOn + 7) % 7));
  const initialWeekStartOffset = Math.round((Date.parse(`${weekStartOf(today)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const [title, setTitle] = useState(habit.title);
  const [projectId, setProjectId] = useState(habit.projectId || "");
  const [notes, setNotes] = useState(habit.notes || "");
  const [duration, setDuration] = useState(String(habit.defaultDurationMinutes || 15));
  const [startDate, setStartDate] = useState(recurrence.startDate(habit));
  const [endDate, setEndDate] = useState(habit.endDate || "");
  const [activeWeekdays, setActiveWeekdays] = useState<number[]>(habit.activeWeekdays ?? [1, 2, 3, 4, 5]);
  const [targetCount, setTargetCount] = useState(habit.targetCount === undefined || habit.targetCount === null ? "" : String(habit.targetCount));
  const [trackingType, setTrackingType] = useState<HabitTrackingType>(habit.trackingType || "click-counter");
  const [enabled, setEnabled] = useState(!habit.archived);
  const [weekOffset, setWeekOffset] = useState(0);
  const [windowStartOffset, setWindowStartOffset] = useState(initialWeekStartOffset);
  const [windowDayCount, setWindowDayCount] = useState(14);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [todayHighlighted, setTodayHighlighted] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [datePickerMonth, setDatePickerMonth] = useState(today.slice(0, 7));
  const [visibleRange, setVisibleRange] = useState<[string, string]>(() => [addDays(today, initialWeekStartOffset), addDays(today, initialWeekStartOffset + 6)]);
  const progressDaysRef = useRef<HTMLDivElement>(null);
  const todayHighlightTimerRef = useRef<number | undefined>(undefined);
  const windowStartOffsetRef = useRef(initialWeekStartOffset);
  const prependScrollWidthRef = useRef<number | null>(null);
  const prependPendingRef = useRef(false);
  const appendPendingRef = useRef(false);
  const ignoreProgrammaticScrollRef = useRef(false);

  const updateVisibleRange = useCallback(() => {
    const container = progressDaysRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const visible = Array.from(container.querySelectorAll<HTMLButtonElement>(".df-habit-detail-progress-day"))
      .filter((day) => {
        const rect = day.getBoundingClientRect();
        return rect.left >= containerRect.left - 1 && rect.right <= containerRect.right + 1;
      });
    if (visible.length === 0) return;
    const first = addDays(today, Number(visible[0].dataset.dayOffset));
    const last = addDays(today, Number(visible[visible.length - 1].dataset.dayOffset));
    setVisibleRange((current) => current[0] === first && current[1] === last ? current : [first, last]);
  }, [today]);

  useEffect(() => {
    setTitle(habit.title);
    setProjectId(habit.projectId || "");
    setNotes(habit.notes || "");
    setDuration(String(habit.defaultDurationMinutes || 15));
    setStartDate(recurrence.startDate(habit));
    setEndDate(habit.endDate || "");
    setActiveWeekdays(habit.activeWeekdays ?? [1, 2, 3, 4, 5]);
    setTargetCount(habit.targetCount === undefined || habit.targetCount === null ? "" : String(habit.targetCount));
    setTrackingType(habit.trackingType || "click-counter");
    setEnabled(!habit.archived);
    setWeekOffset(0);
    windowStartOffsetRef.current = initialWeekStartOffset;
    prependPendingRef.current = false;
    appendPendingRef.current = false;
    prependScrollWidthRef.current = null;
    setWindowStartOffset(initialWeekStartOffset);
    setWindowDayCount(14);
    setVisibleRange([addDays(today, initialWeekStartOffset), addDays(today, initialWeekStartOffset + 6)]);
    setDatePickerOpen(false);
    setConfirmDelete(false);
  }, [habit.id]);

  useEffect(() => {
    if (!prependPendingRef.current) return;
    const container = progressDaysRef.current;
    const previousWidth = prependScrollWidthRef.current;
    if (!container || previousWidth === null) return;
    container.scrollLeft += container.scrollWidth - previousWidth;
    prependScrollWidthRef.current = null;
    updateVisibleRange();
    window.setTimeout(() => { prependPendingRef.current = false; }, 240);
  }, [windowStartOffset, updateVisibleRange]);

  useEffect(() => {
    appendPendingRef.current = false;
  }, [windowDayCount]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (progressDaysRef.current) progressDaysRef.current.scrollLeft = 0;
      updateVisibleRange();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [habit.id, updateVisibleRange]);

  useEffect(() => () => window.clearTimeout(todayHighlightTimerRef.current), []);

  const toggleWeekday = (day: number) => setActiveWeekdays((days) => days.includes(day) ? days.filter((item) => item !== day) : [...days, day].sort());
  const positionDateAtSecond = (date: string) => {
    const weekStart = weekStartOf(date);
    const todayWeekStart = weekStartOf(today);
    const startOffset = Math.round((Date.parse(`${weekStart}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    const nextWeekOffset = Math.round((Date.parse(`${weekStart}T00:00:00Z`) - Date.parse(`${todayWeekStart}T00:00:00Z`)) / 604800000);
    windowStartOffsetRef.current = startOffset;
    prependPendingRef.current = false;
    appendPendingRef.current = false;
    prependScrollWidthRef.current = null;
    setWeekOffset(nextWeekOffset);
    setWindowStartOffset(startOffset);
    setWindowDayCount(14);
    setVisibleRange([weekStart, addDays(weekStart, 6)]);
    setDatePickerOpen(false);
    ignoreProgrammaticScrollRef.current = true;
    window.requestAnimationFrame(() => {
      const container = progressDaysRef.current;
      if (container) {
        container.scrollLeft = 0;
        updateVisibleRange();
      }
      window.requestAnimationFrame(() => { ignoreProgrammaticScrollRef.current = false; });
    });
  };
  const goToToday = () => {
    window.clearTimeout(todayHighlightTimerRef.current);
    const todayIsInRange = recurrence.includesDate(rangeHabit, today);
    setTodayHighlighted(todayIsInRange);
    if (todayIsInRange) todayHighlightTimerRef.current = window.setTimeout(() => setTodayHighlighted(false), 900);
    positionDateAtSecond(today);
  };
  const navigateWeek = (direction: -1 | 1) => {
    const nextOffset = weekOffset + direction;
    positionDateAtSecond(addDays(today, nextOffset * 7));
  };
  const handleProgressScroll = () => {
    const container = progressDaysRef.current;
    if (!container) return;
    updateVisibleRange();
    if (ignoreProgrammaticScrollRef.current) return;
    const midpoint = container.getBoundingClientRect().left + container.clientWidth / 2;
    const dates = Array.from(container.querySelectorAll<HTMLButtonElement>(".df-habit-detail-progress-day"));
    const centerDay = dates.reduce<HTMLButtonElement | null>((closest, item) => {
      if (!closest) return item;
      return Math.abs(item.getBoundingClientRect().left + item.offsetWidth / 2 - midpoint) < Math.abs(closest.getBoundingClientRect().left + closest.offsetWidth / 2 - midpoint) ? item : closest;
    }, null);
    if (centerDay) {
      const dateOffset = Number(centerDay.dataset.dayOffset);
      const date = addDays(today, dateOffset);
      const currentWeekStart = weekStartOf(today);
      const centerWeekStart = weekStartOf(date);
      const nextWeekOffset = Math.round((Date.parse(`${centerWeekStart}T00:00:00Z`) - Date.parse(`${currentWeekStart}T00:00:00Z`)) / 604800000);
      setWeekOffset((current) => current === nextWeekOffset ? current : nextWeekOffset);
    }
    if (container.scrollLeft < 220 && !prependPendingRef.current) {
      prependScrollWidthRef.current = container.scrollWidth;
      prependPendingRef.current = true;
      const nextStart = windowStartOffsetRef.current - 28;
      windowStartOffsetRef.current = nextStart;
      setWindowStartOffset(nextStart);
      setWindowDayCount((count) => count + 28);
    }
    if (container.scrollLeft + container.clientWidth > container.scrollWidth - 220 && !appendPendingRef.current) {
      appendPendingRef.current = true;
      setWindowDayCount((count) => count + 28);
    }
  };
  const editor = recurrence.editor ?? habitEditor;
  const lang = zh ? "zh" : "en";
  const form = useMemo(() => editor.form(lang), [editor, lang]);
  const targetError = trackingType === "click-counter" && targetCount.trim() !== "" &&
    (!Number.isInteger(Number(targetCount)) || Number(targetCount) < 1 || Number(targetCount) > 1000)
    ? (zh ? "请输入 1–1000 的整数，或留空表示不限。" : "Enter an integer from 1–1000, or leave blank for no limit.")
    : "";
  const canSave = Boolean(title.trim()) && !targetError;
  const saveChanges = () => {
    if (targetError) return;
    const patch = editor.resolve({
      creating, title, projectId, notes, trackingType, duration, endDate,
      startDate: startDate || recurrence.startDate(habit), activeWeekdays, targetCount, enabled,
    }, { title: habit.title, defaultDurationMinutes: habit.defaultDurationMinutes });
    if (patch) onSave(patch);
  };
  useImperativeHandle(ref, () => ({ save: saveChanges }));
  const setHabitEnabled = (next: boolean) => { setEnabled(next); if (!creating) onSave({ archived: !next }); };
  const baseDay = addDays(today, weekOffset * 7);
  const weekStart = weekStartOf(baseDay);
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const weekSummaryLabel = weekOffset === 0
    ? (zh ? "本周完成" : "this week")
    : weekOffset === -1
      ? (zh ? "上周完成" : "last week")
      : weekOffset === 1
        ? (zh ? "下周完成" : "next week")
        : (zh ? "该周完成" : "that week");
  const progressDays = Array.from({ length: windowDayCount }, (_, index) => {
    const dayOffset = windowStartOffset + index;
    return { date: addDays(today, dayOffset), dayOffset };
  });
  const rangeHabit = { ...habit, startDate: startDate || recurrence.startDate(habit), endDate: endDate || undefined };
  const dueDays = weekDays.filter((date) => recurrence.isDue(rangeHabit, date));
  const completedDates = new Set(dailyStates.filter((state) => state.habitId === habit.id && state.completed).map((state) => state.date));
  const startYear = visibleRange[0].slice(0, 4);
  const endYear = visibleRange[1].slice(0, 4);
  const range = `${startYear !== endYear ? `${startYear}/` : ""}${visibleRange[0].slice(5).replace("-", "/")} - ${startYear !== endYear ? `${endYear}/` : ""}${visibleRange[1].slice(5).replace("-", "/")}`;

  const renderField = (field: V2HabitEditorField) => {
    switch (field.key) {
      case "project":
        return <label className="df-habit-setting-field"><span>{field.label}</span><select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">{field.emptyLabel}</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}</select></label>;
      case "enabled":
        return <div className="df-habit-setting-field df-habit-setting-toggle"><span>{field.label}</span><SettingToggle checked={enabled} ariaLabel={field.ariaLabel} onChange={setHabitEnabled} /></div>;
      case "tracking":
        return <div className="df-habit-setting-field df-habit-type-field"><span>{field.label}</span><div className="df-habit-type-options" role="group" aria-label={field.ariaLabel}>{field.options.map(option => <button type="button" key={option.value} className={trackingType === option.value ? "is-selected" : ""} aria-pressed={trackingType === option.value} onClick={() => setTrackingType(option.value)}>{option.label}</button>)}</div></div>;
      case "target":
        return trackingType === "click-counter" && <label className="df-habit-setting-field"><span>{field.label}</span><input type="number" min={field.min} max={1000} step={field.step ?? 1} placeholder={field.placeholder} aria-invalid={Boolean(targetError) || undefined} value={targetCount} onChange={(event) => setTargetCount(event.target.value)} />{targetError ? <small role="alert">{targetError}</small> : field.help && <small>{field.help}</small>}</label>;
      case "duration":
        return trackingType === "duration" && <label className="df-habit-setting-field"><span>{field.label}</span><input type="number" min={field.min} max={field.max} step={field.step} value={duration} onChange={(event) => setDuration(event.target.value)} /><small>{field.help}</small></label>;
      case "weekdays":
        return <div className="df-habit-setting-field df-habit-weekday-field"><span>{field.label}</span><div className="df-habit-weekday-checks">{field.order.map((day) => <button key={day} type="button" className={"df-habit-weekday-check" + (activeWeekdays.includes(day) ? " is-selected" : "")} onClick={() => toggleWeekday(day)} aria-pressed={activeWeekdays.includes(day)}><i aria-hidden="true">{activeWeekdays.includes(day) && <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l2.5 2.5L10 3" /></svg>}</i><strong>{zh ? "星期" + weekdays[day] : weekdays[day]}</strong></button>)}</div><small>{zh ? "仅在选定星期计入待办与连续记录。" : "Only selected weekdays count as due and toward streaks."}</small></div>;
    }
  };

  return <div className="df-entity-editor">
    <section className="df-detail-hero-trevor">
      <EditorTitle label={form.titleLabel} autoFocus={creating} value={title} onChange={(event) => setTitle(event.target.value)} />
      <div className="df-editor-date-range">
        <EditorDate label={form.startLabel} value={startDate} today={today} weekStartsOn={weekStartsOn} lang={lang} onChange={(next) => {
          setStartDate(next);
          if (endDate && next && endDate < next) setEndDate("");
        }} />
        <EditorDate label={form.endLabel} value={endDate} emptyLabel={form.emptyEndLabel} today={today} weekStartsOn={weekStartsOn} minDate={rangeHabit.startDate} lang={lang} onChange={setEndDate} clearable />
      </div>
    </section>
    {!creating && <section className="df-habit-detail-progress" aria-label={zh ? "习惯完成情况" : "Habit completion"}>
      <header><div><button type="button" className="df-habit-detail-progress-range" aria-expanded={datePickerOpen} onClick={() => { setDatePickerMonth(visibleRange[0].slice(0, 7)); setDatePickerOpen((open) => !open); }}>{range}<span className="df-date-title-chevron" aria-hidden="true">⌄</span></button><span>{zh ? `${weekSummaryLabel} ${dueDays.filter((date) => completedDates.has(date)).length}/${dueDays.length}` : `${dueDays.filter((date) => completedDates.has(date)).length}/${dueDays.length} complete ${weekSummaryLabel}`}</span></div><div className="df-habit-detail-progress-actions">
        <IconButton icon={<UiChevronLeftIcon />} label={zh ? "上一周" : "Previous week"} className="ui-icon-button--borderless" onClick={() => navigateWeek(-1)} />
        <Button variant="text" onClick={goToToday}>{zh ? "今天" : "Today"}</Button>
        <IconButton icon={<UiChevronRightIcon />} label={zh ? "下一周" : "Next week"} className="ui-icon-button--borderless" onClick={() => navigateWeek(1)} />
      </div></header>
      {<DateQuickPicker open={datePickerOpen} month={datePickerMonth} selectedDate={visibleRange[0]} today={today} minDate={rangeHabit.startDate} maxDate={rangeHabit.endDate} weekStartsOn={weekStartsOn} lang={zh ? "zh" : "en"} onMonthChange={setDatePickerMonth} onSelect={positionDateAtSecond} />}
      <div className="df-habit-detail-progress-days" ref={progressDaysRef} onScroll={handleProgressScroll}>{progressDays.map(({ date, dayOffset }) => {
        const day = new Date(`${date}T00:00:00`).getDay();
        const due = recurrence.isDue(rangeHabit, date);
        const completed = due && completedDates.has(date);
        const label = `${zh ? `周${weekdays[day]}` : weekdays[day]} ${date.slice(8)}`;
        return <button key={date} data-day-offset={dayOffset} type="button" className={`df-habit-detail-progress-day${due ? " is-due" : ""}${completed ? " is-complete" : ""}${date === today ? " is-today" : ""}${date === today && todayHighlighted ? " is-highlighted" : ""}`} title={label} aria-label={`${label}: ${completed ? (zh ? "已完成" : "Completed") : due ? (zh ? "未完成" : "Not completed") : (zh ? "无需检查" : "Not scheduled")}`} aria-pressed={completed} disabled={!due} onClick={() => { saveChanges(); onToggleDay(date, !completed); }}><b>{zh ? `周${weekdays[day]}` : weekdays[day]}</b><small>{date.slice(8)}</small><i aria-hidden="true">{completed && <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l2.5 2.5L10 3" /></svg>}</i></button>;
      })}</div>
    </section>}
    <section className="df-habit-settings-form">
      {form.fields.map(field => <Fragment key={field.key}>{renderField(field)}</Fragment>)}
    </section>
    {!creating && <EditorActionRow>
      <Button className="df-editor-action" variant="primary" disabled={!canSave} onClick={saveChanges}><UiCheckIcon size={14} />{zh ? "保存" : "Save"}</Button>
      <Button className="df-editor-action" onClick={onBack}><UiReturnIcon size={14} />{zh ? "返回总览" : "Back to overview"}</Button>
      <EditorRemove aria-describedby={confirmDelete ? "df-habit-delete-status" : undefined} onBlur={() => setConfirmDelete(false)} onClick={() => {
        if (confirmDelete) onDelete(); else setConfirmDelete(true);
      }}>{confirmDelete ? (zh ? "确认删除" : "Confirm delete") : (zh ? "永久删除" : "Delete permanently")}</EditorRemove>
      <ActionDisclosure label={zh ? "更多" : "More"}>
        <Button onClick={() => setHabitEnabled(!enabled)}>
          {enabled ? <UiArchiveIcon size={15} /> : <UiRotateCcwIcon size={15} />}
          <span>{enabled ? (zh ? "归档习惯" : "Archive Habit") : (zh ? "恢复习惯" : "Restore Habit")}</span>
        </Button>
        <EditorConversion targets={["task", "project"]} lang={lang} onConvert={onConvertTo} />
      </ActionDisclosure>
      {confirmDelete && <span className="df-habit-delete-status" id="df-habit-delete-status" role="status">{zh ? "再次点击以永久删除此习惯" : "Click again to permanently delete this habit"}</span>}
    </EditorActionRow>}
    <EditorNotes lang={lang} value={notes} onChange={setNotes} />
    {creating && <EditorActionRow className="df-create-editor-actions">
      <Button className="df-editor-action" variant="primary" disabled={!canSave} onClick={saveChanges}><UiPlusIcon size={14} />{zh ? "创建习惯" : "Create habit"}</Button>
    </EditorActionRow>}
  </div>;
}
