import { featureHref, principleHref, siteHref } from "./productSite";
import type { Language } from "./types";

const repo = "https://github.com/shawn89890916/NavoPath-planner";
const themeKeys = ["liquid-glass", "retro-98", "neumorphic"] as const;
const themeNames = ["Liquid Glass", "Retro 98", "Neumorphic"];
const content = {
  zh: {
    heading: "从项目树到今天的时间轴",
    introduction: "先理清要做什么，再给它留出时间。项目、待办与时间轴同屏联动，不用在几个软件间来回切换。",
    features: [
      ["项目归属", "把任务拖进时间轴，只是为它分配时段，它依然留在原本的项目树里。切回项目视图时，上下级关系和整体进度一目了然。", "查看项目组织方式"],
      ["JEV 快速估时", "新建任务时，JEV 会参考你的历史记录，给出建议耗时和归属项目。所有建议均可随时修改，最终排程完全由你决定。", "了解 JEV 估时原理"],
      ["Windows 侧边停靠", "把 NavoPath 贴靠在屏幕左侧或右侧。写代码、查资料时不用切走当前窗口，抬眼就能看清下一步安排。", "了解桌面端特性"],
      ["MCP 接口", "开启云端同步并授权后，支持 MCP 的 AI 客户端可在限定权限内读取或更新你的项目与日程。当前网页试玩仅在本地运行，不触碰任何真实数据。", "查看接入文档"],
      ["按需扩展插件", "默认保持轻量，顶栏直接内置番茄钟与倒计时。需要导入课表、看板视图或快速收集时，再去插件市场按需开启。", "浏览插件市场"],
      ["开源透明", "核心代码、发版记录与问题讨论全部公开在 GitHub。你可以查阅实现细节、自行部署运行，或直接提交改进建议。", "前往 GitHub 查看"],
    ],
    themes: "换一套界面，按你的习惯看计划",
    themeIntro: "在「设置 → 外观」中按需下载主题，切换视觉风格时，所有任务数据与时间轴布局保持原样。",
    themeDescriptions: ["通透轻盈的视觉层次，仅在交互时浮现细腻的玻璃质感。", "经典银灰面板、深蓝标题栏与利落直角控件，致敬实用主义桌面时代。", "用柔和光影区分凸起按键与凹陷槽位，观感温润耐看。"],
  },
  en: {
    heading: "From project tree to today's timeline",
    introduction: "Clarify what matters, then block time for it. Your projects, tasks, and timeline live in one workspace.",
    features: [
      ["Project Hierarchy", "Dragging a task onto the timeline books time for it while keeping it inside its project tree. Switch back anytime to see how it fits the bigger picture.", "Explore project planning"],
      ["JEV Time Estimates", "When you add a task, JEV suggests a duration and project based on your history. Every suggestion stays editable, and nothing gets scheduled without your approval.", "See how JEV estimates time"],
      ["Windows Dock", "Dock NavoPath to either edge of your screen. Keep your tasks and timeline in view while writing, coding, or researching in another app.", "Explore desktop workspace"],
      ["MCP Integration", "With cloud sign-in and permission, MCP clients can read or update your projects, tasks, and schedule. This live demo runs locally and never touches your data.", "Read the connection guide"],
      ["Modular Plugins", "Start clean with Pomodoro and Countdown built into the toolbar. Add class timetables, Kanban boards, or quick capture from the plugin market whenever you need them.", "Browse plugin market"],
      ["Open Source", "The core codebase, release notes, and issue tracker live on GitHub. Inspect how it works, run it yourself, or contribute a change.", "View on GitHub"],
    ],
    themes: "Pick a look that fits your desk",
    themeIntro: "Download themes anytime in Settings → Appearance. Switching styles leaves your tasks and timeline untouched.",
    themeDescriptions: ["Translucent layers with subtle glass feedback only when you interact.", "Silver-grey panels, navy title bars, and crisp square controls.", "Soft light and shadow separate raised controls from recessed surfaces."],
  },
} as const;

export default function BetaFeatureOverview({ lang }: { lang: Language }) {
  const copy = content[lang];
  const links = [
    principleHref("views", lang),
    principleHref("jev", lang),
    featureHref("workspace", lang),
    `${repo}/blob/desktop-beta/docs/mcp-configuration.md`,
    "#plugins",
    repo,
  ];
  return <>
    <section className="beta-overview" id="features" aria-labelledby="beta-overview-title">
      <header className="beta-section-heading">
        <h2 id="beta-overview-title">{copy.heading}</h2>
        <p>{copy.introduction}</p>
      </header>
      <div className="beta-feature-grid">
        {copy.features.map(([title, description, link], index) => <article className="beta-feature-card" key={title}>
          <h3>{title}</h3>
          <p>{description}</p>
          <a href={links[index]}>{link}<span aria-hidden="true"> ↗</span></a>
        </article>)}
      </div>
    </section>
    <section className="beta-themes" id="themes" aria-labelledby="beta-themes-title">
      <header className="beta-section-heading">
        <h2 id="beta-themes-title">{copy.themes}</h2>
        <p>{copy.themeIntro}</p>
      </header>
      <div className="beta-theme-grid">
        {themeKeys.map((theme, index) => <article className="beta-theme-card" key={theme}>
          <img
            src={siteHref(`/beta-theme-previews/${theme === "neumorphic" ? `neumorphic-workspace-${lang}` : theme}.webp`)}
            alt={theme === "neumorphic"
              ? (lang === "zh" ? "应用新拟态主题后的实际 NavoPath 工作区，左侧为任务、右侧为时间轴" : "The real NavoPath workspace with Neumorphic applied: tasks on the left and timeline on the right")
              : (lang === "zh" ? `${themeNames[index]} 主题预览` : `${themeNames[index]} theme preview`)}
            loading="lazy" decoding="async"
          />
          <h3>{themeNames[index]}</h3>
          <p>{copy.themeDescriptions[index]}</p>
        </article>)}
      </div>
    </section>
  </>;
}
