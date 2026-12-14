import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { useSettingsAnchor } from "./useSettingsAnchor";

afterEach(() => { vi.unstubAllGlobals(); });

it("opens enclosing disclosures and measures only after the last one settles", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("HTMLDetailsElement", class {});
  let frame!: () => void;
  let changed!: () => void;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("MutationObserver", class {
    constructor(callback: () => void) { changed = callback; }
    observe() {}
    disconnect() {}
  });
  const pane = { querySelectorAll: () => [node], scrollTop: 0, getBoundingClientRect: () => ({ top: 100 }) };
  function disclosure(parentElement: object) {
    const toggle = { getAttribute: () => String(toggle.click.mock.calls.length > 0), click: vi.fn() };
    const group = {
      parentElement, settled: false, toggle,
      classList: { contains: () => true },
      querySelector: (selector: string) => selector.includes("toggle") ? toggle : group.settled,
    };
    return group;
  }
  const outer = disclosure(pane);
  const inner = disclosure(outer);
  const node = {
    dataset: { settingsAnchor: "typography" }, parentElement: inner,
    classList: { contains: () => false }, getClientRects: () => [{}],
    getBoundingClientRect: vi.fn(() => ({ top: 420 })), focus: vi.fn(),
  };
  function Search() {
    useSettingsAnchor({ current: pane as unknown as HTMLDivElement }, { category: "appearance", anchor: "typography" }, false, "light");
    return null;
  }
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<Search />); });
  frame();
  outer.settled = true;
  changed();
  frame();
  expect(node.getBoundingClientRect).not.toHaveBeenCalled();
  inner.settled = true;
  changed();
  frame();
  expect(outer.toggle.click).toHaveBeenCalledOnce();
  expect(inner.toggle.click).toHaveBeenCalledOnce();
  expect(node.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(pane.scrollTop).toBe(308);
  act(() => tree.unmount());
});
