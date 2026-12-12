import { featureHref, principleHref, siteHref } from "./productSite";
import type { Language } from "./types";

const repo = "https://github.com/shawn89890916/NavoPath-planner";
const themeKeys = ["liquid-glass", "retro-98", "neumorphic"] as const;
const themeNames = ["Liquid Glass", "Retro 98", "Neumorphic"];
const content = {
  zh: {
    heading: "从项目到今天的时间轴",
    introduction: "先理清要做什么，再决定今天给它多少时间。不必在项目管理、日历和计时器之间来回切。",
    features: [
      ["项目归属", "任务和子任务留在各自的项目树里。把一项任务拖到时间轴，只是给它安排时间；回到项目中，仍能看到它和其他任务的关系。", "看看项目如何组织"],
      ["JEV 快速估时", "新建任务时，JEV 可以建议大概需要多久、应该归到哪个项目。建议可以改，不会擅自替你把任务排进日历。", "了解 JEV 如何估时"],
      ["Windows Dock", "把 NavoPath 停靠在屏幕左边或右边。写文档、查资料时，不必切换整个窗口，也能顺手看任务和时间轴。", "了解桌面工作区"],
      ["MCP 接口", "授权后，支持 MCP 的客户端可以查看项目、任务和日程，也能在权限范围内修改数据。需要登录并连接云端，当前试玩不会读写你的数据。", "查看连接文档"],
      ["插件按需添加", "从试玩顶栏就能打开番茄钟和倒计时。需要导入课表、快速收集或使用更多工具时，再到插件市场添加。", "逛插件市场"],
      ["公开源码", "核心项目的代码、版本记录和问题讨论都在 GitHub。可以查看功能怎么实现、自己运行，或提交建议和改动。", "在 GitHub 查看"],
    ],
    themes: "换一种方式看你的计划",
    themeIntro: "主题可在「设置 → 外观」里按需下载。换的是界面，不是任务和时间轴。",
    themeDescriptions: ["通透层次，操作时才出现玻璃反馈。", "银灰面板、深蓝标题和直角控件。", "用柔和阴影区分凸起控件和凹槽。"],
  },
  en: {
    heading: "From projects to today’s timeline",
    introduction: "Decide what needs doing, then give it time. Your tasks, calendar and timers stay in one workspace.",
    features: [
      ["Project relationships", "Tasks and subtasks stay in their project tree. Dragging a task onto the timeline gives it a time slot without changing where it belongs.", "Explore project planning"],
      ["Quick estimates with JEV", "JEV can suggest a duration and project when you create a task. You can edit those suggestions; it does not schedule the task for you.", "See how JEV estimates time"],
      ["Windows Dock", "Dock NavoPath to the left or right of your screen. Keep tasks and the timeline in reach while writing or researching in another app.", "Explore the desktop workspace"],
      ["MCP interface", "Authorized MCP clients can read projects, tasks and schedules, and make changes within their permissions. It requires cloud sign-in; the demo never touches your data.", "Read the connection guide"],
      ["Add plugins as needed", "Open Pomodoro or Countdown from the demo toolbar. Browse the plugin market to add class timetables, quick capture and more.", "Browse the plugin market"],
      ["Public source code", "Find the source, releases and issues on GitHub. See how features work, run the app yourself, or contribute a change.", "View on GitHub"],
    ],
    themes: "A different look for the same plan",
    themeIntro: "Download themes in Settings → Appearance. Your tasks and timeline stay the same.",
    themeDescriptions: ["Clear layers with glass feedback on interaction.", "Silver-grey panels, navy title bars and square controls.", "Soft shadows separate raised controls from recessed surfaces."],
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
