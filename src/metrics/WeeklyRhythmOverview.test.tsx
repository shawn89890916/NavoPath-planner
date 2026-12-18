import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import WeeklyRhythmOverview from "./WeeklyRhythmOverview";
import type { buildWeeklyRhythm, RhythmDay } from "./weeklyRhythm";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testWeek = (): ReturnType<typeof buildWeeklyRhythm> => ({
  start: new Date(2026, 11, 14), end: new Date(2026, 11, 21), today: "2026-12-20", plannedByTask: [], workspaceTasks: [], undatedCompleted: 0,
  days: Array.from({ length: 7 }, (_, i): RhythmDay => ({
    date: `2026-12-${14 + i}`, completed: [], tracked: [], allDay: [], plan: [[], [], []],
  })),
});
const projects = { design: "Design", build: "Build" };
const tasks = { draft: "Draft", checklist: "Checklist" };

describe("WeeklyRhythmOverview", () => {
  it("shows seven completed columns sourced from the selected week", () => {
    const rhythm = testWeek();
    rhythm.days[0].completed.push({ taskId: "draft", projectId: "design", day: rhythm.days[0].date, contribution: 1 });
    rhythm.days[1].completed.push({ taskId: "checklist", projectId: "build", day: rhythm.days[1].date, contribution: 1 });
    const html = renderToStaticMarkup(<WeeklyRhythmOverview rhythm={rhythm} language="en" projects={projects} tasks={tasks} />);
    expect(html).toContain("2 tasks completed");
    expect(html.match(/class="df-rhythm-day"/g)).toHaveLength(7);
    expect(html).toMatch(/aria-label="Monday, Dec 14, 1 task"/);
    expect(html).not.toContain("80%");
    expect(html).toContain("Design");
  });

  it("keeps planned and all-day evidence separate with Chinese labels", () => {
    const rhythm = testWeek();
    rhythm.days[0].allDay.push({ taskId: "draft", projectId: "design", day: rhythm.days[0].date, contribution: 1 });
    const html = renderToStaticMarkup(<WeeklyRhythmOverview rhythm={rhythm} language="zh" projects={projects} tasks={tasks} />);
    expect(html).toContain("计划分布");
    expect(html).not.toMatch(/完成 .* 项任务|已记录/);
    expect(html.match(/data-all-day="true"/g)).toHaveLength(7);
    expect(html).toMatch(/12月14日[^"]*全天[^"]*1 项任务/);
    expect(html).toMatch(/12月14日[^"]*上午[^"]*0 项任务/);
  });

  it("falls back to project counts without showing a fake date or score", () => {
    const rhythm = testWeek();
    rhythm.workspaceTasks.push({ taskId: "draft", projectId: "design", completed: false });
    const html = renderToStaticMarkup(<WeeklyRhythmOverview rhythm={rhythm} language="en" projects={projects} tasks={tasks} />);
    expect(html).toMatch(/aria-label="Design, 0 of 1 completed"/);
    expect(html).not.toMatch(/Dec 14|80%|class="df-rhythm-day"/);
  });

  it("expands and collapses matching day evidence in place and forwards its exact task reference", () => {
    const rhythm = testWeek();
    rhythm.days[0].tracked.push({ taskId: "draft", projectId: "design", day: rhythm.days[0].date, contribution: 12, recordId: "log-1" });
    rhythm.days[1].tracked.push({ taskId: "checklist", projectId: "build", day: rhythm.days[1].date, contribution: 6, recordId: "log-2" });
    const onTaskClick = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = create(<WeeklyRhythmOverview rhythm={rhythm} language="en" projects={projects} tasks={tasks} onTaskClick={onTaskClick} />); });
    const buttons = tree.root.findAllByType("button");
    expect(buttons).toHaveLength(7);
    expect(buttons[2].props["aria-label"]).toContain("No time logged");
    act(() => buttons[0].props.onClick());
    expect(buttons[0].props["aria-expanded"]).toBe(true);
    const taskButton = tree.root.findAllByType("button").find(button => button.props.children === "Draft");
    expect(taskButton).toBeTruthy();
    expect(tree.root.findAllByType("button").some(button => button.props.children === "Checklist")).toBe(false);
    act(() => taskButton!.props.onClick());
    expect(onTaskClick).toHaveBeenCalledWith("draft", "log-1");
    act(() => buttons[0].props.onClick());
    expect(buttons[0].props["aria-expanded"]).toBe(false);
    expect(tree.root.findAllByType("button")).toHaveLength(7);
    act(() => tree.unmount());
  });
  it("shows future days as upcoming, omits them from actual totals, and still lets future plans be selected", () => {
    const rhythm = { ...testWeek(), today: "2026-12-16" };
    rhythm.days[0].completed.push({ taskId: "draft", projectId: "design", day: rhythm.days[0].date, contribution: 1 });
    const future = { taskId: "checklist", projectId: "build", day: rhythm.days[4].date, contribution: 1 };
    rhythm.days[4].completed.push(future);
    rhythm.days[4].plan[0].push(future);
    const props = { rhythm, language: "en" as const, projects, tasks, projectColors: { design: "#4e786d" } };
    const completed = renderToStaticMarkup(<WeeklyRhythmOverview {...props} mode="completed" />);
    expect(completed).toContain("1 task completed");
    expect(completed).not.toContain("2 tasks completed");
    expect(completed).toMatch(/role="img" aria-label="Friday, Dec 18, Upcoming"/);
    expect(completed).not.toMatch(/Friday, Dec 18, 0 tasks/);
    expect(completed).toContain("--df-rhythm-project-1:#4e786d");
    const plan = renderToStaticMarkup(<WeeklyRhythmOverview {...props} mode="plan" />);
    expect(plan).toMatch(/<button[^>]*aria-label="Friday, Dec 18 · Morning, 1 task"/);
  });

});
