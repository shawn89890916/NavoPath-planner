import { afterEach, expect, it, vi } from "vitest";
import { getDefaultSettings } from "./defaultSettings";
import { emptyLocalWorkspace } from "./browserFallback";
import { applyPlannerBackup } from "./restorePlannerBackup";
import { extensionService } from "./extensions/service";
import { writeLocalBackupSnapshot } from "./localAutoBackup";
import { normalizeExtensionPreferences } from "./extensions/packages";

vi.mock("./localAutoBackup", () => ({ writeLocalBackupSnapshot: vi.fn(async () => ({ ok: true })) }));
vi.mock("./extensions/service", () => ({ extensionService: {
  captureBackupData: vi.fn(),
  restoreBackupData: vi.fn(),
  prefetchBackupPackages: vi.fn(async () => ["Missing plugin"]),
} }));

const settings = getDefaultSettings();
const data = emptyLocalWorkspace();
const current = { data, settings };
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("checks confirmation, preserves a pre-import snapshot, and identifies missing plugins", async () => {
  vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
  const onData = vi.fn(), onSettings = vi.fn();
  const key = "official:reading";
  const extensions = normalizeExtensionPreferences({ installed: { [key]: {
    sourceId: "official", enabled: false, installedAt: "2026-12-12T12:00:00Z", sha256: "a".repeat(64),
    manifest: { id: "reading", name: "Example", version: "1.0.0", kind: "plugin", apiVersion: 1,
      author: "Test", description: "Example plugin", main: "main.js", platforms: ["desktop"], minAppVersion: "1.0.0" },
  } } });
  const back = { data, settings: { ...settings, extensions }, hasExtensionSettings: true,
    pluginData: { version: 1 as const, readingV1: null } };
  await expect(applyPlannerBackup(back, current, "en", onData, onSettings)).resolves.toMatchObject({
    pluginDataFailed: false, missingPackages: ["Missing plugin"],
  });
  expect(writeLocalBackupSnapshot).toHaveBeenCalledWith(expect.objectContaining({ forceStamped: true }));
  expect(extensionService.restoreBackupData).toHaveBeenCalledWith(back.pluginData);
  expect(extensionService.prefetchBackupPackages).toHaveBeenCalledWith(expect.objectContaining({
    installed: expect.objectContaining({ [key]: expect.objectContaining({ enabled: false }) }),
  }), undefined);
  expect(onSettings).toHaveBeenCalledOnce();
});

it("leaves the workspace untouched on cancellation or when scope has changed", async () => {
  const onData = vi.fn(), onSettings = vi.fn();
  const confirm = vi.fn().mockReturnValue(false);
  vi.stubGlobal("confirm", confirm);
  await expect(applyPlannerBackup(current, current, "en", onData, onSettings)).resolves.toBeNull();
  confirm.mockReturnValue(true);
  await expect(applyPlannerBackup(current, current, "en", onData, onSettings, { current: () => false })).rejects.toThrow("Workspace changed");
  expect(onData).not.toHaveBeenCalled();
  expect(onSettings).not.toHaveBeenCalled();
  expect(writeLocalBackupSnapshot).not.toHaveBeenCalled();
});
