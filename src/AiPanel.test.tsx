import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, expect, it, vi } from "vitest";
import AiPanel from "./AiPanel";

const { fetchQuota } = vi.hoisted(() => ({ fetchQuota: vi.fn() }));
vi.mock("./aiAssistantApi", () => ({
  fetchAiQuota: fetchQuota,
  watchAiQuota: () => () => {},
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { fetchQuota.mockReset().mockResolvedValue({ source: "managed", remaining: 0, limit: 35 }); });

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

it("shows managed usage above the chat and retries if the allowance cannot be read", async () => {
  fetchQuota.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ source: "managed", remaining: 22, limit: 35 });
  const openSettings = vi.fn();
  const props = { lang: "zh", quotaAccountId: "test-account", globalAgentAvailable: true, openSettings,
    conversations: [], models: [], input: "", messages: [] } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />); });
  const row = () => tree.root.findByProps({ className: "df-ai-provider-row" });
  expect(row().findByType("span").props.children).toBe("暂时无法读取额度");
  expect(tree.root.findAllByType("textarea")).toHaveLength(1);
  await act(async () => { row().findAllByType("button").find(button => button.props.children === "重试")!.props.onClick(); });
  expect(row().findByType("span").props.children).toBe("本周剩余 22/35 次");
  act(() => row().findByType("button").props.onClick());
  expect(openSettings).toHaveBeenCalledWith({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" });
  act(() => tree.unmount());
});

it("shows BYOK without requesting the hosted allowance or gating the composer", async () => {
  const props = { lang: "zh", byok: true, globalAgentAvailable: false, conversations: [], models: [],
    input: "", messages: [] } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />); });
  const row = tree.root.findByProps({ className: "df-ai-provider-row" });
  expect(row.findByType("strong").props.children).toBe("自有 API Key");
  expect(fetchQuota).not.toHaveBeenCalled();
  expect(tree.root.findAllByType("textarea")).toHaveLength(1);
  act(() => tree.unmount());
});
