export type Lang = "zh" | "en";
const zh = {
  overview: "总览", users: "用户与 AI 额度", extensions: "插件与主题目录", diagnostics: "MCP 与云端诊断",
  operations: "运营与发布配置", devtools: "开发者工具", phase: "此分区将在第三阶段开放。", sections: "选择分区",
  email: "邮箱", password: "密码", login: "登录", logout: "退出登录", refresh: "刷新", retry: "重试",
  light: "浅色", dark: "深色", loading: "加载中…", loginHint: "请使用管理员账号登录。", denied: "此账号没有管理员权限。请退出并使用已获授权的账号登录。",
  config: "尚未配置 Supabase。请在项目根目录的 .env 中设置以下变量，然后重新启动或构建后台。",
  invalid: "邮箱或密码有误，请重新输入。", expired: "登录已过期，请重新登录。", conflict: "数据已变更，请刷新后重试。",
  network: "无法连接到服务，请检查网络后重试。", failed: "请求失败，请稍后重试。", bad: "请检查输入内容后重试。",
  accounts: "用户总数", chats: "本周托管 AI 对话", weekly: "每人每周默认上限", overrides: "生效中的额度覆盖",
  tokens: "活跃 MCP 令牌", pending: "待审插件与主题", issues: "云端异常", events: "失败事件", calendars: "异常日历",
  bridges: "异常同步桥", recent: "最近审计动态", empty: "暂无审计记录", week: "统计周起始日", zone: "上海时间",
  adjust: "调整额度", reset: "重置本周用量", confirmReset: "确认重置", confirmHint: "此用户本周的托管 AI 用量将清零。此操作无法撤销。",
  search: "搜索", lookup: "按邮箱或 UID 搜索", total: "用户总数", prev: "上一页", next: "下一页", noUsers: "没有匹配的用户",
  account: "用户", registered: "注册时间", last: "最近登录", usage: "本周 AI 用量", override: "额度覆盖", actions: "操作",
  copy: "复制 UID", copied: "已复制 UID", copyFailed: "无法访问剪贴板，请手动复制 UID。", default: "默认额度",
  permanent: "长期有效", ended: "已过期", exhausted: "已达上限", off: "额度为零", limit: "每周上限（0–10000）",
  expires: "过期时间（可选，本地时间）", reason: "原因（可选）", clear: "清除覆盖，恢复默认", cancel: "取消", save: "保存",
  readonly: "审核员仅可查看用户和用量。调整额度或重置用量需要管理员权限。", saved: "已更新用户额度。", resetDone: "本周用量已重置。",
  create: "提交扩展", review: "审核扩展", revoke: "吊销 MCP 令牌", requeue: "重试工作区事件", update: "更新平台配置",
};
export type Messages = typeof zh;
const en: Messages = {
  overview: "Overview", users: "Users & AI quotas", extensions: "Plugins & themes", diagnostics: "MCP & cloud",
  operations: "Operations & releases", devtools: "Developer tools", phase: "This section opens in Phase 3.", sections: "Choose section",
  email: "Email", password: "Password", login: "Sign in", logout: "Sign out", refresh: "Refresh", retry: "Retry",
  light: "Light", dark: "Dark", loading: "Loading…", loginHint: "Sign in with an administrator account.", denied: "This account has no admin access. Sign out and use an authorized account.",
  config: "Supabase is not configured. Set these variables in the project root .env and restart or rebuild the admin site.",
  invalid: "Check your email and password and try again.", expired: "Your session expired. Sign in again.", conflict: "The record changed. Refresh and try again.",
  network: "Cannot reach the service. Check your connection and try again.", failed: "Request failed. Try again later.", bad: "Check the fields and try again.",
  accounts: "Total users", chats: "Managed AI chats this week", weekly: "Default weekly limit per user", overrides: "Active quota overrides",
  tokens: "Active MCP tokens", pending: "Pending submissions", issues: "Cloud issues", events: "Failed events", calendars: "Calendar errors",
  bridges: "Bridge errors", recent: "Recent audit activity", empty: "No audit entries yet", week: "Week starting", zone: "Shanghai time",
  adjust: "Edit quota", reset: "Reset weekly usage", confirmReset: "Confirm reset", confirmHint: "This resets the user’s managed AI usage for this week to zero. This cannot be undone.",
  search: "Search", lookup: "Search email or UID", total: "Total users", prev: "Previous", next: "Next", noUsers: "No matching users",
  account: "User", registered: "Registered", last: "Last sign-in", usage: "Weekly AI usage", override: "Quota override", actions: "Actions",
  copy: "Copy UID", copied: "UID copied", copyFailed: "Clipboard unavailable. Copy the UID manually.", default: "Default quota",
  permanent: "No expiry", ended: "Expired", exhausted: "Limit reached", off: "Zero quota", limit: "Weekly limit (0–10,000)",
  expires: "Expires at (optional, local time)", reason: "Reason (optional)", clear: "Restore default quota", cancel: "Cancel", save: "Save",
  readonly: "Reviewers have read-only access. Only admins and owners can change quotas or reset usage.", saved: "Quota updated.", resetDone: "Weekly usage reset.",
  create: "Submitted extension", review: "Reviewed extension", revoke: "Revoked MCP token", requeue: "Retried workspace event", update: "Updated configuration",
};
export const messages = { zh, en };
export function initialLanguage(): Lang {
  const saved = localStorage.getItem("navopath-admin-lang");
  return saved === "zh" || saved === "en" ? saved : navigator.language.startsWith("zh") ? "zh" : "en";
}
export function formatTime(value: string | null, t: Messages) {
  return value ? new Date(value).toLocaleString(t === zh ? "zh-CN" : "en", { dateStyle: "medium", timeStyle: "short" }) : "—";
}
