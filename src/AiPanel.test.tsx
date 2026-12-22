import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import AiPanel from "./AiPanel";

vi.mock("react-dom", () => ({ createPortal: (child: unknown) => child }));
vi.mock("./useMotionPresence", () => ({
  useMotionPresence: (open: boolean) => ({ present: open, closing: false }),
}));
afterEach(() => vi.unstubAllGlobals());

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
  await act(async () => {
    attachBtn.props.onClick();
    await import("./components/AiComposerPopover");
  });
  expect(tree.root.findAllByProps({ className: "df-ai-codex-popover" })).toHaveLength(1);

  const stopPropagation = vi.fn();
  act(() => tree.root.findByType("aside").props.onKeyDown({ key: "Escape", stopPropagation }));
  expect(stopPropagation).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ className: "df-ai-codex-popover" })).toHaveLength(0);

  vi.useRealTimers();
  act(() => tree.unmount());
});

it("opens right-click-style menus for access & model, supports @ mentions in shelf, and guides timetable", async () => {
  const win = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 800, clearTimeout, setTimeout, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal("window", win);
  vi.stubGlobal("Node", EventTarget);
  const doc = { getElementById: () => null, body: {}, activeElement: null as unknown, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal("document", doc);

  const onSafetyLevelChange = vi.fn();
  const onModelChange = vi.fn();
  const onSend = vi.fn();
  const onEnablePlugin = vi.fn();
  const setInput = vi.fn();
  const workspaceData = {
    version: 1, importedSeedVersion: "t", generatedAt: "1", goals: [], projects: [], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [],
    tasks: [{ id: "t1", title: "高数期末复习", dueDate: "2026-12-16", category: "exam", priority: "high", notes: "课程作业", goalId: "", completed: false, estimatedHours: 1, createdAt: "1", updatedAt: "1" }],
  };
  const props = {
    lang: "zh", globalAgentAvailable: true, byok: true, conversations: [], models: ["deepseek-chat", "deepseek-v4-pro"], model: "deepseek-chat",
    safetyLevel: "approve", onSafetyLevelChange, onModelChange, input: "", setInput, onSend, onEnablePlugin,
    taskList: [{ id: "t1", title: "高数期末复习" }],
    projectList: [{ id: "p1", title: "大二上" }],
    habitList: [{ id: "h1", title: "每日英语" }],
    pluginList: [{ id: "class-timetable", title: "Class Timetable", enabled: false }],
    workspaceData,
    messages: [],
  } as unknown as ComponentProps<typeof AiPanel>;
  const createNodeMock = () => ({
    offsetWidth: 220,
    offsetHeight: 160,
    scrollHeight: 200,
    scrollTop: 0,
    clientHeight: 200,
    style: { setProperty: () => {}, removeProperty: () => {} },
    focus: () => {},
    scrollTo: () => {},
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 40, right: 160, top: 700, bottom: 730 }),
  });
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<AiPanel {...props} />, { createNodeMock }); });

  const guideBtn = tree.root.findAllByProps({ className: "df-ai-suggestion-btn" })[0];
  act(() => guideBtn.props.onClick());
  expect(onEnablePlugin).toHaveBeenCalledWith("class-timetable");

  const safetyBtn = tree.root.findByProps({ className: "df-ai-safety-pill" });
  expect(safetyBtn.props["aria-haspopup"]).toBe("menu");
  await act(async () => {
    safetyBtn.props.onClick({ currentTarget: createNodeMock() });
    await import("./components/AiComposerMenu");
  });
  const fullAccessOption = tree.root.findAllByProps({ role: "menuitemcheckbox" }).find((btn) => btn.findAllByType("span").some((span) => String(span.props.children).includes("完全访问")));
  expect(fullAccessOption).toBeTruthy();
  act(() => fullAccessOption!.props.onClick({ currentTarget: createNodeMock() }));
  expect(onSafetyLevelChange).toHaveBeenCalledWith("full");

  const modelBtn = tree.root.findByProps({ className: "df-ai-inline-model" });
  expect(modelBtn.props["aria-haspopup"]).toBe("menu");
  await act(async () => {
    modelBtn.props.onClick({ currentTarget: createNodeMock() });
    await import("./components/AiComposerMenu");
  });
  const proModelOption = tree.root.findAllByProps({ role: "menuitemcheckbox" }).find((btn) => btn.findAllByType("span").some((span) => String(span.props.children).includes("DeepSeek V4 Pro")));
  expect(proModelOption).toBeTruthy();
  act(() => proModelOption!.props.onClick({ currentTarget: createNodeMock() }));
  expect(onModelChange).toHaveBeenCalledWith("deepseek-v4-pro");

  await act(async () => {
    tree.root.findByType("textarea").props.onChange({ target: { value: "@高数", selectionStart: 3 } });
    await import("./components/AiComposerPopover");
  });
  const option = tree.root.findByProps({ role: "option" });
  act(() => option.props.onClick());
  expect(tree.root.findByProps({ className: "df-ai-mention-chip" })).toBeTruthy();

  act(() => tree.root.findByProps({ className: "df-ai-send-btn" }).props.onClick());
  expect(onSend).toHaveBeenCalledWith(undefined, [{ kind: "task", id: "t1", title: "高数期末复习" }]);
  act(() => tree.unmount());
});

it("renders human-readable confirmation card without raw projectId and preserves unlisted model label", async () => {
  const onApproveAgent = vi.fn();
  const onRejectAgent = vi.fn();
  const props = {
    lang: "zh", globalAgentAvailable: true, byok: true, conversations: [],
    models: ["deepseek-v4.1-flash"], model: "custom-model-x",
    input: "", setInput: vi.fn(), onApproveAgent, onRejectAgent, onUndoAgent: vi.fn(),
    projectList: [{ id: "project_mq8u8xy8_9df612", title: "笔面试" }],
    messages: [
      {
        id: "m1",
        role: "assistant",
        streaming: true,
        content: "已准备好安排任务，请确认：",
        agent: {
          runId: "run_1",
          applied: [],
          decisionState: "pending",
          pending: [{
            id: "cmd_1",
            entity: "task",
            operation: "create",
            reason: "按用户指定时间在笔面试项目下创建 90 分钟专注学习任务",
            values: {
              title: "90 分钟专注学习",
              projectId: "project_mq8u8xy8_9df612",
              scheduledDate: "2026-12-15",
              scheduledStart: "19:00",
              scheduledEnd: "20:30",
              durationMinutes: 90,
            },
          }],
        },
      },
    ],
  } as unknown as ComponentProps<typeof AiPanel>;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<AiPanel {...props} />);
    await import("./components/AiAgentCard");
  });

  const modelBtn = tree.root.findByProps({ className: "df-ai-inline-model" });
  expect(modelBtn.findByType("span").children).toContain("Custom Model X");

  const card = tree.root.findByProps({ className: "df-agent-confirm-card" });
  const textContent = JSON.stringify(card.findAll((node) => typeof node.children?.[0] === "string").map((node) => node.children));
  expect(textContent).toContain("创建任务");
  expect(textContent).toContain("笔面试");
  expect(textContent).toContain("2026-12-15 · 19:00–20:30");
  expect(textContent).not.toContain("project_mq8u8xy8_9df612");
  expect(textContent).not.toContain("projectId");

  act(() => card.findByProps({ className: "primary" }).props.onClick());
  expect(onApproveAgent).toHaveBeenCalledWith("m1");
  act(() => card.findByProps({ className: "df-agent-cancel-btn" }).props.onClick());
  expect(onRejectAgent).toHaveBeenCalledWith("m1");
  act(() => tree.unmount());
});
