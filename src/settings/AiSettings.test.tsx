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
  const description = () => tree.root.findByProps({ anchor: "ai-provider" }).props.description;
  expect(description()).toContain("NavoPath hosts");
  act(() => tree.root.findByProps({ type: "password", placeholder: "sk-..." }).props.onChange({ target: { value: "local-test" } }));
  expect(description()).toContain("Using your API key");
  act(() => tree.root.findAllByType("button").find(b => b.children.includes("Clear local key"))!.props.onClick());
  expect(description()).toContain("NavoPath hosts");
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(onSave.mock.calls)).not.toContain("local-test");

  const adaptiveRow = tree.root.findByProps({ anchor: "ai-adaptive-personalization" });
  expect(adaptiveRow.props.control.props.checked).toBe(true);
  act(() => adaptiveRow.props.control.props.onChange(false));
  expect(onSave).toHaveBeenCalledWith({ aiAdaptivePersonalization: false });
  act(() => tree.unmount());
});
