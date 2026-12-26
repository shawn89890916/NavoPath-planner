import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ToolbarCustomizeDrawer } from "./ToolbarCustomizeDrawer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ToolbarCustomizeDrawer", () => {
  it("lists missing built-in items, hidden plugins, and utility elements, and triggers add/side/reset/done", () => {
    const onChangeTaskPaneSide = vi.fn();
    const onAddItem = vi.fn();
    const onRemoveItem = vi.fn();
    const onReset = vi.fn();
    const onDone = vi.fn();

    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ToolbarCustomizeDrawer
          lang="en"
          items={["builtin:brand", "spacer:flex:main"]}
          plugins={[
            { owner: "official:weather", itemId: "plugin:official:weather", name: "Weather", icon: <span>W</span> },
          ]}
          taskPaneSide="left"
          localOnly={false}
          onChangeTaskPaneSide={onChangeTaskPaneSide}
          onAddItem={onAddItem}
          onRemoveItem={onRemoveItem}
          onReset={onReset}
          onDone={onDone}
        />,
      );
    });

    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Customize toolbar");
    expect(text).toContain("Synced to cloud");
    // Anti-lockout notice appears when builtin:settings is removed
    expect(text).toContain("Settings button is hidden");
    expect(text).toContain("Weather");

    const textOf = (node: { children: Array<unknown> }): string =>
      node.children
        .map((child) => (typeof child === "string" ? child : child && typeof child === "object" && "children" in child ? textOf(child as { children: Array<unknown> }) : ""))
        .join("");

    const addButtons = tree.root.findAllByProps({ className: "df-toolbar-palette-chip" });
    const swapChip = addButtons.find((btn) => textOf(btn).includes("Swap task pane side"));
    expect(swapChip).toBeDefined();
    act(() => { swapChip!.props.onClick(); });
    expect(onAddItem).toHaveBeenCalledWith("builtin:task-pane-side");

    const flexChip = addButtons.find((btn) => textOf(btn).includes("Flexible space"));
    expect(flexChip).toBeDefined();
    act(() => { flexChip!.props.onClick(); });
    expect(onAddItem).toHaveBeenCalledWith("spacer:flex:1");

    const buttons = tree.root.findAllByType("button");
    const resetBtn = buttons.find((btn) => textOf(btn).includes("Reset"));
    const doneBtn = buttons.find((btn) => textOf(btn).includes("Done"));
    act(() => { resetBtn!.props.onClick(); });
    act(() => { doneBtn!.props.onClick(); });
    expect(onReset).toHaveBeenCalledOnce();
    expect(onDone).toHaveBeenCalledOnce();

    act(() => tree.unmount());
  });

  it("shows local-only sync status when cloud sync is disabled", () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ToolbarCustomizeDrawer
          lang="zh"
          items={["builtin:brand", "builtin:settings"]}
          plugins={[]}
          taskPaneSide="right"
          localOnly={true}
          onChangeTaskPaneSide={vi.fn()}
          onAddItem={vi.fn()}
          onRemoveItem={vi.fn()}
          onReset={vi.fn()}
          onDone={vi.fn()}
        />,
      );
    });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("仅本机保存");
    expect(text).not.toContain("已移除「设置」按钮");
    act(() => tree.unmount());
  });
});
