import type { ReactNode } from "react";
import type { Language } from "../types";
import { SettingActionButton, SettingRow } from "./SettingsControls";

export default function LocalCloudRecoverySettings({
  lang, offlineCopy, isDesktopRuntime, cloudLogin, cloudLoginOpen, cloudAvailable, onToggleCloudLogin, onOpenDeviceWorkspace, onViewBackups,
}: {
  lang: Language; offlineCopy?: boolean; isDesktopRuntime: boolean; cloudLogin?: ReactNode;
  cloudLoginOpen: boolean; cloudAvailable: boolean | null;
  onToggleCloudLogin: () => void; onOpenDeviceWorkspace?: () => void; onViewBackups: () => void;
}) {
  return <><SettingRow
                title={offlineCopy ? (lang === "zh" ? "原工作区的离线副本" : "Offline copy of your previous workspace") : (lang === "zh" ? "正在本机使用" : "Using this device")}
                description={offlineCopy ? (lang === "zh" ? "修改只保存在这台设备，重新登录不会自动合并。切换前可导出 JSON。" : "Edits stay on this device and are not merged at sign-in. Export a JSON copy before switching.") : lang === "zh"
                  ? (isDesktopRuntime ? "数据保存在这台电脑。" : "清除站点数据会丢失本机记录，请先导出 JSON。")
                  : (isDesktopRuntime ? "Data stays on this computer." : "Export a JSON backup before clearing browser data.")}
                control={cloudLogin && <SettingActionButton onClick={() => onToggleCloudLogin()}>{cloudLoginOpen ? (lang === "zh" ? "收起登录" : "Hide sign-in") : (lang === "zh" ? "登录以同步" : "Sign in to sync")}</SettingActionButton>}
              />
              {onOpenDeviceWorkspace && <SettingRow
                title={lang === "zh" ? "访客工作区" : "Guest workspace"}
                control={<SettingActionButton onClick={onOpenDeviceWorkspace}>{lang === "zh" ? "切换" : "Switch"}</SettingActionButton>}
              />}
              {!offlineCopy && cloudAvailable === false && <SettingRow
                title={lang === "zh" ? "找回以前的数据" : "Find earlier data"}
                description={lang === "zh" ? "若未找到原账号的本机副本，请在「数据与备份」查看以前的备份。仅在确认是自己的备份后恢复。" : "If no offline copy of your account is available, look in Data & Backup. Only restore a backup you recognize as yours."}
                control={<SettingActionButton onClick={() => onViewBackups()}>{lang === "zh" ? "查看备份" : "View backups"}</SettingActionButton>}
              />}
              {cloudLoginOpen && cloudLogin}</>;
}
