import "../ai-history-actions.css";
import React, { useEffect, useState } from "react";
import type { AgentAuditEntry, AiConversation, Language } from "../types";
import { removeEmptyAiConversations } from "../aiConversationHistory";
import { sortAiConversations } from "../WorkspacePresentation";
import { EmptyState } from "./EmptyState";
import { UiPencilIcon, UiPinIcon, UiPinOffIcon, UiPlusIcon, UiTrashIcon } from "./UiIcons";

export default function AiHistoryDrawer({
  lang,
  conversationListOpen,
  conversations,
  activeConversationId,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onToggleConversationPinned,
  onDeleteConversation,
  auditOpen,
  auditRuns,
  auditLoading,
  auditError,
}: {
  lang: Language;
  conversationListOpen: boolean;
  conversations: AiConversation[];
  activeConversationId: string;
  onNewConversation: () => void;
  onSelectConversation: (conversationId: string) => void;
  onRenameConversation: (conversationId: string, title: string) => void;
  onToggleConversationPinned: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  auditOpen: boolean;
  auditRuns: AgentAuditEntry[];
  auditLoading: boolean;
  auditError: string;
}) {
  const [conversationMenuId, setConversationMenuId] = useState<string | null>(null);
  const [renamingConversationId, setRenamingConversationId] = useState<string | null>(null);
  const [conversationDraftTitle, setConversationDraftTitle] = useState("");
  const zh = lang === "zh";

  useEffect(() => {
    if (!conversationMenuId || typeof document === "undefined") return;
    const closeConversationMenu = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".df-ai-conversation-actions")) return;
      setConversationMenuId(null);
    };
    document.addEventListener("pointerdown", closeConversationMenu);
    return () => document.removeEventListener("pointerdown", closeConversationMenu);
  }, [conversationMenuId]);

  useEffect(() => {
    if (conversationListOpen) return;
    setConversationMenuId(null);
    setRenamingConversationId(null);
  }, [conversationListOpen]);

  useEffect(() => {
    if (!conversationMenuId || typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConversationMenuId(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [conversationMenuId]);

  const sortedConversations = sortAiConversations(removeEmptyAiConversations(conversations));
  const conversationPreview = (conversation: AiConversation) => {
    const preview = conversation.messages.find((message) => message.role === "user")?.content
      || conversation.messages[0]?.content
      || (zh ? "尚无消息" : "No messages yet");
    return preview.replace(/\s+/g, " ").trim();
  };
  const conversationDate = (conversation: AiConversation) => new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    year: new Date(conversation.updatedAt || conversation.createdAt).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  }).format(new Date(conversation.updatedAt || conversation.createdAt));

  return (
    <>
      {conversationListOpen && (
        <section className="df-ai-conversation-list" aria-label={zh ? "历史对话" : "Conversation history"}>
          <header className="df-ai-history-head">
            <h2>{zh ? "最近的对话" : "Recent conversations"}</h2>
            <button type="button" onClick={onNewConversation}>{zh ? "新对话" : "New"}<UiPlusIcon size={14} /></button>
          </header>
          <div className="df-ai-conversation-items">
            {sortedConversations.length === 0 && <EmptyState compact title={zh ? "暂无对话" : "No conversations"} />}
            {sortedConversations.map((conversation, conversationIndex) => {
              const active = conversation.id === activeConversationId;
              const renaming = renamingConversationId === conversation.id;
              const menuOpen = conversationMenuId === conversation.id;
              return (
                <article key={conversation.id} className={`df-ai-conversation-row${active ? " active" : ""}${conversation.pinned ? " pinned" : ""}`}>
                  {renaming ? (
                    <form
                      className="df-ai-conversation-rename"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const title = conversationDraftTitle.trim();
                        if (!title) return;
                        onRenameConversation(conversation.id, title);
                        setRenamingConversationId(null);
                      }}
                    >
                      <input
                        autoFocus
                        maxLength={80}
                        value={conversationDraftTitle}
                        onChange={(event) => setConversationDraftTitle(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Escape") setRenamingConversationId(null); }}
                        aria-label={zh ? "重命名" : "Rename"}
                      />
                      <button type="submit" disabled={!conversationDraftTitle.trim()}>{zh ? "保存" : "Save"}</button>
                      <button type="button" onClick={() => setRenamingConversationId(null)}>{zh ? "取消" : "Cancel"}</button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="df-ai-conversation-main" aria-current={active || undefined} onClick={() => onSelectConversation(conversation.id)}>
                        <span className="df-ai-conversation-copy">
                          <span className="df-ai-conversation-title-line">
                            {conversation.pinned && <UiPinIcon className="df-ai-conversation-pin" size={14} aria-label={zh ? "已置顶" : "Pinned"} />}
                            <strong>{conversation.title || (zh ? "未命名对话" : "Untitled")}</strong>
                          </span>
                          <span className="df-ai-conversation-preview">{conversationPreview(conversation)}</span>
                          <small>{conversationDate(conversation)} · {conversation.messages.length} {zh ? "条消息" : "messages"}</small>
                        </span>
                      </button>
                      <div className={`df-ai-conversation-actions${menuOpen ? " open" : ""}${sortedConversations.length > 2 && conversationIndex >= sortedConversations.length - 2 ? " opens-up" : ""}`}>
                        <button type="button" className="df-ai-conversation-more" aria-label={zh ? "更多会话操作" : "More conversation actions"} title={zh ? "更多会话操作" : "More conversation actions"} aria-expanded={menuOpen} onClick={() => setConversationMenuId((current) => current === conversation.id ? null : conversation.id)}>•••</button>
                        {menuOpen && (
                          <div className="df-ai-conversation-menu" role="menu">
                            <button type="button" role="menuitem" onClick={() => { setConversationDraftTitle(conversation.title || ""); setRenamingConversationId(conversation.id); setConversationMenuId(null); }}>
                              <UiPencilIcon size={15} /><span>{zh ? "重命名" : "Rename"}</span>
                            </button>
                            <button type="button" role="menuitem" onClick={() => { onToggleConversationPinned(conversation.id); setConversationMenuId(null); }}>
                              {conversation.pinned ? <UiPinOffIcon size={15} /> : <UiPinIcon size={15} />}
                              <span>{conversation.pinned ? (zh ? "取消置顶" : "Unpin") : (zh ? "置顶" : "Pin")}</span>
                            </button>
                            <button type="button" role="menuitem" className="danger" onClick={() => { onDeleteConversation(conversation.id); setConversationMenuId(null); }}>
                              <UiTrashIcon size={15} /><span>{zh ? "删除" : "Delete"}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
      {auditOpen && (
        <div className="df-agent-audit-list ui-divided-list">
          <header>
            <strong>{zh ? "Agent 审计记录" : "Agent audit history"}</strong>
            <small>{zh ? "保留最近 30 天，最多显示 50 条" : "Last 30 days, up to 50 runs"}</small>
          </header>
          {auditLoading && <p>{zh ? "正在读取…" : "Loading…"}</p>}
          {auditError && <p className="error" role="alert">{auditError}</p>}
          {!auditLoading && !auditError && auditRuns.length === 0 && <EmptyState compact title={zh ? "暂无审计记录" : "No audit runs yet"} />}
          {auditRuns.map((run) => (
            <article key={run.id}>
              <div><strong>{run.status}</strong><time>{new Date(run.createdAt).toLocaleString()}</time></div>
              <small>{run.trigger} · {run.tools.length} {zh ? "次查询" : "queries"} · {run.commands.length} {zh ? "个命令" : "commands"}</small>
              <code>{run.id}</code>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
