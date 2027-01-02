import type { LucideProps } from "lucide-react";
import { useIconOverride } from "../icons/iconPackStore";
import { NavoSvgIcon } from "../icons/NavoSvgIcon";
import type { NavoUiIconId } from "../icons/registry";
import type { SanitizedSvgPrimitive } from "../icons/svgSanitize";

export const UiBellIcon = createPathIcon("M10.268 21a2 2 0 0 0 3.464 0M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326", "ui.bell");
export const UiCloseIcon = createPathIcon("M18 6 6 18M6 6l12 12", "ui.close");
export const UiCopyIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "8", y: "8", width: "14", height: "14", rx: "2", ry: "2" } }, { tag: "path", attrs: { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" } }], "ui.copy");
export const UiPencilIcon = createPathIcon("M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4", "ui.pencil");
export const UiExpandIcon = createPathIcon("M11 19H5v-6M13 5h6v6M19 5 5 19", "ui.expand");
export const UiPlusIcon = createPathIcon("M5 12h14M12 5v14", "ui.plus");
export const UiChevronUpIcon = createPathIcon("m18 15-6-6-6 6", "ui.chevron-up");
export const UiChevronDownIcon = createPathIcon("m6 9 6 6 6-6", "ui.chevron-down");
export const UiChevronLeftIcon = createPathIcon("m15 18-6-6 6-6", "ui.chevron-left");
export const UiChevronRightIcon = createPathIcon("m9 18 6-6-6-6", "ui.chevron-right");
export const UiSearchIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "m21 21-4.34-4.34" } }, { tag: "circle", attrs: { cx: "11", cy: "11", r: "8" } }], "ui.search");
export const UiSettingsIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" } }, { tag: "circle", attrs: { cx: "12", cy: "12", r: "3" } }], "ui.settings");
export const UiTrashIcon = createPathIcon("M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", "ui.trash");
export const UiMoreIcon = createPrimitiveIcon([{ tag: "circle", attrs: { cx: "12", cy: "12", r: "1" } }, { tag: "circle", attrs: { cx: "19", cy: "12", r: "1" } }, { tag: "circle", attrs: { cx: "5", cy: "12", r: "1" } }], "ui.more");
export const UiSparklesIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4" } }, { tag: "circle", attrs: { cx: "4", cy: "20", r: "2" } }], "ui.sparkles");
export const UiMetricsIcon = createPathIcon("M5 21v-6M12 21V3M19 21V9", "ui.metrics");
export const UiKanbanIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "2" } }, { tag: "path", attrs: { d: "M9 3v18M15 3v18" } }], "ui.kanban");
export const UiMatrixIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "2" } }, { tag: "path", attrs: { d: "M12 3v18M3 12h18" } }], "ui.matrix");
export const UiListIcon = createPathIcon("M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13", "ui.list");
export const UiListChecksIcon = createPathIcon("M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4", "ui.list-checks");
export const UiHistoryIcon = createPathIcon("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2", "ui.history");
export const UiPanelLeftCloseIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "2" } }, { tag: "path", attrs: { d: "M9 3v18M16 15l-3-3 3-3" } }], "ui.panel-left-close");
export const UiPanelLeftOpenIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "2" } }, { tag: "path", attrs: { d: "M9 3v18M14 9l3 3-3 3" } }], "ui.panel-left-open");
export const UiRefreshIcon = createPathIcon("M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5", "ui.refresh");
export const UiZapIcon = createPathIcon("M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z", "ui.zap");
export const UiCalendarDaysIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", rx: "2" } }, { tag: "path", attrs: { d: "M8 2v3M16 2v3M3 9h18M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01" } }], "ui.calendar-days");
export const UiCloudSunIcon = createPathIcon("M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z", "ui.cloud-sun");
export const UiLayoutTemplateIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "7", rx: "1" } }, { tag: "rect", attrs: { x: "3", y: "14", width: "9", height: "7", rx: "1" } }, { tag: "rect", attrs: { x: "16", y: "14", width: "5", height: "7", rx: "1" } }], "ui.layout-template");
export const UiListTreeIcon = createPathIcon("M8 5h13M13 12h8M13 19h8M3 10a2 2 0 0 0 2 2h3M3 5v12a2 2 0 0 0 2 2h3", "ui.list-tree");
export const UiPuzzleIcon = createPathIcon("M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z", "ui.puzzle");
export const UiHomeIcon = createPathIcon("M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "ui.home");
export const UiBriefcaseIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" } }, { tag: "rect", attrs: { x: "2", y: "6", width: "20", height: "14", rx: "2" } }], "ui.briefcase");
export const UiLeafIcon = createPathIcon("M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13", "ui.leaf");
export const UiLaptopIcon = createPathIcon("M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2zM20.054 15.987H3.946", "ui.laptop");
export const UiLogOutIcon = createPathIcon("m16 17 5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "ui.log-out");
export const UiUserPlusIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M19 8v6M22 11h-6" } }, { tag: "circle", attrs: { cx: "9", cy: "7", r: "4" } }], "ui.user-plus");

function createPathIcon(path: string, iconId: NavoUiIconId) {
  return function PathIcon({ size = 16, strokeWidth, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
    const override = useIconOverride(iconId);
    return <NavoSvgIcon iconId={iconId} size={size} strokeWidth={strokeWidth} primitives={override} path={override ? undefined : path} {...props} />;
  };
}

function createPrimitiveIcon(defaultPrimitives: readonly SanitizedSvgPrimitive[], iconId: NavoUiIconId, defaultSize = 16) {
  return function PrimitiveIcon({ size = defaultSize, strokeWidth, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
    const override = useIconOverride(iconId);
    return <NavoSvgIcon iconId={iconId} size={size} strokeWidth={strokeWidth} primitives={override ?? defaultPrimitives} {...props} />;
  };
}

// Stage 2 base icons registered here so themes can override them immediately.
export const UiPanelRightCloseIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 3v18M8 9l3 3-3 3", "ui.panel-right-close");
export const UiPanelRightOpenIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 3v18M10 15l-3-3 3-3", "ui.panel-right-open");
export const UiGripVerticalIcon = createPathIcon("M9 4a1 1 0 1 0 0 2 1 1 0 1 0 0-2ZM9 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2ZM9 18a1 1 0 1 0 0 2 1 1 0 1 0 0-2ZM15 4a1 1 0 1 0 0 2 1 1 0 1 0 0-2ZM15 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2ZM15 18a1 1 0 1 0 0 2 1 1 0 1 0 0-2Z", "ui.grip-vertical");
export const UiCodeIcon = createPathIcon("m16 18 6-6-6-6M8 6l-6 6 6 6", "ui.code");
export const UiSlidersIcon = createPathIcon("M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4", "ui.sliders");
export const UiMicIcon = createPrimitiveIcon([
  { tag: "rect", attrs: { x: "9", y: "2", width: "6", height: "12", rx: "3" } },
  { tag: "path", attrs: { d: "M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" } },
], "ui.mic");

// Keep the stroke's bounds centered at (12, 12) in the 24-unit viewBox.
export const UiCheckIcon = createPathIcon("M4 12.4 9.6 18 20 6", "ui.check");
export const UiChatIcon = createPathIcon("M18.3 17.1c-1.9.6-3.5-.3-5.6-.3-2.2 0-4.1.9-5.8.2-1.1-.4-2.8.2-3.8-.1-1.4-.3-1.4-1.3-.3-2.1l1.5-1c.2-4.1 3.4-7.2 7.4-7.3 4.1-.1 7.5 3.1 7.4 7.3.1.3 1.5.4 2.3 1.3.7.8.5 1.4-.2 1.8M9.7 11.2v1.4m4-1.4v1.4", "ui.chat");
export const UiInfoIcon = createPathIcon("M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 16v-4m0-4h.01", "ui.info");
export const UiExternalLinkIcon = createPathIcon("M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", "ui.external-link");
export const UiEyeIcon = createPathIcon("M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z", "ui.eye");
export const UiCalendarCheckIcon = createPathIcon("M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 10 2 2 5-5", "ui.calendar-check");
export const UiCalendarClockIcon = createPathIcon("M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v4M4 9v11h7m5-7v4l2 1m3-1a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z", "ui.calendar-clock");
export const UiTimerIcon = createPathIcon("M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 9v4l2.5 1.5M9 2h6M12 2v3", "ui.timer");
export const UiFilterIcon = createPathIcon("M4 6h16M7 12h10m-7 6h4", "ui.filter");
export const UiFlagIcon = createPathIcon("M5 21V4m0 0h11l-2 4 2 4H5", "ui.flag");
export const UiFolderInputIcon = createPathIcon("M3 7h7l2 2h9v10H3V7Zm7 7h6m-2-2 2 2-2 2", "ui.folder-input");
export const UiReturnIcon = createPathIcon("m8 7-4 4 4 4m-4-4h10a6 6 0 0 1 6 6", "ui.return");
export const UiArrowRightIcon = createPathIcon("M5 12h14M12 5l7 7-7 7", "ui.arrow-right");
export const UiArrowUpIcon = createPathIcon("M12 19V5M7 10l5-5 5 5", "ui.arrow-up");
export const UiSquarePenIcon = createPathIcon("M12 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7M16.5 3.5l4 4L12 16l-4.5 1 1-4.5Z", "ui.square-pen");
export const UiKeyIcon = createPathIcon("M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4", "ui.key");
export const UiCursorIcon = createPathIcon("M4 3v17l4-4 4 7 4-2-4-7h6L4 3Z", "ui.cursor");
export const UiDownloadIcon = createPathIcon("M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2", "ui.download");
export const UiPointingHandIcon = createPathIcon("M9 14V4a2 2 0 0 1 4 0v7m0-1a2 2 0 0 1 4 0v2m0-1a2 2 0 0 1 4 0v6a5 5 0 0 1-5 5h-4a5 5 0 0 1-4-2l-4-5a2 2 0 0 1 3-2l3 3", "ui.pointing-hand");

export const UiDockSidebarIcon = createPrimitiveIcon([
  { tag: "path", attrs: { d: "M5 4h14M5 20h14M12 7v10" } },
  { tag: "path", attrs: { d: "m9 10 3-3 3 3M9 14l3 3 3-3" } },
], "ui.dock-sidebar", 16);

export const UiDockLeftIcon = createPrimitiveIcon([
  { tag: "rect", attrs: { x: "3.5", y: "4", width: "17", height: "16", rx: "2" } },
  { tag: "path", attrs: { d: "M9 4v16m8-11-3 3 3 3" } },
], "ui.dock-left", 20);

export const UiDockRightIcon = createPrimitiveIcon([
  { tag: "rect", attrs: { x: "3.5", y: "4", width: "17", height: "16", rx: "2" } },
  { tag: "path", attrs: { d: "M15 4v16M7 9l3 3-3 3" } },
], "ui.dock-right", 20);

export const UiPaletteIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" } }, { tag: "circle", attrs: { cx: "13.5", cy: "6.5", r: ".5", fill: "currentColor" } }, { tag: "circle", attrs: { cx: "17.5", cy: "10.5", r: ".5", fill: "currentColor" } }, { tag: "circle", attrs: { cx: "6.5", cy: "12.5", r: ".5", fill: "currentColor" } }, { tag: "circle", attrs: { cx: "8.5", cy: "7.5", r: ".5", fill: "currentColor" } }], "ui.palette");
export const UiWorkflowIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "3", y: "3", width: "8", height: "8", rx: "2" } }, { tag: "path", attrs: { d: "M7 11v4a2 2 0 0 0 2 2h4" } }, { tag: "rect", attrs: { x: "13", y: "13", width: "8", height: "8", rx: "2" } }], "ui.workflow");
export const UiCircleUserRoundIcon = createPrimitiveIcon([{ tag: "path", attrs: { d: "M17.925 20.056a6 6 0 0 0-11.851.001" } }, { tag: "circle", attrs: { cx: "12", cy: "11", r: "4" } }, { tag: "circle", attrs: { cx: "12", cy: "12", r: "10" } }], "ui.circle-user-round");
export const UiCableIcon = createPathIcon("M17 19a1 1 0 0 1-1-1v-2a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a1 1 0 0 1-1 1zM17 21v-2M19 14V6.5a1 1 0 0 0-7 0v11a1 1 0 0 1-7 0V10M21 21v-2M3 5V3M4 10a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2a2 2 0 0 1-2 2zM7 5V3", "ui.cable");
export const UiAppWindowIcon = createPrimitiveIcon([{ tag: "rect", attrs: { x: "2", y: "4", width: "20", height: "16", rx: "2" } }, { tag: "path", attrs: { d: "M10 4v4M2 8h20M6 4v4" } }], "ui.app-window");
export const UiLanguagesIcon = createPathIcon("M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6", "ui.languages");
export const UiSunMoonIcon = createPathIcon("M12 2v2M14.837 16.385a6 6 0 1 1-7.223-7.222c.624-.147.97.66.715 1.248a4 4 0 0 0 5.26 5.259c.589-.255 1.396.09 1.248.715M16 12a4 4 0 0 0-4-4M19 5l-1.256 1.256M20 12h2", "ui.sun-moon");
export const UiSwatchBookIcon = createPathIcon("M11 17a4 4 0 0 1-8 0V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2ZM16.7 13H19a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H7M7 17h.01M11 8l2.3-2.3a2.4 2.4 0 0 1 3.404.004L18.6 7.6a2.4 2.4 0 0 1 .026 3.434L9.9 19.8", "ui.swatch-book");
export const UiSunIcon = createPathIcon("M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41", "ui.sun");
export const UiMoonIcon = createPathIcon("M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401", "ui.moon");
export const UiMonitorIcon = createPathIcon("M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2ZM8 21L16 21M12 17L12 21", "ui.monitor");
export const UiPlayIcon = createPathIcon("M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z", "ui.play");
export const UiPauseIcon = createPathIcon("M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1ZM6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1Z", "ui.pause");
export const UiClockIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 6v6l4 2", "ui.clock");
export const UiHourglassIcon = createPathIcon("M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2", "ui.hourglass");
export const UiCalendarXIcon = createPathIcon("M16 2v3M17 16l5 5M17 21l5-5M21 12V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h8M3 9h18M8 2v3", "ui.calendar-x");
export const UiCalendarPlusIcon = createPathIcon("M16 18h6M16 2v3M19 15v6M21 11.5V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h8.3M3 9h18M8 2v3", "ui.calendar-plus");
export const UiRepeatIcon = createPathIcon("M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3", "ui.repeat");
export const UiSkipForwardIcon = createPathIcon("M21 4v16M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z", "ui.skip-forward");
export const UiRotateCcwIcon = createPathIcon("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5", "ui.rotate-ccw");
export const UiArchiveIcon = createPathIcon("M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-18a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1ZM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4", "ui.archive");
export const UiFolderIcon = createPathIcon("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z", "ui.folder");
export const UiFolderPlusIcon = createPathIcon("M12 10v6M9 13h6M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z", "ui.folder-plus");
export const UiArrowRightLeftIcon = createPathIcon("M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16", "ui.arrow-right-left");
export const UiLocateIcon = createPathIcon("M2 12L5 12M19 12L22 12M12 2L12 5M12 19L12 22M5 12a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0", "ui.locate");
export const UiChevronsUpDownIcon = createPathIcon("M7 15l5 5 5-5M7 9l5-5 5 5", "ui.chevrons-up-down");
export const UiChevronsDownUpIcon = createPathIcon("M7 20l5-5 5 5M7 4l5 5 5-5", "ui.chevrons-down-up");
export const UiCircleXIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M15 9l-6 6M9 9l6 6", "ui.circle-x");
export const UiSquareCheckIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2ZM16 9l-5.5 5.5L8 12", "ui.square-check");
export const UiPinIcon = createPathIcon("M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z", "ui.pin");
export const UiPinOffIcon = createPathIcon("M12 17v5M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89M2 2l20 20M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11", "ui.pin-off");
export const UiFileTextIcon = createPathIcon("M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8", "ui.file-text");
export const UiBookOpenIcon = createPathIcon("M12 5v16M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z", "ui.book-open");
export const UiCameraIcon = createPathIcon("M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4zM9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0", "ui.camera");
export const UiImageIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2ZM7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21", "ui.image");
export const UiPaperclipIcon = createPathIcon("M16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551", "ui.paperclip");
export const UiLinkIcon = createPathIcon("M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12L16 12", "ui.link");
export const UiTrendingUpIcon = createPathIcon("M16 7h6v6M22 7l-8.5 8.5-5-5L2 17", "ui.trending-up");
export const UiTableIcon = createPathIcon("M3 9h18M9 3v18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z", "ui.table");
export const UiLayoutGridIcon = createPathIcon("M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z", "ui.layout-grid");
export const UiTargetIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M6 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "ui.target");

export function UiCommandKindIcon({ kind, size = 14 }: { kind: "action" | "task" | "project" | "habit" | "setting" | "note"; size?: number }) {
  const Icon = {
    action: UiZapIcon,
    task: UiSquareCheckIcon,
    project: UiFolderIcon,
    habit: UiRepeatIcon,
    setting: UiSettingsIcon,
    note: UiFileTextIcon,
  }[kind];
  return <Icon size={size} />;
}
