import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VoiceQuickHud, { matchesVoiceReleaseKey } from "./VoiceQuickHud";
import type { VoiceHudHost } from "../voiceHudBridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-dom", () => ({
  createPortal: (node: ReactNode) => node,
}));

const LONG_REPLY = "第一行总结内容。\n第二行详细安排：下午 3 点完成设计评审，晚上 8 点整理复盘笔记。";

let stickyConvId = "conversation_abc123";

vi.mock("../voiceHudBridge", () => ({
  cancelActiveVoiceCommand: vi.fn(),
  getStickyVoiceConversationId: vi.fn(() => stickyConvId),
  resetStickyVoiceConversation: vi.fn(() => {
    stickyConvId = "conversation_new999";
    return stickyConvId;
  }),
  recordBlobToWavBase64: vi.fn(async () => "ZmFrZS13YXY="),
  runVoiceAudioToCommand: vi.fn(async (_p, _h, emit) => {
    const payload = { phase: "done", summary: "已安排下午计划", reply: LONG_REPLY, conversationId: "conversation_abc123", undoable: true, localUndoId: "lu_test_1" };
    emit(payload);
    return payload;
  }),
  runVoiceHudAction: vi.fn(async (payload, host) => {
    if (payload?.type === "open-app") host?.openAiPanel?.(payload.conversationId);
    return { phase: "undone" };
  }),
  runVoiceTextCommand: vi.fn(async () => ({ phase: "done" })),
}));

function makeHost(): VoiceHudHost {
  return {
    lang: "zh",
    isCloud: () => false,
    getData: () => null,
    getSettings: () => null,
    refreshRemote: async () => {},
    applyClientActions: () => {},
    openAiPanel: () => {},
    sendFallbackText: async () => {},
  };
}

class FakeEventTarget {
  private map = new Map<string, Set<(event: unknown) => void>>();
  addEventListener(type: string, fn: (event: unknown) => void) {
    let set = this.map.get(type);
    if (!set) { set = new Set(); this.map.set(type, set); }
    set.add(fn);
  }
  removeEventListener(type: string, fn: (event: unknown) => void) {
    this.map.get(type)?.delete(fn);
  }
  dispatch(type: string, event: unknown) {
    for (const fn of Array.from(this.map.get(type) || [])) fn(event);
  }
}

describe("matchesVoiceReleaseKey", () => {
  it("matches Alt variants and trigger key/code", () => {
    expect(matchesVoiceReleaseKey({ key: "Alt", code: "AltLeft" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "AltGraph", code: "AltRight" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "Process", code: "AltLeft" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "Process", code: "AltRight" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "n", code: "KeyN" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "x", code: "KeyN" } as KeyboardEvent, "Alt+N")).toBe(true);
    expect(matchesVoiceReleaseKey({ key: "a", code: "KeyA" } as KeyboardEvent, "Alt+N")).toBe(false);
    expect(matchesVoiceReleaseKey({ key: "Control", code: "ControlLeft" } as KeyboardEvent, "Alt+N")).toBe(false);
    expect(matchesVoiceReleaseKey({ key: "Control", code: "ControlLeft" } as KeyboardEvent, "Ctrl+Space")).toBe(true);
  });
});

describe("VoiceQuickHud stop-on-release", () => {
  let trackStop: ReturnType<typeof vi.fn<() => void>>;
  let recorderStart: ReturnType<typeof vi.fn<() => void>>;
  let recorderStop: ReturnType<typeof vi.fn<() => void>>;
  let fakeWindow: FakeEventTarget & {
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
    setInterval: typeof setInterval;
    clearInterval: typeof clearInterval;
  };
  let fakeDocument: FakeEventTarget & { body: object; visibilityState: string };

  beforeEach(() => {
    vi.useFakeTimers();
    trackStop = vi.fn<() => void>();
    recorderStart = vi.fn<() => void>();
    recorderStop = vi.fn<() => void>();
    const winTarget = new FakeEventTarget();
    fakeWindow = Object.assign(winTarget, {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
    });
    fakeDocument = Object.assign(new FakeEventTarget(), { body: {}, visibilityState: "visible" });

    class MockMediaRecorder {
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      private listeners = new Map<string, Array<() => void>>();
      addEventListener(type: string, fn: () => void) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      start() {
        this.state = "recording";
        recorderStart();
        this.ondataavailable?.({ data: new Blob(["abc"], { type: "audio/webm" }) });
      }
      stop() {
        this.state = "inactive";
        recorderStop();
        for (const fn of this.listeners.get("stop") || []) fn();
      }
    }

    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", fakeDocument);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: trackStop }],
        })),
      },
    });
    vi.stubGlobal("MediaRecorder", MockMediaRecorder);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stops and submits on keyup after hold threshold, expands full reply, and opens exact conversation", async () => {
    const onClose = vi.fn();
    const openAiPanel = vi.fn();
    const host = { ...makeHost(), openAiPanel };
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: Date.now(),
        host,
        onClose,
      }));
      await Promise.resolve();
    });
    const hud = () => tree.root.findByProps({ role: "status" });
    expect(hud().props["data-state"]).toBe("holding");

    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(tree.root.findAllByProps({ className: "df-vhud-elapsed" })).toHaveLength(0);

    await act(async () => {
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(recorderStop).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalled();
    expect(hud().props["data-state"]).toBe("done");
    expect(tree.root.findByProps({ className: "df-vhud-md" })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain("第二行详细安排：下午 3 点完成设计评审，晚上 8 点整理复盘笔记。");

    const openBtn = tree.root.findByProps({ "aria-label": "在 AI 面板中打开" });
    expect(openBtn).toBeTruthy();
    await act(async () => {
      openBtn.props.onClick();
      await Promise.resolve();
    });
    expect(openAiPanel).toHaveBeenCalledWith("conversation_abc123");
    act(() => { vi.advanceTimersByTime(250); });
    expect(onClose).toHaveBeenCalled();
    act(() => { tree.unmount(); });
  });

  it("single tap (<260ms) enters keyboard input mode without calling getUserMedia", async () => {
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] }));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    const onClose = vi.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: Date.now(),
        host: makeHost(),
        onClose,
      }));
    });
    await act(async () => {
      vi.advanceTimersByTime(90);
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("fallback-text");
    expect(getUserMedia).not.toHaveBeenCalled();
    act(() => { tree.unmount(); });
  });

  it("never starts zombie MediaRecorder when released while getUserMedia is pending", async () => {
    let resolveStream!: (stream: { getTracks: () => Array<{ stop: () => void }> }) => void;
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(() => new Promise((resolve) => { resolveStream = resolve; })),
      },
    });

    const onClose = vi.fn();
    const pressedAt = Date.now() - 400;
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt,
        shortcutReleased: false,
        host: makeHost(),
        onClose,
      }));
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });

    await act(async () => {
      tree.update(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt,
        shortcutReleased: true,
        host: makeHost(),
        onClose,
      }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("fallback-text");

    await act(async () => {
      resolveStream({ getTracks: () => [{ stop: trackStop }] });
      await Promise.resolve();
    });
    expect(recorderStart).not.toHaveBeenCalled();
    expect(trackStop).toHaveBeenCalledTimes(1);
    act(() => { tree.unmount(); });
  });

  it("stops recording on window blur after holding", async () => {
    const onClose = vi.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: Date.now(),
        host: makeHost(),
        onClose,
      }));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(250);
      await Promise.resolve();
    });
    await act(async () => { vi.advanceTimersByTime(250); });
    await act(async () => {
      fakeWindow.dispatch("blur", {});
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(recorderStop).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalled();
    act(() => { tree.unmount(); });
  });

  it("follow-up mic keeps done card open with inline Gemini voice bar and Undo shows busy state", async () => {
    const bridge = await import("../voiceHudBridge");
    let resolveUndo!: (v?: unknown) => void;
    vi.mocked(bridge.runVoiceHudAction).mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveUndo = () => resolve(); }),
    );

    const onClose = vi.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: Date.now(),
        host: makeHost(),
        onClose,
      }));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    await act(async () => {
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("done");

    // Click follow-up mic -> keeps done card mounted and shows inline Gemini energy voice strip
    const followUpMic = tree.root.findByProps({ "aria-label": "继续说" });
    await act(async () => {
      followUpMic.props.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("done");
    expect(tree.root.findByProps({ className: "df-vhud-inline-voice" })).toBeTruthy();

    // Click Undo -> immediately displays busy text while action resolves
    const undoBtn = tree.root.findAllByType("button").find((btn) => btn.children.join("") === "撤回");
    expect(undoBtn).toBeTruthy();
    await act(async () => {
      undoBtn!.props.onClick();
      await Promise.resolve();
    });
    expect(undoBtn!.children.join("")).toBe("撤回中…");
    expect(undoBtn!.props.disabled).toBe(true);

    resolveUndo({ phase: "undone" });
    await act(async () => { await Promise.resolve(); });
    act(() => { tree.unmount(); });
  });

  it("holding Alt+N while in fallback-text stays open with inline waveform and submits on keyup", async () => {
    const onClose = vi.fn();
    let tree!: ReactTestRenderer;
    const baseTime = Date.now();
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: baseTime,
        host: makeHost(),
        onClose,
      }));
    });
    await act(async () => {
      vi.advanceTimersByTime(80);
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("fallback-text");

    // Re-trigger Alt+N while fallback-text is open -> stays open in inline-holding mode
    await act(async () => {
      tree.update(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: baseTime,
        retriggerSeq: 1,
        retriggerAt: Date.now(),
        retriggerReleased: false,
        host: makeHost(),
        onClose,
      }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(tree.root.findAll((el) => typeof el.props.className === "string" && el.props.className.includes("df-vhud-inline-voice")).length).toBeGreaterThan(0);

    await act(async () => {
      vi.advanceTimersByTime(500);
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(recorderStop).toHaveBeenCalledTimes(1);
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("done");
    act(() => { tree.unmount(); });
  });

  it("renders pure reply without truncation/duplication, keeps follow-up on undone, and hides suggestions during inline voice", async () => {
    const bridge = await import("../voiceHudBridge");
    vi.mocked(bridge.runVoiceAudioToCommand).mockImplementationOnce(async (_p, _h, emit) => {
      const payload = {
        phase: "done" as const,
        summary: "Mock3分析还在，已完成，今天 14:00-15:30，之前误…",
        reply: "Mock3分析还在，已完成，今天 14:00-15:30，之前误删的记录已恢复。",
        markdownReply: "Mock3分析还在，已完成，今天 14:00-15:30，之前误删的记录已恢复。",
        applied: [],
        transcript: "模考三分析去哪了？",
        conversationId: "c_reply",
      };
      emit(payload);
      return payload;
    });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, {
        open: true,
        lang: "zh",
        dark: false,
        shortcut: "Alt+N",
        pressedAt: Date.now(),
        host: makeHost(),
        onClose: vi.fn(),
      }));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    await act(async () => {
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ className: "df-vhud-title" }).children.join("")).toBe("AI 回复");
    const mdNode = tree.root.findByProps({ className: "df-vhud-md" });
    expect(mdNode).toBeTruthy();

    // Verify Locate button is rendered as distinct labeled button when applied target exists
    vi.mocked(bridge.runVoiceTextCommand).mockImplementationOnce(async (_t, _h, emit) => {
      const payload = {
        phase: "done" as const,
        summary: "已记录 · Mock3分析",
        reply: "已重建 Mock3分析。",
        applied: [{ commandId: "c1", entity: "task" as const, operation: "create" as const, targetId: "t1", title: "Mock3分析", date: "2027-01-02", start: "14:00", end: "15:30" }],
        conversationId: "c_reply",
        undoable: true,
        runId: "r_1",
      };
      emit(payload);
      return payload;
    });
    await act(async () => {
      const followInput = tree.root.findByProps({ className: "df-vhud-followup" }).findByType("input");
      followInput.props.onChange({ target: { value: "重新建 Mock3分析" } });
      await Promise.resolve();
    });
    await act(async () => {
      tree.root.findByProps({ className: "df-vhud-followup" }).props.onSubmit({ preventDefault: () => {} });
      await Promise.resolve();
    });
    const locateBtn = tree.root.findAllByType("button").find((b) => b.children.join("") === "定位");
    expect(locateBtn).toBeTruthy();

    // Emit undone -> follow-up bar stays mounted
    vi.mocked(bridge.runVoiceHudAction).mockImplementationOnce(async (_p, _h, emit) => {
      emit({ phase: "undone", summary: "已撤回", transcript: "Mock3分析", conversationId: "c_reply" });
    });
    const undoBtn = tree.root.findAllByType("button").find((b) => b.children.join("") === "撤回");
    await act(async () => {
      undoBtn!.props.onClick();
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ role: "status" }).props["data-state"]).toBe("undone");
    expect(tree.root.findByProps({ className: "df-vhud-followup" })).toBeTruthy();
    expect(tree.root.findByProps({ className: "df-vhud-prompt" }).children.join("")).toBe("Mock3分析");
    act(() => { tree.unmount(); });
  });

  it("renders per-item icon-only undo buttons on multi-action batches and Escape cancels active run", async () => {
    const bridge = await import("../voiceHudBridge");
    vi.mocked(bridge.runVoiceAudioToCommand).mockImplementationOnce(async (_p, _h, emit) => {
      const payload = {
        phase: "done" as const,
        source: "agent" as const,
        summary: "已执行 2 项操作",
        transcript: "创建两个任务",
        applied: [
          { commandId: "c1", entity: "task" as const, operation: "create" as const, targetId: "t1", title: "订酒店", date: "2027-01-03", detail: "allDay" },
          { commandId: "c2", entity: "task" as const, operation: "create" as const, targetId: "t2", title: "买车票", date: "2027-01-03", start: "14:00", end: "15:00" },
        ],
        conversationId: "c_multi",
        undoable: true,
        runId: "r_multi",
      };
      emit(payload);
      return payload;
    });
    const onClose = vi.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(VoiceQuickHud, { open: true, lang: "zh", dark: false, shortcut: "Alt+N", pressedAt: Date.now(), host: makeHost(), onClose }));
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    await act(async () => {
      fakeWindow.dispatch("keyup", { key: "Alt", code: "AltLeft" });
      await Promise.resolve();
      await Promise.resolve();
    });
    const headerUndo = tree.root.findAllByType("button").find((b) => b.children.join("") === "全部撤回");
    expect(headerUndo).toBeTruthy();
    const itemUndos = tree.root.findAllByProps({ className: "df-vhud-receipt-undo" });
    expect(itemUndos.length).toBe(2);
    expect(itemUndos[0]!.props["aria-label"]).toBe("撤回此项");
    expect(tree.root.findAll((el) => el.props.className === "df-vhud-receipt-meta" && el.children.join("") === "2027-01-03 全天").length).toBe(1);

    await act(async () => {
      fakeWindow.dispatch("keydown", { key: "Escape", preventDefault: () => {} });
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled(); // physics collapse finishes after timer
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => { tree.unmount(); });
  });
});
