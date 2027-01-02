import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "./EmptyState";
import { t } from "../i18n";
import type { Language, Project, Subtask, Task, TimelineRecord, TimeEntry } from "../types";
import { isIsoDate } from "../utils/localDate";
import type { TaskUndo } from "../utils/taskUndo";
import { canRedoTaskOperation, runBatchOperation, runDeleteOperations, runRedoOperation, type TaskBatchHost } from "../utils/taskUndoRestore";
import type { SyncBatchUndo } from "../utils/syncBatchUndo";
import { countDoneSubtasks, countSubtasks } from "../utils/treeOrder";
import { Button, UndoButton } from "./UiPrimitives";

const operationVerbs = {
  create: ["创建了", "Created"],
  edit: ["修改了", "Edited"],
  delete: ["删除了", "Deleted"],
  complete: ["完成了", "Completed"],
  reopen: ["重新打开了", "Reopened"],
  schedule: ["安排了", "Scheduled"],
  reschedule: ["调整了时间", "Rescheduled"],
  unschedule: ["取消了安排", "Cleared the schedule for"],
  reorder: ["调整了顺序", "Reordered"],
  sync: ["同步了", "Synced"],
  reading: ["记录了", "Recorded"],
} as const;

export type TaskOperationKind = keyof typeof operationVerbs;
export type TaskOperation = {
  id: string;
  workspaceKey: string;
  at: string;
  kind: TaskOperationKind;
  titles: string[];
  undo: TaskUndo;
  undone?: boolean;
  sync?: SyncBatchUndo;
  externalActivity?: TimeEntry;
};

function describeOperation(operation: TaskOperation, lang: Language) {
  if (operation.sync) {
    const tasks = operation.undo.added.length + operation.undo.removed.length + operation.undo.changes.length;
    const projects = operation.sync.projects.length;
    return lang === "zh" ? `Super Productivity 同步 · ${tasks} 项任务、${projects} 个项目` : `Super Productivity sync · ${tasks} tasks, ${projects} projects`;
  }
  const [chinese, english] = operationVerbs[operation.kind];
  const count = operation.titles.length;
  const title = operation.titles[0]?.trim() || (lang === "zh" ? "未命名任务" : "Untitled task");
  const subject = lang === "zh" ? (count === 1 ? `「${title}」` : `${count} 项任务`)
    : (count === 1 ? `“${title}”` : `${count} tasks`);
  if (lang === "en") return `${english} ${subject}`;
  if (operation.kind === "reschedule") return `调整了${subject}的时间`;
  if (operation.kind === "unschedule") return `取消了${subject}的安排`;
  if (operation.kind === "reorder") return `调整了${subject}的顺序`;
  return `${chinese}${subject}`;
}

const fieldLabels = {
  title: ["名称", "Title"],
  dueDate: ["截止日期", "Due date"],
  estimatedHours: ["预计时长", "Estimated duration"],
  projectId: ["所属项目", "Project"],
  priority: ["优先级", "Priority"],
  importance: ["重要性", "Importance"],
  urgency: ["紧急程度", "Urgency"],
  workflowStatus: ["状态", "Status"],
  plannedForDate: ["计划日期", "Planned date"],
} as const;

const valueLabels: Record<string, [string, string]> = {
  high: ["高", "high"], medium: ["中", "medium"], low: ["低", "low"],
  backlog: ["待办", "to do"], next: ["计划中", "up next"], doing: ["进行中", "in progress"],
  waiting: ["等待中", "waiting"], done: ["已完成", "done"],
};

export function describeOperationDetails(operation: TaskOperation, lang: Language, projects: Project[], dates: Intl.DateTimeFormat, calendar: Intl.DateTimeFormat) {
  const zh = lang === "zh", localeIndex = zh ? 0 : 1;
  const list = new Intl.ListFormat(zh ? "zh-CN" : "en-GB", { style: "short", type: "conjunction" });
  const none = zh ? "未设置" : "unset";
  const quote = (title: string) => zh ? `「${title.trim()}」` : `“${title.trim()}”`;
  const year = new Date(operation.at).getFullYear();
  const date = (value: unknown) => {
    if (!isIsoDate(value)) return none;
    const day = new Date(`${value}T00:00:00`);
    return (day.getFullYear() === year ? dates : calendar).format(day);
  };
  const duration = (value: number) => zh ? `${Math.round(value * 60)} 分钟` : `${Math.round(value * 60)} min`;
  const project = (id: string) => {
    const title = projects.find((item) => item.id === id)?.title;
    return title ? quote(title) : (zh ? "已移除的项目" : "a removed project");
  };
  const slot = (day?: string, start?: string, end?: string, endDay?: string) => day
    ? `${date(day)} ${start ? `${start}${end ? `–${endDay && endDay !== day ? `${date(endDay)} ` : ""}${end}` : ""}` : (zh ? "全天" : "all day")}`
    : "";
  const slots = (records?: TimelineRecord[], legacy: [string?, string?, string?] = []) => [
    slot(...legacy),
    ...(records || []).filter((record) => record.executionStatus === "scheduled" || record.executionStatus === "completed")
      .map((record) => slot(record.scheduledDate, record.scheduledStart, record.scheduledEnd, record.scheduledEndDate)),
  ].filter(Boolean);
  const value = (key: keyof typeof fieldLabels, current: unknown) => {
    if (current == null || current === "") return none;
    if (key === "estimatedHours" && typeof current === "number") return duration(current);
    if (typeof current !== "string") return none;
    if (key === "dueDate" || key === "plannedForDate") return date(current);
    if (key === "projectId") return project(current);
    if (key === "title") return quote(current);
    return valueLabels[current]?.[localeIndex] || none;
  };
  const withTitle = (title: string, line: string) => operation.titles.length > 1 ? `${quote(title)} · ${line}` : line;
  const snapshot = (task: Task) => {
    const times = slots(task.timelineRecords, [task.scheduledDate, task.scheduledStart, task.scheduledEnd]);
    return [
      times.length ? (zh ? `安排在 ${list.format(times)}` : `Scheduled for ${list.format(times)}`) : "",
      task.projectId ? (zh ? `归属项目${project(task.projectId)}` : `In project ${project(task.projectId)}`) : "",
      task.dueDate && task.dueDateSource !== "automatic" ? (zh ? `${date(task.dueDate)}截止` : `Due ${date(task.dueDate)}`) : "",
      task.estimatedHours ? (zh ? `预计 ${duration(task.estimatedHours)}` : `Estimated at ${duration(task.estimatedHours)}`) : "",
    ].filter(Boolean).join(zh ? "，" : " · ");
  };
  if (operation.externalActivity) {
    const entry=operation.externalActivity,start=new Date(entry.startAt),end=new Date(entry.endAt);
    const clock=new Intl.DateTimeFormat(zh?"zh-CN":"en-GB",{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const day=start.toDateString()===end.toDateString()?dates.format(start):calendar.format(start)+"–"+calendar.format(end);
    const minutes=Math.max(1,Math.round(entry.durationMinutes)),duration=zh?`${minutes} 分钟`:`${minutes} min`;
    return [zh?`约 ${duration} · ${day} ${clock.format(start)}–${clock.format(end)}（估算区间）`:`~${duration} · ${day} ${clock.format(start)}–${clock.format(end)} (estimated)`];
  }
  const details = [...operation.undo.added, ...operation.undo.removed].flatMap((task) => {
    const text = snapshot(task);
    if (operation.sync) return [`${operation.undo.added.includes(task) ? (zh ? "新增" : "Added") : (zh ? "删除" : "Removed")} ${quote(task.title)}${text ? " · " + text : ""}`];
    return text ? [withTitle(task.title, text)] : [];
  });
  for (const { title, fields, previousSlot } of operation.undo.changes) {
    const field = new Map(fields.map((change) => [change.key, change]));
    const records = field.get("timelineRecords");
    const nextSlot = (["scheduledDate", "scheduledStart", "scheduledEnd"] as const).map((key, index) =>
      (field.has(key) ? field.get(key)?.after : previousSlot[index]) as string | undefined) as typeof previousSlot;
    const before = slots(records?.before as TimelineRecord[] | undefined, previousSlot);
    const after = slots(records?.after as TimelineRecord[] | undefined, nextSlot);
    const removed = before.filter((item) => !after.includes(item));
    const added = after.filter((item) => !before.includes(item));
    if (removed.length && added.length) details.push(withTitle(title, zh
      ? `排程从 ${list.format(removed)} 改到 ${list.format(added)}`
      : `Moved from ${list.format(removed)} to ${list.format(added)}`));
    else if (added.length) details.push(withTitle(title, zh ? `安排到 ${list.format(added)}` : `Scheduled for ${list.format(added)}`));
    else if (removed.length) details.push(withTitle(title, zh ? `移除了 ${list.format(removed)} 的时间块` : `Removed the time block at ${list.format(removed)}`));

    if (operation.kind !== "edit" && operation.kind !== "sync") continue;
    for (const key of Object.keys(fieldLabels) as (keyof typeof fieldLabels)[]) {
      const change = field.get(key);
      if (!change || (key === "plannedForDate" && (removed.length || added.length))) continue;
      const from = value(key, change.before), to = value(key, change.after);
      if (from === to) continue;
      const name = fieldLabels[key][localeIndex];
      details.push(withTitle(title, zh ? `${name}从 ${from} 改为 ${to}` : `${name} changed from ${from} to ${to}`));
    }
    if (field.has("notes")) details.push(withTitle(title, zh ? (field.get("notes")?.after ? "更新了备注" : "清空了备注") : (field.get("notes")?.after ? "Updated the notes" : "Cleared the notes")));
    if (field.has("recurrence")) details.push(withTitle(title, zh ? "修改了重复规则" : "Updated the repeat rule"));
    const subtasks = field.get("subtasks");
    if (subtasks) {
      const summarize = (items: unknown) => `${countDoneSubtasks(items as Subtask[] | undefined)}/${countSubtasks(items as Subtask[] | undefined)}`;
      const from = summarize(subtasks.before), to = summarize(subtasks.after);
      details.push(withTitle(title, from === to ? (zh ? "更新了子任务" : "Updated the subtasks")
        : zh ? `子任务完成进度从 ${from} 变为 ${to}` : `Subtask progress changed from ${from} to ${to}`));
    }
  }
  for (const change of operation.undo.habitDays || []) {
    const day = change.after;
    if (day && day.completed !== (change.before?.completed ?? false)) {
      details.push(day.completed
        ? (zh ? `打卡日期 ${date(day.date)}` : `Checked in for ${date(day.date)}`)
        : (zh ? `已取消 ${date(day.date)} 的打卡` : `Cleared the check-in for ${date(day.date)}`));
    }
  }
  for (const change of operation.sync?.projects || []) {
    const action = !change.before ? (zh ? "新增项目" : "Added project") : !change.after ? (zh ? "删除项目" : "Removed project") : (zh ? "修改项目" : "Edited project");
    details.push(`${action} ${quote(change.after?.title || change.before?.title || "")}`);
  }
  if (!operation.sync) {
    for (const change of operation.undo.projects || []) {
      const title = quote(change.after?.title || change.before?.title || "");
      if (!change.before) details.push(zh ? `新增项目 ${title}` : `Added project ${title}`);
      else if (!change.after) details.push(zh ? `删除项目 ${title}` : `Removed project ${title}`);
      else if (!change.before.archivedAt && change.after.archivedAt) details.push(zh ? `归档项目 ${title}` : `Archived project ${title}`);
      else if (change.before.archivedAt && !change.after.archivedAt) details.push(zh ? `恢复项目 ${title}` : `Restored project ${title}`);
      else if (!change.before.completed && change.after.completed) details.push(zh ? `完成项目 ${title}` : `Completed project ${title}`);
      else if (change.before.title !== change.after.title) details.push(zh ? `项目名称改为 ${title}` : `Renamed project to ${title}`);
      else if (change.before.nextTaskId !== change.after.nextTaskId) details.push(zh ? `更新项目下一步任务` : `Updated project next task`);
      else details.push(zh ? `修改项目 ${title}` : `Edited project ${title}`);
    }
  }
  for (const change of operation.undo.projectProgressBlocks || []) {
    const block = change.after || change.before;
    if (!block) continue;
    const range = slot(block.scheduledDate, block.scheduledStart, block.scheduledEnd, block.scheduledEndDate);
    if (!change.before) details.push(zh ? `安排项目时间块 ${range}` : `Scheduled project block for ${range}`);
    else if (!change.after) details.push(zh ? `移除项目时间块 ${range}` : `Removed project block at ${range}`);
    else if (change.before.scheduledDate !== change.after.scheduledDate || change.before.scheduledStart !== change.after.scheduledStart || change.before.scheduledEnd !== change.after.scheduledEnd || change.before.scheduledEndDate !== change.after.scheduledEndDate) {
      const from = slot(change.before.scheduledDate, change.before.scheduledStart, change.before.scheduledEnd, change.before.scheduledEndDate);
      details.push(zh ? `项目时间块从 ${from} 改到 ${range}` : `Project block moved from ${from} to ${range}`);
    } else details.push(zh ? `更新项目时间块 ${range}` : `Updated project block at ${range}`);
  }
  for (const change of operation.undo.timeEntries || []) {
    const entry = change.after || change.before;
    if (!entry || operation.externalActivity) continue;
    const minutes = Math.max(1, Math.round(entry.durationMinutes));
    const dur = zh ? `${minutes} 分钟` : `${minutes} min`;
    if (!change.before) details.push(zh ? `记录专注时长 ${dur}` : `Recorded ${dur} of focus time`);
    else if (!change.after) details.push(zh ? `移除专注记录 ${dur}` : `Removed ${dur} focus entry`);
    else details.push(zh ? `更新专注记录 ${dur}` : `Updated ${dur} focus entry`);
  }
  for (const change of operation.undo.scheduleTemplates || []) {
    const title = quote(change.after?.title || change.before?.title || "");
    if (!change.before) details.push(zh ? `创建日程模板 ${title}` : `Created schedule template ${title}`);
    else if (!change.after) details.push(zh ? `删除日程模板 ${title}` : `Deleted schedule template ${title}`);
    else details.push(zh ? `修改日程模板 ${title}` : `Updated schedule template ${title}`);
  }
  for (const change of operation.undo.events || []) {
    const title = quote(change.after?.title || change.before?.title || "");
    if (!change.before) details.push(zh ? `创建日程事件 ${title}` : `Created calendar event ${title}`);
    else if (!change.after) details.push(zh ? `删除日程事件 ${title}` : `Deleted calendar event ${title}`);
    else details.push(zh ? `修改日程事件 ${title}` : `Updated calendar event ${title}`);
  }
  for (const change of operation.undo.aiMemories || []) {
    const content = (change.after?.content || change.before?.content || "").trim().slice(0, 40);
    if (!change.before) details.push(zh ? `添加 AI 记忆 ${quote(content)}` : `Added AI memory ${quote(content)}`);
    else if (!change.after) details.push(zh ? `删除 AI 记忆 ${quote(content)}` : `Deleted AI memory ${quote(content)}`);
    else details.push(zh ? `修改 AI 记忆 ${quote(content)}` : `Updated AI memory ${quote(content)}`);
  }
  return details;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function TaskOperationHistory({
  operations,
  projects,
  lang,
  now,
  label,
  onUndo,
  onRedo,
  onBatchUndo,
  onBatchRedo,
  onDeleteOperations,
  historyHost,
}: {
  operations: TaskOperation[];
  projects: Project[];
  lang: Language;
  now: Date;
  label: string;
  onUndo: (operation: TaskOperation) => void | Promise<unknown>;
  onRedo?: (operation: TaskOperation) => void | Promise<unknown>;
  onBatchUndo?: (operations: TaskOperation[]) => void | Promise<unknown>;
  onBatchRedo?: (operations: TaskOperation[]) => void | Promise<unknown>;
  onDeleteOperations?: (ids: string[]) => void | Promise<unknown>;
  historyHost?: () => TaskBatchHost;
}) {
  const effectiveRedo = onRedo ?? (historyHost ? (op: TaskOperation) => runRedoOperation(op, historyHost()) : undefined);
  const effectiveBatchUndo = onBatchUndo ?? (historyHost ? (ops: TaskOperation[]) => runBatchOperation(ops, "undo", historyHost()) : undefined);
  const effectiveBatchRedo = onBatchRedo ?? (historyHost ? (ops: TaskOperation[]) => runBatchOperation(ops, "redo", historyHost()) : undefined);
  const effectiveDelete = onDeleteOperations ?? (historyHost ? (ids: string[]) => runDeleteOperations(ids, historyHost()) : undefined);
  const zh = lang === "zh";
  const locale = zh ? "zh-CN" : "en-GB";
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const calendar = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
  const dates = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const todayLabel = calendar.format(now);
  const yesterdayLabel = calendar.format(yesterday);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const lastClickedIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const valid = new Set(operations.map((op) => op.id));
    setSelectedIds((prev) => {
      if (!prev.size) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [operations]);

  const selectedOps = useMemo(
    () => operations.filter((op) => selectedIds.has(op.id)),
    [operations, selectedIds],
  );
  const undoableSelected = useMemo(() => selectedOps.filter((op) => !op.undone), [selectedOps]);
  const redoableSelected = useMemo(
    () => selectedOps.filter((op) => Boolean(op.undone) && canRedoTaskOperation(op)),
    [selectedOps],
  );
  const allSelected = operations.length > 0 && selectedIds.size === operations.length;
  const someSelected = selectedIds.size > 0 && !allSelected;

  const rangeMatchedIds = useMemo(() => {
    const startMs = rangeStart ? Date.parse(rangeStart) : -Infinity;
    const endMs = rangeEnd ? Date.parse(rangeEnd) + 59_999 : Infinity;
    if (!Number.isFinite(startMs) && !Number.isFinite(endMs)) return [];
    if (rangeStart && Number.isNaN(startMs)) return [];
    if (rangeEnd && Number.isNaN(endMs)) return [];
    if (!rangeStart && !rangeEnd) return [];
    return operations
      .filter((op) => {
        const ms = Date.parse(op.at);
        return ms >= startMs && ms <= endMs;
      })
      .map((op) => op.id);
  }, [operations, rangeStart, rangeEnd]);

  const applyRangePreset = (preset: "15m" | "1h" | "today") => {
    const end = new Date(now);
    const start = new Date(now);
    if (preset === "15m") start.setMinutes(start.getMinutes() - 15);
    else if (preset === "1h") start.setHours(start.getHours() - 1);
    else start.setHours(0, 0, 0, 0);
    const startStr = toLocalDateTimeInput(start);
    const endStr = toLocalDateTimeInput(end);
    setRangeStart(startStr);
    setRangeEnd(endStr);
    const startMs = start.getTime();
    const endMs = end.getTime() + 59_999;
    setSelectedIds(new Set(operations.filter((op) => {
      const ms = Date.parse(op.at);
      return ms >= startMs && ms <= endMs;
    }).map((op) => op.id)));
  };

  const toggleRow = (index: number, id: string, shiftKey: boolean) => {
    const anchor = lastClickedIndexRef.current;
    if (shiftKey && anchor !== null && anchor >= 0 && anchor < operations.length) {
      const lo = Math.min(anchor, index);
      const hi = Math.max(anchor, index);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (let i = lo; i <= hi; i += 1) next.add(operations[i].id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }
    lastClickedIndexRef.current = index;
  };

  const runBatchAction = async (kind: "undo" | "redo" | "delete") => {
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      if (kind === "undo" && undoableSelected.length) {
        if (effectiveBatchUndo) await effectiveBatchUndo(undoableSelected);
        else for (const op of undoableSelected) await onUndo(op);
      } else if (kind === "redo" && redoableSelected.length) {
        if (effectiveBatchRedo) await effectiveBatchRedo(redoableSelected);
        else if (effectiveRedo) for (const op of redoableSelected) await effectiveRedo(op);
      } else if (kind === "delete" && selectedOps.length && effectiveDelete) {
        await effectiveDelete(selectedOps.map((op) => op.id));
      }
      setSelectedIds(new Set());
      lastClickedIndexRef.current = null;
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <section className="df-task-history" aria-label={label}>
      {operations.length === 0 ? (
        <EmptyState compact title={zh ? "最近三天没有任务操作" : "No task activity in the last three days"} />
      ) : (
        <>
          <div className="df-task-history-toolbar">
            <label className="df-task-history-select-all">
              <input
                type="checkbox"
                className="df-task-history-check"
                checked={allSelected}
                ref={(el) => { if (el) el.indeterminate = someSelected; }}
                onChange={(event) => {
                  lastClickedIndexRef.current = null;
                  setSelectedIds(event.target.checked ? new Set(operations.map((op) => op.id)) : new Set());
                }}
              />
              <span>{zh ? "全选" : "Select all"}</span>
            </label>
            <Button
              variant="text"
              className="df-task-history-range-toggle"
              aria-expanded={rangeOpen}
              onClick={() => setRangeOpen((open) => !open)}
            >
              {zh ? "按时间段" : "Time range"}
            </Button>
          </div>
          <div className="df-task-history-range-collapse" data-open={rangeOpen ? "true" : "false"} aria-hidden={!rangeOpen}>
            <div className="df-task-history-range-clip">
              <div className="df-task-history-range-panel">
                <div className="df-task-history-range-presets">
                  <Button onClick={() => applyRangePreset("15m")}>{zh ? "最近 15 分钟" : "Last 15m"}</Button>
                  <Button onClick={() => applyRangePreset("1h")}>{zh ? "最近 1 小时" : "Last 1h"}</Button>
                  <Button onClick={() => applyRangePreset("today")}>{zh ? "今天" : "Today"}</Button>
                </div>
                <div className="df-task-history-range-inputs">
                  <input
                    type="datetime-local"
                    aria-label={zh ? "开始时间" : "Start time"}
                    value={rangeStart}
                    onChange={(event) => setRangeStart(event.target.value)}
                  />
                  <span aria-hidden="true">–</span>
                  <input
                    type="datetime-local"
                    aria-label={zh ? "结束时间" : "End time"}
                    value={rangeEnd}
                    onChange={(event) => setRangeEnd(event.target.value)}
                  />
                </div>
                <div className="df-task-history-range-actions">
                  <Button
                    disabled={!rangeMatchedIds.length}
                    onClick={() => {
                      setSelectedIds(new Set(rangeMatchedIds));
                      lastClickedIndexRef.current = null;
                    }}
                  >
                    {zh ? `选中该时段 (${rangeMatchedIds.length})` : `Select range (${rangeMatchedIds.length})`}
                  </Button>
                  {effectiveDelete && rangeMatchedIds.length > 0 && (
                    <Button
                      className="df-task-history-danger-btn"
                      disabled={batchBusy}
                      onClick={() => {
                        setBatchBusy(true);
                        void Promise.resolve(effectiveDelete(rangeMatchedIds)).finally(() => {
                          setBatchBusy(false);
                          setSelectedIds(new Set());
                        });
                      }}
                    >
                      {zh ? "删除该时段记录" : "Delete range"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
          {selectedIds.size > 0 && (
            <div className="df-task-history-batch" role="region" aria-label={zh ? "批量操作" : "Batch actions"}>
              <span className="df-task-history-batch-count">
                {zh ? `已选 ${selectedIds.size} 项` : `${selectedIds.size} selected`}
              </span>
              <div className="df-task-history-batch-actions">
                {undoableSelected.length > 0 && (
                  <UndoButton disabled={batchBusy} onClick={() => void runBatchAction("undo")}>
                    {batchBusy ? (zh ? "撤回中…" : "Undoing…") : (zh ? `撤回 (${undoableSelected.length})` : `Undo (${undoableSelected.length})`)}
                  </UndoButton>
                )}
                {redoableSelected.length > 0 && effectiveRedo && (
                  <Button disabled={batchBusy} onClick={() => void runBatchAction("redo")}>
                    {zh ? `取消撤回 (${redoableSelected.length})` : `Redo (${redoableSelected.length})`}
                  </Button>
                )}
                {effectiveDelete && (
                  <Button className="df-task-history-danger-btn" disabled={batchBusy} onClick={() => void runBatchAction("delete")}>
                    {zh ? "删除记录" : "Delete"}
                  </Button>
                )}
                <Button variant="text" disabled={batchBusy} onClick={() => { setSelectedIds(new Set()); lastClickedIndexRef.current = null; }}>
                  {zh ? "取消" : "Clear"}
                </Button>
              </div>
            </div>
          )}
          <ol className="df-task-history-list">
            {operations.map((operation, index) => {
              const date = new Date(operation.at);
              const day = calendar.format(date);
              const dayLabel = day === todayLabel ? (zh ? "今天" : "Today")
                : day === yesterdayLabel ? (zh ? "昨天" : "Yesterday") : day;
              const description = describeOperation(operation, lang);
              const details = describeOperationDetails(operation, lang, projects, dates, calendar);
              const selected = selectedIds.has(operation.id);
              const redoable = Boolean(operation.undone && effectiveRedo && canRedoTaskOperation(operation));
              const isBusy = busyId === operation.id || batchBusy;
              return (
                <li className={`df-task-history-row${selected ? " is-selected" : ""}`} key={operation.id} tabIndex={-1}>
                  <input
                    type="checkbox"
                    className="df-task-history-check"
                    checked={selected}
                    aria-label={`${zh ? "选择" : "Select"} · ${description}`}
                    onChange={() => {}}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleRow(index, operation.id, event.shiftKey);
                    }}
                  />
                  <div>
                    <time dateTime={operation.at} title={`${day} ${clock.format(date)}`}>{dayLabel} {clock.format(date)}</time>
                    <p>{description}</p>
                    {details.map((detail, detailIndex) => <p key={detailIndex} className="df-task-history-detail">{detail}</p>)}
                  </div>
                  {operation.undone ? (
                    redoable ? (
                      <button
                        type="button"
                        className="df-task-history-undone is-redoable"
                        disabled={isBusy}
                        title={zh ? "点击取消撤回（恢复此操作）" : "Click to cancel undo and restore"}
                        aria-label={zh ? `取消撤回 · ${description}` : `Cancel undo · ${description}`}
                        onClick={() => {
                          setBusyId(operation.id);
                          void Promise.resolve(effectiveRedo!(operation)).finally(() => setBusyId((cur) => cur === operation.id ? null : cur));
                        }}
                      >
                        {busyId === operation.id ? (zh ? "恢复中…" : "Restoring…") : (zh ? "已撤回" : "Undone")}
                      </button>
                    ) : (
                      <span
                        className="df-task-history-undone"
                        role="status"
                        title={zh ? "此记录不支持取消撤回" : "This entry cannot be restored"}
                      >
                        {zh ? "已撤回" : "Undone"}
                      </span>
                    )
                  ) : (
                    <UndoButton
                      disabled={isBusy}
                      aria-label={`${t(lang, "toast.undo")} · ${description}`}
                      onClick={(event) => {
                        if (event.currentTarget.matches(":focus-visible")) {
                          event.currentTarget.closest("li")?.focus({ preventScroll: true });
                        }
                        setBusyId(operation.id);
                        void Promise.resolve(onUndo(operation)).finally(() => setBusyId((cur) => cur === operation.id ? null : cur));
                      }}
                    >
                      {t(lang, "toast.undo")}
                    </UndoButton>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
