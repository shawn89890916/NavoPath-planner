import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const portals: unknown[] = [];

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: unknown) => {
      portals.push(node);
      return node;
    },
  };
});

import ShortcutAssistLayer from "./ShortcutAssistLayer";

type FakeElement = {
  dataset: Record<string, string>;
  clicked: number;
  focused: number;
  closest: (selector: string) => FakeElement | null;
  matches: (selector: string) => boolean;
  getBoundingClientRect: () => DOMRect;
  querySelectorAll: (selector: string) => FakeElement[];
  querySelector: (selector: string) => FakeElement | null;
  scrollIntoView: () => void;
  focus: () => void;
  click: () => void;
};

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function makeTarget(top: number): FakeElement {
  const el: FakeElement = {
    dataset: { altSelect: "candidate" },
    clicked: 0,
    focused: 0,
    closest: () => null,
    matches: (selector: string) => selector.includes("button"),
    getBoundingClientRect: () => makeRect(20, top, 280, 44),
    querySelectorAll: () => [],
    querySelector: () => null,
    scrollIntoView: () => {},
    focus: () => { el.focused += 1; },
    click: () => { el.clicked += 1; },
  };
  return el;
}

describe("ShortcutAssistLayer hold-Alt badges", () => {
  let listeners: Map<string, Set<(event: unknown) => void>>;
  let targets: FakeElement[];
  let renderer: ReactTestRenderer | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    portals.length = 0;
    listeners = new Map();
    targets = [makeTarget(80), makeTarget(140), makeTarget(200)];

    const candidateList = {
      closest: () => null,
      getBoundingClientRect: () => makeRect(0, 44, 360, 700),
      querySelectorAll: (selector: string) => selector.includes("candidate") ? targets : [],
    };

    const addListener = (type: string, fn: (event: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    };
    const removeListener = (type: string, fn: (event: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    };

    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: addListener,
      removeEventListener: removeListener,
      matchMedia: () => ({ matches: true }),
    });
    vi.stubGlobal("document", {
      hidden: false,
      body: {},
      addEventListener: addListener,
      removeEventListener: removeListener,
      querySelector: (selector: string) => selector === ".df-candidate-list" ? candidateList : null,
      querySelectorAll: () => [],
    });
  });

  afterEach(() => {
    if (renderer) {
      act(() => renderer?.unmount());
      renderer = null;
    }
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function dispatch(type: string, init: Record<string, unknown>) {
    let prevented = false;
    let stopped = false;
    const event = {
      isComposing: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      repeat: false,
      target: null,
      ...init,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    };
    act(() => {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(event);
      }
    });
    return { prevented, stopped };
  }

  function renderLayer() {
    act(() => {
      renderer = create(
        <ShortcutAssistLayer
          lang="zh"
          cheatsheetOpen={false}
          onCloseCheatsheet={() => {}}
          onOpenCheatsheet={() => {}}
          onOpenSettingsShortcuts={() => {}}
        />,
      );
    });
    return renderer!;
  }

  function badgeTexts(tree: ReactTestRenderer): string[] {
    return tree.root
      .findAll((node) => node.type === "span" && node.props.className === "ui-alt-badge")
      .map((node) => String(node.children.join("")));
  }

  it("shows Alt+1/2/3 after holding Alt and keeps them visible across key repeats", () => {
    const tree = renderLayer();

    const down = dispatch("keydown", { key: "Alt", altKey: true });
    expect(down.prevented).toBe(true);
    expect(badgeTexts(tree)).toEqual([]);

    act(() => { vi.advanceTimersByTime(150); });
    expect(badgeTexts(tree)).toEqual(["Alt+1", "Alt+2", "Alt+3"]);

    // Repeated Alt keydown events from the OS must NOT clear the overlay.
    for (let i = 0; i < 6; i += 1) {
      const repeat = dispatch("keydown", { key: "Alt", altKey: true, repeat: true });
      expect(repeat.prevented).toBe(true);
    }
    expect(badgeTexts(tree)).toEqual(["Alt+1", "Alt+2", "Alt+3"]);

    const up = dispatch("keyup", { key: "Alt", altKey: false });
    expect(up.prevented).toBe(true);
    expect(badgeTexts(tree)).toEqual([]);
  });

  it("activates the first visible target and hides overlay on Alt+Digit1", () => {
    const tree = renderLayer();

    dispatch("keydown", { key: "Alt", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    expect(badgeTexts(tree)).toEqual(["Alt+1", "Alt+2", "Alt+3"]);

    const digit = dispatch("keydown", { key: "1", code: "Digit1", altKey: true });
    expect(digit.prevented).toBe(true);
    expect(digit.stopped).toBe(true);
    expect(targets[0].clicked).toBe(1);
    expect(targets[0].focused).toBe(1);
    expect(badgeTexts(tree)).toEqual([]);
  });
});
