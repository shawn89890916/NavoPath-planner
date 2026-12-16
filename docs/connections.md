# Connections 2.0 · Desktop 2.2.2 Beta 8

## 连接 Todoist

使用新版 NavoPath 云端账号打开「设置 → 连接 → Todoist」，点击「授权」和「打开授权页」。确认应用为 NavoPath for Todoist，只申请读取数据。返回设置，选择目标项目及全部未完成或仅有截止日期的任务，点击「预览」并确认。无需个人 API 令牌或自建应用。

确认后每 15 分钟检查新任务，也可手动刷新。只追加新记录，不写回、不跟随远端删除、不自动排程。断开会清除 NavoPath 侧的授权凭据，保留已导入的任务和去重记录。需要撤销服务商授权时，在 Todoist 设置的关联应用中移除 NavoPath for Todoist。

## 用邮件或消息创建任务

在新云端账号中打开「设置 → 连接 → Webhook」，选定目标项目并生成令牌。离开详情页后无法再查看原文。把令牌放在自动化平台的凭据管理器，不要放入 URL、工作流导出或日志。

1. 在 n8n 中选择 Gmail 或消息触发器，接入 HTTP Request 节点。在 Make 中选择监听邮件的模块，再添加 HTTP → Make a request。
2. 选择 POST，地址为 `https://navopath-connections.shawn89890916.workers.dev/inbox`。选择 JSON，设置 `Authorization` 请求头为 `Bearer <令牌>`。
3. 将消息的稳定 ID 对应到 externalId，主题对应到 title，摘要对应到 notes。按实际模块编号和字段调整详情页示例。使用平台的 JSON 字段映射，避免引号和换行破坏请求。只发送用户允许的内容。
4. 用同一消息测试两次。成功响应的 added 应分别为 1 和 0。任务不含排程，截止日期可选。调整项目时需轮换所有模板共用的令牌。断开后保留任务与去重记录。

```json
{
  "source": "Support",
  "externalId": "message-19031",
  "title": "整理本周反馈",
  "notes": "按主题汇总",
  "dueDate": "2026-12-19",
  "url": "https://example.com/messages/19031"
}
```

请求体最多 32 KiB，标题限 300 字符，externalId 限 240 字符。不同邮箱或工作区请用不同的 source，同一账号内按 source 与 externalId 去重。只允许 HTTPS 原文链接。每分钟最多 30 次，429 时等到下一分钟重试。401 时核对令牌，400 时检查字段，5xx 时保留原 ID 重试。

## 部署和授权验收

独立 Worker 使用 `mcp-worker/wrangler.connections.jsonc`，与旧 MCP 服务分开部署。新项目的迁移只增加连接器专用的私有表和受限 RPC。先运行迁移，在 Worker secrets 中分别创建随机 256 位 GATEWAY_KEY 和 TOKEN_KEY。仅将前者的 UTF-8 SHA-256 小写十六进制摘要存入 navopath_connect.gateway。轮换 TOKEN_KEY 前须重加密现有 OAuth 凭据。关闭接收时可撤销网关摘要。不要把明文写入仓库。

- Todoist 使用 TODOIST_ID、TODOIST_SECRET 和 data:read。回调为 `https://navopath-connections.shawn89890916.workers.dev/callback/todoist`。参阅 [Todoist API](https://developer.todoist.com/api/v1/)。
- 飞书使用 FEISHU_ID、FEISHU_SECRET，申请用户身份的 task:task:readonly、offline_access 以及读取本人标识所需权限。回调为 `https://navopath-connections.shawn89890916.workers.dev/callback/feishu`。参阅[任务接口](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/task-v2/overview)。
- VERIFIED_PROVIDERS 当前仅启用 todoist。飞书仍关闭。先在隔离的测试 Worker 和测试客户端中分别启用 todoist 或 feishu。验证授权、拒绝、过期、重复回调、重新授权、断开和服务商侧撤销。核对全部未完成和带截止日期两个范围、预览变更、目标项目、每 15 分钟检查与重复运行。通过审核和真实账号验收后，生产环境仅启用通过的名称，用逗号分隔。
- 首版按页读取未完成任务并只追加新记录。单次上限 10 页，超过时中止，避免部分导入。未提供修改、删除、双向写回或 AI 代理操作。断开删除本地授权材料，服务商侧撤销请前往服务商的授权管理页。
- Obsidian 入口是桥接指南，微信读书入口指向插件设置或市场，Pipedream 未启用。部分标志来自 [Simple Icons](https://github.com/simple-icons/simple-icons)，其他入口沿用 NavoPath 通用图标。
