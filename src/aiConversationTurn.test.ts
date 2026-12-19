import { describe, expect, it } from "vitest";
import { completeAiConversationTurn } from "./aiContext";
import type { AiConversation } from "./types";

const createConversation = (title: string): AiConversation => ({ id: "new", title, messages: [], createdAt: "1", updatedAt: "1" });
const turn = {
  conversationId: "active", assistantId: "a", userId: "u", message: "Hello",
  userCreatedAt: "2", createdAt: "3", lang: "en" as const, createConversation,
  actions: [], result: { ok: true as const, reply: "Reply", actions: [] },
};

describe("completeAiConversationTurn", () => {
  it("creates a missing conversation and preserves message IDs", () => {
    const [conversation] = completeAiConversationTurn(turn);
    expect(conversation).toMatchObject({ id: "active", title: "Hello", updatedAt: "3" });
    expect(conversation.messages.map(({ id, role, content }) => [id, role, content])).toEqual([
      ["u", "user", "Hello"], ["a", "assistant", "Reply"],
    ]);
  });

  it("keeps the active conversation, removes other empty conversations, and bounds history", () => {
    const active = { ...createConversation("Existing"), id: "active", messages: Array.from({ length: 80 }, () => ({
      role: "user" as const, content: "old", createdAt: "1",
    })) };
    const conversations = completeAiConversationTurn({ ...turn, conversations: [active, createConversation("Empty")] });
    expect(conversations).toHaveLength(1);
    expect(conversations[0].title).toBe("Existing");
    expect(conversations[0].messages).toHaveLength(80);
    expect(conversations[0].messages.at(-1)?.id).toBe("a");
  });
});
