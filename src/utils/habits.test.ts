import { describe, expect, it } from "vitest";
import type { PlannerData } from "../types";
import { migrateLegacyHabitTracker, normalizeHabits, normalizeLegacyHabitPluginConfigs, scheduleHabitRecord, toggleHabitCompletion, unscheduleHabitRecord, buildHabitMetrics, isHabitDueOnDate, updateHabit, archiveHabit, weekdayLabels } from "./habits";

const baseData: PlannerData = {
  version: 1,
  importedSeedVersion: "",
  generatedAt: "now",
  goals: [],
  projects: [],
  tasks: [],
  timeEntries: [],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiMemories: [],
  pluginConfigs: { "habit-tracker": { habits: "Read\nStretch" } },
};

describe("habits", () => {
  it("keeps newer host records and imports each missing legacy day only once", () => {
    const config = { "habit-tracker": { habits: "Read", doneByDate: {
      "2026-07-03": ["Read"], "2026-07-04": ["Read", "Read"],
    } } };
    const habitId = migrateLegacyHabitTracker(baseData, config).habits![0].id;
    const saved = { habitId, id: "existing", date: "2026-07-03", completed: false,
      timelineRecordId: "scheduled", createdAt: "before", updatedAt: "later" };
    const result = migrateLegacyHabitTracker({ ...baseData, habitDailyStates: [saved] }, config);
    expect(result.habitDailyStates).toEqual([saved, expect.objectContaining({ habitId, date: "2026-07-04", completed: true })]);
    expect(migrateLegacyHabitTracker(result, config)).toBe(result);
    const embedded = normalizeHabits({ ...baseData, pluginConfigs: config, habitDailyStates: [saved] }, result.habits![0].createdAt);
    expect(embedded.habitDailyStates).toEqual(result.habitDailyStates);
  });

  it("migrates legacy plugin defaults and completion history when core habits are missing", () => {
    const migrated = migrateLegacyHabitTracker({ ...baseData, pluginConfigs: undefined }, {
      "habit-tracker": { doneByDate: { "2026-07-03": ["复盘今天"] } },
    }, "2026-07-12T00:00:00.000Z");
    const review = migrated.habits?.find((habit) => habit.title === "复盘今天");

    expect(migrated.habits?.map((habit) => habit.title)).toEqual(["复盘今天", "整理任务", "查看明日计划"]);
    expect(migrated.habitDailyStates).toEqual(expect.arrayContaining([
      expect.objectContaining({ habitId: review?.id, date: "2026-07-03", completed: true }),
    ]));
  });

  it("uses custom legacy names and leaves an existing core list unchanged", () => {
    const pluginConfig = { "habit-tracker": { habits: "晨读\n运动", doneByDate: { "2026-07-03": ["运动"] } } };
    const migrated = migrateLegacyHabitTracker({ ...baseData, pluginConfigs: undefined }, pluginConfig, "2026-07-12T00:00:00.000Z");
    const unchangedData = { ...baseData, habits: [{ id: "habit-existing", title: "已有习惯", defaultDurationMinutes: 20, archived: false, order: 0, createdAt: "now", updatedAt: "now" }] };

    expect(migrated.habits?.map((habit) => habit.title)).toEqual(["晨读", "运动"]);
    expect(migrated.habitDailyStates).toEqual(expect.arrayContaining([
      expect.objectContaining({ habitId: migrated.habits?.[1].id, date: "2026-07-03", completed: true }),
    ]));
    expect(migrateLegacyHabitTracker(unchangedData, pluginConfig)).toBe(unchangedData);
  });

  it("migrates plugin habit lines into first-class habits", () => {
    const result = normalizeHabits(baseData, "2026-07-01T00:00:00.000Z");
    expect(result.habits?.map((habit) => habit.title)).toEqual(["Read", "Stretch"]);
    expect(result.habits?.[0].activeWeekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it("bounds and deduplicates legacy plugin habit names", () => {
    const legacyNames = [
      "x".repeat(10_001),
      " Read ",
      "Read",
      ...Array.from({ length: 1_000 }, (_, index) => `Habit ${index}`),
    ].join("\n");
    const data = {
      ...baseData,
      pluginConfigs: { "habit-tracker": { habits: legacyNames } },
    };

    const normalized = normalizeHabits(data, "2026-07-01T00:00:00.000Z");
    const migrated = migrateLegacyHabitTracker(
      { ...data, habits: undefined },
      data.pluginConfigs,
      "2026-07-01T00:00:00.000Z",
    );

    expect(normalized.habits).toHaveLength(1_000);
    expect(normalized.habits?.[0].title).toHaveLength(10_000);
    expect(normalized.habits?.filter((habit) => habit.title === "Read")).toHaveLength(1);
    expect(new Set(normalized.habits?.map((habit) => habit.id)).size).toBe(1_000);
    expect(normalized.habits?.every((habit) => habit.id.length <= 200)).toBe(true);
    expect(normalizeLegacyHabitPluginConfigs({
      ...data.pluginConfigs,
      unrelated: { payload: "discarded" },
    })).toEqual({
      "habit-tracker": {
        habits: normalized.habits?.map((habit) => habit.title).join("\n"),
      },
    });
    expect(migrated.habits?.map((habit) => habit.title)).toEqual(
      normalized.habits?.map((habit) => habit.title),
    );
  });

  it("records daily completion without removing the habit", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const next = toggleHabitCompletion(data, data.habits![0].id, "2026-07-01", true, "2026-07-01T08:00:00.000Z");
    expect(next.habits?.[0].title).toBe("Read");
    expect(next.habitDailyStates?.[0].completed).toBe(true);
  });

  it("schedules one habit as a timeline record and keeps habit in the card", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const result = scheduleHabitRecord(data, data.habits![0].id, "2026-07-01", "09:00", "2026-07-01T08:00:00.000Z");
    expect(result.data.habits?.[0].title).toBe("Read");
    expect(result.data.habitDailyStates?.[0].timelineRecordId).toBe(result.recordId);
    expect(result.data.tasks.some((task) => task.id === `habit-task-${data.habits![0].id}-2026-07-01`)).toBe(true);
  });

  it("rescheduling a habit on the same day replaces its previous timeline record", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const first = scheduleHabitRecord(data, habitId, "2026-07-01", "09:00", "2026-07-01T08:00:00.000Z");
    const second = scheduleHabitRecord(first.data, habitId, "2026-07-01", "10:00", "2026-07-01T09:00:00.000Z");
    const habitTask = second.data.tasks.find((task) => task.id === `habit-task-${habitId}-2026-07-01`);

    expect(second.data.habitDailyStates?.find((state) => state.habitId === habitId)?.timelineRecordId).toBe(second.recordId);
    expect(habitTask?.timelineRecords?.map((record) => record.scheduledStart)).toEqual(["10:00"]);
  });

  it("keeps daily completion, scheduled task and record in sync without changing other dates or habits", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const first = scheduleHabitRecord(data, habitId, "2026-07-01", "23:50");
    const otherDay = scheduleHabitRecord(first.data, habitId, "2026-07-02", "09:00");
    const scheduled = scheduleHabitRecord(otherDay.data, data.habits![1].id, "2026-07-01", "10:00");
    const taskId = `habit-task-${habitId}-2026-07-01`;
    const unrelatedTasks = scheduled.data.tasks.filter((task) => task.id !== taskId);
    const unrelatedStates = scheduled.data.habitDailyStates!.filter((state) => state.timelineRecordId !== first.recordId);
    const now = "2026-07-01T16:00:00.000Z";

    const completed = toggleHabitCompletion(scheduled.data, habitId, "2026-07-01", true, now);
    expect(completed.tasks.find((task) => task.id === taskId)).toMatchObject({
      completed: true,
      updatedAt: now,
      timelineRecords: [expect.objectContaining({ id: first.recordId, executionStatus: "completed", scheduledEndDate: "2026-07-02" })],
    });
    expect(completed.habitDailyStates!.find((state) => state.timelineRecordId === first.recordId)).toMatchObject({ completed: true, completedAt: now });
    expect(completed.tasks.filter((task) => task.id !== taskId)).toEqual(unrelatedTasks);
    expect(completed.habitDailyStates!.filter((state) => state.timelineRecordId !== first.recordId)).toEqual(unrelatedStates);

    const reopened = toggleHabitCompletion(completed, habitId, "2026-07-01", false, now);
    expect(reopened.tasks.find((task) => task.id === taskId)).toMatchObject({
      completed: false,
      timelineRecords: [expect.objectContaining({ id: first.recordId, executionStatus: "scheduled" })],
    });
    expect(reopened.habitDailyStates!.find((state) => state.timelineRecordId === first.recordId)).toMatchObject({ completed: false, completedAt: undefined });
  });

  it("preserves completion when scheduling and rescheduling a completed habit", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const completed = toggleHabitCompletion(data, habitId, "2026-07-01", true);
    const first = scheduleHabitRecord(completed, habitId, "2026-07-01", "09:00");
    const second = scheduleHabitRecord(first.data, habitId, "2026-07-01", "10:00");

    for (const result of [first, second]) {
      expect(result.data.tasks[0]).toMatchObject({
        completed: true,
        timelineRecords: [expect.objectContaining({ id: result.recordId, executionStatus: "completed" })],
      });
      expect(result.data.habitDailyStates![0]).toMatchObject({ completed: true, timelineRecordId: result.recordId });
    }
  });


  it("keeps already tracked time linked across a reschedule and a return to candidates", () => {
    const normalized = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const day = "2026-07-01", habitId = normalized.habits![0].id;
    const { data: first, recordId } = scheduleHabitRecord(normalized, habitId, day, "09:00");
    const taskId = first.tasks.find(task => task.timelineRecords?.some(record => record.id === recordId))!.id;
    const entry = {
      id: "logged", taskId, timelineRecordId: recordId, durationMinutes: 10,
      startAt: day + "T09:00:00Z", endAt: day + "T09:10:00Z", source: "timer" as const,
      createdAt: day + "T09:10:00Z", updatedAt: day + "T09:10:00Z",
    };
    const data = { ...first, timeEntries: [entry] };
    const moved = scheduleHabitRecord(data, habitId, day, "10:00");
    expect(moved.recordId).toBe(recordId);
    expect(moved.data.tasks.find(task => task.id === taskId)?.timelineRecords).toMatchObject([{ id: recordId, scheduledStart: "10:00" }]);
    const returned = unscheduleHabitRecord(moved.data, habitId, day);
    expect(returned.habitDailyStates?.[0].timelineRecordId).toBeUndefined();
    expect(returned.tasks.find(task => task.id === taskId)?.timelineRecords).toMatchObject([
      { id: recordId, executionStatus: "cancelled" },
    ]);
    expect(returned.timeEntries).toEqual([entry]);
  });

  it("advances the end date when a scheduled habit crosses midnight", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const result = scheduleHabitRecord(
      data,
      data.habits![0].id,
      "2026-07-01",
      "23:50",
      "2026-07-01T08:00:00.000Z",
    );
    const record = result.data.tasks.find((task) =>
      task.id === `habit-task-${data.habits![0].id}-2026-07-01`
    )?.timelineRecords?.[0];

    expect(record).toMatchObject({
      scheduledDate: "2026-07-01",
      scheduledStart: "23:50",
      scheduledEndDate: "2026-07-02",
      scheduledEnd: "00:05",
    });

    const yearEnd = scheduleHabitRecord(
      data,
      data.habits![0].id,
      "2026-12-31",
      "23:50",
      "2026-12-31T08:00:00.000Z",
    );
    expect(yearEnd.data.tasks.find((task) =>
      task.id === `habit-task-${data.habits![0].id}-2026-12-31`
    )?.timelineRecords?.[0].scheduledEndDate).toBe("2027-01-01");
  });

  it("unscheduleHabitRecord clears only the planned marker and scheduled record", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const scheduled = scheduleHabitRecord(data, habitId, "2026-07-01", "09:00", "2026-07-01T08:00:00.000Z");
    const unscheduled = unscheduleHabitRecord(scheduled.data, habitId, "2026-07-01", "2026-07-01T09:00:00.000Z");

    expect(unscheduled.habitDailyStates?.find((s) => s.habitId === habitId)?.timelineRecordId).toBeUndefined();
    const habitTask = unscheduled.tasks.find((t) => t.id === `habit-task-${habitId}-2026-07-01`);
    const scheduledRecords = habitTask?.timelineRecords?.filter((r) => r.executionStatus === "scheduled") || [];
    expect(scheduledRecords).toHaveLength(0);
    expect(habitTask?.plannedForDate).toBeUndefined();
    expect(habitTask?.executionLane).toBeUndefined();
  });

  it("unscheduleHabitRecord preserves the habit completion state", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const completed = toggleHabitCompletion(data, habitId, "2026-07-01", true, "2026-07-01T08:00:00.000Z");
    const scheduled = scheduleHabitRecord(completed, habitId, "2026-07-01", "09:00", "2026-07-01T08:30:00.000Z");
    const unscheduled = unscheduleHabitRecord(scheduled.data, habitId, "2026-07-01", "2026-07-01T09:30:00.000Z");

    expect(unscheduled.habitDailyStates?.find((s) => s.habitId === habitId)?.completed).toBe(true);
    expect(unscheduled.habits?.find((h) => h.id === habitId)?.title).toBe("Read");
  });

  it("isHabitDueOnDate respects frequency rules", () => {
    const dailyHabit = { id: "h1", title: "Read", defaultDurationMinutes: 20, createdAt: "", updatedAt: "", frequencyRule: "daily" as const };
    const weeklyHabit = { id: "h2", title: "Review", defaultDurationMinutes: 30, createdAt: "", updatedAt: "", frequencyRule: "weekly" as const, weeklyTarget: 3 };
    // 2026-07-01 is a Wednesday (day 3)
    const customHabit = { id: "h3", title: "Weekly", defaultDurationMinutes: 40, createdAt: "", updatedAt: "", frequencyRule: "custom" as const, activeWeekdays: [1, 3, 5] };
    const archivedHabit = { id: "h4", title: "Old", defaultDurationMinutes: 10, createdAt: "", updatedAt: "", archived: true };

    expect(isHabitDueOnDate(dailyHabit, "2026-07-01")).toBe(true);
    expect(isHabitDueOnDate(weeklyHabit, "2026-07-01")).toBe(true);
    expect(isHabitDueOnDate(customHabit, "2026-07-01")).toBe(true); // Wednesday = day 3
    expect(isHabitDueOnDate(customHabit, "2026-07-02")).toBe(false); // Thursday = day 4
    expect(isHabitDueOnDate(archivedHabit, "2026-07-01")).toBe(false);
  });

  it("returns readable localized weekday labels", () => {
    expect(weekdayLabels("zh")).toEqual(["日", "一", "二", "三", "四", "五", "六"]);
    expect(weekdayLabels("en")).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  });

  it("buildHabitMetrics computes completion rates and planned minutes", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    // Complete the habit and schedule it
    const completed = toggleHabitCompletion(data, habitId, "2026-07-01", true, "2026-07-01T08:00:00.000Z");
    const scheduled = scheduleHabitRecord(completed, habitId, "2026-07-01", "09:00", "2026-07-01T08:30:00.000Z");
    const metrics = buildHabitMetrics(scheduled.data, "2026-07-01");

    expect(metrics.total).toBe(2);
    expect(metrics.active).toBe(2);
    expect(metrics.todayCompleted).toBe(1);
    expect(metrics.todayPlanned).toBe(1);
    expect(metrics.plannedMinutes).toBe(15); // default 15 min
    expect(metrics.completionRate7d).toBeGreaterThan(0);
    const habitMetric = metrics.perHabit.find((m) => m.habit.id === habitId);
    expect(habitMetric?.completedToday).toBe(true);
    expect(habitMetric?.plannedToday).toBe(true);
    expect(habitMetric?.plannedCount).toBeGreaterThanOrEqual(1);
  });

  it("updateHabit patches fields and updates timestamp", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const updated = updateHabit(data, habitId, { notes: "New notes", frequencyRule: "weekly", activeWeekdays: [1, 2, 3, 4, 5], targetCount: 2 }, "2026-07-01T10:00:00.000Z");
    const habit = updated.habits?.find((h) => h.id === habitId);
    expect(habit?.notes).toBe("New notes");
    expect(habit?.frequencyRule).toBe("weekly");
    expect(habit?.activeWeekdays).toEqual([1, 2, 3, 4, 5]);
    expect(habit?.targetCount).toBe(2);
    expect(habit?.updatedAt).toBe("2026-07-01T10:00:00.000Z");
  });

  it("renames all dates for the exact habit and preserves timeline and completion history", () => {
    const initial = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = initial.habits![0].id;
    const first = scheduleHabitRecord(initial, habitId, "2026-07-01", "09:00").data;
    const completed = toggleHabitCompletion(first, habitId, "2026-07-01", true);
    const second = scheduleHabitRecord(completed, habitId, "2026-07-02", "23:50").data;
    const other = scheduleHabitRecord(second, initial.habits![1].id, "2026-07-01", "10:00").data;
    const unrelated = { ...other.tasks[0], id: `habit-task-${habitId}-extra-2026-07-01` };
    const data = { ...other, tasks: [...other.tasks, unrelated] };
    const updated = updateHabit(data, habitId, { title: "Daily reading" }, "2026-07-03T10:00:00.000Z");

    expect(updated.tasks.slice(0, 2).map((task) => task.title)).toEqual(["Daily reading", "Daily reading"]);
    for (let index = 0; index < 2; index += 1) {
      expect(updated.tasks[index]).toEqual({ ...data.tasks[index], title: "Daily reading", updatedAt: "2026-07-03T10:00:00.000Z" });
      expect(updated.tasks[index].timelineRecords).toBe(data.tasks[index].timelineRecords);
    }
    expect(updated.tasks[2]).toBe(data.tasks[2]);
    expect(updated.tasks[3]).toBe(unrelated);
    expect(updated.habitDailyStates).toBe(data.habitDailyStates);
  });

  it("inherits, changes and clears the project on existing and future habit schedules", () => {
    const initial = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = initial.habits![0].id;
    const assigned = updateHabit(initial, habitId, { projectId: "project-reading" });
    const scheduled = scheduleHabitRecord(assigned, habitId, "2026-07-01", "09:00").data;
    expect(scheduled.tasks[0].projectId).toBe("project-reading");

    const moved = updateHabit(scheduled, habitId, { projectId: "project-study" });
    expect(moved.tasks[0].projectId).toBe("project-study");
    expect(moved.tasks[0].timelineRecords).toBe(scheduled.tasks[0].timelineRecords);
    expect(updateHabit(moved, habitId, { notes: "Keep project" }).tasks[0]).toBe(moved.tasks[0]);

    const nextDay = scheduleHabitRecord(moved, habitId, "2026-07-02", "09:00").data;
    expect(nextDay.tasks.map((task) => task.projectId)).toEqual(["project-study", "project-study"]);
    const cleared = updateHabit(nextDay, habitId, { projectId: undefined });
    expect(cleared.tasks.every((task) => task.projectId === undefined)).toBe(true);
    expect(cleared.habits![0].projectId).toBeUndefined();

    const stale = { ...moved, tasks: moved.tasks.map((task) => ({ ...task, title: "Old title", projectId: "old-project" })) };
    const rescheduled = scheduleHabitRecord(stale, habitId, "2026-07-01", "11:00").data;
    expect(rescheduled.tasks[0]).toMatchObject({ title: "Read", projectId: "project-study" });
  });

  it("archiveHabit sets archived flag", () => {
    const data = { ...baseData, ...normalizeHabits(baseData, "2026-07-01T00:00:00.000Z") };
    const habitId = data.habits![0].id;
    const archived = archiveHabit(data, habitId, true, "2026-07-01T10:00:00.000Z");
    expect(archived.habits?.find((h) => h.id === habitId)?.archived).toBe(true);
    const metrics = buildHabitMetrics(archived, "2026-07-01");
    expect(metrics.active).toBe(1);
    expect(metrics.archived).toBe(1);
  });
});
