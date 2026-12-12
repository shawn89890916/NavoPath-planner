import type { ReactNode } from "react";
import type { Language } from "../types";
import { SettingActionButton, SettingRow } from "./SettingsControls";

export default function LocalCloudRecoverySettings({
  lang, offlineCopy, isDesktopRuntime, cloudLogin, cloudLoginOpen, onToggleCloudLogin, onOpenDeviceWorkspace,
}: {
  lang: Language; offlineCopy?: boolean; isDesktopRuntime: boolean; cloudLogin?: ReactNode;
  cloudLoginOpen: boolean;
  onToggleCloudLogin: () => void; onOpenDeviceWorkspace?: () => void;
}) {
  return <><SettingRow
                title={offlineCopy ? (lang === "zh" ? "原工作区的离线副本" : "Offline copy of your previous workspace") : (lang === "zh" ? "正在本机使用" : "Using this device")}
                description={offlineCopy ? (lang === "zh" ? "离线修改不会自动同步。切换前可导出 JSON。" : "Offline edits do not sync. Export JSON before switching.") : lang === "zh"
                  ? (isDesktopRuntime ? "数据保存在这台电脑。" : "清除站点数据会丢失本机记录，请先导出 JSON。")
                  : (isDesktopRuntime ? "Data stays on this computer." : "Export a JSON backup before clearing browser data.")}
                control={cloudLogin && <SettingActionButton onClick={() => onToggleCloudLogin()}>{cloudLoginOpen ? (lang === "zh" ? "收起登录" : "Hide sign-in") : (lang === "zh" ? "登录以同步" : "Sign in to sync")}</SettingActionButton>}
              />
              {onOpenDeviceWorkspace && <SettingRow
                title={lang === "zh" ? "访客工作区" : "Guest workspace"}
                control={<SettingActionButton onClick={onOpenDeviceWorkspace}>{lang === "zh" ? "切换" : "Switch"}</SettingActionButton>}
              />}
              {cloudLoginOpen && cloudLogin}</>;
}
