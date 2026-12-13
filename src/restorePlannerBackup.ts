import type { Language, PlannerData, Settings } from "./types";
import type { parsePlannerBackupJson } from "./dataExport";
import { describeBackupPlugins, restoredExtensionSettings } from "./extensions/backup";
import { extensionService } from "./extensions/service";
import { writeLocalBackupSnapshot } from "./localAutoBackup";
import { preparePlannerDataRestore } from "./syncMerge";

export const captureBackupPluginData = (settings: Settings) => Object.keys(settings.extensions?.installed ?? {}).length
  ? extensionService.captureBackupData(settings) : Promise.resolve(undefined);

export async function applyPlannerBackup(
  backup: ReturnType<typeof parsePlannerBackupJson>,
  current: { data: PlannerData; settings: Settings },
  lang: Language,
  saveData: (data: PlannerData) => void | Promise<void>,
  saveSettings: (settings: Settings) => void | Promise<void>,
  options: { label?: string; current?: () => boolean } = {},
) {
  const label = options.label ? (lang === "zh" ? `（${options.label}）` : ` (${options.label})`) : "";
  const prompt = (lang === "zh" ? `恢复此备份${label}？这会覆盖当前工作区的数据与设置；若已开启云同步，变更也会同步。` :
    `Restore this backup${label}? This replaces the current workspace data and settings and will sync the changes if cloud sync is enabled.`) +
    (backup.hasExtensionSettings ? describeBackupPlugins(backup.settings, current.settings, lang) : "");
  if (!confirm(prompt)) return null;
  const assertCurrent = () => {
    if (options.current && !options.current()) throw new Error("Workspace changed");
  };
  assertCurrent();
  const nextData = preparePlannerDataRestore(backup.data, current.data);
  const nextSettings = restoredExtensionSettings(backup.settings, current.settings, Boolean(backup.hasExtensionSettings));

  const checkpoint = await writeLocalBackupSnapshot({
    ...current, pluginData: await captureBackupPluginData(current.settings), forceStamped: true,
  });
  if (!checkpoint.ok) throw new Error("Pre-restore backup could not be saved");

  assertCurrent();
  // Never activate backup plugins against the previous workspace data.
  let pluginDataFailed = false;
  const preferences = nextSettings.extensions, installed = preferences?.installed ?? {};
  const missingPackages = preferences && backup.hasExtensionSettings && Object.keys(installed).length
    ? await extensionService.prefetchBackupPackages(preferences, backup.pluginData?.packages).catch(() => Object.values(installed).map(item => item.manifest.name))
    : [];
  assertCurrent();
  if (backup.pluginData && installed["official:reading"]) {
    try { await extensionService.restoreBackupData(backup.pluginData); }
    catch { pluginDataFailed = true; }
  }
  // An account or device-workspace switch invalidates callbacks captured when
  // the import dialog opened. Do not apply the payload to a different scope.
  assertCurrent();
  await saveData(nextData);
  assertCurrent();
  await saveSettings(nextSettings);
  return { pluginDataFailed, missingPackages, legacyReading: Boolean(installed["official:reading"] &&
    backup.pluginData?.readingV1 === undefined && backup.pluginData?.readingV2 === undefined) };
}

export function backupRestoreMessage(result: NonNullable<Awaited<ReturnType<typeof applyPlannerBackup>>>, lang: Language) {
  const notes: string[] = [lang === "zh" ? "已恢复工作区备份" : "Workspace backup restored"];
  if (result.legacyReading) notes.push(lang === "zh" ? "这份备份不含书架和阅读进度，未覆盖现有书库" : "This backup has no reading library; the current library was left alone");
  if (result.pluginDataFailed) notes.push(lang === "zh" ? "阅读插件数据未完整恢复" : "Reading data could not be fully restored");
  if (result.missingPackages.length) {
    const names = result.missingPackages.join("、");
    notes.push(lang === "zh" ? `尚未下载：${names}。可在插件中重试` : `Not downloaded: ${names}. Retry in Plugins`);
  }
  return notes.join(lang === "zh" ? "；" : "; ");
}
