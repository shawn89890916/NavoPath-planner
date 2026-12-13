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
  const updated = b.changeSubtasks(
    { ...data, tasks: [{ ...task, subtasks: [sub] }] },
    new Set(["s"]),
    "due",
    ctx.today,
    task.createdAt,
  );
  expect(updated.tasks[0].subtasks?.[0]).toMatchObject({ title: "Nested", dueDate: ctx.today });
  expect(b.buildSubtaskContextMenu({ ...ctx, count: 2, canSchedule: true, done: false })[0].label).toBe(
    "2 subtasks selected",
  );
  expect(b.buildMonthDayContextMenu({ ...ctx, date: ctx.today, past: true }).at(-1)?.disabled).toBe(true);
  expect(b.buildHabitContextMenu({ ...ctx, done: true, available: true })[0].label).toContain("Undo");
});
