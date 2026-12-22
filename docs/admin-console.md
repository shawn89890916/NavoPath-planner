# NavoPath 管理后台上线清单

管理后台使用独立的 Cloudflare Pages 项目 `navopath-admin`，生产分支为 `production`，域名为 `admin.navopath.com`。浏览器使用 Supabase Auth 登录，每次管理请求都由云端重新校验账号和角色。以下命令从仓库根目录执行，示例使用 Bash。

## 1. 本地验证

- [ ] 使用 Node.js 24，执行 `npm ci`。在根目录的 `.env.local` 中设置以下公开参数，使用测试项目。两个参数分别回退到 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_ANON_KEY`。不要把服务角色密钥、访问令牌或管理员名单放入前端变量。
- [ ] 仅在测试项目允许本地来源。运行 `npm run dev:admin`，打开 `http://127.0.0.1:5174`。执行 `npm run build:admin` 后可用 `npm run preview:admin` 在 4174 端口预览。

```dotenv
VITE_ADMIN_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_ADMIN_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
```

## 2. 先上线云端

- [ ] 登录 Supabase CLI，设置目标项目的 `SUPABASE_PROJECT_REF`。确认项目、备份及待执行迁移，特别检查托管额度迁移先于管理后台迁移。数据库推送会执行所有待处理迁移。
- [ ] 在仓库外创建仅运维人员可读的配置文件，将路径赋给 `ADMIN_ENV_FILE`。替换首位站长的邮箱，确保该账号已在 Supabase Auth 完成邮箱验证。

```dotenv
NAVOPATH_ADMIN_EMAILS=owner@example.org
ADMIN_ALLOWED_ORIGINS=https://admin.navopath.com
ALLOW_LOCAL_ADMIN_ORIGIN=false
```

```bash
npx supabase@2.115.0 link --project-ref "$SUPABASE_PROJECT_REF"
npx supabase@2.115.0 db push --linked --dry-run
# 核对迁移清单后执行
npx supabase@2.115.0 db push --linked
npx supabase@2.115.0 secrets set --env-file "$ADMIN_ENV_FILE" --project-ref "$SUPABASE_PROJECT_REF"
npx supabase@2.115.0 functions deploy admin-console --project-ref "$SUPABASE_PROJECT_REF" --use-api
npx supabase@2.115.0 functions deploy ai-assistant --project-ref "$SUPABASE_PROJECT_REF" --use-api
```

后续主部署流会推送迁移并更新这两个函数。首次上线前先配置生产来源和管理员名单。两个部署流独立运行，不能假设页面发布时迁移已完成。参考 [Supabase 函数部署](https://supabase.com/docs/guides/functions/deploy) 和 [密钥管理](https://supabase.com/docs/guides/functions/secrets)。

## 3. 授权与撤权

在 Supabase SQL 编辑器中以受信任的数据库管理身份运行。先核对账号 UUID，将示例邮箱换成已验证的真实账号。只保留本次需要授权的行。

```sql
with grants(email, role) as (
  values ('owner@example.org', 'owner'),
         ('admin@example.org', 'admin'),
         ('reviewer@example.org', 'reviewer')
)
insert into public.navopath_admin_users (user_id, role)
select u.id, g.role from auth.users u
join grants g on lower(u.email) = lower(g.email)
where u.email_confirmed_at is not null
on conflict (user_id) do update set role = excluded.role, updated_at = now()
returning user_id, role;
```

- `owner` 和 `admin` 可调整额度、编辑平台配置、处理云端故障和管理审核状态。`reviewer` 可提交扩展、批准或驳回待审项，用户额度、诊断和平台配置只读。
- 表内角色优先。仅当表中无记录时，名单中的已验证邮箱才会获得 `owner`。验证首位站长已通过表内授权登录后，从环境名单移除临时邮箱。撤权时先检查并更新名单，再删除对应授权，避免回退为站长。保留至少一个可用站长账号。

```sql
-- 将示例 UUID 替换为已核实的目标用户
delete from public.navopath_admin_users
where user_id = '00000000-0000-0000-0000-000000000000'
returning user_id, role;
```

## 4. 配置 Pages 和 GitHub Actions

1. 在目标 Cloudflare 账号中使用 [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) 创建项目。首次登录 Wrangler 后执行 `npx wrangler pages project create navopath-admin --production-branch production`。已有项目先核对生产分支，避免只发布到预览地址。
2. 在 GitHub Actions Secrets 中配置 `CLOUDFLARE_ACCOUNT_ID`、仅授予目标账号 Pages 编辑权限的 `CLOUDFLARE_API_TOKEN` 和上述两个后台公开参数或其回退值。主部署流另需现有的 `SUPABASE_PROJECT_REF`、`SUPABASE_ACCESS_TOKEN` 等密钥。
3. 在 Actions 中选择 **Deploy NavoPath Admin**，从已核准分支手动运行。之后推送到 `main` 且变更后台站点、后台源码、独立构建配置或根包清单时会自动部署。仅修改共享组件或公开目录时可手动刷新。该流程只上传 `dist-admin`。
4. 在 Workers & Pages 中打开该项目，选择 **Custom domains → Set up a custom domain**，添加 `admin.navopath.com`。按提示确认 DNS 记录并等待证书生效。外部 DNS 需按页面提示将 `admin` 的 CNAME 指向项目实际的 Pages 域名。参考 [自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)。
5. 可选加固。在 Zero Trust 的 Access 应用中添加[自托管应用](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)，绑定管理域名并仅允许指定身份组。检查默认 Pages 域名和预览地址的访问策略。保留 Supabase 登录和云端角色校验。

## 5. 验收与回退

- [ ] 检查域名、HTTPS、禁止索引与禁止嵌入响应头。直接刷新用户页，应保留分区。未登录或普通账号无法读取管理数据。
- [ ] 用审核员验证只读限制，再用管理员给测试账号设置临时额度，核对 Navo AI 显示、恢复默认并查看审计记录。调试令牌仅临时输入，避免将其写入截图、日志或工单。
- [ ] 如需回退，在 Pages 的部署历史恢复上一个可用生产版本。若云端不兼容，重新部署与现有数据库兼容的函数版本。保留审计记录，数据库变更单独评估。

## 资源监控

概览统计 MCP 与连接器通过身份校验后的请求。重复拒绝可能由 Worker 本地直接返回。计数与供应商账单口径不同。默认每分钟全局 1000 次、单账号 120 次。达到 70% 记录预警，85% 暂停定时同步，95% 限制高频 MCP，98% 暂停受控请求。暂停连接和断开连接仍可使用。

在 navopath-mcp 的 Cloudflare Secrets 配置 RESEND_API_KEY 和 RESEND_FROM，使用已验证的发件地址。定时任务只为严重事件发信，收件人为 navopath_admin_users 中邮箱已验证的 owner 和 admin。同一小时同一对象只发一封。发送失败后保留重试资格 24 小时。后台保留 30 天的告警，分钟汇总保留 8 天。
