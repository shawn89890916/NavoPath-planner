import { describe, expect, it, vi } from "vitest";

describe("workspaceScope", () => {
  it("switches reactively in-window, persists to localStorage, and notifies subscribers", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, v: string) => store.set(key, v),
      removeItem: (key: string) => store.delete(key),
    });
    try {
      vi.resetModules();
      const scope = await import("./workspaceScope");
      const id = "11111111-1111-4111-8111-111111111111";
      const listener = vi.fn();
      const unsubscribe = scope.subscribeSpace(listener);

      expect(scope.workspaceScope("a")).toBe("a");
      expect(scope.getSpaceVersion()).toBe(0);

      scope.setSpace("a", id);
      expect(scope.selectedSpace("a")).toBe(id);
      expect(scope.workspaceScope("a")).toBe("a:" + id);
      expect(scope.workspaceScope("b")).toBe("b");
      expect(scope.getSpaceVersion()).toBe(1);
      expect(listener).toHaveBeenCalledTimes(1);

      // Re-setting the same ID is a no-op
      scope.setSpace("a", id);
      expect(listener).toHaveBeenCalledTimes(1);

      // Reload simulation reads persisted preference
      vi.resetModules();
      const reloaded = await import("./workspaceScope");
      expect(reloaded.workspaceScope("a")).toBe("a:" + id);
      expect(reloaded.workspaceScope("b")).toBe("b");

      // Invalid IDs normalize back to default ("")
      reloaded.setSpace("a", "not-a-uuid");
      expect(reloaded.workspaceScope("a")).toBe("a");

      // Switching back to default removes stored key
      scope.setSpace("a", "");
      expect(scope.workspaceScope("a")).toBe("a");
      expect(store.has("navopath.active-space:a")).toBe(false);
      unsubscribe();
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
