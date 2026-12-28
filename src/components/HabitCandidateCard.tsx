import { useMenuBindings } from "./WorkspaceMenus";
import { useRef, useState, type PointerEvent } from "react";
import type { Habit, HabitDailyState, Language, Project } from "../types";
import type { V2RecurrenceRules } from "../extensions/sdkV2";
import { workspaceNow } from "../workspaceEnvironment";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";
import { Button, IconButton } from "./UiPrimitives";
import { UiCalendarClockIcon, UiCheckIcon, UiChevronDownIcon } from "./UiIcons";
import { habitDragTaskId } from "../utils/habits";
import { TaskActions, TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox, TaskGroup } from "./TaskBlock";

export default function HabitCandidateCard(props: {
  recurrence: V2RecurrenceRules;
  habits: Habit[];
  projects: Project[];
  habitDailyStates: HabitDailyState[];
  today: string;
  lang: Language;
  onSchedule: (habitId: string, date: string, time: string) => void;
  onToggle: (habitId: string, completed: boolean) => void;
  onPointerDragStart: (event: PointerEvent, habit: Habit) => void;
  onFocusScheduled: (recordId: string) => void;
  onEditHabit: (habitId: string) => void;
  onOpenOverview: () => void;
  onCreateHabit: () => void;
  onArchive?: (id:string)=>void;
  onConvert?: (habit:Habit,type:"task"|"project")=>void;
  isClickSuppressed?: () => boolean;
  draggedHabitId: string | null;
}) {
  const menus=useMenuBindings();
  const anchor = useRef<HTMLButtonElement>(null);
  const [scheduling, setScheduling] = useState<Habit | null>(null);
  const [time, setTime] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const zh = props.lang === "zh";
  const active = props.habits
    .filter((habit) => !habit.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const completed = active.filter((habit) => props.recurrence.includesDate(habit, props.today) && props.habitDailyStates.some((state) => state.habitId === habit.id && state.date === props.today && state.completed)).length;

  return (
    <TaskGroup
      headerMenu={menus?.bind(b => b.buildHabitGroupContextMenu({
        lang: props.lang, expanded: !collapsed, run: cmd => {
          if (cmd === "overview") props.onOpenOverview();
          if (cmd === "expand" || cmd === "collapse") setCollapsed(cmd === "collapse");
        },
      }))}
      className="df-habit-candidate-card"
      dotColor="var(--accent-active)"
      title={(
        <span className="df-shelf-project-heading">
          <button type="button" className="df-shelf-project-title"
            onClick={(event) => { event.stopPropagation(); if (!props.isClickSuppressed?.()) props.onOpenOverview(); }}>
            {zh ? "习惯" : "Habits"}
          </button>
          <button type="button" className="df-shelf-project-fold" aria-expanded={!collapsed}
            aria-label={collapsed ? (zh ? "展开习惯" : "Expand habits") : (zh ? "收起习惯" : "Collapse habits")}
            onClick={(event) => { event.stopPropagation(); setCollapsed((value) => !value); }}>
            <UiChevronDownIcon size={14} style={{ transform: collapsed ? "rotate(-90deg)" : undefined }} />
          </button>
        </span>
      )}
      expanded={!collapsed}
      count={(
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", whiteSpace: "nowrap" }}>
          <span>{`${completed}/${active.length}`}</span>
          <button type="button" className="df-group-inline-action"
            aria-label={zh ? "添加习惯" : "Add habit"}
            onClick={(event) => { event.stopPropagation(); if (!props.isClickSuppressed?.()) props.onCreateHabit(); }}>
            {zh ? "添加" : "Add"}
          </button>
        </span>
      )}
      ariaLabel={zh ? "习惯" : "Habits"}
    >
      {active.map((habit) => {
        const state = props.habitDailyStates.find((item) => item.habitId === habit.id && item.date === props.today);
        const inDateRange = props.recurrence.includesDate(habit, props.today);
        const isDone = inDateRange && Boolean(state?.completed);
        return (
          <div className="df-candidate-task-row" key={habit.id} data-alt-select="candidate">
            <TaskBlock
              {...menus?.bind(b=>b.buildHabitContextMenu({lang:props.lang,done:isDone,available:inDateRange,run:cmd=>{
                if(cmd==="complete"||cmd==="reopen")props.onToggle(habit.id,!isDone);
                if(cmd==="details")props.onEditHabit(habit.id);
                if(cmd==="overview")props.onOpenOverview();
                if(cmd==="archive")props.onArchive?.(habit.id);
                if(cmd==="toTask"||cmd==="toProject")props.onConvert?.(habit,cmd==="toTask"?"task":"project");
              }}))}
              as="article"
              variant="candidate"
              appearance="calm"
              checked={isDone}
              selected={Boolean(state?.timelineRecordId)}
              projectColor={props.projects.find((project) => project.id === habit.projectId)?.color}
              dataAttrs={{ kind: "habit" }}
              className={`df-task-card df-habit-candidate-row${isDone ? " completed" : ""}${state?.timelineRecordId ? " scheduled" : ""}${inDateRange ? "" : " is-out-of-range"}`}
              dragState={props.draggedHabitId === habitDragTaskId(habit.id) ? "source-placeholder" : undefined}
              onPointerDown={inDateRange ? (event) => props.onPointerDragStart(event, habit) : undefined}
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.target === event.currentTarget) {
                  event.preventDefault();
                  props.onEditHabit(habit.id);
                }
              }}
              onClick={(event) => { event.stopPropagation(); if (!props.isClickSuppressed?.()) props.onEditHabit(habit.id); }}
              title={props.lang === "zh" ? "点击编辑，拖动安排到时间轴" : "Click to edit, drag to schedule"}
            >
              <TaskBlockRow className="df-candidate-row">
                <TaskCheckbox lang={props.lang}
                  checked={isDone}
                  disabled={!inDateRange}
                  tone={isDone ? "done" : "muted"}
                  onMouseDown={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => { event.stopPropagation(); props.onToggle(habit.id, !isDone); }}
                >
                  {isDone ? <UiCheckIcon size={12} strokeWidth={4.5} /> : null}
                </TaskCheckbox>
                <TaskBlockContent className="df-candidate-main" title={habit.title} />
                <TaskActions>
                  <div className="df-candidate-schedule-actions">
                    <IconButton className="df-icon-button icon-schedule" disabled={!inDateRange}
                      icon={<UiCalendarClockIcon size={18} />}
                      aria-expanded={scheduling?.id === habit.id}
                      label={state?.timelineRecordId ? (zh ? "跳转到已规划的习惯安排" : "Jump to planned habit schedule") : (zh ? "安排" : "Schedule") + " · " + habit.title}
                      onPointerDown={event => event.stopPropagation()}
                      onClick={event => {
                        event.stopPropagation();
                        if (state?.timelineRecordId) return props.onFocusScheduled(state.timelineRecordId);
                        anchor.current = event.currentTarget;
                        const now = workspaceNow();
                        setTime([now.getHours(), now.getMinutes()].map(value => String(value).padStart(2, "0")).join(":"));
                        setScheduling(scheduling?.id === habit.id ? null : habit);
                      }} />
                  </div>
                </TaskActions>
                <TaskBlockDuration>{habit.defaultDurationMinutes || 15}m</TaskBlockDuration>
              </TaskBlockRow>
            </TaskBlock>
          </div>
        );
      })}
      <AnchoredNarrowMenu open={!!scheduling} anchorRef={anchor} placement="below" focusOnOpen
        onClose={() => setScheduling(null)} label={zh ? "安排习惯" : "Schedule habit"}>
        {scheduling && <form className="df-habit-schedule" onSubmit={event => {
          event.preventDefault();
          props.onSchedule(scheduling.id, props.today, time);
          setScheduling(null);
        }}>
          <strong>{scheduling.title}</strong>
          <label>{zh ? "今天" : "Today"}<input required type="time" value={time} onChange={event => setTime(event.target.value)} /></label>
          <Button type="submit">{zh ? "安排" : "Schedule"}</Button>
        </form>}
      </AnchoredNarrowMenu>
    </TaskGroup>
  );
}
