import { describe, expect, it, vi } from "vitest";
import type { PlannerData } from "./types";

const mockReply = "## 明日安排\n- **上午 9:00** 完成高数练习\n- **下午 2:00** 参加产品评审\n- **晚上 8:00** 整理本周复盘笔记并提前规划明天重点任务";

vi.mock("./aiAssistantApi", () => ({
  callAiAssistant: vi.fn(async () => ({
    ok: true,
    reply: mockReply,
    actions: [],
    steps: [{ label: "已回复", status: "done" }],
  })),
  decideAgentRun: vi.fn(async () => ({ ok: true, reply: "已撤回", actions: [] })),
}));

import {
  cleanVoiceReply,
  collectVoiceVocabulary,
  createLocalChatActionsApplier,
  getStickyVoiceConversationId,
  resetStickyVoiceConversation,
  runVoiceAudioToCommand,
  runVoiceHudAction,
  runVoiceTextCommand,
  type VoiceHudHost,
  type VoiceHudLocalOps,
} from "./voiceHudBridge";
import { callAiAssistant, decideAgentRun } from "./aiAssistantApi";

function makeData(): PlannerData {
  return {
    tasks: [],
    events: [],
    projects: [],
    notes: [],
    chat: [],
    aiConversations: [],
    aiMemories: [],
    activeAiConversationId: "existing_conv",
  } as unknown as PlannerData;
}

describe("voiceHudBridge", () => {
  it("cleans markdown without truncating multi-line AI replies", () => {
    const cleaned = cleanVoiceReply(mockReply);
    expect(cleaned).toContain("明日安排\n- 上午 9:00 完成高数练习");
    expect(cleaned).toContain("整理本周复盘笔记并提前规划明天重点任务");
    expect(cleaned.length).toBeGreaterThan(52);
  });

  it("persists Alt+N turns into aiConversations and forwards conversationId on open", async () => {
    let saved: PlannerData | null = makeData();
    const openAiPanel = vi.fn();
    const syncConversationIfActive = vi.fn();
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => saved,
      getSettings: () => null,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel,
      saveData: async (next) => { saved = next; },
      syncConversationIfActive,
      sendFallbackText: async () => {},
    };

    const emitted: Array<{ phase: string; conversationId?: string; reply?: string }> = [];
    const result = await runVoiceTextCommand("帮我安排明天", host, (status) => emitted.push(status));

    expect(result.phase).toBe("done");
    expect(result.conversationId).toBeTruthy();
    expect(result.reply).toContain("整理本周复盘笔记并提前规划明天重点任务");
    expect(saved!.aiConversations).toHaveLength(1);
    expect(saved!.aiConversations![0]!.id).toBe(result.conversationId);
    expect(saved!.aiConversations![0]!.messages).toHaveLength(2);
    expect(saved!.aiConversations![0]!.messages[0]!.content).toBe("帮我安排明天");
    expect(saved!.activeAiConversationId).toBe("existing_conv");

    await runVoiceHudAction({ type: "open-app", conversationId: result.conversationId }, host, () => {});
    expect(openAiPanel).toHaveBeenCalledWith(result.conversationId);
  });

  it("keeps sticky conversationId across commands and rotates on reset", async () => {
    let saved: PlannerData | null = makeData();
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => saved,
      getSettings: () => null,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel: vi.fn(),
      saveData: async (next) => { saved = next; },
      sendFallbackText: async () => {},
    };

    const initialId = getStickyVoiceConversationId();
    const first = await runVoiceTextCommand("第一轮问题", host, () => {});
    const second = await runVoiceTextCommand("第二轮追问", host, () => {});
    expect(first.conversationId).toBe(initialId);
    expect(second.conversationId).toBe(initialId);

    const nextId = resetStickyVoiceConversation();
    expect(nextId).not.toBe(initialId);
    const third = await runVoiceTextCommand("新对话第一轮", host, () => {});
    expect(third.conversationId).toBe(nextId);
  });

  it("reschedule_task and duplicate-move create_task move tasks in-place without duplicating", async () => {
    const existingTask = {
      id: "task_now",
      title: "写周报",
      dueDate: "2027-01-02",
      completed: false,
      estimatedHours: 1,
      timelineRecords: [
        { id: "rec_old", scheduledDate: "2027-01-02", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" },
        { id: "rec_done", scheduledDate: "2027-01-01", scheduledStart: "09:00", scheduledEnd: "09:30", executionStatus: "completed" },
      ],
    };
    let current = { ...makeData(), tasks: [existingTask] } as unknown as PlannerData;
    const ops = {
      saveTaskOp: vi.fn(async (next: PlannerData) => { current = next; }),
      saveData: vi.fn(async (next: PlannerData) => { current = next; }),
      makeTask: vi.fn((title: string, dueDate: string) => ({ id: "task_new", title, dueDate, completed: false, timelineRecords: [] })),
      normalizeDuration: (m: number) => m || 30,
      normalizeStart: (s: string) => s,
      createScheduledRecord: (_t: any, date: string, start: string, dur: number) => ({
        id: `rec_${start}`,
        scheduledDate: date,
        scheduledStart: start,
        scheduledEnd: start === "14:00" ? "15:00" : "16:30",
        executionStatus: "scheduled" as const,
      }),
      todayIso: () => "2027-01-02",
      nowIso: () => "2027-01-02T10:00:00.000Z",
    } as unknown as VoiceHudLocalOps;

    const applier = createLocalChatActionsApplier(() => current, ops);
    const res1 = await applier([
      { type: "reschedule_task", taskId: "task_now", date: "2027-01-02", start: "14:00" } as any,
    ], "把现在的任务放到下午两点");
    expect(current.tasks).toHaveLength(1);
    expect(res1.applied[0]?.operation).toBe("reschedule");
    expect(current.tasks[0]!.timelineRecords?.some((r) => r.id === "rec_done")).toBe(true);
    expect(current.tasks[0]!.timelineRecords?.filter((r) => r.executionStatus === "scheduled")).toHaveLength(1);
    expect(current.tasks[0]!.timelineRecords?.find((r) => r.executionStatus === "scheduled")?.scheduledStart).toBe("14:00");

    // Duplicate-move guard rewrites create_task matching an open task on move phrasing
    const res2 = await applier([
      { type: "create_task", title: "写周报", date: "2027-01-02", start: "15:30" } as any,
    ], "把写周报挪到下午三点半");
    expect(current.tasks).toHaveLength(1);
    expect(res2.applied[0]?.operation).toBe("reschedule");
    expect(current.tasks[0]!.timelineRecords?.find((r) => r.executionStatus === "scheduled")?.scheduledStart).toBe("15:30");
  });

  it("local complete_task checks off timelineRecords and open-app with target jumps directly to timeline", async () => {
    const task = {
      id: "task_last",
      title: "复习高数",
      dueDate: "2027-01-03",
      completed: false,
      timelineRecords: [
        { id: "rec_tmrw", taskId: "task_last", scheduledDate: "2027-01-03", scheduledStart: "10:00", scheduledEnd: "11:00", executionStatus: "scheduled" },
      ],
    };
    let current = { ...makeData(), tasks: [task] } as unknown as PlannerData;
    const ops = {
      openExecute: vi.fn(),
      openPlanning: vi.fn(),
      setSelectedDate: vi.fn(),
      focusTimeline: vi.fn(),
      saveTaskOp: vi.fn(async (next: PlannerData) => { current = next; }),
      saveData: vi.fn(async (next: PlannerData) => { current = next; }),
      todayIso: () => "2027-01-02",
      nowIso: () => "2027-01-02T10:00:00.000Z",
    } as unknown as VoiceHudLocalOps;

    const applier = createLocalChatActionsApplier(() => current, ops);
    const res = await applier([{ type: "complete_task", taskId: "task_last", completed: true } as any], "把刚才的任务打个勾");
    expect(current.tasks[0]!.completed).toBe(true);
    expect(current.tasks[0]!.timelineRecords?.[0]?.executionStatus).toBe("completed");
    expect(res.applied[0]?.date).toBe("2027-01-03");
    expect(res.applied[0]?.start).toBe("10:00");

    const openAiPanel = vi.fn();
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => false,
      getData: () => current,
      getSettings: () => null,
      localOps: ops,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel,
      sendFallbackText: async () => {},
    };

    await runVoiceHudAction({
      type: "open-app",
      conversationId: "conv_1",
      target: { entity: "task", targetId: "task_last", date: "2027-01-03", start: "10:00" },
    }, host, () => {});
    expect(ops.openExecute).toHaveBeenCalledTimes(1);
    expect(ops.setSelectedDate).toHaveBeenCalledWith("2027-01-03");
    expect(ops.focusTimeline).toHaveBeenCalledWith("2027-01-03", "10:00", "task_last", undefined, {
      recordId: "rec_tmrw",
      placement: "timeline",
    });
    expect(openAiPanel).not.toHaveBeenCalled();

    await runVoiceHudAction({ type: "open-app", conversationId: "conv_1" }, host, () => {});
    expect(openAiPanel).toHaveBeenCalledWith("conv_1");
  });

  it("returns fallback-text recommendations when voice transcription is empty or fails", async () => {
    vi.mocked(callAiAssistant).mockResolvedValueOnce({
      ok: true,
      reply: "",
      transcript: "   ",
      actions: [],
    } as any);
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => makeData(),
      getSettings: () => null,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel: vi.fn(),
      sendFallbackText: async () => {},
    };
    const emitted: Array<{ phase: string; placeholder?: string }> = [];
    const res = await runVoiceAudioToCommand({ audioBase64: "ZmFrZQ==", mimeType: "audio/wav" }, host, (s) => emitted.push(s));
    expect(res.phase).toBe("fallback-text");
    expect(res.placeholder).toContain("推荐");
  });

  it("emits done BEFORE refreshRemote resolves and forces instant reasoningMode + voice_hud source", async () => {
    const events: string[] = [];
    let releaseRefresh!: () => void;
    const refreshPromise = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    vi.mocked(callAiAssistant).mockResolvedValueOnce({
      ok: true,
      reply: "已创建",
      actions: [],
      agent: {
        runId: "run_fast",
        trace: [],
        pending: [],
        applied: [{ commandId: "c1", entity: "task", operation: "create", targetId: "t1", title: "开会" }],
      },
    } as any);
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => makeData(),
      getSettings: () => ({ reasoningMode: "high" } as any),
      refreshRemote: async () => {
        events.push("refresh:start");
        await refreshPromise;
        events.push("refresh:end");
      },
      applyClientActions: () => { events.push("clientActions"); },
      openAiPanel: vi.fn(),
      saveData: async () => { events.push("saveData"); },
      sendFallbackText: async () => {},
    };
    const res = await runVoiceTextCommand("复杂一点的多步规划请求", host, (status) => {
      events.push(`emit:${status.phase}`);
    });
    expect(res.phase).toBe("done");
    expect(events.indexOf("emit:done")).toBeGreaterThan(-1);
    expect(events.indexOf("emit:done")).toBeLessThan(events.indexOf("refresh:end") === -1 ? Infinity : events.indexOf("refresh:end"));
    expect(vi.mocked(callAiAssistant).mock.calls.at(-1)?.[0]).toMatchObject({
      reasoningMode: "instant",
      context: expect.objectContaining({ source: "voice_hud" }),
    });
    releaseRefresh();
    await refreshPromise;
  });

  it("executes natural-language schedule and reschedule locally without calling Cloud AI", async () => {
    const callsBefore = vi.mocked(callAiAssistant).mock.calls.length;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    let current = {
      ...makeData(),
      tasks: [{
        id: "t_now",
        title: "写周报",
        completed: false,
        dueDate: today,
        estimatedHours: 1,
        timelineRecords: [{ id: "r_now", taskId: "t_now", scheduledDate: today, scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }],
      }],
    } as unknown as PlannerData;
    const ops = {
      saveTaskOp: vi.fn(async (next: PlannerData) => { current = next; }),
      saveData: vi.fn(async (next: PlannerData) => { current = next; }),
      makeTask: vi.fn((title: string, dueDate: string) => ({ id: "t_created", title, dueDate, completed: false, estimatedHours: 0.5, timelineRecords: [] })),
      normalizeDuration: (m: number) => m || 30,
      normalizeStart: (s: string) => s,
      createScheduledRecord: (task: any, date: string, start: string, dur: number) => ({
        id: `rec_${start}`,
        taskId: task.id,
        scheduledDate: date,
        scheduledStart: start,
        scheduledEnd: start === "09:30" ? "10:30" : start === "20:00" ? "21:00" : "10:00",
        executionStatus: "scheduled" as const,
      }),
      todayIso: () => today,
      nowIso: () => `${today}T09:15:00.000Z`,
    } as unknown as VoiceHudLocalOps;
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => current,
      getSettings: () => null,
      getUiState: () => ({ treeView: false, timelineView: "daily", selectedDate: today, focusedId: "t_now", timerRunning: true, timerTaskId: "t_now", timerElapsed: 10 }),
      localOps: ops,
      refreshRemote: vi.fn(async () => {}),
      applyClientActions: () => {},
      openAiPanel: vi.fn(),
      sendFallbackText: async () => {},
    };

    const r1 = await runVoiceTextCommand("把现在的任务推迟半小时", host, () => {});
    expect(r1.phase).toBe("done");
    expect(r1.source).toBe("local");
    expect(current.tasks[0]!.timelineRecords?.[0]?.scheduledStart).toBe("09:30");

    const r2 = await runVoiceTextCommand("今晚八点读书一小时", host, () => {});
    expect(r2.phase).toBe("done");
    expect(r2.source).toBe("local");
    expect(current.tasks.some((t) => t.title === "读书")).toBe(true);
    expect(vi.mocked(callAiAssistant).mock.calls.length).toBe(callsBefore);
  });

  it("collects deduplicated workspace vocabulary for voice transcription biasing", async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const data = {
      ...makeData(),
      tasks: [
        { id: "t1", title: "Mock3分析", completed: false },
        { id: "t2", title: "Mock3分析", completed: false },
        { id: "t3", title: "x", completed: false },
        { id: "t4", title: "考三分期", completed: true, timelineRecords: [{ id: "r1", scheduledDate: today }] },
      ],
      habits: [{ id: "h1", title: "TARA", archived: false }],
      projects: [{ id: "p1", title: "笔面试", archivedAt: undefined, completed: false }],
    } as unknown as PlannerData;
    const vocab = collectVoiceVocabulary(data);
    expect(vocab).toEqual(["Mock3分析", "考三分期", "TARA", "笔面试"]);
  });

  it("serializes agent_undo behind flushPendingSync and awaits refreshRemote before emitting undone", async () => {
    const order: string[] = [];
    vi.mocked(decideAgentRun).mockImplementationOnce(async () => {
      order.push("decide_undo");
      return { ok: true, reply: "已撤回", actions: [], agent: { runId: "run_1", trace: [], applied: [{ commandId: "u1", entity: "task", operation: "update", title: "Mock3分析" }], pending: [] } };
    });
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => makeData(),
      getSettings: () => null,
      flushPendingSync: async () => { order.push("flush"); },
      refreshRemote: async () => {
        await new Promise((r) => setTimeout(r, 10));
        order.push("refresh");
      },
      applyClientActions: () => {},
      openAiPanel: () => {},
      sendFallbackText: async () => {},
    };
    const emitted: Array<{ phase: string; transcript?: string }> = [];
    await runVoiceHudAction({ type: "undo", runId: "run_1", conversationId: "c1" }, host, (s) => {
      if (s.phase === "undone") order.push("emit_undone");
      emitted.push(s);
    });
    expect(order).toEqual(["flush", "decide_undo", "refresh", "emit_undone"]);
    expect(emitted.at(-1)).toMatchObject({ phase: "undone", transcript: "Mock3分析" });
  });

  it("supports single-item undo emitting partial-undone and accurate all-day/candidate locate", async () => {
    vi.mocked(decideAgentRun).mockImplementationOnce(async (_mode, _runId, _sig, commandId) => ({
      ok: true,
      reply: "已撤回该项操作。",
      actions: [],
      agent: { runId: "run_multi", trace: [], applied: [{ commandId: "u2", entity: "task", operation: "restore_entity", title: "B" }], pending: [], undoneCommandId: commandId, remainingUndoCount: 1 } as never,
    }));
    const ops = {
      openExecute: vi.fn(),
      setSelectedDate: vi.fn(),
      focusTimeline: vi.fn(),
      todayIso: () => "2027-01-02",
    } as unknown as VoiceHudLocalOps;
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => ({
        ...makeData(),
        tasks: [
          { id: "t_all", title: "订酒店", scheduledDate: "2027-01-03" },
          { id: "t_cand", title: "整理笔记", dueDate: "2027-01-04" },
        ],
      } as unknown as PlannerData),
      getSettings: () => null,
      localOps: ops,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel: () => {},
      sendFallbackText: async () => {},
    };
    const emitted: Array<{ phase: string; undoneCommandId?: string }> = [];
    await runVoiceHudAction({ type: "undo", runId: "run_multi", commandId: "c2", conversationId: "c1" }, host, (s) => emitted.push(s));
    expect(decideAgentRun).toHaveBeenCalledWith("agent_undo", "run_multi", expect.any(AbortSignal), "c2");
    expect(emitted.at(-1)).toMatchObject({ phase: "partial-undone", undoneCommandId: "c2" });

    await runVoiceHudAction({ type: "focus-entity", entity: "task", targetId: "t_all", detail: "allDay", date: "2027-01-03" }, host, () => {});
    expect(ops.focusTimeline).toHaveBeenCalledWith("2027-01-03", "", "t_all", undefined, { placement: "allDay" });

    await runVoiceHudAction({ type: "focus-entity", entity: "task", targetId: "t_cand" }, host, () => {});
    expect(ops.focusTimeline).toHaveBeenCalledWith("2027-01-04", "", "t_cand", undefined, { placement: "candidate" });
  });

  it("handles instant local all-day creation/conversion and uses single-hop voice_agent on cloud audio", async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const td = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const tomorrow = `${td.getFullYear()}-${String(td.getMonth() + 1).padStart(2, "0")}-${String(td.getDate()).padStart(2, "0")}`;
    let current: PlannerData = {
      ...makeData(),
      tasks: [{ id: "t_cur", title: "写报告", dueDate: today, timelineRecords: [{ id: "r1", taskId: "t_cur", scheduledDate: today, scheduledStart: "14:00", scheduledEnd: "15:00", executionStatus: "scheduled" }] }] as PlannerData["tasks"],
    };
    const ops = {
      saveTaskOp: vi.fn(async (next: PlannerData) => { current = next; }),
      saveData: vi.fn(async (next: PlannerData) => { current = next; }),
      makeTask: (title: string, dueDate: string) => ({ id: "t_new", title, dueDate, category: "personal", priority: "medium", notes: "", goalId: "", completed: false, estimatedHours: 0.5, subtasks: [], order: 1, createdAt: "", updatedAt: "" }),
      normalizeDuration: (m: number) => m,
      normalizeStart: (s: string) => s,
      createScheduledRecord: (task: any, date: string, start: string) => ({ id: "r_new", taskId: task.id, scheduledDate: date, scheduledStart: start, scheduledEnd: "15:00", executionStatus: "scheduled" as const }),
      todayIso: () => today,
      nowIso: () => `${today}T09:00:00.000Z`,
    } as unknown as VoiceHudLocalOps;
    const callsBefore = vi.mocked(callAiAssistant).mock.calls.length;
    const host: VoiceHudHost = {
      lang: "zh",
      isCloud: () => true,
      getData: () => current,
      getSettings: () => null,
      getUiState: () => ({ treeView: false, timelineView: "daily", selectedDate: today, focusedId: "t_cur", timerRunning: false, timerElapsed: 0 }),
      localOps: ops,
      refreshRemote: async () => {},
      applyClientActions: () => {},
      openAiPanel: () => {},
      sendFallbackText: async () => {},
    };
    const r1 = await runVoiceTextCommand("明天全天加个订酒店", host, () => {});
    expect(r1.source).toBe("local");
    expect(current.tasks.find((t) => t.title === "订酒店")).toMatchObject({ scheduledDate: tomorrow, scheduledStart: undefined });
    const r2 = await runVoiceTextCommand("把现在的任务放到全天", host, () => {});
    expect(r2.source).toBe("local");
    expect(current.tasks.find((t) => t.id === "t_cur")).toMatchObject({ scheduledDate: today, scheduledStart: undefined, timelineRecords: [] });
    expect(vi.mocked(callAiAssistant).mock.calls.length).toBe(callsBefore);

    vi.mocked(callAiAssistant).mockResolvedValueOnce({
      ok: true,
      transcript: "总结一下今天",
      reply: "今天有一项全天任务",
      actions: [],
      agent: { runId: "r_va", trace: [], applied: [], pending: [] },
    });
    const emitted: Array<{ phase: string }> = [];
    const r3 = await runVoiceAudioToCommand({ audioBase64: "AAA=", mimeType: "audio/wav" }, host, (s) => emitted.push(s));
    expect(vi.mocked(callAiAssistant).mock.calls.at(-1)?.[0]).toMatchObject({ mode: "voice_agent", audioBase64: "AAA=" });
    expect(r3.phase).toBe("done");
    expect(r3.transcript).toBe("总结一下今天");
  });
});
