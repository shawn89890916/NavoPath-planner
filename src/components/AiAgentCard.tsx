import React from "react";
import type { AgentCommand, AgentEntity, AgentOperation, AgentRunState, Language } from "../types";
import { UndoButton } from "./UiPrimitives";
import { t } from "../i18n";

const OP_LABEL: Record<AgentOperation, [string, string]> = {
  create: ["创建", "Create"],
  update: ["更新", "Update"],
  schedule: ["安排", "Schedule"],
  reschedule: ["改期", "Reschedule"],
  unschedule: ["取消排程", "Unschedule"],
  complete: ["完成", "Complete"],
  checkin: ["打卡", "Check in"],
  append_subtasks: ["添加子任务", "Add subtasks"],
  archive: ["归档", "Archive"],
  delete: ["删除", "Delete"],
  skip_occurrence: ["停课", "Skip class"],
  reschedule_occurrence: ["调课", "Reschedule class"],
  set_holidays: ["标记放假", "Set holidays"],
  set_day_swap: ["调休换日", "Swap weekday"],
  update_group: ["更新课表", "Update timetable"],
  delete_group: ["删除课表", "Remove timetable"],
  update_settings: ["修改设置", "Update settings"],
  navigate: ["打开", "Open"],
  ui_action: ["操作", "Action"],
  start: ["开始计时", "Start timer"],
  pause: ["暂停计时", "Pause timer"],
};

const ENTITY_LABEL: Record<AgentEntity, [string, string]> = {
  task: ["任务", "task"],
  project: ["项目", "project"],
  habit: ["习惯", "habit"],
  note: ["笔记", "note"],
  memory: ["记忆", "memory"],
  template: ["日程模板", "template"],
  course: ["课程", "class"],
  timetable: ["课表", "timetable"],
  settings: ["设置", "settings"],
  integration: ["外部日历", "calendar"],
  app: ["视图", "view"],
  timer: ["专注计时", "timer"],
};

const PRIORITY_LABEL: Record<string, [string, string]> = {
  high: ["高", "High"],
  medium: ["中", "Medium"],
  low: ["低", "Low"],
};

const FIELD_LABEL: Record<string, [string, string]> = {
  title: ["名称", "Title"],
  content: ["内容", "Content"],
  projectId: ["所属项目", "Project"],
  dueDate: ["截止日期", "Due"],
  durationMinutes: ["时长", "Duration"],
  priority: ["优先级", "Priority"],
  category: ["分类", "Category"],
  notes: ["备注", "Notes"],
  status: ["状态", "Status"],
  enabled: ["状态", "Status"],
  recurrence: ["重复", "Repeat"],
  startTime: ["开始", "Start"],
  endTime: ["结束", "End"],
  details: ["地点", "Location"],
  dates: ["日期", "Dates"],
  sourceWeekday: ["按周几", "Follow day"],
};

function commandHeading(command: AgentCommand, zh: boolean): string {
  const op = OP_LABEL[command.operation]?.[zh ? 0 : 1] || command.operation;
  const entity = ENTITY_LABEL[command.entity]?.[zh ? 0 : 1] || command.entity;
  return zh ? `${op}${entity}` : `${op} ${entity}`;
}

function formatDuration(minutes: number, zh: boolean): string {
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (zh) return hrs > 0 ? (mins > 0 ? `${hrs} 小时 ${mins} 分钟` : `${hrs} 小时`) : `${mins} 分钟`;
  return hrs > 0 ? (mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`) : `${mins} min`;
}

function formatRecurrence(value: unknown, zh: boolean): string {
  if (!value || typeof value !== "object") return String(value ?? "");
  const freq = String((value as Record<string, unknown>).frequency || "").toLowerCase();
  if (freq === "daily") return zh ? "每天" : "Daily";
  if (freq === "weekly") return zh ? "每周" : "Weekly";
  if (freq === "monthly") return zh ? "每月" : "Monthly";
  return freq || JSON.stringify(value);
}

function formatCommandRows(
  values: Record<string, unknown> | undefined,
  projects: readonly { id: string; title: string }[],
  zh: boolean,
): Array<{ key: string; label: string; value: string }> {
  if (!values) return [];
  const rows: Array<{ key: string; label: string; value: string }> = [];
  const sDate = typeof values.scheduledDate === "string" ? values.scheduledDate : "";
  const sStart = typeof values.scheduledStart === "string" ? values.scheduledStart : "";
  const sEnd = typeof values.scheduledEnd === "string" ? values.scheduledEnd : "";
  const scheduleParts = [sDate, sStart && sEnd ? `${sStart}–${sEnd}` : sStart || sEnd].filter(Boolean);

  for (const [key, raw] of Object.entries(values)) {
    if (/(token|secret|password|url)/i.test(key)) continue;
    if (key === "scheduledDate" || key === "scheduledStart" || key === "scheduledEnd") continue;
    if (raw === undefined || raw === null || raw === "") continue;

    if (key === "projectId") {
      const project = projects.find((item) => item.id === String(raw));
      if (project) {
        rows.push({ key, label: zh ? "所属项目" : "Project", value: project.title });
      }
      continue;
    }

    if (key === "durationMinutes" && typeof raw === "number") {
      rows.push({ key, label: zh ? "时长" : "Duration", value: formatDuration(raw, zh) });
      continue;
    }

    if (key === "priority") {
      const mapped = PRIORITY_LABEL[String(raw).toLowerCase()]?.[zh ? 0 : 1];
      rows.push({ key, label: zh ? "优先级" : "Priority", value: mapped || String(raw) });
      continue;
    }

    if (key === "enabled" && typeof raw === "boolean") {
      rows.push({ key, label: zh ? "状态" : "Status", value: raw ? (zh ? "启用" : "Enabled") : (zh ? "停用" : "Disabled") });
      continue;
    }

    if (key === "recurrence") {
      rows.push({ key, label: zh ? "重复" : "Repeat", value: formatRecurrence(raw, zh) });
      continue;
    }

    const label = FIELD_LABEL[key]?.[zh ? 0 : 1] || key;
    const text = typeof raw === "string" ? raw : typeof raw === "number" || typeof raw === "boolean" ? String(raw) : JSON.stringify(raw);
    rows.push({ key, label, value: text });

    if (key === "title" && scheduleParts.length > 0) {
      rows.push({ key: "__schedule", label: zh ? "时间" : "Schedule", value: scheduleParts.join(" · ") });
    }
  }

  if (scheduleParts.length > 0 && !rows.some((row) => row.key === "__schedule")) {
    rows.unshift({ key: "__schedule", label: zh ? "时间" : "Schedule", value: scheduleParts.join(" · ") });
  }
  return rows;
}

export default function AiAgentCard({
  agent,
  messageId,
  busy,
  lang,
  projects,
  onApprove,
  onReject,
  onUndo,
}: {
  agent: AgentRunState;
  messageId: string;
  busy: boolean;
  lang: Language;
  projects: readonly { id: string; title: string }[];
  onApprove: (messageId: string) => void;
  onReject: (messageId: string) => void;
  onUndo: (messageId: string) => void;
}) {
  const zh = lang === "zh";
  return (
    <div className="df-agent-run-card">
      {agent.applied.length > 0 && agent.decisionState !== "undone" && (
        <div className="df-agent-applied executed">
          <div className="df-agent-applied-copy">
            <strong>{zh ? `已执行 ${agent.applied.length} 项操作` : `${agent.applied.length} action(s) applied`}</strong>
            {agent.applied.map((action) => (
              <span key={action.commandId}>
                {action.title} · {OP_LABEL[action.operation]?.[zh ? 0 : 1] || action.operation}
              </span>
            ))}
          </div>
          <UndoButton disabled={busy} onClick={() => onUndo(messageId)} aria-label={zh ? "撤销本轮 AI 操作" : "Undo this AI run"}>
            {t(lang, "toast.undo")}
          </UndoButton>
        </div>
      )}
      {agent.pending.length > 0 && agent.decisionState === "pending" && (
        <div className="df-agent-confirm-card">
          <header>
            <strong>{zh ? "确认更改" : "Confirm changes"}</strong>
            {agent.pending.length > 1 && <small>{zh ? `${agent.pending.length} 项` : `${agent.pending.length} items`}</small>}
          </header>
          {agent.pending.map((command) => {
            const rows = formatCommandRows(command.values, projects, zh);
            return (
              <article key={command.id}>
                <div>
                  <strong>{commandHeading(command, zh)}</strong>
                </div>
                {command.reason && <p>{command.reason}</p>}
                {rows.length > 0 && (
                  <dl>
                    {rows.map((row) => (
                      <div key={row.key}>
                        <dt>{row.label}</dt>
                        <dd>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </article>
            );
          })}
          <footer>
            <button type="button" className="df-agent-cancel-btn" disabled={busy} onClick={() => onReject(messageId)}>
              {zh ? "取消" : "Cancel"}
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => onApprove(messageId)}>
              {zh ? "确认" : "Confirm"}
            </button>
          </footer>
        </div>
      )}
      {agent.forbidden && agent.forbidden.length > 0 && (
        <div className="df-agent-forbidden">
          {zh ? `已阻止 ${agent.forbidden.length} 项越权操作` : `${agent.forbidden.length} unauthorized action(s) blocked`}
        </div>
      )}
      {agent.decisionState === "rejected" && (
        <div className="df-agent-decision-outcome">{zh ? "待确认操作已取消" : "Pending actions cancelled"}</div>
      )}
      {agent.decisionState === "undone" && (
        <div className="df-agent-decision-outcome">{zh ? "本轮 AI 操作已撤销" : "This AI run was undone"}</div>
      )}
    </div>
  );
}
