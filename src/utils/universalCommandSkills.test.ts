import { describe, expect, it } from "vitest";
import type { PlannerData, Settings } from "../types";
import { buildUniversalSuggestions, matchInstantUniversalSkill } from "./universalCommandSkills";

const sampleData = {
  tasks: [
    { id: "t1", title: "写周报", completed: false, dueDate: "2027-01-02", subtasks: [], timelineRecords: [] },
    { id: "t2", title: "已归档旧任务", completed: true, dueDate: "2026-12-20", subtasks: [], timelineRecords: [] },
  ],
  projects: [{ id: "p1", title: "产品研发", category: "project", completed: false }],
  habits: [{ id: "h1", title: "早起阅读", archived: false }],
  events: [],
  notes: [],
  chat: [],
  aiConversations: [],
  aiMemories: [],
} as unknown as PlannerData;

const sampleSettings = { language: "zh", baseMode: "light" } as unknown as Settings;

describe("universalCommandSkills", () => {
  it("matches unambiguous navigation, view, theme, language, and timer commands instantly", () => {
    expect(matchInstantUniversalSkill("打开规划页", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "navigate", mode: "planning" });
    expect(matchInstantUniversalSkill("周视图", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "navigate", view: "weekly" });
    expect(matchInstantUniversalSkill("切换深色模式", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "set_theme", theme: "dark" });
    expect(matchInstantUniversalSkill("switch to english", { lang: "en", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "set_language", language: "en" });
    expect(matchInstantUniversalSkill("暂停计时", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "timer_pause" });
    expect(matchInstantUniversalSkill("回到现在", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "navigate", date: "2027-01-02", jumpNow: true });
    expect(matchInstantUniversalSkill("看明天", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "navigate", date: "2027-01-03" });
  });

  it("matches exact task completion and habit check-in locally", () => {
    expect(matchInstantUniversalSkill("完成 写周报", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "complete_task", taskId: "t1" });
    expect(matchInstantUniversalSkill("打卡 早起阅读", { lang: "zh", data: sampleData, today: "2027-01-02" })).toMatchObject({ kind: "checkin_habit", habitId: "h1", date: "2027-01-02" });
  });

  it("routes compound, question, delete, and course commands to the full Global Agent", () => {
    expect(matchInstantUniversalSkill("打开规划页并把高数移进去", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
    expect(matchInstantUniversalSkill("帮我看看今天的空档", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
    expect(matchInstantUniversalSkill("删除写周报", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
    expect(matchInstantUniversalSkill("明天下午三点加一节高数课", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
  });

  it("matches natural-language complete, uncheck, unschedule, create, schedule, reschedule, and quick note locally", () => {
    const timedData = {
      ...sampleData,
      tasks: [
        {
          id: "t1",
          title: "写周报",
          completed: false,
          dueDate: "2027-01-02",
          estimatedHours: 1,
          subtasks: [],
          timelineRecords: [
            { id: "r1", taskId: "t1", scheduledDate: "2027-01-02", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" },
          ],
        },
        {
          id: "t_prev",
          title: "复习英语",
          completed: false,
          dueDate: "2027-01-02",
          estimatedHours: 0.5,
          subtasks: [],
          timelineRecords: [
            { id: "r2", taskId: "t_prev", scheduledDate: "2027-01-02", scheduledStart: "14:00", scheduledEnd: "14:30", executionStatus: "scheduled" },
          ],
        },
      ],
    } as unknown as PlannerData;
    const ctx = {
      currentTaskId: "t1",
      currentTaskTitle: "写周报",
      recentlyEndedTaskId: "t_prev",
      recentlyEndedTaskTitle: "复习英语",
      currentTime: "10:00",
    };

    expect(matchInstantUniversalSkill("把刚才的任务打个勾", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "complete_task", taskId: "t_prev", completed: true });
    expect(matchInstantUniversalSkill("取消刚才任务的打勾", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "complete_task", taskId: "t_prev", completed: false });
    expect(matchInstantUniversalSkill("把写周报打个勾", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "complete_task", taskId: "t1", completed: true });
    expect(matchInstantUniversalSkill("把现在的任务取消排程", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "unschedule_task", taskId: "t1" });

    // Reschedule: relative shift, period free-slot search, and explicit target time
    expect(matchInstantUniversalSkill("把现在的任务推迟半小时", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "reschedule_task", taskId: "t1", date: "2027-01-02", start: "09:30", end: "10:30" });
    expect(matchInstantUniversalSkill("把现在的任务放到下午", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "reschedule_task", taskId: "t1", date: "2027-01-02", start: "14:30", end: "15:30" });
    expect(matchInstantUniversalSkill("把刚才那个改到明天上午", { lang: "zh", data: timedData, today: "2027-01-02", activeContext: ctx })).toMatchObject({ kind: "reschedule_task", taskId: "t_prev", date: "2027-01-03", start: "09:00", end: "09:30" });

    // Task creation / scheduling (including /task with natural date+time)
    expect(matchInstantUniversalSkill("给明天加个任务 复习高数", { lang: "zh", data: timedData, today: "2027-01-02" })).toMatchObject({ kind: "schedule_task", title: "复习高数", date: "2027-01-03" });
    expect(matchInstantUniversalSkill("明天下午三点开会", { lang: "zh", data: timedData, today: "2027-01-02" })).toMatchObject({ kind: "schedule_task", title: "开会", date: "2027-01-03", start: "15:00", end: "16:00", durationMinutes: 60 });
    expect(matchInstantUniversalSkill("今晚八点写周报 一小时", { lang: "zh", data: timedData, today: "2027-01-02" })).toMatchObject({ kind: "schedule_task", title: "写周报", date: "2027-01-02", start: "20:00", end: "21:00", durationMinutes: 60 });
    expect(matchInstantUniversalSkill("/task 明天下午三点开会", { lang: "zh", data: timedData, today: "2027-01-02" })).toMatchObject({ kind: "schedule_task", title: "开会", date: "2027-01-03", start: "15:00", end: "16:00" });

    // Conflict falls back cleanly to Cloud AI (returns null)
    expect(matchInstantUniversalSkill("今天下午两点开会", { lang: "zh", data: timedData, today: "2027-01-02" })).toBeNull();

    // Quick note
    expect(matchInstantUniversalSkill("帮我记一下 记得买咖啡豆", { lang: "zh", data: timedData, today: "2027-01-02" })).toMatchObject({ kind: "quick_note", content: "记得买咖啡豆" });
  });

  it("builds contextual starters, slash skills, and ranked search suggestions", () => {
    const starters = buildUniversalSuggestions("", sampleData, sampleSettings, "zh", { page: "execute", focusedTaskId: "t1", focusedTaskTitle: "写周报" });
    expect(starters.length).toBeGreaterThanOrEqual(4);
    expect(starters[0].title).toContain("写周报");

    const slash = buildUniversalSuggestions("/d", sampleData, sampleSettings, "zh");
    expect(slash.some((item) => item.title.startsWith("/dark"))).toBe(true);

    const search = buildUniversalSuggestions("周报", sampleData, sampleSettings, "zh");
    expect(search[0].kind).toBe("ai");
    expect(search.some((item) => item.kind === "task" && item.title === "写周报")).toBe(true);
  });
});
