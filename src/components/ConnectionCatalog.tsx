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
import "./ConnectionCatalog.css";

const availability = (zh: boolean, local: boolean) =>
  local
    ? zh
      ? "登录新版 NavoPath 云端后可使用任务导入。"
      : "Sign in to the new NavoPath Cloud for task imports."
    : zh
      ? "当前云端不支持任务导入，原有连接仍可使用。"
      : "Task import requires the new cloud. Existing connections remain available.";

export function useConnections() {
  const [data, setData] = useState<ConnectionResponse>({});
  const [state, setState] = useState<
    "loading" | "local" | "legacy" | "ready" | "offline"
  >("loading");
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const id = ++seq.current;
    const api = window.plannerApi;
    try {
      const auth = await api.getAuthState?.();
      if (id !== seq.current) return;
      if (auth?.mode !== "cloud" || !auth.user || !api.requestConnection) {
        setData({});
        setState(auth?.mode === "cloud" && auth.user ? "legacy" : "local");
        return;
      }
      const result = await api.requestConnection({ action: "list" });
      if (id === seq.current) {
        setData(result);
        setState("ready");
      }
    } catch {
      if (id === seq.current) setState("offline");
    }
  }, []);
  useEffect(() => {
    void reload();
    window.addEventListener("focus", reload);
    return () => {
      seq.current++;
      window.removeEventListener("focus", reload);
    };
  }, [reload]);
  return { data, state, reload };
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
      {icon ? (
        <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
          <path fill={icon.color} d={icon.path} />
        </svg>
      ) : (
        <Fallback size={19} />
      )}
      {children}
    </span>
  );
}
function label(link: ConnectionLink, zh: boolean) {
  return [
    link.account,
    link.paused
      ? zh
        ? "已暂停"
        : "Paused"
      : link.problem
        ? zh
          ? "刷新失败"
          : "Refresh failed"
        : link.provider !== "webhook" && !link.scope
          ? zh
            ? "待确认导入"
            : "Review import"
          : zh
            ? "已连接"
            : "Connected",
    link.lastOk
      ? new Date(link.lastOk).toLocaleString(zh ? "zh-CN" : "en-US")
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
    [group, setGroup] = useState("all");
  const t = (a: string, b: string) => (zh ? a : b);
  const visible = CONNECTION_PROVIDERS.filter(
    (p) =>
      (group === "all" || p.groups.split(" ").includes(group)) &&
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
    const locked =
      p.id === "pipedream" ||
      (!connected && native && !cloud.data.enabled?.includes(p.id));
    const action = locked
      ? t("未开放", "Unavailable")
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
          {home && (
            <SettingActionButton onClick={() => onSelect("connection-add")}>
              {t("添加连接", "Add")}
            </SettingActionButton>
          )}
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
          group === "all" && (
            <p className="df-connection-hint">
              {cloud.state === "loading"
                ? t("正在检查…", "Checking…")
                : t("暂无可确认的应用连接", "No verified app connections")}
            </p>
          )}
      </SettingSection>
      <SettingSection title={t("发现应用", "Discover apps")}>
        <div className="df-connection-filters">
          {categories.map(([id, cn, en]) => (
            <button
              type="button"
              key={id}
              aria-pressed={group === id}
              onClick={() => setGroup(id)}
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
    setRule(link?.rule || {});
    setProjects([]);
    setScope(link?.scope || "all");
    setProject(link?.project || "");
    setResult((previous) => (previous.secret ? previous : {}));
  }, [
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
    setConfirm("");
    if (action !== "confirm") setResult({});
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
      });
      if (action === "options") {
        setProjects(response.projects || []);
        return;
      }
      await cloud.reload();
      setResult(response);
      if (response.added !== undefined)
        setStatus(
          t("新增任务 " + response.added, "Tasks added: " + response.added),
        );
    } catch (e) {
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
      tone={action === "disconnect" ? "danger" : "secondary"}
      onClick={() => run(action)}
    >
      {confirm === action ? t("确认", "Confirm") : title}
    </SettingActionButton>
  );
  const target = t("目标项目", "Destination project");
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
  const ready = cloud.state === "ready";
  const allowed = hook || cloud.data.enabled?.includes(id);
  return (
    <SettingSection
      title={zh ? provider.nameZh : provider.nameEn}
      description={zh ? provider.descriptionZh : provider.descriptionEn}
    >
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
      ) : id === "pipedream" ? null : (
        <>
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
              {(hook || link) && (
                <SettingRow
                  title={target}
                  control={
                    <SettingSelect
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
                  <ImportControls
                    {...{ id, zh, busy, run, result, rule, projects, link }}
                    change={(v) => {
                      setRule(v);
                      setResult({});
                    }}
                  />
                  {link && !link.paused && (
                    <>
                      <SettingRow
                        title={t("导入范围", "Import scope")}
                        control={
                          <SettingSelect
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
                      <SettingRow
                        title={
                          rule.write
                            ? t(
                                "确认后每 15 分钟同步，可能改动 Todoist 中的任务。",
                                "Every 15 minutes after confirmation. May edit Todoist tasks.",
                              )
                            : t(
                                "确认后每 15 分钟导入新增任务，不自动排程。",
                                "After confirmation, import new tasks every 15 minutes without scheduling.",
                              )
                        }
                        control={button("preview", t("预览", "Preview"))}
                      />
                      {result.tasks && (
                        <>
                          <p>
                            {t("将新增 ", "New tasks ")}
                            {result.tasks.filter((x) => !x.known).length} /{" "}
                            {result.tasks.length}
                          </p>
                          <ul className="df-import-review">
                            {result.tasks.map((x) => (
                              <li key={x.externalId}>
                                {x.title} {x.dueDate}{" "}
                                {x.known && t("已导入", "Imported")}{" "}
                                {x.protected && t("仅导入", "Import only")}
                              </li>
                            ))}
                          </ul>
                          {button(
                            "confirm",
                            rule.write
                              ? t("确认双向同步", "Confirm two-way sync")
                              : t("确认导入", "Confirm import"),
                          )}
                        </>
                      )}
                      {link.scope && (
                        <SettingRow
                          title={t("按已保存范围检查", "Check saved scope")}
                          control={button("refresh", t("立即刷新", "Refresh"))}
                        />
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {hook && (
            <>
              <SettingRow
                title={
                  id === "make"
                    ? "Make · HTTP → Make a request"
                    : id === "n8n"
                      ? "n8n · HTTP Request"
                      : "POST · application/json"
                }
                description={t(
                  "选择邮件或消息触发器，用 POST 发送 JSON。Authorization 填 Bearer 加空格和令牌。将 externalId 映射到唯一消息 ID，title 映射到主题。可选 dueDate 为 YYYY-MM-DD。",
                  "Send JSON via POST with Authorization: Bearer <token>. Map externalId to a unique message ID and title to the subject. Optional dueDate uses YYYY-MM-DD.",
                )}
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
        </>
      )}
    </SettingSection>
  );
}
