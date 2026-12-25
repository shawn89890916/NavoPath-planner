import { Suspense, lazy, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Habit, HabitDailyState, Language, PlannerData } from "../types";
import { addDays } from "../utils/recurrence";
import { buildHabitMetrics, habitRules, weekdayLabels, type HabitMetrics } from "../utils/habits";
import { EmptyState } from "./EmptyState";
import { Button } from "./UiPrimitives";
import { RightUtilityPanel } from "./RightUtilityPanel";
import { DateQuickPicker } from "./DateQuickPicker";

const HabitDetailBodyLazy = lazy(() => import("./HabitDetailBody"));

export default function HabitPanel(props: {
  ref?: Ref<{ close: () => void }>;
  recurrence: typeof habitRules;
  mode: "overview" | "detail";
  habitId: string | null;
  draft: Habit | null;
  data: PlannerData;
  today: string;
  weekStartsOn?: 0 | 1;
  lang: Language;
  onClose: () => void;
  onEditHabit: (habitId: string) => void;
  onBack: () => void;
  onSave: (habitId: string, patch: Partial<Habit>) => void;
  onArchive: (habitId: string, archived: boolean) => void;
  onToggleDay: (habitId: string, date: string, completed: boolean) => void;
  onDeleteHabit: (habitId: string) => void;
  onCreateHabit: () => void;
  onConvertTo: (habit: Habit, targetType: "task" | "project") => void;
}) {
  const editorRef = useRef<{ save: () => void }>(null);
  const metrics = buildHabitMetrics(props.data, props.today, props.recurrence);
  const zh = props.lang === "zh";
  const weekdays = weekdayLabels(props.lang);
  const archivedHabits = (props.data.habits || [])
    .filter((habit) => habit.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const detailHabit = props.mode === "detail" && props.habitId
    ? (props.data.habits || []).find((h) => h.id === props.habitId) || (props.draft?.id === props.habitId ? props.draft : null)
    : null;
  const creating = Boolean(detailHabit && props.draft?.id === detailHabit.id && !props.data.habits?.some((habit) => habit.id === detailHabit.id));
  const close = () => {
    if (!creating) editorRef.current?.save();
    props.onClose();
  };

  useImperativeHandle(props.ref, () => ({ close }));
  const label = creating ? (zh ? "创建习惯" : "Create Habit")
    : props.mode === "detail" && detailHabit ? (zh ? "编辑习惯" : "Edit Habit")
    : (zh ? "习惯总览" : "Habits Overview");

  return (
    <RightUtilityPanel className={`df-habit-panel${props.mode === "detail" ? " df-habit-panel-detail" : ""}`} label={label} closeLabel={zh ? "关闭" : "Close"} onClose={close} focusOnOpen={!creating}>
      {props.mode === "overview" ? (
        <HabitOverviewBody recurrence={props.recurrence} metrics={metrics} archivedHabits={archivedHabits} dailyStates={props.data.habitDailyStates || []} zh={zh} today={props.today} weekStartsOn={props.weekStartsOn ?? 1} onEditHabit={props.onEditHabit} onArchive={props.onArchive} onToggleDay={props.onToggleDay} onCreateHabit={props.onCreateHabit} />
      ) : detailHabit ? (
        <Suspense fallback={<p className="df-habit-empty">{zh ? "正在打开习惯…" : "Opening habit…"}</p>}><HabitDetailBodyLazy recurrence={props.recurrence} key={detailHabit.id} ref={editorRef} habit={detailHabit} creating={creating} projects={props.data.projects} dailyStates={props.data.habitDailyStates || []} today={props.today} weekStartsOn={props.weekStartsOn ?? 1} zh={zh} weekdays={weekdays} onSave={(patch) => props.onSave(detailHabit.id, patch)} onToggleDay={(date, completed) => props.onToggleDay(detailHabit.id, date, completed)} onDelete={() => props.onDeleteHabit(detailHabit.id)} onBack={() => { editorRef.current?.save(); props.onBack(); }} onConvertTo={(targetType) => { editorRef.current?.save(); props.onConvertTo(detailHabit, targetType); }} /></Suspense>
      ) : (
        <p className="df-habit-empty">{zh ? "未找到该习惯。" : "Habit not found."}</p>
      )}
    </RightUtilityPanel>
  );
}

function HabitOverviewBody(props: {
  recurrence: typeof habitRules;
  metrics: HabitMetrics;
  archivedHabits: Habit[];
  dailyStates: HabitDailyState[];
  zh: boolean;
  today: string;
  weekStartsOn: 0 | 1;
  onEditHabit: (habitId: string) => void;
  onArchive: (habitId: string, archived: boolean) => void;
  onToggleDay: (habitId: string, date: string, completed: boolean) => void;
  onCreateHabit: () => void;
}) {
  const { metrics, zh, weekStartsOn } = props;
  const [weekOffset, setWeekOffset] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [datePickerMonth, setDatePickerMonth] = useState(props.today.slice(0, 7));
  const baseDay = addDays(props.today, weekOffset * 7);
  const baseDate = new Date(`${baseDay}T00:00:00`);
  const startDayOffset = (baseDate.getDay() - weekStartsOn + 7) % 7;
  const weekStart = addDays(baseDay, -startDayOffset);
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const fmt = (iso: string) => iso.slice(5).replace("-", "/");
  const weekRange = `${fmt(weekDays[0])} - ${fmt(weekDays[6])}`;
  const selectDate = (date: string) => {
    const dateWeekStart = addDays(date, -((new Date(`${date}T00:00:00`).getDay() - weekStartsOn + 7) % 7));
    const todayWeekStart = addDays(props.today, -((new Date(`${props.today}T00:00:00`).getDay() - weekStartsOn + 7) % 7));
    const offset = Math.round((Date.parse(`${dateWeekStart}T00:00:00Z`) - Date.parse(`${todayWeekStart}T00:00:00Z`)) / 604800000);
    setWeekOffset(offset);
    setDatePickerOpen(false);
  };
  const weekdayShort = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return zh
      ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()]
      : d.toLocaleDateString("en-US", { weekday: "short" });
  };
  const dayNum = (iso: string) => iso.slice(8);
  return (
    <>
      <section className="df-habit-overview" aria-label={zh ? "习惯周视图" : "Habit week view"}>
        <header className="df-habit-overview-toolbar">
          <div className="df-habit-overview-range">
            <button type="button" className="df-habit-overview-range-trigger" aria-expanded={datePickerOpen} onClick={() => { setDatePickerMonth(weekDays[0].slice(0, 7)); setDatePickerOpen((open) => !open); }}>{weekRange}<span className="df-date-title-chevron" aria-hidden="true">⌄</span></button>
            <span>{zh ? `${metrics.todayCompleted}/${metrics.todayDue} 今日完成` : `${metrics.todayCompleted}/${metrics.todayDue} complete today`}</span>
          </div>
          <div className="df-habit-overview-actions">
            <button type="button" className="df-habit-nav" aria-label={zh ? "上一周" : "Previous week"} onClick={() => setWeekOffset((value) => value - 1)}>‹</button>
            <button type="button" className="df-habit-nav" onClick={() => setWeekOffset(0)}>{zh ? "今天" : "Today"}</button>
            <button type="button" className="df-habit-nav" aria-label={zh ? "下一周" : "Next week"} onClick={() => setWeekOffset((value) => value + 1)}>›</button>
            <button type="button" className="df-habit-overview-add" onClick={props.onCreateHabit}>{zh ? "+ 新增习惯" : "+ New habit"}</button>
          </div>
        </header>

        {<DateQuickPicker open={datePickerOpen} month={datePickerMonth} selectedDate={weekDays[0]} today={props.today} weekStartsOn={weekStartsOn} lang={zh ? "zh" : "en"} onMonthChange={setDatePickerMonth} onSelect={selectDate} />}

        <div className="df-habit-overview-table" role="grid">
          <div className="df-habit-overview-thead" role="row">
            <span className="df-habit-overview-th-label" role="columnheader">{zh ? "习惯" : "Habit"}</span>
            {weekDays.map((day) => (
              <span
                key={day}
                className={`df-habit-overview-th-day${day === props.today ? " is-today" : ""}`}
                role="columnheader"
              >
                <b>{weekdayShort(day)}</b>
                <small>{dayNum(day)}</small>
              </span>
            ))}
          </div>

          {metrics.perHabit.length === 0 ? (
            <EmptyState announce title={zh ? "还没有启用习惯" : "No active habits yet"}>
              <Button variant="primary" onClick={props.onCreateHabit}>{zh ? "新增习惯" : "New habit"}</Button>
            </EmptyState>
          ) : metrics.perHabit.map((item) => (
            <div key={item.habit.id} className="df-habit-overview-trow" role="row">
              <button type="button" className="df-habit-overview-name" onClick={() => props.onEditHabit(item.habit.id)}>
                <span className="df-habit-overview-name-text">{item.habit.title}</span>
                <small className="df-habit-overview-duration">{item.habit.defaultDurationMinutes || 15}m</small>
              </button>
              {weekDays.map((day) => {
                const state = props.dailyStates.find((entry) => entry.habitId === item.habit.id && entry.date === day);
                const due = props.recurrence.isDue(item.habit, day);
                const completed = due && Boolean(state?.completed);
                const planned = due && Boolean(state?.timelineRecordId);
                return (
                  <button
                    type="button"
                    key={`${item.habit.id}-${day}`}
                    className={`df-habit-overview-cell${day === props.today ? " is-today" : ""}${completed ? " is-done" : ""}${planned ? " is-planned" : ""}${due ? " is-due" : ""}`}
                    aria-pressed={completed}
                    aria-label={`${!due ? (zh ? "无需检查" : "Not scheduled") : completed ? (zh ? "取消完成" : "Mark incomplete") : (zh ? "完成" : "Mark complete")} ${item.habit.title} ${day}`}
                    disabled={!due}
                    onClick={() => props.onToggleDay(item.habit.id, day, !completed)}
                  >
                    <span className="df-habit-overview-dot" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      <section className="df-habit-overview-archived">
        <button type="button" className="df-habit-overview-archived-toggle" aria-expanded={listOpen} onClick={() => setListOpen((open) => !open)}>
          <span>{zh ? "已禁用的习惯" : "Disabled Habits"}</span>
          <small>{props.archivedHabits.length}</small>
          <i aria-hidden="true" className="df-habit-overview-chevron">{listOpen ? "▾" : "▸"}</i>
        </button>
        {listOpen && (
          props.archivedHabits.length === 0 ? (
            <EmptyState compact title={zh ? "暂无已禁用习惯" : "No disabled habits"} />
          ) : (
            <ul className="df-habit-overview-archived-list">
              {props.archivedHabits.map((habit) => (
                <li key={habit.id} className="df-habit-overview-archived-row">
                  <button type="button" className="df-habit-overview-archived-name" onClick={() => props.onEditHabit(habit.id)} title={zh ? "查看 / 编辑" : "View / Edit"}>
                    <span className="df-habit-overview-archived-title">{habit.title}</span>
                    <small>{habit.defaultDurationMinutes || 15}m</small>
                  </button>
                  <div className="df-habit-overview-archived-tools">
                    <button
                      type="button"
                      className="df-habit-overview-tool"
                      onClick={() => props.onEditHabit(habit.id)}
                      title={zh ? "编辑" : "Edit"}
                      aria-label={zh ? "编辑" : "Edit"}
                    >
                      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M11 2.5l2.5 2.5L5 13.5H2.5V11z"/><path d="M9.5 4l2.5 2.5"/></svg>
                    </button>
                    <button
                      type="button"
                      className="df-habit-overview-tool"
                      onClick={() => props.onArchive(habit.id, false)}
                      title={zh ? "恢复启用" : "Restore"}
                      aria-label={zh ? "恢复启用" : "Restore"}
                    >
                      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8a5 5 0 1 1 1.5 3.5"/><path d="M3 4v4h4"/></svg>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )
        )}
      </section>
    </>
  );
}
