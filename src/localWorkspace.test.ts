import { describe, expect, it } from "vitest";
import { createLocalWorkspaceApi } from "./browserFallback";

function testStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); } };
}

describe("device-only workspace", () => {
  it("starts empty without a cloud account and restores edits on the next launch", async () => {
    const storage = testStorage();
    const first = createLocalWorkspaceApi(true, false, storage);
    const start = (await first.getBootstrap!()).data!;
    expect(await first.getAuthState!()).toEqual({ mode: "local", user: null, configured: true });
    expect(start.tasks).toEqual([]);
    expect(start.projects).toEqual([]);
    await first.saveData({ ...start, notes: [{ id: "device-note", content: "Offline note", createdAt: start.generatedAt, tags: [] }] });
    await first.saveSettings({ language: "zh" });
    const reopened = createLocalWorkspaceApi(true, false, storage);
    expect((await reopened.getData()).notes[0]?.content).toBe("Offline note");
    expect((await reopened.getSettings()).language).toBe("zh");
  });
  it("does not load, migrate, or overwrite previous preview or account storage", async () => {
    const storage = testStorage();
    storage.setItem("planner-preview-data", "previous-preview");
    storage.setItem("planner-preview-settings", "previous-settings");
    storage.setItem("sb-example-auth-token", "existing-account");
    const local = createLocalWorkspaceApi(true, false, storage);
    await local.saveData(await local.getData());
    await local.saveSettings({ language: "en" });
    expect(storage.getItem("planner-preview-data")).toBe("previous-preview");
    expect(storage.getItem("planner-preview-settings")).toBe("previous-settings");
    expect(storage.getItem("sb-example-auth-token")).toBe("existing-account");
  });
  it("does not claim successful persistence when browser storage is full", async () => {
    const local = createLocalWorkspaceApi(false, false, {
      ...testStorage(), setItem: () => { throw new Error("QuotaExceededError"); },
    });
    await expect(local.saveData(await local.getData())).rejects.toThrow("QuotaExceededError");
  });
});
