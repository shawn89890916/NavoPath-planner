# Connections 2.0 · Desktop 2.2.2 Beta 10

## 连接 Todoist

使用新版 NavoPath 云端账号打开「设置 → 连接 → Todoist」，点击「授权」和「打开授权页」。确认应用为 NavoPath for Todoist，默认只申请读取数据。返回设置，选择目标项目及全部未完成或仅有截止日期的任务，点击「预览任务」并确认导入。无需个人 API 令牌或自建应用。

确认后每 15 分钟检查新任务，也可手动刷新。默认只追加新记录，不写回、不跟随远端删除、不自动排程。断开会清除 NavoPath 侧的授权凭据，保留已导入的任务和去重记录。需要撤销服务商授权时，在 Todoist 设置的关联应用中移除 NavoPath for Todoist。

### 可选双向同步与发送原生任务

已连接后展开「高级设置」，选择「授权读写」，重新登录后开启「双向同步」，再预览并确认。授权或更换密钥会重置范围，需要重新确认。项目和标签同时生效，标签填写完整名称，不带 @。目标项目只用于新增任务。修改草稿期间旧规则继续运行，需要立即停止时先暂停。重新只读授权可撤回 NavoPath 的写入选项。

开启双向同步后，点击「选择任务」可将选中的 NavoPath 原生任务显式发送到私人 Todoist 项目或收件箱（不支持共享团队项目），确认后会在两端建立映射并持续每 15 分钟双向同步标题、截止日期和完成状态。

确认只导入新任务。下一次刷新开始比对已映射任务的标题、日期和完成状态，同字段冲突可逐项选择，旧版无比对记录的差异也要先确认。重复任务、带时间的任务、子任务及同时设置计划日期与硬性截止日的任务仅导入。完成记录回看 89 天，离开筛选范围、删除或找不到的任务不会联动。一次最多写回六项，余项留待后续检查。远端写入和本地保存不能跨平台原子提交，网络中断后请重新刷新核对。

## 自备只读密钥

在「连接」选择服务，首次验证后无需再次填写密钥。选择「导入到」和「导入范围」，点击「预览任务」。检查预览后点击「确认导入」；没有新增任务时，也可以保存范围并自动检查。确认后可「立即刷新」或「修改范围」。更换密钥和断开连接在「高级设置」中。密钥仅发往连接服务，在云端加密保存。断开后请到原平台撤销密钥。

- [GitHub](https://github.com/settings/personal-access-tokens) 选择所需仓库，Issues 只读。导入指派给自己的开放议题，忽略拉取请求，日期取里程碑截止日。
- [Linear](https://linear.app/settings/api) 使用仅有读取权限的个人密钥，导入指派给自己的未完成、未取消工单。
- [Notion](https://www.notion.so/my-integrations) 启用 Read content，向集成共享数据库并复制数据源 ID。导入有标题的页面，排除状态名为 Done、Complete、Completed、完成或已完成的记录，只有一个日期列时使用该列。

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

- Todoist 使用 TODOIST_ID、TODOIST_SECRET 和 data:read，写回与发送原生任务需 data:read_write。回调为 `https://navopath-connections.shawn89890916.workers.dev/callback/todoist`。发送 NavoPath 原生任务还需应用 `20261222160000_todoist_worker_private_outbound.sql`、配置最小权限角色 `todoist_worker_outbound`、创建禁用缓存的 Hyperdrive 绑定 `TODOIST_OUTBOUND_DB` 并设置变量 `TODOIST_OUTBOUND_ENABLED=1`。参阅 [Todoist API](https://developer.todoist.com/api/v1/)。
- 飞书使用 FEISHU_ID、FEISHU_SECRET，申请用户身份的 task:task:readonly、offline_access 以及读取本人标识所需权限。回调为 `https://navopath-connections.shawn89890916.workers.dev/callback/feishu`。参阅[任务接口](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/task-v2/overview)。
- VERIFIED_PROVIDERS 当前仅启用 todoist。飞书仍关闭。先在隔离的测试 Worker 和测试客户端中分别启用 todoist 或 feishu。验证授权、拒绝、过期、重复回调、重新授权、断开和服务商侧撤销。核对全部未完成和带截止日期两个范围、预览变更、目标项目、每 15 分钟检查与重复运行。通过审核和真实账号验收后，生产环境仅启用通过的名称，用逗号分隔。
- 先部署 20261216124500_connection_rules.sql，再更新独立 Worker。单次上限 10 页，超过时中止，避免部分导入。仅 Todoist 支持可选写回。断开删除本地授权材料，服务商侧撤销请前往服务商的授权管理页。
- Obsidian 入口是桥接指南，微信读书入口指向插件设置或市场，Pipedream 未启用。部分标志来自 [Simple Icons](https://github.com/simple-icons/simple-icons)，其他入口沿用 NavoPath 通用图标。

### 工作空间绑定（Beta 19）

在设置左下角选择工作空间，然后授权连接。任务连接和 Webhook 继续使用授权时的工作空间。旧连接使用默认空间，切换空间不会重定向后台写入。重复绑定的 Todoist 连接暂停，重新授权后保留选中的连接，已有任务不会被删除。

发送新任务时保留备注和优先级，不添加同步编号。历史编号仍用于核对旧任务。备注和优先级目前只在新建时发送。自动批量发送尚未开启。需要同时升级客户端、连接 Worker 和数据库才能使用空间绑定。
