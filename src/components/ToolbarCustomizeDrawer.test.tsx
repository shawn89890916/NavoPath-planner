import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
vi.mock("react-dom", async (importOriginal) => {
  const mod = await importOriginal<typeof import("react-dom")>();
  return { ...mod, createPortal: (node: unknown) => node };
});
import { ToolbarCustomizeDrawer } from "./ToolbarCustomizeDrawer";
import { WorkspaceToolbar } from "./WorkspaceToolbar";
import TaskPaneActions from "./TaskPaneActions";
import ShelfOptions from "./ShelfOptions";
import { PRODUCT_ICON_SRC } from "../WorkspacePresentation";
import { toolbarItemLabel } from "../toolbar/toolbarModel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("renders all available header actions in saved order", () => {
  const props = { lang: "en", collapse: vi.fn(), canShowScheduled: true, aiEnabled: true,
    layout: { version: 1, actionOrder: ["more-options", "show-scheduled"] } } as unknown as React.ComponentProps<typeof TaskPaneActions>;
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<TaskPaneActions {...props} />); });
  const ids = () => tree.root.findAllByType("span").map(node => node.props["data-custom-action"]).filter(Boolean);
  expect(ids()).toEqual(["more-options", "show-scheduled", "group-by-project", "completed-toggle", "ai-plan", "collapse-panel"]);
  act(() => tree.update(<TaskPaneActions {...props} layout={{ version: 1, sectionOrder: [], hiddenActions: ["more-options", "show-scheduled"] }} />));
  expect(ids()).toHaveLength(4);
  act(() => tree.unmount());
});

describe("ToolbarCustomizeDrawer", () => {
  it("uses Dock label and PRODUCT_ICON_SRC for the brand icon", () => {
    expect(toolbarItemLabel("builtin:brand", "zh")).toBe("Dock");
    expect(toolbarItemLabel("builtin:brand", "en")).toBe("Dock");
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ToolbarCustomizeDrawer
          lang="zh"
          accountScope="test"
          settings={{}}
          resolved={{ taskPaneSide: "left", localOnly: false }}
          saveSettings={vi.fn()}
          plugins={[]}
          onDone={vi.fn()}
          layout={{ version: 1, items: ["builtin:brand", "builtin:settings"] }}
        />,
      );
    });
    const imgs = tree.root.findAllByProps({ className: "df-custom-brand-icon" });
    expect(imgs.length).toBeGreaterThanOrEqual(1);
    for (const img of imgs) expect(img.props.src).toBe(PRODUCT_ICON_SRC);
    expect(tree.root.findByProps({ "aria-label": "Dock" })).toBeTruthy();
    act(() => tree.unmount());
  });

  it("restores the previous slot when a tool is re-enabled in the same session", () => {
    const saveSettings = vi.fn();
    const render = (shown: boolean) => (
      <ToolbarCustomizeDrawer
        lang="en"
        accountScope="test"
        settings={{}}
        resolved={{ taskPaneSide: "left", localOnly: false }}
        saveSettings={saveSettings}
        plugins={[]}
        onDone={vi.fn()}
        layout={{ version: 1, items: shown ? ["builtin:search", "builtin:settings"] : ["builtin:settings"] }}
      />
    );
    let tree!: ReactTestRenderer;
    act(() => { tree = create(render(true)); });
    const toggle = () => act(() => tree.root.findByProps({ "aria-label": "Search" }).props.onClick({ detail: 1 }));
    expect(tree.root.findByProps({ role: "status" }).children.join("")).toContain("command palette");
    toggle();
    act(() => tree.update(render(false)));
    toggle();
    expect(saveSettings).toHaveBeenLastCalledWith({ toolbarLayout: { version: 1, items: ["builtin:search", "builtin:settings"] } });
    act(() => tree.unmount());
  });

  it("renders pure icon palettes for all three regions without a list/palette toggle", () => {
    const saveSettings = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ToolbarCustomizeDrawer
          lang="en"
          accountScope="test"
          settings={{}}
          resolved={{ taskPaneSide: "left", localOnly: false }}
          saveSettings={saveSettings}
          layout={{ version: 1, items: ["builtin:brand", "builtin:search"] }}
          plugins={[{ owner: "weather", itemId: "plugin:weather", name: "Weather", icon: <span>W</span> }]}
          readingEnabled
          habitsEnabled
          onDone={vi.fn()}
        />,
      );
    });
    const select = (value: string) => act(() => tree.root.findByProps({ "data-mode": value }).props.onClick());
    const tile = (label: string) => tree.root.findByProps({ "aria-label": label });

    expect(JSON.stringify(tree.toJSON())).toContain("Restore hidden icons");
    expect(tree.root.findAllByProps({ "data-mode": "list" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ role: "checkbox" })).toHaveLength(0);
    expect(tree.root.findByProps({ "aria-label": "Default preview" })).toBeTruthy();
    expect(tile("Weather").props["aria-pressed"]).toBe(false);
    expect(tile("Flexible space")).toBeTruthy();

    act(() => tile("Search").props.onClick({ detail: 1 }));
    expect(saveSettings).toHaveBeenCalledWith({ toolbarLayout: { version: 1, items: ["builtin:brand"] } });

    select("tasks");
    expect(tile("Tasks").props["aria-disabled"]).toBe(false);
    for (const name of ["Show scheduled", "More", "Quick add bar"]) expect(tile(name)).toBeTruthy();
    expect(tile("Group by project")).toBeTruthy();
    expect(tile("Completed filter")).toBeTruthy();
    expect(tile("AI plan today")).toBeTruthy();
    expect(tile("Collapse task pane")).toBeTruthy();
    act(() => tile("Reading").props.onClick({ detail: 1 }));
    expect(saveSettings).toHaveBeenLastCalledWith({ taskPaneLayout: expect.objectContaining({ hiddenSections: ["reading"] }) });

    select("timeline");
    expect(tile("View switcher")).toBeTruthy();
    expect(tile("Quick add")).toBeTruthy();
    expect(tile("Date arrows")).toBeTruthy();
    expect(tile("All-day bar")).toBeTruthy();
    expect(tile("AI button")).toBeTruthy();
    act(() => tile("Quick add").props.onClick({ detail: 1 }));
    expect(saveSettings).toHaveBeenLastCalledWith({ timelineLayout: { version: 1, hiddenControls: ["add-fab"] } });
    select("right");
    expect(saveSettings).toHaveBeenLastCalledWith({ taskPaneSide: "right" });
    act(() => tree.unmount());
  });
});

describe("ShelfOptions two-step visibility editor", () => {
  it("keeps visibility checkboxes collapsed until Edit visible items is clicked", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 800 });
    vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {}, getElementById: () => null });
    const onUpdateLayout = vi.fn();
    let tree!: ReactTestRenderer;
    try {
      act(() => {
        tree = create(
          <ShelfOptions
            lang="zh"
            customize={vi.fn()}
            shelfMoreRef={{ current: null }}
            close={vi.fn()}
            compactLayout={false}
            editable
            shelfTreeOpen={false}
            shelfView={false}
            openQuickTaskAdd={vi.fn()}
            setProjectFilterAnchor={() => {}}
            addProject={vi.fn()}
            groupByProject={false}
            setGroupByProject={vi.fn()}
            showCompletedCandidates={false}
            setShowCompletedCandidates={vi.fn()}
            canShowScheduled
            showScheduledCandidates={false}
            setShowScheduledCandidates={vi.fn()}
            preview={false}
            acceptAllPreviews={vi.fn()}
            cancelAutoSchedule={vi.fn()}
            groups={[]}
            busy={false}
            plan={vi.fn()}
            projects={[]}
            canCollapseCandidatePanel
            isRightTaskPane={false}
            collapse={vi.fn()}
            readingEnabled
            habitsEnabled
            resolvedLayout={{ taskPaneSide: "left", localOnly: false }}
            onUpdateLayout={onUpdateLayout}
          />,
        );
      });
      expect(tree.root.findAllByType("hr")).toHaveLength(0);
      expect(tree.root.findAllByType("button")).toHaveLength(2);
      expect(tree.root.findAllByProps({ role: "menuitemcheckbox" })).toHaveLength(0);
      const expandBtn = tree.root.findByProps({ "aria-expanded": false });
      act(() => expandBtn.props.onClick());
      const checkboxes = tree.root.findAllByProps({ role: "menuitemcheckbox" });
      expect(checkboxes.length).toBeGreaterThanOrEqual(6);
      act(() => checkboxes[0].props.onClick());
      expect(onUpdateLayout).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("WorkspaceToolbar", () => {
  it("renders announcement outside .df-toolbar-flow so it is not clipped or squeezed", () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <WorkspaceToolbar
          lang="en"
          accountScope="local"
          settings={{ taskPaneSide: "left" }}
          onSaveSettings={vi.fn()}
          editing={false}
          brandControl={<span>Brand</span>}
          workspaceSwitcher={<span>Workspace</span>}
          announcement={<div className="df-platform-announcement">Notice</div>}
          saveStatusText="Saved"
          savePhase="idle"
          notificationCount={0}
          showNotificationBadge={true}
          onHistory={vi.fn()}
          onOpenPage={vi.fn()}
          onAddPlugins={vi.fn()}
          onPluginSettings={vi.fn()}
          onOpenSearch={vi.fn()}
          onOpenNotifications={vi.fn()}
          onOpenSettings={vi.fn()}
          onEditingChange={vi.fn()}
        />,
      );
    });

    const toolbarFlow = tree.root.findByProps({ className: "df-toolbar-flow" });
    expect(toolbarFlow.findAllByProps({ className: "df-platform-announcement" })).toHaveLength(0);
    const announcements = tree.root.findAllByProps({ className: "df-platform-announcement" });
    expect(announcements).toHaveLength(1);
    act(() => tree.unmount());
  });
});
