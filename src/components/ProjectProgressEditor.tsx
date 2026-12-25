import React, { useEffect, useState } from "react";
import type { Language, Project, ProjectProgressBlock, Task } from "../types";
import { PROJECT_LINK_LIMIT, normalizeProjectLinks, projectTaskProgress, sanitizeProjectLink } from "../utils/projectPrototype";
import { isProjectProgressBlock } from "../utils/projectProgress";
import { EditorRemove } from "./EntityEditor";
import { Button, Input } from "./UiPrimitives";
import { TaskActions, TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox } from "./TaskBlock";
import { categories, formatDuration, taskBlockPriorityFor } from "../WorkspacePresentation";
import { UiCheckIcon } from "./UiIcons";
import "./ProjectProgressEditor.css";

export function ProjectProgressFields({ block, lang, onSave, onDelete, onDirty }: {
  block: ProjectProgressBlock; lang: Language;
  onSave: (block: ProjectProgressBlock) => void; onDelete: () => void; onDirty?: (id: string, dirty: boolean) => void;
}) {
  const zh = lang === "zh";
  const [dates, setDates] = useState({ scheduledDate: block.scheduledDate, scheduledEndDate: block.scheduledEndDate || block.scheduledDate });
  const [start, setStart] = useState(block.scheduledStart);
  const [end, setEnd] = useState(block.scheduledEnd);
  const [notes, setNotes] = useState(block.notes);
  const draft = { ...block, ...dates, scheduledStart: start, scheduledEnd: end, notes };
  const valid = isProjectProgressBlock(draft);
  const dirty = draft.scheduledDate !== block.scheduledDate
    || draft.scheduledEndDate !== (block.scheduledEndDate || block.scheduledDate)
    || draft.scheduledStart !== block.scheduledStart || draft.scheduledEnd !== block.scheduledEnd || draft.notes !== block.notes;
  useEffect(() => { onDirty?.(block.id, dirty); }, [block.id, dirty, onDirty]);

  return <section className="df-project-progress-editor" aria-label={zh ? "项目时间块" : "Project time block"}>
    <h3>{zh ? "项目时间块" : "Project time block"}</h3>
    <div className="df-project-progress-fields">
      <label>{zh ? "开始日期" : "Start date"}<Input type="date" value={dates.scheduledDate} onChange={event => {
        const value = event.currentTarget.value;
        setDates(previous => ({ scheduledDate: value,
          scheduledEndDate: value && (previous.scheduledDate === previous.scheduledEndDate || previous.scheduledEndDate < value) ? value : previous.scheduledEndDate }));
      }} /></label>
      <label>{zh ? "开始时间" : "Start time"}<Input type="time" value={start} onChange={event => setStart(event.currentTarget.value)} /></label>
      <label>{zh ? "结束日期" : "End date"}<Input type="date" required min={dates.scheduledDate} value={dates.scheduledEndDate} onChange={event => {
        const value = event.currentTarget.value;
        setDates(previous => ({ ...previous, scheduledEndDate: value }));
      }} /></label>
      <label>{zh ? "结束时间" : "End time"}<Input type="time" value={end} onChange={event => setEnd(event.currentTarget.value)} /></label>
    </div>
    {(!valid || !dates.scheduledEndDate) && <p role="alert">{zh ? "结束时间须晚于开始时间，时长不能超过一天。" : "End must be after start, with a duration of at most one day."}</p>}
    <label>{zh ? "时间块备注" : "Time-block notes"}<textarea className="ui-input" value={notes} onChange={event => setNotes(event.currentTarget.value)} rows={2} /></label>
    <div className="df-project-progress-actions">
      <EditorRemove confirmLabel={zh ? "确认删除" : "Confirm"} onClick={onDelete}>{zh ? "删除时间块" : "Delete time block"}</EditorRemove>
      <Button disabled={!valid || !dates.scheduledEndDate} onClick={() => onSave(draft)}>{zh ? "保存时间块" : "Save time block"}</Button>
    </div>
  </section>;
}

export function ProjectEditorTasks({ project, projects, tasks, lang, onToggle, onMove, onAdd, onPin, onOpenTask }: {
  project: Project; projects: readonly Project[]; tasks: readonly Task[]; lang: Language;
  onToggle: (id: string) => void; onMove: (id: string, projectId: string) => void; onAdd: (title: string) => void;
  onPin?: (taskId: string) => void; onOpenTask?: (task: Task) => void;
}) {
  const zh = lang === "zh";
  const [newTask, setNewTask] = useState("");
  const [onlyRemaining, setOnlyRemaining] = useState(true);
  const progress = projectTaskProgress(tasks);
  const visibleTasks = onlyRemaining ? progress.remaining : tasks;
  const nextTaskId = progress.remaining.some(task => task.id === project.nextTaskId) ? project.nextTaskId : "";
  const projectAccent = project.color || categories[project.category].color;
  return <section className="df-project-progress-editor" aria-label={zh ? "项目任务" : "Project tasks"}>
    <div className="df-detail-section-head">
      <h3>{zh ? "项目任务" : "Project tasks"}</h3>
      <Button variant="text" onClick={() => setOnlyRemaining(current => !current)} aria-pressed={onlyRemaining}
        aria-label={onlyRemaining ? (zh ? "显示所有任务" : "Show all tasks") : (zh ? "只显示未完成任务" : "Show unfinished tasks")}>
        {onlyRemaining
          ? (zh ? `未完成 ${progress.remaining.length}/${progress.total} · 显示全部` : `${progress.remaining.length}/${progress.total} open · Show all`)
          : (zh ? `已完成 ${progress.completed}/${progress.total} · 仅看未完成` : `${progress.completed}/${progress.total} done · Open only`)}
      </Button>
    </div>
    {onPin && progress.remaining.length > 0 && <label className="df-project-next-task">
      <span>{zh ? "下一步" : "Next step"}</span>
      <select className="ui-input" value={nextTaskId || ""} onChange={event => onPin(event.currentTarget.value)}>
        <option value="">{zh ? "未指定" : "Not set"}</option>
        {progress.remaining.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select>
    </label>}
    {onlyRemaining && !visibleTasks.length && <p>{zh ? "没有未完成的任务" : "No unfinished tasks"}</p>}
    {visibleTasks.length > 0 && <div className="df-project-editor-task-list" role="list">{visibleTasks.map(task => (
      <div key={task.id} role="listitem">
        <TaskBlock
          as="article"
          variant="candidate"
          appearance="calm"
          priority={taskBlockPriorityFor(task.priority)}
          checked={task.completed}
          projectColor={projectAccent}
          className={`df-task-card df-project-editor-task${task.completed ? " completed" : ""}`}
          dataAttrs={{ kind: "task" }}
          lang={lang}
          onClick={onOpenTask ? () => onOpenTask(task) : undefined}
          tabIndex={onOpenTask ? 0 : undefined}
          onKeyDown={onOpenTask ? event => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              onOpenTask(task);
            }
          } : undefined}
        >
          <TaskBlockRow>
            <TaskCheckbox
              lang={lang}
              checked={task.completed}
              priority={task.priority}
              ariaLabel={zh
                ? `${task.completed ? "重新打开" : "完成"}：${task.title}`
                : `${task.completed ? "Reopen" : "Complete"}: ${task.title}`}
              onClick={event => {
                event.stopPropagation();
                onToggle(task.id);
              }}
            >
              {task.completed && <UiCheckIcon size={12} />}
            </TaskCheckbox>
            <TaskBlockContent title={task.title}>
              {task.dueDate ? <span className="df-project-editor-task-meta">{task.dueDate}</span> : null}
            </TaskBlockContent>
            {task.estimatedHours ? <TaskBlockDuration>{formatDuration(task.estimatedHours)}</TaskBlockDuration> : null}
            <TaskActions onClick={event => event.stopPropagation()}>
              <select
                className="ui-input df-project-editor-task-move"
                aria-label={zh ? `移动任务：${task.title}` : `Move task: ${task.title}`}
                value={project.id}
                onChange={event => onMove(task.id, event.currentTarget.value)}
              >
                <option value={project.id}>{zh ? "移动" : "Move"}</option>
                <option value="">{zh ? "未归属" : "Unassigned"}</option>
                {projects.filter(item => item.id !== project.id && !item.archivedAt).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </TaskActions>
          </TaskBlockRow>
        </TaskBlock>
      </div>
    ))}</div>}
    {!project.archivedAt && <form className="df-project-progress-add" onSubmit={event => {
      event.preventDefault();
      if (!newTask.trim()) return;
      onAdd(newTask.trim());
      setNewTask("");
    }}>
      <Input aria-label={zh ? "新任务名称" : "New task title"} value={newTask} onChange={event => setNewTask(event.currentTarget.value)} />
      <Button type="submit" disabled={!newTask.trim()}>{zh ? "添加任务" : "Add task"}</Button>
    </form>}
  </section>;
}

export function ProjectEditorLinks({ project, lang, editing, onCloseEditor, onChange }: {
  project: Project; lang: Language; editing: boolean; onCloseEditor: () => void; onChange: (links: string[] | undefined) => void;
}) {
  const zh = lang === "zh";
  const [linkDraft, setLinkDraft] = useState("");
  const links = project.links || [];
  const valid = sanitizeProjectLink(linkDraft);
  return <section className="df-project-progress-editor" aria-label={zh ? "项目链接" : "Project links"}>
    <h3>{zh ? "项目链接" : "Project links"}</h3>
    {links.length > 0 && <ul>{links.map(link => <li key={link}>
      <a href={link} rel="noopener noreferrer" target="_blank">{link}</a>
      <Button variant="text" aria-label={zh ? `移除链接：${link}` : `Remove link: ${link}`} onClick={() => onChange(normalizeProjectLinks(links.filter(value => value !== link)))}>{zh ? "移除" : "Remove"}</Button>
    </li>)}</ul>}
    {editing && <form className="df-project-progress-add" onSubmit={event => {
      event.preventDefault();
      if (!valid || links.length >= PROJECT_LINK_LIMIT) return;
      onChange(normalizeProjectLinks([...links, valid]));
      setLinkDraft("");
      onCloseEditor();
    }}>
      <Input type="url" autoFocus placeholder="https://" aria-label={zh ? "链接地址" : "Link URL"} maxLength={2048} value={linkDraft} onChange={event => setLinkDraft(event.currentTarget.value)} />
      <Button type="submit" disabled={!valid || links.length >= PROJECT_LINK_LIMIT}>{zh ? "添加" : "Add"}</Button>
      <Button variant="text" onClick={() => { setLinkDraft(""); onCloseEditor(); }}>{zh ? "取消" : "Cancel"}</Button>
    </form>}
  </section>;
}
