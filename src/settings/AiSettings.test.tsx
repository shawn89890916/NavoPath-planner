import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import AiSettings from "./AiSettings";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.unstubAllGlobals(); });

it("updates the provider description on save and clear without reopening settings", async () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const onSave = vi.fn();
  const props = { lang: "en", settings: getDefaultSettings(), data: {}, onSave } as unknown as ComponentProps<typeof AiSettings>;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<AiSettings {...props} />);
    await import("../components/AiProviderSettings");
  });
  const active = () => tree.root.findAllByType("span").find(b => b.children.includes("✓ Active"));
  expect(active()).toBeDefined();
  act(() => tree.root.findAllByType("button").find(b => b.children.includes("Configure"))!.props.onClick());
  act(() => tree.root.findByProps({ type: "password", placeholder: "sk-..." }).props.onChange({ target: { value: "local-test" } }));
  expect(JSON.parse([...values.values()][0]).apiKey).toBe("local-test");
  act(() => tree.root.findAllByType("button").find(b => b.children.includes("Clear local key"))!.props.onClick());
  expect(active()).toBeDefined();
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(onSave.mock.calls)).not.toContain("local-test");

  const adaptiveRow = tree.root.findByProps({ anchor: "ai-adaptive-personalization" });
  expect(adaptiveRow.props.control.props.checked).toBe(true);
  act(() => adaptiveRow.props.control.props.onChange(false));
  expect(onSave).toHaveBeenCalledWith({ aiAdaptivePersonalization: false });
  act(() => tree.unmount());
});

it("switches to ChatGPT sign-in, populates live models, and updates provider description", async () => {
  const { resetChatGptAuthCacheForTests } = await import("../chatgptAuth");
  resetChatGptAuthCacheForTests();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const connectedStatus = {
    supported: true,
    connected: true,
    email: "ada@example.com",
    planType: "plus",
    models: [{ id: "gpt-5.4-codex", label: "GPT-5.4 Codex" }],
  };
  const bridge = {
    getStatus: vi.fn().mockResolvedValue({ supported: true, connected: false, models: [] }),
    signIn: vi.fn().mockResolvedValue({ ok: true, status: connectedStatus }),
    cancelSignIn: vi.fn().mockResolvedValue({ ok: true, status: { supported: true, connected: false, models: [] } }),
    signOut: vi.fn().mockResolvedValue({ ok: true, status: { supported: true, connected: false, models: [] } }),
    getAccessToken: vi.fn().mockResolvedValue({ ok: true, accessToken: "tok" }),
    listModels: vi.fn().mockResolvedValue({ ok: true, models: connectedStatus.models, status: connectedStatus }),
  };
  const listeners = new Map<string, Set<(event: Event) => void>>();
  vi.stubGlobal("window", {
    desktopApi: { chatgptAuth: bridge },
    addEventListener: (type: string, fn: (event: Event) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: Event) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event: Event) => {
      listeners.get(event.type)?.forEach((fn) => fn(event));
      return true;
    },
  });
  const onSave = vi.fn();
  const props = { lang: "en", settings: getDefaultSettings(), data: {}, onSave } as unknown as ComponentProps<typeof AiSettings>;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<AiSettings {...props} />);
    await import("../components/AiProviderSettings");
  });
  const active = () => tree.root.findAllByType("span").find(b => b.children.includes("✓ Active"));
  expect(tree.root.findAllByProps({ ariaLabel: "Provider" })).toHaveLength(0);
  expect(active()).toBeDefined();
  const signInBtn = tree.root.findAllByType("button").find((b) => b.children.includes("Sign in with ChatGPT"));
  expect(signInBtn).toBeDefined();
  await act(async () => {
    await signInBtn!.props.onClick();
  });
  expect(JSON.parse([...values.values()][0]).provider).toBe("chatgpt");
  const modelSelect = tree.root.findByProps({ ariaLabel: "Model list" });
  expect(modelSelect.props.options.some((opt: { value: string }) => opt.value === "gpt-5.4-codex")).toBe(true);
  expect(JSON.stringify(onSave.mock.calls)).not.toContain("tok");
  const disconnectBtn = tree.root.findAllByType("button").find((b) => b.children.includes("Disconnect"));
  await act(async () => {
    await disconnectBtn!.props.onClick();
  });
  expect(active()).toBeDefined();
  resetChatGptAuthCacheForTests();
  act(() => tree.unmount());
});
