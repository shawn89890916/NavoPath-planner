import "./MultiAccountSettings.css";
import { useState } from "react";
import type { Language, StoredAccountSummary } from "../types";
import { accountDisplayTitle } from "../accountManager";
import { SettingActionButton, SettingRow, SettingSection } from "./SettingsControls";
import { Input } from "./UiPrimitives";
import { UiEyeIcon, UiPencilIcon, UiUserPlusIcon } from "./UiIcons";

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

  const startEdit = (account: StoredAccountSummary) => {
    setEditingId(account.id);
    setLabelDraft(account.label || "");
  };

  const commitEdit = (accountId: string) => {
    onUpdateAccountMeta?.(accountId, { label: labelDraft });
    setEditingId("");
  };

  const submitAdd = async () => {
    if (!onAddAccount || submitting || !email.trim() || !password) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await onAddAccount(email.trim(), password, { switchImmediately });
      setEmail("");
      setPassword("");
      setAddOpen(false);
      setFeedback({
        kind: "ok",
        text: switchImmediately
          ? (zh ? "已登录并切换到该账号，原账号仍保持登录。" : "Signed in and switched to this account. Your previous account remains signed in.")
          : (zh ? "已添加该账号，可从顶栏切换器随时切换。" : "Account added. Switch anytime from the top switcher."),
      });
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
      title={zh ? "已登录账号" : "Signed-in accounts"}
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
                      <strong>{title}</strong>
                      <span className={`df-multi-account-badge${isActive ? " is-active" : ""}`}>
                        {isActive ? (zh ? "当前账号" : "Active") : (zh ? "已登录" : "Signed in")}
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
                      ariaLabel={zh ? "编辑账号备注" : "Edit account label"}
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
                    <Input
                      value={labelDraft}
                      maxLength={32}
                      placeholder={zh ? "账号备注（如：个人 / 团队）" : "Account label (e.g. Personal / Team)"}
                      aria-label={zh ? "账号备注" : "Account label"}
                      onChange={(event) => setLabelDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") { event.preventDefault(); commitEdit(account.id); }
                        if (event.key === "Escape") setEditingId("");
                      }}
                    />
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
            title={zh ? "添加其他账号" : "Add another account"}
            description={zh
              ? "登录已有的 NavoPath 云端账号（不会自动注册新账号），不会退出当前账号。"
              : "Sign in to an existing NavoPath account (never creates a new account). Your active account stays signed in."}
            control={
              <SettingActionButton disabled={busy} onClick={() => { setAddOpen((open) => !open); setFeedback(null); }}>
                <UiUserPlusIcon size={14} /> {addOpen ? (zh ? "收起" : "Hide") : (zh ? "添加账号" : "Add account")}
              </SettingActionButton>
            }
          />
          {addOpen && (
            <form className="df-multi-account-add-form" onSubmit={handleSubmitAdd}>
              <p className="df-multi-account-add-note">
                {zh ? "仅用于登录已有账号。如需注册新账号，请先退出或打开独立登录页。" : "For existing accounts only. Register new accounts from the main sign-in page."}
              </p>
              <div className="df-multi-account-add-fields">
                <label>
                  <span>{zh ? "邮箱" : "Email"}</span>
                  <Input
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
                    <Input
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
                  <span>{zh ? "添加后立即切换到此账号" : "Switch to this account after signing in"}</span>
                </label>
                <SettingActionButton
                  tone="primary"
                  disabled={submitting || !email.trim() || !password}
                  onClick={() => { void submitAdd(); }}
                >
                  {submitting ? (zh ? "登录中…" : "Signing in…") : (zh ? "登录并添加" : "Sign in & add")}
                </SettingActionButton>
              </div>
            </form>
          )}
        </>
      )}

      {isCloudMode && onSwitchToLocalWorkspace && (
        <SettingRow
          title={zh ? "本机离线工作区" : "Local device workspace"}
          description={zh ? "切换到此设备的本机空间，已登录的云端账号仍保持有效。" : "Open this device's local workspace without signing out of your cloud accounts."}
          control={<SettingActionButton disabled={busy} onClick={() => { void onSwitchToLocalWorkspace(); }}>{zh ? "切换到本机" : "Open local"}</SettingActionButton>}
        />
      )}

      {feedback && (
        <p className={`df-multi-account-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      )}
    </SettingSection>
  );
}
