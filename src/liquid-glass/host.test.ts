import { afterEach, describe, expect, it, vi } from "vitest";
import { mountLiquidGlassHost } from "./host";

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
      return this.attrs.has(name);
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
      return selector
        .split(",")
        .map((s) => s.trim())
        .some((part) => {
          if (part.startsWith(".")) {
            const cls = part.slice(1).split("[")[0];
            return this.classes.has(cls);
          }
          return false;
        });
    }
    closest() {
      return null;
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
