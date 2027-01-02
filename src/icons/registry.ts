export const NAVO_BRAND_ICON_IDS = [
  "brand.navopath-mark",
  "brand.navopath-wordmark",
] as const;
export type NavoBrandIconId = (typeof NAVO_BRAND_ICON_IDS)[number];

export const NAVO_WORKSPACE_ICON_IDS = [
  "workspace.home",
  "workspace.folder",
  "workspace.book",
  "workspace.leaf",
  "workspace.briefcase",
  "workspace.target",
  "workspace.calendar",
  "workspace.file",
] as const;
export type NavoWorkspaceIconId = (typeof NAVO_WORKSPACE_ICON_IDS)[number];

export const NAVO_WEATHER_ICON_IDS = [
  "weather.sun",
  "weather.cloud",
  "weather.fog",
  "weather.rain",
  "weather.snow",
  "weather.storm",
  "weather.unknown",
] as const;
export type NavoWeatherIconId = (typeof NAVO_WEATHER_ICON_IDS)[number];

export const NAVO_CONNECTION_ICON_IDS = [
  "connection.notion-calendar",
  "connection.apple-calendar",
  "connection.todoist",
  "connection.n8n",
  "connection.make",
  "connection.obsidian",
  "connection.mcp",
  "connection.github",
  "connection.linear",
  "connection.notion",
  "connection.google-calendar",
  "connection.ticktick",
] as const;
export type NavoConnectionIconId = (typeof NAVO_CONNECTION_ICON_IDS)[number];

const UI_ICON_SUFFIXES =
  "bell close copy pencil expand plus chevron-up chevron-down chevron-left chevron-right search settings trash more sparkles metrics kanban matrix list list-checks history panel-left-close panel-left-open panel-right-close panel-right-open refresh zap calendar-days cloud-sun layout-template list-tree puzzle home briefcase leaf laptop log-out user-plus check chat info eye calendar-check calendar-clock timer filter flag folder-input return arrow-right arrow-up square-pen key cursor download pointing-hand dock-sidebar dock-left dock-right palette workflow circle-user-round cable app-window languages sun-moon swatch-book sun moon monitor play pause clock hourglass calendar-x calendar-plus repeat skip-forward rotate-ccw archive folder folder-plus arrow-right-left locate chevrons-up-down chevrons-down-up circle-x square-check pin pin-off file-text book-open camera image paperclip link trending-up table layout-grid target cherry reset sprout grip-vertical code sliders mic external-link";

export type NavoUiIconId =
  | "ui.bell" | "ui.close" | "ui.copy" | "ui.pencil" | "ui.expand" | "ui.plus"
  | "ui.chevron-up" | "ui.chevron-down" | "ui.chevron-left" | "ui.chevron-right"
  | "ui.search" | "ui.settings" | "ui.trash" | "ui.more" | "ui.sparkles"
  | "ui.metrics" | "ui.kanban" | "ui.matrix" | "ui.list" | "ui.list-checks"
  | "ui.history" | "ui.panel-left-close" | "ui.panel-left-open" | "ui.panel-right-close" | "ui.panel-right-open"
  | "ui.refresh" | "ui.zap" | "ui.calendar-days" | "ui.cloud-sun" | "ui.layout-template"
  | "ui.list-tree" | "ui.puzzle" | "ui.home" | "ui.briefcase" | "ui.leaf" | "ui.laptop"
  | "ui.log-out" | "ui.user-plus" | "ui.check" | "ui.chat" | "ui.info" | "ui.eye"
  | "ui.calendar-check" | "ui.calendar-clock" | "ui.timer" | "ui.filter" | "ui.flag"
  | "ui.folder-input" | "ui.return" | "ui.arrow-right" | "ui.arrow-up" | "ui.square-pen"
  | "ui.key" | "ui.cursor" | "ui.download" | "ui.pointing-hand" | "ui.dock-sidebar"
  | "ui.dock-left" | "ui.dock-right" | "ui.palette" | "ui.workflow" | "ui.circle-user-round"
  | "ui.cable" | "ui.app-window" | "ui.languages" | "ui.sun-moon" | "ui.swatch-book"
  | "ui.sun" | "ui.moon" | "ui.monitor" | "ui.play" | "ui.pause" | "ui.clock"
  | "ui.hourglass" | "ui.calendar-x" | "ui.calendar-plus" | "ui.repeat" | "ui.skip-forward"
  | "ui.rotate-ccw" | "ui.archive" | "ui.folder" | "ui.folder-plus" | "ui.arrow-right-left"
  | "ui.locate" | "ui.chevrons-up-down" | "ui.chevrons-down-up" | "ui.circle-x" | "ui.square-check"
  | "ui.pin" | "ui.pin-off" | "ui.file-text" | "ui.book-open" | "ui.camera" | "ui.image"
  | "ui.paperclip" | "ui.link" | "ui.trending-up" | "ui.table" | "ui.layout-grid" | "ui.target"
  | "ui.cherry" | "ui.reset" | "ui.sprout" | "ui.grip-vertical" | "ui.code" | "ui.sliders" | "ui.mic" | "ui.external-link";

export const NAVO_UI_ICON_IDS = UI_ICON_SUFFIXES.split(" ").map((name) => `ui.${name}`) as unknown as readonly NavoUiIconId[];

export type NavoIconId =
  | NavoBrandIconId
  | NavoWorkspaceIconId
  | NavoWeatherIconId
  | NavoConnectionIconId
  | NavoUiIconId;

const VALID_ICON_IDS = new Set<string>([
  ...NAVO_BRAND_ICON_IDS,
  ...NAVO_WORKSPACE_ICON_IDS,
  ...NAVO_WEATHER_ICON_IDS,
  ...NAVO_CONNECTION_ICON_IDS,
  ...NAVO_UI_ICON_IDS,
]);

export function isProtectedBrandIconId(id: string): boolean {
  return typeof id === "string" && id.toLowerCase().startsWith("brand.");
}

export function isValidNavoIconId(id: string): id is NavoIconId {
  return VALID_ICON_IDS.has(id);
}
