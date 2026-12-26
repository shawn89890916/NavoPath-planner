import { useCallback, useEffect, useState } from "react";
import type { Language, PlannerData, Settings } from "../types";
import { BackupSizeError, exportDataAsJson, isImportFileSizeAllowed, MAX_BACKUP_SIZE_MIB, parsePlannerBackupJson, UnsupportedPlannerBackupVersionError } from "../dataExport";
import {
  listLocalBackupSnapshots,
  openLocalBackupDirectory,
  readLocalBackupSnapshot,
  writeLocalBackupSnapshot,
  type LocalBackupSummary,
} from "../localAutoBackup";
import { MAX_AUTOMATIC_LOCAL_BACKUPS } from "../localBackupQueue";
import { SettingActionButton, SettingDescription, SettingRow, SettingToggle } from "./SettingsControls";

function formatBackupTime(iso: string, lang: Language) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function LocalAutoBackupControls({
  data,
  settings,
  lang,
  onSave,
  onSaveData,
  isCurrentWorkspace,
}: {
  data: PlannerData;
  settings: Settings;
  lang: Language;
  onSave: (patch: Partial<Settings>) => void | Promise<void>;
  onSaveData: (next: PlannerData) => void | Promise<void>;
  isCurrentWorkspace?: () => boolean;
}) {
  const isDesktop = typeof window !== "undefined" && Boolean(window.desktopApi?.writeSnapshot);
  const enabled = settings.autoLocalBackupEnabled !== false;
  const [snapshots, setSnapshots] = useState<LocalBackupSummary[]>([]);
  const [directory, setDirectory] = useState<string>("");
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const refresh = useCallback(async () => {
    const listed = await listLocalBackupSnapshots();
    setSnapshots(listed.snapshots);
    if (listed.directory) setDirectory(listed.directory);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const backupNow = async () => {
    setBusy(true);
    setStatus("");
    try {
      const { captureBackupPluginData } = await import("../restorePlannerBackup");
      const pluginData = await captureBackupPluginData(settings);
      const result = await writeLocalBackupSnapshot({ data, settings, pluginData, forceStamped: true });
      if (!result.ok) {
        setStatus(result.error || (lang === "zh" ? "本地备份失败。" : "Local backup failed."));
        return;
      }
      await refresh();
      setStatus(lang === "zh" ? "已创建新的本地备份。" : "Saved a new local backup.");
    } catch {
      setStatus(lang === "zh" ? "本地备份失败。" : "Local backup failed.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (entry: LocalBackupSummary) => {
    const label = formatBackupTime(entry.exportedAt, lang);
    setBusy(true);
    setStatus("");
    try {
      const payload = await readLocalBackupSnapshot(entry.id);
      if (!payload?.data) {
        setStatus(lang === "zh" ? "无法读取该本地备份。" : "Could not read that local backup.");
        return;
      }
      const backup = parsePlannerBackupJson(JSON.stringify({
        exportedAt: payload.exportedAt || entry.exportedAt,
        version: payload.data.version ?? data.version,
        data: payload.data,
        settings: payload.settings || settings,
        pluginData: payload.pluginData,
      }));
      const { applyPlannerBackup, backupRestoreMessage } = await import("../restorePlannerBackup");
      const result = await applyPlannerBackup(backup, { data, settings }, lang, onSaveData, onSave,
        { label, current: isCurrentWorkspace });
      if (result) setStatus(backupRestoreMessage(result, lang));
    } catch {
      setStatus(lang === "zh" ? "未能恢复此备份，请检查文件或本地存储后重试。" : "Could not restore this backup. Check the file or local storage and retry.");
    } finally {
      setBusy(false);
    }
  };

  const exportJson = async () => {
    setBusy(true);
    setStatus("");
    try {
      const { captureBackupPluginData } = await import("../restorePlannerBackup");
      const pluginData = await captureBackupPluginData(settings);
      exportDataAsJson(data, settings, pluginData);
      const needsOriginal = Object.values(settings.extensions?.installed ?? {}).some(item =>
        item.manifest.apiVersion === 1 && !item.downloadUrl && !pluginData?.packages?.[item.sha256]);
      if (needsOriginal) {
        setStatus(lang === "zh" ? "备份已导出。部分本地插件包未包含，请另外保留原安装包。" :
          "Backup exported. Some local plugin packages are not included. Keep their original installers.");
      }
    } catch (error) {
      if (error instanceof BackupSizeError) {
        setStatus(lang === "zh" ? `完整备份超过 ${MAX_BACKUP_SIZE_MIB} MiB，未下载文件。` :
          `The full backup exceeds ${MAX_BACKUP_SIZE_MIB} MiB. No file was downloaded.`);
        return;
      }
      setStatus(lang === "zh" ? "未能导出备份，请重试。" : "Could not export the backup. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const importJson = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!isImportFileSizeAllowed(file.size, "backup")) {
        setStatus(lang === "zh" ? `备份文件超过 ${MAX_BACKUP_SIZE_MIB} MiB。` : `Backup file exceeds ${MAX_BACKUP_SIZE_MIB} MiB.`);
        return;
      }
      setBusy(true);
      setStatus("");
      try {
        const backup = parsePlannerBackupJson(await file.text());
        const { applyPlannerBackup, backupRestoreMessage } = await import("../restorePlannerBackup");
        const result = await applyPlannerBackup(backup, { data, settings }, lang, onSaveData, onSave, { current: isCurrentWorkspace });
        if (result) {
          await refresh();
          setStatus(backupRestoreMessage(result, lang));
        }
      } catch (error) {
        setStatus(error instanceof UnsupportedPlannerBackupVersionError
          ? (lang === "zh" ? "此备份版本不受支持，请使用兼容的 NavoPath 版本恢复。" : "This backup version is unsupported. Restore it with a compatible NavoPath version.")
          : (lang === "zh" ? "未能恢复此备份，请检查文件或本地存储后重试。" : "Could not restore this backup. Check the file or local storage and retry."));
      } finally {
        setBusy(false);
      }
    };
    input.click();
  };

  const openFolder = async () => {
    const res = await openLocalBackupDirectory();
    if (!res.ok && res.error) setStatus(res.error);
  };

  const latest = snapshots[0];
  const summaryText = latest
    ? (lang === "zh"
      ? `已保留 ${snapshots.length} 份本地备份 · 最近一次 ${formatBackupTime(latest.exportedAt, lang)}`
      : `${snapshots.length} local backup${snapshots.length === 1 ? "" : "s"} kept · latest ${formatBackupTime(latest.exportedAt, lang)}`)
    : (lang === "zh" ? "尚未生成自动备份记录。" : "No automatic backups recorded yet.");

  return <>
    <SettingRow
      title={lang === "zh" ? "自动本地备份" : "Automatic local backups"}
      description={lang === "zh"
        ? (isDesktop
          ? `修改后保留最近 ${MAX_AUTOMATIC_LOCAL_BACKUPS} 份本机自动快照。`
          : `修改后在当前浏览器保留最近 ${MAX_AUTOMATIC_LOCAL_BACKUPS} 份自动快照。`)
        : (isDesktop
          ? `Keeps the ${MAX_AUTOMATIC_LOCAL_BACKUPS} most recent automatic snapshots on this computer.`
          : `Keeps the ${MAX_AUTOMATIC_LOCAL_BACKUPS} most recent automatic snapshots in this browser.`)}
      control={<SettingToggle
        checked={enabled}
        ariaLabel={lang === "zh" ? "自动本地备份" : "Automatic local backups"}
        onChange={(next) => onSave({ autoLocalBackupEnabled: next })}
      />}
    />
    <SettingRow
      title={lang === "zh" ? "本地恢复快照" : "Local recovery snapshots"}
      description={directory ? `${summaryText} · ${directory}` : summaryText}
      control={<>
        <SettingActionButton disabled={busy} onClick={backupNow}>
          {lang === "zh" ? "立即备份" : "Back up now"}
        </SettingActionButton>
        {isDesktop && <SettingActionButton disabled={busy} onClick={() => void openFolder()}>
          {lang === "zh" ? "打开文件夹" : "Open folder"}
        </SettingActionButton>}
        {snapshots.length > 0 && <SettingActionButton disabled={busy} onClick={() => setListOpen((open) => !open)}>
          {listOpen ? (lang === "zh" ? "收起记录" : "Hide list") : (lang === "zh" ? "查看备份" : "View backups")}
        </SettingActionButton>}
      </>}
    />
    {listOpen && snapshots.map((entry) => (
      <SettingRow
        key={entry.id}
        title={formatBackupTime(entry.exportedAt, lang)}
        description={lang === "zh"
          ? `${entry.taskCount} 条任务 · ${entry.projectCount} 个项目 · ${Math.max(1, Math.round(entry.sizeBytes / 1024))} KB`
          : `${entry.taskCount} tasks · ${entry.projectCount} projects · ${Math.max(1, Math.round(entry.sizeBytes / 1024))} KB`}
        control={<SettingActionButton disabled={busy} onClick={() => void restore(entry)}>
          {lang === "zh" ? "恢复" : "Restore"}
        </SettingActionButton>}
      />
    ))}
    <SettingRow
      title={lang === "zh" ? "导出为 JSON" : "Export as JSON"}
      description={lang === "zh" ? "包含工作区、插件设置与受支持的插件数据，不含登录凭据。" : "Includes the workspace, plugin settings, and supported plugin data. Sign-in credentials are excluded."}
      control={<SettingActionButton disabled={busy} onClick={exportJson}>{lang === "zh" ? "导出" : "Export"}</SettingActionButton>}
    />
    <SettingRow
      title={lang === "zh" ? "导入 JSON（完整数据）" : "Import JSON (full data)"}
      description={lang === "zh" ? "覆盖当前工作区数据与设置。" : "Replaces the current workspace data and settings."}
      control={<SettingActionButton disabled={busy} onClick={importJson}>{lang === "zh" ? "导入" : "Import"}</SettingActionButton>}
    />
    {status && <SettingDescription>{status}</SettingDescription>}
  </>;
}
