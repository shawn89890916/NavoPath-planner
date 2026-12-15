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

it("hides history tools before sign-in and populates suggestions when signed in", async () => {
  const setInput = vi.fn();
  const base = {
    lang: "zh", conversations: [], models: ["deepseek-chat"], model: "deepseek-chat", input: "",
    messages: [], onNewConversation: vi.fn(), onToggleConversationList: vi.fn(), onClose: vi.fn(),
  } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...base} globalAgentAvailable={false} setInput={setInput} />); });
  expect(tree.root.findAllByProps({ className: "df-ai-reference-tool new-chat" })).toHaveLength(0);
  expect(tree.root.findAllByProps({ className: "df-ai-reference-tool history " })).toHaveLength(0);
  await act(async () => { tree.update(<AiPanel {...base} lang="en" globalAgentAvailable={false} activeConversationId="c1" conversations={[{ id: "c1", title: "新对话", messages: [], createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z" }]} setInput={setInput} />); });
  expect(tree.root.findByProps({ className: "df-ai-panel-title" }).findByType("strong").props.children).toBe("NavoPath AI");
  await act(async () => { tree.update(<AiPanel {...base} globalAgentAvailable={true} byok setInput={setInput} />); });
  expect(tree.root.findAllByProps({ className: "df-ai-reference-tool new-chat" })).toHaveLength(1);
  const suggestions = tree.root.findAllByProps({ className: "df-ai-suggestion-btn" });
  expect(suggestions).toHaveLength(3);
  act(() => suggestions[0].props.onClick());
  expect(setInput).toHaveBeenCalledWith("把今天最重要的三件事排好");
  act(() => tree.unmount());
});

it("shows thinking status, updates copy confirmation, and dismisses composer menu on Escape", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  const onClose = vi.fn();
  const props = {
    lang: "zh", globalAgentAvailable: true, byok: true, conversations: [], models: ["deepseek-chat"], model: "deepseek-chat",
    input: "", setInput: vi.fn(), onClose,
    messages: [
      { id: "m1", role: "user", content: "今天安排什么" },
      { id: "m2", role: "assistant", content: "", status: "thinking" },
    ],
  } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />); });
  expect(tree.root.findByProps({ className: "df-ai-thinking-indicator" })).toBeTruthy();

  const copyBtn = tree.root.findByProps({ className: "df-ai-message-actions" }).findAllByType("button")[1];
  await act(async () => { copyBtn.props.onClick(); });
  expect(writeText).toHaveBeenCalledWith("今天安排什么");
  expect(copyBtn.findByType("span").props.children).toBe("已复制");

  const attachBtn = tree.root.findByProps({ "aria-label": "打开更多选项" });
  act(() => attachBtn.props.onClick());
  expect(tree.root.findAllByProps({ className: "df-ai-attach-menu df-ai-composer-menu" })).toHaveLength(1);

  const stopPropagation = vi.fn();
  act(() => tree.root.findByType("aside").props.onKeyDown({ key: "Escape", stopPropagation }));
  expect(stopPropagation).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ className: "df-ai-attach-menu df-ai-composer-menu" })).toHaveLength(0);

  vi.useRealTimers();
  act(() => tree.unmount());
});
