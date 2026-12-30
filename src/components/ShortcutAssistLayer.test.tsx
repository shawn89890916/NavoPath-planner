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

  it("focuses the first visible candidate target on Alt+Digit1 and hides overlay", () => {
    const dispatched: string[] = [];
    const origDispatch = (globalThis as { window?: { dispatchEvent?: (e: Event) => boolean } }).window?.dispatchEvent;
    const win = (globalThis as unknown as { window: Record<string, unknown> }).window;
    win.dispatchEvent = (e: Event) => {
      dispatched.push(e.type);
      return true;
    };
    const tree = renderLayer();

    dispatch("keydown", { key: "Alt", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    expect(badgeTexts(tree)).toEqual(["Alt+1", "Alt+2", "Alt+3"]);

    const digit = dispatch("keydown", { key: "1", code: "Digit1", altKey: true });
    expect(digit.prevented).toBe(true);
    expect(digit.stopped).toBe(true);
    expect(targets[0].focused).toBe(1);
    expect(targets[0].clicked).toBe(1);
    expect(badgeTexts(tree)).toEqual([]);
    if (origDispatch) win.dispatchEvent = origDispatch;
  });

  it("renders the live G chord bar when activeChord is G", () => {
    act(() => {
      renderer = create(
        <ShortcutAssistLayer
          lang="zh"
          cheatsheetOpen={false}
          activeChord="G"
          onCloseCheatsheet={() => {}}
          onOpenCheatsheet={() => {}}
          onOpenSettingsShortcuts={() => {}}
        />,
      );
    });
    const chordBars = renderer!.root.findAll((node) => node.type === "div" && node.props.className === "ui-chord-bar");
    expect(chordBars.length).toBe(1);
    const chips = renderer!.root.findAll((node) => node.type === "span" && node.props.className === "ui-chord-chip");
    expect(chips.length).toBe(12);
  });

  it("filters shortcuts in the cheatsheet modal", () => {
    act(() => {
      renderer = create(
        <ShortcutAssistLayer
          lang="zh"
          cheatsheetOpen={true}
          onCloseCheatsheet={() => {}}
          onOpenCheatsheet={() => {}}
          onOpenSettingsShortcuts={() => {}}
        />,
      );
    });
    const rowsBefore = renderer!.root.findAll((node) => node.type === "div" && node.props.className === "ui-shortcut-modal-row");
    expect(rowsBefore.length).toBeGreaterThanOrEqual(48);
    const input = renderer!.root.find((node) => node.type === "input" && node.props.type === "search");
    act(() => {
      input.props.onChange({ target: { value: "键盘排程" } });
    });
    const rowsAfter = renderer!.root.findAll((node) => node.type === "div" && node.props.className === "ui-shortcut-modal-row");
    expect(rowsAfter.length).toBeGreaterThan(0);
    expect(rowsAfter.length).toBeLessThan(rowsBefore.length);
  });

  it("scopes Hold-Alt strictly to an open drawer and hides background candidates and controls", () => {
    const drawerSubtask = {
      ...makeTarget(320),
      dataset: { altSelect: "drawer-item" },
      getBoundingClientRect: () => makeRect(860, 320, 340, 40),
    };
    const drawerClose = {
      ...makeTarget(20),
      dataset: { shortcutKeys: "Esc" },
      matches: (selector: string) => selector.includes(".df-detail-close") || selector.includes("button"),
      getBoundingClientRect: () => makeRect(1220, 18, 32, 32),
    };
    const bgFab = {
      ...makeTarget(660),
      dataset: { shortcutKeys: "N" },
      matches: (selector: string) => selector.includes(".df-add-fab") || selector.includes("button"),
      getBoundingClientRect: () => makeRect(1210, 660, 48, 48),
    };
    const drawer = {
      dataset: {},
      closest: () => null,
      matches: (selector: string) => selector.includes(".df-drawer") || selector.includes('[aria-modal="true"]'),
      getBoundingClientRect: () => makeRect(820, 0, 460, 800),
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector.includes("drawer-item")) return [drawerSubtask];
        if (selector.includes("[data-shortcut-keys]")) return [drawerClose];
        return [];
      },
      contains: (node: unknown) => node === drawerSubtask || node === drawerClose,
    };
    const candidateList = {
      closest: () => null,
      getBoundingClientRect: () => makeRect(0, 44, 360, 700),
      querySelectorAll: () => targets,
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = (selector: string) => {
      if (selector === ".df-drawer") return drawer;
      if (selector === ".df-candidate-list") return candidateList;
      return null;
    };
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes('[aria-modal="true"]')) return [drawer];
      if (selector.includes("[data-shortcut-keys]")) return [bgFab, drawerClose];
      return [];
    };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });

    // Only the drawer subtask receives Alt+1, never the 3 background candidates.
    expect(badgeTexts(tree)).toEqual(["Alt+1"]);
    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(1);
    expect(keyBadges[0].props["data-side"]).toBe("left");
    const hintBar = tree.root.find((node) => node.type === "div" && node.props.className === "ui-alt-hint-bar");
    const hintText = hintBar.findAll((node) => node.type === "span").map((node) => node.children.join("")).join(" ");
    expect(hintText).toContain("关闭");
  });

  it("places right-edge FABs on the left and vertically centers date-arrow badges", () => {
    const addFab = {
      ...makeTarget(650),
      dataset: { shortcutKeys: "N" },
      matches: (selector: string) => selector.includes(".df-add-fab"),
      getBoundingClientRect: () => makeRect(1210, 650, 48, 48),
    };
    const aiFab = {
      ...makeTarget(710),
      dataset: { shortcutKeys: "I" },
      matches: (selector: string) => selector.includes(".df-ai-fab"),
      getBoundingClientRect: () => makeRect(1210, 710, 48, 48),
    };
    const leftArrow = {
      ...makeTarget(44),
      dataset: { shortcutKeys: "J" },
      matches: (selector: string) => selector.includes(".df-date-arrow.left"),
      getBoundingClientRect: () => makeRect(380, 44, 24, 700),
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = () => null;
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes("[data-shortcut-keys]")) return [addFab, aiFab, leftArrow];
      return [];
    };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });

    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(3);
    const byKey = new Map(keyBadges.map((node) => [String(node.props.children.props.combo), node.props]));
    expect(byKey.get("N")?.["data-side"]).toBe("left");
    expect(byKey.get("I")?.["data-side"]).toBe("left");
    expect(byKey.get("N")?.style.top).toBe(674);
    expect(byKey.get("I")?.style.top).toBe(734);
    expect(byKey.get("J")?.["data-side"]).toBe("right");
    expect(byKey.get("J")?.style.top).toBe(394);
  });

  it("avoids overlapping control badges by adjusting placement", () => {
    const first = {
      ...makeTarget(100),
      dataset: { shortcutKeys: "A" },
      matches: () => false,
      getBoundingClientRect: () => makeRect(500, 100, 28, 28),
    };
    const second = {
      ...makeTarget(100),
      dataset: { shortcutKeys: "\\" },
      matches: () => false,
      getBoundingClientRect: () => makeRect(508, 100, 28, 28),
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = () => null;
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes("[data-shortcut-keys]")) return [first, second];
      return [];
    };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });

    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(2);
    const [a, b] = keyBadges;
    const sameSpot = a.props.style.left === b.props.style.left && a.props.style.top === b.props.style.top && a.props["data-side"] === b.props["data-side"];
    expect(sameSpot).toBe(false);
  });

  it("reserves Alt+N for Voice HUD and triggers other matching control shortcuts (Alt+Shift+A, Alt+?)", () => {
    let addClicks = 0;
    let splitClicks = 0;
    const addFab = {
      ...makeTarget(650),
      dataset: { shortcutKeys: "N", shortcutId: "new-task" },
      matches: (selector: string) => selector.includes(".df-add-fab") || selector.includes("button"),
      getBoundingClientRect: () => makeRect(1210, 650, 48, 48),
      click: () => { addClicks += 1; },
    };
    const aiSplitBtn = {
      ...makeTarget(200),
      dataset: { shortcutKeys: "Shift+A" },
      matches: (selector: string) => selector.includes("button"),
      getBoundingClientRect: () => makeRect(1100, 200, 28, 28),
      click: () => { splitClicks += 1; },
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = () => null;
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes("[data-shortcut-keys]")) return [addFab, aiSplitBtn];
      return [];
    };
    let cheatsheetOpened = 0;
    act(() => {
      renderer = create(
        <ShortcutAssistLayer
          lang="zh"
          cheatsheetOpen={false}
          onCloseCheatsheet={() => {}}
          onOpenCheatsheet={() => { cheatsheetOpened += 1; }}
          onOpenSettingsShortcuts={() => {}}
        />,
      );
    });

    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    const altN = dispatch("keydown", { key: "n", code: "KeyN", altKey: true });
    expect(altN.prevented).toBe(false);
    expect(addClicks).toBe(0);

    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    // Bare Shift while holding Alt must keep the overlay visible
    dispatch("keydown", { key: "Shift", code: "ShiftLeft", altKey: true, shiftKey: true });
    const altShiftA = dispatch("keydown", { key: "A", code: "KeyA", altKey: true, shiftKey: true });
    expect(altShiftA.prevented).toBe(true);
    expect(splitClicks).toBe(1);

    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    const altQ = dispatch("keydown", { key: "?", code: "Slash", altKey: true, shiftKey: true });
    expect(altQ.prevented).toBe(true);
    expect(cheatsheetOpened).toBe(1);
  });

  it("supports Numpad1 and focuses drawer subtask input instead of clicking checkboxes", () => {
    let rowClicks = 0;
    const subtaskInput = { focused: 0, focus: () => { subtaskInput.focused += 1; } };
    const subtaskRow = {
      ...makeTarget(320),
      dataset: { altSelect: "drawer-item" },
      querySelector: (selector: string) => selector.includes(".df-subtask-title-input") ? subtaskInput : null,
      getBoundingClientRect: () => makeRect(860, 320, 340, 40),
      click: () => { rowClicks += 1; },
    };
    const drawer = {
      dataset: {},
      closest: () => null,
      matches: (selector: string) => selector.includes(".df-drawer") || selector.includes('[aria-modal="true"]'),
      getBoundingClientRect: () => makeRect(820, 0, 460, 800),
      querySelector: () => null,
      querySelectorAll: (selector: string) => selector.includes("drawer-item") ? [subtaskRow] : [],
      contains: (node: unknown) => node === subtaskRow,
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = (selector: string) => selector === ".df-drawer" ? drawer : null;
    doc.querySelectorAll = (selector: string) => selector.includes('[aria-modal="true"]') ? [drawer] : [];

    renderLayer();
    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });
    const hit = dispatch("keydown", { key: "1", code: "Numpad1", altKey: true });
    expect(hit.prevented).toBe(true);
    expect(subtaskInput.focused).toBe(1);
    expect(rowClicks).toBe(0);
  });

  it("avoids covering a sibling button placed directly beneath a control badge", () => {
    const upper = {
      ...makeTarget(100),
      dataset: { shortcutKeys: "P" },
      matches: () => false,
      getBoundingClientRect: () => makeRect(400, 100, 36, 36),
    };
    const below = {
      ...makeTarget(138),
      dataset: {},
      matches: () => true,
      getBoundingClientRect: () => makeRect(396, 138, 44, 36),
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = () => null;
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes("[data-shortcut-keys]") && selector.includes("button")) return [upper, below];
      if (selector.includes("[data-shortcut-keys]")) return [upper];
      return [];
    };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });

    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(1);
    // Must not sit on "bottom" right over `below` button.
    expect(keyBadges[0].props["data-side"]).not.toBe("bottom");
  });

  it("avoids covering [role=radio] segmented options when placing control badges", () => {
    const viewSwitch = {
      ...makeTarget(68),
      dataset: { shortcutKeys: "G then N" },
      matches: () => false,
      getBoundingClientRect: () => makeRect(1180, 68, 48, 22),
    };
    const dayRadio = {
      ...makeTarget(92),
      dataset: {},
      matches: (selector: string) => selector.includes('[role="radio"]'),
      getBoundingClientRect: () => makeRect(1180, 92, 48, 28),
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = () => null;
    doc.querySelectorAll = (selector: string) => {
      if (selector.includes('[role="radio"]')) return [viewSwitch, dayRadio];
      if (selector.includes("[data-shortcut-keys]")) return [viewSwitch];
      return [];
    };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true });
    act(() => { vi.advanceTimersByTime(150); });

    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(1);
    expect(keyBadges[0].props["data-side"]).not.toBe("bottom");
  });

  it("allows bare Alt peek and Alt+<key> triggering while a drawer input is focused on non-Apple platforms", () => {
    let tabClicks = 0;
    const projectTab = {
      ...makeTarget(20),
      dataset: { shortcutKeys: "2" },
      matches: (selector: string) => selector.includes("button"),
      getBoundingClientRect: () => makeRect(900, 20, 80, 32),
      click: () => { tabClicks += 1; },
    };
    const drawer = {
      dataset: {},
      closest: () => null,
      matches: (selector: string) => selector.includes(".df-drawer") || selector.includes('[aria-modal="true"]'),
      getBoundingClientRect: () => makeRect(820, 0, 460, 800),
      querySelector: () => null,
      querySelectorAll: (selector: string) => selector.includes("[data-shortcut-keys]") ? [projectTab] : [],
      contains: (node: unknown) => node === projectTab,
    };
    const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    doc.querySelector = (selector: string) => selector === ".df-drawer" ? drawer : null;
    doc.querySelectorAll = (selector: string) => selector.includes('[aria-modal="true"]') ? [drawer] : [];
    const inputTarget = { tagName: "INPUT", isContentEditable: false, getAttribute: () => null };

    const tree = renderLayer();
    dispatch("keydown", { key: "Alt", code: "AltLeft", altKey: true, target: inputTarget });
    act(() => { vi.advanceTimersByTime(150); });

    const keyBadges = tree.root.findAll((node) => node.type === "span" && node.props.className === "ui-alt-key-badge");
    expect(keyBadges.length).toBe(1);

    const hit = dispatch("keydown", { key: "2", code: "Digit2", altKey: true, target: inputTarget });
    expect(hit.prevented).toBe(true);
    expect(tabClicks).toBe(1);
  });
});
