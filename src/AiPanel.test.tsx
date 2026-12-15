import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import AiPanel from "./AiPanel";

vi.mock("./aiAssistantApi", () => ({
  fetchAiQuota: async () => ({ source: "managed", remaining: 0, limit: 35 }),
  watchAiQuota: () => () => {},
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it.each([0, 40])("keeps quota actions visible with %i messages", async count => {
  const openSettings = vi.fn();
  const props = {
    lang: "zh", globalAgentAvailable: true, openSettings, conversations: [], models: [], input: "",
    messages: Array.from({ length: count }, (_, i) => ({ id: String(i), role: "user", content: "Test" })),
  } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />); });
  const root = tree.root;
  expect(root.findAllByType("textarea")).toHaveLength(0);
  const notice = root.findByProps({ className: count ? "df-ai-panel-foot" : "df-ai-reference-empty" });
  expect(root.findAllByProps({ href: "/plugin-guide#mcp" })).toHaveLength(1);
  expect(notice.findByType("a").props.href).toBe("/plugin-guide#mcp");
  for (const button of notice.findAllByType("button")) button.props.onClick();
  expect(openSettings.mock.calls).toEqual([
    [{ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" }],
    [{ category: "integrations", anchor: "mcp" }],
  ]);
  act(() => tree.unmount());
});
