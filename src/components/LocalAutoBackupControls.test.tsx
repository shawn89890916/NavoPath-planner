import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import type { PlannerData } from "../types";
import { LocalAutoBackupControls } from "./LocalAutoBackupControls";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const emptyData = (): PlannerData => ({
  version: 1,
  importedSeedVersion: "test",
  generatedAt: "2026-12-02T00:00:00.000Z",
  goals: [],
  projects: [],
  tasks: [],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiMemories: [],
  timeEntries: [],
});

describe("LocalAutoBackupControls", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("toggles automatic local backup and triggers a manual backup snapshot", async () => {
    const writeSnapshot = vi.fn().mockResolvedValue({ ok: true });
    const listSnapshots = vi.fn().mockResolvedValue({
      ok: true,
      directory: "C:\\NavoPath\\backups",
      snapshots: [
        {
          fileName: "navopath-snapshot-2026-12-02T08-00-00-000Z.json",
          exportedAt: "2026-12-02T08:00:00.000Z",
          appVersion: "2.0.0-beta.17",
          sizeBytes: 2048,
          taskCount: 2,
          projectCount: 1,
          isLatest: false,
        },
      ],
    });
    vi.stubGlobal("window", {
      desktopApi: {
        writeSnapshot,
        listSnapshots,
        readSnapshot: vi.fn(),
        openBackupDirectory: vi.fn().mockResolvedValue({ ok: true }),
      },
    });

    const onSave = vi.fn();
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <LocalAutoBackupControls
          data={emptyData()}
          settings={getDefaultSettings()}
          lang="zh"
          onSave={onSave}
          onSaveData={() => {}}
        />,
      );
    });

    const toggle = tree.root.find((node) => node.type === "button" && node.props.role === "switch");
    await act(async () => {
      toggle.props.onClick();
    });
    expect(onSave).toHaveBeenCalledWith({ autoLocalBackupEnabled: false });

    const backupNow = tree.root.findAllByType("button").find((button) => button.children.includes("立即备份"))!;
    await act(async () => {
      backupNow.props.onClick();
    });
    expect(writeSnapshot).toHaveBeenCalledWith(expect.objectContaining({ forceStamped: true }));
    act(() => tree.unmount());
  });
});
