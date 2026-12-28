import { describe, expect, it, vi } from "vitest";
import { createRetryableLoader } from "./retryableImport";

describe("createRetryableLoader", () => {
  it("caches a resolved module and avoids re-importing on subsequent calls", async () => {
    const mod = { answer: 42 };
    const importer = vi.fn(async () => mod);
    const loader = createRetryableLoader(importer);

    expect(loader.current()).toBeNull();
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toBe(mod);
    expect(second).toBe(mod);
    expect(loader.current()).toBe(mod);
    expect(importer).toHaveBeenCalledTimes(1);

    const third = await loader.load();
    expect(third).toBe(mod);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it("clears a rejected promise so a later call can retry and succeed", async () => {
    const mod = { ready: true };
    const importer = vi
      .fn<() => Promise<typeof mod>>()
      .mockRejectedValueOnce(new Error("chunk load failed"))
      .mockResolvedValueOnce(mod);
    const loader = createRetryableLoader(importer);

    await expect(loader.load()).rejects.toThrow("chunk load failed");
    expect(loader.current()).toBeNull();
    expect(importer).toHaveBeenCalledTimes(1);

    const loaded = await loader.load();
    expect(loaded).toBe(mod);
    expect(loader.current()).toBe(mod);
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("propagates a failing in-flight import to concurrent callers before resetting", async () => {
    let rejectPending!: (reason?: unknown) => void;
    const mod = { ok: true };
    const importer = vi
      .fn<() => Promise<typeof mod>>()
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectPending = reject; }))
      .mockResolvedValueOnce(mod);
    const loader = createRetryableLoader(importer);

    const p1 = loader.load();
    const p2 = loader.load();
    rejectPending(new Error("offline"));

    await expect(p1).rejects.toThrow("offline");
    await expect(p2).rejects.toThrow("offline");
    expect(loader.current()).toBeNull();
    expect(importer).toHaveBeenCalledTimes(1);

    await expect(loader.load()).resolves.toBe(mod);
    expect(importer).toHaveBeenCalledTimes(2);
  });
});
