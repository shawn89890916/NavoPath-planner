import { Suspense, lazy, useEffect, useState } from "react";
import { t } from "../i18n";
import { type SettingsTarget } from "../settingsNavigation";
import { SETTINGS_REGISTRY, resetRegisteredPreferences } from "../settingsRegistry";
import { getWorkspaceStorage } from "../workspaceEnvironment";

import type { WorkspaceInfo } from "../types";
import {
  WORKSPACE_ICON_KEYS,
  WorkspaceIcon,
  normalizeWorkspaceIcon,
  workspaceDisplayTitle,
  workspaceIconLabel,
  type WorkspaceIconKey,
} from "../workspaceIcons";
import { SettingActionButton, SettingAnchor, SettingDisclosure, SettingNotice, SettingRow, SettingSection } from "../components/SettingsControls";
import { Button, Input, Modal } from "../components/UiPrimitives";
import { UiPencilIcon, UiPlusIcon, UiTrashIcon } from "../components/UiIcons";
import "../components/MultiAccountSettings.css";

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
  | "workspaces"
  | "activeWorkspaceId"
  | "onSwitchWorkspace"
  | "onCreateWorkspace"
  | "onEditWorkspace"
  | "onDeleteWorkspace"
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
  workspaces = [],
  activeWorkspaceId = "",
  onSwitchWorkspace,
  onCreateWorkspace,
  onEditWorkspace,
  onDeleteWorkspace,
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
  const [wsCreateOpen, setWsCreateOpen] = useState(false);
  const [wsNewTitle, setWsNewTitle] = useState("");
  const [wsNewIcon, setWsNewIcon] = useState<WorkspaceIconKey>("folder");
  const [wsEditingKey, setWsEditingKey] = useState<string | null>(null);
  const [wsEditTitle, setWsEditTitle] = useState("");
  const [wsEditIcon, setWsEditIcon] = useState<WorkspaceIconKey>("folder");
  const [wsDeleteTarget, setWsDeleteTarget] = useState<WorkspaceInfo | null>(null);
  const [wsBusy, setWsBusy] = useState(false);
  const [wsFeedback, setWsFeedback] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  const zh = lang === "zh";
  const normalizedWorkspaces: WorkspaceInfo[] = workspaces.length > 0
    ? workspaces
    : [{ id: "", title: "", icon: "home", isDefault: true }];

  const handleCreateSpace = async () => {
    const trimmed = wsNewTitle.trim();
    if (!trimmed || !onCreateWorkspace || wsBusy) return;
    setWsBusy(true);
    setWsFeedback(null);
    try {
      const id = crypto.randomUUID();
      await onCreateWorkspace({ id, title: trimmed, icon: wsNewIcon });
      setWsNewTitle("");
      setWsNewIcon("folder");
      setWsCreateOpen(false);
      setWsFeedback({ kind: "ok", text: zh ? `已创建工作空间「${trimmed}」。` : `Created workspace "${trimmed}".` });
    } catch (caught) {
      setWsFeedback({ kind: "error", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setWsBusy(false);
    }
  };

  const handleEditSpace = async (space: WorkspaceInfo) => {
    if (!onEditWorkspace || wsBusy) return;
    const isDefault = Boolean(space.isDefault) || !space.id;
    const trimmed = wsEditTitle.trim();
    if (!isDefault && !trimmed) {
      setWsFeedback({ kind: "error", text: zh ? "请输入工作空间名称。" : "Enter a workspace name." });
      return;
    }
    setWsBusy(true);
    setWsFeedback(null);
    try {
      await onEditWorkspace({ id: isDefault ? "" : space.id, title: trimmed, icon: wsEditIcon, isDefault });
      setWsEditingKey(null);
      setWsFeedback({ kind: "ok", text: zh ? "工作空间信息已更新。" : "Workspace updated." });
    } catch (caught) {
      setWsFeedback({ kind: "error", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setWsBusy(false);
    }
  };

  const handleDeleteSpace = async (space: WorkspaceInfo) => {
    if (!onDeleteWorkspace || space.isDefault || !space.id || wsBusy) return;
    setWsBusy(true);
    setWsFeedback(null);
    try {
      const res = await onDeleteWorkspace(space.id);
      setWsDeleteTarget(null);
      const revoked = res && typeof res === "object" ? res.revokedTokenCount : 0;
      setWsFeedback({
        kind: "ok",
        text: revoked > 0
          ? (zh ? `已删除工作空间，并同时吊销了 ${revoked} 个仅绑定该空间的 MCP 令牌。` : `Deleted workspace and revoked ${revoked} MCP token(s) locked to it.`)
          : (zh ? "工作空间已删除。" : "Workspace deleted."),
      });
    } catch (caught) {
      setWsFeedback({ kind: "error", text: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setWsBusy(false);
    }
  };

  return (
    <>
      <SettingSection anchor="account-profile" title={zh ? "个人资料" : "Profile"}>
        {profileHero}
      </SettingSection>
      {cloudReady && (onSwitchWorkspace || onCreateWorkspace || onEditWorkspace) && (
        <SettingSection anchor="workspaces" title={zh ? "当前账号的工作空间" : "Workspaces in this account"}>
          <div className="df-multi-account-list" role="list" aria-label={zh ? "工作空间列表" : "Workspaces"}>
            {normalizedWorkspaces.map((space) => {
              const key = space.isDefault ? "__default__" : space.id;
              const isSelected = (space.isDefault ? "" : space.id) === activeWorkspaceId;
              const title = workspaceDisplayTitle(space, lang);
              const isEditing = wsEditingKey === key;
              return (
                <div key={key} className="df-multi-account-item" role="listitem">
                  <div className="df-multi-account-meta">
                    <span className="df-multi-account-icon-box" aria-hidden="true">
                      <WorkspaceIcon icon={space.icon} isDefault={space.isDefault} size={15} />
                    </span>
                    <div className="df-multi-account-copy">
                      <span className="df-multi-account-name-line">
                        <strong>{title}</strong>
                        {space.isDefault && <span className="df-multi-account-badge">{zh ? "默认" : "Default"}</span>}
                        {isSelected && <span className="df-multi-account-badge is-active">{zh ? "当前" : "Active"}</span>}
                      </span>
                    </div>
                  </div>
                  <div className="df-multi-account-actions">
                    {!isSelected && onSwitchWorkspace && (
                      <SettingActionButton disabled={accountSwitchBusy || wsBusy} onClick={() => { void onSwitchWorkspace(space.isDefault ? "" : space.id, title); }}>
                        {zh ? "切换" : "Switch"}
                      </SettingActionButton>
                    )}
                    {onEditWorkspace && (
                      <SettingActionButton
                        ariaLabel={zh ? `编辑「${title}」` : `Edit "${title}"`}
                        disabled={accountSwitchBusy || wsBusy}
                        onClick={() => {
                          if (isEditing) {
                            setWsEditingKey(null);
                          } else {
                            setWsEditingKey(key);
                            setWsEditTitle(space.title || "");
                            setWsEditIcon(normalizeWorkspaceIcon(space.icon, space.isDefault));
                          }
                        }}
                      >
                        <UiPencilIcon size={13} />
                      </SettingActionButton>
                    )}
                    {!space.isDefault && onDeleteWorkspace && (
                      <SettingActionButton
                        tone="danger"
                        ariaLabel={zh ? `删除「${title}」` : `Delete "${title}"`}
                        disabled={accountSwitchBusy || wsBusy}
                        onClick={() => setWsDeleteTarget(space)}
                      >
                        <UiTrashIcon size={13} />
                      </SettingActionButton>
                    )}
                  </div>
                  {isEditing && (
                    <div className="df-multi-account-edit-row">
                      <Input
                        value={wsEditTitle}
                        maxLength={64}
                        placeholder={space.isDefault ? (zh ? "默认工作空间" : "Default workspace") : (zh ? "工作空间名称" : "Workspace name")}
                        aria-label={zh ? "工作空间名称" : "Workspace name"}
                        onChange={(event) => setWsEditTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") { event.preventDefault(); void handleEditSpace(space); }
                          if (event.key === "Escape") setWsEditingKey(null);
                        }}
                      />
                      <div className="df-multi-account-icon-picker" role="group" aria-label={zh ? "选择图标" : "Choose icon"}>
                        {WORKSPACE_ICON_KEYS.map((iconKey) => (
                          <button
                            key={iconKey}
                            type="button"
                            className="df-multi-account-icon-btn"
                            aria-pressed={wsEditIcon === iconKey}
                            aria-label={workspaceIconLabel(iconKey, lang)}
                            title={workspaceIconLabel(iconKey, lang)}
                            onClick={() => setWsEditIcon(iconKey)}
                          >
                            <WorkspaceIcon icon={iconKey} size={15} />
                          </button>
                        ))}
                      </div>
                      <SettingActionButton tone="primary" disabled={wsBusy} onClick={() => { void handleEditSpace(space); }}>
                        {zh ? "保存" : "Save"}
                      </SettingActionButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {onCreateWorkspace && (
            <>
              <SettingRow
                title={zh ? "新建工作空间" : "New workspace"}
                description={zh ? "在同一账号下隔离不同领域（如工作、学习、研究）的任务与日程。" : "Separate tasks and schedules by area (e.g. Work, Study) within this account."}
                control={
                  <SettingActionButton disabled={accountSwitchBusy || wsBusy} onClick={() => { setWsCreateOpen((open) => !open); setWsFeedback(null); }}>
                    <UiPlusIcon size={14} /> {wsCreateOpen ? (zh ? "收起" : "Hide") : (zh ? "新建" : "New")}
                  </SettingActionButton>
                }
              />
              {wsCreateOpen && (
                <div className="df-multi-account-add-form">
                  <div className="df-multi-account-edit-row">
                    <Input
                      value={wsNewTitle}
                      maxLength={64}
                      placeholder={zh ? "工作空间名称" : "Workspace name"}
                      aria-label={zh ? "新工作空间名称" : "New workspace name"}
                      onChange={(event) => setWsNewTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") { event.preventDefault(); void handleCreateSpace(); }
                        if (event.key === "Escape") setWsCreateOpen(false);
                      }}
                    />
                    <div className="df-multi-account-icon-picker" role="group" aria-label={zh ? "选择图标" : "Choose icon"}>
                      {WORKSPACE_ICON_KEYS.map((iconKey) => (
                        <button
                          key={iconKey}
                          type="button"
                          className="df-multi-account-icon-btn"
                          aria-pressed={wsNewIcon === iconKey}
                          aria-label={workspaceIconLabel(iconKey, lang)}
                          title={workspaceIconLabel(iconKey, lang)}
                          onClick={() => setWsNewIcon(iconKey)}
                        >
                          <WorkspaceIcon icon={iconKey} size={15} />
                        </button>
                      ))}
                    </div>
                    <SettingActionButton tone="primary" disabled={wsBusy || !wsNewTitle.trim()} onClick={() => { void handleCreateSpace(); }}>
                      {wsBusy ? (zh ? "创建中…" : "Creating…") : (zh ? "创建" : "Create")}
                    </SettingActionButton>
                  </div>
                </div>
              )}
            </>
          )}
          {wsFeedback && (
            <p className={`df-multi-account-feedback ${wsFeedback.kind}`} role={wsFeedback.kind === "error" ? "alert" : "status"}>
              {wsFeedback.text}
            </p>
          )}
        </SettingSection>
      )}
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
        />
      </Suspense>
      <SettingSection anchor="account" title={zh ? "云同步与订阅" : "Cloud sync & plan"}>
        <SubscriptionPanel lang={lang} />

        {accounts.length === 0 && onSignOut && (
          <SettingRow
            title={t(lang, "settings.logout")}
            control={<SettingActionButton onClick={onSignOut}>{t(lang, "settings.logout")}</SettingActionButton>}
          />
        )}

        <SettingAnchor anchor="sync">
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
        </SettingAnchor>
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
      {wsDeleteTarget && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={zh ? "删除工作空间" : "Delete workspace"}
          onClose={() => setWsDeleteTarget(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setWsDeleteTarget(null);
            }
          }}
        >
          <h2>{zh ? `删除「${workspaceDisplayTitle(wsDeleteTarget, lang)}」？` : `Delete "${workspaceDisplayTitle(wsDeleteTarget, lang)}"?`}</h2>
          <p className="df-settings-desc">
            {zh
              ? "此操作将永久删除该工作空间内的任务、日程、变更记录，并自动吊销仅绑定该空间的 MCP 令牌，无法撤销。"
              : "This permanently deletes all tasks, schedules, and change history in this workspace, and revokes any MCP tokens locked to it. This cannot be undone."}
          </p>
          <div className="df-dialog-actions">
            <Button onClick={() => setWsDeleteTarget(null)}>{zh ? "取消" : "Cancel"}</Button>
            <Button variant="danger" pending={wsBusy} onClick={() => { void handleDeleteSpace(wsDeleteTarget); }}>
              {zh ? "永久删除" : "Delete permanently"}
            </Button>
          </div>
        </Modal>
      )}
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
