import type { AiAction } from "../aiAssistantApi";
import type { Language } from "../types";
import { t } from "../i18n";
import { clockTimeSpanMinutes } from "../utils/timelineRecords";
import { SLOT_MINUTES, addMinutes, formatMinutes, type AiSessionMessage } from "../WorkspacePresentation";
import { CloseButton } from "./UiPrimitives";

const TIME_OPTIONS = ["08:00", "09:00", "10:00", "14:00", "16:00", "18:00", "20:00", "21:00"];
const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 150, 180];

export type AiActionEditMenu = { messageId: string; index: number; kind: "time" | "duration" | "project" } | null;

export default function AiActionList({
  message,
  lang,
  tasks,
  projects,
  actionPatches,
  editMenu,
  setEditMenu,
  onPatchAction,
  onConfirmAction,
  onDismissAction,
  onToggleAction,
  onSetAllActions,
  onAdoptSelected,
  onRejectSelected,
}: {
  message: AiSessionMessage;
  lang: Language;
  tasks: { id: string; title: string }[];
  projects: { id: string; title: string; color?: string }[];
  actionPatches: Record<string, Record<number, Record<string, unknown>>>;
  editMenu: AiActionEditMenu;
  setEditMenu: React.Dispatch<React.SetStateAction<AiActionEditMenu>>;
  onPatchAction: (messageId: string, index: number, patch: Record<string, unknown>) => void;
  onConfirmAction: (messageId: string, action: AiAction, index: number) => void;
  onDismissAction: (messageId: string, action: AiAction, index: number) => void;
  onToggleAction: (messageId: string, index: number) => void;
  onSetAllActions: (messageId: string, checked: boolean) => void;
  onAdoptSelected: (messageId: string) => void;
  onRejectSelected: (messageId: string) => void;
}) {
  const zh = lang === "zh";
  const actions = message.actions || [];
  if (!actions.length) return null;
  const text = {
    parsed: zh ? "建议操作" : "Suggested actions",
    selectAll: zh ? "全选" : "All",
    selectNone: zh ? "全不选" : "None",
    itemUnit: zh ? "项" : "items",
    task: zh ? "任务" : "Task",
    unassigned: zh ? "未归属" : "Unassigned",
    cancelRound: zh ? "取消本轮" : "Reject round",
    addSelected: zh ? "一键添加选中项" : "Add selected",
  };
  const menuIs = (index: number, kind: "time" | "duration" | "project") =>
    editMenu?.messageId === message.id && editMenu.index === index && editMenu.kind === kind;
  const toggleMenu = (index: number, kind: "time" | "duration" | "project") => {
    setEditMenu((current) => current?.messageId === message.id && current.index === index && current.kind === kind ? null : { messageId: message.id, index, kind });
  };
  const patchTime = (index: number, action: Record<string, unknown>, startTime: string) => {
    const minutes = Number(action.durationMinutes) || (typeof action.end === "string" || typeof action.endTime === "string"
      ? Math.max(clockTimeSpanMinutes(startTime, (action.end || action.endTime) as string), SLOT_MINUTES)
      : 60);
    onPatchAction(message.id, index, { start: startTime, startTime, end: addMinutes(startTime, minutes), endTime: addMinutes(startTime, minutes), durationMinutes: minutes });
    setEditMenu(null);
  };
  const patchDuration = (index: number, action: Record<string, unknown>, minutes: number) => {
    const startTime = (action.start || action.startTime) as string | undefined;
    onPatchAction(message.id, index, { durationMinutes: minutes, ...(startTime ? { end: addMinutes(startTime, minutes), endTime: addMinutes(startTime, minutes) } : {}) });
    setEditMenu(null);
  };
  return (
    <div className="df-ai-actions">
      <div className="df-ai-action-header">
        <span>{text.parsed}</span>
        <div>
          <button onClick={() => onSetAllActions(message.id, true)}>{text.selectAll}</button>
          <button onClick={() => onSetAllActions(message.id, false)}>{text.selectNone}</button>
          <small>{actions.length} {text.itemUnit}</small>
        </div>
      </div>
      {actions.map((action, i) => {
        const patchedAction = { ...action, ...(actionPatches[message.id]?.[i] || {}) } as AiAction;
        const a = patchedAction as Record<string, unknown>;
        const title = a.title as string || a.type as string;
        const date = a.date as string | undefined;
        const start = (a.start || a.startTime) as string | undefined;
        const end = (a.end || a.endTime) as string | undefined;
        const dur = a.durationMinutes as number | undefined;
        const projectName = (a.projectName as string) || undefined;
        const projectId = (a.projectId as string) || undefined;
        const reason = typeof a.reason === "string" ? a.reason : undefined;
        const isSubtaskAction = patchedAction.type === "create_subtasks";
        const subtaskSuggestions = isSubtaskAction ? (patchedAction.subtasks || []) : [];
        const targetTaskTitle = isSubtaskAction
          ? tasks.find((task) => task.id === patchedAction.taskId)?.title || (zh ? "所选任务" : "Selected task")
          : "";
        const isAccepted = patchedAction.type === "none";
        const proj = projectId ? projects.find((p) => String(p.id) === String(projectId)) : null;
        const finalProjectName = projectName || proj?.title || text.unassigned;
        const projColor = proj?.color;
        return (
          <div key={i} className={`df-ai-task-card ${isAccepted ? "accepted" : ""}`}>
            {(patchedAction.type === "import_schedule_item" || patchedAction.type === "schedule_task") && (
              <input className="df-ai-import-check" aria-label={zh ? `选择 ${title}` : `Select ${title}`} type="checkbox" checked={message.selectedActions?.[i] !== false} onChange={() => onToggleAction(message.id, i)} />
            )}
            {projColor && <span className="df-ai-task-strip" style={{ background: projColor }} />}
            <div className="df-ai-task-body">
              {isSubtaskAction ? <>
                <div className="df-ai-task-row-top"><strong>{zh ? `拆解「${targetTaskTitle}」` : `Break down “${targetTaskTitle}”`}</strong></div>
                <ul className="df-ai-subtask-preview">
                  {subtaskSuggestions.map((subtask, subtaskIndex) => <li key={`${subtask.title}-${subtaskIndex}`}><span>{subtaskIndex + 1}</span><strong>{subtask.title}</strong>{subtask.estimateMinutes ? <small>{formatMinutes(subtask.estimateMinutes)}</small> : null}</li>)}
                </ul>
                {reason && <div className="df-ai-task-row-bot"><small>{reason}</small></div>}
              </> : <>
                <div className="df-ai-task-row-top">
                  <strong>{title}</strong>
                  {start && end && <button className="df-ai-chip-button mono" onClick={() => toggleMenu(i, "time")}>{start} - {end}</button>}
                </div>
                <div className="df-ai-task-row-mid">
                  <span className="df-ai-task-project">{text.task}</span>
                  <button className="df-ai-chip-button" onClick={() => toggleMenu(i, "project")}># {finalProjectName}</button>
                  {a.recurrence ? <span className="df-ai-task-project">↻ {(a.recurrence as { frequency?: string }).frequency}</span> : null}
                </div>
                <div className="df-ai-task-row-bot">
                  {dur && <button className="df-ai-chip-button" onClick={() => toggleMenu(i, "duration")}>{formatMinutes(dur)}</button>}
                  {date && <span className="df-ai-task-dur">{date}</span>}
                  {reason && <small>{reason}</small>}
                  {typeof a.warning === "string" && <small>{a.warning}</small>}
                </div>
                {menuIs(i, "time") && <div className="df-ai-action-menu">{TIME_OPTIONS.map((option) => <button key={option} onClick={() => patchTime(i, a, option)}>{option}</button>)}</div>}
                {menuIs(i, "duration") && <div className="df-ai-action-menu">{DURATION_OPTIONS.map((option) => <button key={option} onClick={() => patchDuration(i, a, option)}>{formatMinutes(option)}</button>)}</div>}
                {menuIs(i, "project") && <div className="df-ai-action-menu"><button onClick={() => { onPatchAction(message.id, i, { projectId: "", projectName: "" }); setEditMenu(null); }}>{text.unassigned}</button>{projects.map((project) => <button key={project.id} onClick={() => { onPatchAction(message.id, i, { projectId: project.id, projectName: project.title }); setEditMenu(null); }}><span className="df-ai-project-dot" style={{ background: project.color || "var(--accent-active)" }} />{project.title}</button>)}</div>}
              </>}
            </div>
            {!isAccepted && (
              <div className="df-ai-task-actions">
                <button className="df-ai-task-accept" aria-label={`${t(lang, "aiPanel.adopt")}: ${title}`} onClick={() => onConfirmAction(message.id, patchedAction, i)} title={t(lang, "aiPanel.adopt")}>✓</button>
                <CloseButton className="df-ai-task-cancel" onClick={() => onDismissAction(message.id, patchedAction, i)} label={t(lang, "aiPanel.cancel")} />
              </div>
            )}
            {isAccepted && <span className="df-ai-task-done">{t(lang, "aiPanel.adopted")}</span>}
          </div>
        );
      })}
      <div className="df-ai-import-bulk">
        <button onClick={() => onRejectSelected(message.id)}>{text.cancelRound}</button>
        <button className="primary" disabled={!actions.some((_, index) => message.selectedActions?.[index] !== false)} onClick={() => onAdoptSelected(message.id)}>{text.addSelected}</button>
      </div>
    </div>
  );
}
