import { previewOrder, insertionIndex } from "../toolbar/useOrderPreview";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Language, Settings, TaskPaneSectionId, ToolbarLayoutConfig, ToolbarItemId } from "../types";
import {
  BUILTIN_TOOLBAR_ITEM_IDS,
  createUtilityItemId,
  createDefaultToolbarLayout,
  insertToolbarItem,
  removeToolbarItem,
  toolbarItemLabel,
} from "../toolbar/toolbarModel";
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
} from "../toolbar/workspaceCustomizeModel";
import {
  setLayoutCloudSync,
  updateWorkspaceLayout,
  type WorkspaceLayout,
  type ResolvedWorkspaceLayout,
} from "../toolbar/layoutScope";
import { CustomizeBackdrop, useFloatingPanel } from "./CustomizeBackdrop";
import {
  UiBookOpenIcon,
  UiListIcon,
  UiListChecksIcon,
  UiFolderIcon,
  UiCheckIcon,
  UiDownloadIcon,
  UiSparklesIcon,
  UiRepeatIcon,
  UiChatIcon,
  UiCalendarDaysIcon,
  UiPanelLeftCloseIcon,
  UiBellIcon,
  UiGripVerticalIcon,
  UiHistoryIcon,
  UiLayoutTemplateIcon,
  UiPanelLeftOpenIcon,
  UiPanelRightOpenIcon,
  UiPlusIcon,
  UiSearchIcon,
  UiSettingsIcon,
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
      return <img src="/navopath-icon.png" alt="" />;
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
type Row = {
  id: string;
  label: string;
  icon: ReactNode;
  checked: boolean;
  toggle?: () => void;
  move?: (index: number) => void;
  order?: string[];
};
type Source = { row: Row; list?: boolean };

function locate(event: PointerEvent, { row, list }: Source): ReorderInsertion {
  const { clientX: x, clientY: y } = event;
  const hit = document.elementFromPoint(x, y);
  if (hit?.closest(".df-customize-backdrop") && row.checked && row.toggle) return { id: "remove", position: "after" };
  if (list) {
    const target = hit?.closest<HTMLElement>("[data-custom-row]");
    const id = target?.dataset.customRow;
    if (!target || !id || !row.order?.includes(id) || row.id === id) return null;
    const rect = target.getBoundingClientRect();
    return { id, position: y < rect.top + rect.height / 2 ? "before" : "after" };
  }
  const flow = hit?.closest(".df-toolbar-flow");
  if (!flow || !row.id.includes(":") || row.id.startsWith("plugin-group:")) return null;
  const nodes = [...flow.querySelectorAll<HTMLElement>("[data-navo-toolbar-item]")].filter((el) => el.offsetWidth);
  const next = nodes.find((el) => {
    const r = el.getBoundingClientRect();
    // Ignore the animated gap when hit-testing the slot.
    const shift = parseFloat(getComputedStyle(el).translate) || 0;
    return x < r.left - shift + r.width / 2;
  });
  return { id: (next ?? nodes.at(-1))?.dataset.navoToolbarItem ?? "end", position: next ? "before" : "after" };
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
  const [area, setArea] = useState(initialArea);
  const [mode, setMode] = useState<"list" | "grid">("list");
  const grid = area === "toolbar" && mode === "grid";
  const { panel, title } = useFloatingPanel(resolved.taskPaneSide === "right");
  const options = { accountScope, saveSettings };
  const save = (patch: WorkspaceLayout) => updateWorkspaceLayout(patch, options);
  const toolbar = (toolbarLayout: ToolbarLayoutConfig) => save({ toolbarLayout });
  const { items } = layout;
  // Keep unchecked tools in their original checklist slots for this edit session.
  // A permanent order for hidden built-ins would change the saved layout format.
  const slots = useRef<ToolbarItemId[]>([]);
  const visible = new Set(items);
  const ordered = [...items];
  for (const [index, id] of slots.current.entries()) {
    if (!visible.has(id) && (id.startsWith("builtin:") || plugins.some(p => p.itemId === id))) {
      ordered.splice(index, 0, id);
    }
  }
  useLayoutEffect(() => { slots.current = ordered; });
  const restoreIndex = (id: ToolbarItemId) => {
    const slot = ordered.indexOf(id);
    return slot < 0 ? items.length : ordered.slice(0, slot).filter(item => visible.has(item)).length;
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
  const tools = [...new Set([...ordered, ...BUILTIN_TOOLBAR_ITEM_IDS, ...plugins.map((p) => p.itemId)])].map(tool);
  const spaces = (["fixed", "flex", "divider"] as const).map((kind) => tool(createUtilityItemId(kind, items)));
  const labels: Record<string, [string, typeof UiListIcon]> = {
    ordinary: [zh ? "常规任务" : "Tasks", UiListIcon],
    reading: [zh ? "阅读" : "Reading", UiBookOpenIcon],
    habits: [zh ? "习惯" : "Habits", UiRepeatIcon],
    "group-by-project": [zh ? "按项目分类" : "Group by project", UiFolderIcon],
    "completed-toggle": [zh ? "已完成筛选" : "Completed filter", UiListChecksIcon],
    "ai-plan": [zh ? "AI 规划今日" : "AI plan today", UiSparklesIcon],
    "collapse-panel": [zh ? "折叠任务区" : "Collapse task pane", UiPanelLeftCloseIcon],
    "view-switch": [zh ? "视图切换" : "View switcher", UiCalendarDaysIcon],
    "add-fab": [zh ? "快速添加" : "Quick add", UiPlusIcon],
    "ai-fab": [zh ? "AI 按钮" : "AI button", UiChatIcon],
  };
  function rows<T extends string>(order: T[], hidden: T[], hide: (ids: T[]) => void, sort?: (ids: T[]) => void): Row[] {
    return order.map((id) => {
      const [label, Icon] = labels[id] ?? [groups.find((group) => `plugin-group:${group.id}` === id)?.name ?? id, UiZapIcon];
      return {
        id,
        order,
        label,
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
  const sections = rows(
    task.sectionOrder,
    task.hiddenSections,
    (hiddenSections) => save({ taskPaneLayout: { ...task, hiddenSections } }),
    (sectionOrder) => save({ taskPaneLayout: { ...task, sectionOrder } }),
  ).filter((row) => enabled.has(row.id as TaskPaneSectionId));
  const actions = rows(
    task.actionOrder,
    task.hiddenActions,
    (hiddenActions) => save({ taskPaneLayout: { ...task, hiddenActions } }),
    (actionOrder) => save({ taskPaneLayout: { ...task, actionOrder } }),
  );
  const switches = rows(controls, timeline.hiddenControls, (hiddenControls) =>
    save({ timelineLayout: { ...timeline, hiddenControls } }),
  );
  const intent: Row = {
    id: "intent",
    label: zh ? "快捷计划日期条（今天 / 明天 / 以后）" : "Planned date bar (Today / Tomorrow / Later)",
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
      const order = row.order ?? [];
      const from = order.indexOf(id);
      const to = insertionIndex(order, id, { id: target, position });
      if (from < 0) toolbar(insertToolbarItem(layout, id as ToolbarItemId, to));
      else if (target !== id) row.move?.(to);
    },
  });
  const { drag, insertion } = pointer;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = scroll.current;
    if (!list || !drag?.item.list) return;
    const { x, y } = drag.pointer;
    const r = list.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    const direction = y < r.top + 28 ? -1 : y > r.bottom - 28 ? 1 : 0;
    if (!direction) return;
    const timer = window.setInterval(() => list.scrollBy(0, direction * 8), 24);
    return () => window.clearInterval(timer);
  }, [drag]);
  const removing = insertion?.id === "remove";
  const listSource = drag?.item.list ? drag.item.row.id : undefined;
  const target = insertion?.id;
  const position = insertion?.position;
  useLayoutEffect(() => {
    if (!listSource || !target || !position || removing) return;
    previewOrder({ source: listSource, target: { id: target, position } });
    return () => previewOrder();
  }, [listSource, target, position, removing]);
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
      if (row) latest.current.pointer.beginDrag(event, { row }, source);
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
    if (!insertion || !drag || drag.item.list || removing) return;
    const node = [...document.querySelectorAll<HTMLElement>(".df-toolbar-item")].find(
      (el) => el.dataset.navoToolbarItem === insertion.id,
    );
    if (!node) return;
    node.dataset.gap = insertion.position;
    return () => {
      delete node.dataset.gap;
    };
  }, [drag, insertion, removing]);

  function renderRow(row: Row) {
    const gap = drag?.item.list && insertion?.id === row.id ? insertion.position : undefined;
    const handle = (event: React.PointerEvent) => pointer.beginDrag(event, { row, list: !grid });
    return (
      <div
        key={row.id}
        data-custom-row={row.id}
        data-gap={gap}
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
          role="checkbox"
          aria-checked={row.checked}
          aria-disabled={!row.toggle}
          onPointerDown={grid ? handle : undefined}
          onClick={(event) => {
            if (!pointer.suppressedRef.current || !event.detail) row.toggle?.();
          }}
        >
          <span className="df-custom-check">{row.checked && <UiCheckIcon size={13} />}</span>
          {row.icon}
          <span>{row.label}</span>
        </Button>
        {!grid && row.move && (
          <span className="df-custom-handle" aria-hidden="true" onPointerDown={handle}>
            <UiGripVerticalIcon size={18} />
          </span>
        )}
      </div>
    );
  }

  const name = zh ? "自定义界面" : "Customize workspace";
  const content = (
    <>
      <CustomizeBackdrop />
      <div className="df-toolbar-drawer" role="dialog" tabIndex={-1} aria-label={name} ref={panel} data-grid={grid}>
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
        {area === "toolbar" && (
          <SegmentedControl<"list" | "grid">
            label={zh ? "模式" : "Mode"}
            value={mode}
            onChange={setMode}
            items={[
              { value: "list", label: zh ? "清单" : "List" },
              { value: "grid", label: zh ? "图标盘" : "Palette" },
            ]}
          />
        )}
        <div ref={scroll} className="df-custom-scroll" key={area + mode}>
          {area === "toolbar" &&
            [...tools.filter((row) => !grid || !/^(spacer|divider):/.test(row.id)), ...spaces].map(renderRow)}
          {area === "tasks" && (
            <>
              <h4>{zh ? "内容模块" : "Content"}</h4>
              {sections.map(renderRow)}
              <h4>{zh ? "标题栏快捷按钮" : "Header shortcuts"}</h4>
              {actions.map(renderRow)}
              {renderRow(intent)}
            </>
          )}
          {area === "timeline" && (
            <>
              {switches.map(renderRow)}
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
        {grid && (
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
          <Button variant="ghost" onClick={() => { slots.current = []; save({ ...defaultWorkspace(pluginIds), toolbarLayout: defaults }); }}>
            {zh ? "恢复默认" : "Restore defaults"}
          </Button>
        </footer>
        {!items.includes("builtin:settings") && (
          <small role="status">
            {zh
              ? "已隐藏设置。右键顶栏或从命令面板打开「自定义界面」即可恢复。"
              : "Settings is hidden. Right-click the toolbar or use the command palette to restore it."}
          </small>
        )}
      </div>
      {drag && (
        <div className="df-custom-ghost" data-removing={removing} style={{ left: drag.pointer.x, top: drag.pointer.y }}>
          {drag.item.row.icon}
          {removing
            ? zh
              ? tools.some((item) => item.id === drag.item.row.id)
                ? "松手移出工具栏"
                : "松手隐藏"
              : "Drop to remove"
            : drag.item.row.label}
        </div>
      )}
    </>
  );
  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
