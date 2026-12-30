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

import { cleanVoiceReply, runVoiceHudAction, runVoiceTextCommand, type VoiceHudHost } from "./voiceHudBridge";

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
});
