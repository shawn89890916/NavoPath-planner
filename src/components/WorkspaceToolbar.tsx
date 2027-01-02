import { workspaceItemIcon } from "./workspaceItemIcon";
import { useOrderPreview } from "../toolbar/useOrderPreview";
import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { Language, Settings, TaskPaneSide, ToolbarItemId, ToolbarLayoutConfig } from "../types";
import { extensionService } from "../extensions/service";
import { getAppHeaderPlugins } from "../extensions/compactDock";
import { PluginLauncherIcon, useLauncherMenu } from "../extensions/ExtensionSurfaces";
import {
  resetWorkspaceToolbarLayout,
  resolveWorkspaceLayout,
  subscribeLocalLayout,
  updateWorkspaceLayout,
} from "../toolbar/layoutScope";
import {
  BUILTIN_TOOLBAR_ITEM_IDS,
  insertToolbarItem,
  isPluginToolbarItem,
  moveToolbarItem,
  pluginOwnerFromToolbarItem,
  reconcileToolbarLayout,
  removeToolbarItem,
  toolbarItemLabel,
  toPluginToolbarItemId,
} from "../toolbar/toolbarModel";
import { CloseButton, IconButton } from "./UiPrimitives";
import {
  UiBellIcon,
  UiHistoryIcon,
  UiLayoutTemplateIcon,
  UiPanelLeftOpenIcon,
  UiPanelRightOpenIcon,
  UiPlusIcon,
  UiSearchIcon,
  UiSettingsIcon,
  UiSlidersIcon, UiListChecksIcon, UiRotateCcwIcon,
} from "./UiIcons";
import { useMenuBindings } from "./WorkspaceMenus";
import type { ContextMenuItem } from "./ContextMenu";
import { NotificationBadge } from "./NotificationBadge";
import type { ToolbarPluginChoice } from "./ToolbarCustomizeDrawer";

const WebDownloadCta = lazy(() => import("./WebDownloadCta").then((module) => ({ default: module.WebDownloadCta })));
const DesktopUpdateAction = lazy(() => import("./DesktopDockControls").then(({ DesktopUpdateAction }) => ({ default: DesktopUpdateAction })));

const ToolbarCustomizeDrawer = lazy(() =>
  import("./ToolbarCustomizeDrawer").then((module) => ({ default: module.ToolbarCustomizeDrawer })),
);

function toolbarItemKind(id: ToolbarItemId): string {
  if (id === "builtin:brand") return "brand";
  if (id.startsWith("spacer:flex:")) return "flex-spacer";
  if (id.startsWith("spacer:fixed:")) return "fixed-spacer";
  if (id.startsWith("divider:")) return "divider";
  if (isPluginToolbarItem(id)) return "plugin";
  return "builtin";
}

export interface WorkspaceToolbarProps {
  lang: Language;
  accountScope: string;
  settings: import("../toolbar/layoutScope").WorkspaceLayout;
  readingEnabled?: boolean;
  habitsEnabled?: boolean;
  initialArea?: "toolbar" | "tasks" | "timeline";
  onSaveSettings: (patch: Partial<Settings>) => void | Promise<unknown>;
  editing: boolean;
  brandControl: ReactNode | ((separate: boolean) => ReactNode);
  workspaceSwitcher: ReactNode;
  announcement: ReactNode;
  saveStatusText: string;
  savePhase: string;
  notificationCount: number;
  showNotificationBadge: boolean;
  activeOwner?: string;
  historyActive?: boolean;
  widget?: { open: () => Promise<unknown>; close: () => Promise<unknown> };
  onHistory: () => void;
  onOpenPage: (page: ReturnType<typeof getAppHeaderPlugins>["pages"] extends Map<string, infer V> ? V : never) => void;
  onAddPlugins: () => void;
  onPluginSettings: (owner: string) => void;
  onOpenSearch: () => void;
  searchOpen?: boolean;
  searchQuery?: string;
  onSearchQuery?: (value: string) => void;
  onCloseSearch?: () => void;
  onSearchKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onEditingChange: (editing: false | "toolbar" | "tasks" | "timeline") => void;
}

export function WorkspaceToolbar({
  lang,
  accountScope,
  settings, readingEnabled, habitsEnabled, initialArea = "toolbar",
  onSaveSettings,
  editing,
  brandControl,
  workspaceSwitcher,
  announcement,
  saveStatusText,
  savePhase,
  notificationCount,
  showNotificationBadge,
  activeOwner,
  historyActive,
  widget,
  onHistory,
  onOpenPage,
  onAddPlugins,
  onPluginSettings,
  onOpenSearch,
  searchOpen,
  searchQuery = "",
  onSearchQuery,
  onCloseSearch,
  onSearchKeyDown,
  onOpenNotifications,
  onOpenSettings,
  onEditingChange,
}: WorkspaceToolbarProps) {
  const zh = lang === "zh";
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const [error, setError] = useState("");
  const [, setLayoutTick] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => subscribeLocalLayout(() => setLayoutTick((tick) => tick + 1)), []);
  useEffect(() => {
    if (!searchOpen || editing) return;
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen, editing]);
  const resolved = resolveWorkspaceLayout(settings, accountScope);
  const { taskPaneSide, toolbarLayout } = resolved;
  const onChangeLayout = (next: ToolbarLayoutConfig) => {
    updateWorkspaceLayout({ toolbarLayout: next }, { accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };
  const onChangeTaskPaneSide = (side: TaskPaneSide) => {
    updateWorkspaceLayout({ taskPaneSide: side }, { accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };
  const menus = useMenuBindings();
  const launcherMenu = useLauncherMenu(lang, onPluginSettings, setError);

  const { pages, owners } = getAppHeaderPlugins(snapshot);
  const activePluginOwners = [...owners];
  const layout = reconcileToolbarLayout(toolbarLayout, activePluginOwners, snapshot.preferences.headerOrder);

  const displayedItems = useOrderPreview(layout.items);
  const pluginChoices: ToolbarPluginChoice[] = activePluginOwners.flatMap((owner) => {
    const page = pages.get(owner);
    const installed = snapshot.preferences.installed[owner];
    const itemId = toPluginToolbarItemId(owner);
    if (!page || !installed || !itemId) return [];
    const status = snapshot.launcherStatus[owner];
    return [{
      owner,
      itemId,
      name: page.name,
      icon: <PluginLauncherIcon item={installed} catalog={snapshot.catalog} size={18} status={status} />,
    }];
  });

  const handleReset = () => {
    resetWorkspaceToolbarLayout({ accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };

  let menuLayout = layout;
  const toggleToolbarItem = (id: ToolbarItemId) => {
    menuLayout = menuLayout.items.includes(id)
      ? removeToolbarItem(menuLayout, id)
      : insertToolbarItem(menuLayout, id, menuLayout.items.length);
    onChangeLayout(menuLayout);
  };

  const visibilitySubmenuItems: ContextMenuItem[] = [
    ...BUILTIN_TOOLBAR_ITEM_IDS.filter((id) => id !== "builtin:task-pane-side"),
    ...pluginChoices.map((plugin) => plugin.itemId),
  ].map((id) => {
    const plugin = pluginChoices.find((p) => p.itemId === id);
    return {
      type: "action" as const,
      label: toolbarItemLabel(id, lang, plugin?.name),
      icon: workspaceItemIcon(id),
      checked: layout.items.includes(id),
      keepOpen: true,
      action: () => toggleToolbarItem(id),
    };
  });

  const toolbarContextItems = (): ContextMenuItem[] => [
    {
      type: "action",
      label: editing ? (zh ? "完成工具栏编辑" : "Done customizing toolbar") : (zh ? "自定义图标…" : "Customize icons…"),
      icon: UiSlidersIcon,
      action: () => onEditingChange(editing ? false : "toolbar"),
    },
    {
      type: "submenu",
      label: zh ? "编辑显示项" : "Edit visible items",
      icon: UiListChecksIcon,
      submenu: visibilitySubmenuItems,
    },
    { type: "separator" },
    {
      type: "action",
      label: zh ? "恢复默认顶栏" : "Reset toolbar",
      icon: UiRotateCcwIcon,
      action: handleReset,
    },
  ];

  const headerMenu = menus?.bind(toolbarContextItems, undefined, { focusable: false });

  const renderItemContent = (itemId: ToolbarItemId): ReactNode => {
    if (itemId.startsWith("spacer:flex:")) {
      return <span className="df-toolbar-flex-spacer" aria-hidden="true" />;
    }
    if (itemId.startsWith("spacer:fixed:")) {
      return <span className="df-toolbar-fixed-spacer" aria-hidden="true" />;
    }
    if (itemId.startsWith("divider:")) {
      return <span className="df-toolbar-divider" aria-hidden="true" />;
    }
    if (isPluginToolbarItem(itemId)) {
      const owner = pluginOwnerFromToolbarItem(itemId)!;
      const page = pages.get(owner);
      const installed = snapshot.preferences.installed[owner];
      if (!page || !installed) return null;
      const status = snapshot.launcherStatus[owner];
      const menu = editing ? undefined : launcherMenu(owner, [
        { type: "separator" },
        { type: "action", label: zh ? "自定义图标…" : "Customize icons…", icon: UiSlidersIcon, action: () => onEditingChange("toolbar") },
      ]);
      return (
        <IconButton
          className="df-extension-header-launcher"
          data-plugin={installed.manifest.id}
          label={status?.label || page.name}
          aria-pressed={activeOwner === owner}
          data-running={status?.active || undefined}
          aria-busy={snapshot.busy || undefined}
          {...menu}
          onClick={() => { if (!editing) onOpenPage(page); }}
          icon={<PluginLauncherIcon item={installed} catalog={snapshot.catalog} size={20} status={status} />}
        />
      );
    }
    switch (itemId) {
      case "builtin:brand":
        return typeof brandControl === "function" ? brandControl(layout.items.includes("builtin:workspace-switcher")) : brandControl;
      case "builtin:workspace-switcher":
        return workspaceSwitcher;
      case "builtin:activity-history":
        return (
          <IconButton
            className="df-extension-header-launcher"
            label={zh ? "活动历史" : "Activity history"}
            title={undefined}
            data-shortcut-tip={zh ? "活动历史" : "Activity history"}
            data-shortcut-keys="G then H"
            data-shortcut-id="chord-history"
            aria-pressed={Boolean(historyActive)}
            icon={<UiHistoryIcon size={20} />}
            onClick={() => { if (!editing) onHistory(); }}
          />
        );
      case "builtin:task-pane-side":
        return (
          <IconButton
            className="df-extension-header-launcher"
            label={taskPaneSide === "right" ? (zh ? "任务区移至左侧" : "Move task pane left") : (zh ? "任务区移至右侧" : "Move task pane right")}
            icon={taskPaneSide === "right" ? <UiPanelLeftOpenIcon size={20} /> : <UiPanelRightOpenIcon size={20} />}
            onClick={() => { if (!editing) onChangeTaskPaneSide(taskPaneSide === "right" ? "left" : "right"); }}
          />
        );
      case "builtin:save-status":
        if (!saveStatusText) return null;
        return (
          <span className="df-workspace-save-feedback" role="status" aria-live="polite" data-save-phase={savePhase}>
            {saveStatusText}
          </span>
        );
      case "builtin:update-cta":
        if (typeof window !== "undefined" && window.desktopApi) {
          return <Suspense fallback={null}><DesktopUpdateAction lang={lang} /></Suspense>;
        }
        return <Suspense fallback={null}><WebDownloadCta lang={lang} /></Suspense>;
      case "builtin:search":
        if (searchOpen && !editing) {
          return (
            <div className="df-toolbar-search-shell" data-expanded="true">
              <span className="df-toolbar-search-icon" aria-hidden="true">
                <UiSearchIcon size={16} />
              </span>
              <input
                ref={searchInputRef}
                className="df-toolbar-search-input"
                type="search"
                value={searchQuery}
                aria-label={zh ? "搜索工作区" : "Search workspace"}
                placeholder={zh ? "搜索任务、项目或指令…" : "Search tasks, projects, or commands…"}
                onChange={(event) => onSearchQuery?.(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    onCloseSearch?.();
                  } else {
                    onSearchKeyDown?.(event);
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="df-toolbar-search-clear"
                  onClick={() => {
                    onSearchQuery?.("");
                    searchInputRef.current?.focus();
                  }}
                >
                  {zh ? "清除" : "Clear"}
                </button>
              )}
              <CloseButton
                className="df-toolbar-search-close"
                label={zh ? "关闭搜索" : "Close search"}
                onClick={() => onCloseSearch?.()}
              />
            </div>
          );
        }
        return (
          <div className="df-toolbar-search-shell">
            <button
              className="df-user-avatar"
              type="button"
              onClick={() => { if (!editing) onOpenSearch(); }}
              aria-label={zh ? "搜索" : "Search"}
              aria-expanded={Boolean(searchOpen)}
              data-shortcut-tip={zh ? "搜索" : "Search"}
              data-shortcut-keys="Ctrl/Cmd+K"
              data-shortcut-id="command-search"
            >
              <UiSearchIcon size={20} />
            </button>
          </div>
        );
      case "builtin:notifications":
        return (
          <button
            className={`df-user-avatar df-proactive-notification-button${showNotificationBadge && notificationCount ? " has-unread" : ""}`}
            type="button"
            onClick={() => { if (!editing) onOpenNotifications(); }}
            aria-label={zh ? `通知中心${notificationCount ? `，${notificationCount} 条未读` : ""}` : `Notification center${notificationCount ? `, ${notificationCount} unread` : ""}`}
            data-shortcut-tip={zh ? "通知中心" : "Notification center"}
            data-shortcut-keys="G then N"
            data-shortcut-id="chord-notifications"
          >
            <UiBellIcon size={20} />
            <NotificationBadge count={notificationCount} enabled={showNotificationBadge} />
          </button>
        );
      case "builtin:desktop-widget":
        if (!widget) return null;
        return (
          <IconButton
            className="df-extension-header-launcher"
            data-plugin="desktop-widget"
            label={zh ? "桌面小组件" : "Desktop widget"}
            icon={<UiLayoutTemplateIcon size={20} />}
            {...(editing || !widget ? {} : launcherMenu("official:desktop-widget", [{
              type: "action",
              label: zh ? "关闭小组件" : "Close widget",
              action: () => { void widget.close().catch(() => setError(zh ? "无法关闭小组件" : "Could not close the widget")); },
            }]))}
            onClick={() => {
              if (editing || !widget) return;
              void widget.open().catch(() => setError(zh ? "无法打开小组件" : "Could not open the widget"));
            }}
          />
        );
      case "builtin:add-plugins":
        return (
          <IconButton
            className="df-extension-header-launcher"
            label={zh ? "添加插件" : "Add plugins"}
            data-shortcut-tip={zh ? "添加插件" : "Add plugins"}
            data-shortcut-keys="G then P"
            data-shortcut-id="chord-plugins"
            icon={<UiPlusIcon size={20} />}
            onClick={() => { if (!editing) onAddPlugins(); }}
          />
        );
      case "builtin:settings":
        return (
          <button
            className="df-user-avatar"
            type="button"
            onClick={() => { if (!editing) onOpenSettings(); }}
            aria-label={zh ? "设置" : "Settings"}
            data-shortcut-tip={zh ? "设置" : "Settings"}
            data-shortcut-keys="Ctrl/Cmd+,"
            data-shortcut-id="open-settings"
          >
            <UiSettingsIcon size={20} />
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <div
        className="df-toolbar-flow"
        role={editing ? "list" : "toolbar"}
        aria-label={zh ? "工作区工具栏" : "Workspace toolbar"}
        {...headerMenu}
      >
        {displayedItems.map((itemId, index) => {
          const content = renderItemContent(itemId);
          if (content === null) return null;
          const kind = toolbarItemKind(itemId);
          const pluginName = isPluginToolbarItem(itemId)
            ? pages.get(pluginOwnerFromToolbarItem(itemId)!)?.name
            : undefined;
          const removable = editing;
          return (
            <div
              key={itemId}
              className="df-toolbar-item"
              data-navo-toolbar-item={itemId}
              data-toolbar-kind={kind}
              role={editing ? "listitem" : undefined}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? toolbarItemLabel(itemId, lang, pluginName) : undefined}
              onKeyDown={editing ? (event) => {
                if (event.key === "ArrowLeft" && index > 0) {
                  event.preventDefault();
                  onChangeLayout(moveToolbarItem(layout, index, index - 1));
                } else if (event.key === "ArrowRight" && index < layout.items.length - 1) {
                  event.preventDefault();
                  onChangeLayout(moveToolbarItem(layout, index, index + 1));
                } else if ((event.key === "Delete" || event.key === "Backspace") && removable) {
                  event.preventDefault();
                  onChangeLayout(removeToolbarItem(layout, itemId));
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  onEditingChange(false);
                }
              } : undefined}
            >
              {content}
            </div>
          );
        })}
        {error && <p className="df-extension-view-error" role="alert">{error}</p>}
      </div>
      {announcement}
      {editing && (
        <Suspense fallback={null}>
          <ToolbarCustomizeDrawer
            lang={lang}
            layout={layout}
            plugins={pluginChoices}
            initialArea={initialArea}
            groups={snapshot.taskGroups}
            readingEnabled={readingEnabled}
            habitsEnabled={habitsEnabled}
            resolved={resolved}
            settings={settings}
            accountScope={accountScope}
            saveSettings={onSaveSettings}
            onDone={() => onEditingChange(false)}
          />
        </Suspense>
      )}
    </>
  );
}
