import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { MobileQuickAddButton } from "./components/MobileQuickAddButton";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const props = { compactLayout: true, productPresentation: false, drawerOpen: false, notificationCenterOpen: false, utilityPanelOpen: false, aiOpen: false, lang: "zh" as const, onAdd: () => undefined };
const mobileStyles = readFileSync(new URL("./app.css", import.meta.url), "utf8");
const settingsStyles = readFileSync(new URL("./components/SettingsControls.css", import.meta.url), "utf8");

describe("portrait mobile navigation", () => {
  it("renders an accessible quick-add button and invokes its action", () => {
    const onAdd = vi.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = create(createElement(MobileQuickAddButton, { ...props, onAdd })); });
    const button = tree.root.findByType("button");
    expect(button.props["aria-label"]).toBe("快速添加任务");
    expect(button.props.className).toBe("df-mobile-quick-add-fab");
    act(() => { button.props.onClick(); });
    expect(onAdd).toHaveBeenCalledOnce();
    act(() => { tree.unmount(); });
  });

  it.each([
    { compactLayout: false }, { productPresentation: true }, { drawerOpen: true },
    { notificationCenterOpen: true }, { utilityPanelOpen: true }, { aiOpen: true },
  ])("hides quick-add when an obstructing workspace state is active: %j", (patch) => {
    let tree!: ReactTestRenderer;
    act(() => { tree = create(createElement(MobileQuickAddButton, { ...props, ...patch })); });
    expect(tree.toJSON()).toBeNull();
    act(() => { tree.unmount(); });
  });

  it("keeps AI in a dismissible task-detail-sized sheet", () => {
    expect(mobileStyles).toContain("#root .df-app .df-ai-panel-reference {");
    expect(mobileStyles).toContain("inset: 4dvh 0 0;");
    expect(mobileStyles).toContain("border-radius: var(--radius-card) var(--radius-card) 0 0;");
  });

  it("fits the settings and plugin panel to the main content on narrow screens", () => {
    expect(mobileStyles).toMatch(/@media \(width < 760px\) \{\s*\.df-workspace-overlay \{ inset: 0 0 var\(--workspace-dock-height\); \}/);
    expect(mobileStyles).toContain(".df-workspace-overlay-card { width: 100%; border-radius: 0; }");
  });

  it("uses an elongated touch switch while keeping the active theme accent", () => {
    expect(settingsStyles).toContain("--switch-width: 71px;");
    expect(settingsStyles).toContain("--switch-track: 31px;");
    expect(settingsStyles).toContain("background: var(--navo-switch-on, var(--accent-active));");
  });
});
