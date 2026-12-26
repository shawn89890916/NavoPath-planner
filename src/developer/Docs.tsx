import PluginGuidePage from "../PluginGuidePage";
import { useContext } from "react";
import { LanguageContext, Copy, useText } from "./shared";
const plugin = JSON.stringify(
  {
    manifest: {
      kind: "plugin",
      apiVersion: 1,
      id: "hello",
      name: "Hello",
      description: "Greeting",
      author: "You",
      version: "1.0.0",
      minAppVersion: "2.2.3-beta.32",
      platforms: ["desktop", "web", "mobile"],
      main: "main.js",
    },
    files: {
      "main.js": {
        encoding: "utf8",
        data: 'export default {onload(ctx){ctx.ui.toast("Hello")}}',
      },
    },
  },
  null,
  2,
);
const chapters = [
  [
    "api",
    "插件 API v1 与包契约",
    "Plugin API v1 & packages",
    "将 manifest 与 files 保存为 UTF-8 的 .navopackage.json。入口 main.js 导出 onload(ctx)，返回清理函数以释放计时器与监听器。通过 ctx.ui.registerPage 注册工作区页面，ctx.commands.register 注册命令。ctx.storage 用于同步配置，ctx.localStorage 用于设备偏好。文本文件使用 utf8，二进制使用 base64。只安装可信来源的代码。",
    "Save manifest and files as UTF-8 .navopackage.json. Export onload(ctx) from main.js and return a cleanup function for timers and listeners. Register pages with ctx.ui.registerPage and actions with ctx.commands.register. Use ctx.storage for synced configuration and ctx.localStorage for device preferences. Encode text as utf8 and binary as base64. Only install trusted code.",
    plugin,
  ],
  [
    "v2",
    "API v2 权限与预览",
    "API v2 permissions & preview",
    "使用独立的官方预览目录与唯一权限列表。仅在本地未登录预览工作区使用 ?plugin-runtime-v2=1，不支持直接导入第三方包。任务读取默认排除已完成项。不可声明 desktop、全局样式、MCP 或声明式设置。下方为声明片段。",
    "Use the separate official preview catalog and unique permissions in a signed-out local preview workspace with ?plugin-runtime-v2=1. Direct third-party imports are unavailable. Task reads exclude completed tasks by default. Omit desktop entries, global styles, MCP and declarative settings. Manifest fragment:",
    '{"apiVersion": 2, "permissions": ["tasks.read", "ui.workspace", "ui.toast"]}',
  ],
  [
    "themes",
    "主题与图标包",
    "Themes & icon packs",
    "主题仅含 CSS 与静态资源。manifest.icons.style 的描边范围为 1–2.6，端点支持 round、square、butt。overrides 将语义 ID 指向包内 24×24 单色 SVG，最多 120 项。Brand V1.0 的 brand.* 禁止覆盖。",
    "Themes contain CSS and static resources only. Set stroke width from 1 to 2.6 and linecap to round, square or butt. Map up to 120 semantic IDs to 24×24 monochrome SVG files. Brand V1.0 protects all brand.* IDs.",
    '{"icons":{"style":{"strokeWidth":1.8,"linecap":"round","brandMarks":"monochrome"},"overrides":{"ui.settings":"icons/settings.svg"}}}',
  ],
  [
    "selectors",
    "稳定选择器与自定义 CSS",
    "Stable selectors & Custom CSS",
    "用 data-navo-region、data-navo-toolbar-item、data-task-pane-side 和 data-navo-icon 定位。客户端导入 CSS 默认停用，拦截非 HTTPS 导入。可能锁定界面的规则需在 10 秒内确认，否则自动回滚。紧急停用用 Ctrl+Alt+Shift+C，macOS 用 Cmd+Option+Shift+C。工作台直接暂停高危预览。",
    "Target regions, toolbar items, pane side and semantic icon IDs. Imported snippets start disabled. The client blocks non-HTTPS imports and rolls back risky changes after 10 seconds unless confirmed. Disable all with Ctrl+Alt+Shift+C or Cmd+Option+Shift+C on macOS. Studio pauses risky previews.",
    '[data-task-pane-side="right"] [data-navo-region="task-pane"] { color: var(--text-main); }\n[data-navo-toolbar-item="builtin:settings"] [data-navo-icon="ui.settings"] { color: var(--accent-active); }',
  ],
];
export function Docs() {
  const lang = useContext(LanguageContext),
    t = useText();
  return (
    <div className="dv-docs">
      <h1>{t("开发者文档", "Developer docs")}</h1>
      <nav className="dv-line">
        {chapters.map(([id, zh, en]) => (
          <a href={"#" + id} key={id}>
            {t(zh, en)}
          </a>
        ))}
        <a href="#mcp">MCP</a>
        <a href="https://github.com/shawn89890916/NavoPath-planner/blob/desktop-beta/docs/plugin-development.md">
          {t("完整 SDK 参考", "Full SDK reference")} ↗
        </a>
      </nav>
      {chapters.map(([id, zh, en, cn, english, code]) => (
        <section key={id} id={id}>
          <h2>{t(zh, en)}</h2>
          <p>{t(cn, english)}</p>
          <details>
            <summary>{t("查看示例", "Example")}</summary>
            <Copy value={code} label={t("复制代码", "Copy code")} />
            <pre>{code}</pre>
          </details>
        </section>
      ))}
      <PluginGuidePage key={lang} embedded={lang} />
    </div>
  );
}
