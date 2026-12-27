import { insertionIndex } from "../toolbar/useOrderPreview";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  Language,
  Settings,
  TaskPaneActionId,
  TaskPaneSectionId,
  ToolbarItemId,
  ToolbarLayoutConfig,
} from "../types";
import {
  BUILTIN_TOOLBAR_ITEM_IDS,
  createDefaultToolbarLayout,
  createUtilityItemId,
  insertToolbarItem,
  removeToolbarItem,
  toolbarItemLabel,
} from "../toolbar/toolbarModel";
import { PRODUCT_ICON_SRC } from "../WorkspacePresentation";
import { Button } from "./UiPrimitives";
import { SegmentedControl } from "./SegmentedControl";
import { usePointerReorder, type ReorderInsertion } from "../usePointerReorder";
import {
  controls,
  defaultWorkspace,
  normalizeTaskPane,
  normalizeTimeline,
  reorder,
  toggleHidden,
  workspaceItemLabel,
} from "../toolbar/workspaceCustomizeModel";
import {
  setLayoutCloudSync,
  updateWorkspaceLayout,
  type ResolvedWorkspaceLayout,
  type WorkspaceLayout,
} from "../toolbar/layoutScope";
import { CustomizeBackdrop, useFloatingPanel } from "./CustomizeBackdrop";
import {
  UiBellIcon,
  UiBookOpenIcon,
  UiCalendarDaysIcon,
  UiChatIcon,
  UiCheckIcon,
  UiDownloadIcon,
  UiFolderIcon,
  UiGripVerticalIcon,
  UiHistoryIcon,
  UiLayoutTemplateIcon,
  UiListChecksIcon,
  UiListIcon,
  UiPanelLeftCloseIcon,
  UiPanelLeftOpenIcon,
  UiPanelRightOpenIcon,
  UiPlusIcon,
  UiRepeatIcon,
  UiSearchIcon,
  UiSettingsIcon,
  UiSparklesIcon,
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
    case "builtin:activity-history":
      return <UiHistoryIcon size={18} />;
    case "builtin:task-pane-side":
      return <UiPanelRightOpenIcon size={18} />;
    case "builtin:search":
      return <UiSearchIcon size={18} />;
    case "builtin:notifications":
      return <UiBellIcon size={18} />;
    case "builtin:desktop-widget":
      return <UiLayoutTemplateIcon size={18} />;
    case "builtin:add-plugins":
      return <UiPlusIcon size={18} />;
    case "builtin:settings":
      return <UiSettingsIcon size={18} />;
    case "builtin:workspace-switcher":
      return <UiPanelLeftOpenIcon size={18} />;
    case "builtin:brand":
      return <img className="df-custom-brand-icon" src={PRODUCT_ICON_SRC} alt="" />;
    case "builtin:save-status":
      return <UiCheckIcon size={18} />;
    case "builtin:update-cta":
      return <UiDownloadIcon size={18} />;
    default:
      return (
        <span className="df-custom-space" data-kind={id.split(":")[1]}>
          {id.startsWith("divider") ? "│" : id.startsWith("spacer:flex") ? "↔" : ""}
        </span>
      );
  }
}

type Area = "toolbar" | "tasks" | "timeline";
type Zone = "toolbar" | "task-action" | "task-section" | "timeline" | "intent";
type Row = {
  id: string;
  zone: Zone;
  label: string;
  icon: ReactNode;
  checked: boolean;
  toggle?: () => void;
  move?: (index: number) => void;
  order?: string[];
};
type Source = { row: Row; fromPalette?: boolean };

function wrapperRect(el: HTMLElement): DOMRect | null {
  const target = (el.firstElementChild as HTMLElement | null) ?? el;
  const r = target.getBoundingClientRect();
  return r.width > 0 || r.height > 0 ? r : null;
}

function locate(event: PointerEvent, { row, fromPalette }: Source): ReorderInsertion {
  const { clientX: x, clientY: y } = event;
  const hit = document.elementFromPoint(x, y);
  if (row.checked && row.toggle) {
    if (hit?.closest(".df-customize-backdrop")) return { id: "remove", position: "after" };
    if (!fromPalette && hit?.closest(".df-toolbar-drawer")) return { id: "remove", position: "after" };
  }
  if (row.zone === "toolbar") {
    const flow = hit?.closest(".df-toolbar-flow");
    if (!flow) return null;
    const nodes = [...flow.querySelectorAll<HTMLElement>("[data-navo-toolbar-item]")].filter((el) => el.offsetWidth);
    const next = nodes.find((el) => {
      const r = el.getBoundingClientRect();
      const shift = parseFloat(getComputedStyle(el).translate) || 0;
      return x < r.left - shift + r.width / 2;
    });
    return { id: (next ?? nodes.at(-1))?.dataset.navoToolbarItem ?? "end", position: next ? "before" : "after" };
  }
  if (row.zone === "task-action") {
    const header = hit?.closest('[data-navo-region="task-pane"] .df-panel-title');
    if (!header) return null;
    const nodes = [...header.querySelectorAll<HTMLElement>("[data-custom-action]")].filter((el) => wrapperRect(el));
    const next = nodes.find((el) => {
      const r = wrapperRect(el)!;
      return x < r.left + r.width / 2;
    });
    return { id: (next ?? nodes.at(-1))?.dataset.customAction ?? "end", position: next ? "before" : "after" };
  }
  if (row.zone === "task-section") {
    const list = hit?.closest(".df-candidate-list");
    if (!list) return null;
    const nodes = [...list.querySelectorAll<HTMLElement>("[data-custom-section]")].filter((el) => wrapperRect(el));
    const next = nodes.find((el) => {
      const r = wrapperRect(el)!;
      return y < r.top + r.height / 2;
    });
    return { id: (next ?? nodes.at(-1))?.dataset.customSection ?? "end", position: next ? "before" : "after" };
  }
  if (row.zone === "timeline") {
    return hit?.closest('[data-navo-region="timeline-pane"]') ? { id: row.id, position: "after" } : null;
  }
  if (row.zone === "intent") {
    return hit?.closest('[data-navo-region="task-pane"]') ? { id: "intent", position: "after" } : null;
  }
  return null;
}

export function ToolbarCustomizeDrawer({
  lang,
  layout,
  plugins,
  resolved,
  settings,
  accountScope,
  saveSettings,
  onDone,
  initialArea = "toolbar",
  groups = [],
  readingEnabled,
  habitsEnabled,
}: {
  lang: Language;
  layout: ToolbarLayoutConfig;
  plugins: readonly ToolbarPluginChoice[];
  resolved: ResolvedWorkspaceLayout;
  settings: WorkspaceLayout;
  accountScope: string;
  saveSettings: (patch: Partial<Settings>) => void | Promise<unknown>;
  onDone: () => void;
  initialArea?: Area;
  groups?: readonly { id: string; name: string }[];
  readingEnabled?: boolean;
  habitsEnabled?: boolean;
}) {
  const zh = lang === "zh";
  const [area, setArea] = useState<Area>(initialArea);
  const { panel, title } = useFloatingPanel(resolved.taskPaneSide === "right");
  const options = { accountScope, saveSettings };
  const save = (patch: WorkspaceLayout) => updateWorkspaceLayout(patch, options);
  const toolbar = (toolbarLayout: ToolbarLayoutConfig) => save({ toolbarLayout });
  const { items } = layout;

  // Keep unchecked tools in their original palette slots for this edit session.
  const slots = useRef<ToolbarItemId[]>([]);
  const visible = new Set(items);
  const ordered = [...items];
  for (const [index, id] of slots.current.entries()) {
    if (!visible.has(id) && (id.startsWith("builtin:") || plugins.some((p) => p.itemId === id))) {
      ordered.splice(index, 0, id);
    }
  }
  useLayoutEffect(() => {
    slots.current = ordered;
  });
  const restoreIndex = (id: ToolbarItemId) => {
    const slot = ordered.indexOf(id);
    return slot < 0 ? items.length : ordered.slice(0, slot).filter((item) => visible.has(item)).length;
  };

  const defaults = createDefaultToolbarLayout(plugins.map((plugin) => plugin.owner));
  const pluginIds = groups.map((group) => `plugin-group:${group.id}` as const);
  const task = normalizeTaskPane(resolved.taskPaneLayout, pluginIds);
  const timeline = normalizeTimeline(resolved.timelineLayout);

  const tool = (id: ToolbarItemId): Row => {
    const plugin = plugins.find((p) => p.itemId === id);
    const checked = items.includes(id);
    return {
      id,
      zone: "toolbar",
      checked,
      label: toolbarItemLabel(id, lang, plugin?.name),
      icon: plugin?.icon ?? <BuiltinChipIcon id={id} />,
      toggle:
        checked && id === "builtin:brand"
          ? undefined
          : () => toolbar(checked ? removeToolbarItem(layout, id) : insertToolbarItem(layout, id, restoreIndex(id))),
      order: items,
      move: checked ? (to) => toolbar({ ...layout, items: reorder(items, items.indexOf(id), to) }) : undefined,
    };
  };

  const tools = [...new Set([...ordered, ...BUILTIN_TOOLBAR_ITEM_IDS, ...plugins.map((p) => p.itemId)])]
    .filter((id) => !/^(spacer|divider):/.test(id))
    .map(tool);
  const spaces = (["fixed", "flex", "divider"] as const).map((kind) => tool(createUtilityItemId(kind, items)));

  const icons: Record<string, typeof UiListIcon> = {
    ordinary: UiListIcon,
    reading: UiBookOpenIcon,
    habits: UiRepeatIcon,
    "group-by-project": UiFolderIcon,
    "completed-toggle": UiListChecksIcon,
    "ai-plan": UiSparklesIcon,
    "collapse-panel": UiPanelLeftCloseIcon,
    "view-switch": UiCalendarDaysIcon,
    "add-fab": UiPlusIcon,
    "ai-fab": UiChatIcon,
  };

  function makeRows<T extends string>(
    zone: Zone,
    order: T[],
    hidden: T[],
    hide: (ids: T[]) => void,
    sort?: (ids: T[]) => void,
  ): Row[] {
    return order.map((id) => {
      const Icon = icons[id] ?? UiZapIcon;
      return {
        id,
        zone,
        order,
        label: workspaceItemLabel(id, lang, groups),
        icon: <Icon size={18} />,
        checked: !hidden.includes(id),
        toggle: id === "ordinary" ? undefined : () => hide(toggleHidden(hidden, id)),
        move: sort ? (index) => sort(reorder(order, order.indexOf(id), index)) : undefined,
      };
    });
  }

  const enabled = new Set<TaskPaneSectionId>(["ordinary", ...pluginIds]);
  if (readingEnabled) enabled.add("reading");
  if (habitsEnabled) enabled.add("habits");

  const sections = makeRows(
    "task-section",
    task.sectionOrder,
    task.hiddenSections,
    (hiddenSections) => save({ taskPaneLayout: { ...task, hiddenSections } }),
    (sectionOrder) => save({ taskPaneLayout: { ...task, sectionOrder } }),
  ).filter((row) => enabled.has(row.id as TaskPaneSectionId));

  const actions = makeRows(
    "task-action",
    task.actionOrder,
    task.hiddenActions,
    (hiddenActions) => save({ taskPaneLayout: { ...task, hiddenActions } }),
    (actionOrder) => save({ taskPaneLayout: { ...task, actionOrder } }),
  );

  const switches = makeRows(
    "timeline",
    controls,
    timeline.hiddenControls,
    (hiddenControls) => save({ timelineLayout: { ...timeline, hiddenControls } }),
  );

  const intent: Row = {
    id: "intent",
    zone: "intent",
    label: workspaceItemLabel("intent", lang),
    icon: <UiCalendarDaysIcon size={18} />,
    checked: resolved.showIntentFilterBar === true,
    toggle: () => save({ showIntentFilterBar: resolved.showIntentFilterBar !== true }),
  };

  const all = [...tools, ...spaces, ...sections, ...actions, ...switches, intent];

  const pointer = usePointerReorder<Source>({
    selector: "[data-custom-row]",
    attrName: "customRow",
    getId: (source) => source.row.id,
    locate,
    onReorder(id, target, position) {
      const row = all.find((item) => item.id === id);
      if (!row) return;
      if (target === "remove") {
        if (row.checked) row.toggle?.();
        return;
      }
      if (row.zone === "toolbar") {
        const from = items.indexOf(id as ToolbarItemId);
        const to = insertionIndex(items, id, { id: target, position });
        if (from < 0) toolbar(insertToolbarItem(layout, id as ToolbarItemId, to));
        else if (target !== id) row.move?.(to);
        return;
      }
      if (row.zone === "task-action") {
        const to = insertionIndex(task.actionOrder, id, { id: target, position });
        const nextOrder = target !== id ? reorder(task.actionOrder, task.actionOrder.indexOf(id as TaskPaneActionId), to) : task.actionOrder;
        const nextHidden = task.hiddenActions.filter((entry) => entry !== id);
        save({ taskPaneLayout: { ...task, actionOrder: nextOrder, hiddenActions: nextHidden } });
        return;
      }
      if (row.zone === "task-section") {
        const to = insertionIndex(task.sectionOrder, id, { id: target, position });
        const nextOrder = target !== id ? reorder(task.sectionOrder, task.sectionOrder.indexOf(id as TaskPaneSectionId), to) : task.sectionOrder;
        const nextHidden = task.hiddenSections.filter((entry) => entry !== id);
        save({ taskPaneLayout: { ...task, sectionOrder: nextOrder, hiddenSections: nextHidden } });
        return;
      }
      if ((row.zone === "timeline" || row.zone === "intent") && !row.checked) {
        row.toggle?.();
      }
    },
  });

  const { drag, insertion } = pointer;
  const removing = insertion?.id === "remove";

  const latest = useRef({ all, pointer, onDone });
  latest.current = { all, pointer, onDone };

  useEffect(() => {
    if (typeof document === "undefined") return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const down = (event: PointerEvent) => {
      latest.current.pointer.suppressedRef.current = false;
      const target = event.target as Element;
      if (!target.closest(".df-app")) return;
      event.stopPropagation();
      const source = target.closest<HTMLElement>(
        ".df-toolbar-item, [data-custom-action] > *, .df-task-group-header, .df-intent-tabs, .df-view-switch-vertical, .df-add-fab, .df-ai-fab",
      );
      if (!source) return;
      const id = source.matches(".df-intent-tabs")
        ? "intent"
        : (source.dataset.navoToolbarItem ??
          source.closest<HTMLElement>("[data-custom-action]")?.dataset.customAction ??
          source.closest<HTMLElement>("[data-custom-section]")?.dataset.customSection ??
          controls.find((control) =>
            source.classList.contains(control === "view-switch" ? "df-view-switch-vertical" : "df-" + control),
          ));
      const row = latest.current.all.find((item) => item.id === id);
      if (row) latest.current.pointer.beginDrag(event, { row, fromPalette: false }, source);
    };
    const block = (event: Event) => {
      if ((event.target as Element).closest(".df-app")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Tab" && panel.current) {
        const buttons = panel.current.querySelectorAll<HTMLElement>("button:not([disabled]):not([tabindex='-1'])");
        const first = buttons[0],
          last = buttons[buttons.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last) || document.activeElement === panel.current) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const current = latest.current;
      if (current.pointer.drag) {
        current.pointer.suppressedRef.current = true;
        current.pointer.cancelDrag();
      } else current.onDone();
    };
    window.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", block, true);
    document.addEventListener("dragstart", block, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("click", block, true);
      document.removeEventListener("dragstart", block, true);
      previous?.focus();
    };
  }, [panel]);

  useLayoutEffect(() => {
    if (!insertion || !drag || removing) return;
    const zone = drag.item.row.zone;
    let node: HTMLElement | undefined;
    if (zone === "toolbar") {
      node = [...document.querySelectorAll<HTMLElement>(".df-toolbar-item")].find(
        (el) => el.dataset.navoToolbarItem === insertion.id,
      );
    } else if (zone === "task-action") {
      node = [...document.querySelectorAll<HTMLElement>("[data-custom-action]")].find(
        (el) => el.dataset.customAction === insertion.id,
      );
    } else if (zone === "task-section") {
      node = [...document.querySelectorAll<HTMLElement>("[data-custom-section]")].find(
        (el) => el.dataset.customSection === insertion.id,
      );
    }
    if (!node) return;
    node.dataset.gap = insertion.position;
    return () => {
      delete node.dataset.gap;
    };
  }, [drag, insertion, removing]);

  function renderTile(row: Row) {
    const canDrag = row.zone === "toolbar" || row.zone === "task-action" || row.zone === "task-section" || row.zone === "timeline" || row.zone === "intent";
    const handle = canDrag ? (event: React.PointerEvent) => pointer.beginDrag(event, { row, fromPalette: true }) : undefined;
    return (
      <div
        key={row.id}
        data-custom-row={row.id}
        data-active={row.checked || undefined}
        onKeyDown={(event) => {
          if (!row.move || !row.order || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          const step = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1;
          let index = row.order.indexOf(row.id) + step;
          while (row.order[index] && !all.some((item) => item.id === row.order![index])) index += step;
          if (row.order[index]) row.move(index);
        }}
      >
        <Button
          variant="ghost"
          aria-label={row.label}
          aria-pressed={row.checked}
          aria-disabled={!row.toggle}
          onPointerDown={handle}
          onClick={(event) => {
            if (!pointer.suppressedRef.current || !event.detail) row.toggle?.();
          }}
        >
          {row.icon}
          <span>{row.label}</span>
        </Button>
      </div>
    );
  }

  const name = zh ? "自定义图标" : "Customize icons";
  const content = (
    <>
      <CustomizeBackdrop />
      <div className="df-toolbar-drawer" role="dialog" tabIndex={-1} aria-label={name} ref={panel}>
        <header {...title}>
          <UiGripVerticalIcon size={16} />
          <strong>{name}</strong>
          <Button variant="ghost" onClick={onDone}>
            {zh ? "完成" : "Done"}
          </Button>
        </header>
        <SegmentedControl<Area>
          label={zh ? "区域" : "Region"}
          value={area}
          onChange={setArea}
          items={[
            { value: "toolbar", label: zh ? "顶栏" : "Toolbar" },
            { value: "tasks", label: zh ? "任务区" : "Task pane" },
            { value: "timeline", label: zh ? "时间轴" : "Timeline" },
          ]}
        />
        <p className="df-custom-hint">
          {zh ? "拖动图标到对应区域排列，拖回托盘或空白处隐藏" : "Drag icons into place, or drag off to hide"}
        </p>
        <div className="df-custom-scroll" key={area}>
          {area === "toolbar" && (
            <>
              <div className="df-custom-palette">{tools.map(renderTile)}</div>
              <h4>{zh ? "间距与分隔" : "Spaces & dividers"}</h4>
              <div className="df-custom-palette">{spaces.map(renderTile)}</div>
            </>
          )}
          {area === "tasks" && (
            <>
              <h4>{zh ? "标题栏图标" : "Header icons"}</h4>
              <div className="df-custom-palette">
                {actions.map(renderTile)}
                {renderTile(intent)}
              </div>
              <h4>{zh ? "内容模块" : "Sections"}</h4>
              <div className="df-custom-palette">{sections.map(renderTile)}</div>
            </>
          )}
          {area === "timeline" && (
            <>
              <div className="df-custom-palette">{switches.map(renderTile)}</div>
              <h4>{zh ? "任务区位置" : "Task pane position"}</h4>
              <SegmentedControl<"left" | "right">
                label={zh ? "任务区位置" : "Task pane position"}
                value={resolved.taskPaneSide}
                onChange={(taskPaneSide) => save({ taskPaneSide })}
                items={[
                  { value: "left", label: zh ? "左侧" : "Left" },
                  { value: "right", label: zh ? "右侧" : "Right" },
                ]}
              />
            </>
          )}
        </div>
        {area === "toolbar" && (
          <div className="df-custom-preview" aria-label={zh ? "默认顶栏预览" : "Default preview"}>
            <small>{zh ? "默认顶栏" : "Default"}</small>
            {defaults.items.map(tool).map((row) => (
              <span key={row.id} title={row.label}>
                {row.icon}
              </span>
            ))}
          </div>
        )}
        <footer>
          <Button
            variant="ghost"
            aria-pressed={!resolved.localOnly}
            onClick={() => setLayoutCloudSync(resolved.localOnly, { ...options, currentSettings: settings })}
          >
            {resolved.localOnly ? (zh ? "仅本机" : "This device only") : zh ? "云同步" : "Cloud sync"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              slots.current = [];
              save({ ...defaultWorkspace(pluginIds), toolbarLayout: defaults });
            }}
          >
            {zh ? "恢复默认" : "Restore defaults"}
          </Button>
        </footer>
        {!items.includes("builtin:settings") && (
          <small role="status">
            {zh
              ? "已隐藏设置。右键顶栏或从命令面板打开「自定义图标」即可恢复。"
              : "Settings is hidden. Right-click the toolbar or use the command palette to restore it."}
          </small>
        )}
      </div>
      {drag && (
        <div className="df-custom-ghost" data-removing={removing} style={{ left: drag.pointer.x, top: drag.pointer.y }}>
          {drag.item.row.icon}
          {removing
            ? zh
              ? drag.item.row.zone === "toolbar"
                ? "松手移出工具栏"
                : "松手移回图标盘"
              : "Drop to hide"
            : drag.item.row.label}
        </div>
      )}
    </>
  );
  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
