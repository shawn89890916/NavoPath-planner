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
      { type: "submenu" as const, label: "More", submenu: [{ type: "action" as const, label: "Inside", action }] },
      { type: "action" as const, label: "Run", action },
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
  expect(doc.activeElement).toBe(rows[0]);
  key("ArrowDown");
  expect(doc.activeElement).toBe(rows[1]);
  key("ArrowUp");
  key("ArrowRight");
  expect(panels()).toHaveLength(2);
  key("ArrowLeft");
  expect(panels()).toHaveLength(1);
  key("End");
  key("Enter");
  expect(action).toHaveBeenCalledOnce();
  key("Home");
  key("Escape");
  expect(close).toHaveBeenCalledTimes(2);
  win.dispatchEvent(new Event("pointerdown"));
  expect(close).toHaveBeenCalledTimes(3);
  act(() => root.update(<ContextMenu menu={null} onClose={close} />));
  expect(panels()).toHaveLength(0);
  act(() => root.unmount());
});
