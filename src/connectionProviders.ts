import type { ExtensionSnapshot } from "./extensions/types";

export const CONNECTION_PROVIDERS = [
  {
    id: "super-productivity",
    groups: "tasks",
    aliases: "sp 同步",
    anchor: "connection-super-productivity",
    nameZh: "Super Productivity",
    nameEn: "Super Productivity",
    descriptionZh: "任务、项目与当前排程双向同步；历史时间块只读显示。",
    descriptionEn:
      "Two-way tasks, projects and active schedules; read-only history blocks.",
  },
  {
    id: "apple-calendar",
    groups: "calendar",
    aliases: "苹果 caldav iphone",
    anchor: "connection-apple-calendar",
    nameZh: "Apple 日历",
    nameEn: "Apple Calendar",
    descriptionZh: "日历事件双向同步；排程可只读订阅。",
    descriptionEn: "Two-way calendar events; read-only schedule subscription.",
  },
  {
    id: "notion-calendar",
    groups: "calendar",
    aliases: "订阅",
    anchor: "connection-notion-calendar",
    nameZh: "Notion Calendar",
    nameEn: "Notion Calendar",
    descriptionZh: "通过支持订阅的日历账户显示 NavoPath 日程。",
    descriptionEn:
      "View NavoPath schedules through a calendar account that supports subscriptions.",
  },
  {
    id: "other-calendar",
    groups: "calendar",
    aliases: "ics webcal",
    anchor: "connection-other-calendar",
    nameZh: "其他日历",
    nameEn: "Other calendars",
    descriptionZh: "通用只读日历订阅。",
    descriptionEn: "Standard read-only calendar subscription.",
  },
  {
    id: "todoist",
    anchor: "connection-todoist",
    nameZh: "Todoist",
    nameEn: "Todoist",
    descriptionZh: "原生授权 · 按项目和标签导入，可选双向同步",
    descriptionEn: "OAuth · Filter by project and label, optional two-way sync",
    groups: "tasks",
    aliases: "待办",
  },
  {
    id: "google-calendar",
    anchor: "connection-google-calendar",
    nameZh: "Google 日历",
    nameEn: "Google Calendar",
    groups: "calendar",
    aliases: "谷歌 google calendar ics",
    descriptionZh: "通过私密 iCal 地址导入忙闲时间，或订阅排程",
    descriptionEn:
      "Import busy times via private iCal or subscribe to schedules",
  },
  {
    id: "outlook",
    anchor: "connection-outlook",
    nameZh: "Outlook",
    nameEn: "Outlook",
    groups: "calendar",
    aliases: "微软 microsoft 365 ics",
    descriptionZh: "用已发布的 ICS 链接导入忙闲时间，或订阅排程",
    descriptionEn:
      "Import busy times via published ICS or subscribe to schedules",
  },
  {
    id: "ticktick",
    anchor: "connection-ticktick",
    nameZh: "滴答清单 / TickTick",
    nameEn: "TickTick",
    groups: "calendar tasks",
    aliases: "dida 滴答",
    descriptionZh: "在支持 URL 订阅的版本中只读查看 NavoPath 日程",
    descriptionEn:
      "View NavoPath schedules in versions supporting URL subscriptions",
  },
  {
    id: "github",
    anchor: "connection-github",
    nameZh: "GitHub",
    nameEn: "GitHub",
    groups: "collaboration tasks",
    aliases: "issues 仓库",
    descriptionZh: "自带令牌 · 只读导入分配给我的开放议题",
    descriptionEn: "Your token · Read-only import of assigned open issues",
  },
  {
    id: "linear",
    anchor: "connection-linear",
    nameZh: "Linear",
    nameEn: "Linear",
    groups: "collaboration tasks",
    aliases: "issues 工单",
    descriptionZh: "自带密钥 · 只读导入分配给我的未完成工单",
    descriptionEn: "Your API key · Read-only import of assigned active issues",
  },
  {
    id: "notion",
    anchor: "connection-notion",
    nameZh: "Notion",
    nameEn: "Notion",
    groups: "notes collaboration tasks",
    aliases: "数据库 database 笔记",
    descriptionZh: "自带密钥 · 只读导入指定数据源的页面",
    descriptionEn: "Your integration key · Read pages from one data source",
  },
  {
    id: "feishu",
    anchor: "connection-feishu",
    nameZh: "飞书任务",
    nameEn: "Feishu Tasks",
    descriptionZh: "原生授权 · 只读导入我负责的任务",
    descriptionEn: "OAuth · Import my tasks, read only",
    groups: "collaboration tasks",
    aliases: "lark 飞书",
  },
  {
    id: "weread",
    anchor: "connection-weread",
    nameZh: "微信读书",
    nameEn: "WeRead",
    descriptionZh: "在阅读插件中管理授权与阅读记录",
    descriptionEn: "Manage access and activity in Reading",
    groups: "notes",
    aliases: "微信 读书 reading",
  },
  {
    id: "obsidian",
    anchor: "connection-obsidian",
    nameZh: "Obsidian",
    nameEn: "Obsidian",
    descriptionZh: "桥接插件 · 查看库文件变更接入说明",
    descriptionEn: "Bridge plugin · Vault event setup guide",
    groups: "notes",
    aliases: "笔记 黑曜石 vault",
  },
  {
    id: "webhook",
    anchor: "connection-webhook",
    nameZh: "Webhook",
    nameEn: "Webhook",
    descriptionZh: "仅创建待安排任务 · 可轮换令牌",
    descriptionEn: "Create unscheduled tasks only · Rotatable token",
    groups: "automation tasks",
    aliases: "自动化 任务 接收 http",
  },
  {
    id: "n8n",
    anchor: "connection-n8n",
    nameZh: "n8n",
    nameEn: "n8n",
    descriptionZh: "自动化 · 通过 HTTP Request 接收任务",
    descriptionEn: "Automation · Receive tasks via HTTP Request",
    groups: "automation collaboration",
    aliases: "gmail 邮件 slack telegram 消息 github linear",
  },
  {
    id: "make",
    anchor: "connection-make",
    nameZh: "Make",
    nameEn: "Make",
    descriptionZh: "自动化 · 通过 HTTP 模块接收任务",
    descriptionEn: "Automation · Receive tasks via the HTTP module",
    groups: "automation collaboration",
    aliases: "integromat outlook teams 消息 邮件",
  },
  {
    id: "pipedream",
    anchor: "connection-pipedream",
    nameZh: "Pipedream Connect",
    nameEn: "Pipedream Connect",
    descriptionZh: "自带密钥 · 尚未开放",
    descriptionEn: "Bring your own keys · Not available yet",
    groups: "automation",
    aliases: "byok 聚合",
  },
] as const;

export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];
export function connectionProvider(
  anchor?: string,
): ConnectionProvider | undefined {
  return CONNECTION_PROVIDERS.find((provider) => provider.anchor === anchor);
}
export function isConnectionAnchor(anchor?: string) {
  return (
    [
      "connections",
      "connection-add",
      "connection-advanced",
      "calendar-feed",
      "external-calendar",
      "mcp",
      "sync-bridge",
    ].includes(anchor || "") || !!connectionProvider(anchor)
  );
}
export const SP_PLUGIN_KEY = "official:super-productivity-sync";
export function spPluginConnection(snapshot: ExtensionSnapshot) {
  const installed = snapshot.preferences.installed[SP_PLUGIN_KEY];
  // Do not silently install or run a same-named package from an untrusted catalog.
  const catalog = snapshot.catalog.find(
    (item) =>
      item.sourceId === "official" &&
      item.manifest.id === "super-productivity-sync" &&
      item.manifest.kind === "plugin",
  );
  const page =
    installed?.enabled && !snapshot.safeMode
      ? (snapshot.settingsPages.find(
          (item) =>
            item.owner === SP_PLUGIN_KEY &&
            item.name === "Super Productivity Sync",
        ) ??
        (Object.values(snapshot.preferences.installed).filter(
          (item) => item.manifest.id === "super-productivity-sync",
        ).length === 1
          ? snapshot.settingsPages.find(
              (item) =>
                item.owner === "super-productivity-sync" &&
                item.name === "Super Productivity Sync",
            )
          : undefined))
      : undefined;
  return { installed, catalog, page };
}
export { spCompanionUrl as SP_COMPANION_URL } from "./connectionGateway";

export type SpPairState = {
  kind:
    | "loading"
    | "unavailable"
    | "unpaired"
    | "unknown"
    | "waiting"
    | "preview"
    | "active"
    | "paused";
  conflicts: number;
};
export function readSpPairState(value: unknown): SpPairState {
  if (!value || typeof value !== "object")
    return { kind: "unknown", conflicts: 0 };
  const data = value as {
    pairId?: unknown;
    status?: unknown;
    conflicts?: unknown;
  };
  if (
    typeof data.pairId !== "string" ||
    !data.pairId ||
    !["waiting", "preview", "active", "paused"].includes(String(data.status))
  )
    return { kind: "unknown", conflicts: 0 };
  return {
    kind: data.status as "waiting" | "preview" | "active" | "paused",
    conflicts: Array.isArray(data.conflicts) ? data.conflicts.length : 0,
  };
}
export function spConnectionListed(state: SpPairState, installed: boolean) {
  return (
    installed || ["waiting", "preview", "active", "paused"].includes(state.kind)
  );
}
export function spConnectionLabel(
  state: SpPairState,
  enabled: boolean,
  zh: boolean,
) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  if (state.kind === "loading") return t("检查中…", "Checking…");
  if (state.kind === "unavailable")
    return t("需要登录云端", "Cloud sign-in required");
  if (state.kind === "unknown")
    return t("连接状态未知", "Connection status unknown");
  if (state.kind === "unpaired") return t("未配对", "Not paired");
  if (!enabled) return t("已配对 · 插件未运行", "Paired · plugin not running");
  if (state.kind === "paused") return t("同步已暂停", "Sync paused");
  if (state.kind === "preview")
    return t("等待首次确认", "Review initial import");
  if (state.kind === "waiting") return t("等待另一端", "Waiting for other app");
  if (state.conflicts) return t("存在同步冲突", "Sync conflicts");
  return t("已配对", "Paired");
}
