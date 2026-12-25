import { Briefcase, Home, Laptop, Leaf, LogOut, Palette, UserPlus, Workflow, CircleUserRound, Cable, AppWindow, Languages, SunMoon, SwatchBook, Bell, ChartNoAxesColumn, Columns3, Grid2X2, History, List, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Ellipsis, ListChecks, PanelLeftClose, PanelLeftOpen, Pencil, Plus, RotateCw, Search, Settings, Sparkles, Trash2, X, Zap, type LucideIcon, type LucideProps } from "lucide-react";
import { CalendarDays, CloudSun, LayoutTemplate, ListTree, MoveDiagonal, Puzzle } from "lucide-react";

function createNamedIcon(Icon: LucideIcon) {
  return function NamedUiIcon({ size = 16, strokeWidth = 1.8, ...props }: LucideProps) {
    return <Icon size={size} strokeWidth={strokeWidth} aria-hidden={props["aria-label"] ? undefined : true} {...props} />;
  };
}

export const UiBellIcon = createNamedIcon(Bell);
export const UiCloseIcon = createNamedIcon(X);
export const UiCopyIcon = createNamedIcon(Copy);
export const UiPencilIcon = createNamedIcon(Pencil);
export const UiExpandIcon = createNamedIcon(MoveDiagonal);
export const UiPlusIcon = createNamedIcon(Plus);
export const UiChevronUpIcon = createNamedIcon(ChevronUp);
export const UiChevronDownIcon = createNamedIcon(ChevronDown);
export const UiChevronLeftIcon = createNamedIcon(ChevronLeft);
export const UiChevronRightIcon = createNamedIcon(ChevronRight);
export const UiSearchIcon = createNamedIcon(Search);
export const UiSettingsIcon = createNamedIcon(Settings);
export const UiTrashIcon = createNamedIcon(Trash2);
export const UiMoreIcon = createNamedIcon(Ellipsis);
export const UiSparklesIcon = createNamedIcon(Sparkles);
export const UiMetricsIcon = createNamedIcon(ChartNoAxesColumn);
export const UiKanbanIcon = createNamedIcon(Columns3);
export const UiMatrixIcon = createNamedIcon(Grid2X2);
export const UiListIcon = createNamedIcon(List);
export const UiListChecksIcon = createNamedIcon(ListChecks);
export const UiHistoryIcon = createNamedIcon(History);
export const UiPanelLeftCloseIcon = createNamedIcon(PanelLeftClose);
export const UiPanelLeftOpenIcon = createNamedIcon(PanelLeftOpen);
export const UiRefreshIcon = createNamedIcon(RotateCw);
export const UiZapIcon = createNamedIcon(Zap);
export const UiCalendarDaysIcon = createNamedIcon(CalendarDays);
export const UiCloudSunIcon = createNamedIcon(CloudSun);
export const UiLayoutTemplateIcon = createNamedIcon(LayoutTemplate);
export const UiListTreeIcon = createNamedIcon(ListTree);
export const UiPuzzleIcon = createNamedIcon(Puzzle);
export const UiHomeIcon = createNamedIcon(Home);
export const UiBriefcaseIcon = createNamedIcon(Briefcase);
export const UiLeafIcon = createNamedIcon(Leaf);
export const UiLaptopIcon = createNamedIcon(Laptop);
export const UiLogOutIcon = createNamedIcon(LogOut);
export const UiUserPlusIcon = createNamedIcon(UserPlus);
function createPathIcon(path: string) {
  return function PathIcon({ size = 16, strokeWidth = 1.8, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={props["aria-label"] ? undefined : true} {...props}><path d={path} /></svg>;
  };
}

// Keep the stroke's bounds centered at (12, 12) in the 24-unit viewBox.
export const UiCheckIcon = createPathIcon("M4 12.4 9.6 18 20 6");
export const UiChatIcon = createPathIcon("M18.3 17.1c-1.9.6-3.5-.3-5.6-.3-2.2 0-4.1.9-5.8.2-1.1-.4-2.8.2-3.8-.1-1.4-.3-1.4-1.3-.3-2.1l1.5-1c.2-4.1 3.4-7.2 7.4-7.3 4.1-.1 7.5 3.1 7.4 7.3.1.3 1.5.4 2.3 1.3.7.8.5 1.4-.2 1.8M9.7 11.2v1.4m4-1.4v1.4");
export const UiInfoIcon = createPathIcon("M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 16v-4m0-4h.01");
export const UiEyeIcon = createPathIcon("M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z");
export const UiCalendarCheckIcon = createPathIcon("M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 10 2 2 5-5");
export const UiCalendarClockIcon = createPathIcon("M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v4M4 9v11h7m5-7v4l2 1m3-1a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z");
export const UiTimerIcon = createPathIcon("M20 13a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 9v4l2.5 1.5M9 2h6M12 2v3");
export const UiFilterIcon = createPathIcon("M4 6h16M7 12h10m-7 6h4");
export const UiFlagIcon = createPathIcon("M5 21V4m0 0h11l-2 4 2 4H5");
export const UiFolderInputIcon = createPathIcon("M3 7h7l2 2h9v10H3V7Zm7 7h6m-2-2 2 2-2 2");
export const UiReturnIcon = createPathIcon("m8 7-4 4 4 4m-4-4h10a6 6 0 0 1 6 6");
export const UiArrowRightIcon = createPathIcon("M5 12h14M12 5l7 7-7 7");
export const UiArrowUpIcon = createPathIcon("M12 19V5M7 10l5-5 5 5");
export const UiSquarePenIcon = createPathIcon("M12 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7M16.5 3.5l4 4L12 16l-4.5 1 1-4.5Z");
export const UiKeyIcon = createPathIcon("M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4");
export const UiCursorIcon = createPathIcon("M4 3v17l4-4 4 7 4-2-4-7h6L4 3Z");
export const UiDownloadIcon = createPathIcon("M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2");
export const UiPointingHandIcon = createPathIcon("M9 14V4a2 2 0 0 1 4 0v7m0-1a2 2 0 0 1 4 0v2m0-1a2 2 0 0 1 4 0v6a5 5 0 0 1-5 5h-4a5 5 0 0 1-4-2l-4-5a2 2 0 0 1 3-2l3 3");

export function UiDockSidebarIcon({ size = 16, strokeWidth = 1.8, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={props["aria-label"] ? undefined : true} {...props}>
    <path d="M5 4h14M5 20h14M12 7v10" />
    <path d="m9 10 3-3 3 3M9 14l3 3 3-3" />
  </svg>;
}

export function UiDockLeftIcon({ size = 20, strokeWidth = 1.8, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={props["aria-label"] ? undefined : true} {...props}>
    <rect x="3.5" y="4" width="17" height="16" rx="2" />
    <path d="M9 4v16m8-11-3 3 3 3" />
  </svg>;
}

export function UiDockRightIcon({ size = 20, strokeWidth = 1.8, absoluteStrokeWidth: _absoluteStrokeWidth, ...props }: LucideProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden={props["aria-label"] ? undefined : true} {...props}>
    <rect x="3.5" y="4" width="17" height="16" rx="2" />
    <path d="M15 4v16M7 9l3 3-3 3" />
  </svg>;
}
export const UiPaletteIcon = createNamedIcon(Palette);
export const UiWorkflowIcon = createNamedIcon(Workflow);
export const UiCircleUserRoundIcon = createNamedIcon(CircleUserRound);
export const UiCableIcon = createNamedIcon(Cable);
export const UiAppWindowIcon = createNamedIcon(AppWindow);
export const UiLanguagesIcon = createNamedIcon(Languages);
export const UiSunMoonIcon = createNamedIcon(SunMoon);
export const UiSwatchBookIcon = createNamedIcon(SwatchBook);
export const UiSunIcon = createPathIcon("M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41");
export const UiMoonIcon = createPathIcon("M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401");
export const UiMonitorIcon = createPathIcon("M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2ZM8 21L16 21M12 17L12 21");
export const UiPlayIcon = createPathIcon("M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z");
export const UiPauseIcon = createPathIcon("M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1ZM6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1Z");
export const UiClockIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 6v6l4 2");
export const UiHourglassIcon = createPathIcon("M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2");
export const UiCalendarXIcon = createPathIcon("M16 2v3M17 16l5 5M17 21l5-5M21 12V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h8M3 9h18M8 2v3");
export const UiCalendarPlusIcon = createPathIcon("M16 18h6M16 2v3M19 15v6M21 11.5V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h8.3M3 9h18M8 2v3");
export const UiRepeatIcon = createPathIcon("M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3");
export const UiSkipForwardIcon = createPathIcon("M21 4v16M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z");
export const UiRotateCcwIcon = createPathIcon("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5");
export const UiArchiveIcon = createPathIcon("M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-18a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1ZM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4");
export const UiFolderIcon = createPathIcon("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z");
export const UiFolderPlusIcon = createPathIcon("M12 10v6M9 13h6M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z");
export const UiArrowRightLeftIcon = createPathIcon("M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16");
export const UiLocateIcon = createPathIcon("M2 12L5 12M19 12L22 12M12 2L12 5M12 19L12 22M5 12a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0");
export const UiChevronsUpDownIcon = createPathIcon("M7 15l5 5 5-5M7 9l5-5 5 5");
export const UiChevronsDownUpIcon = createPathIcon("M7 20l5-5 5 5M7 4l5 5 5-5");
export const UiCircleXIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M15 9l-6 6M9 9l6 6");
export const UiSquareCheckIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2ZM16 9l-5.5 5.5L8 12");
export const UiPinIcon = createPathIcon("M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z");
export const UiPinOffIcon = createPathIcon("M12 17v5M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89M2 2l20 20M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11");
export const UiFileTextIcon = createPathIcon("M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8");
export const UiBookOpenIcon = createPathIcon("M12 5v16M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z");
export const UiCameraIcon = createPathIcon("M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4zM9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0");
export const UiImageIcon = createPathIcon("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2ZM7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21");
export const UiPaperclipIcon = createPathIcon("M16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551");
export const UiLinkIcon = createPathIcon("M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12L16 12");
export const UiTrendingUpIcon = createPathIcon("M16 7h6v6M22 7l-8.5 8.5-5-5L2 17");
export const UiTableIcon = createPathIcon("M3 9h18M9 3v18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z");
export const UiLayoutGridIcon = createPathIcon("M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z");
export const UiTargetIcon = createPathIcon("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M6 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0");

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
