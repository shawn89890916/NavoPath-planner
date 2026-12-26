import type { BuiltinToolbarItemId, Language, ToolbarItemId, ToolbarLayoutConfig } from "../types";

export const MAX_TOOLBAR_ITEMS = 80;
export const TOOLBAR_DND_MIME = "application/x-navo-toolbar-item";

export function toolbarItemLabel(id: ToolbarItemId, lang: Language, pluginName?: string): string {
  const zh = lang === "zh";
  switch (id) {
    case "builtin:brand": return zh ? "品牌标志" : "Brand";
    case "builtin:workspace-switcher": return zh ? "工作空间切换" : "Workspace switcher";
    case "builtin:activity-history": return zh ? "活动历史" : "Activity history";
    case "builtin:task-pane-side": return zh ? "任务区左右切换" : "Swap task pane side";
    case "builtin:save-status": return zh ? "保存状态" : "Save status";
    case "builtin:update-cta": return zh ? "更新 / 下载" : "Update / Download";
    case "builtin:search": return zh ? "搜索" : "Search";
    case "builtin:notifications": return zh ? "通知" : "Notifications";
    case "builtin:desktop-widget": return zh ? "桌面小组件" : "Desktop widget";
    case "builtin:add-plugins": return zh ? "添加插件" : "Add plugins";
    case "builtin:settings": return zh ? "设置" : "Settings";
    default:
      if (id.startsWith("spacer:flex:")) return zh ? "弹性空白" : "Flexible space";
      if (id.startsWith("spacer:fixed:")) return zh ? "固定间距" : "Fixed space";
      if (id.startsWith("divider:")) return zh ? "分隔线" : "Divider";
      if (id.startsWith("plugin:")) return pluginName || id.slice("plugin:".length);
      return id;
  }
}

export const BUILTIN_TOOLBAR_ITEM_IDS: readonly BuiltinToolbarItemId[] = [
  "builtin:brand",
  "builtin:workspace-switcher",
  "builtin:activity-history",
  "builtin:task-pane-side",
  "builtin:save-status",
  "builtin:update-cta",
  "builtin:search",
  "builtin:notifications",
  "builtin:desktop-widget",
  "builtin:add-plugins",
  "builtin:settings",
];

const BUILTIN_TOOLBAR_ITEM_SET = new Set<string>(BUILTIN_TOOLBAR_ITEM_IDS);
const PLUGIN_ITEM_PATTERN = /^plugin:[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}(?::[a-zA-Z0-9][a-zA-Z0-9._-]{0,79})?$/;
const SPACER_ITEM_PATTERN = /^spacer:(?:flex|fixed):[a-zA-Z0-9_-]{1,40}$/;
const DIVIDER_ITEM_PATTERN = /^divider:[a-zA-Z0-9_-]{1,40}$/;

const DEFAULT_LEADING_ITEMS: readonly BuiltinToolbarItemId[] = [
  "builtin:brand",
  "builtin:workspace-switcher",
  "builtin:activity-history",
];

const DEFAULT_MID_ITEMS: readonly BuiltinToolbarItemId[] = [
  "builtin:desktop-widget",
  "builtin:add-plugins",
];

const DEFAULT_TRAILING_ITEMS: readonly BuiltinToolbarItemId[] = [
  "builtin:save-status",
  "builtin:update-cta",
  "builtin:search",
  "builtin:notifications",
  "builtin:settings",
];

export function isValidToolbarItemId(id: unknown): id is ToolbarItemId {
  if (typeof id !== "string") return false;
  return (
    BUILTIN_TOOLBAR_ITEM_SET.has(id)
    || PLUGIN_ITEM_PATTERN.test(id)
    || SPACER_ITEM_PATTERN.test(id)
    || DIVIDER_ITEM_PATTERN.test(id)
  );
}

export function isBuiltinToolbarItem(id: ToolbarItemId): id is BuiltinToolbarItemId {
  return BUILTIN_TOOLBAR_ITEM_SET.has(id);
}

export function isPluginToolbarItem(id: ToolbarItemId): id is `plugin:${string}` {
  return PLUGIN_ITEM_PATTERN.test(id);
}

export function isUtilityToolbarItem(
  id: ToolbarItemId,
): id is `spacer:flex:${string}` | `spacer:fixed:${string}` | `divider:${string}` {
  return SPACER_ITEM_PATTERN.test(id) || DIVIDER_ITEM_PATTERN.test(id);
}

export function pluginOwnerFromToolbarItem(id: ToolbarItemId): string | null {
  return isPluginToolbarItem(id) ? id.slice("plugin:".length) : null;
}

export function toPluginToolbarItemId(owner: string): `plugin:${string}` | null {
  const candidate = `plugin:${owner}`;
  return PLUGIN_ITEM_PATTERN.test(candidate) ? (candidate as `plugin:${string}`) : null;
}

function dedupeValidIds(list: readonly unknown[] | undefined, limit = MAX_TOOLBAR_ITEMS): ToolbarItemId[] {
  if (!Array.isArray(list)) return [];
  const result: ToolbarItemId[] = [];
  const seen = new Set<ToolbarItemId>();
  for (const entry of list) {
    if (!isValidToolbarItemId(entry) || seen.has(entry)) continue;
    seen.add(entry);
    result.push(entry);
    if (result.length >= limit) break;
  }
  return result;
}

function orderPluginOwners(
  activePluginOwners: readonly string[],
  legacyHeaderOrder?: readonly string[],
): string[] {
  const activeSet = new Set(activePluginOwners);
  const ordered: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(legacyHeaderOrder)) {
    for (const owner of legacyHeaderOrder) {
      if (!activeSet.has(owner) || seen.has(owner)) continue;
      seen.add(owner);
      ordered.push(owner);
    }
  }
  for (const owner of activePluginOwners) {
    if (seen.has(owner)) continue;
    seen.add(owner);
    ordered.push(owner);
  }
  return ordered;
}

export function createDefaultToolbarLayout(pluginOwners: readonly string[]): ToolbarLayoutConfig {
  const pluginItems: ToolbarItemId[] = [];
  const seen = new Set<string>();
  for (const owner of pluginOwners) {
    if (seen.has(owner)) continue;
    const itemId = toPluginToolbarItemId(owner);
    if (!itemId) continue;
    seen.add(owner);
    pluginItems.push(itemId);
  }
  const items: ToolbarItemId[] = [
    ...DEFAULT_LEADING_ITEMS,
    ...pluginItems,
    ...DEFAULT_MID_ITEMS,
    "spacer:flex:main" as const,
    ...DEFAULT_TRAILING_ITEMS,
  ].slice(0, MAX_TOOLBAR_ITEMS);
  return { version: 1, items };
}

function findPluginInsertIndex(items: readonly ToolbarItemId[]): number {
  const addPluginsIndex = items.indexOf("builtin:add-plugins");
  if (addPluginsIndex >= 0) return addPluginsIndex;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (isPluginToolbarItem(items[i])) return i + 1;
  }
  const flexIndex = items.findIndex((item) => item.startsWith("spacer:flex:"));
  if (flexIndex >= 0) return flexIndex;
  return items.length;
}

export function reconcileToolbarLayout(
  saved: ToolbarLayoutConfig | undefined,
  activePluginOwners: readonly string[],
  legacyHeaderOrder?: readonly string[],
): ToolbarLayoutConfig {
  if (!saved || saved.version !== 1 || !Array.isArray(saved.items)) {
    const orderedOwners = orderPluginOwners(activePluginOwners, legacyHeaderOrder);
    return createDefaultToolbarLayout(orderedOwners);
  }

  const activeSet = new Set(activePluginOwners);
  const rawItems = dedupeValidIds(saved.items, MAX_TOOLBAR_ITEMS);
  const hidden = dedupeValidIds(saved.hidden, MAX_TOOLBAR_ITEMS);
  const hiddenSet = new Set<ToolbarItemId>(hidden);

  const items: ToolbarItemId[] = rawItems.filter((item) => {
    const owner = pluginOwnerFromToolbarItem(item);
    return owner === null || activeSet.has(owner);
  });
  const presentSet = new Set<ToolbarItemId>(items);

  const orderedActive = orderPluginOwners(activePluginOwners, legacyHeaderOrder);
  const newPlugins: ToolbarItemId[] = [];
  for (const owner of orderedActive) {
    const itemId = toPluginToolbarItemId(owner);
    if (!itemId || presentSet.has(itemId) || hiddenSet.has(itemId)) continue;
    newPlugins.push(itemId);
    presentSet.add(itemId);
  }

  if (newPlugins.length > 0 && items.length < MAX_TOOLBAR_ITEMS) {
    const insertAt = findPluginInsertIndex(items);
    const available = MAX_TOOLBAR_ITEMS - items.length;
    items.splice(insertAt, 0, ...newPlugins.slice(0, available));
  }

  return hidden.length > 0 ? { version: 1, items, hidden } : { version: 1, items };
}

export function moveToolbarItem(
  layout: ToolbarLayoutConfig,
  fromIndex: number,
  toIndex: number,
): ToolbarLayoutConfig {
  if (
    fromIndex < 0
    || fromIndex >= layout.items.length
    || toIndex < 0
    || toIndex >= layout.items.length
    || fromIndex === toIndex
  ) {
    return layout;
  }
  const items = [...layout.items];
  const [moved] = items.splice(fromIndex, 1);
  items.splice(toIndex, 0, moved);
  return layout.hidden?.length
    ? { version: 1, items, hidden: [...layout.hidden] }
    : { version: 1, items };
}

export function insertToolbarItem(
  layout: ToolbarLayoutConfig,
  itemId: ToolbarItemId,
  targetIndex: number,
): ToolbarLayoutConfig {
  if (!isValidToolbarItemId(itemId)) return layout;
  if (layout.items.includes(itemId)) return layout;
  if (layout.items.length >= MAX_TOOLBAR_ITEMS) return layout;

  const clampedIndex = Math.max(0, Math.min(targetIndex, layout.items.length));
  const items = [...layout.items];
  items.splice(clampedIndex, 0, itemId);
  const hidden = layout.hidden ? layout.hidden.filter((id) => id !== itemId) : undefined;
  return hidden && hidden.length > 0 ? { version: 1, items, hidden } : { version: 1, items };
}

export function removeToolbarItem(
  layout: ToolbarLayoutConfig,
  itemId: ToolbarItemId,
): ToolbarLayoutConfig {
  const index = layout.items.indexOf(itemId);
  if (index < 0) return layout;
  const items = layout.items.filter((id) => id !== itemId);
  let hidden = layout.hidden ? [...layout.hidden] : [];
  if (isPluginToolbarItem(itemId) && !hidden.includes(itemId) && hidden.length < MAX_TOOLBAR_ITEMS) {
    hidden.push(itemId);
  }
  return hidden.length > 0 ? { version: 1, items, hidden } : { version: 1, items };
}

export function createUtilityItemId(
  kind: "flex" | "fixed" | "divider",
  existing: readonly ToolbarItemId[],
): ToolbarItemId {
  const existingSet = new Set<string>(existing);
  const prefix = kind === "divider" ? "divider:" : `spacer:${kind}:`;
  let counter = 1;
  while (existingSet.has(`${prefix}${counter}`)) {
    counter += 1;
  }
  return `${prefix}${counter}` as ToolbarItemId;
}
