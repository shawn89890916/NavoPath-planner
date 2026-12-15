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

it("opens sign-in in the same AI panel and leaves chat hidden until sign-in is dismissed", async () => {
  const openSignIn = vi.fn();
  const closeSignIn = vi.fn();
  const props = { lang: "zh", globalAgentAvailable: false, conversations: [], models: [], input: "",
    messages: [], embedded: true, workspace: true, onOpenSignIn: openSignIn, onCloseSignIn: closeSignIn,
  } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />); });
  act(() => tree.root.findAllByType("button").find(button => button.props.children === "登录／注册")?.props.onClick());
  expect(openSignIn).toHaveBeenCalledOnce();
  act(() => tree.update(<AiPanel {...props} loginForm={<form aria-label="AI 账号"><input name="email" /></form>} />));
  expect(tree.root.findByType("aside").findByType("form").props["aria-label"]).toBe("AI 账号");
  expect(tree.root.findAllByProps({ href: "/plugin-guide#mcp" })).toHaveLength(0);
  act(() => tree.root.findAllByType("button").find(button => button.props.children === "返回 Navo AI")?.props.onClick());
  expect(closeSignIn).toHaveBeenCalledOnce();
  act(() => tree.unmount());
});
