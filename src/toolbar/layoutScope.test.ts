import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, ToolbarLayoutConfig } from "../types";
import {
  layoutLocalOnlyKey,
  localLayoutSnapshotKey,
  readLayoutLocalOnly,
  readLocalLayoutSnapshot,
  resolveWorkspaceLayout,
  setLayoutCloudSync,
  updateWorkspaceLayout,
} from "./layoutScope";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear() { store.clear(); },
    getItem(key: string) { return store.has(key) ? store.get(key)! : null; },
    key(index: number) { return [...store.keys()][index] ?? null; },
    removeItem(key: string) { store.delete(key); },
    setItem(key: string, value: string) { store.set(key, String(value)); },
  };
}

describe("layoutScope", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const storage = createMemoryStorage();
    const listeners = new Map<string, Set<EventListener>>();
    vi.stubGlobal("window", {
      localStorage: storage,
      addEventListener(type: string, listener: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(listener);
      },
      removeEventListener(type: string, listener: EventListener) {
        listeners.get(type)?.delete(listener);
      },
      dispatchEvent(event: Event) {
        listeners.get(event.type)?.forEach((fn) => fn(event));
        return true;
      },
    });
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: Window }).window;
    } else {
      vi.stubGlobal("window", originalWindow);
    }
  });

  it("defaults to cloud sync enabled and writes updates via saveSettings", () => {
    const saveSettings = vi.fn();
    expect(readLayoutLocalOnly("acct-1")).toBe(false);

    const resolved = resolveWorkspaceLayout({ taskPaneSide: "right" }, "acct-1");
    expect(resolved).toEqual({ localOnly: false, taskPaneSide: "right", toolbarLayout: undefined });

    const result = updateWorkspaceLayout({ taskPaneSide: "left" }, { accountScope: "acct-1", saveSettings });
    expect(result).toEqual({ localOnly: false, persisted: "cloud" });
    expect(saveSettings).toHaveBeenCalledWith({ taskPaneSide: "left" });
  });

  it("snapshots layout on disable, ignores remote settings, and skips saveSettings while local-only", () => {
    const saveSettings = vi.fn();
    const customToolbar: ToolbarLayoutConfig = { version: 1, items: ["builtin:brand", "spacer:flex:main", "builtin:settings"] };

    setLayoutCloudSync(false, {
      accountScope: "acct-1",
      currentSettings: { taskPaneSide: "right", toolbarLayout: customToolbar },
      saveSettings,
    });
    expect(window.localStorage.getItem(layoutLocalOnlyKey("acct-1"))).toBe("1");
    expect(readLocalLayoutSnapshot("acct-1")).toMatchObject({ taskPaneSide: "right", toolbarLayout: customToolbar });
    expect(saveSettings).not.toHaveBeenCalled();

    const result = updateWorkspaceLayout({ taskPaneSide: "left" }, { accountScope: "acct-1", saveSettings });
    expect(result).toEqual({ localOnly: true, persisted: "local" });
    expect(saveSettings).not.toHaveBeenCalled();

    // Remote cloud value is ignored while localOnly is active
    const resolved = resolveWorkspaceLayout({ taskPaneSide: "right", toolbarLayout: undefined }, "acct-1");
    expect(resolved.localOnly).toBe(true);
    expect(resolved.taskPaneSide).toBe("left");
    expect(resolved.toolbarLayout).toEqual(customToolbar);
  });

  it("adopts cloud layout when re-enabling sync if cloud has custom settings", () => {
    const saveSettings = vi.fn();
    const localToolbar: ToolbarLayoutConfig = { version: 1, items: ["builtin:brand", "builtin:search"] };
    const cloudToolbar: ToolbarLayoutConfig = { version: 1, items: ["builtin:brand", "builtin:settings"] };

    setLayoutCloudSync(false, {
      accountScope: "acct-2",
      currentSettings: { taskPaneSide: "left", toolbarLayout: localToolbar },
      saveSettings,
    });
    const res = setLayoutCloudSync(true, {
      accountScope: "acct-2",
      currentSettings: { taskPaneSide: "right", toolbarLayout: cloudToolbar },
      hasCloudTaskPaneSide: true,
      saveSettings,
    });
    expect(res.localOnly).toBe(false);
    expect(res.pushedToCloud).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(resolveWorkspaceLayout({ taskPaneSide: "right", toolbarLayout: cloudToolbar }, "acct-2")).toEqual({
      localOnly: false,
      taskPaneSide: "right",
      toolbarLayout: cloudToolbar,
    });
  });

  it("pushes local layout to cloud when re-enabling sync if cloud was unset", () => {
    const saveSettings = vi.fn();
    const localToolbar: ToolbarLayoutConfig = { version: 1, items: ["builtin:brand", "builtin:task-pane-side"] };

    window.localStorage.setItem(layoutLocalOnlyKey("acct-3"), "1");
    window.localStorage.setItem(localLayoutSnapshotKey("acct-3"), JSON.stringify({
      taskPaneSide: "right",
      toolbarLayout: localToolbar,
      updatedAt: "2026-12-26T00:00:00.000Z",
    }));

    const res = setLayoutCloudSync(true, {
      accountScope: "acct-3",
      currentSettings: {} as Pick<Settings, "taskPaneSide" | "toolbarLayout">,
      saveSettings,
    });
    expect(res.pushedToCloud).toEqual({ taskPaneSide: "right", toolbarLayout: localToolbar });
    expect(saveSettings).toHaveBeenCalledWith({ taskPaneSide: "right", toolbarLayout: localToolbar });
  });

  it("isolates local-only flags and snapshots across accounts", () => {
    const saveSettings = vi.fn();
    setLayoutCloudSync(false, {
      accountScope: "acct-a",
      currentSettings: { taskPaneSide: "right" },
      saveSettings,
    });
    expect(readLayoutLocalOnly("acct-a")).toBe(true);
    expect(readLayoutLocalOnly("acct-b")).toBe(false);
    expect(resolveWorkspaceLayout({ taskPaneSide: "left" }, "acct-b").taskPaneSide).toBe("left");
    expect(resolveWorkspaceLayout({ taskPaneSide: "left" }, "acct-a").taskPaneSide).toBe("right");
  });

  it("isolates every local customization and fills only missing fields on reconnect", () => {
    const saveSettings = vi.fn();
    const options = { accountScope: "a", saveSettings };
    const taskPaneLayout = { version: 1 as const, sectionOrder: ["habits" as const] };
    setLayoutCloudSync(false, { ...options, currentSettings: { taskPaneLayout } });
    expect(readLocalLayoutSnapshot("a")?.taskPaneLayout?.sectionOrder.slice(0, 2)).toEqual(["intent", "habits"]);
    const timelineLayout = { version: 1 as const, hiddenControls: ["ai-fab" as const] };
    updateWorkspaceLayout({ timelineLayout, showIntentFilterBar: false }, options);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(resolveWorkspaceLayout({}, "b").timelineLayout).toBeUndefined();
    const currentSettings = { taskPaneLayout: { ...taskPaneLayout, sectionOrder: [] } };
    expect(resolveWorkspaceLayout(currentSettings, "a").taskPaneLayout?.sectionOrder.slice(0, 2)).toEqual(["intent", "habits"]);
    setLayoutCloudSync(true, { ...options, currentSettings });
    expect(saveSettings).toHaveBeenCalledWith({ timelineLayout, showIntentFilterBar: false, taskPaneSide: "left" });
    setLayoutCloudSync(false, { ...options, currentSettings: {} });
    expect(readLocalLayoutSnapshot("a")?.timelineLayout).toBeUndefined();
  });
});
