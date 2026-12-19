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
      await backupNow.props.onClick();
    });
    expect(writeSnapshot).toHaveBeenCalledWith(expect.objectContaining({ forceStamped: true }));
    act(() => tree.unmount());
  });

  it("imports a JSON backup from the actual settings control after making a safety snapshot", async () => {
    const data = emptyData();
    const settings = getDefaultSettings();
    const writeSnapshot = vi.fn().mockResolvedValue({ ok: true });
    const onSave = vi.fn(), onSaveData = vi.fn();
    const file = { size: 800, text: vi.fn().mockResolvedValue(JSON.stringify({ data, settings: { ...settings, language: "en" } })) };
    const input = { files: [file], type: "", accept: "", click: vi.fn(), onchange: undefined as (() => Promise<void>) | undefined };
    vi.stubGlobal("window", { desktopApi: { writeSnapshot, listSnapshots: async () => ({ ok: true, snapshots: [] }) } });
    vi.stubGlobal("document", { createElement: vi.fn(() => input) });
    vi.stubGlobal("confirm", vi.fn(() => true));
    let tree!: ReactTestRenderer;
    await act(async () => { tree = create(<LocalAutoBackupControls data={data} settings={settings} lang="zh" onSave={onSave} onSaveData={onSaveData} />); });
    const button = tree.root.findAllByType("button").find(item => item.children.includes("导入"))!;
    await act(async () => {
      button.props.onClick();
      await input.onchange?.();
    });
    expect(input.click).toHaveBeenCalled();
    expect(writeSnapshot).toHaveBeenCalledWith(expect.objectContaining({ forceStamped: true }));
    expect(onSaveData).toHaveBeenCalledWith(expect.objectContaining({ tasks: [] }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ language: "en" }));
    act(() => tree.unmount());
  });

  it("rejects a newer backup before asking to replace the workspace", async () => {
    const data = emptyData(), settings = getDefaultSettings();
    const onSave = vi.fn(), onSaveData = vi.fn(), confirm = vi.fn();
    const file = { size: 100, text: async () => JSON.stringify({ version: 99, data, settings }) };
    const input = { files: [file], click: vi.fn(), onchange: undefined as (() => Promise<void>) | undefined };
    vi.stubGlobal("window", { desktopApi: { listSnapshots: async () => ({ ok: true, snapshots: [] }) } });
    vi.stubGlobal("document", { createElement: () => input });
    vi.stubGlobal("confirm", confirm);
    let tree!: ReactTestRenderer;
    await act(async () => { tree = create(<LocalAutoBackupControls data={data} settings={settings} lang="zh" onSave={onSave} onSaveData={onSaveData} />); });
    const button = tree.root.findAllByType("button").find(item => item.children.includes("导入"))!;
    await act(async () => { button.props.onClick(); await input.onchange?.(); });
    expect(confirm).not.toHaveBeenCalled();
    expect(onSaveData).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain("此备份版本不受支持");
    act(() => tree.unmount());
  });
});
