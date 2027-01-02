import { createElement as h } from "react";
import * as UI from "../components/UiIcons";
import { UiIcon, type UiIconName } from "../components/UiIconRegistry";
import {
  WorkspaceIcon,
  workspaceIconLabel,
  WORKSPACE_ICON_KEYS,
} from "../workspaceIcons";
import { Mark } from "../components/ConnectionCatalog";
import { weatherGlyphs } from "../extensions/weatherGlyphs";
import { NavoSvgIcon } from "../icons/NavoSvgIcon";
import { useIconOverride } from "../icons/iconPackStore";
import type {
  NavoIconId,
  NavoUiIconId,
  NavoConnectionIconId,
} from "../icons/registry";
import logo from "../../assets/brand/v1.0/navopath-icon-transparent.svg?raw";
import wordmark from "../../assets/brand/v1.0/navopath-wordmark-transparent.svg?raw";

export const masters = {
  "brand.navopath-mark": logo,
  "brand.navopath-wordmark": wordmark,
};
export const brandSrc = (id: keyof typeof masters) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(masters[id]);
const ui = {
  "ui.bell": ["通知", "UiBellIcon"],
  "ui.close": ["关闭", "UiCloseIcon"],
  "ui.copy": ["复制", "UiCopyIcon"],
  "ui.pencil": ["编辑", "UiPencilIcon"],
  "ui.expand": ["展开", "UiExpandIcon"],
  "ui.plus": ["添加", "UiPlusIcon"],
  "ui.chevron-up": ["向上", "UiChevronUpIcon"],
  "ui.chevron-down": ["向下", "UiChevronDownIcon"],
  "ui.chevron-left": ["向左", "UiChevronLeftIcon"],
  "ui.chevron-right": ["向右", "UiChevronRightIcon"],
  "ui.search": ["搜索", "UiSearchIcon"],
  "ui.settings": ["设置", "UiSettingsIcon"],
  "ui.trash": ["删除", "UiTrashIcon"],
  "ui.more": ["更多", "UiMoreIcon"],
  "ui.sparkles": ["智能助手", "UiSparklesIcon"],
  "ui.metrics": ["统计", "UiMetricsIcon"],
  "ui.kanban": ["看板", "UiKanbanIcon"],
  "ui.matrix": ["矩阵", "UiMatrixIcon"],
  "ui.list": ["列表", "UiListIcon"],
  "ui.list-checks": ["检查清单", "UiListChecksIcon"],
  "ui.history": ["历史", "UiHistoryIcon"],
  "ui.panel-left-close": ["收起左栏", "UiPanelLeftCloseIcon"],
  "ui.panel-left-open": ["展开左栏", "UiPanelLeftOpenIcon"],
  "ui.panel-right-close": ["收起右栏", "UiPanelRightCloseIcon"],
  "ui.panel-right-open": ["展开右栏", "UiPanelRightOpenIcon"],
  "ui.refresh": ["刷新", "UiRefreshIcon"],
  "ui.zap": ["闪电", "UiZapIcon"],
  "ui.calendar-days": ["日历", "UiCalendarDaysIcon"],
  "ui.cloud-sun": ["多云", "UiCloudSunIcon"],
  "ui.layout-template": ["布局模板", "UiLayoutTemplateIcon"],
  "ui.list-tree": ["树形列表", "UiListTreeIcon"],
  "ui.puzzle": ["插件", "UiPuzzleIcon"],
  "ui.home": ["主页", "UiHomeIcon"],
  "ui.briefcase": ["公文包", "UiBriefcaseIcon"],
  "ui.leaf": ["叶子", "UiLeafIcon"],
  "ui.laptop": ["笔记本电脑", "UiLaptopIcon"],
  "ui.log-out": ["退出登录", "UiLogOutIcon"],
  "ui.user-plus": ["添加用户", "UiUserPlusIcon"],
  "ui.check": ["勾选", "UiCheckIcon"],
  "ui.chat": ["对话", "UiChatIcon"],
  "ui.info": ["信息", "UiInfoIcon"],
  "ui.eye": ["可见", "UiEyeIcon"],
  "ui.calendar-check": ["日历完成", "UiCalendarCheckIcon"],
  "ui.calendar-clock": ["日程时间", "UiCalendarClockIcon"],
  "ui.timer": ["计时器", "UiTimerIcon"],
  "ui.filter": ["筛选", "UiFilterIcon"],
  "ui.flag": ["旗标", "UiFlagIcon"],
  "ui.folder-input": ["移入文件夹", "UiFolderInputIcon"],
  "ui.return": ["返回", "UiReturnIcon"],
  "ui.arrow-right": ["右箭头", "UiArrowRightIcon"],
  "ui.arrow-up": ["上箭头", "UiArrowUpIcon"],
  "ui.square-pen": ["撰写", "UiSquarePenIcon"],
  "ui.key": ["密钥", "UiKeyIcon"],
  "ui.cursor": ["光标", "UiCursorIcon"],
  "ui.download": ["下载", "UiDownloadIcon"],
  "ui.pointing-hand": ["指向", "UiPointingHandIcon"],
  "ui.dock-sidebar": ["侧边栏", "UiDockSidebarIcon"],
  "ui.dock-left": ["左停靠", "UiDockLeftIcon"],
  "ui.dock-right": ["右停靠", "UiDockRightIcon"],
  "ui.palette": ["调色板", "UiPaletteIcon"],
  "ui.workflow": ["工作流", "UiWorkflowIcon"],
  "ui.circle-user-round": ["账户", "UiCircleUserRoundIcon"],
  "ui.cable": ["连接", "UiCableIcon"],
  "ui.app-window": ["应用窗口", "UiAppWindowIcon"],
  "ui.languages": ["语言", "UiLanguagesIcon"],
  "ui.sun-moon": ["明暗模式", "UiSunMoonIcon"],
  "ui.swatch-book": ["色卡", "UiSwatchBookIcon"],
  "ui.sun": ["太阳", "UiSunIcon"],
  "ui.moon": ["月亮", "UiMoonIcon"],
  "ui.monitor": ["显示器", "UiMonitorIcon"],
  "ui.play": ["播放", "UiPlayIcon"],
  "ui.pause": ["暂停", "UiPauseIcon"],
  "ui.clock": ["时钟", "UiClockIcon"],
  "ui.hourglass": ["沙漏", "UiHourglassIcon"],
  "ui.calendar-x": ["取消日程", "UiCalendarXIcon"],
  "ui.calendar-plus": ["添加日程", "UiCalendarPlusIcon"],
  "ui.repeat": ["重复", "UiRepeatIcon"],
  "ui.skip-forward": ["跳过", "UiSkipForwardIcon"],
  "ui.rotate-ccw": ["撤销", "UiRotateCcwIcon"],
  "ui.archive": ["归档", "UiArchiveIcon"],
  "ui.folder": ["文件夹", "UiFolderIcon"],
  "ui.folder-plus": ["新建文件夹", "UiFolderPlusIcon"],
  "ui.arrow-right-left": ["交换", "UiArrowRightLeftIcon"],
  "ui.locate": ["定位", "UiLocateIcon"],
  "ui.chevrons-up-down": ["展开全部", "UiChevronsUpDownIcon"],
  "ui.chevrons-down-up": ["收起全部", "UiChevronsDownUpIcon"],
  "ui.circle-x": ["圆形关闭", "UiCircleXIcon"],
  "ui.square-check": ["方形勾选", "UiSquareCheckIcon"],
  "ui.pin": ["置顶", "UiPinIcon"],
  "ui.pin-off": ["取消置顶", "UiPinOffIcon"],
  "ui.file-text": ["文档", "UiFileTextIcon"],
  "ui.book-open": ["阅读", "UiBookOpenIcon"],
  "ui.camera": ["相机", "UiCameraIcon"],
  "ui.image": ["图片", "UiImageIcon"],
  "ui.paperclip": ["附件", "UiPaperclipIcon"],
  "ui.link": ["链接", "UiLinkIcon"],
  "ui.trending-up": ["上升趋势", "UiTrendingUpIcon"],
  "ui.table": ["表格", "UiTableIcon"],
  "ui.layout-grid": ["网格", "UiLayoutGridIcon"],
  "ui.target": ["目标", "UiTargetIcon"],
  "ui.cherry": ["樱桃", "UiIcon"],
  "ui.reset": ["重置", "UiIcon"],
  "ui.sprout": ["发芽", "UiIcon"],
  "ui.grip-vertical": ["拖动手柄", "UiGripVerticalIcon"],
  "ui.code": ["代码", "UiCodeIcon"],
  "ui.sliders": ["调节", "UiSlidersIcon"],
  "ui.mic": ["麦克风", "UiMicIcon"],
  "ui.external-link": ["外部跳转", "UiExternalLinkIcon"],
} as const satisfies Record<
  NavoUiIconId,
  readonly [string, keyof typeof UI | "UiIcon"]
>;
const connections = {
  "connection.notion-calendar": "Notion Calendar",
  "connection.apple-calendar": "Apple Calendar",
  "connection.todoist": "Todoist",
  "connection.n8n": "n8n",
  "connection.make": "Make",
  "connection.obsidian": "Obsidian",
  "connection.mcp": "MCP",
  "connection.github": "GitHub",
  "connection.linear": "Linear",
  "connection.notion": "Notion",
  "connection.google-calendar": "Google Calendar",
  "connection.ticktick": "TickTick",
} satisfies Record<NavoConnectionIconId, string>;
const weather = {
  sun: "晴天",
  cloud: "多云",
  fog: "雾",
  rain: "雨",
  snow: "雪",
  storm: "雷暴",
  unknown: "未知天气",
};
function Weather({ name, size }: { name: keyof typeof weather; size: number }) {
  const iconId = "weather." + name;
  const primitives = useIconOverride(iconId);
  return h(NavoSvgIcon, {
    iconId,
    size,
    primitives,
    path: primitives ? undefined : weatherGlyphs[name],
  });
}
const aliases: Partial<Record<NavoIconId, string>> = {
  "ui.settings": "偏好 齿轮 preferences gear",
  "ui.search": "查找 find magnify",
  "ui.plus": "新建 加号 add create",
  "ui.bell": "提醒 消息 notification",
  "ui.trash": "垃圾桶 delete remove",
  "ui.pencil": "修改 edit",
  "ui.puzzle": "扩展 extension plugin",
  "ui.sparkles": "AI assistant",
  "ui.check": "完成 done",
  "ui.external-link": "跳转 外部链接 open external jump",
  "connection.apple-calendar": "苹果日历",
  "connection.google-calendar": "谷歌日历",
  "connection.ticktick": "滴答清单",
};
function meta(
  id: NavoIconId,
  zh: string,
  en: string,
  component: string,
  jsx: string,
  render: (size: number) => React.ReactElement,
) {
  const category = id.split(".")[0];
  return {
    id,
    zh,
    en,
    category,
    component,
    jsx,
    render,
    keywords: [
      id,
      zh,
      en,
      component,
      aliases[id],
      (
        {
          brand: "品牌",
          connection: "连接 品牌",
          weather: "天气",
          workspace: "工作空间",
          ui: "界面",
        } as Record<string, string>
      )[category],
    ]
      .join(" ")
      .toLowerCase(),
  };
}
function keys<T extends object>(o: T) {
  return Object.keys(o) as (keyof T)[];
}
export const iconCatalogMeta = [
  ...keys(ui).map((id) => {
    const [zh, component] = ui[id],
      name = id.slice(3) as UiIconName;
    const en = name.replaceAll("-", " ");
    if (component === "UiIcon")
      return meta(
        id,
        zh,
        en,
        component,
        '<UiIcon name="' + name + '" size={24} />',
        (size) => h(UiIcon, { name, size }),
      );
    return meta(
      id,
      zh,
      en,
      component,
      "<" + component + " size={24} />",
      (size) => h(UI[component], { size }),
    );
  }),
  ...WORKSPACE_ICON_KEYS.map((icon) =>
    meta(
      `workspace.${icon}`,
      workspaceIconLabel(icon, "zh"),
      workspaceIconLabel(icon, "en"),
      "WorkspaceIcon",
      `<WorkspaceIcon icon="${icon}" size={24} />`,
      (size) => h(WorkspaceIcon, { icon, size }),
    ),
  ),
  ...keys(weather).map((name) =>
    meta(
      `weather.${name}`,
      weather[name],
      name,
      "NavoSvgIcon",
      `<NavoSvgIcon iconId="weather.${name}" path={weatherGlyphs.${name}} size={24} />`,
      (size) => h(Weather, { name, size }),
    ),
  ),
  ...keys(connections).map((id) =>
    meta(
      id,
      connections[id] + " 连接",
      connections[id],
      "Mark",
      `<Mark id="${id.slice(11)}">{null}</Mark>`,
      () => h(Mark, { id: id.slice(11), children: null }),
    ),
  ),
  ...keys(masters).map((id) => {
    const mark = id.endsWith("-mark");
    return meta(
      id,
      mark ? "独立标志" : "英文组合字标",
      mark ? "NavoPath mark" : "NavoPath wordmark",
      "img",
      `<img src="navopath-${mark ? "icon" : "wordmark"}-transparent.svg" alt="NavoPath" />`,
      (size) =>
        h("img", {
          src: brandSrc(id),
          alt: "NavoPath",
          height: size,
          "data-navo-icon": id,
        }),
    );
  }),
];
export type IconMeta = (typeof iconCatalogMeta)[number];
