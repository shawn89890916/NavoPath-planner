# 任务日期与跨日行为契约

适用范围为普通任务、旧版任务记录和工作区同步。基线为 `desktop-beta` 的 `b9c0f860`。产品方向见 [Notion 产品计划第 21 节](https://app.notion.com/p/4263b677169a8101b8b5e2b130881cbc)，执行验收见 [XIA-13](https://linear.app/xiaoyang-chen/issue/XIA-13)。本文记录当前行为及后续实现约束。

## 字段契约

| 字段 | 含义和边界 |
| --- | --- |
| `Task.plannedForDate` | 可选的本地日历日期 `YYYY-MM-DD`，表达希望推进的日期。空值表示无近期意向。Today、Tomorrow、Later 共用同一任务 ID。 |
| `Task.dueDate`、`dueDateSource`、`hardDeadline` | 截止日与来源独立保存。旧记录有日期但无来源时保留原值，并按人工截止日处理。明确标记为 `automatic` 的历史日期保留原值，同时与真正的截止日区分。清理意向、修改时段或更改时区均不修改截止日与锁。 |
| `Task.executionLane` | `candidate` / `queued` 表示工作区路由。旧客户端可能省略此字段。任何值都不能单独证明任务已排程或开始。保留对已有时段和重复任务的路由约定。 |
| `TimelineRecord` | 有独立 ID 和状态的排程或历史项。包括日期与墙钟时间。旧版跨午夜记录缺少 `scheduledEndDate` 时按现有规范化逻辑补出结束日。本项不改变已保存的时段、ID 或状态。 |
| `TimeEntry`、计时会话 | 记录实际投入或明确的开始。已结束的时段和 `workflowStatus: "doing"` 均不足以证明执行。普通任务有实际开始且本次未完成时才属于部分执行或 unfinished。 |
| `completed`、`completedAt` | 任务级完成事实，和单条排程的执行状态分开处理。跨日保留已完成任务、历史项、时间记录和父子关系。 |

## 已核对的读写路径

| 边界 | 当前行为与待改点 |
| --- | --- |
| 创建、候选和排程 | [`src/main.tsx`](../src/main.tsx) 的 `makeTask` 在截止日等于今天时也写入计划日期。Today 候选接受过去的计划日期，完成区也会保留过去的意向。部分全天排程入口会补写 `dueDate`，取消最后一条排程时可能以 `plannedForDate` 是否存在决定是否删除整条普通任务。解耦前须区分普通任务与临时生成的任务，防止清空旧意向后误删。 |
| 跨日协调 | 已移除会静默写入 `returned_unfinished` 或覆盖显式意向的 `reconcileOverdueTasks`。当前由派生的 [`hasPendingReservation`](../src/utils/overdueTasks.ts) 判断过期预留是否仍占用时间轴，由 [`Today / Tomorrow / Later` 意向视图](../src/utils/dailyIntent.ts)（XIA-14）按本地日历日派生归类：`Tomorrow` 跨日自然进入 `Today`，昨日未开始意向自然回到 `Later`，不改写截止日、历史记录或任务 ID。 |
| 本地、导入和旧记录 | [`normalizeData` / `parseLocalPreviewData`](../src/browserFallback.ts) 校验日期和 lane，保留旧版单时段与现代记录，并兼容缺少结束日期的跨夜记录。[JSON 导入](../src/dataExport.ts) 使用同一规范化入口。CSV 只提供摘要，当前将有意向的任务标为 Scheduled，因此不能作为完整恢复来源。 |
| 双向同步与云盘 | [`mergePlannerData`](../src/syncMerge.ts) 和 [云盘快照合并](../mcp-worker/src/syncSnapshot.ts) 复用 [`mergeWorkspaceData`](../shared/workspaceMerge.ts)。任务按 ID 及行时间戳选择整条记录，不做字段级合并。新版意向能抵御较旧快照，晚到且带较新时间戳的旧客户端写入仍可能覆盖字段或重新带回过期日期。时间条目是独立集合。 |
| MCP 与云助手 | [MCP 工具定义](../mcp-worker/src/index.ts) 区分 `dueDate` 和排程 `date`，未提供独立的意向写入字段。[云助手](../mcp-worker/src/cloudAssistant.ts) 的创建/排程、完成及提醒走自己的操作路径。缺少排程日期的内部创建可回退到截止日或上海日期。客户端本地跨日逻辑不得由云侧上海日界替代。 |
| 插件 | [Quick Capture](../community-plugins/quick-capture/main.ts) 和 [Runtime 2 任务命令](../src/extensions/pluginTaskCommands.ts) 支持无截止日的 Today 意向。[Daily Overview](../community-plugins/daily-overview/main.ts) 的 Today 同时纳入截止日与实际排程。[Runtime 2 概览快照](../src/extensions/dailyOverviewSnapshot.ts) 复用其筛选。概览的聚合口径应和 Tasks 意向视图分别验收。 |

## 跨日规则与兼容落地

1. **日界使用当前工作区的本地日历日。** 在首次加载、跨日、唤醒或时区变化时重新计算。计算以日历日期为单位，避免固定加 24 小时。持久化的意向和截止日期不按 UTC 瞬间解析，也不随时区变化重写。云端作业继续明确使用自己的日界。
2. **区分意向、预留与执行。** 明日意向在本地日界到来时自然成为 Today。昨天未开始的意向回到 Later。历史已完成项和部分执行记录保持原状。没有开始证据的已过预留可呈现为到期排程，保留原记录和日期；其实际执行状态不得因时钟推进而改变。仍跨午夜运行的时段等到本地结束时间再判断，保留旧记录的原始状态与证据。
3. **先交付视图，再启用持久化清理。** 用派生视图让过期意向从 Today 回到 Later。在普通任务删除、旧写入兼容和显式改期并发通过验证后，通过正常保存路径清理旧的 `plannedForDate` 及属于本次意向的 lane。输入是当前快照和已经过期的原始日期，提交前重读任务或检查修订号，若任务已经手动改期则放弃该项。重复处理返回相同数据。整条记录旧写入会覆盖字段时，继续使用视图层失效，避免发布无法安全同步的后台修订。
4. **保护旧数据和用户决定。** 此阶段沿用现有 JSON 结构，不批量猜测日期来源、不回填实际开始、不重写旧 `returned_unfinished`。过期截止日在独立的逾期视图或提醒中呈现，保留用户为此任务显式设定的日期。任务取消预留、撤销和重新排程必须保留任务 ID、树关系和实际计时；插件、云端和旧客户端保留现有 API，随后按兼容测试逐步接入同一字段语义。

## 验收与复核

| 场景 | 本次基线证据 | 后续行为验收 |
| --- | --- | --- |
| 离线停机多天后重新打开 | 旧日期、父子 ID、已完成时间和无截止日的任务均重开可见。 | 所有过期的未开始意向回到 Later，只处理当前读到的旧意向。 |
| 跨午夜、夏令时和时区变化 | 真实本地结束时间之前保留旧版跨午夜时段；同一瞬间在上海和洛杉矶得到不同日界，已有日期字符串保持原样。 | 活动窗口跨日重新判断，休眠后补算，DST 的 23/25 小时日不产生重复流转。 |
| 真实截止日与手动改期 | 手动和无来源逾期值保留，自动来源不计入真实逾期；新手动意向胜过更旧快照。 | 截止日不覆盖新意向。协调过程与手动保存同时发生时，较新的用户意向胜出。 |
| 重放和部分执行 | 同日重跑保持引用不变，重复同步保留同一任务和排程 ID。没有计时证据的过期预约当前也会被标成 unfinished，测试记录这一差距；真实 12 分钟计时不丢失。 | 普通过期预留不被误记为实际开始；历史和计时保持可追溯，重放产生零条额外记录。 |

运行基线测试

```sh
npx vitest run src/utils/taskDateSemantics.test.ts src/browserFallback.test.ts src/utils/overdueTasks.test.ts src/utils/timelineRecords.test.ts src/utils/todayCandidates.test.ts src/extensions/dailyOverviewSnapshot.test.ts src/extensions/pluginTaskCommands.test.ts
```
