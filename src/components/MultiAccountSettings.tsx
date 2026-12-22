import "./MultiAccountSettings.css";
import { useState } from "react";
import type { Language, StoredAccountSummary } from "../types";
import { accountDisplayTitle, WORKSPACE_ACCOUNT_COLORS } from "../accountManager";
import { SettingActionButton, SettingRow, SettingSection } from "./SettingsControls";
import { UiEyeIcon, UiPencilIcon, UiPlusIcon } from "./UiIcons";

export default function MultiAccountSettings({
  lang,
  accounts,
  activeAccountId,
  isCloudMode,
  cloudConfigured,
  busy,
  onAddAccount,
  onSwitchAccount,
  onSwitchToLocalWorkspace,
  onSignOutAccount,
  onUpdateAccountMeta,
  onOpenAiSettings,
}: {
  lang: Language;
  accounts: StoredAccountSummary[];
  activeAccountId: string | null;
  isCloudMode: boolean;
  cloudConfigured: boolean;
  busy?: boolean;
  onAddAccount?: (email: string, password: string, options?: { switchImmediately?: boolean }) => Promise<{ needsEmailCheck?: boolean }>;
  onSwitchAccount?: (accountId: string) => Promise<void>;
  onSwitchToLocalWorkspace?: () => Promise<void>;
  onSignOutAccount?: (accountId: string) => Promise<void>;
  onUpdateAccountMeta?: (accountId: string, patch: { label?: string; color?: string }) => void;
  onOpenAiSettings?: () => void;
}) {
  const zh = lang === "zh";
  const [addOpen, setAddOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [switchImmediately, setSwitchImmediately] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [editingId, setEditingId] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [colorDraft, setColorDraft] = useState<string>(WORKSPACE_ACCOUNT_COLORS[0]);
  const startEdit = (account: StoredAccountSummary) => {
    setEditingId(account.id);
    setLabelDraft(account.label || "");
    setColorDraft(account.color || WORKSPACE_ACCOUNT_COLORS[0]);
  };

  const commitEdit = (accountId: string) => {
    onUpdateAccountMeta?.(accountId, { label: labelDraft, color: colorDraft });
    setEditingId("");
  };

  const submitAdd = async () => {
    if (!onAddAccount || submitting || !email.trim() || !password) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const result = await onAddAccount(email.trim(), password, { switchImmediately });
      if (result?.needsEmailCheck) {
        setFeedback({
          kind: "ok",
          text: zh
            ? "已发送确认邮件。完成邮箱验证后可再次添加该账号。"
            : "Confirmation email sent. Verify your inbox and add the account again.",
        });
      } else {
        setEmail("");
        setPassword("");
        setAddOpen(false);
        setFeedback({
          kind: "ok",
          text: switchImmediately
            ? (zh ? "已添加并切换到新工作区，原账号仍保持登录。" : "Added and switched to the new workspace. Your previous account remains signed in.")
            : (zh ? "已同时登录新账号。可在上方或任务区随时切换查看该工作区。" : "Signed in alongside your current account. Switch or view it anytime here or in Tasks."),
        });
      }
    } catch (error) {
      setFeedback({
        kind: "error",
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAdd = (event: React.FormEvent) => {
    event.preventDefault();
    void submitAdd();
  };

  return (
    <SettingSection
      anchor="multi-account"
      title={zh ? "多账号与工作区" : "Multi-account & workspaces"}
    >
      {accounts.length > 0 && (
        <div className="df-multi-account-list" role="list" aria-label={zh ? "已登录账号" : "Signed-in accounts"}>
          {accounts.map((account) => {
            const isActive = isCloudMode && activeAccountId === account.id;
            const title = accountDisplayTitle(account);
            const isEditing = editingId === account.id;
            return (
              <div key={account.id} className="df-multi-account-item" role="listitem">
                <div className="df-multi-account-meta">
                  <span className="df-multi-account-avatar" aria-hidden="true">
                    {account.avatarDataUrl
                      ? <img src={account.avatarDataUrl} alt="" />
                      : title.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="df-multi-account-copy">
                    <span className="df-multi-account-name-line">
                      <span className="df-multi-account-dot" style={{ backgroundColor: account.color || WORKSPACE_ACCOUNT_COLORS[0] }} aria-hidden="true" />
                      <strong>{title}</strong>
                      <span className={`df-multi-account-badge${isActive ? " is-active" : ""}`}>
                        {isActive ? (zh ? "当前工作区" : "Active") : (zh ? "已同时登录" : "Signed in")}
                      </span>
                    </span>
                    <span className="df-multi-account-email">{account.email}</span>
                  </div>
                </div>
                <div className="df-multi-account-actions">
                  {!isActive && onSwitchAccount && (
                    <SettingActionButton disabled={busy || submitting} onClick={() => { void onSwitchAccount(account.id); }}>
                      {zh ? "切换" : "Switch"}
                    </SettingActionButton>
                  )}
                  {onUpdateAccountMeta && (
                    <SettingActionButton
                      ariaLabel={zh ? "编辑工作区名称与颜色" : "Edit workspace label and color"}
                      disabled={busy}
                      onClick={() => isEditing ? setEditingId("") : startEdit(account)}
                    >
                      <UiPencilIcon size={13} />
                    </SettingActionButton>
                  )}
                  {onSignOutAccount && (
                    <SettingActionButton disabled={busy || submitting} onClick={() => { void onSignOutAccount(account.id); }}>
                      {zh ? "退出" : "Sign out"}
                    </SettingActionButton>
                  )}
                </div>
                {isEditing && (
                  <div className="df-multi-account-edit-row">
                    <input
                      value={labelDraft}
                      maxLength={32}
                      placeholder={zh ? "工作区名称（如：工作 / 个人 / 学校）" : "Workspace label (e.g. Work / Personal)"}
                      aria-label={zh ? "工作区名称" : "Workspace label"}
                      onChange={(event) => setLabelDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") { event.preventDefault(); commitEdit(account.id); }
                        if (event.key === "Escape") setEditingId("");
                      }}
                    />
                    <div className="df-multi-account-swatches" role="radiogroup" aria-label={zh ? "工作区颜色" : "Workspace color"}>
                      {WORKSPACE_ACCOUNT_COLORS.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          role="radio"
                          aria-checked={colorDraft.toUpperCase() === swatch.toUpperCase()}
                          aria-label={swatch}
                          className={`df-multi-account-swatch${colorDraft.toUpperCase() === swatch.toUpperCase() ? " active" : ""}`}
                          style={{ backgroundColor: swatch }}
                          onClick={() => setColorDraft(swatch)}
                        />
                      ))}
                    </div>
                    <SettingActionButton onClick={() => commitEdit(account.id)}>{zh ? "保存" : "Save"}</SettingActionButton>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {cloudConfigured && onAddAccount && (
        <>
          <SettingRow
            title={zh ? "同时登录其他账号" : "Add another account"}
            description={zh
              ? "添加新的 NavoPath 云端账号，不会退出当前账号或中断云同步。"
              : "Sign in to an additional NavoPath account without signing out of your active workspace."}
            control={
              <SettingActionButton disabled={busy} onClick={() => { setAddOpen((open) => !open); setFeedback(null); }}>
                <UiPlusIcon size={14} /> {addOpen ? (zh ? "收起" : "Hide") : (zh ? "添加账号" : "Add account")}
              </SettingActionButton>
            }
          />
          {addOpen && (
            <form className="df-multi-account-add-form" onSubmit={handleSubmitAdd}>

              <div className="df-multi-account-add-fields">
                <label>
                  <span>{zh ? "邮箱" : "Email"}</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="username"
                    required
                  />
                </label>
                <label>
                  <span>{zh ? "密码" : "Password"}</span>
                  <span className="df-multi-account-password-wrap">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className="df-multi-account-password-reveal"
                      aria-label={showPassword ? (zh ? "隐藏密码" : "Hide password") : (zh ? "显示密码" : "Show password")}
                      onClick={() => setShowPassword((value) => !value)}
                    >
                      <UiEyeIcon size={15} />
                    </button>
                  </span>
                </label>
              </div>
              <div className="df-multi-account-add-footer">
                <label className="df-multi-account-switch-check">
                  <input
                    type="checkbox"
                    checked={switchImmediately}
                    onChange={(event) => setSwitchImmediately(event.target.checked)}
                  />
                  <span>{zh ? "添加后立即切换到此工作区" : "Switch to this workspace after signing in"}</span>
                </label>
                <SettingActionButton
                  tone="primary"
                  disabled={submitting || !email.trim() || !password}
                  onClick={() => { void submitAdd(); }}
                >
                  {submitting ? (zh ? "登录中…" : "Signing in…") : (zh ? "确认添加" : "Sign in & add")}
                </SettingActionButton>
              </div>
            </form>
          )}
        </>
      )}

      {isCloudMode && onSwitchToLocalWorkspace && (
        <SettingRow
          title={zh ? "本机离线工作区" : "Device local workspace"}
          description={zh ? "临时切回本机工作区查看或整理本地任务，云端账号仍保持登录。" : "Visit this device's local workspace without signing out of your cloud accounts."}
          control={<SettingActionButton disabled={busy} onClick={() => { void onSwitchToLocalWorkspace(); }}>{zh ? "切换到本机" : "Open device workspace"}</SettingActionButton>}
        />
      )}

      {feedback && (
        <p className={`df-multi-account-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      )}

      <hr className="df-multi-account-divider" />

      {onOpenAiSettings && <SettingRow title="NavoAI" control={<SettingActionButton onClick={onOpenAiSettings}>{zh ? "管理 ChatGPT" : "Manage ChatGPT"}</SettingActionButton>} />}
    </SettingSection>
  );
}
