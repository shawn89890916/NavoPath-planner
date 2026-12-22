import { useState } from "react";
import type {
  ConnectionRequest,
  ConnectionResponse,
  ConnectionLink,
  ImportRule,
  Conflict,
} from "../connectionTypes";
import {
  SettingActionButton,
  SettingRow,
  SettingSelect,
  SettingTextInput,
  SettingToggle,
} from "./SettingsControls";
export function ImportControls({
  id,
  zh,
  link,
  busy,
  run,
  result,
  rule,
  change,
  projects, localProjects,
  editing,
  todoistExportAvailable = false,
  credentials = false,
}: {
  editing: boolean;
  todoistExportAvailable?: boolean;
  credentials?: boolean;
  id: string;
  zh: boolean;
  link?: ConnectionLink;
  busy: boolean;
  run: (
    action: ConnectionRequest["action"],
    extras?: Partial<ConnectionRequest>,
  ) => Promise<void>;
  result: ConnectionResponse;
  rule: ImportRule;
  change: (rule: ImportRule) => void;
  localProjects?: ConnectionResponse["projects"];
  projects: NonNullable<ConnectionResponse["projects"]>;
}) {
  const [access, setAccess] = useState(""),
    [sourceId, setSourceId] = useState(""),
    [exportId, setExportId] = useState("");
  const t = (a: string, b: string) => (zh ? a : b);
  const td = id === "todoist";
  const page = result.exportPage ?? 0;
  const groups = result.exportGroups || [];
  const total = groups.reduce((n,g)=>n+g.total,0);
  const count = groups.find(g=>g.project===result.exportProject)?.total ?? total;
  const selectedExport = result.exportTasks?.find((x) => x.id === exportId);
  const nativeWrite = !!(td && link?.writable && link.rule?.write);
  const keyed = ["notion", "github", "linear"].includes(id);
  const button = (
    title: string,
    action: ConnectionRequest["action"],
    extras?: Partial<ConnectionRequest>,
    disabled = false,
  ) => (
    <SettingActionButton
      tone={
        !link &&
        (action === "bind" || (action === "authorize" && !extras?.write))
          ? "primary"
          : "secondary"
      }
      disabled={busy || disabled}
      onClick={() => {
        if (action === "bind") setAccess("");
        if (action === "exportPreview") setExportId("");
        void run(action, extras);
      }}
    >
      {title}
    </SettingActionButton>
  );
  const summary = link?.summary;
  const format = (c: Conflict, side: "local" | "remote") =>
    c.fields
      .map((k) =>
        k === "completed"
          ? c[side].completed
            ? t("已完成", "Done")
            : t("未完成", "Open")
          : c[side][k] || t("无日期", "No date"),
      )
      .join(" · ");
  const keyLabel = t("只读密钥", "Read-only key");
  if (credentials)
    return (
      <>
        {keyed ? (
          <>
            <SettingRow
              layout="stacked"
              title={
                <>
                  {keyLabel} ·{" "}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={
                      id === "github"
                        ? "https://github.com/settings/personal-access-tokens"
                        : id === "linear"
                          ? "https://linear.app/settings/api"
                          : "https://www.notion.so/my-integrations"
                    }
                  >
                    {t("获取密钥", "Get key")}
                  </a>
                </>
              }
              description={
                id === "github"
                  ? t(
                      "仅授予所选仓库的议题读取权限，不导入拉取请求。",
                      "Grant Issues read access for selected repositories. Pull requests are excluded.",
                    )
                  : id === "linear"
                    ? t(
                        "使用仅有读取权限的个人 API 密钥。",
                        "Use a personal API key with read access only.",
                      )
                    : t(
                        "仅向集成共享所需数据库，授予读取内容权限。",
                        "Share only the required database and grant Read content.",
                      )
              }
              control={
                <SettingTextInput
                  disabled={busy}
                  type="password"
                  value={access}
                  onChange={setAccess}
                  ariaLabel={keyLabel}
                />
              }
            />
            {id === "notion" && (
              <SettingRow
                title={t("数据源 ID", "Data source ID")}
                control={
                  <SettingTextInput
                    disabled={busy}
                    value={sourceId}
                    onChange={setSourceId}
                    ariaLabel="Data source ID"
                  />
                }
              />
            )}
            <SettingRow
              title={t(
                "验证后在云端加密保存",
                "Verify and store encrypted in the cloud",
              )}
              control={button(
                link ? t("替换密钥", "Replace key") : t("连接", "Connect"),
                "bind",
                { access: access.trim(), sourceId: sourceId.trim() },
                !access.trim() || (id === "notion" && !sourceId.trim()),
              )}
            />
          </>
        ) : (
          <>
            <SettingRow
              title={link?.writable ? t("改为只读", "Switch to read-only") : t("只读授权", "Read-only access")}
              control={button(
                link?.writable ? t("授权只读", "Grant read-only") : link ? t("重新授权", "Reauthorize") : t("授权", "Authorize"),
                "authorize",
              )}
            />
            {td && !link?.writable && (
              <SettingRow
                title={t("允许双向同步", "Allow two-way sync")}
                description={t(
                  "需重新授权读写。确认导入范围后才会生效。",
                  "Grant read/write access, then review and confirm the import scope.",
                )}
                control={button(
                  t("授权读写", "Grant read/write"),
                  "authorize",
                  {
                    write: true,
                  },
                )}
              />
            )}
            {result.url && (
              <a href={result.url} target="_blank" rel="noreferrer">
                {t(
                  "打开授权页，完成后返回",
                  "Open consent page and return here",
                )}
              </a>
            )}
          </>
        )}
      </>
    );
  return (
    <>
      {link?.scope && (
        <SettingRow
          title={
            nativeWrite
              ? t("双向同步", "Two-way sync")
              : t("仅导入新增任务", "New tasks only")
          }
          description={
            link.paused
              ? t("已暂停", "Paused")
              : [
                  link.nextCheck &&
                    t("下次检查 ", "Next check ") +
                      new Date(link.nextCheck).toLocaleString(
                        zh ? "zh-CN" : "en-US",
                      ),
                  summary?.added != null &&
                    t(
                      "上次新增 " + summary.added + " 项",
                      "Last added " + summary.added,
                    ),
                  nativeWrite &&
                    summary &&
                    t(
                      "更新 " + (summary.updated ?? 0) + " · 写回 " + (summary.written ?? 0),
                      "Updated " +
                        (summary.updated ?? 0) +
                        " · Sent " +
                        (summary.written ?? 0),
                    ),
                  !!summary?.blocked &&
                    t(
                      "跳过 " + summary.blocked + " 项",
                      "Skipped " + summary.blocked,
                    ),
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
          control={button(
            link.paused ? t("继续", "Resume") : t("暂停", "Pause"),
            "pause",
            { paused: !link.paused },
          )}
        />
      )}
      {td && link?.scope && !link.paused && !link.writable && (
        <SettingRow title={t("当前只能从 Todoist 导入", "Todoist import only")}
          control={button(t("授权读写", "Grant read/write"), "authorize", { write: true })}
          description={result.url && <a href={result.url} target="_blank" rel="noreferrer">
            {t("打开授权页，完成后返回", "Open consent page and return here")}
          </a>} />
      )}
      {todoistExportAvailable && nativeWrite && link?.scope && !link.paused && !editing && (
        <>
          <SettingRow title={t("发送 NavoPath 任务到 Todoist", "Send a NavoPath task to Todoist")}
            description={t("只发送你选中的任务。链接后双向同步标题、日期和完成状态。",
              "Only the task you choose is sent. Its title, date and completion then sync both ways.")}
            control={button(t("选择任务", "Choose task"), "exportPreview",{exportPage:0})} />
          {total>0 && <SettingRow title={t("来源项目","Source project")} control={<>
            <SettingSelect disabled={busy} ariaLabel={t("来源项目","Source project")}
              value={result.exportProject===undefined?"all":"p:"+result.exportProject}
              options={[{value:"all",label:t("全部","All")+" · "+total},...groups.map(g=>({
                value:"p:"+g.project,label:(g.project?localProjects?.find(x=>x.id===g.project)?.title||g.project:t("无项目","No project"))+" · "+g.total
              }))]}
              onChange={v=>{setExportId("");void run("exportPreview",{exportPage:0,exportProject:v==="all"?undefined:v.slice(2)})}} />
            {(count>100 || page>0) && <>
              {button(t("上一页","Previous"),"exportPreview",{exportPage:page-1,exportProject:result.exportProject},page===0)}
              <span>{page+1} / {Math.ceil(count/100)}</span>
              {button(t("下一页","Next"),"exportPreview",{exportPage:page+1,exportProject:result.exportProject},(page+1)*100>=count)}
            </>}
          </>} />}
          {result.exportTasks && (result.exportTasks.length ? (
            <SettingRow layout="stacked"
              title={t("选一条任务", "Choose one task")}
              description={t("发送到 ", "Send to ") + (result.exportDestination || "Todoist")}
              control={<>
                <SettingSelect disabled={busy} ariaLabel={t("要发送的任务", "Task to send")}
                  value={selectedExport?.id || ""}
                  options={[{value:"",label:t("选择…","Choose…")}, ...result.exportTasks.map((item) => ({
                    value: item.id, label: item.title + (item.dueDate ? " · " + item.dueDate : ""),
                  }))]} onChange={setExportId} />
                {button(t("确认发送", "Send selected task"), "exportConfirm",
                  { exportTask: selectedExport && { id: selectedExport.id, title: selectedExport.title, dueDate: selectedExport.dueDate, notes: selectedExport.notes, priority: selectedExport.priority }, fingerprint: selectedExport?.fingerprint }, !selectedExport)}
              </>} />
          ) : <p>{t("没有可发送的未完成任务。", "No eligible open tasks to send.")}</p>)}
        </>
      )}
      {!link?.paused &&
        link?.conflicts?.map((c) => (
          <SettingRow
            layout="stacked"
            key={c.taskId}
            title={c.local.title}
            description={
              <>
                NavoPath · {format(c, "local")}
                <br />
                Todoist · {format(c, "remote")}
              </>
            }
            control={
              <>
                {button(t("保留本地", "Keep local"), "resolve", {
                  choice: { ...c, prefer: "local" },
                })}
                {button(t("采用 Todoist", "Use Todoist"), "resolve", {
                  choice: { ...c, prefer: "remote" },
                })}
              </>
            }
          />
        ))}
      {editing && td && link && !link.paused && (
        <>
          <SettingRow
            title={t("Todoist 项目", "Todoist project")}
            control={
              projects.length ? (
                <SettingSelect
                  disabled={busy}
                  ariaLabel={t("Todoist 项目", "Todoist project")}
                  value={rule.projectId || ""}
                  options={[
                    { value: "", label: t("全部项目", "All projects") },
                    ...projects.map((p) => ({ label: p.title, value: p.id })),
                  ]}
                  onChange={(projectId) => change({ ...rule, projectId })}
                />
              ) : (
                button(
                  rule.projectId
                    ? t("更改项目", "Change project")
                    : t("全部项目", "All projects"),
                  "options",
                )
              )
            }
          />
          <SettingRow
            title={t("标签名称", "Label name")}
            control={
              <SettingTextInput
                disabled={busy}
                ariaLabel={t("标签名称", "Label name")}
                placeholder={t("全部标签", "All labels")}
                value={rule.label || ""}
                onChange={(label) => change({ ...rule, label })}
              />
            }
          />
          {link.writable && (
            <SettingRow
              title={t("双向同步", "Two-way sync")}
              description={t(
                "同步标题、日期和完成状态。重复、定时、双日期和子任务仅导入，不同步删除。",
                "Sync title, date and completion. Recurring, timed, dual-date and child tasks are import only. No deletions.",
              )}
              control={
                <SettingToggle
                  disabled={busy}
                  ariaLabel={t("双向同步", "Two-way sync")}
                  checked={!!rule.write}
                  onChange={(write) => change({ ...rule, write })}
                />
              }
            />
          )}
        </>
      )}
    </>
  );
}
