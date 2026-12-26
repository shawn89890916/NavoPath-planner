import { selectedSpace } from "../workspaceScope";
import { ConnectionHelp } from "./ConnectionHelp";
import { ImportControls } from "./ImportControls";
import {
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  CONNECTION_PROVIDERS,
  type ConnectionProvider,
} from "../connectionProviders";
import {
  CONNECTION_ORIGIN,
  type ConnectionRequest,
  type ConnectionResponse,
  type ConnectionLink,
} from "../connectionsApi";
import {
  SettingActionButton,
  SettingDisclosure,
  SettingSection,
  SettingRow,
  SettingSelect,
  SettingTextInput,
  SettingNotice,
} from "./SettingsControls";
import {
  UiLinkIcon,
  UiCalendarDaysIcon,
  UiBookOpenIcon,
  UiCalendarCheckIcon,
} from "./UiIcons";
import marks from "./connectionMarks.json";
import { useBrandMarkMode, useIconOverride } from "../icons/iconPackStore";
import { NavoSvgIcon } from "../icons/NavoSvgIcon";
import "./ConnectionCatalog.css";

const availability = (zh: boolean, local: boolean) =>
  local
    ? zh
      ? "登录新版 NavoPath 云端后可使用任务导入。"
      : "Sign in to the new NavoPath Cloud for task imports."
    : zh
      ? "当前云端不支持任务导入，原有连接仍可使用。"
      : "Task import requires the new cloud. Existing connections remain available.";

export function useConnections(expectedOwner?: string, switching?: boolean, accountName?: string) {
  const [data, setData] = useState<ConnectionResponse>({});
  const [state, setState] = useState<
    "loading" | "local" | "legacy" | "ready" | "offline"
  >("loading");
  const seq = useRef(0);
  const [owner, setOwner] = useState("");
  const reload = useCallback(async () => {
    const id = ++seq.current;
    if (switching) return;
    const api = window.plannerApi;
    try {
      const auth = await api.getAuthState?.();
      if (id !== seq.current) return;
      if (auth?.mode !== "cloud" || !auth.user || !api.requestConnection) {
        setOwner("");
        setData({});
        setState(auth?.mode === "cloud" && auth.user ? "legacy" : "local");
        return;
      }
      if (expectedOwner && auth.user.id !== expectedOwner) {
        setOwner("");
        setData({});
        setState("offline");
        return;
      }
      const result = await api.requestConnection({ action: "list", expectedOwner: auth.user.id });
      const selected = selectedSpace(auth.user.id);
      if ((result.workspaceId || "") !== selected) throw Error("Workspace mismatch");
      if (id === seq.current) {
        setOwner(auth.user.id);
        setData(result);
        setState("ready");
      }
    } catch {
      if (id === seq.current) {
        setData({});
        setState("offline");
      }
    }
  }, [expectedOwner, switching]);
  useEffect(() => {
    void reload();
    window.addEventListener("focus", reload);
    return () => {
      seq.current++;
      window.removeEventListener("focus", reload);
    };
  }, [reload]);
  return { data, state, reload, owner, accountName };
}
type CatalogProps = {
  zh: boolean;
  cloud: ReturnType<typeof useConnections>;
  onSelect: (target: string) => void;
  onReading?: () => void;
};
const categories = [
  ["all", "全部", "All"],
  ["calendar", "日历", "Calendars"],
  ["tasks", "任务", "Tasks"],
  ["notes", "笔记与阅读", "Notes & reading"],
  ["collaboration", "协作", "Collaboration"],
  ["automation", "自动化", "Automation"],
];
export function Mark({ id, children }: { id: string; children: ReactNode }) {
  const icon = marks[id as keyof typeof marks];
  const iconId = `connection.${id}`;
  const override = useIconOverride(iconId);
  const brandMarks = useBrandMarkMode();
  const monochrome = brandMarks === "monochrome" || (typeof document !== "undefined" && document.documentElement?.dataset?.navopathBrandMarks === "monochrome");
  const Fallback =
    id === "weread"
      ? UiBookOpenIcon
      : id === "other-calendar"
        ? UiCalendarDaysIcon
        : id === "super-productivity"
          ? UiCalendarCheckIcon
          : UiLinkIcon;
  return (
    <span className="df-connection-mark">
      {override ? (
        <NavoSvgIcon iconId={iconId} primitives={override} size={19} className="np-connection-icon" />
      ) : icon ? (
        <svg width="19" height="19" viewBox="0 0 24 24" className="np-icon np-connection-icon" data-navo-icon={iconId} aria-hidden="true">
          <path fill={monochrome ? "currentColor" : icon.color} d={icon.path} />
        </svg>
      ) : (
        <Fallback size={19} className="np-connection-icon" data-navo-icon={iconId} />
      )}
      {children}
    </span>
  );
}
function label(link: ConnectionLink, zh: boolean, reviewing = false) {
  return [
    link.paused
      ? zh
        ? "已暂停"
        : "Paused"
      : link.problem
        ? zh
          ? "刷新失败"
          : "Refresh failed"
        : reviewing
          ? zh
            ? "已连接 · 待确认"
            : "Connected · Review import"
          : link.provider !== "webhook" && !link.scope
            ? zh
              ? "已连接 · 待预览"
              : "Connected · Preview tasks"
            : zh
              ? "已连接"
              : "Connected",
    link.lastOk
      ? (zh ? "上次成功 " : "Last success ") +
        new Date(link.lastOk).toLocaleString(zh ? "zh-CN" : "en-US")
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function ConnectionCatalog({
  zh,
  cloud,
  onSelect,
  home,
  paired,
  apple,
  reading,
  onReading,
}: CatalogProps & {
  home: boolean;
  paired: string;
  apple: boolean;
  reading: boolean;
}) {
  const [query, setQuery] = useState(""),
    [groups, setGroups] = useState<string[]>([]);
  const toggleGroup = (id: string) => setGroups((current) =>
    id === "all" ? [] : current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
  );
  const t = (a: string, b: string) => (zh ? a : b);
  const visible = CONNECTION_PROVIDERS.filter(
    (p) =>
      (!groups.length || p.groups.split(" ").some((category) => groups.includes(category))) &&
      [p.nameZh, p.nameEn, p.aliases, p.descriptionZh, p.descriptionEn]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function status(p: ConnectionProvider) {
    const found = cloud.data.links?.find((l) => l.provider === p.id);
    if (found) return label(found, zh);
    if (p.id === "super-productivity") return paired;
    if (p.id === "apple-calendar" && apple)
      return t(
        "已生成凭据 · 远端状态未知",
        "Credential issued · remote status unknown",
      );
    return "";
  }
  const mine = visible.filter(status),
    available = visible.filter((p) => !status(p));
  const row = (p: ConnectionProvider) => {
    const name = zh ? p.nameZh : p.nameEn,
      connected = status(p);
    const native = ["feishu", "todoist", "linear", "github", "notion"].includes(
      p.id,
    );
    const locked = p.id === "pipedream" || (!connected && native &&
      (cloud.state !== "ready" || !cloud.data.enabled?.includes(p.id)));
    const unavailableLabel = p.id === "pipedream" || cloud.state === "ready"
      ? t("未开放", "Unavailable")
      : cloud.state === "offline" ? t("暂时无法检查", "Could not check")
      : cloud.state === "loading" ? t("正在检查", "Checking access")
      : cloud.state === "legacy" ? t("需要新版云端", "Requires the new cloud")
      : t("请先登录", "Sign in first");
    const action = locked
      ? unavailableLabel
      : connected
        ? t("管理", "Manage")
        : p.id === "weread" && !reading
          ? t("插件市场", "Market")
          : p.id === "obsidian"
            ? t("说明", "Guide")
            : native
              ? t("连接", "Connect")
              : t("设置", "Set up");
    return (
      <SettingRow
        key={p.id}
        title={<Mark id={p.id}>{name}</Mark>}
        description={connected || (zh ? p.descriptionZh : p.descriptionEn)}
        control={
          locked ? (
            <span className="df-settings-row-desc">{action}</span>
          ) : (
            <SettingActionButton
              ariaLabel={action + " " + name}
              onClick={() =>
                p.id === "weread" && onReading
                  ? onReading()
                  : onSelect(p.anchor)
              }
            >
              {action}
            </SettingActionButton>
          )
        }
      />
    );
  };
  const search = t("搜索应用或服务", "Search apps or services");
  return (
    <>
      <SettingSection
        title={
          home
            ? t("我的连接", "My connections")
            : t("添加连接", "Add connection")
        }
      >
        <div className="df-connection-search">
          <SettingTextInput
            value={query}
            onChange={setQuery}
            ariaLabel={search}
            placeholder={search}
          />
        </div>
        {cloud.state === "offline" && (
          <SettingRow
            title={t("云端连接暂不可用", "Cloud connections unavailable")}
            control={
              <SettingActionButton onClick={cloud.reload}>
                {t("重试", "Retry")}
              </SettingActionButton>
            }
          />
        )}
        {(cloud.state === "local" || cloud.state === "legacy") && (
          <p className="df-connection-hint">
            {availability(zh, cloud.state === "local")}
          </p>
        )}
        {home && mine.map(row)}
        {home &&
          cloud.state !== "local" &&
          cloud.state !== "legacy" &&
          cloud.state !== "offline" &&
          !mine.length &&
          !query &&
          !groups.length && (
            <p className="df-connection-hint">
              {cloud.state === "loading"
                ? t("正在检查…", "Checking…")
                : t("暂无可确认的应用连接", "No verified app connections")}
            </p>
          )}
      </SettingSection>
      <SettingSection title={t("发现应用", "Discover apps")}>
        <div className="df-connection-filters" role="group" aria-label={t("应用分类", "App categories")}>
          {categories.map(([id, cn, en]) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === "all" ? !groups.length : groups.includes(id)}
              onClick={() => toggleGroup(id)}
            >
              {t(cn, en)}
            </button>
          ))}
        </div>
        {available.map(row)}
        {!available.length && (
          <p className="df-connection-hint">
            {t("没有符合条件的可添加应用", "No matching apps to add")}
          </p>
        )}
      </SettingSection>
    </>
  );
}
export function ConnectionDetail({
  provider,
  zh,
  cloud,
  onReading,
  onSelect,
}: CatalogProps & { provider: ConnectionProvider }) {
  const t = (a: string, b: string) => (zh ? a : b);
  const id = provider.id,
    hook = ["make", "n8n", "webhook"].includes(id),
    key = hook ? "webhook" : id;
  const link = cloud.data.links?.find((l) => l.provider === key);
  const [advanced, setAdvanced] = useState(false),
    [editingScope, setEditingScope] = useState(false);
  const editing = !!link && !link.paused && (!link.scope || editingScope);
  const [scope, setScope] = useState("all"),
    [project, setProject] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [confirm, setConfirm] = useState("");
  const [rule, setRule] = useState<NonNullable<ConnectionRequest["rule"]>>({});
  const [projects, setProjects] = useState<
    NonNullable<ConnectionResponse["projects"]>
  >([]);
  const [result, setResult] = useState<ConnectionResponse>({});
  useEffect(() => {
    setAdvanced(false);
    setEditingScope(false);
    setConfirm("");
    setRule(link?.rule || {});
    setProjects([]);
    setScope(link?.scope || "all");
    setProject(link?.project || "");
    setResult((previous) => (previous.secret ? previous : {}));
  }, [
    link?.workspaceId,
    link?.account,
    link?.scope,
    link?.project,
    link?.writable,
    link?.paused,
    link?.rule?.projectId,
    link?.rule?.label,
    link?.rule?.write,
  ]);
  const run = async (
    action: ConnectionRequest["action"],
    extras?: Partial<ConnectionRequest>,
  ) => {
    if (
      (action === "disconnect" || (action === "rotate" && link)) &&
      confirm !== action
    ) {
      setConfirm(action);
      return;
    }
    if (action === "authorize" && link?.problem === "duplicate_account" && confirm !== action) {
      setConfirm(action);
      setStatus(t("再次点击授权，确认保留当前工作空间。","Click authorize again to keep this workspace."));
      return;
    }
    setConfirm("");
    if (action !== "confirm" && action !== "exportConfirm" && action !== "exportPreview") setResult({});
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await window.plannerApi.requestConnection!({
        action,
        provider: key,
        scope,
        project,
        fingerprint: result.fingerprint,
        rule,
        ...extras,
        expectedOwner: cloud.owner,
        ...(link?.problem === "duplicate_account" && action === "authorize" ? {resolveDuplicate:true} : {}),
      });
      if (action === "options") {
        setProjects(response.projects || []);
        return;
      }
      if (
        action === "confirm" ||
        action === "bind" ||
        action === "disconnect"
      ) {
        setEditingScope(false);
        setAdvanced(false);
      }
      if (action !== "preview" && action !== "exportPreview" && action !== "authorize") await cloud.reload();
      setResult(response);
      if (response.exported === 1) setStatus(t("已发送到 Todoist", "Sent to Todoist"));
      if (response.added !== undefined)
        setStatus(
          t("新增任务 " + response.added, "Tasks added: " + response.added),
        );
    } catch (e) {
      if (action === "confirm" || action === "exportConfirm") setResult({});
      setError(
        e instanceof Error && e.message === "PREVIEW_CHANGED"
          ? t("任务已变化，请重新预览。", "Tasks changed. Preview again.")
          : t(
              "操作失败，请检查连接后重试。",
              "Check the connection and try again.",
            ),
      );
    } finally {
      setBusy(false);
    }
  };
  const button = (action: ConnectionRequest["action"], title: string) => (
    <SettingActionButton
      disabled={busy}
      tone={
        action === "disconnect"
          ? "danger"
          : ["preview", "confirm"].includes(action)
            ? "primary"
            : "secondary"
      }
      onClick={() => run(action)}
    >
      {confirm === action ? t("确认", "Confirm") : title}
    </SettingActionButton>
  );
  const target = t("导入到", "Import into");
  const name = zh ? provider.nameZh : provider.nameEn;
  const destination =
    cloud.data.projects?.find((p) => p.id === link?.project)?.title ||
    (link?.project
      ? t("项目不可用", "Unavailable project")
      : t("无项目", "No project"));
  const range = (v?: string) =>
    v === "dated"
      ? t("有截止日期", "With due dates")
      : t("全部未完成", "All open");
  const controls = {
    localProjects: cloud.data.projects,
    todoistExportAvailable: cloud.data.todoistExportAvailable === true,
    id,
    zh,
    busy,
    run,
    result,
    rule,
    projects,
    link,
    editing,
    change: (v: NonNullable<ConnectionRequest["rule"]>) => {
      setRule(v);
      setResult({});
    },
  };
  const fresh = result.tasks?.filter((x) => !x.known).length || 0;
  const closeEditor = () => {
    setEditingScope(false);
    setResult({});
    setRule(link?.rule || {});
    setProject(link?.project || "");
    setScope(link?.scope || "all");
    setError("");
  };
  const template = JSON.stringify(
    {
      externalId:
        id === "n8n"
          ? "{{ $json.id }}"
          : id === "make"
            ? "{{1.id}}"
            : "event-123",
      title:
        id === "n8n"
          ? "{{ $json.subject }}"
          : id === "make"
            ? "{{1.subject}}"
            : t("跟进邮件", "Follow up"),
      source: "Gmail",
      notes:
        id === "n8n"
          ? "{{ $json.snippet }}"
          : id === "make"
            ? "{{1.snippet}}"
            : "",
      url: "https://mail.google.com/",
    },
    null,
    2,
  );
  const copy = (s: string) => (
    <SettingActionButton
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(s);
          setStatus(t("已复制", "Copied"));
        } catch {
          setError(t("无法写入剪贴板", "Clipboard unavailable"));
        }
      }}
    >
      {t("复制", "Copy")}
    </SettingActionButton>
  );
  const home = t("默认工作空间", "Default workspace");
  const source = cloud.data.workspaceTitle || home;
  if (link && (link.workspaceId || "") !== (cloud.data.workspaceId || "")) return (
    <SettingSection title={name}><SettingRow title={link.workspaceTitle || home}
      description={t("请在设置左下角切换到此工作空间。","Switch to this workspace in Settings.")} /></SettingSection>
  );
  const ready = cloud.state === "ready";
  const allowed = hook || cloud.data.enabled?.includes(id);
  return (
    <SettingSection
      title={
        link && !hook ? (
          <Mark id={id}>
            {name} · {label(link, zh, !!result.tasks)}
          </Mark>
        ) : (
          undefined
        )
      }
    >
      {ready && link?.problem === "duplicate_account" && <SettingNotice error={t("同步已暂停。重新授权将保留当前工作空间，解除其他重复连接。已有任务会保留。","Sync paused. Reauthorize to keep this workspace and unlink duplicates. Existing tasks stay intact.")} />}
      {ready && cloud.accountName && (
        <SettingRow title={source} description={cloud.accountName + (link?.account ? " ⇄ " + name + " · " + link.account : "")} />
      )}
      {id === "weread" ? (
        <SettingRow
          title={t("阅读插件", "Reading plugin")}
          control={
            <SettingActionButton onClick={() => onReading?.()}>
              {t("打开", "Open")}
            </SettingActionButton>
          }
        />
      ) : id === "obsidian" ? (
        <SettingRow
          title={t(
            "仅跟踪指定文件夹的增量变更",
            "Track changes in selected folders only",
          )}
          description={t(
            "需单独安装桥接插件。请先核对工作区和服务地址。",
            "Requires the bridge plugin. Verify the workspace and endpoint first.",
          )}
          control={
            <a
              href="https://github.com/shawn89890916/NavoPath-planner/tree/desktop-beta/integrations/navopath-obsidian-bridge"
              target="_blank"
              rel="noreferrer"
            >
              {t("安装说明", "Setup guide")}
            </a>
          }
        />
      ) : id === "pipedream" ? <SettingRow title={t("尚未开放", "Not available yet")} /> : (
        <>
          {hook && (
            <>
              {" "}
              {link && (
                <SettingRow
                  title={label(link, zh)}
                  control={button("disconnect", t("断开", "Disconnect"))}
                />
              )}
              {confirm && (
                <SettingRow
                  title={t(
                    "原凭据将停用，已导入任务保留。",
                    "Existing credentials will stop working. Imported tasks stay.",
                  )}
                  control={
                    <SettingActionButton onClick={() => setConfirm("")}>
                      {t("取消", "Cancel")}
                    </SettingActionButton>
                  }
                />
              )}
            </>
          )}
          {!ready ? (
            <SettingRow
              title={
                cloud.state === "local" || cloud.state === "legacy"
                  ? availability(zh, cloud.state === "local")
                  : t("正在等待云端连接", "Waiting for cloud")
              }
              control={
                cloud.state === "offline" && (
                  <SettingActionButton onClick={cloud.reload}>
                    {t("重试", "Retry")}
                  </SettingActionButton>
                )
              }
            />
          ) : !allowed ? (
            <p>{t("尚未开放", "Not available yet")}</p>
          ) : (
            <>
              {!hook && link?.scope && (
                <>
                  <ImportControls {...controls} />
                  <SettingRow
                    title={t("导入到 ", "Import into ") + destination}
                    description={
                      range(link.scope) +
                      (link.rule?.label ? " · @" + link.rule.label : "")
                    }
                    control={
                      !link.paused && (
                        <SettingActionButton
                          disabled={busy}
                          onClick={() =>
                            editing ? closeEditor() : setEditingScope(true)
                          }
                        >
                          {editing
                            ? t("取消修改", "Cancel changes")
                            : t("修改范围", "Edit scope")}
                        </SettingActionButton>
                      )
                    }
                  />
                  {!link.paused && !editing && (
                    <SettingRow
                      title={t("每 15 分钟检查一次", "Check every 15 minutes")}
                      control={button("refresh", t("立即刷新", "Refresh"))}
                    />
                  )}
                </>
              )}
              {(hook || editing) && (
                <SettingRow
                  title={target}
                  control={
                    <SettingSelect
                      disabled={busy}
                      ariaLabel={target}
                      value={project}
                      onChange={(v) => {
                        setProject(v);
                        setResult({});
                      }}
                      options={[
                        { value: "", label: t("无项目", "No project") },
                        ...(cloud.data.projects || []).map((p) => ({
                          value: p.id,
                          label: p.title,
                        })),
                      ]}
                    />
                  }
                />
              )}
              {hook ? (
                <>
                  <SettingRow
                    title={t("接收地址", "Endpoint")}
                    layout="stacked"
                    description={CONNECTION_ORIGIN + "/inbox"}
                    control={copy(CONNECTION_ORIGIN + "/inbox")}
                  />
                  <SettingRow
                    title={t("共享 Webhook 令牌", "Shared Webhook token")}
                    description={t(
                      "所有模板共用。更改项目需轮换令牌，旧流程需更新。",
                      "Shared by all templates. Rotate to change project and update existing workflows.",
                    )}
                    control={button(
                      "rotate",
                      link ? t("轮换", "Rotate") : t("生成", "Generate"),
                    )}
                  />
                  {result.secret && (
                    <SettingRow
                      layout="stacked"
                      title={t(
                        "仅显示一次，请妥善保存",
                        "Shown once. Keep it private.",
                      )}
                      description={<code>{result.secret}</code>}
                      control={copy(result.secret)}
                    />
                  )}
                </>
              ) : (
                <>
                  {!link && <ImportControls {...controls} credentials />}
                  {editing && !link?.scope && <ImportControls {...controls} />}
                  {editing && (
                    <>
                      <SettingRow
                        title={t("导入范围", "Import scope")}
                        control={
                          <SettingSelect
                            disabled={busy}
                            value={scope}
                            ariaLabel={t("范围", "Scope")}
                            options={[
                              {
                                value: "all",
                                label: t("全部未完成", "All open"),
                              },
                              {
                                value: "dated",
                                label: t("有截止日期", "With due dates"),
                              },
                            ]}
                            onChange={(v) => {
                              setScope(v);
                              setResult({});
                            }}
                          />
                        }
                      />
                      {result.tasks && (
                        <div className="df-import-preview" aria-live="polite">
                          {result.tasks.length ? (
                            <ul className="df-import-review">
                              {result.tasks.map((x) => (
                                <li key={x.externalId}>
                                  {x.title} {x.dueDate}{" "}
                                  {x.known && t("已导入", "Imported")}{" "}
                                  {x.protected && t("仅导入", "Import only")}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            t(
                              "没有符合条件的任务。可以修改范围，或保存后等待新任务。",
                              "No matching tasks. Change the scope or save it for future tasks.",
                            )
                          )}
                        </div>
                      )}
                      <SettingRow
                        layout="stacked"
                        title={
                          result.tasks
                            ? t(
                                "将新增 " + fresh + " 项任务",
                                "New tasks: " + fresh,
                              )
                            : t(
                                "先预览，确认后再导入",
                                "Review tasks before importing",
                              )
                        }
                        description={
                          rule.write
                            ? t(
                                "确认后每 15 分钟双向同步，可能改动 Todoist 中的任务。",
                                "After confirmation, sync every 15 minutes. This may change Todoist tasks.",
                              )
                            : t(
                                "任务进入待安排列表，不自动排程。确认后每 15 分钟检查新增任务。",
                                "Tasks stay unscheduled. After confirmation, check for new tasks every 15 minutes.",
                              )
                        }
                        control={
                          result.tasks
                            ? button(
                                "confirm",
                                rule.write
                                  ? t("确认双向同步", "Confirm two-way sync")
                                  : fresh
                                    ? t("确认导入", "Confirm import")
                                    : t(
                                        "保存范围并自动检查",
                                        "Save and check automatically",
                                      ),
                              )
                            : button("preview", t("预览任务", "Preview tasks"))
                        }
                      />
                    </>
                  )}
                </>
              )}
            </>
          )}
          {hook && (
            <>
              <SettingRow
                title={<>{id === "make" ? "Make · HTTP → Make a request" : id === "n8n" ? "n8n · HTTP Request" : "POST · application/json"}
                  <ConnectionHelp label={t("请求格式说明", "Request format help")}>{t(
                    "Authorization 填 Bearer 加空格和令牌。externalId 对应唯一消息 ID，title 对应主题；dueDate 可选，格式为 YYYY-MM-DD。",
                    "Use Bearer and your token in Authorization. Map externalId to the unique message ID and title to the subject; optional dueDate uses YYYY-MM-DD.",
                  )}</ConnectionHelp></>}
                control={copy(template)}
              />
              <pre className="df-connection-template">{template}</pre>
              {id === "webhook" && (
                <SettingRow
                  title={t("配置模板", "Templates")}
                  control={
                    <>
                      {["n8n", "make"].map((v) => (
                        <SettingActionButton
                          key={v}
                          onClick={() => onSelect("connection-" + v)}
                        >
                          {v}
                        </SettingActionButton>
                      ))}
                    </>
                  }
                />
              )}
            </>
          )}
          <SettingNotice error={error} status={status} />
          {!hook && link && (
            <SettingDisclosure
              title={t("高级设置", "Advanced settings")}
              open={advanced}
              onToggle={(open) => {
                if (busy) return;
                setAdvanced(open);
                setConfirm("");
                if (result.url) setResult({});
              }}
            >
              {advanced && (
                <>
                  {ready && allowed && (
                    <ImportControls {...controls} credentials />
                  )}
                  <SettingRow
                    title={t("断开连接", "Disconnect account")}
                    description={t(
                      "保留已导入的任务",
                      "Imported tasks stay in NavoPath",
                    )}
                    control={button("disconnect", t("断开", "Disconnect"))}
                  />
                  {confirm && (
                    <SettingRow
                      title={t(
                        "原凭据将停用，已导入任务保留。",
                        "Existing credentials will stop working. Imported tasks stay.",
                      )}
                      control={
                        <SettingActionButton onClick={() => setConfirm("")}>
                          {t("取消", "Cancel")}
                        </SettingActionButton>
                      }
                    />
                  )}
                </>
              )}
            </SettingDisclosure>
          )}
        </>
      )}
    </SettingSection>
  );
}
