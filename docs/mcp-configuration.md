# NavoPath MCP 配置说明

NavoPath 通过 Streamable HTTP 提供远程 MCP 服务。连接后，支持 MCP 的客户端可以读取项目、任务、日程块与安全设置，并在授权范围内创建、更新或删除数据。

## MCP · Streamable HTTP

登录 NavoPath 云端账号，选择一种认证方式。支持 OAuth 2.1 动态注册的客户端只需服务地址，按提示授权即可。其他客户端在「设置 → 连接 → MCP」为每台设备生成独立令牌，替换 nvp_YOUR_TOKEN。不要把令牌发到对话或提交到仓库。

Sign in to your NavoPath cloud account. Clients supporting OAuth 2.1 dynamic registration only need the URL and browser consent. For Bearer authentication, create a separate device token under Settings → Connections → MCP and replace nvp_YOUR_TOKEN. Keep it out of chats and repositories.

`https://navopath-mcp.shawn89890916.workers.dev/mcp`

`Authorization: Bearer nvp_...`

连接后试问「列出我的 NavoPath 今日任务」。更换设备或令牌泄露时，请撤销旧令牌。

Verify with “List my NavoPath tasks for today.” Revoke old tokens when replacing a device or after exposure.

### ChatGPT

在网页版「设置 → 应用 → 高级设置」开启开发者模式，返回应用并创建自定义应用。填入 NavoPath 和服务地址，选择 OAuth。完成授权后，在新对话的工具菜单启用它。若入口不可见，请确认套餐和管理员权限。

On the web, enable developer mode under Settings → Apps → Advanced settings. Return to Apps, create a custom app named NavoPath, paste the server URL and choose OAuth. Authorize, then select the app in a new chat. Availability depends on your plan and workspace policy.

### Claude · Web / Desktop

在「设置 → 连接器」添加自定义连接器，填写 NavoPath 和服务地址。点「连接」并完成 OAuth 授权，在对话工具中启用。桌面端可使用同一连接器，或使用下方令牌桥接。

In Settings → Connectors, add a custom connector named NavoPath with the server URL. Select Connect, approve OAuth and enable it in the chat tools. Desktop can use the same connector or the token bridge below.

### Claude Code

在终端添加 HTTP 服务，在 Claude Code 输入 /mcp，选择 navopath 并完成浏览器授权。用 claude mcp list 检查连接。

Add the HTTP server in a terminal. In Claude Code, run /mcp, select navopath and authorize in the browser. Verify with claude mcp list.

```shell
claude mcp add --transport http navopath https://navopath-mcp.shawn89890916.workers.dev/mcp
```

### Cursor

打开设置中的 MCP 工具，添加全局服务，合并到 ~/.cursor/mcp.json。保存并启用 navopath，按提示登录。

Add a global MCP server in settings. Merge into ~/.cursor/mcp.json, save, enable navopath and sign in when prompted.

```json
{
  "mcpServers": {
    "navopath": {
      "url": "https://navopath-mcp.shawn89890916.workers.dev/mcp"
    }
  }
}
```

### Windsurf

在 Cascade 的 MCP 服务管理器打开原始配置 mcp_config.json，合并下方内容并刷新。替换设备令牌，勿提交到仓库。

Open the raw mcp_config.json from the Cascade MCP manager. Merge this entry, replace the device token and refresh. Keep it out of source control.

```json
{
  "mcpServers": {
    "navopath": {
      "serverUrl": "https://navopath-mcp.shawn89890916.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer nvp_YOUR_TOKEN"
      }
    }
  }
}
```

### VS Code

执行 MCP: Open User Configuration，将配置合并到用户 mcp.json。在 MCP: List Servers 中启动 navopath 并授权。

Run MCP: Open User Configuration and merge into your user mcp.json. Start navopath from MCP: List Servers and approve OAuth.

```json
{
  "servers": {
    "navopath": {
      "type": "http",
      "url": "https://navopath-mcp.shawn89890916.workers.dev/mcp"
    }
  }
}
```

### Antigravity

在 MCP Servers → Manage MCP Servers 打开原始配置，合并以下条目。替换设备令牌，保存后刷新并启用工具。

Open the raw configuration in MCP Servers → Manage MCP Servers. Merge the entry, replace the device token, save, refresh and enable the tools.

```json
{
  "mcpServers": {
    "navopath": {
      "serverUrl": "https://navopath-mcp.shawn89890916.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer nvp_YOUR_TOKEN"
      }
    }
  }
}
```

### Codex · OAuth

依次执行下方命令，在浏览器中授权，运行 codex mcp list 确认。若选择设备令牌，请改用下方 TOML 方式，避免重复添加。

Run these commands, approve in the browser and check codex mcp list. For a device token use the TOML option below instead of adding a second entry.

```shell
codex mcp add navopath --url https://navopath-mcp.shawn89890916.workers.dev/mcp
codex mcp login navopath
codex mcp list
```

## 日程模板和插件权限

使用原有的 NavoPath MCP 连接与设备令牌即可。

- `list_schedule_templates` 列出模板。传入 `templateId` 可以读取单个模板的名称、时段和更新时间。
- `create_schedule_template` 保存新模板。每个时段包含 `label`、`start` 和 `end`，时间使用本地 `HH:mm`。结束时间早于或等于开始时间时，按次日处理。重试同一次创建时沿用 `idempotency_key`。
- `update_schedule_template` 按 ID 修改自建模板或当前账户的默认模板。可只传 `title` 或 `slots`，传入 `slots` 时会替换整个时段列表。可附上先前读到的 `expectedUpdatedAt` 防止覆盖期间发生的修改。创建和编辑模板只保存模板，需要在日程中使用时再选择日期应用。

插件作者可在 `manifest.json` 声明希望 Agent 访问的云端设置（对应插件的 `ctx.settings`）。

```json
{
  "mcp": {
    "settings": {
      "read": ["layout", "accentColor"],
      "write": ["accentColor"]
    }
  }
}
```

用户可在 **设置 → 插件 → MCP 权限** 逐个启用或撤销。社区插件默认关闭，更新插件包后需要重新授权。Agent 可用 `list_plugin_mcp_capabilities` 发现已开放的插件和字段，再用 `get_plugin_mcp_settings`、`update_plugin_mcp_settings` 读写指定插件的授权字段。应用发放的设备令牌由 NavoPath MCP 服务统一验证。官方模板工具随已启用的模板插件开放，也可单独关闭。现有完整工作区文件夹同步桥独立保留其整库同步权限。

## Codex · Bearer

Add the TOML block below to ~/.codex/config.toml. Set NAVOPATH_MCP_TOKEN in the environment of the process launching Codex, restart and verify with codex mcp list.


Codex 桌面端、CLI 与 IDE 扩展共享本机的 `config.toml`。令牌保存在系统环境变量中，配置文件可以安全地在自己的设备间复制。

### 1. 写入配置

把下面内容加入 `~/.codex/config.toml`。Windows 的完整位置为 `$HOME\.codex\config.toml`。

```toml
[mcp_servers.navopath]
url = "https://navopath-mcp.shawn89890916.workers.dev/mcp"
bearer_token_env_var = "NAVOPATH_MCP_TOKEN"
```

### 2. 保存设备令牌

Windows PowerShell：

```powershell
[Environment]::SetEnvironmentVariable("NAVOPATH_MCP_TOKEN", "nvp_YOUR_TOKEN", "User")
```

macOS（zsh）：

```bash
echo 'export NAVOPATH_MCP_TOKEN="nvp_YOUR_TOKEN"' >> ~/.zshrc
```

Linux（bash）：

```bash
echo 'export NAVOPATH_MCP_TOKEN="nvp_YOUR_TOKEN"' >> ~/.bashrc
```

使用其他 shell 时，把同一条 `export` 写入相应的配置文件。

### 3. 重启并验证

彻底退出 Codex 后重新打开。进入 MCP 列表确认 `navopath` 已连接，或直接输入：

```text
列出我的 NavoPath 项目
```

## Claude Desktop · Bearer

For a token bridge, install Node.js and open Settings → Developer → Edit Config. Merge the matching example below into claude_desktop_config.json, replace the token and fully restart Claude Desktop. Check the tools menu.


Claude Desktop 可通过 `mcp-remote` 连接带 Bearer Token 的远程服务。先安装 Node.js，并启动一次 Claude Desktop，让应用创建配置目录。

配置文件位置：

- Windows：`%APPDATA%\Claude\claude_desktop_config.json`
- macOS：`~/Library/Application Support/Claude/claude_desktop_config.json`

### Windows

把 `nvp_YOUR_TOKEN` 换成这台电脑的令牌：

```json
{
  "mcpServers": {
    "navopath": {
      "command": "cmd",
      "args": [
        "/c",
        "npx",
        "-y",
        "mcp-remote",
        "https://navopath-mcp.shawn89890916.workers.dev/mcp",
        "--header",
        "Authorization:${NAVOPATH_AUTH_HEADER}"
      ],
      "env": {
        "NAVOPATH_AUTH_HEADER": "Bearer nvp_YOUR_TOKEN"
      }
    }
  }
}
```

Keep the `Authorization:` argument free of spaces on Windows. The `Bearer` value belongs in `env`; otherwise Windows clients may split the `npx` argument and send a broken header.

### macOS 或 Linux

```json
{
  "mcpServers": {
    "navopath": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://navopath-mcp.shawn89890916.workers.dev/mcp",
        "--header",
        "Authorization: Bearer nvp_YOUR_TOKEN"
      ]
    }
  }
}
```

保存后彻底退出 Claude Desktop，再重新打开。在聊天输入框旁的连接器列表中确认 NavoPath 已出现。

## 换到另一台电脑

在新电脑依次完成：

1. 登录同一个 NavoPath 云端账户。
2. 生成以设备名称标记的新令牌，例如 `Office-PC`、`Home-Mac`。
3. 保存令牌并写入客户端配置。
4. 重启客户端。
5. 让客户端列出 NavoPath 项目，确认连接成功。

保留每台设备的独立令牌。令牌请避开聊天、截图、网盘共享目录和 Git 仓库。令牌泄露后，立即在 NavoPath 的 MCP 设置中撤销并重新生成。

## MCP Inspector

```powershell
npx @modelcontextprotocol/inspector@latest
```

选择 **Streamable HTTP**，输入服务地址，然后加入 `Authorization: Bearer nvp_YOUR_TOKEN` 请求头。

## 可用工具

所有工作空间读写工具均支持可选参数 `workspaceId`（传 `"default"` 或 `list_workspaces` 返回的空间 UUID；未传时默认指向默认空间，或单空间令牌所绑定的空间）。每次返回均会附带 `workspaceId`、`workspaceTitle` 和 `isDefaultWorkspace`。

- `list_workspaces`：列出当前连接可访问的工作空间，以及该凭据是否锁定在单一空间。
- `get_workspace_summary`
- `list_projects`
- `list_tasks`
- `get_task`：读取任务详情、独立执行记录和计时记录。
- `list_calendar`
- `list_engagement`：按任务、项目或执行开始日期查询所有未取消执行的投入度，包括已安排、未完成及返回规划的执行；返回评分、原始时长、加权投入时长与汇总，支持分页。跨午夜执行完整计入开始日期；这些时长来自安排或估时，不代表实际测得的专注时间。`statisticsMinutes` 在功能开启时对已完成执行加权，未完成执行保留原始时长；关闭后全部使用原始时长并保留评分。
- `set_engagement`：保存用户提供的 10–100% 自评分，步长 10%，完成前也可评分，已取消执行除外；有执行记录时必须提供 `recordId`，只更新指定执行，支持审计、幂等和撤回。不会自行推断评分或开启功能。
- `list_habits`：查看习惯和指定日期范围内的每日完成记录。
- `get_settings`
- `update_settings`
- `create_project`
- `create_task`
- `update_task`
- `delete_task`
- `reschedule_task`
- `upsert_schedule_block`
- `batch_update_tasks`
- `get_changes_since`
- `get_activity_history`
- `undo_change`
- `confirm_change`

### 多工作空间与令牌范围

- **OAuth 2.1 连接**：默认授权当前账号下的全部工作空间（默认空间 + 自建空间）。客户端可先调用 `list_workspaces`，再在具体工具中传入 `workspaceId`。
- **设备令牌（Bearer `nvp_...`）**：在「设置 → 连接 → MCP」生成令牌时，可选择 `全部空间`、`仅默认空间` 或指定某一自建空间。锁定单空间的令牌在传入其他 `workspaceId` 时会返回 `WORKSPACE_SCOPE_FORBIDDEN`；删除某个自建空间时，仅绑定该空间的令牌会被自动吊销，不会回退到默认空间。
- **周边服务说明**：只读 ICS 订阅、CalDAV 双向日历、Super Productivity 同步、云盘文件夹桥接与主动提醒定时任务当前仍仅作用于默认工作空间。

写入操作遵循网页端相同的 profile revision 约束。遇到 `PROFILE_REVISION_CONFLICT` 时，重新读取相关数据，再重试当前写入。

### 外部 Agent 拆分任务

使用已授权批量写入的连接。受限的 ChatGPT 自助 OAuth 不提供批量写入。由外部 Agent 提出拆分，不需要启用 Navo AI。先调用 `batch_update_tasks`，例如：

```json
{
  "workspaceId": "default", "dry_run": true, "commit": false,
  "idempotency_key": "outline-20261226-01",
  "operations": [{
    "type": "split_task", "taskId": "task-id",
    "subtasks": [
      { "title": "整理材料", "estimateMinutes": 15 },
      { "title": "核对来源", "parentIndex": 0, "notes": "检查引用", "estimateMinutes": 20 },
      { "title": "可选附录", "selected": false }
    ]
  }]
}
```

- 每次拆分 1–30 行。按数组顺序追加同级节点，`parentIndex` 只引用前面的行，从 0 开始，包含取消勾选的行。省略时挂在原任务下。估时 1–720 分钟，默认 30；父项填自身工作量，勾选的父子项分别计入总和。取消父项会排除整支。
- 预览返回 `revision`、`changes[].before/after` 和 `changes[].split`（新增数量、总分钟、逐行深度和有效选择、原有根节点与执行记录数）。预览生成的节点 ID 仅供预览。不会创建排程，也不会移动已有任务或执行记录。
- 二选一提交。单个拆分操作可复制返回的 `proposals[0]` 对象，在官方云端任务详情 → 子任务 → 审核外部 Agent 拆分提案中粘贴、编辑、上移或取消勾选，点击添加所选项。这个入口通过已登录账户访问同一工作空间，不需要粘贴令牌。也可让外部 Agent 经用户确认后重发编辑过的 operations，设 `dry_run=false`、`commit=true`，顶层传入预览版本 `expected_revision`，保留工作空间和幂等键。已有调用方需补齐拆分提交的版本参数。需要单独确认的受保护操作请另行提交。
- 重试同一提交保留全部参数。版本冲突后重新读取、预览并确认。通过详情内的撤销按钮，或从 `get_activity_history` 获取 ID 后在同一工作空间调用 `undo_change`，限 24 小时内且没有后续版本。审核草稿和撤销按钮只保留到关闭详情。

### Engagement 示例

- “查看最近一周的投入度和投入时长。”
- “查看这项任务每次执行的评分，把昨天那次的投入度记为 70%。”
- “开启投入度功能。”（通过 `update_settings` 设置 `featureEngagementEnabled: true`；关闭时保留评分。）
- “列出今天的习惯完成记录。”

新工具上线后，在 ChatGPT 的 NavoPath app 设置中刷新工具列表；若仍显示旧列表，重新连接以重新发现工具。现有 OAuth、设备令牌与同步路径保持兼容。

## 快速排错

| 现象 | 处理方式 |
| --- | --- |
| `401 Invalid NavoPath device token format` | 检查是否复制了完整令牌；格式应为 `nvp_` 加 64 位十六进制字符。 |
| `401 Invalid or revoked NavoPath device token` | 确认使用当前账户生成的令牌且未撤销；之后重新复制或生成设备令牌。 |
| `Workspace not found` | 先在 NavoPath 登录同一云端账户，等待工作区加载完成。 |
| 客户端没有显示 NavoPath | 检查服务地址末尾的 `/mcp`，保存配置后彻底退出客户端并重新打开。 |
| `PROFILE_REVISION_CONFLICT` | 重新读取受影响的数据，再重试当前写入。 |
| Claude Desktop 启动失败 | 确认 Node.js 与 `npx` 可用；Windows 配置需要 `command: cmd` 和首个参数 `/c`。 |
| 工具参数错误 | 日期使用 `YYYY-MM-DD`，时间使用 24 小时制 `HH:mm`。 |

## 部署维护

以下步骤供 NavoPath 服务维护者使用。普通设备连接无需重新部署 Worker。

```powershell
cd mcp-worker
npm install
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npm run deploy
```

部署前先应用 Supabase migrations。Service Role Key 只存入 Worker secrets，请勿加入客户端构建或提交到 Git。
