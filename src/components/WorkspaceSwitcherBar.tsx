import "./WorkspaceSwitcherBar.css";
import { useEffect, useState } from "react";
import type { ChatGptAuthStatus, Language, StoredAccountSummary } from "../types";
import { accountDisplayTitle, LOCAL_WORKSPACE_ID, WORKSPACE_ACCOUNT_COLORS } from "../accountManager";
import {
  getCachedChatGptAuthStatus,
  refreshChatGptAuthStatus,
  subscribeChatGptAuthStatus,
} from "../chatgptAuth";
import { UiPlusIcon } from "./UiIcons";

export { LOCAL_WORKSPACE_ID };

export function WorkspaceSwitcherBar({
  lang,
  accounts,
  activeAccountId,
  isCloudMode,
  viewingWorkspaceId,
  chatGptStatus: chatGptStatusOverride,
  onSelectWorkspace,
  onOpenAccountSettings,
  onOpenChatGptSettings,
}: {
  lang: Language;
  accounts: StoredAccountSummary[];
  activeAccountId: string | null;
  isCloudMode: boolean;
  viewingWorkspaceId: string | null;
  chatGptStatus?: ChatGptAuthStatus;
  onSelectWorkspace: (workspaceId: string | null) => void;
  onOpenAccountSettings: () => void;
  onOpenChatGptSettings: () => void;
}) {
  const [liveChatGptStatus, setLiveChatGptStatus] = useState<ChatGptAuthStatus>(() => getCachedChatGptAuthStatus());
  useEffect(() => {
    if (chatGptStatusOverride) return undefined;
    const unsubscribe = subscribeChatGptAuthStatus(setLiveChatGptStatus);
    void refreshChatGptAuthStatus();
    return unsubscribe;
  }, [Boolean(chatGptStatusOverride)]);

  const chatGptStatus = chatGptStatusOverride ?? liveChatGptStatus;
  const zh = lang === "zh";
  const currentActiveKey = isCloudMode && activeAccountId ? activeAccountId : LOCAL_WORKSPACE_ID;
  const effectiveViewingKey = viewingWorkspaceId || currentActiveKey;
  const showLocalTab = !isCloudMode || accounts.length > 0;

  return (
    <div className="df-workspace-bar" role="region" aria-label={zh ? "工作区切换" : "Workspaces"}>
      <div className="df-workspace-tabs" role="tablist" aria-label={zh ? "已登录工作区" : "Signed-in workspaces"}>
        {accounts.map((account, index) => {
          const isViewing = effectiveViewingKey === account.id;
          const isActive = isCloudMode && activeAccountId === account.id;
          const title = accountDisplayTitle(account);
          const color = account.color || WORKSPACE_ACCOUNT_COLORS[index % WORKSPACE_ACCOUNT_COLORS.length];
          return (
            <button
              key={account.id}
              type="button"
              role="tab"
              aria-selected={isViewing}
              className={`df-workspace-tab${isViewing ? " is-viewing" : ""}${isActive ? " is-active" : ""}`}
              title={`${title} (${account.email})${isActive ? (zh ? " · 当前工作区" : " · Active") : (zh ? " · 点击查看此工作区" : " · Click to view")}`}
              onClick={() => onSelectWorkspace(isActive ? null : account.id)}
            >
              <span className="df-workspace-tab-dot" style={{ backgroundColor: color }} aria-hidden="true" />
              <span className="df-workspace-tab-label">{title}</span>
            </button>
          );
        })}
        {showLocalTab && (
          <button
            type="button"
            role="tab"
            aria-selected={effectiveViewingKey === LOCAL_WORKSPACE_ID}
            className={`df-workspace-tab${effectiveViewingKey === LOCAL_WORKSPACE_ID ? " is-viewing" : ""}${!isCloudMode ? " is-active" : ""}`}
            title={zh ? "本机工作区" : "Device workspace"}
            onClick={() => onSelectWorkspace(!isCloudMode ? null : LOCAL_WORKSPACE_ID)}
          >
            <span className="df-workspace-tab-dot" style={{ backgroundColor: "var(--text-muted)" }} aria-hidden="true" />
            <span className="df-workspace-tab-label">{zh ? "本机" : "Local"}</span>
          </button>
        )}
      </div>
      <div className="df-workspace-bar-tools">
        {chatGptStatus.connected && (
          <button
            type="button"
            className="df-workspace-bar-action is-chatgpt-connected"
            title={zh
              ? `ChatGPT 已连接（${chatGptStatus.email || "共用 AI 额度"}），切换工作区不受影响`
              : `ChatGPT connected (${chatGptStatus.email || "shared AI quota"}), independent of workspace switches`}
            onClick={onOpenChatGptSettings}
          >
            <span className="df-workspace-chatgpt-dot" aria-hidden="true" />
            <span>ChatGPT</span>
          </button>
        )}
        <button
          type="button"
          className="df-workspace-bar-action"
          aria-label={zh ? "管理多账号与工作区" : "Manage accounts and workspaces"}
          title={zh ? "添加或切换多账号" : "Add or switch accounts"}
          onClick={onOpenAccountSettings}
        >
          <UiPlusIcon size={12} />
          {accounts.length <= 1 && <span>{zh ? "账号" : "Accounts"}</span>}
        </button>
      </div>
    </div>
  );
}
export default WorkspaceSwitcherBar;
