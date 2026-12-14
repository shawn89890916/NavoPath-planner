import { it, expect, vi } from "vitest";
import {
  buildTaskContextMenu,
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
  expect(hasIcons(b.buildTimelineSlotContextMenu({ ...ctx, date: ctx.today, startTime: "09:00", view: "daily", candidates: [], templates: [] }))).toBe(true);
  expect(hasIcons(b.buildProjectContextMenu({ ...ctx, project: data.projects[0], colors: ["#584D3D"] }))).toBe(true);
  expect(hasIcons(b.buildSubtaskContextMenu({ ...ctx, count: 1, done: false, canSchedule: true }))).toBe(true);
  expect(hasIcons(b.buildMonthDayContextMenu({ ...ctx, date: ctx.today, past: false }))).toBe(true);
  expect(hasIcons(b.buildHabitContextMenu({ ...ctx, done: false, available: true }))).toBe(true);
});
