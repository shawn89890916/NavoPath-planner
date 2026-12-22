import { Suspense, lazy, useEffect, useState } from "react";
import { t } from "../i18n";
import { type SettingsTarget } from "../settingsNavigation";
import { SETTINGS_REGISTRY, resetRegisteredPreferences } from "../settingsRegistry";
import { getWorkspaceStorage } from "../workspaceEnvironment";

import { SettingActionButton, SettingDisclosure, SettingNotice, SettingRow, SettingSection } from "../components/SettingsControls";
import { Button, Input, Modal } from "../components/UiPrimitives";

import { exportTasksAsCsv } from "../dataExport";
import type { UtilityPanelProps } from "../SettingsPanel";
import { AccountMoreSection, SubscriptionPanel, SyncSettingsControl } from "./AccountControls";
import { importTasksFromCsv } from "./ProfileAndTransfer";
const LocalCloudRecoverySettings = lazy(() => import("../components/LocalCloudRecoverySettings"));
const LocalAutoBackupControls = lazy(() =>
  import("../components/LocalAutoBackupControls").then((module) => ({ default: module.LocalAutoBackupControls })),
);
const MultiAccountSettings = lazy(() => import("../components/MultiAccountSettings"));

type Props = Pick<
  UtilityPanelProps,
  | "lang"
  | "settings"
  | "data"
  | "onSave"
  | "onSaveData"
  | "onSaveOperation"
  | "isCurrentWorkspace"
  | "onSignOut"
  | "onDeleteAccount"
  | "onShowAbout"
  | "cloudReady"
  | "cloudLogin"
  | "checkCloudAvailability"
  | "offlineCopy"
  | "onOpenDeviceWorkspace"
  | "onMergeDeviceWorkspace"
  | "accounts"
  | "activeAccountId"
  | "cloudConfigured"
  | "accountSwitchBusy"
  | "onAddAccount"
  | "onSwitchAccount"
  | "onSwitchToLocalWorkspace"
  | "onSignOutAccount"
  | "onUpdateAccountMeta"
  | "isManualSyncing"
  | "onSyncNow"
> & {
  profileHero: React.ReactNode;
  isDesktopRuntime: boolean;
  navigateSettings: (target: SettingsTarget) => void;
  setError: (message: string) => void;
  setNotice: (message: string) => void;
};

export function AccountDataSettings({
  lang,
  settings,
  data,
  onSave,
  onSaveData,
  onSaveOperation,
  isCurrentWorkspace,
  onSignOut,
  onDeleteAccount,
  onShowAbout,
  cloudReady,
  cloudLogin,
  checkCloudAvailability,
  offlineCopy,
  onOpenDeviceWorkspace,
  onMergeDeviceWorkspace,
  accounts = [],
  activeAccountId = null,
  cloudConfigured = false,
  accountSwitchBusy = false,
  onAddAccount,
  onSwitchAccount,
  onSwitchToLocalWorkspace,
  onSignOutAccount,
  onUpdateAccountMeta,
  isManualSyncing,
  onSyncNow,
  profileHero,
  isDesktopRuntime,
  navigateSettings,
  setError,
  setNotice,
}: Props) {
  const [cloudLoginOpen, setCloudLoginOpen] = useState(false);
  const [cloudAvailable, setCloudAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!cloudLogin || !checkCloudAvailability) return;
    let active = true;
    void checkCloudAvailability().then(
      (value) => {
        if (active) setCloudAvailable(value);
      },
      () => {
        if (active) setCloudAvailable(false);
      },
    );
    return () => {
      active = false;
    };
    // Probe once when entering the section, not on every render or password edit.
  }, [Boolean(cloudLogin), checkCloudAvailability]);
  const [confirmResetSettings, setConfirmResetSettings] = useState(false);
  const [confirmClearLocalData, setConfirmClearLocalData] = useState(false);
  const [clearLocalDataPhrase, setClearLocalDataPhrase] = useState("");
  return (
    <>
      <SettingSection anchor="account-profile" title={lang === "zh" ? "个人资料" : "Profile"}>
        {profileHero}
      </SettingSection>
      <Suspense fallback={null}>
        <MultiAccountSettings
          lang={lang}
          accounts={accounts}
          activeAccountId={activeAccountId}
          isCloudMode={Boolean(cloudReady)}
          cloudConfigured={cloudConfigured}
          busy={accountSwitchBusy}
          onAddAccount={onAddAccount}
          onSwitchAccount={onSwitchAccount}
          onSwitchToLocalWorkspace={onSwitchToLocalWorkspace}
          onSignOutAccount={onSignOutAccount}
          onUpdateAccountMeta={onUpdateAccountMeta}
          onOpenAiSettings={() => navigateSettings({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" })}
        />
      </Suspense>
      <SettingSection anchor="account" title={lang === "zh" ? "账户与云同步" : "Account and cloud sync"}>
        <SubscriptionPanel lang={lang} />

        {onSignOut && (
          <SettingRow
            title={t(lang, "settings.logout")}
            control={<SettingActionButton onClick={onSignOut}>{t(lang, "settings.logout")}</SettingActionButton>}
          />
        )}

        <div data-settings-anchor="sync" tabIndex={-1}>
          {cloudAvailable === false ? (
            <SettingNotice
              status={
                lang === "zh" ? "云服务暂不可用，目前只能在本机使用。" : "Cloud service is temporarily unavailable. You can still work locally."
              }
            />
          ) : (
            <SettingNotice
              status={
                cloudReady
                  ? (lang === "zh" ? "当前工作区已连接云端账户，修改会自动同步。" : "Connected to your cloud account. Changes sync automatically.")
                  : offlineCopy
                    ? (lang === "zh" ? "当前正在编辑原账号的离线副本，改动仅保存在本机，重新登录不会自动合并。" : "Editing an offline copy of your previous account. Edits stay local and do not auto-merge at sign-in.")
                    : (lang === "zh" ? "当前为本机工作区，数据保存在当前设备；登录空云端账户会自动同步本机数据、设置与插件，若云端已有数据可选择合并或覆盖。" : "Using a local workspace on this device. Signing in to an empty cloud account automatically syncs your local data, settings, and plugins, or lets you merge or replace when cloud data exists.")
              }
            />
          )}
          {cloudReady ? (
            <>
              <SyncSettingsControl
                settings={settings}
                lang={lang}
                cloudReady={cloudAvailable !== false}
                isManualSyncing={Boolean(isManualSyncing)}
                onChange={(patch) => onSave(patch)}
                onSyncNow={onSyncNow}
              />
              {onMergeDeviceWorkspace && (
                <SettingRow
                  title={lang === "zh" ? "合并本机工作区" : "Merge device workspace"}
                  control={
                    <SettingActionButton disabled={cloudAvailable === false} onClick={onMergeDeviceWorkspace}>
                      {lang === "zh" ? "合并…" : "Merge…"}
                    </SettingActionButton>
                  }
                />
              )}
            </>
          ) : (
            <Suspense fallback={null}>
              <LocalCloudRecoverySettings
                {...{ lang, offlineCopy, isDesktopRuntime, cloudLogin, cloudLoginOpen, cloudAvailable, onOpenDeviceWorkspace }}
                onToggleCloudLogin={() => setCloudLoginOpen((open) => !open)}
                onViewBackups={() => navigateSettings({ category: "account-data", anchor: "data-backup" })}
              />
            </Suspense>
          )}
        </div>
      </SettingSection>
      <SettingSection>
        <SettingDisclosure anchor="data-backup" title={lang === "zh" ? "数据与备份" : "Data & Backup"}>
          <Suspense fallback={null}>
            <LocalAutoBackupControls
              data={data}
              settings={settings}
              lang={lang}
              onSave={onSave}
              onSaveData={onSaveData}
              isCurrentWorkspace={isCurrentWorkspace}
            />
          </Suspense>
          <SettingRow
            title={lang === "zh" ? "导出任务为 CSV" : "Export tasks as CSV"}
            description={lang === "zh" ? "仅导出任务列表，便于表格工具查看。" : "Export the task list only, for use in spreadsheet tools."}
            control={<SettingActionButton onClick={() => exportTasksAsCsv(data)}>{lang === "zh" ? "导出 CSV" : "Export CSV"}</SettingActionButton>}
          />
          <SettingRow
            title={lang === "zh" ? "导入任务 CSV" : "Import tasks CSV"}
            description={lang === "zh" ? "把 CSV 中的任务合并到当前数据。" : "Merge tasks from a CSV file into the current data."}
            control={
              <SettingActionButton onClick={() => importTasksFromCsv({ lang, data, onSaveData, onSaveOperation, setError, setNotice })}>
                {lang === "zh" ? "导入 CSV" : "Import CSV"}
              </SettingActionButton>
            }
          />
        </SettingDisclosure>
        <AccountMoreSection lang={lang} onShowAbout={onShowAbout} />
      </SettingSection>

      <SettingDisclosure title={lang === "zh" ? "危险操作" : "Danger zone"}>
        <SettingSection variant="grouped" anchor="recovery-settings" tone="danger">
          <SettingRow
            anchor="reset-settings"
            title={lang === "zh" ? "重置所有设置" : "Reset all settings"}
            description={
              lang === "zh"
                ? "恢复可重置的账户偏好。保留任务、凭据、插件配置和设备设置。"
                : "Reset account preferences. Keep tasks, credentials, plugin configuration and device settings."
            }
            control={
              <SettingActionButton tone="danger" onClick={() => setConfirmResetSettings(true)}>
                {lang === "zh" ? "重置…" : "Reset…"}
              </SettingActionButton>
            }
          />
          <SettingRow
            anchor="clear-local-data"
            title={lang === "zh" ? "清空本地数据" : "Clear local data"}
            description={
              lang === "zh"
                ? "删除当前浏览器 / 桌面端的所有本地数据（任务、项目、习惯、时间记录、设置）。云端数据不受影响。"
                : "Removes all local data on this browser / desktop build (tasks, projects, habits, time entries, settings). Cloud data is unaffected."
            }
            control={
              <SettingActionButton tone="danger" onClick={() => setConfirmClearLocalData(true)}>
                {lang === "zh" ? "清空…" : "Clear…"}
              </SettingActionButton>
            }
          />
          {onDeleteAccount && (
            <SettingRow
              anchor="delete-account"
              title={lang === "zh" ? "删除账号和全部数据" : "Delete account and all data"}
              description={
                lang === "zh"
                  ? "永久删除当前账户及其全部数据，此操作无法撤销。"
                  : "Permanently delete your account and all its data. This cannot be undone."
              }
              control={
                <SettingActionButton tone="danger" onClick={onDeleteAccount}>
                  {lang === "zh" ? "删除账户…" : "Delete account…"}
                </SettingActionButton>
              }
            />
          )}
        </SettingSection>
      </SettingDisclosure>
      {confirmResetSettings && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={lang === "zh" ? "重置所有设置" : "Reset all settings"}
          onClose={() => setConfirmResetSettings(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setConfirmResetSettings(false);
            }
          }}
        >
          <h2 id="df-reset-settings-title">{lang === "zh" ? "重置所有设置" : "Reset all settings"}</h2>
          <p className="df-settings-desc">
            {lang === "zh"
              ? "恢复可重置的账户偏好。保留任务、凭据、插件配置和设备设置。"
              : "Reset account preferences. Keep tasks, credentials, plugin configuration and device settings."}
          </p>
          <div className="df-dialog-actions">
            <Button onClick={() => setConfirmResetSettings(false)}>{lang === "zh" ? "取消" : "Cancel"}</Button>
            <Button
              variant="danger"
              onClick={() => {
                onSave(resetRegisteredPreferences(SETTINGS_REGISTRY));
                setConfirmResetSettings(false);
              }}
            >
              {lang === "zh" ? "重置" : "Reset"}
            </Button>
          </div>
        </Modal>
      )}
      {confirmClearLocalData && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={lang === "zh" ? "清空本地数据" : "Clear local data"}
          onClose={() => {
            setConfirmClearLocalData(false);
            setClearLocalDataPhrase("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setConfirmClearLocalData(false);
              setClearLocalDataPhrase("");
            }
          }}
        >
          <h2 id="df-clear-local-title">{lang === "zh" ? "清空本地数据" : "Clear local data"}</h2>
          <p className="df-settings-desc">
            {lang === "zh"
              ? "这将删除当前浏览器 / 桌面端的所有本地数据（任务、项目、习惯、时间记录、设置）。云端数据不受影响。此操作无法撤销。"
              : "This removes all local data on this browser / desktop build (tasks, projects, habits, time entries, settings). Cloud data is unaffected. This cannot be undone."}
          </p>
          <label className="df-utility-confirm-phrase">
            <span>{lang === "zh" ? "请输入 DELETE 以确认" : "Type DELETE to confirm"}</span>
            <Input type="text" value={clearLocalDataPhrase} onChange={(event) => setClearLocalDataPhrase(event.target.value)} placeholder="DELETE" />
          </label>
          <div className="df-dialog-actions">
            <Button
              onClick={() => {
                setConfirmClearLocalData(false);
                setClearLocalDataPhrase("");
              }}
            >
              {lang === "zh" ? "取消" : "Cancel"}
            </Button>
            <Button
              variant="danger"
              disabled={clearLocalDataPhrase !== "DELETE"}
              onClick={() => {
                try {
                  // Wipe only NavoPath-owned local entries; Supabase auth
                  // session keys (sb-*) are preserved so the user stays
                  // signed in and the cloud profile is re-fetched.
                  const localStorage = getWorkspaceStorage();
                  const toRemove: string[] = [];
                  for (let i = 0; i < localStorage.length; i += 1) {
                    const key = localStorage.key(i);
                    if (!key) continue;
                    if (key.startsWith("sb-") || key.startsWith("supabase")) {
                      continue;
                    }
                    toRemove.push(key);
                  }
                  for (const key of toRemove) localStorage.removeItem(key);
                } catch (err) {
                  console.error("Failed to clear local data:", err);
                }
                setConfirmClearLocalData(false);
                setClearLocalDataPhrase("");
                // Hard reload so the app re-bootstraps from a clean state.
                window.location.href = window.location.pathname;
              }}
            >
              {lang === "zh" ? "清空" : "Clear"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
