import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeCustomCss,
  clearInjectedStyles,
  MAX_SNIPPET_BYTES,
  mergeScopedSnippets,
  normalizeSnippets,
  STYLE_ATTR,
  STYLE_SCOPE_ATTR,
  syncInjectedStyles,
  type CssSnippet,
} from "../../community-plugins/custom-css/snippetEngine";
import { CSS_PRESETS } from "../../community-plugins/custom-css/presets";
import customCssPlugin from "../../community-plugins/custom-css/main";
import { validateMonochromeSvgIcon } from "../icons/svgSanitize";
import { readPackage, validateManifest } from "./packages";

function createFakeStyleElement() {
  const attrs = new Map<string, string>();
  let parent: FakeContainer | null = null;
  const el = {
    tagName: "STYLE",
    textContent: "",
    dataset: {} as Record<string, string>,
    style: {
      setProperty: vi.fn(),
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    remove() {
      if (parent) {
        parent.children = parent.children.filter((c) => c !== el);
        parent = null;
      }
    },
    __setParent(next: FakeContainer | null) {
      parent = next;
    },
    __getParent() {
      return parent;
    },
  };
  return el;
}

interface FakeContainer {
  children: ReturnType<typeof createFakeStyleElement>[];
  appendChild: (node: ReturnType<typeof createFakeStyleElement>) => ReturnType<typeof createFakeStyleElement>;
  querySelectorAll: (selector: string) => ReturnType<typeof createFakeStyleElement>[];
}

function createFakeDocument() {
  const createContainer = (): FakeContainer => {
    const container: FakeContainer = {
      children: [],
      appendChild(node) {
        node.remove();
        container.children.push(node);
        node.__setParent(container);
        return node;
      },
      querySelectorAll(selector: string) {
        if (selector === `style[${STYLE_ATTR}]`) {
          return container.children.filter((n) => n.tagName === "STYLE" && n.getAttribute(STYLE_ATTR) !== null);
        }
        return [];
      },
    };
    return container;
  };
  const head = createContainer();
  const body = createContainer();
  return {
    head,
    body,
    documentElement: createContainer(),
    createElement(tag: string) {
      const node = createFakeStyleElement();
      node.tagName = tag.toUpperCase();
      const children: any[] = [];
      return Object.assign(node, {
        value: "",
        type: "",
        checked: false,
        disabled: false,
        hidden: false,
        spellcheck: false,
        placeholder: "",
        href: "",
        target: "",
        rel: "",
        selectionStart: 0,
        selectionEnd: 0,
        children,
        append: (...items: any[]) => {
          for (const item of items) {
            if (typeof item === "object" && item) children.push(item);
          }
        },
        replaceChildren: (...items: unknown[]) => children.splice(0, children.length, ...items),
        focus: vi.fn(),
        click: vi.fn(),
        dispatchEvent: vi.fn(),
      });
    },
  };
}

function makeSnippet(overrides: Partial<CssSnippet>): CssSnippet {
  return {
    id: overrides.id ?? "s1",
    name: overrides.name ?? "Test",
    css: overrides.css ?? ".df-task-card { padding: 4px; }",
    enabled: overrides.enabled ?? true,
    scope: overrides.scope ?? "cloud",
    updatedAt: overrides.updatedAt ?? "2026-12-26T00:00:00.000Z",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("custom-css snippetEngine", () => {
  it("accepts valid CSS without errors or lockout risk", () => {
    const res = analyzeCustomCss(`.df-task-card { padding: 4px; color: var(--text-main); }`);
    expect(res.hasSyntaxError).toBe(false);
    expect(res.isLockoutRisk).toBe(false);
    expect(res.diagnostics).toHaveLength(0);
    expect(res.sanitizedCss).toContain("padding: 4px");
  });

  it("reports unclosed braces, extra braces, and unclosed comments", () => {
    expect(analyzeCustomCss(`.a { color: red;`).diagnostics.some((d) => d.code === "unclosed-brace")).toBe(true);
    expect(analyzeCustomCss(`.a { color: red; } }`).diagnostics.some((d) => d.code === "extra-brace")).toBe(true);
    expect(analyzeCustomCss(`/* unclosed comment`).diagnostics.some((d) => d.code === "unclosed-comment")).toBe(true);
    // Braces inside string literals must not trigger errors.
    expect(analyzeCustomCss(`.a::after { content: "}"; }`).hasSyntaxError).toBe(false);
  });

  it("strips unsafe non-HTTPS @import rules and reports HTTPS imports as info", () => {
    const res = analyzeCustomCss(`
      @import url("http://evil.example/a.css");
      @import "javascript:alert(1)";
      @import url(data:text/css,body{});
      @import url("https://fonts.example/b.css");
      .df-task-card { gap: 4px; }
    `);
    expect(res.sanitizedCss).not.toContain("http://evil.example");
    expect(res.sanitizedCss).not.toContain("javascript:");
    expect(res.sanitizedCss).not.toContain("data:text/css");
    expect(res.sanitizedCss).toContain("https://fonts.example/b.css");
    expect(res.diagnostics.some((d) => d.code === "unsafe-import" && d.level === "warning")).toBe(true);
    expect(res.diagnostics.some((d) => d.code === "https-import" && d.level === "info")).toBe(true);
  });

  it("ignores commented imports but still blocks real insecure imports", () => {
    const comment = '/* @import "http://example.org/comment.css"; */';
    const css = comment + '.a/**/.b::after { content: \'@import "http://example.org/text";\' }';
    expect(analyzeCustomCss(css)).toMatchObject({ diagnostics: [], sanitizedCss: css });
    const result = analyzeCustomCss(comment + '@import "http://example.org/live.css";');
    expect(result.diagnostics).toMatchObject([{ code: "unsafe-import", message: expect.stringContaining("Blocked 1") }]);
    expect(result.sanitizedCss).not.toContain("live.css");
  });

  it("flags oversized snippets", () => {
    const res = analyzeCustomCss("a{}".repeat(MAX_SNIPPET_BYTES));
    expect(res.hasSyntaxError).toBe(true);
    expect(res.diagnostics.some((d) => d.code === "oversized")).toBe(true);
  });

  it("detects lockout risks on root/shell selectors without false positives on descendants", () => {
    expect(analyzeCustomCss(`body { display: none; }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`.df-header { visibility: hidden; }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`#root { pointer-events: none; }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`.df-app { opacity: 0; }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`[data-navo-region="toolbar"] { display: none; }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`@media (min-width: 1px) { [data-navo-region="workspace"] { visibility: hidden; } }`).isLockoutRisk).toBe(true);
    expect(analyzeCustomCss(`html { opacity: 0.0; }`).isLockoutRisk).toBe(true);

    // Must NOT false-positive ordinary component rules or descendant selectors.
    expect(analyzeCustomCss(`.df-task-card { padding: 4px; }`).isLockoutRisk).toBe(false);
    expect(analyzeCustomCss(`body .df-task-card { display: none; }`).isLockoutRisk).toBe(false);
    expect(analyzeCustomCss(`.df-app [data-navo-toolbar-item="builtin:save-status"] { display: none; }`).isLockoutRisk).toBe(false);
    expect(analyzeCustomCss(`.df-header { /* display: none; */ opacity: 1; }`).isLockoutRisk).toBe(false);

    // All built-in presets must be syntax-clean and non-lockout.
    for (const preset of CSS_PRESETS) {
      const check = analyzeCustomCss(preset.css);
      expect(check.hasSyntaxError).toBe(false);
      expect(check.isLockoutRisk).toBe(false);
    }
  });

  it("syncs style nodes in order, updates text, removes disabled nodes, and clears when suspended", () => {
    const doc = createFakeDocument() as unknown as Document;
    const s1 = makeSnippet({ id: "one", css: ".a { color: red; }", scope: "cloud" });
    const s2 = makeSnippet({ id: "two", css: ".b { color: blue; }", scope: "device" });
    const s3 = makeSnippet({ id: "off", css: ".c { color: green; }", enabled: false });

    syncInjectedStyles(doc, [s1, s2, s3], false);
    const head = (doc as unknown as ReturnType<typeof createFakeDocument>).head;
    expect(head.children.map((n) => n.getAttribute(STYLE_ATTR))).toEqual(["one", "two"]);
    expect(head.children[0].getAttribute(STYLE_SCOPE_ATTR)).toBe("cloud");
    expect(head.children[1].getAttribute(STYLE_SCOPE_ATTR)).toBe("device");

    // Reorder and update content
    syncInjectedStyles(doc, [{ ...s2, css: ".b { color: black; }" }, s1], false);
    expect(head.children.map((n) => n.getAttribute(STYLE_ATTR))).toEqual(["two", "one"]);
    expect(head.children[0].textContent).toBe(".b { color: black; }");

    // Suspend clears everything
    syncInjectedStyles(doc, [s1, s2], true);
    expect(head.children).toHaveLength(0);

    // Clear helper also empties
    syncInjectedStyles(doc, [s1], false);
    expect(head.children).toHaveLength(1);
    clearInjectedStyles(doc);
    expect(head.children).toHaveLength(0);
  });

  it("normalizes and merges cloud and device snippets safely", () => {
    const cloud = normalizeSnippets([{ id: "c1", name: "Cloud", css: "a{}", enabled: true }, { id: "bad id!" }], "cloud");
    const device = normalizeSnippets([{ id: "d1", name: "Device", css: "b{}", enabled: true }, { id: "c1", name: "Dup", css: "x{}" }], "device");
    const merged = mergeScopedSnippets(cloud, device);
    expect(merged.map((s) => `${s.scope}:${s.id}`)).toEqual(["cloud:c1", "device:d1"]);
  });
});

async function mountEditor() {
  vi.useFakeTimers();
  const doc = createFakeDocument();
  vi.stubGlobal("document", doc);
  const original = makeSnippet({});
  const cloud = new Map<string, unknown>([["snippets-v1", [structuredClone(original)]]]);
  const device = new Map<string, unknown>();
  const main = doc.createElement("div");
  const settings = doc.createElement("div");
  const dispose = await customCssPlugin.onload({
    language: "en",
    storage: {
      get: async (key: string) => cloud.get(key),
      set: async (key: string, value: unknown) => { cloud.set(key, structuredClone(value)); },
    },
    localStorage: {
      get: (key: string) => device.get(key),
      set: (key: string, value: unknown) => device.set(key, structuredClone(value)),
    },
    ui: {
      registerPage: (_: string, mount: Function) => mount(main),
      setLauncherStatus: vi.fn(), toast: vi.fn(),
    },
    settings: { registerPage: (_: string, mount: Function) => mount(settings) },
    commands: { register: vi.fn() },
  } as any);
  function find(label: string, node: any = main): any {
    if (node.textContent === label || node.getAttribute("aria-label") === label) return node;
    for (const child of node.children) {
      const match = find(label, child);
      if (match) return match;
    }
  }
  const edit = (css: string) => {
    const editor = find("CSS editor");
    editor.value = css;
    editor.oninput();
  };
  const bar = () => doc.documentElement.children[0];
  return { doc, find, edit, bar, cloud, device, original, settings, dispose };
}

describe("custom-css editor", () => {
  it("keeps the countdown outside body and restores the previous CSS at 10 seconds", async () => {
    const { doc, edit, bar, original, cloud, dispose } = await mountEditor();
    edit("body { display: none }");
    vi.advanceTimersByTime(150);
    expect(bar().getAttribute("role")).toBe("alertdialog");
    expect(doc.body.children).toHaveLength(0);
    vi.advanceTimersByTime(9999);
    expect((bar() as any).children[0].textContent).toContain("1s");
    vi.advanceTimersByTime(1);
    expect(bar()).toBeUndefined();
    expect(doc.head.children[0].textContent).toBe(original.css);
    expect(cloud.get("snippets-v1")).toMatchObject([{ css: original.css, enabled: true }]);
    dispose?.();
  });

  it.each([0, 150])("returns to pause when resuming %i ms after editing, then accepts Keep", async delay => {
    const { doc, edit, find, bar, device, dispose } = await mountEditor();
    const css = "body { opacity: 0 }";
    find("Pause all").onclick();
    edit(css);
    vi.advanceTimersByTime(delay);
    expect(bar()).toBeUndefined();
    find("Resume all").onclick();
    expect(bar()).toBeDefined();
    expect(doc.head.children[0].textContent).toBe(css);
    vi.advanceTimersByTime(10000);
    expect(device.get("suspended-v1")).toBe(true);
    expect(doc.head.children).toHaveLength(0);
    find("Resume all").onclick();
    find("Keep", bar()).onclick();
    vi.advanceTimersByTime(12000);
    expect(device.get("suspended-v1")).toBe(false);
    expect(doc.head.children[0].textContent).toBe(css);
    find("Pause all").onclick();
    find("Resume all").onclick();
    expect(bar()).toBeUndefined();
    edit("body { pointer-events: none }");
    vi.advanceTimersByTime(150);
    find("Revert", bar()).onclick();
    expect(doc.head.children[0].textContent).toBe(css);
    dispose?.();
  });

  it("moves the snippet between stores and updates the open settings page on delete", async () => {
    const { doc, find, cloud, device, settings, dispose } = await mountEditor();
    for (const scope of ["device", "cloud"]) {
      const select = find("Scope");
      select.value = scope;
      await select.onchange();
      const entry = [{ id: "s1", scope }];
      expect(cloud.get("snippets-v1")).toMatchObject(scope === "cloud" ? entry : []);
      expect(device.get("device-snippets-v1")).toMatchObject(scope === "device" ? entry : []);
      expect(doc.head.children[0].getAttribute(STYLE_SCOPE_ATTR)).toBe(scope);
    }
    const summary = settings.children[0].children[0];
    expect(summary.textContent).toContain("1/1 active");
    find("Del").onclick();
    expect(summary.textContent).toContain("0/0 active");
    dispose?.();
  });
});

describe("custom-css plugin lifecycle & built package", () => {
  it("loads scoped snippets, registers mod+alt+shift+c escape command, disables all, and cleans up on dispose", async () => {
    const doc = createFakeDocument();
    vi.stubGlobal("document", doc);

    const cloudStore = new Map<string, unknown>([
      ["snippets-v1", [makeSnippet({ id: "cloud1", css: ".df-task-card { gap: 2px; }", scope: "cloud" })]],
    ]);
    const localStore = new Map<string, unknown>([
      ["device-snippets-v1", [makeSnippet({ id: "dev1", css: ".df-slot.hour { opacity: 0.9; }", scope: "device" })]],
    ]);
    const commands = new Map<string, { run: () => unknown; shortcut?: string; options?: unknown }>();
    const statusSpy = vi.fn();
    const toastSpy = vi.fn();

    const ctx = {
      language: "en",
      storage: {
        get: async <T>(k: string) => (cloudStore.get(k) as T) ?? null,
        set: async (k: string, v: unknown) => { cloudStore.set(k, v); },
        remove: async (k: string) => { cloudStore.delete(k); },
      },
      localStorage: {
        get: <T>(k: string) => (localStore.get(k) as T) ?? null,
        set: (k: string, v: unknown) => { localStore.set(k, v); },
      },
      ui: {
        registerPage: vi.fn(),
        setLauncherStatus: statusSpy,
        toast: toastSpy,
      },
      settings: {
        registerPage: vi.fn(),
      },
      commands: {
        register: (id: string, _name: string, run: () => unknown, shortcut?: string, options?: unknown) => {
          commands.set(id, { run, shortcut, options });
          return () => commands.delete(id);
        },
      },
    } as any;

    const dispose = await customCssPlugin.onload(ctx);
    expect(doc.head.children.map((n) => n.getAttribute(STYLE_ATTR))).toEqual(["cloud1", "dev1"]);
    expect(statusSpy).toHaveBeenLastCalledWith({ label: "Custom CSS · 2 active", active: true });

    const disableCmd = commands.get("disable-all");
    expect(disableCmd?.shortcut).toBe("mod+alt+shift+c");
    expect(disableCmd?.options).toEqual({ launcherMenu: true });

    await disableCmd!.run();
    expect(doc.head.children).toHaveLength(0);
    expect(localStore.get("suspended-v1")).toBe(true);
    expect((cloudStore.get("snippets-v1") as CssSnippet[]).every((s) => !s.enabled)).toBe(true);
    expect((localStore.get("device-snippets-v1") as CssSnippet[]).every((s) => !s.enabled)).toBe(true);
    expect(toastSpy).toHaveBeenCalled();

    // Re-inject and verify dispose clears everything.
    syncInjectedStyles(doc as unknown as Document, [makeSnippet({ id: "cleanup-test", css: ".x{}" })], false);
    expect(doc.head.children).toHaveLength(1);
    dispose?.();
    expect(doc.head.children).toHaveLength(0);
  });

  it("produces a valid built .navopackage.json with compliant monochrome icon.svg", async () => {
    const pkgPath = resolve(process.cwd(), "public/extensions/packages/custom-css.navopackage.json");
    const iconPath = resolve(process.cwd(), "community-plugins/custom-css/icon.svg");
    const bytes = readFileSync(pkgPath);
    expect(bytes.byteLength).toBeLessThanOrEqual(25 * 1024);

    const pkg = await readPackage(new Uint8Array(bytes));
    const manifest = validateManifest(pkg.manifest);
    expect(manifest.id).toBe("custom-css");
    expect(manifest.kind).toBe("plugin");
    expect(manifest.icon).toBe("icon.svg");
    expect(pkg.files["icon.svg"]?.encoding).toBe("utf8");
    expect(validateMonochromeSvgIcon(readFileSync(iconPath, "utf8"))).toBe(true);
  });
});
