import { Suspense, lazy, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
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
  insertToolbarItem,
  isPluginToolbarItem,
  moveToolbarItem,
  pluginOwnerFromToolbarItem,
  reconcileToolbarLayout,
  removeToolbarItem,
  TOOLBAR_DND_MIME,
  toolbarItemLabel,
  toPluginToolbarItemId,
} from "../toolbar/toolbarModel";
import { IconButton } from "./UiPrimitives";
import {
  UiBellIcon,
  UiHistoryIcon,
  UiLayoutTemplateIcon,
  UiPanelLeftOpenIcon,
  UiPanelRightOpenIcon,
  UiPlusIcon,
  UiSearchIcon,
  UiSettingsIcon,
  UiSlidersIcon,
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
  settings: Pick<Settings, "taskPaneSide" | "toolbarLayout">;
  onSaveSettings: (patch: Partial<Settings>) => void | Promise<unknown>;
  editing: boolean;
  brandControl: ReactNode;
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
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onEditingChange: (editing: boolean) => void;
}

export function WorkspaceToolbar({
  lang,
  accountScope,
  settings,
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
  onOpenNotifications,
  onOpenSettings,
  onEditingChange,
}: WorkspaceToolbarProps) {
  const zh = lang === "zh";
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const [error, setError] = useState("");
  const [, setLayoutTick] = useState(0);
  useEffect(() => subscribeLocalLayout(() => setLayoutTick((tick) => tick + 1)), []);
  const { localOnly, taskPaneSide, toolbarLayout } = resolveWorkspaceLayout(settings, accountScope);
  const onChangeLayout = (next: ToolbarLayoutConfig) => {
    updateWorkspaceLayout({ toolbarLayout: next }, { accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };
  const onChangeTaskPaneSide = (side: TaskPaneSide) => {
    updateWorkspaceLayout({ taskPaneSide: side }, { accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };
  const [dragItemId, setDragItemId] = useState<ToolbarItemId | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: ToolbarItemId; side: "before" | "after" } | null>(null);
  const menus = useMenuBindings();
  const launcherMenu = useLauncherMenu(lang, onPluginSettings, setError);

  const { pages, owners } = getAppHeaderPlugins(snapshot);
  const activePluginOwners = [...owners];
  const layout = reconcileToolbarLayout(toolbarLayout, activePluginOwners, snapshot.preferences.headerOrder);

  const pluginChoices: ToolbarPluginChoice[] = activePluginOwners.flatMap((owner) => {
    const page = pages.get(owner);
    const installed = snapshot.preferences.installed[owner];
    const itemId = toPluginToolbarItemId(owner);
    if (!page || !installed || !itemId) return [];
    const status = snapshot.launcherStatus[owner];
    return [{
      owner,
      itemId,
      name: status?.label || page.name,
      icon: <PluginLauncherIcon item={installed} catalog={snapshot.catalog} size={15} status={status} />,
    }];
  });

  const handleReset = () => {
    resetWorkspaceToolbarLayout({ accountScope, saveSettings: onSaveSettings });
    setLayoutTick((tick) => tick + 1);
  };

  const toolbarContextItems = (): ContextMenuItem[] => [
    {
      type: "action",
      label: editing ? (zh ? "完成工具栏编辑" : "Done customizing toolbar") : (zh ? "自定义工具栏" : "Customize toolbar"),
      icon: UiSlidersIcon,
      action: () => onEditingChange(!editing),
    },
    {
      type: "action",
      label: taskPaneSide === "right"
        ? (zh ? "将任务区移至左侧" : "Move task pane to left")
        : (zh ? "将任务区移至右侧" : "Move task pane to right"),
      icon: taskPaneSide === "right" ? UiPanelLeftOpenIcon : UiPanelRightOpenIcon,
      action: () => onChangeTaskPaneSide(taskPaneSide === "right" ? "left" : "right"),
    },
    { type: "separator" },
    {
      type: "action",
      label: zh ? "恢复默认工具栏" : "Reset toolbar",
      action: handleReset,
    },
  ];

  const headerMenu = menus?.bind(toolbarContextItems, undefined, { focusable: false });

  const handleDropOnItem = (event: React.DragEvent<HTMLDivElement>, targetId: ToolbarItemId, targetIndex: number) => {
    event.preventDefault();
    event.stopPropagation();
    const rawId = event.dataTransfer.getData(TOOLBAR_DND_MIME) || event.dataTransfer.getData("text/plain");
    const rect = event.currentTarget.getBoundingClientRect();
    const insertAfter = event.clientX > rect.left + rect.width / 2;
    const targetPos = insertAfter ? targetIndex + 1 : targetIndex;
    setDragItemId(null);
    setDropTarget(null);
    if (!rawId) return;
    const draggedId = rawId as ToolbarItemId;
    const existingIndex = layout.items.indexOf(draggedId);
    if (existingIndex >= 0) {
      const adjusted = existingIndex < targetPos ? targetPos - 1 : targetPos;
      onChangeLayout(moveToolbarItem(layout, existingIndex, Math.max(0, Math.min(layout.items.length - 1, adjusted))));
    } else {
      onChangeLayout(insertToolbarItem(layout, draggedId, targetPos));
    }
  };

  const handleDropOnFlow = (event: React.DragEvent<HTMLDivElement>) => {
    if (!editing) return;
    event.preventDefault();
    const rawId = event.dataTransfer.getData(TOOLBAR_DND_MIME) || event.dataTransfer.getData("text/plain");
    setDragItemId(null);
    setDropTarget(null);
    if (!rawId) return;
    const draggedId = rawId as ToolbarItemId;
    if (!layout.items.includes(draggedId)) {
      onChangeLayout(insertToolbarItem(layout, draggedId, layout.items.length));
    }
  };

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
        { type: "action", label: zh ? "自定义工具栏" : "Customize toolbar", icon: UiSlidersIcon, action: () => onEditingChange(true) },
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
        return brandControl;
      case "builtin:workspace-switcher":
        return workspaceSwitcher;
      case "builtin:activity-history":
        return (
          <IconButton
            className="df-extension-header-launcher"
            label={zh ? "活动历史" : "Activity history"}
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
        return (
          <span className="df-workspace-save-feedback" role="status" aria-live="polite" data-save-phase={savePhase}>
            {saveStatusText || (editing ? (zh ? "保存状态" : "Save status") : "")}
          </span>
        );
      case "builtin:update-cta":
        if (typeof window !== "undefined" && window.desktopApi) {
          return <Suspense fallback={null}><DesktopUpdateAction lang={lang} /></Suspense>;
        }
        return <Suspense fallback={null}><WebDownloadCta lang={lang} /></Suspense>;
      case "builtin:search":
        return (
          <button
            className="df-user-avatar"
            type="button"
            onClick={() => { if (!editing) onOpenSearch(); }}
            aria-label={zh ? "搜索" : "Search"}
          >
            <UiSearchIcon size={20} />
          </button>
        );
      case "builtin:notifications":
        return (
          <button
            className={`df-user-avatar df-proactive-notification-button${showNotificationBadge && notificationCount ? " has-unread" : ""}`}
            type="button"
            onClick={() => { if (!editing) onOpenNotifications(); }}
            aria-label={zh ? `通知中心${notificationCount ? `，${notificationCount} 条未读` : ""}` : `Notification center${notificationCount ? `, ${notificationCount} unread` : ""}`}
            title={zh ? "通知中心" : "Notification center"}
          >
            <UiBellIcon size={20} />
            <NotificationBadge count={notificationCount} enabled={showNotificationBadge} />
          </button>
        );
      case "builtin:desktop-widget":
        if (!widget && !editing) return null;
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
        onDragOver={editing ? (event) => event.preventDefault() : undefined}
        onDrop={editing ? handleDropOnFlow : undefined}
      >
        {layout.items.map((itemId, index) => {
          const content = renderItemContent(itemId);
          if (content === null && !editing) return null;
          const kind = toolbarItemKind(itemId);
          const pluginName = isPluginToolbarItem(itemId)
            ? pages.get(pluginOwnerFromToolbarItem(itemId)!)?.name
            : undefined;
          const removable = editing && itemId !== "builtin:brand";
          return (
            <div
              key={itemId}
              className="df-toolbar-item"
              data-navo-toolbar-item={itemId}
              data-toolbar-kind={kind}
              data-dragging={dragItemId === itemId || undefined}
              data-drop-side={dropTarget?.id === itemId && dragItemId !== itemId ? dropTarget.side : undefined}
              role={editing ? "listitem" : undefined}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? toolbarItemLabel(itemId, lang, pluginName) : undefined}
              draggable={editing}
              onDragStart={editing ? (event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(TOOLBAR_DND_MIME, itemId);
                event.dataTransfer.setData("text/plain", itemId);
                setDragItemId(itemId);
              } : undefined}
              onDragOver={editing ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                const side = event.clientX > rect.left + rect.width / 2 ? "after" : "before";
                setDropTarget({ id: itemId, side });
              } : undefined}
              onDragLeave={editing ? () => setDropTarget((current) => current?.id === itemId ? null : current) : undefined}
              onDrop={editing ? (event) => handleDropOnItem(event, itemId, index) : undefined}
              onDragEnd={editing ? () => { setDragItemId(null); setDropTarget(null); } : undefined}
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
              {removable && (
                <button
                  type="button"
                  className="df-toolbar-remove"
                  aria-label={zh ? `移除${toolbarItemLabel(itemId, lang, pluginName)}` : `Remove ${toolbarItemLabel(itemId, lang, pluginName)}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onChangeLayout(removeToolbarItem(layout, itemId));
                  }}
                >
                  ×
                </button>
              )}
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
            items={layout.items}
            plugins={pluginChoices}
            taskPaneSide={taskPaneSide}
            localOnly={localOnly}
            onChangeTaskPaneSide={onChangeTaskPaneSide}
            onAddItem={(itemId) => onChangeLayout(insertToolbarItem(layout, itemId, layout.items.length))}
            onRemoveItem={(itemId) => onChangeLayout(removeToolbarItem(layout, itemId))}
            onReset={handleReset}
            onDone={() => onEditingChange(false)}
          />
        </Suspense>
      )}
    </>
  );
}
