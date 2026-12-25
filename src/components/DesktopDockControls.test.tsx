import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import DesktopDockControls, { asDomNode, isPointInDockSafeArea, resetPostUndockHoverGuardForTests, type DockRect } from "./DesktopDockControls";

const triggerRect: DockRect = { left: 8, top: 11, right: 44, bottom: 47 };
const menuRect: DockRect = { left: 8, top: 43, right: 212, bottom: 155 };
const mobileExecutionCss = readFileSync(new URL("../mobile-execution.css", import.meta.url), "utf8");
const appCss = readFileSync(new URL("../app.css", import.meta.url), "utf8");

describe("DesktopDockControls event target normalization", () => {
  it("rejects Window-like and other non-Node event targets", () => {
    expect(asDomNode(null)).toBeNull();
    expect(asDomNode({} as EventTarget)).toBeNull();
    expect(asDomNode({ nodeType: 1 } as unknown as EventTarget)).toBeNull();
  });

  it("accepts a DOM Node-like target", () => {
    const node = { nodeType: 1, contains: () => true } as unknown as EventTarget;
    expect(asDomNode(node)).toBe(node);
  });
});

describe("Desktop Dock workspace alignment", () => {
  it("aligns the compact toolbar with the Dock window's left edge only in Dock mode", () => {
    const dockRule = mobileExecutionCss.match(/#root \.df-app\.is-desktop-docked\[data-phone-execution\] \.df-execute > \.df-compact-execute-controls\s*\{([^}]*)\}/s);
    expect(dockRule?.[1]).toContain("left: 0;");
    expect(dockRule?.[1]).toContain("top: 0;");
    expect(dockRule?.[0]).toContain(".is-desktop-docked");
  });

  it("aligns the desktop Dock direction menu with the workspace card's top-left corner and squircle shape", () => {
    const menuRule = appCss.match(/#root \.df-app \.df-brand-dock-menu\s*\{([^}]*)\}/s);
    expect(menuRule?.[1]).toContain("border-radius: var(--radius-card);");
    expect(menuRule?.[1]).toContain("corner-shape: var(--corner-shape, squircle);");
    const desktopHeaderMenuRule = appCss.match(/#root \.df-app\.mode-execute \.df-header \.df-brand-dock-menu\s*\{([^}]*)\}/s);
    expect(desktopHeaderMenuRule?.[1]).toContain("top: calc(100% + (var(--workspace-header-height) - 36px) / 2 + 6px);");
  });
});

describe("DesktopDockControls safe triangle", () => {
  it("keeps diagonal movement from the N trigger toward the right dock option inside the safe corridor", () => {
    const anchor = { x: 26, y: 20 };
    expect(isPointInDockSafeArea({ x: 38, y: 26 }, anchor, triggerRect, menuRect)).toBe(true);
    expect(isPointInDockSafeArea({ x: 60, y: 31 }, anchor, triggerRect, menuRect)).toBe(true);
    expect(isPointInDockSafeArea({ x: 96, y: 40 }, anchor, triggerRect, menuRect)).toBe(true);
    expect(isPointInDockSafeArea({ x: 165, y: 72 }, anchor, triggerRect, menuRect)).toBe(true);
  });

  it("covers the rounded top corners of the menu box without blocking horizontal moves to adjacent header icons", () => {
    const anchor = { x: 36, y: 26 };
    // Horizontal move from N to adjacent History icon (x=68, y=26) exits immediately.
    expect(isPointInDockSafeArea({ x: 68, y: 26 }, anchor, triggerRect, menuRect)).toBe(false);
    // Moving directly above the trigger or past the menu bounds exits immediately.
    expect(isPointInDockSafeArea({ x: 26, y: 8 }, anchor, triggerRect, menuRect)).toBe(false);
    expect(isPointInDockSafeArea({ x: 222, y: 70 }, anchor, triggerRect, menuRect)).toBe(false);
    expect(isPointInDockSafeArea({ x: 120, y: 165 }, anchor, triggerRect, menuRect)).toBe(false);
    // Rounded top-right corner cutout (inside menu bounding box) stays safe during transition.
    expect(isPointInDockSafeArea({ x: 204, y: 52 }, anchor, triggerRect, menuRect)).toBe(true);
  });

  it("keeps the corridor open across the desktop header gap when moving down from N to the aligned menu", () => {
    const alignedTrigger: DockRect = { left: 13, top: 12, right: 49, bottom: 48 };
    const alignedMenu: DockRect = { left: 13, top: 65, right: 217, bottom: 181 };
    const anchor = { x: 28, y: 46 };
    expect(isPointInDockSafeArea({ x: 28, y: 55 }, anchor, alignedTrigger, alignedMenu)).toBe(true);
    expect(isPointInDockSafeArea({ x: 90, y: 58 }, anchor, alignedTrigger, alignedMenu)).toBe(true);
    expect(isPointInDockSafeArea({ x: 28, y: 66 }, anchor, alignedTrigger, alignedMenu)).toBe(true);
    expect(isPointInDockSafeArea({ x: 70, y: 30 }, { x: 32, y: 30 }, alignedTrigger, alignedMenu)).toBe(false);
  });

  it("omits the native title tooltip while undocked so it cannot obscure the left dock option", () => {
    const noop = () => {};
    const undocked = renderToStaticMarkup(
      <DesktopDockControls lang="zh" side={null} onSideChange={noop} onError={noop} trigger={<span>N</span>} />,
    );
    expect(undocked).toContain('aria-label="选择贴边方向"');
    expect(undocked).not.toContain('title="选择贴边方向"');

    const docked = renderToStaticMarkup(
      <DesktopDockControls lang="zh" side="left" onSideChange={noop} onError={noop} trigger={<span>N</span>} />,
    );
    expect(docked).toContain('title="取消 Dock"');
    expect(docked).toContain('aria-label="点击 N 恢复普通窗口"');
    resetPostUndockHoverGuardForTests();
  });
});
