import { useCallback, useEffect, useState } from "react";
import type { Language, PlannerData, Settings } from "../types";
import { parsePlannerBackupJson } from "../dataExport";
import { preparePlannerDataRestore } from "../syncMerge";
import {
  listLocalBackupSnapshots,
  openLocalBackupDirectory,
  readLocalBackupSnapshot,
  writeLocalBackupSnapshot,
  type LocalBackupSummary,
} from "../localAutoBackup";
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
}: {
  data: PlannerData;
  settings: Settings;
  lang: Language;
  onSave: (patch: Partial<Settings>) => void;
  onSaveData: (next: PlannerData) => void;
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
      const result = await writeLocalBackupSnapshot({ data, settings, forceStamped: true });
      if (!result.ok) {
        setStatus(result.error || (lang === "zh" ? "本地备份失败。" : "Local backup failed."));
        return;
      }
      await refresh();
      setStatus(lang === "zh" ? "已创建新的本地自动备份。" : "Saved a new local backup.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (entry: LocalBackupSummary) => {
    const label = formatBackupTime(entry.exportedAt, lang);
    if (!confirm(lang === "zh"
      ? `确定要恢复 ${label} 的本地备份（${entry.taskCount} 条任务）吗？这将覆盖当前数据。`
      : `Restore the local backup from ${label} (${entry.taskCount} tasks)? This overwrites current data.`)) {
      return;
    }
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
      }));
      onSaveData(preparePlannerDataRestore(backup.data, data));
      onSave({ ...backup.settings, autoLocalBackupEnabled: settings.autoLocalBackupEnabled });
      setStatus(lang === "zh" ? `已恢复 ${label} 的本地备份。` : `Restored backup from ${label}.`);
    } catch {
      setStatus(lang === "zh" ? "备份文件格式无效，无法恢复。" : "Invalid backup format; restore cancelled.");
    } finally {
      setBusy(false);
    }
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
          ? "启动与保存时自动保留最近 10 份本机 JSON 快照。"
          : "启动与保存时自动在当前浏览器本地保留最近 10 份快照。")
        : (isDesktop
          ? "Automatically keeps the 10 most recent local JSON snapshots on launch and save."
          : "Automatically keeps the 10 most recent snapshots in this browser on launch and save.")}
      control={<SettingToggle
        checked={enabled}
        ariaLabel={lang === "zh" ? "自动本地备份" : "Automatic local backups"}
        onChange={(next) => {
          onSave({ autoLocalBackupEnabled: next });
          if (next) void writeLocalBackupSnapshot({ data, settings: { ...settings, autoLocalBackupEnabled: true } }).then(() => refresh());
        }}
      />}
    />
    <SettingRow
      title={lang === "zh" ? "本地恢复快照" : "Local recovery snapshots"}
      description={directory ? `${summaryText} · ${directory}` : summaryText}
      control={<>
        <SettingActionButton disabled={busy} onClick={() => void backupNow()}>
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
    {status && <SettingDescription>{status}</SettingDescription>}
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
  </>;
}
