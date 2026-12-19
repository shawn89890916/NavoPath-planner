import { afterEach, describe, expect, it, vi } from "vitest";
import { streamAiReply } from "./aiAdaptiveSuggestions";
import type { AiSessionMessage } from "./WorkspacePresentation";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("streamAiReply", () => {
  it("streams only the target message and finishes its running steps", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout });
    let messages = [
      { id: "other", role: "user", content: "hello" },
      { id: "answer", role: "assistant", content: "", status: "thinking", steps: [{ label: "Generate", status: "running" }] },
    ] as AiSessionMessage[];
    const updates: AiSessionMessage[][] = [];
    const pending = streamAiReply("answer", "A response long enough to stream", transform => {
      messages = transform(messages);
      updates.push(messages);
    });
    expect(updates[0][1].content).toBe("A response l");
    await vi.runAllTimersAsync();
    await pending;
    expect(messages[0].content).toBe("hello");
    expect(messages[1]).toMatchObject({
      content: "A response long enough to stream", status: "done", streaming: false,
      steps: [{ label: "Generate", status: "done" }],
    });
    expect(updates.length).toBeGreaterThan(1);
  });
});
