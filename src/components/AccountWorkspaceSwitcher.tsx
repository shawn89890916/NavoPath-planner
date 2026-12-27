import "./AccountWorkspaceSwitcher.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language, StoredAccountSummary, WorkspaceInfo } from "../types";
import { accountDisplayTitle } from "../accountManager";
import {
  WORKSPACE_ICON_KEYS,
  WorkspaceIcon,
  normalizeWorkspaceIcon,
  workspaceDisplayTitle,
  workspaceIconLabel,
  type WorkspaceIconKey,
} from "../workspaceIcons";
import { Button, Input, Modal } from "./UiPrimitives";
import {
  UiCheckIcon,
  UiChevronDownIcon,
  UiLaptopIcon,
  UiPencilIcon,
  UiPlusIcon,
  UiSettingsIcon,
  UiTrashIcon,
  UiUserPlusIcon,
} from "./UiIcons";

export interface AccountWorkspaceSwitcherProps {
  lang: Language;
  compact?: boolean;
  brand?: (label: string, toggle: () => void, open: boolean) => React.ReactNode;
  separate?: boolean;
  isCloudMode: boolean;
  cloudConfigured: boolean;
  accounts: StoredAccountSummary[];
  activeAccountId: string | null;
  activeEmail: string;
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string;
  busy?: boolean;
  onRefreshWorkspaces?: () => Promise<void>;
  onSwitchWorkspace: (workspaceId: string, label?: string) => Promise<void>;
  onCreateWorkspace: (info: { id: string; title: string; icon: string }) => Promise<void>;
  onEditWorkspace: (info: WorkspaceInfo) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<{ deletedId: string; revokedTokenCount: number } | void>;
  onSwitchAccount: (accountId: string) => Promise<void>;
  onSwitchToLocal: () => Promise<void>;
  onOpenSettings: (anchor?: string) => void;
}

export default function AccountWorkspaceSwitcher({
  lang,
  compact = false,
  brand, separate,
  isCloudMode,
  cloudConfigured,
  accounts,
  activeAccountId,
  activeEmail,
  workspaces,
  activeWorkspaceId,
  busy = false,
  onRefreshWorkspaces,
  onSwitchWorkspace,
  onCreateWorkspace,
  onEditWorkspace,
  onDeleteWorkspace,
  onSwitchAccount,
  onSwitchToLocal,
  onOpenSettings,
}: AccountWorkspaceSwitcherProps) {
  const zh = lang === "zh";
  const t = (cn: string, en: string) => (zh ? cn : en);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [error, setError] = useState("");
  const [localBusy, setLocalBusy] = useState(false);

  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newIcon, setNewIcon] = useState<WorkspaceIconKey>("folder");

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editIcon, setEditIcon] = useState<WorkspaceIconKey>("folder");

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activeAccount = isCloudMode ? accounts.find((item) => item.id === activeAccountId) : undefined;
  const activeAccountName = activeAccount
    ? accountDisplayTitle(activeAccount)
    : (activeEmail ? activeEmail.split("@")[0] : t("云端账号", "Cloud account"));

  const normalizedWorkspaces: WorkspaceInfo[] = workspaces.length > 0
    ? workspaces
    : [{ id: "", title: "", icon: "home", isDefault: true }];

  const currentWorkspace = isCloudMode
    ? (normalizedWorkspaces.find((w) => (w.isDefault ? "" : w.id) === activeWorkspaceId) || normalizedWorkspaces[0])
    : undefined;

  const triggerLabel = isCloudMode
    ? workspaceDisplayTitle(currentWorkspace, lang)
    : t("本机工作区", "Local");

  const showIdentityCue = isCloudMode && (accounts.length > 1 || Boolean(activeWorkspaceId));

  const resetForms = () => {
    setCreating(false);
    setNewTitle("");
    setNewIcon("folder");
    setEditingKey(null);
    setEditTitle("");
    setConfirmDeleteId(null);
    setError("");
  };

  const closeMenu = () => {
    setOpen(false);
    resetForms();
    triggerRef.current?.querySelector("button")?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open || !isCloudMode) return;
    void onRefreshWorkspaces?.().catch(() => {
      setError(t("暂时无法刷新工作空间列表", "Could not refresh workspaces"));
    });
  }, [open, isCloudMode]);

  useLayoutEffect(() => {
    if (!open || compact) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 180));
      const maxHeight = Math.max(168, window.innerHeight - top - 12);
      setPopoverPos({ top, left, maxHeight });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, compact]);

  useEffect(() => {
    if (!open || compact) return;
    popoverRef.current?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
      resetForms();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, compact]);

  const handleSwitchSpace = async (space: WorkspaceInfo) => {
    const targetId = space.isDefault ? "" : space.id;
    if (targetId === activeWorkspaceId && isCloudMode) {
      closeMenu();
      return;
    }
    setLocalBusy(true);
    setError("");
    try {
      await onSwitchWorkspace(targetId, workspaceDisplayTitle(space, lang));
      setOpen(false);
      resetForms();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLocalBusy(false);
    }
  };

  const handleCreate = async () => {
    const trimmed = newTitle.trim();
    if (!trimmed || localBusy || busy) return;
    setLocalBusy(true);
    setError("");
    try {
      const id = crypto.randomUUID();
      await onCreateWorkspace({ id, title: trimmed, icon: newIcon });
      await onSwitchWorkspace(id, trimmed);
      setOpen(false);
      resetForms();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLocalBusy(false);
    }
  };

  const handleSaveEdit = async (space: WorkspaceInfo) => {
    const isDefault = Boolean(space.isDefault) || !space.id;
    const trimmed = editTitle.trim();
    if (!isDefault && !trimmed) {
      setError(t("请输入工作空间名称", "Enter a workspace name"));
      return;
    }
    setLocalBusy(true);
    setError("");
    try {
      await onEditWorkspace({
        id: isDefault ? "" : space.id,
        title: trimmed,
        icon: editIcon,
        isDefault,
      });
      setEditingKey(null);
      setEditTitle("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLocalBusy(false);
    }
  };

  const handleDelete = async (space: WorkspaceInfo) => {
    if (space.isDefault || !space.id || localBusy || busy) return;
    setLocalBusy(true);
    setError("");
    try {
      await onDeleteWorkspace(space.id);
      setConfirmDeleteId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLocalBusy(false);
    }
  };

  const otherAccounts = accounts.filter((item) => !isCloudMode || item.id !== activeAccountId);
  const controlsDisabled = busy || localBusy;

  const menuContent = (
    <div className="df-space-switcher-scroll">
      {/* Top account section */}
      <div className="df-space-section">
        <div className="df-space-section-head">
          <span>{t("账号", "ACCOUNT")}</span>
        </div>
        {isCloudMode ? (
          <div className="df-space-account-current">
            <span className="df-space-account-avatar" aria-hidden="true">
              {activeAccount?.avatarDataUrl
                ? <img src={activeAccount.avatarDataUrl} alt="" />
                : activeAccountName.slice(0, 1).toUpperCase()}
            </span>
            <div className="df-space-account-copy">
              <strong>{activeAccountName}</strong>
              <small title={activeEmail}>{activeEmail}</small>
            </div>
          </div>
        ) : (
          <div className="df-space-account-current">
            <span className="df-space-account-avatar" aria-hidden="true">
              <UiLaptopIcon size={16} />
            </span>
            <div className="df-space-account-copy">
              <strong>{t("本机离线工作区", "Local device workspace")}</strong>
              <small>{t("数据仅保存在当前设备", "Stored only on this device")}</small>
            </div>
          </div>
        )}

        {otherAccounts.length > 0 && (
          <div className="df-space-account-list" role="group" aria-label={t("切换账号", "Switch account")}>
            {otherAccounts.map((account) => {
              const title = accountDisplayTitle(account);
              return (
                <button
                  key={account.id}
                  type="button"
                  className="df-space-row-main"
                  disabled={controlsDisabled}
                  onClick={() => {
                    setOpen(false);
                    resetForms();
                    void onSwitchAccount(account.id);
                  }}
                >
                  <span className="df-space-account-avatar" style={{ width: 22, height: 22, fontSize: 11 }} aria-hidden="true">
                    {account.avatarDataUrl
                      ? <img src={account.avatarDataUrl} alt="" />
                      : title.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="df-space-row-title">{title}</span>
                  <span className="df-space-row-tag">{account.email.split("@")[0]}</span>
                </button>
              );
            })}
          </div>
        )}

        {cloudConfigured && (
          <button
            type="button"
            className="df-space-footer-btn"
            disabled={controlsDisabled}
            onClick={() => {
              setOpen(false);
              resetForms();
              onOpenSettings("multi-account");
            }}
          >
            <UiUserPlusIcon size={14} />
            <span>{t("添加账号", "Add account")}</span>
          </button>
        )}
      </div>

      {/* Core workspaces section (cloud mode) */}
      {isCloudMode && (
        <div className="df-space-section">
          <div className="df-space-section-head">
            <span>{t("工作空间", "WORKSPACES")}</span>
          </div>
          <div role="listbox" aria-label={t("工作空间列表", "Workspace list")}>
            {normalizedWorkspaces.map((space) => {
              const spaceKey = space.isDefault ? "__default__" : space.id;
              const isSelected = (space.isDefault ? "" : space.id) === activeWorkspaceId;
              const title = workspaceDisplayTitle(space, lang);
              const isEditing = editingKey === spaceKey;
              const isConfirmingDelete = confirmDeleteId === space.id && !space.isDefault;

              return (
                <div key={spaceKey}>
                  <div className={`df-space-row${isSelected ? " is-selected" : ""}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className="df-space-row-main"
                      disabled={controlsDisabled}
                      onClick={() => void handleSwitchSpace(space)}
                    >
                      <span className="df-space-row-icon" aria-hidden="true">
                        <WorkspaceIcon icon={space.icon} isDefault={space.isDefault} size={15} />
                      </span>
                      <span className="df-space-row-title">{title}</span>
                      {space.isDefault && (
                        <span className="df-space-row-tag">{t("默认", "Default")}</span>
                      )}
                      {isSelected && (
                        <span className="df-space-row-check" aria-hidden="true">
                          <UiCheckIcon size={14} />
                        </span>
                      )}
                    </button>
                    <div className="df-space-row-actions">
                      <button
                        type="button"
                        className="df-space-row-action"
                        aria-label={t(`重命名「${title}」`, `Edit "${title}"`)}
                        title={t("编辑名称与图标", "Edit name and icon")}
                        disabled={controlsDisabled}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setCreating(false);
                          if (isEditing) {
                            setEditingKey(null);
                          } else {
                            setEditingKey(spaceKey);
                            setEditTitle(space.title || "");
                            setEditIcon(normalizeWorkspaceIcon(space.icon, space.isDefault));
                          }
                        }}
                      >
                        <UiPencilIcon size={13} />
                      </button>
                      {!space.isDefault && (
                        <button
                          type="button"
                          className="df-space-row-action is-danger"
                          aria-label={t(`删除「${title}」`, `Delete "${title}"`)}
                          title={t("删除工作空间", "Delete workspace")}
                          disabled={controlsDisabled}
                          onClick={() => {
                            setEditingKey(null);
                            setCreating(false);
                            setConfirmDeleteId(isConfirmingDelete ? null : space.id);
                          }}
                        >
                          <UiTrashIcon size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      className="df-space-inline-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void handleSaveEdit(space);
                      }}
                    >
                      <Input
                        autoFocus
                        maxLength={64}
                        value={editTitle}
                        placeholder={space.isDefault ? t("默认工作空间", "Default workspace") : t("工作空间名称", "Workspace name")}
                        aria-label={t("工作空间名称", "Workspace name")}
                        onChange={(event) => setEditTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            setEditingKey(null);
                          }
                        }}
                      />
                      <div className="df-space-icon-grid" role="group" aria-label={t("选择图标", "Choose icon")}>
                        {WORKSPACE_ICON_KEYS.map((key) => (
                          <button
                            key={key}
                            type="button"
                            className="df-space-icon-option"
                            aria-pressed={editIcon === key}
                            aria-label={workspaceIconLabel(key, lang)}
                            title={workspaceIconLabel(key, lang)}
                            onClick={() => setEditIcon(key)}
                          >
                            <WorkspaceIcon icon={key} size={15} />
                          </button>
                        ))}
                      </div>
                      <div className="df-space-inline-actions">
                        <Button variant="text" onClick={() => setEditingKey(null)}>{t("取消", "Cancel")}</Button>
                        <Button variant="primary" type="submit" pending={localBusy}>{t("保存", "Save")}</Button>
                      </div>
                    </form>
                  )}

                  {isConfirmingDelete && (
                    <div className="df-space-inline-form" role="alertdialog" aria-label={t("确认删除工作空间", "Confirm workspace deletion")}>
                      <p className="df-space-confirm-text">
                        {t(
                          `确定永久删除「${title}」？该空间内的任务、变更记录和仅绑定该空间的 MCP 令牌将一并失效。`,
                          `Permanently delete "${title}"? Tasks, change history, and MCP tokens locked to this workspace will be revoked.`,
                        )}
                      </p>
                      <div className="df-space-inline-actions">
                        <Button variant="text" onClick={() => setConfirmDeleteId(null)}>{t("取消", "Cancel")}</Button>
                        <Button variant="danger" pending={localBusy} onClick={() => void handleDelete(space)}>
                          {t("删除", "Delete")}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {creating ? (
            <form
              className="df-space-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreate();
              }}
            >
              <Input
                autoFocus
                maxLength={64}
                value={newTitle}
                placeholder={t("工作空间名称", "Workspace name")}
                aria-label={t("新工作空间名称", "New workspace name")}
                onChange={(event) => setNewTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    setCreating(false);
                  }
                }}
              />
              <div className="df-space-icon-grid" role="group" aria-label={t("选择图标", "Choose icon")}>
                {WORKSPACE_ICON_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="df-space-icon-option"
                    aria-pressed={newIcon === key}
                    aria-label={workspaceIconLabel(key, lang)}
                    title={workspaceIconLabel(key, lang)}
                    onClick={() => setNewIcon(key)}
                  >
                    <WorkspaceIcon icon={key} size={15} />
                  </button>
                ))}
              </div>
              <div className="df-space-inline-actions">
                <Button variant="text" onClick={() => setCreating(false)}>{t("取消", "Cancel")}</Button>
                <Button variant="primary" type="submit" disabled={!newTitle.trim()} pending={localBusy}>
                  {t("创建并切换", "Create & switch")}
                </Button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="df-space-footer-btn"
              disabled={controlsDisabled}
              onClick={() => {
                setEditingKey(null);
                setConfirmDeleteId(null);
                setCreating(true);
              }}
            >
              <UiPlusIcon size={14} />
              <span>{t("新建工作空间", "New workspace")}</span>
            </button>
          )}
        </div>
      )}

      {error && <p className="df-space-error" role="alert">{error}</p>}

      {/* Footer auxiliary section */}
      <div className="df-space-footer">
        {isCloudMode && (
          <button
            type="button"
            className="df-space-footer-btn"
            disabled={controlsDisabled}
            onClick={() => {
              setOpen(false);
              resetForms();
              void onSwitchToLocal();
            }}
          >
            <UiLaptopIcon size={14} />
            <span>{t("本机离线工作区", "Local device workspace")}</span>
          </button>
        )}
        <button
          type="button"
          className="df-space-footer-btn"
          onClick={() => {
            setOpen(false);
            resetForms();
            onOpenSettings("workspaces");
          }}
        >
          <UiSettingsIcon size={14} />
          <span>{t("管理账号与工作空间", "Manage accounts & workspaces")}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div ref={triggerRef} className={`df-space-switcher${compact ? " df-space-switcher--compact" : ""}`}>
      {brand?.(triggerLabel, () => open ? closeMenu() : setOpen(true), open)}
      {(!brand || (!separate && (showIdentityCue || normalizedWorkspaces.length > 1))) && <button
        type="button"
        className="df-space-switcher-trigger"
        disabled={busy}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          isCloudMode
            ? t(`切换账号或工作空间：${triggerLabel}（${activeEmail}）`, `Switch account or workspace: ${triggerLabel} (${activeEmail})`)
            : t("切换账号或工作空间：本机工作区", "Switch account or workspace: Local workspace")
        }
        title={isCloudMode ? `${triggerLabel} · ${activeEmail}` : t("本机离线工作区", "Local device workspace")}
        onClick={() => setOpen((current) => {
          if (current) resetForms();
          return !current;
        })}
      >
        {compact && <span className="df-space-switcher-trigger-icon" aria-hidden="true">
          {isCloudMode
            ? <WorkspaceIcon icon={currentWorkspace?.icon} isDefault={currentWorkspace?.isDefault} size={14} />
            : <UiLaptopIcon size={14} />}
        </span>}
        <span className="df-space-switcher-trigger-text">
          <span className="df-space-switcher-trigger-label">{triggerLabel}</span>
          {compact && showIdentityCue && <span className="df-space-switcher-trigger-cue" aria-hidden="true" />}
        </span>
        {compact && <UiChevronDownIcon size={13} className="df-space-switcher-trigger-chevron" />}
      </button>}

      {open && compact && (
        <Modal
          className="df-space-switcher-sheet"
          label={t("账号与工作空间", "Account & workspaces")}
          onClose={closeMenu}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closeMenu();
            }
          }}
        >
          <div className="df-space-switcher-sheet-handle" aria-hidden="true" />
          {menuContent}
        </Modal>
      )}

      {open && !compact && typeof document !== "undefined" && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={t("账号与工作空间", "Account & workspaces")}
          className="df-space-switcher-popover"
          style={popoverPos ? { top: popoverPos.top, left: popoverPos.left, maxHeight: popoverPos.maxHeight } : { top: 52, left: 16, maxHeight: "calc(100vh - 64px)" }}
        >
          {menuContent}
        </div>,
        document.body,
      )}
    </div>
  );
}
