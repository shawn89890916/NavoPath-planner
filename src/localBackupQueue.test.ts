import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalBackupQueue } from "./localBackupQueue";

describe("local backup queue", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-09T08:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("writes all separate edits in one batch after a quiet gap", async () => {
    const write = vi.fn(async (_batch: Array<{ title: string; exportedAt: string }>) => true);
    const queue = createLocalBackupQueue<{ title: string }>(write);
    queue.capture({ title: "A" });
    queue.capture({ title: "B" });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledOnce();
    const snapshot = write.mock.calls[0];
    expect(snapshot[0].map(({ title }) => title)).toEqual(["A", "B"]);
    expect(snapshot[0][0].exportedAt < snapshot[0][1].exportedAt).toBe(true);
  });

  it("writes by five minutes during active editing and bounds the batch to the newest fifty edits", async () => {
    const write = vi.fn(async (_batch: Array<{ step: number }>) => true);
    const queue = createLocalBackupQueue<{ step: number }>(write);
    for (let i = 0; i < 60; i += 1) {
      queue.capture({ step: i });
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][0].map(({ step }) => step)).toEqual(Array.from({ length: 50 }, (_, n) => n + 10));
  });

  it("flushes early at a lifecycle boundary, retries failures, and stops queued work when disabled", async () => {
    const write = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const queue = createLocalBackupQueue<{ text: string }>(write);
    queue.capture({ text: "edited" });
    await queue.flush();
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1][0]).toEqual(write.mock.calls[0][0]);
    queue.capture({ text: "discarded on reset" });
    queue.clear();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(write).toHaveBeenCalledTimes(2);
  });
});
