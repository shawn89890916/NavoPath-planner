import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Language, TaskPaneSide, ToolbarItemId } from "../types";
import { BUILTIN_TOOLBAR_ITEM_IDS, createUtilityItemId, TOOLBAR_DND_MIME, toolbarItemLabel } from "../toolbar/toolbarModel";
import { Button } from "./UiPrimitives";
import { SettingSegments } from "./SettingsControls";
import {
  UiBellIcon,
  UiGripVerticalIcon,
  UiHistoryIcon,
  UiLayoutTemplateIcon,
  UiPanelLeftOpenIcon,
  UiPanelRightOpenIcon,
  UiPlusIcon,
  UiSearchIcon,
  UiSettingsIcon,
  UiSlidersIcon,
  UiZapIcon,
} from "./UiIcons";
import "./ToolbarCustomizeDrawer.css";

export interface ToolbarPluginChoice {
  owner: string;
  itemId: `plugin:${string}`;
  name: string;
  icon: ReactNode;
}

function BuiltinChipIcon({ id }: { id: ToolbarItemId }) {
  switch (id) {
    case "builtin:activity-history": return <UiHistoryIcon size={15} />;
    case "builtin:task-pane-side": return <UiPanelRightOpenIcon size={15} />;
    case "builtin:search": return <UiSearchIcon size={15} />;
    case "builtin:notifications": return <UiBellIcon size={15} />;
    case "builtin:desktop-widget": return <UiLayoutTemplateIcon size={15} />;
    case "builtin:add-plugins": return <UiPlusIcon size={15} />;
    case "builtin:settings": return <UiSettingsIcon size={15} />;
    case "builtin:workspace-switcher":
    case "builtin:brand":
    case "builtin:save-status":
    case "builtin:update-cta":
      return <UiSlidersIcon size={15} />;
    default:
      return <UiZapIcon size={15} />;
  }
}

export function ToolbarCustomizeDrawer({
  lang,
  items,
  plugins,
  taskPaneSide,
  localOnly,
  onChangeTaskPaneSide,
  onAddItem,
  onRemoveItem,
  onReset,
  onDone,
}: {
  lang: Language;
  items: readonly ToolbarItemId[];
  plugins: readonly ToolbarPluginChoice[];
  taskPaneSide: TaskPaneSide;
  localOnly: boolean;
  onChangeTaskPaneSide: (side: TaskPaneSide) => void;
  onAddItem: (itemId: ToolbarItemId) => void;
  onRemoveItem: (itemId: ToolbarItemId) => void;
  onReset: () => void;
  onDone: () => void;
}) {
  const zh = lang === "zh";
  const [dropActive, setDropActive] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onDone();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onDone]);

  const present = new Set<ToolbarItemId>(items);
  const availableBuiltins = BUILTIN_TOOLBAR_ITEM_IDS.filter((id) => !present.has(id));
  const availablePlugins = plugins.filter((plugin) => !present.has(plugin.itemId));
  const settingsRemoved = !present.has("builtin:settings");

  const startDrag = (event: React.DragEvent<HTMLButtonElement>, itemId: ToolbarItemId) => {
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(TOOLBAR_DND_MIME, itemId);
    event.dataTransfer.setData("text/plain", itemId);
  };

  const handleDrawerDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropActive(false);
    const draggedId = event.dataTransfer.getData(TOOLBAR_DND_MIME) || event.dataTransfer.getData("text/plain");
    if (draggedId && draggedId !== "builtin:brand" && present.has(draggedId as ToolbarItemId)) {
      onRemoveItem(draggedId as ToolbarItemId);
    }
  };

  const utilities: Array<{ kind: "flex" | "fixed" | "divider"; label: string }> = [
    { kind: "flex", label: zh ? "弹性空白" : "Flexible space" },
    { kind: "fixed", label: zh ? "固定间距" : "Fixed space" },
    { kind: "divider", label: zh ? "竖向分隔线" : "Divider" },
  ];

  const drawer = (
    <section
      className="df-toolbar-drawer"
      role="dialog"
      aria-label={zh ? "自定义工具栏" : "Customize toolbar"}
      data-drop-active={dropActive || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false);
      }}
      onDrop={handleDrawerDrop}
    >
      <header className="df-toolbar-drawer-head">
        <div className="df-toolbar-drawer-title">
          <h2>{zh ? "自定义工具栏" : "Customize toolbar"}</h2>
          <span className="df-toolbar-drawer-sync">
            {localOnly
              ? (zh ? "仅本机保存（已关闭云同步）" : "Saved on this device only")
              : (zh ? "已同步到云端" : "Synced to cloud")}
          </span>
        </div>
        <SettingSegments<TaskPaneSide>
          value={taskPaneSide}
          ariaLabel={zh ? "任务区位置" : "Task pane side"}
          onChange={onChangeTaskPaneSide}
          options={[
            { value: "left", label: zh ? "任务区在左" : "Left", icon: <UiPanelLeftOpenIcon size={14} /> },
            { value: "right", label: zh ? "任务区在右" : "Right", icon: <UiPanelRightOpenIcon size={14} /> },
          ]}
        />
        <div className="df-toolbar-drawer-actions">
          <Button variant="ghost" onClick={onReset}>{zh ? "恢复默认" : "Reset"}</Button>
          <Button variant="primary" onClick={onDone}>{zh ? "完成" : "Done"}</Button>
        </div>
      </header>

      {settingsRemoved && (
        <p className="df-toolbar-drawer-notice" role="status">
          {zh
            ? "已移除「设置」按钮。你仍可通过命令面板、快捷键或右键点击顶栏打开设置并恢复工具栏。"
            : "The Settings button is hidden. You can still open Settings or restore the toolbar via the command palette, shortcut, or header right-click menu."}
        </p>
      )}

      <p className="df-toolbar-drawer-hint">
        {zh
          ? "拖拽元素到顶栏指定位置，或选中后按 Enter 添加；将顶栏按钮拖回此处即可移除。"
          : "Drag items onto the toolbar or press Enter to add them. Drag toolbar items back here to remove them."}
      </p>

      <div className="df-toolbar-drawer-section">
        <h3>{zh ? "原生工具" : "Built-in tools"}</h3>
        {availableBuiltins.length === 0 ? (
          <p className="df-toolbar-palette-empty">{zh ? "全部原生工具已在顶栏中。" : "All built-in tools are on the toolbar."}</p>
        ) : (
          <div className="df-toolbar-palette-grid">
            {availableBuiltins.map((id) => (
              <button
                key={id}
                type="button"
                className="df-toolbar-palette-chip"
                draggable
                onDragStart={(event) => startDrag(event, id)}
                onClick={() => onAddItem(id)}
              >
                <UiGripVerticalIcon size={13} />
                <BuiltinChipIcon id={id} />
                <span>{toolbarItemLabel(id, lang)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="df-toolbar-drawer-section">
        <h3>{zh ? "插件入口" : "Plugins"}</h3>
        {availablePlugins.length === 0 ? (
          <p className="df-toolbar-palette-empty">{zh ? "没有未显示的已启用插件。" : "No hidden plugin entries."}</p>
        ) : (
          <div className="df-toolbar-palette-grid">
            {availablePlugins.map((plugin) => (
              <button
                key={plugin.itemId}
                type="button"
                className="df-toolbar-palette-chip"
                draggable
                onDragStart={(event) => startDrag(event, plugin.itemId)}
                onClick={() => onAddItem(plugin.itemId)}
              >
                <UiGripVerticalIcon size={13} />
                {plugin.icon}
                <span>{plugin.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="df-toolbar-drawer-section">
        <h3>{zh ? "排版元素" : "Spacing & dividers"}</h3>
        <div className="df-toolbar-palette-grid">
          {utilities.map(({ kind, label }) => {
            const create = () => createUtilityItemId(kind, items);
            return (
              <button
                key={kind}
                type="button"
                className="df-toolbar-palette-chip"
                draggable
                onDragStart={(event) => startDrag(event, create())}
                onClick={() => onAddItem(create())}
              >
                <UiGripVerticalIcon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );

  return typeof document !== "undefined" ? createPortal(drawer, document.body) : drawer;
}
