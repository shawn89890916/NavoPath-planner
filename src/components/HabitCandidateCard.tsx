import { useState, type PointerEvent } from "react";
import type { Habit, HabitDailyState, Language, Project } from "../types";
import type { V2RecurrenceRules } from "../extensions/sdkV2";
import { UiCheckIcon } from "./UiIcons";
import { habitDragTaskId } from "../utils/habits";
import { TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox, TaskGroup } from "./TaskBlock";

export default function HabitCandidateCard(props: {
  recurrence: V2RecurrenceRules;
  habits: Habit[];
  projects: Project[];
  habitDailyStates: HabitDailyState[];
  today: string;
  lang: Language;
  onToggle: (habitId: string, completed: boolean) => void;
  onPointerDragStart: (event: PointerEvent, habit: Habit) => void;
  onFocusScheduled: (recordId: string) => void;
  onEditHabit: (habitId: string) => void;
  onOpenOverview: () => void;
  isClickSuppressed?: () => boolean;
  draggedHabitId: string | null;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const zh = props.lang === "zh";
  const active = props.habits
    .filter((habit) => !habit.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const completed = active.filter((habit) => props.recurrence.includesDate(habit, props.today) && props.habitDailyStates.some((state) => state.habitId === habit.id && state.date === props.today && state.completed)).length;
  if (active.length === 0) return null;

  return (
    <TaskGroup
      className="df-habit-candidate-card"
      dotColor="var(--accent-active)"
      title={zh ? "习惯" : "Habits"}
      expanded={!collapsed}
      onToggleExpand={() => setCollapsed((value) => !value)}
      count={(
        <button
          type="button"
          className="df-group-inline-action"
          onClick={(event) => { event.stopPropagation(); if (!props.isClickSuppressed?.()) props.onOpenOverview(); }}
          aria-label={zh ? "习惯概览" : "Habits overview"}
        >
          {`${completed}/${active.length}`}
        </button>
      )}
      ariaLabel={zh ? "习惯" : "Habits"}
    >
      {active.map((habit) => {
        const state = props.habitDailyStates.find((item) => item.habitId === habit.id && item.date === props.today);
        const inDateRange = props.recurrence.includesDate(habit, props.today);
        const isDone = inDateRange && Boolean(state?.completed);
        return (
          <div className="df-candidate-task-row" key={habit.id}>
            <TaskBlock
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
                <TaskBlockDuration>
                  {state?.timelineRecordId ? (
                    <button
                      type="button"
                      className="df-duration-pill"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => { event.stopPropagation(); props.onFocusScheduled(state.timelineRecordId!); }}
                      aria-label={props.lang === "zh" ? "跳转到已规划的习惯安排" : "Jump to planned habit schedule"}
                    >
                      {props.lang === "zh" ? "已规划" : "Planned"}
                    </button>
                  ) : (`${habit.defaultDurationMinutes || 15}m`)}
                </TaskBlockDuration>
              </TaskBlockRow>
            </TaskBlock>
          </div>
        );
      })}
    </TaskGroup>
  );
}
