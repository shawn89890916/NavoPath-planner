import { it, expect, vi } from "vitest";
import {
  buildTaskContextMenu,
  buildProjectContextMenu,
  buildBatchTaskContextMenu,
  buildTimelineSlotContextMenu,
  batchUpdateTasks,
  removeProject,
} from "./contextMenuBuilders";
import { createDemoData } from "../productDemoData";
import { captureTaskUndo } from "./taskUndo";
import { undoTaskChanges } from "./taskUndoRestore";
const data = createDemoData("en", "planning", 0);
const task = { ...data.tasks[0], priority: "high" as const, completed: false };
const ctx = {
  lang: "en" as const,
  today: "2026-12-13",
  projects: data.projects,
  task,
  minutes: 30,
  scheduled: false,
  run: vi.fn(),
};
it("uses portrait placement and duration choices while retaining conversion", () => {
  const run = vi.fn();
  const items = buildTaskContextMenu({ ...ctx, run, kind: "candidate", recommendation: "14:30",
    candidate: { label: "Plan", options: [15, 30, 75, 240] } });
  expect(items.map(item => item.label)).not.toContain("Schedule at 14:30");
  items.find(item => item.label === "Plan")?.action?.();
  expect(run).toHaveBeenCalledWith("candidateSchedule", undefined);
  const planned = items.find(item => item.label === "Planned date")?.submenu;
  expect(planned?.map(item => item.label)).toEqual(["Today", "Tomorrow", "Later"]);
  planned?.[2].action?.();
  expect(run).toHaveBeenCalledWith("intent", "later");
  const estimates = items.find(item => item.label === "Estimate")?.submenu;
  estimates?.find(item => item.label === "75m")?.action?.();
  expect(run).toHaveBeenCalledWith("duration", "75");
  estimates?.find(item => item.label === "Custom duration…")?.action?.();
  expect(run).toHaveBeenCalledWith("customDuration", undefined);
  expect(items.some(item => item.label?.startsWith("Convert"))).toBe(true);
});
it("distinguishes candidate, scheduled and read-only rows", () => {
  const items = buildTaskContextMenu({ ...ctx, kind: "candidate", recommendation: "14:30" });
  expect(items.map((i) => i.label)).toContain("Schedule at 14:30");
  expect(items.find((i) => i.label === "Estimate")?.submenu?.find((i) => i.checked)?.label).toBe("30m");
  expect(items.find((i) => i.label === "Priority")?.submenu?.find((i) => i.checked)?.label).toBe("High");
  const scheduled = buildTaskContextMenu({ ...ctx, lang: "zh", kind: "scheduled", scheduled: true, fixed: true });
  expect(scheduled.find((i) => i.label === "调整时长")?.disabled).toBe(true);
  expect(scheduled.some((i) => i.label === "取消安排")).toBe(true);
  expect(buildTaskContextMenu({ ...ctx, kind: "readonly" }).map((i) => i.label)).toEqual([
    task.title,
    "Copy title and time",
  ]);
});
it.each(["zh", "en"] as const)("builds localized group and slot actions in %s", (lang) => {
  const batch = buildBatchTaskContextMenu({ ...ctx, lang, count: 3 });
  expect(batch[0].label).toBe(lang === "zh" ? "已选 3 项任务" : "3 tasks selected");
  expect(batch.find((i) => i.label === (lang === "zh" ? "批量取消安排" : "Unschedule tasks"))?.disabled).toBe(
    true,
  );
  const slot = buildTimelineSlotContextMenu({
    ...ctx,
    lang,
    date: ctx.today,
    startTime: "14:30",
    view: "daily",
    templates: [],
    candidates: Array(12).fill({ id: "a", title: "A", minutes: 30 }),
  });
  expect(slot[0].label).toBe("2026-12-13 · 14:30");
  expect(slot[3].submenu).toHaveLength(8);
  expect(slot.at(-1)?.submenu?.[0].checked).toBe(true);
});
it("undo restores a whole batch and project membership", () => {
  const ids = new Set(data.tasks.slice(0, 3).map((t) => t.id));
  const now = new Date().toISOString();
  const moved = batchUpdateTasks(data, ids, {
    command: "project",
    value: data.projects[0].id,
    today: ctx.today,
    now,
  });
  for (const after of [
    batchUpdateTasks(moved, ids, { command: "delete", today: ctx.today, now }),
    removeProject(moved, data.projects[0].id, now),
  ]) {
    const restored = undoTaskChanges(after, captureTaskUndo(moved, after));
    expect(restored.tasks.filter((t) => ids.has(t.id) && t.projectId === data.projects[0].id)).toHaveLength(3);
    expect(restored.projects.some((p) => p.id === data.projects[0].id)).toBe(true);
  }
});

it("keeps the batch order on undo and leaves historical schedules alone", () => {
  const ids = new Set(data.tasks.slice(0, 3).map((t) => t.id));
  const now = new Date().toISOString();
  const deleted = batchUpdateTasks(data, ids, { command: "delete", today: ctx.today, now });
  const restored = undoTaskChanges(deleted, captureTaskUndo(data, deleted));
  expect(restored.tasks.map((t) => t.id)).toEqual(data.tasks.map((t) => t.id));
  const record = {
    taskId: task.id,
    id: "work",
    scheduledDate: ctx.today,
    scheduledStart: "23:30",
    scheduledEnd: "00:30",
    scheduledEndDate: "2026-12-14",
    executionStatus: "scheduled" as const,
    createdAt: now,
  };
  const prior = { ...record, id: "prior", executionStatus: "completed" as const };
  const source = { ...data, tasks: [{ ...task, timelineRecords: [prior, record] }] };
  const updated = batchUpdateTasks(source, new Set([task.id]), { command: "unschedule", today: ctx.today, now });
  expect(updated.tasks[0].timelineRecords).toEqual([prior]);
  const moved = batchUpdateTasks(source, new Set([task.id]), {
    command: "move",
    value: "2026-12-14",
    today: ctx.today,
    now,
  });
  expect(moved.tasks[0].timelineRecords?.[1].scheduledEndDate).toBe("2026-12-15");
});
it("keeps subtask dates distinct from titles and offers day and habit actions", async () => {
  const b = await import("./contextMenuBuilders");
  const sub = { id: "s", title: "Nested", completed: false, createdAt: task.createdAt };
  const updated = b.prepareSubtasks(
    { ...data, tasks: [{ ...task, subtasks: [sub] }] },
    new Set(["s"]),
    "due",
    ctx.today,
    task.createdAt,
    "en",
  ).next;
  expect(updated.tasks[0].subtasks?.[0]).toMatchObject({ title: "Nested", dueDate: ctx.today });
  expect(b.buildSubtaskContextMenu({ ...ctx, count: 2, canSchedule: true, done: false })[0].label).toBe(
    "2 subtasks selected",
  );
  expect(b.buildMonthDayContextMenu({ ...ctx, date: ctx.today, past: true }).at(-1)?.disabled).toBe(true);
  expect(b.buildHabitContextMenu({ ...ctx, done: true, available: true })[0].label).toContain("Undo");
});

it("does not mark a single project's or date's value for several subtasks", async () => {
  const { buildSubtaskContextMenu } = await import("./contextMenuBuilders");
  const build = (count: number) => buildSubtaskContextMenu({
    ...ctx, task: { ...task, projectId: data.projects[0].id, dueDate: ctx.today },
    count, done: false, canSchedule: false,
  }).filter(item => item.submenu);
  expect(build(1).every(item => item.submenu?.some(choice => choice.checked))).toBe(true);
  expect(build(2).flatMap(item => item.submenu).every(choice => choice?.checked === undefined)).toBe(true);
});

it("caps duration increments and disables them at one day", () => {
  const run = vi.fn();
  const plus = (minutes: number) => buildTaskContextMenu({ ...ctx, kind: "scheduled", minutes, run })
    .flatMap(item => item.submenu || []).find(item => item.label === "+15m")!;
  plus(1435).action?.();
  expect(run).toHaveBeenCalledWith("duration", "1440");
  expect(plus(1440).disabled).toBe(true);
  expect(plus(1450).disabled).toBe(true);
});

it("counts changed tasks only and restores a scheduled owner on one undo", async () => {
  const { prepareTaskChange, operationLabel } = await import("./contextMenuBuilders");
  const other = { ...task, id: "other", title: "Other", scheduledDate: ctx.today, scheduledStart: "12:00" };
  const source = { ...data, tasks: [{ ...task, timelineRecords: [], scheduledDate: undefined }, other] };
  const ids = new Set([task.id, other.id]);
  const change = { now: task.createdAt, today: ctx.today };
  const update = prepareTaskChange(source, ids, { ...change, command: "unschedule" });
  expect(update.titles).toEqual(["Other"]);
  expect(operationLabel("en", "unschedule", update.titles.length)).toBe("Updated 1 task");
  expect(prepareTaskChange(source, ids, { ...change, command: "priority", value: "high" }).next).toBe(source);
  const del = prepareTaskChange(source, new Set([other.id]), { ...change, command: "delete" });
  expect(del.next.tasks).toHaveLength(1);
  expect(operationLabel("zh", "delete", del.titles.length)).toBe("已删除 1 项任务");
  const restored = undoTaskChanges(del.next, captureTaskUndo(source, del.next));
  // Undo advances the sync timestamp while restoring the original payload.
  expect(restored.tasks).toEqual(source.tasks.map(row => ({ ...row, updatedAt: expect.any(String) })));
});

it.each(["zh", "en"] as const)("records affected subtask titles and localized undo text in %s", async lang => {
  const { prepareSubtasks } = await import("./contextMenuBuilders");
  const a = { title: "A", id: "a", completed: false, createdAt: task.createdAt };
  const b = { ...a, id: "b", title: "B", dueDate: ctx.today };
  const source = { ...data, tasks: [{ ...task, subtasks: [{ ...a, subtasks: [b] }] }] };
  const ids = new Set(["a", "b"]);
  const del = prepareSubtasks(source, ids, "delete", "", task.createdAt, lang);
  expect(del).toMatchObject({ kind: "delete", titles: ["A", "B"], toast: lang === "zh" ? "已删除 2 项子任务" : "Deleted 2 subtasks" });
  expect(del.next.tasks[0].subtasks).toEqual([]);
  const restored = undoTaskChanges(del.next, captureTaskUndo(source, del.next));
  // Undo advances the sync timestamp while restoring the original payload.
  expect(restored.tasks).toEqual(source.tasks.map(row => ({ ...row, updatedAt: expect.any(String) })));
  const edit = prepareSubtasks(source, ids, "due", ctx.today, task.createdAt, lang);
  expect(edit).toMatchObject({ kind: "edit", titles: ["A"], toast: lang === "zh" ? "已更新 1 项子任务" : "Updated 1 subtask" });
});

it("assigns icons to primary items across all context menu builders", async () => {
  const b = await import("./contextMenuBuilders");
  const hasIcons = (items: ReturnType<typeof buildTaskContextMenu>) =>
    items.filter((i) => i.type === "action" || i.type === "submenu").every((i) => Boolean(i.icon));
  expect(hasIcons(b.buildTaskContextMenu({ ...ctx, kind: "candidate", aiEnabled: true, engagementEnabled: true, habitsEnabled: true, tree: true }))).toBe(true);
  expect(hasIcons(b.buildTaskContextMenu({ ...ctx, kind: "scheduled", scheduled: true }))).toBe(true);
  expect(hasIcons(b.buildBatchTaskContextMenu({ ...ctx, count: 2 }))).toBe(true);
  const slotMenu = b.buildTimelineSlotContextMenu({
    ...ctx, date: ctx.today, startTime: "09:00", view: "daily",
    candidates: [{ id: "c1", title: "Draft", minutes: 30 }],
    templates: [],
  });
  expect(slotMenu.find((i) => i.label === "Go to now")?.shortcut).toBe("T");
  expect(slotMenu.find((i) => i.label === "Switch view")?.submenu?.map((i) => i.shortcut)).toEqual(["D", "2", "W", "M"]);
  expect(slotMenu.find((i) => i.label === "Schedule a candidate here")?.submenu?.[0]).toMatchObject({ meta: "30m" });
  expect(b.buildTaskContextMenu({ ...ctx, kind: "candidate" }).find((i) => i.label === "Start focus timer")?.shortcut).toBe("F");
  expect(b.buildMonthDayContextMenu({ ...ctx, date: ctx.today, past: false }).find((i) => i.label === "Open day view")?.shortcut).toBe("D");
  expect(hasIcons(b.buildTimelineSlotContextMenu({ ...ctx, date: ctx.today, startTime: "09:00", view: "daily", candidates: [], templates: [] }))).toBe(true);
  expect(hasIcons(b.buildProjectContextMenu({ ...ctx, project: data.projects[0], colors: ["#584D3D"] }))).toBe(true);
  expect(hasIcons(b.buildSubtaskContextMenu({ ...ctx, count: 1, done: false, canSchedule: true }))).toBe(true);
  expect(hasIcons(b.buildMonthDayContextMenu({ ...ctx, date: ctx.today, past: false }))).toBe(true);
  expect(hasIcons(b.buildHabitContextMenu({ ...ctx, done: false, available: true }))).toBe(true);
});

it.each(["zh", "en"] as const)("groups only existing conversion targets under one %s submenu", (lang) => {
  const run = vi.fn();
  const label = lang === "zh" ? "转换为" : "Convert to";
  const entity = (zh: string, en: string) => lang === "zh" ? zh : en;
  const taskMenu = buildTaskContextMenu({ ...ctx, lang, kind: "candidate", habitsEnabled: true, run });
  const projectMenu = buildProjectContextMenu({ lang, project: data.projects[0], colors: [], habitsEnabled: true, run });
  const branch = (menu: typeof taskMenu) => {
    const matches = menu.filter((item) => item.label === label);
    expect(matches).toHaveLength(1);
    expect(matches[0].type).toBe("submenu");
    expect(matches[0].action).toBeUndefined();
    return matches[0].submenu!;
  };
  const taskTargets = branch(taskMenu), projectTargets = branch(projectMenu);
  expect(taskTargets.map((item) => item.label)).toEqual([entity("项目", "Project"), entity("习惯", "Habit")]);
  expect(projectTargets.map((item) => item.label)).toEqual([entity("任务", "Task"), entity("习惯", "Habit")]);
  const more = taskMenu.find((item) => item.label === entity("更多", "More"))?.submenu;
  expect(more?.some((item) => item.label === entity("设置重复", "Set repeat"))).toBe(true);
  expect(more?.some((item) => item.label?.startsWith(label))).toBe(false);
  [...taskTargets, ...projectTargets].forEach((item) => item.action?.());
  expect(run.mock.calls).toEqual([["toProject", undefined], ["toHabit", undefined], ["toTask", undefined], ["toHabit", undefined]]);
  expect(branch(buildTaskContextMenu({ ...ctx, lang, kind: "candidate", run }))).toHaveLength(1);
  expect(branch(buildProjectContextMenu({ lang, project: data.projects[0], colors: [], run }))).toHaveLength(1);
  expect(buildProjectContextMenu({ lang, colors: [], run }).some(item => item.label === label)).toBe(false);
  expect(buildTaskContextMenu({ ...ctx, lang, kind: "readonly", run }).some(item => item.label === label)).toBe(false);
});

it("moves Planning row actions into its existing task menu without changing Execute actions", () => {
  const run = vi.fn();
  const planning = buildTaskContextMenu({ ...ctx, kind: "planning", run });
  const scheduled = buildTaskContextMenu({ ...ctx, kind: "planning", run, scheduled: true });
  const candidate = buildTaskContextMenu({ ...ctx, kind: "candidate", run });
  planning.find(item => item.label === "Schedule…")?.action?.();
  scheduled.find(item => item.label === "View schedule")?.action?.();
  const estimate = planning.find(item => item.label === "Estimate")?.submenu;
  estimate?.find(item => item.label === "Custom duration…")?.action?.();
  estimate?.find(item => item.label === "45m")?.action?.();
  expect(run.mock.calls).toEqual([["planningSchedule", undefined], ["planningSchedule", undefined], ["customDuration", undefined], ["duration", "45"]]);
  expect(candidate.find(item => item.label === "Estimate")?.submenu?.some(item => item.label === "Custom duration…")).toBe(false);
  expect(candidate.some(item => item.label === "Schedule…")).toBe(false);
});

it("offers non-destructive actions for habit and reading groups and reading books", async () => {
  const builders = await import("./contextMenuBuilders");
  const base = { lang: "en" as const, run: vi.fn() };
  expect(builders.buildHabitGroupContextMenu({ ...base, expanded: true }).map(item => item.label)).toEqual(["Habit overview", "Collapse"]);
  expect(builders.buildReadingGroupContextMenu({ ...base, expanded: false, canOpen: true }).map(item => item.label)).toEqual(["Open library", "Expand"]);
  expect(builders.buildReadingBookContextMenu({ ...base, expanded: false, canAdd: true, busy: false }).map(item => item.label)).toEqual(["View details", "Edit progress", "Add reading task", undefined, "Delete book"]);
  expect(builders.buildReadingBookContextMenu({ ...base, expanded: true, canAdd: false, busy: true }).map(item => item.label)).toEqual(["Hide details", "Edit progress", undefined, "Delete book"]);
});

it("builds project progress timeline context menu in zh and en with open and remove actions", async () => {
  const builders = await import("./contextMenuBuilders");
  const onOpen = vi.fn();
  const onDelete = vi.fn();
  const en = builders.buildProjectProgressContextMenu({ lang: "en", onOpen, onDelete });
  expect(en.filter(item => item.type === "action").map(item => item.label)).toEqual(["Project details", "Remove from timeline"]);
  expect(en.find(item => item.label === "Remove from timeline")?.danger).toBe(true);
  en.find(item => item.label === "Project details")?.action?.();
  en.find(item => item.label === "Remove from timeline")?.action?.();
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onDelete).toHaveBeenCalledTimes(1);

  const zh = builders.buildProjectProgressContextMenu({ lang: "zh", onOpen, onDelete });
  expect(zh.filter(item => item.type === "action").map(item => item.label)).toEqual(["项目详情", "从时间轴移除"]);
});

it("excludes archived projects from task project submenu", () => {
  const archived = { ...data.projects[0], id: "proj-archived", title: "Archived Project", archivedAt: "2026-12-01T00:00:00.000Z" };
  const active = { ...data.projects[0], id: "proj-active", title: "Active Project", archivedAt: undefined };
  const items = buildTaskContextMenu({
    ...ctx,
    kind: "candidate",
    projects: [active, archived],
  });
  const projectMenu = items.find((item) => item.label === "Project")?.submenu || [];
  expect(projectMenu.map((item) => item.label)).toContain("Active Project");
  expect(projectMenu.map((item) => item.label)).not.toContain("Archived Project");
});
