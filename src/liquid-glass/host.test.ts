import { afterEach, describe, expect, it, vi } from "vitest";
import { mountLiquidGlassHost } from "./host";
import * as layers from "./attachLayer";
import * as lenses from "./attachLens";
import * as controls from "./attachControls";
import * as checkboxes from "./attachCheckbox";

function createDomStub() {
  const headChildren: any[] = [];
  const bodyChildren: any[] = [];
  const createdNodes: any[] = [];

  class FakeElement {
    tagName: string;
    className = "";
    dataset: Record<string, string> = {};
    style: any = {
      setProperty: vi.fn(),
      removeProperty: vi.fn(),
    };
    children: FakeElement[] = [];
    parentElement: FakeElement | null = null;
    isConnected = true;
    private attrs = new Map<string, string>();
    private classes = new Set<string>();

    constructor(tagName = "DIV") {
      this.tagName = tagName.toUpperCase();
    }
    setAttribute(name: string, value: string) {
      this.attrs.set(name, value);
      if (name === "class") {
        this.className = value;
        this.classes = new Set(value.split(/\s+/).filter(Boolean));
      }
    }
    getAttribute(name: string) {
      return this.attrs.get(name) ?? null;
    }
    hasAttribute(name: string) {
      return this.attrs.has(name) || Object.keys(this.dataset).some((key) => "data-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()) === name);
    }
    append(...nodes: FakeElement[]) {
      for (const node of nodes) this.appendChild(node);
    }
    appendChild(node: FakeElement) {
      node.parentElement = this;
      this.children.push(node);
      return node;
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((item) => item !== this);
        this.parentElement = null;
      }
      const headIdx = headChildren.indexOf(this);
      if (headIdx >= 0) headChildren.splice(headIdx, 1);
    }
    matches(selector: string): boolean {
      return selector.replace(/:is\(([^)]+)\)/g, (_, group: string) => group.replaceAll(", ", "|"))
        .split(",").some((part) => {
          const tokens = part.trim().split(/ +(?=[.\w:[-])/);
          const item = tokens.pop()!;
          const attr = item.match(/\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]/);
          if (attr && (attr[2] ? this.getAttribute(attr[1]) !== attr[2] : !this.hasAttribute(attr[1]))) return false;
          if (item === ":disabled") return this.hasAttribute("disabled");
          if (item.startsWith(".") || item.includes(".")) {
            const [tag, cls] = item.split(".");
            if (tag && tag.toUpperCase() !== this.tagName) return false;
            if (!this.classes.has(cls.split("[")[0])) return false;
          } else if (!attr && item.toUpperCase() !== this.tagName) {
            return false;
          }
          return !tokens.length || Boolean(this.parentElement?.closest(tokens.join(" ").replaceAll("|", ",")));
        });
    }
    closest(selector: string): FakeElement | null {
      return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null;
    }
    contains(other: FakeElement): boolean {
      return this === other || this.children.some((child) => child.contains(other));
    }
    querySelectorAll<T = FakeElement>(selector: string): T[] {
      const results: FakeElement[] = [];
      const walk = (node: FakeElement) => {
        for (const child of node.children) {
          if (child.matches(selector)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results as T[];
    }
    addEventListener() {}
    removeEventListener() {}
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 32, bottom: 32, width: 32, height: 32 };
    }
    getContext() {
      return null;
    }
  }

  class FakeButtonElement extends FakeElement {}
  class FakeInputElement extends FakeElement {}
  class FakeSelectElement extends FakeElement {}

  const body = new FakeElement("BODY");
  const documentElement = new FakeElement("HTML");
  documentElement.dataset.motionPreference = "standard";

  const fakeDoc = {
    documentElement,
    head: {
      append: (...nodes: any[]) => headChildren.push(...nodes),
    },
    body,
    querySelector: () => null,
    createElement: (tag: string) => {
      const el = tag === "button" ? new FakeButtonElement("BUTTON") : tag === "input" ? new FakeInputElement("INPUT") : new FakeElement(tag);
      createdNodes.push(el);
      return el;
    },
  };

  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("HTMLButtonElement", FakeButtonElement);
  vi.stubGlobal("HTMLInputElement", FakeInputElement);
  vi.stubGlobal("HTMLSelectElement", FakeSelectElement);
  vi.stubGlobal("HTMLTextAreaElement", FakeElement);
  vi.stubGlobal("document", fakeDoc);
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal("MutationObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });

  return { body, headChildren, bodyChildren, FakeButtonElement, FakeInputElement, FakeSelectElement };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("LiquidGlassHost lifecycle and guardrails", () => {
  it("injects and cleanly removes stylesheets, skips void inputs, and falls back gracefully without WebGL2", () => {
    const { body, headChildren, FakeInputElement, FakeSelectElement, FakeButtonElement } = createDomStub();

    const input = new FakeInputElement("INPUT");
    input.setAttribute("class", "ui-input");
    const select = new FakeSelectElement("SELECT");
    select.setAttribute("class", "df-settings-select");
    const menuRowBtn = new FakeButtonElement("BUTTON");
    menuRowBtn.setAttribute("class", "ui-button ui-button--text");

    body.append(input, select, menuRowBtn);

    const host = mountLiquidGlassHost({ refraction: 1.2, "quick-tempo": true });
    expect(headChildren.some((el) => el.dataset.navopathLiquidGlassStyles === "true")).toBe(true);
    expect(headChildren.some((el) => el.dataset.navopathLiquidGlassBase === "true")).toBe(true);
    // Void inputs and text/menu buttons must never receive child canvas nodes
    expect(input.children).toHaveLength(0);
    expect(select.children).toHaveLength(0);
    expect(menuRowBtn.children).toHaveLength(0);

    host.updateOptions({ refraction: 0.9, "quick-tempo": false });
    host.dispose();
    expect(headChildren).toHaveLength(0);
  });
});

it("mounts only opted-in surfaces, skipping disabled and nested controls", () => {
  const { body, FakeButtonElement, FakeInputElement } = createDomStub();
  const make = <T extends typeof FakeButtonElement>(Element: T, tag: string, className: string) => {
    const el = new Element(tag);
    el.setAttribute("class", className);
    return el;
  };
  const button = (className: string) => make(FakeButtonElement, "button", className);
  const container = (className: string) => make(FakeButtonElement, "div", className);
  const layer = vi.spyOn(layers, "attachGlassLayer").mockImplementation((el) => {
    el.dataset.glassHost = "";
    return { invalidate() {}, updateConfig() {}, dispose() { delete el.dataset.glassHost; } };
  });
  const lens = vi.spyOn(lenses, "attachGlassLens").mockReturnValue({ updateConfig() {}, dispose() {} });
  const toggle = vi.spyOn(controls, "attachGlassSwitch").mockReturnValue({ updateConfig() {}, dispose() {} });
  const slider = vi.spyOn(controls, "attachGlassSlider").mockReturnValue({ updateConfig() {}, dispose() {} });

  const fab = button("df-add-fab");
  const disabledFab = button("df-ai-fab");
  disabledFab.setAttribute("disabled", "");
  const disabledMobileFab = button("df-mobile-quick-add-fab");
  disabledMobileFab.setAttribute("aria-disabled", "true");
  const segment = container("df-view-switch-vertical");
  const empty = container("df-empty-state-actions");
  const confirm = button("ui-button ui-button--primary");
  empty.append(confirm);
  const dialog = container("ui-modal df-dialog");
  dialog.append(button("ui-button ui-button--primary"), container("ui-popover"), button("df-add-fab"));
  const composer = container("df-quick-composer");
  composer.append(button("ui-button--primary df-quick-add-submit"), button("df-quick-project-trigger"));
  const settings = button("df-settings-toggle");
  settings.setAttribute("role", "switch");
  const range = make(FakeInputElement, "input", "df-settings-range");
  range.setAttribute("type", "range");
  const card = container("df-mobile-more-menu");
  const taskCheck = button("df-task-block-check");
  const checkbox = vi.spyOn(checkboxes, "attachGlassCheckbox").mockReturnValue({ invalidate() {}, updateConfig() {}, dispose() {} });
  body.append(
    fab, disabledFab, disabledMobileFab, segment, empty, dialog, composer, settings, range, card,
    taskCheck, button("ui-icon-button"), button("ui-button--primary"),
    button("ui-button--ghost"), button("df-settings-toggle"), button("df-brand-ai-button"),
  );
  const host = mountLiquidGlassHost();
  expect(layer.mock.calls.map(([el, preset]) => [el, preset])).toEqual([
    [fab, "button-press"], [confirm, "button-press"], [dialog.children[0], "button-press"],
    [dialog.children[2], "button-press"], [body.children.at(-4), "button-press"],
  ]);
  expect(lens.mock.calls.map(([el]) => el)).toEqual([segment]);
  expect(toggle.mock.calls.map(([el]) => el)).toEqual([settings]);
  expect(slider).not.toHaveBeenCalled();
  expect(checkbox.mock.calls.map(([el]) => el)).toEqual([taskCheck]);
  host.dispose();
  expect(settings.dataset.glassControlHost).toBeUndefined();
  expect(range.dataset.glassControlHost).toBeUndefined();
});


it("mounts a single transient list press layer, leaves idle rows plain, and skips reduced motion", () => {
  vi.useFakeTimers();
  try {
    const { body, FakeButtonElement } = createDomStub();
    const row = new FakeButtonElement("button");
    const second = new FakeButtonElement("button");
    row.setAttribute("class", "ui-choice-item");
    second.setAttribute("class", "df-settings-home-entry");
    body.append(row, second);
    const disposeLayer = vi.fn();
    const layer = vi.spyOn(layers, "attachGlassLayer").mockReturnValue({ invalidate() {}, updateConfig() {}, dispose: disposeLayer });
    const host = mountLiquidGlassHost();
    const captured = (type: string) => vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === type)?.[1] as EventListener;
    expect(layer).not.toHaveBeenCalled();
    captured("pointerdown")({type:"pointerdown", button:1, target:row} as unknown as PointerEvent);
    expect(layer).not.toHaveBeenCalled();
    captured("pointerdown")({type:"pointerdown", button:0, target:row} as unknown as PointerEvent);
    expect(layer).toHaveBeenLastCalledWith(row,"button-press",expect.any(Object));
    captured("keydown")({type:"keydown", key:"Enter", repeat:false, target:second} as unknown as KeyboardEvent);
    expect(disposeLayer).toHaveBeenCalledTimes(1);
    expect(layer).toHaveBeenLastCalledWith(second,"button-press",expect.any(Object));
    captured("keyup")({type:"keyup", key:"Enter",target:second} as unknown as KeyboardEvent);
    vi.advanceTimersByTime(500);
    expect(disposeLayer).toHaveBeenCalledTimes(2);
    document.documentElement.dataset.motionPreference="off";
    host.updateOptions({});
    captured("pointerdown")({type:"pointerdown", button:0, target:row} as unknown as PointerEvent);
    expect(layer).toHaveBeenCalledTimes(2);
    host.dispose();
    expect(window.removeEventListener).toHaveBeenCalledWith("pointerdown",captured("pointerdown"),true);
  } finally {
    vi.useRealTimers();
  }
});
