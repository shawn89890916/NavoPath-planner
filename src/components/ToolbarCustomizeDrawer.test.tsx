import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ToolbarCustomizeDrawer } from "./ToolbarCustomizeDrawer";
import { WorkspaceToolbar } from "./WorkspaceToolbar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ToolbarCustomizeDrawer", () => {
  it("restores the previous slot when a tool is checked again", () => {
    const saveSettings = vi.fn();
    const render = (shown: boolean) => <ToolbarCustomizeDrawer lang="en" accountScope="test" settings={{}}
      resolved={{ taskPaneSide: "left", localOnly: false }} saveSettings={saveSettings} plugins={[]} onDone={vi.fn()}
      layout={{ version: 1, items: shown ? ["builtin:search", "builtin:settings"] : ["builtin:settings"] }} />;
    let tree!: ReactTestRenderer;
    act(() => { tree = create(render(true)); });
    const toggle = () => act(() => tree.root.findByProps({ role: "checkbox", "aria-label": "Search" }).props.onClick());
    toggle();
    act(() => tree.update(render(false)));
    toggle();
    expect(saveSettings).toHaveBeenLastCalledWith({ toolbarLayout: { version: 1, items: ["builtin:search", "builtin:settings"] } });
    act(() => tree.unmount());
  });

  it("switches regions, toggles items, offers a palette and keeps a recovery path", () => {
    const saveSettings = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ToolbarCustomizeDrawer lang="en" accountScope="test" settings={{}}
        resolved={{ taskPaneSide: "left", localOnly: false }} saveSettings={saveSettings}
        layout={{ version: 1, items: ["builtin:brand", "builtin:search"] }}
        plugins={[{ owner: "weather", itemId: "plugin:weather", name: "Weather", icon: <span>W</span> }]}
        readingEnabled habitsEnabled onDone={vi.fn()} />);
    });
    const select = (value: string) => act(() => tree.root.findByProps({ "data-mode": value }).props.onClick());
    const checkbox = (label: string) => tree.root.findByProps({ role: "checkbox", "aria-label": label });
    expect(JSON.stringify(tree.toJSON())).toContain("Settings is hidden");
    expect(checkbox("Weather").props["aria-checked"]).toBe(false);
    act(() => checkbox("Search").props.onClick());
    expect(saveSettings).toHaveBeenCalledWith({ toolbarLayout: { version: 1, items: ["builtin:brand"] } });
    select("grid");
    expect(tree.root.findByProps({ "aria-label": "Default preview" })).toBeTruthy();
    expect(checkbox("Flexible space")).toBeTruthy();
    select("tasks");
    expect(checkbox("Tasks").props["aria-disabled"]).toBe(true);
    act(() => checkbox("Reading").props.onClick());
    expect(saveSettings).toHaveBeenLastCalledWith({ taskPaneLayout: expect.objectContaining({ hiddenSections: ["reading"] }) });
    select("timeline");
    act(() => checkbox("Quick add").props.onClick());
    expect(saveSettings).toHaveBeenLastCalledWith({ timelineLayout: { version: 1, hiddenControls: ["add-fab"] } });
    select("right");
    expect(saveSettings).toHaveBeenLastCalledWith({ taskPaneSide: "right" });
    select("toolbar");
    select("list");
    expect(checkbox("Search").props["aria-checked"]).toBe(true);
    act(() => tree.unmount());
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
