import { describe, expect, it, vi } from "vitest";
import { loadOwnedAiAudit } from "./utils/aiRequestOwnership";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function updates() {
  return { loading: vi.fn(), result: vi.fn(), error: vi.fn() };
}

function reset(ref: { current: AbortController | null }) {
  ref.current?.abort();
  ref.current = null;
}

describe("AI audit ownership", () => {
  it("ignores a superseded request and its cleanup", async () => {
    const ref = { current: null as AbortController | null };
    const old = deferred<string>();
    const next = deferred<string>();
    const update = updates();
    const first = loadOwnedAiAudit(ref, () => "A", () => old.promise, update);
    const oldRequest = ref.current!;
    const second = loadOwnedAiAudit(ref, () => "A", () => next.promise, update);
    expect(oldRequest.signal.aborted).toBe(true);
    old.reject(new Error("old failure"));
    await first;
    expect(update.error).not.toHaveBeenCalled();
    expect(update.loading.mock.calls).toEqual([[true], [true]]);
    next.resolve("new");
    await second;
    expect(update.result).toHaveBeenCalledExactlyOnceWith("new");
    expect(update.loading).toHaveBeenLastCalledWith(false);
    expect(ref.current).toBeNull();
  });

  it("ignores results and errors after a workspace change or reset", async () => {
    let workspace = "A";
    const ref = { current: null as AbortController | null };
    const old = deferred<string>();
    const update = updates();
    const first = loadOwnedAiAudit(ref, () => workspace, () => old.promise, update);
    workspace = "B";
    old.resolve("A data");
    await first;
    expect(update.result).not.toHaveBeenCalled();
    expect(update.loading.mock.calls).toEqual([[true]]);
    reset(ref);
    const pending = deferred<string>();
    const second = loadOwnedAiAudit(ref, () => workspace, () => pending.promise, update);
    reset(ref);
    pending.reject(new Error("closed"));
    await second;
    expect(update.error).not.toHaveBeenCalled();
  });

  it("reports a current request failure and clears loading", async () => {
    const update = updates();
    const error = new Error("offline");
    await loadOwnedAiAudit({ current: null }, () => "A", async () => { throw error; }, update);
    expect(update.error).toHaveBeenCalledExactlyOnceWith(error);
    expect(update.loading.mock.calls).toEqual([[true], [false]]);
  });
});

