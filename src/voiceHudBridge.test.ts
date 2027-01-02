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
  createLocalChatActionsApplier,
  getStickyVoiceConversationId,
  resetStickyVoiceConversation,
  runVoiceHudAction,
  runVoiceTextCommand,
  type VoiceHudHost,
  type VoiceHudLocalOps,
} from "./voiceHudBridge";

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
});
