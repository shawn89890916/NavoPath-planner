import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { createDemoData } from "../productDemoData";
import { captureTaskUndo } from "../utils/taskUndo";
import type { Task, TimeEntry } from "../types";
import TaskOperationHistory, { describeOperationDetails, type TaskOperation } from "./TaskOperationHistory";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dates = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric" });
const calendar = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "short", day: "numeric" });

function details(original: Partial<Task>, patch: Partial<Task>, kind: TaskOperation["kind"]) {
  const data = createDemoData("en", "planning", 0);
  const task = { ...data.tasks[0], timelineRecords: [], ...original };
  const before = { ...data, tasks: [task] };
  const after = { ...data, tasks: [{ ...task, ...patch }] };
  const operation = { id: "op", workspaceKey: "local", at: "2026-11-16T14:00:00Z", kind, titles: [task.title], undo: captureTaskUndo(before, after) };
  return describeOperationDetails(operation, "en", data.projects, dates, calendar);
}

describe("activity history descriptions", () => {
  it("shows both ranges when an existing time block moves across dates", () => {
    const record = { id: "block", taskId: "task", scheduledDate: "2026-11-16", scheduledStart: "14:00", scheduledEnd: "14:45", executionStatus: "scheduled" as const, createdAt: "2026-11-16T14:00:00Z" };
    expect(details({ timelineRecords: [record] }, {
      timelineRecords: [{ ...record, scheduledDate: "2026-11-17", scheduledStart: "16:00", scheduledEnd: "16:45" }],
    }, "reschedule")).toEqual(["Moved from 16 Nov 14:00–14:45 to 17 Nov 16:00–16:45"]);
  });

  it("includes the unchanged date for a legacy time edit", () => {
    expect(details({ scheduledDate: "2026-11-16", scheduledStart: "14:00", scheduledEnd: "14:45" },
      { scheduledEnd: "15:00" }, "reschedule")).toEqual(["Moved from 16 Nov 14:00–14:45 to 16 Nov 14:00–15:00"]);
  });

  it("distinguishes the same calendar day in two different years", () => {
    expect(details({ scheduledDate: "2026-11-16", scheduledStart: "14:00" },
      { scheduledDate: "2027-11-16" }, "reschedule")).toEqual(["Moved from 16 Nov 14:00 to 16 Nov 2027 14:00"]);
  });

  it("names the edited fields and leaves note contents out of the history text", () => {
    expect(details({ title: "Draft", dueDate: "2026-11-16", estimatedHours: 1, notes: "Old note" },
      { title: "Review draft", dueDate: "2026-11-17", estimatedHours: 0.75, notes: "New note" }, "edit")).toEqual([
      "Title changed from “Draft” to “Review draft”",
      "Due date changed from 16 Nov to 17 Nov",
      "Estimated duration changed from 60 min to 45 min",
      "Updated the notes",
    ]);
  });
  it("describes external reading as an estimated activity with exact duration",()=>{
    const data=createDemoData("en","planning",0);
    const startAt = new Date(2026, 10, 16, 14, 0).toISOString();
    const endAt = new Date(2026, 10, 16, 14, 3).toISOString();
    const entry:TimeEntry={id:"external",taskId:"task",startAt,endAt,durationMinutes:2,source:"external",external:{provider:"weread",streamId:"stream",fromSeconds:100,toSeconds:220,estimated:true},createdAt:startAt,updatedAt:endAt};
    const operation:TaskOperation={id:"op",workspaceKey:"local",at:endAt,kind:"reading",titles:["A book"],undo:captureTaskUndo(data,data),externalActivity:entry};
    expect(describeOperationDetails(operation,"en",data.projects,dates,calendar)).toEqual(["~2 min · 16 Nov 14:00–14:03 (estimated)"]);
  });

  it("describes project, project block, time entry, template, event, and AI memory operations in both languages", () => {
    const data = createDemoData("en", "planning", 0);
    const now = "2026-11-16T14:00:00Z";
    const block = { id: "b1", projectId: data.projects[0].id, projectTitle: data.projects[0].title, notes: "", scheduledDate: "2026-11-16", scheduledStart: "09:00", scheduledEnd: "09:30", createdAt: now, updatedAt: now };
    const blockOp: TaskOperation = { id: "op1", workspaceKey: "local", at: now, kind: "schedule", titles: [block.projectTitle], undo: captureTaskUndo(data, { ...data, projectProgressBlocks: [block] }) };
    expect(describeOperationDetails(blockOp, "en", data.projects, dates, calendar)).toEqual(["Scheduled project block for 16 Nov 09:00–09:30"]);
    expect(describeOperationDetails(blockOp, "zh", data.projects, dates, calendar)).toEqual(["安排项目时间块 16 Nov 09:00–09:30"]);

    const entry: TimeEntry = { id: "te1", taskId: data.tasks[0].id, startAt: now, endAt: "2026-11-16T14:25:00Z", durationMinutes: 25, source: "timer", createdAt: now, updatedAt: now };
    const timerOp: TaskOperation = { id: "op2", workspaceKey: "local", at: now, kind: "edit", titles: [data.tasks[0].title], undo: captureTaskUndo(data, { ...data, timeEntries: [entry] }) };
    expect(describeOperationDetails(timerOp, "en", data.projects, dates, calendar)).toEqual(["Recorded 25 min of focus time"]);
    expect(describeOperationDetails(timerOp, "zh", data.projects, dates, calendar)).toEqual(["记录专注时长 25 分钟"]);

    const template = { id: "tpl1", title: "Morning", slots: [], createdAt: now, updatedAt: now };
    const tplOp: TaskOperation = { id: "op3", workspaceKey: "local", at: now, kind: "create", titles: ["Morning"], undo: captureTaskUndo(data, { ...data, scheduleTemplates: [template] }) };
    expect(describeOperationDetails(tplOp, "en", data.projects, dates, calendar)).toEqual(["Created schedule template “Morning”"]);
    expect(describeOperationDetails(tplOp, "zh", data.projects, dates, calendar)).toEqual(["创建日程模板 「Morning」"]);

    const memory = { id: "m1", content: "Prefer quiet blocks", tags: ["manual"], source: "manual" as const, createdAt: now, updatedAt: now };
    const memOp: TaskOperation = { id: "op4", workspaceKey: "local", at: now, kind: "create", titles: [memory.content], undo: captureTaskUndo(data, { ...data, aiMemories: [memory] }) };
    expect(describeOperationDetails(memOp, "en", data.projects, dates, calendar)).toEqual(["Added AI memory “Prefer quiet blocks”"]);
    expect(describeOperationDetails(memOp, "zh", data.projects, dates, calendar)).toEqual(["添加 AI 记忆 「Prefer quiet blocks」"]);
  });
});

describe("TaskOperationHistory interactions", () => {
  it("supports Shift+click range selection, time-range presets, batch undo/delete, and clicking undone to redo", async () => {
    const data = createDemoData("zh", "planning", 0);
    const now = new Date("2027-01-02T12:00:00");
    const makeOp = (id: string, minutesAgo: number, undone = false): TaskOperation => {
      const task = { ...data.tasks[0], id: `t-${id}`, title: `Task ${id}` };
      return {
        id,
        workspaceKey: "local",
        at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
        kind: "create",
        titles: [task.title],
        undo: captureTaskUndo(data, { ...data, tasks: [...data.tasks, task] }),
        undone,
      };
    };
    const ops = [makeOp("1", 5), makeOp("2", 10, true), makeOp("3", 12), makeOp("4", 90)];
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onBatchUndo = vi.fn();
    const onDeleteOperations = vi.fn();

    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <TaskOperationHistory
          operations={ops}
          projects={data.projects}
          lang="zh"
          now={now}
          label="活动历史"
          onUndo={onUndo}
          onRedo={onRedo}
          onBatchUndo={onBatchUndo}
          onDeleteOperations={onDeleteOperations}
        />,
      );
    });

    // Click row 0 then Shift+click row 2 -> selects rows 0, 1, 2
    const rowChecks = () => tree.root.findAll((node) => node.type === "input" && node.props.type === "checkbox" && node.props["aria-label"]?.startsWith("选择"));
    await act(async () => { rowChecks()[0].props.onClick({ shiftKey: false, stopPropagation: () => {} }); });
    await act(async () => { rowChecks()[2].props.onClick({ shiftKey: true, stopPropagation: () => {} }); });
    expect(tree.root.findByProps({ className: "df-task-history-batch-count" }).children.join("")).toContain("3");

    // Batch undo invokes onBatchUndo with only the non-undone ops (op 1 & op 3)
    const batchUndoBtn = tree.root.findByProps({ className: "df-task-history-batch-actions" })
      .findAllByType("button").find((b) => b.children.join("").includes("撤回 (2)"));
    expect(batchUndoBtn).toBeTruthy();
    await act(async () => { batchUndoBtn!.props.onClick(); });
    expect(onBatchUndo).toHaveBeenCalledTimes(1);
    expect(onBatchUndo.mock.calls[0][0].map((o: TaskOperation) => o.id)).toEqual(["1", "3"]);

    // Click "已撤回" on row 1 to cancel undo (redo)
    const redoBtn = tree.root.findByProps({ className: "df-task-history-undone is-redoable" });
    await act(async () => { redoBtn.props.onClick(); });
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onRedo.mock.calls[0][0].id).toBe("2");

    // Time range preset "最近 15 分钟" selects ops 1, 2, 3 and deletes them
    const rangeToggle = tree.root.findByProps({ className: "df-task-history-range-toggle" });
    await act(async () => { rangeToggle.props.onClick(); });
    const preset15 = tree.root.findByProps({ className: "df-task-history-range-presets" })
      .findAllByType("button").find((b) => b.children.join("").includes("15 分钟"));
    await act(async () => { preset15!.props.onClick(); });
    const deleteRangeBtn = tree.root.findByProps({ className: "df-task-history-range-actions" })
      .findAllByType("button").find((b) => b.children.join("").includes("删除该时段"));
    await act(async () => { deleteRangeBtn!.props.onClick(); });
    expect(onDeleteOperations).toHaveBeenCalledWith(["1", "2", "3"]);

    act(() => tree.unmount());
  });
});

