import { afterEach, describe, expect, it, vi } from "vitest";
import { streamAiReply } from "./aiAdaptiveSuggestions";
import { ownsAiRequest } from "./utils/aiRequestOwnership";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const state = {
    workspace: "account-a", request: null as AbortController | null, busy: false,
    actions: [] as string[], saves: [] as string[], updates: 0,
  };
  function start(response: Promise<string>) {
    state.request?.abort();
    const request = new AbortController();
    const workspace = state.workspace;
    state.request = request;
    state.busy = true;
    const owns = () => ownsAiRequest(request, workspace, state.request, state.workspace);
    const active = () => owns() && !request.signal.aborted;
    const done = (async () => {
      try {
        const reply = await response;
        if (!active()) return;
        state.actions.push(state.workspace + ":" + reply);
        await streamAiReply("answer", reply, () => { state.updates++; }, request.signal);
        if (!active()) return;
        state.saves.push(state.workspace + ":" + reply);
      } catch (error) {
        if (!request.signal.aborted) throw error;
      } finally {
        if (owns()) { state.request = null; state.busy = false; }
      }
    })();
    return { request, done };
  }
  return { state, start };
}

describe("AI workspace request ownership", () => {
  it("drops delayed actions and conversation writes after a workspace switch", async () => {
    const { state, start } = fixture();
    const response = deferred<string>();
    const old = start(response.promise);
    state.workspace = "account-b";
    response.resolve("A private response");
    await old.done;
    expect(state.actions).toEqual([]);
    expect(state.saves).toEqual([]);
    expect(state.updates).toBe(0);
  });

  it("does not clear a newer request's busy state in the old finally", async () => {
    const { state, start } = fixture();
    const first = deferred<string>(), second = deferred<string>();
    const old = start(first.promise);
    const current = start(second.promise);
    first.resolve("old");
    await old.done;
    expect(state.request).toBe(current.request);
    expect(state.busy).toBe(true);
    second.resolve("new");
    await current.done;
    expect(state.actions).toEqual(["account-a:new"]);
    expect(state.saves).toEqual(["account-a:new"]);
    expect(state.busy).toBe(false);
  });

  it("stops streaming and skips history on cancellation", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout });
    const { state, start } = fixture();
    const current = start(Promise.resolve("A response long enough to stream"));
    await Promise.resolve();
    expect(state.updates).toBe(1);
    current.request.abort();
    await vi.runAllTimersAsync();
    await current.done;
    expect(state.updates).toBe(1);
    expect(state.saves).toEqual([]);
    expect(state.busy).toBe(false);
  });

  it("cleans up a failed current request without saving", async () => {
    const { state, start } = fixture();
    const failed = start(Promise.reject(new Error("network failure")));
    await expect(failed.done).rejects.toThrow("network failure");
    expect(state.actions).toEqual([]);
    expect(state.saves).toEqual([]);
    expect(state.busy).toBe(false);
  });
});
