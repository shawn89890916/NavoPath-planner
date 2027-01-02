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

  it("routes compound or scheduled natural-language commands to the full Global Agent", () => {
    expect(matchInstantUniversalSkill("打开规划页并把高数移进去", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
    expect(matchInstantUniversalSkill("/task 明天下午三点开会", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
    expect(matchInstantUniversalSkill("帮我看看今天的空档", { lang: "zh", data: sampleData, today: "2027-01-02" })).toBeNull();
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
