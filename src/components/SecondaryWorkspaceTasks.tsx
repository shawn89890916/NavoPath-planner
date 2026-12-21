import type { Language, PlannerData, StoredAccountSummary, Task } from "../types";
import { accountDisplayTitle, WORKSPACE_ACCOUNT_COLORS } from "../accountManager";
import { TaskActions, TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox, TaskGroup } from "./TaskBlock";
import { IconButton } from "./UiPrimitives";
import { UiCopyIcon, UiRefreshIcon } from "./UiIcons";
import { LOCAL_WORKSPACE_ID } from "./WorkspaceSwitcherBar";

export interface SecondaryWorkspaceState {
  workspaceId: string;
  data: PlannerData | null;
  loading: boolean;
  error: string;
  source?: "cache" | "cloud" | "local";
}

function formatDurationMinutes(minutes: number, lang: Language) {
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem ? `${hours}h${rem}m` : `${hours}h`;
  }
  return lang === "zh" ? `${minutes}m` : `${minutes}m`;
}

export default function SecondaryWorkspaceTasks({
  lang,
  today,
  workspaceId,
  account,
  state,
  switching,
  onRefresh,
  onSwitchWorkspace,
  onToggleTask,
  onCopyToActive,
}: {
  lang: Language;
  today: string;
  workspaceId: string;
  account?: StoredAccountSummary;
  state: SecondaryWorkspaceState;
  switching: boolean;
  onRefresh: () => void;
  onSwitchWorkspace: () => void;
  onToggleTask: (taskId: string) => void;
  onCopyToActive: (task: Task) => void;
}) {
  const zh = lang === "zh";
  const isLocal = workspaceId === LOCAL_WORKSPACE_ID;
  const title = isLocal ? (zh ? "本机工作区" : "Device workspace") : (account ? accountDisplayTitle(account) : (zh ? "其他工作区" : "Other workspace"));
  const subtitle = isLocal
    ? (zh ? "保存在当前设备 · 不影响当前云端同步" : "Stored on this device · Cloud sync stays active")
    : `${account?.email || ""}${state.source === "cache" ? (zh ? " · 缓存" : " · cached") : state.source === "cloud" ? (zh ? " · 云端" : " · cloud") : ""}`;
  const dotColor = isLocal ? "var(--text-muted)" : (account?.color || WORKSPACE_ACCOUNT_COLORS[0]);

  const tasks = state.data?.tasks || [];
  const projects = state.data?.projects || [];
  const projectMap = new Map(projects.map((project) => [project.id, project]));

  const todayTasks = tasks.filter((task) => !task.completed && (task.plannedForDate === today || task.dueDate === today));
  const todayIds = new Set(todayTasks.map((task) => task.id));
  const otherOpenTasks = tasks.filter((task) => !task.completed && !todayIds.has(task.id)).slice(0, 50);

  const renderTaskList = (list: Task[]) => {
    const groups = new Map<string, Task[]>();
    for (const task of list) {
      const key = task.projectId && projectMap.has(task.projectId) ? task.projectId : "__unassigned__";
      groups.set(key, [...(groups.get(key) || []), task]);
    }
    return Array.from(groups.entries()).map(([projectId, groupTasks]) => {
      const project = projectId === "__unassigned__" ? undefined : projectMap.get(projectId);
      const groupTitle = project?.title || (zh ? "未归属项目" : "Unassigned");
      return (
        <TaskGroup
          key={projectId}
          title={
            <>
              {project?.color ? <span className="df-workspace-tab-dot" style={{ backgroundColor: project.color, marginRight: 6 }} aria-hidden="true" /> : null}
              {groupTitle}
            </>
          }
          count={groupTasks.length}
        >
          {groupTasks.map((task) => {
            const minutes = Math.max(15, Math.round((task.estimatedHours || 0.5) * 60));
            return (
              <TaskBlock
                key={task.id}
                variant="candidate"
                projectColor={project?.color}
                checked={task.completed}
              >
                <TaskBlockRow>
                  <TaskCheckbox
                    lang={lang}
                    checked={Boolean(task.completed)}
                    ariaLabel={zh ? `完成「${task.title}」` : `Complete "${task.title}"`}
                    onClick={() => onToggleTask(task.id)}
                  />
                  <TaskBlockContent title={task.title} />
                  <TaskBlockDuration>{formatDurationMinutes(minutes, lang)}</TaskBlockDuration>
                  <TaskActions>
                    <IconButton
                      icon={<UiCopyIcon size={14} />}
                      label={zh ? "复制到当前工作区的今日候选" : "Copy to active Today's Candidates"}
                      onClick={() => onCopyToActive(task)}
                    />
                  </TaskActions>
                </TaskBlockRow>
              </TaskBlock>
            );
          })}
        </TaskGroup>
      );
    });
  };

  return (
    <div className="df-secondary-workspace" role="tabpanel" aria-label={title}>
      <div className="df-secondary-workspace-head">
        <div className="df-secondary-workspace-title">
          <strong>
            <span className="df-workspace-tab-dot" style={{ backgroundColor: dotColor }} aria-hidden="true" />
            <span>{title}</span>
          </strong>
          <small>{subtitle}</small>
        </div>
        <div className="df-secondary-workspace-actions">
          <IconButton
            icon={<UiRefreshIcon size={14} />}
            label={zh ? "刷新工作区任务" : "Refresh workspace tasks"}
            disabled={state.loading}
            onClick={onRefresh}
          />
          <button
            type="button"
            className="df-secondary-workspace-switch"
            disabled={switching}
            onClick={onSwitchWorkspace}
          >
            {switching ? (zh ? "切换中…" : "Switching…") : (zh ? "切换至此工作区" : "Switch here")}
          </button>
        </div>
      </div>

      {state.error && (
        <p className="df-secondary-workspace-status error" role="alert">{state.error}</p>
      )}

      {state.loading && !state.data ? (
        <p className="df-secondary-workspace-status">{zh ? "正在读取工作区任务…" : "Loading workspace tasks…"}</p>
      ) : (
        <>
          <div className="df-secondary-workspace-list">
            <h3 className="df-secondary-workspace-section-title">
              {zh ? `今日候选与到期 (${todayTasks.length})` : `Today's candidates & due (${todayTasks.length})`}
            </h3>
            {todayTasks.length > 0 ? renderTaskList(todayTasks) : (
              <p className="df-secondary-workspace-status">
                {zh ? "该工作区今天暂无候选任务。" : "No candidate tasks for today in this workspace."}
              </p>
            )}
          </div>

          {otherOpenTasks.length > 0 && (
            <details className="df-secondary-workspace-more" open={todayTasks.length === 0}>
              <summary>{zh ? `其他未完成任务 (${otherOpenTasks.length})` : `Other open tasks (${otherOpenTasks.length})`}</summary>
              <div className="df-secondary-workspace-list">
                {renderTaskList(otherOpenTasks)}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
