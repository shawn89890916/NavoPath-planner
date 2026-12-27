import { UiSlidersIcon } from "./UiIcons";
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi, afterEach } from "vitest";
import { ContextMenu } from "./ContextMenu";
import { nativeMenu } from "../utils/taskSelection";
vi.mock("react-dom", () => ({ createPortal: (child: unknown) => child }));
vi.mock("../useMotionPresence", () => ({
  useMotionPresence: (open: boolean) => ({ present: open, closing: false }),
}));
afterEach(() => vi.unstubAllGlobals());
it("leaves inputs and selected text to the browser", () => {
  class Input {
    closest = (selector: string) => selector.includes("input");
  }
  vi.stubGlobal("Element", Input);
  vi.stubGlobal("window", { getSelection: () => "text" });
  expect(nativeMenu(new Input() as unknown as EventTarget)).toBe(true);
  expect(nativeMenu(null)).toBe(true);
});
it("navigates menus, executes and dismisses on outside press", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const win = Object.assign(new EventTarget(), { innerWidth: 800, innerHeight: 600, clearTimeout });
  vi.stubGlobal("window", win);
  vi.stubGlobal("Node", EventTarget);
  const doc = { getElementById: () => null, body: {}, activeElement: null as unknown };
  vi.stubGlobal("document", doc);
  const close = vi.fn(),
    action = vi.fn();
  const rows = [0, 1].map((i) => ({
    focus() {
      doc.activeElement = this;
    },
    getAttribute: (key: string) => key === "aria-haspopup" && i === 0 ? "menu" : null,
    click() {
      buttons()[i].props.onClick({ currentTarget: this });
    },
    getBoundingClientRect: () => ({ top: 20, left: 20, right: 250 }),
  }));
  const menu = {
    x: 20,
    y: 20,
    trigger: rows[0] as unknown as HTMLElement,
    items: [
      { type: "submenu" as const, label: "More", icon: UiSlidersIcon, submenu: [{ type: "action" as const, label: "Inside", action }] },
      { type: "separator" as const },
      { type: "action" as const, label: "Run", action },
      { type: "action" as const, label: "Stay", checked: false, keepOpen: true, action: vi.fn() },
    ],
  };
  let root: ReactTestRenderer;
  const buttons = () => root.root.findAllByType("button");
  act(() => {
    root = create(<ContextMenu menu={menu} onClose={close} />, {
      createNodeMock: () => ({
        style: {},
        querySelectorAll: () => rows,
        contains: () => false,
        offsetWidth: 240,
        offsetHeight: 90,
      }),
    });
  });
  const panels = () => root.root.findAllByProps({ role: "menu" });
  const key = (key: string) =>
    act(() => {
      panels()
        .at(-1)!
        .props.onKeyDown({ key, preventDefault() {}, stopPropagation() {} });
    });
  expect(root!.root.findAllByProps({ className: "ui-context-leading" })).toHaveLength(3);
  act(() => buttons()[2].props.onClick({}));
  expect(buttons()[2].props["aria-checked"]).toBe(true);
  expect(close).not.toHaveBeenCalled();
  expect(doc.activeElement).toBe(rows[0]);
  key("ArrowDown");
  expect(doc.activeElement).toBe(rows[1]);
  key("ArrowRight");
  expect(action).not.toHaveBeenCalled();
  key("ArrowLeft");
  expect(close).not.toHaveBeenCalled();
  expect(doc.activeElement).toBe(rows[1]);
  key("ArrowUp");
  key("ArrowRight");
  expect(panels()).toHaveLength(2);
  key("ArrowLeft");
  expect(panels()).toHaveLength(1);
  key("End");
  key("Enter");
  expect(action).toHaveBeenCalledOnce();
  key("End");
  key(" ");
  expect(action).toHaveBeenCalledTimes(2);
  key("Home");
  key("Escape");
  expect(close).toHaveBeenCalledTimes(3);
  win.dispatchEvent(new Event("pointerdown"));
  expect(close).toHaveBeenCalledTimes(4);
  act(() => root.update(<ContextMenu menu={null} onClose={close} />));
  expect(panels()).toHaveLength(0);
  act(() => root.unmount());
});

it("renders fixed leading slots across all menu groups when an item has an icon or colorDot", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { innerWidth: 800, innerHeight: 600, clearTimeout }));
  vi.stubGlobal("Node", EventTarget);
  vi.stubGlobal("document", { getElementById: () => null, body: {}, activeElement: null as unknown });
  const DummyIcon = () => <svg data-testid="dummy" />;
  const trigger = { focus() {} } as unknown as HTMLElement;
  let root!: ReactTestRenderer;
  act(() => {
    root = create(
      <ContextMenu
        onClose={() => {}}
        menu={{
          x: 20,
          y: 20,
          trigger,
          items: [
            { type: "header", label: "Mixed" },
            { type: "action", label: "With icon", icon: DummyIcon as any },
            { type: "action", label: "Plain row" },
            { type: "separator" },
            { type: "action", label: "Text only 1" },
            { type: "action", label: "Text only 2" },
          ],
        }}
      />,
      {
        createNodeMock: () => ({
          style: {},
          focus() {},
          querySelectorAll: () => [],
          contains: () => false,
          offsetWidth: 240,
          offsetHeight: 120,
        }),
      },
    );
  });
  const buttons = root.root.findAllByType("button");
  expect(buttons).toHaveLength(4);
  expect(buttons[0].findAllByProps({ className: "ui-context-leading" })).toHaveLength(1);
  expect(buttons[1].findAllByProps({ className: "ui-context-leading" })).toHaveLength(1);
  expect(buttons[2].findAllByProps({ className: "ui-context-leading" })).toHaveLength(1);
  expect(buttons[3].findAllByProps({ className: "ui-context-leading" })).toHaveLength(1);
  act(() => root.unmount());
});

it("reports clipboard success, denial and missing APIs", async () => {
  const { copyMenuText } = await import("./WorkspaceMenus");
  const notify = vi.fn();
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await copyMenuText("Class", "zh", notify);
  expect(writeText).toHaveBeenCalledWith("Class");
  expect(notify).toHaveBeenLastCalledWith("已复制");
  await copyMenuText("Class", "en", notify);
  expect(notify).toHaveBeenLastCalledWith("Copy failed");
  vi.stubGlobal("navigator", {});
  await copyMenuText("Class", "zh", notify);
  expect(notify).toHaveBeenLastCalledWith("复制失败");
});

it("responds to hover capability changes without adding a tab stop to date cells", async () => {
  const { useCompactMenu, useWorkspaceMenus } = await import("./WorkspaceMenus");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const media = Object.assign(new EventTarget(), { matches: false });
  const win = Object.assign(new EventTarget(), { matchMedia: () => media });
  vi.stubGlobal("window", win);
  function Probe() {
    const compact = useCompactMenu(false);
    const { bind } = useWorkspaceMenus("month", false);
    return <div data-compact={compact} {...bind(() => [], undefined, { focusable: false })}>
      <button {...bind(() => [])} />
    </div>;
  }
  let root!: ReactTestRenderer;
  act(() => { root = create(<Probe />); });
  const cell = () => root.root.findByType("div").props;
  expect(cell().tabIndex).toBeUndefined();
  expect(cell().onContextMenu).toBeTypeOf("function");
  expect(root.root.findByType("button").props.tabIndex).toBe(0);
  expect(cell()["data-compact"]).toBe(false);
  act(() => { media.matches = true; media.dispatchEvent(new Event("change")); });
  expect(cell()["data-compact"]).toBe(true);
  act(() => root.unmount());
  vi.stubGlobal("window", new EventTarget());
  act(() => { root = create(<Probe />); });
  expect(cell()["data-compact"]).toBe(false);
  act(() => root.unmount());
});
