import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildWebLocalBackupRecord,
  listLocalBackupSnapshots,
  openLocalBackupDirectory,
  readLocalBackupSnapshot,
  writeLocalBackupSnapshot,
} from "./localAutoBackup";
import type { PlannerData } from "./types";

describe("localAutoBackup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("summarizes task and project counts for web backup records", () => {
    const data = {
      version: 1,
      importedSeedVersion: "test",
      generatedAt: "2026-12-02T00:00:00.000Z",
      goals: [],
      projects: [{ id: "p1", title: "Work", color: "#584D3D", createdAt: "1" }],
      tasks: [
        { id: "t1", title: "A", dueDate: "", category: "personal", priority: null, notes: "", goalId: "", completed: false, estimatedHours: 1, order: 0, subtasks: [], createdAt: "1", updatedAt: "1" },
        { id: "t2", title: "B", dueDate: "", category: "personal", priority: null, notes: "", goalId: "", completed: true, estimatedHours: 1, order: 1, subtasks: [], createdAt: "1", updatedAt: "1" },
      ],
      longTasks: [],
      events: [],
      notes: [],
      drafts: [],
      chat: [],
      aiMemories: [],
      timeEntries: [],
    } as unknown as PlannerData;

    const record = buildWebLocalBackupRecord({ data, settings: { language: "zh" } }, "navopath-snapshot-latest.json", "2026-12-02T08:00:00.000Z");
    expect(record.isLatest).toBe(true);
    expect(record.taskCount).toBe(2);
    expect(record.projectCount).toBe(1);
    expect(record.sizeBytes).toBeGreaterThan(0);
    expect(record.payload.settings?.language).toBe("zh");
  });

  it("delegates snapshot listing, reading, writing, and folder opening to desktopApi when available", async () => {
    const writeSnapshot = vi.fn().mockResolvedValue({ ok: true });
    const listSnapshots = vi.fn().mockResolvedValue({
      ok: true,
      directory: "C:\\Users\\Test\\AppData\\Roaming\\NavoPath",
      snapshots: [
        { fileName: "navopath-snapshot-2026-12-02T08-00-00-000Z.json", exportedAt: "2026-12-02T08:00:00.000Z", appVersion: "2.0.0-beta.17", sizeBytes: 512, taskCount: 3, projectCount: 1, isLatest: false },
      ],
    });
    const readSnapshot = vi.fn().mockResolvedValue({ ok: true, payload: { data: { tasks: [], projects: [] }, settings: {} } });
    const openBackupDirectory = vi.fn().mockResolvedValue({ ok: true, directory: "C:\\Users\\Test\\AppData\\Roaming\\NavoPath" });

    vi.stubGlobal("window", {
      desktopApi: { writeSnapshot, listSnapshots, readSnapshot, openBackupDirectory },
    });

    expect(await writeLocalBackupSnapshot({ data: null, forceStamped: true })).toEqual({ ok: true, error: undefined });
    expect(writeSnapshot).toHaveBeenCalledWith({ data: null, forceStamped: true });

    const listed = await listLocalBackupSnapshots();
    expect(listed.directory).toBe("C:\\Users\\Test\\AppData\\Roaming\\NavoPath");
    expect(listed.snapshots[0]).toMatchObject({ id: "navopath-snapshot-2026-12-02T08-00-00-000Z.json", taskCount: 3 });

    expect(await readLocalBackupSnapshot("navopath-snapshot-2026-12-02T08-00-00-000Z.json")).toEqual({ data: { tasks: [], projects: [] }, settings: {} });
    expect(await openLocalBackupDirectory()).toEqual({ ok: true, error: undefined });
  });
});
