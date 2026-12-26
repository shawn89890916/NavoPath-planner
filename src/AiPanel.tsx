import { modelDisplayName, reasoningModesForModel, effortLabel } from "./utils/aiModels";
import "./AiPanel.css";
import React, { type CSSProperties, Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentAuditEntry, AiConversation, Language, PlannerData, Settings } from "./types";
import { fetchAiQuota, watchAiQuota, type AiQuota, type AiAction } from "./aiAssistantApi";
import type { ParsedAttachment } from "./fileParser";
import { buildAdaptiveAiWelcome, filterAiMentions, type AiMention } from "./aiAdaptiveSuggestions";
import { clockTimeSpanMinutes } from "./utils/timelineRecords";
import { t } from "./i18n";
import { Button, CloseButton, IconButton, UndoButton } from "./components/UiPrimitives";
import {
  UiArrowRightIcon,
  UiArrowUpIcon,
  UiCableIcon,
  UiChatIcon,
  UiCheckIcon,
  UiChevronDownIcon,
  UiChevronRightIcon,
  UiCloseIcon,
  UiCopyIcon,
  UiDockSidebarIcon,
  UiFolderIcon,
  UiHistoryIcon,
  UiKeyIcon,
  UiMonitorIcon,
  UiMoreIcon,
  UiPencilIcon,
  UiPlusIcon,
  UiSquarePenIcon,
} from "./components/UiIcons";
import { SLOT_MINUTES, ATTACHMENT_ACCEPT, AiSessionMessage, AiClarificationQuestionsLazy, AiMarkdownLazy, addMinutes, formatMinutes, MobileSheetDismissHandle, aiStepLabel, AttachmentCard } from "./WorkspacePresentation";

const AiComposerPopoverLazy = lazy(() => import("./components/AiComposerPopover"));
const AiHistoryDrawerLazy = lazy(() => import("./components/AiHistoryDrawer"));
const AiAgentCardLazy = lazy(() => import("./components/AiAgentCard"));
const ComposerMenu = lazy(() => import("./components/AiComposerMenu"));

export default function AiPanel({ byok, openSettings, embedded = false, workspace = false, closing = false, demoControls, docked, onDock, input, setInput, busy, onSend, onCancel, onClose, messages, conversations, activeConversationId, conversationListOpen, onToggleConversationList, auditOpen, auditRuns, auditLoading, auditError, onToggleAudit, onNewConversation, onSelectConversation, onRenameConversation, onToggleConversationPinned, onDeleteConversation, memoryNotice, onOpenMemorySettings, actionPatches, onPatchAction, onConfirmAction, onDismissAction, onToggleAction, onSetAllActions, onAdoptSelected, onRejectSelected, onViewImport, onUndoImport, projectList, taskList, habitList, noteList, pluginList, adaptivePersonalizationEnabled = true, workspaceData, onEnablePlugin, lang, attachment, attachmentStatus, onAttachment, onClearAttachment, model, models, onModelChange, modelLabels, reasoningMode = "instant", onEffort, safetyLevel, onSafetyLevelChange, onApproveAgent, onRejectAgent, onUndoAgent, globalAgentAvailable, onOpenSignIn, onHideAi, loginForm, onCloseSignIn }: { closing?: boolean; embedded?: boolean; workspace?: boolean; demoControls?: React.ReactNode; docked: boolean; onDock: (docked: boolean) => void; input: string; setInput: (v: string) => void; busy: boolean; onSend: (messageOverride?: string, mentions?: AiMention[]) => void | Promise<unknown>; onCancel: () => void; onClose: () => void; messages: AiSessionMessage[]; conversations: AiConversation[]; activeConversationId: string; conversationListOpen: boolean; onToggleConversationList: () => void; auditOpen: boolean; auditRuns: AgentAuditEntry[]; auditLoading: boolean; auditError: string; onToggleAudit: () => void; onNewConversation: () => void; onSelectConversation: (conversationId: string) => void; onRenameConversation: (conversationId: string, title: string) => void; onToggleConversationPinned: (conversationId: string) => void; onDeleteConversation: (conversationId: string) => void; memoryNotice: string; onOpenMemorySettings: () => void; actionPatches: Record<string, Record<number, Record<string, unknown>>>; onPatchAction: (messageId: string, index: number, patch: Record<string, unknown>) => void; onConfirmAction: (messageId: string, action: AiAction, index: number) => void; onDismissAction: (messageId: string, action: AiAction, index: number) => void; onToggleAction: (messageId: string, index: number) => void; onSetAllActions: (messageId: string, checked: boolean) => void; onAdoptSelected: (messageId: string) => void; onRejectSelected: (messageId: string) => void; onViewImport: (messageId: string) => void; onUndoImport: (messageId: string) => void; projectList?: { id: string; title: string; color?: string }[]; taskList?: { id: string; title: string }[]; habitList?: { id: string; title: string }[]; noteList?: { id: string; content: string }[]; pluginList?: { id: string; title: string; enabled: boolean }[]; adaptivePersonalizationEnabled?: boolean; workspaceData?: PlannerData | null; onEnablePlugin?: (pluginId: string) => void | Promise<unknown>; lang: Language; attachment?: ParsedAttachment | null; attachmentStatus?: string; onAttachment: (file: File) => void; onClearAttachment: () => void; model: string; models: readonly string[]; modelLabels?: Record<string, string>; reasoningMode?: Settings["reasoningMode"]; onEffort?: (mode: Settings["reasoningMode"]) => void; onModelChange: (model: string) => void; safetyLevel: Settings["aiSafetyLevel"]; onSafetyLevelChange: (level: Settings["aiSafetyLevel"]) => void; onApproveAgent: (messageId: string) => void; onRejectAgent: (messageId: string) => void; onUndoAgent: (messageId: string) => void; byok?: boolean; openSettings?: (target: import("./settingsNavigation").SettingsTarget) => void; globalAgentAvailable: boolean; onOpenSignIn?: () => void; onHideAi?: () => void; loginForm?: React.ReactNode; onCloseSignIn?: () => void }) {
  const [quota, setQuota] = useState<AiQuota>();
  useEffect(() => {
    setQuota(undefined);
    if (demoControls || !globalAgentAvailable || byok) return;
    let stale = false;
    const off = watchAiQuota(value => { stale = true; setQuota(value); });
    void fetchAiQuota(true).then(value => { if (!stale) setQuota(value); });
    return () => { stale = true; off(); };
  }, [globalAgentAvailable, byok, demoControls]);
  useEffect(() => {
    if (!quota?.resetAt) return;
    const timer = window.setTimeout(() => {
      setQuota(undefined);
      void fetchAiQuota(globalAgentAvailable).then(setQuota);
    }, Math.max(1000, Date.parse(quota.resetAt) - Date.now() + 1000));
    return () => window.clearTimeout(timer);
  }, [quota, globalAgentAvailable]);
  const exhausted = !byok && quota?.remaining === 0;
  const canChat = (globalAgentAvailable || byok) && !exhausted;
  const zh = lang === "zh";

  const projects = projectList || [];
  const tasks = taskList || [];
  const habits = habitList || [];
  const notes = noteList || [];
  const plugins = pluginList || [];
  const safeModels = useMemo(() => Array.from(new Set([model, ...models].filter(Boolean))), [model, models]);
  const effectiveModel = safeModels.includes(model) ? model : (safeModels[0] || "");
  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const composerMenuRef = useRef<HTMLDivElement>(null);
  const composerMenuButtonRef = useRef<HTMLButtonElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const headMoreRef = useRef<HTMLDetailsElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [editMenu, setEditMenu] = useState<{ messageId: string; index: number; kind: "time" | "duration" | "project" } | null>(null);
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [composerPopover, setComposerPopover] = useState<{ mode: "add" | "mention"; query: string; tokenStart?: number } | null>(null);
  const [composerMenu, setComposerMenu] = useState<{ kind: "safety" | "model"; x: number; y: number; trigger: HTMLElement } | null>(null);
  const [popoverIndex, setPopoverIndex] = useState(0);
  const [activeMentions, setActiveMentions] = useState<AiMention[]>([]);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [desktopBounds, setDesktopBounds] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const resizeCursors = { n: "n-resize", ne: "ne-resize", e: "e-resize", se: "se-resize", s: "s-resize", sw: "sw-resize", w: "w-resize", nw: "nw-resize" } as const;
  const desktopInteractionRef = useRef<{
    kind: "move" | keyof typeof resizeCursors;
    pointerId: number;
    startX: number;
    startY: number;
    bounds: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const isLandscapePanel = () => window.matchMedia("(min-width: 701px) and (orientation: landscape)").matches;
  const beginDesktopPanelInteraction = (event: React.PointerEvent<HTMLElement>, kind: "move" | keyof typeof resizeCursors) => {
    if (embedded || workspace || !isLandscapePanel() || docked) return;
    if (kind === "move" && (event.target as HTMLElement).closest("button, summary, input, select, textarea, label")) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    desktopInteractionRef.current = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      bounds: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const getDesktopResizeDirection = (event: React.PointerEvent<HTMLElement>): keyof typeof resizeCursors | null => {
    if (embedded || workspace || !isLandscapePanel() || docked) return null;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const vertical = event.clientY - rect.top <= 16 ? "n" : rect.bottom - event.clientY <= 16 ? "s" : "";
    const horizontal = event.clientX - rect.left <= 16 ? "w" : rect.right - event.clientX <= 16 ? "e" : "";
    if (!vertical && !horizontal) return null;
    return `${vertical}${horizontal}` as keyof typeof resizeCursors;
  };
  const beginDesktopResizeFromPanel = (event: React.PointerEvent<HTMLElement>) => {
    const direction = getDesktopResizeDirection(event);
    if (!direction) return;
    event.stopPropagation();
    beginDesktopPanelInteraction(event, direction);
  };
  const updateDesktopResizeCursor = (event: React.PointerEvent<HTMLElement>) => {
    if (desktopInteractionRef.current) return;
    const direction = getDesktopResizeDirection(event);
    const cursor = direction ? resizeCursors[direction] : "";
    panelRef.current?.style.setProperty("cursor", cursor);
    panelRef.current?.querySelector<HTMLElement>(".df-ai-panel-head")?.style.setProperty("cursor", cursor);
  };
  const updateDesktopPanelInteraction = (event: React.PointerEvent<HTMLElement>) => {
    const interaction = desktopInteractionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - interaction.startX;
    const deltaY = event.clientY - interaction.startY;
    const maxWidth = Math.max(420, window.innerWidth - 16);
    const maxHeight = Math.max(360, window.innerHeight - 16);
    const isMove = interaction.kind === "move";
    const resizeWest = !isMove && interaction.kind.includes("w");
    const resizeEast = !isMove && interaction.kind.includes("e");
    const resizeNorth = !isMove && interaction.kind.includes("n");
    const resizeSouth = !isMove && interaction.kind.includes("s");
    const right = interaction.bounds.left + interaction.bounds.width;
    const bottom = interaction.bounds.top + interaction.bounds.height;
    const left = isMove
      ? Math.min(Math.max(interaction.bounds.left + deltaX, 8), window.innerWidth - interaction.bounds.width - 8)
      : resizeWest
        ? Math.min(Math.max(interaction.bounds.left + deltaX, 8), right - 420)
        : interaction.bounds.left;
    const top = isMove
      ? Math.min(Math.max(interaction.bounds.top + deltaY, 8), window.innerHeight - interaction.bounds.height - 8)
      : resizeNorth
        ? Math.min(Math.max(interaction.bounds.top + deltaY, 8), bottom - 360)
        : interaction.bounds.top;
    const width = resizeWest
      ? right - left
      : resizeEast
        ? Math.min(Math.max(interaction.bounds.width + deltaX, 420), maxWidth - interaction.bounds.left)
        : interaction.bounds.width;
    const height = resizeNorth
      ? bottom - top
      : resizeSouth
        ? Math.min(Math.max(interaction.bounds.height + deltaY, 360), maxHeight - interaction.bounds.top)
        : interaction.bounds.height;
    setDesktopBounds({ left, top, width, height });
  };
  const endDesktopPanelInteraction = (event: React.PointerEvent<HTMLElement>) => {
    if (desktopInteractionRef.current?.pointerId !== event.pointerId) return;
    desktopInteractionRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };
  useEffect(() => {
    if (!conversationListOpen) return;
    setMobileCollapsed(false);
    setComposerPopover(null);
    setComposerMenu(null);
  }, [conversationListOpen]);
  useEffect(() => {
    if (!composerPopover || typeof window === "undefined") return;
    const closeComposerMenu = (event: PointerEvent | MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && (composerMenuRef.current?.contains(target) || composerMenuButtonRef.current?.contains(target))) return;
      setComposerPopover(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setComposerPopover(null);
      composerMenuButtonRef.current?.focus();
    };
    window.addEventListener("pointerdown", closeComposerMenu, true);
    window.addEventListener("mousedown", closeComposerMenu, true);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => {
      window.removeEventListener("pointerdown", closeComposerMenu, true);
      window.removeEventListener("mousedown", closeComposerMenu, true);
      window.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [composerPopover]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const closeHeadMore = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (headMoreRef.current?.open && target && !headMoreRef.current.contains(target)) {
        headMoreRef.current.open = false;
      }
    };
    document.addEventListener("pointerdown", closeHeadMore);
    return () => document.removeEventListener("pointerdown", closeHeadMore);
  }, []);
  useEffect(() => () => {
    if (copyTimerRef.current && typeof window !== "undefined") window.clearTimeout(copyTimerRef.current);
  }, []);
  useEffect(() => {
    followLatestRef.current = true;
    setShowScrollBottom(false);
  }, [activeConversationId]);
  useLayoutEffect(() => {
    const textarea = composerTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = "38px";
    if (input) textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 38), 150)}px`;
  }, [input]);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (messages.length === 0) setShowScrollBottom(false);
    if (!followLatestRef.current) return;
    const streaming = messages.some((message) => message.streaming);
    body.scrollTo({ top: (embedded || demoControls) && messages.length === 1 ? 0 : body.scrollHeight, behavior: streaming || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages, attachmentStatus, exhausted]);
  const activeConversationTitle = conversations.find((conversation) => conversation.id === activeConversationId)?.title;
  const installedPluginMap = useMemo(
    () => Object.fromEntries(plugins.map((item) => [`official:${item.id}`, { enabled: item.enabled }])),
    [plugins],
  );
  const welcome = useMemo(
    () => buildAdaptiveAiWelcome({ data: workspaceData, installedPlugins: installedPluginMap, enabled: adaptivePersonalizationEnabled, lang }),
    [workspaceData, installedPluginMap, adaptivePersonalizationEnabled, lang],
  );
  const allMentions = useMemo<AiMention[]>(() => [
    ...tasks.slice(0, 40).map((item) => ({ kind: "task" as const, id: item.id, title: item.title })),
    ...projects.slice(0, 24).map((item) => ({ kind: "project" as const, id: item.id, title: item.title })),
    ...habits.slice(0, 20).map((item) => ({ kind: "habit" as const, id: item.id, title: item.title })),
    ...notes.slice(-12).reverse().map((item) => ({ kind: "note" as const, id: item.id, title: item.content.replace(/\s+/g, " ").trim().slice(0, 36) || (zh ? "笔记" : "Note") })),
    ...plugins.map((item) => ({ kind: "plugin" as const, id: item.id, title: item.title, detail: item.enabled ? (zh ? "已启用" : "Enabled") : (zh ? "未启用" : "Available") })),
  ], [tasks, projects, habits, notes, plugins, zh]);
  const filteredMentions = useMemo(
    () => filterAiMentions(allMentions, composerPopover?.mode === "mention" ? composerPopover.query : ""),
    [allMentions, composerPopover],
  );
  const text = {
    thinking: lang === "zh" ? "正在思考" : "Thinking",
    chats: lang === "zh" ? "对话" : "Chats",
    newChat: lang === "zh" ? "新对话" : "New",
    noChats: lang === "zh" ? "暂无对话" : "No conversations",
    historyTitle: lang === "zh" ? "历史对话" : "Conversation history",
    recentChats: lang === "zh" ? "最近的对话" : "Recent conversations",
    untitled: lang === "zh" ? "未命名对话" : "Untitled",
    rename: lang === "zh" ? "重命名" : "Rename",
    pin: lang === "zh" ? "置顶" : "Pin",
    unpin: lang === "zh" ? "取消置顶" : "Unpin",
    pinned: lang === "zh" ? "已置顶" : "Pinned",
    delete: lang === "zh" ? "删除" : "Delete",
    save: lang === "zh" ? "保存" : "Save",
    cancel: lang === "zh" ? "取消" : "Cancel",
    more: lang === "zh" ? "更多会话操作" : "More conversation actions",
    parsed: lang === "zh" ? "建议操作" : "Suggested actions",
    selectAll: lang === "zh" ? "全选" : "All",
    selectNone: lang === "zh" ? "全不选" : "None",
    itemUnit: lang === "zh" ? "项" : "items",
    task: lang === "zh" ? "任务" : "Task",
    unassigned: lang === "zh" ? "未归属" : "Unassigned",
    cancelRound: lang === "zh" ? "取消本轮" : "Reject round",
    addSelected: lang === "zh" ? "一键添加选中项" : "Add selected",
    viewMemory: lang === "zh" ? "查看记忆" : "View memory",
    upload: lang === "zh" ? "上传文件" : "Upload file",
  };
  const timeOptions = ["08:00", "09:00", "10:00", "14:00", "16:00", "18:00", "20:00", "21:00"];
  const durationOptions = [15, 30, 45, 60, 90, 120, 150, 180];
  const latestAssistantIndex = messages.reduce((latest, message, index) => message.role === "assistant" ? index : latest, -1);
  const clarificationDisabled = (message: AiSessionMessage, index: number) => index !== latestAssistantIndex
    || messages.slice(index + 1).some((next) => next.role === "user")
    || busy
    || Boolean(message.agent?.decisionState === "pending" && message.agent.pending.length > 0);
  const menuIs = (messageId: string, index: number, kind: "time" | "duration" | "project") => editMenu?.messageId === messageId && editMenu.index === index && editMenu.kind === kind;
  const toggleMenu = (messageId: string, index: number, kind: "time" | "duration" | "project") => {
    setEditMenu((current) => current?.messageId === messageId && current.index === index && current.kind === kind ? null : { messageId, index, kind });
  };
  const patchTime = (messageId: string, index: number, action: Record<string, unknown>, startTime: string) => {
    const minutes = Number(action.durationMinutes) || (typeof action.end === "string" || typeof action.endTime === "string"
      ? Math.max(clockTimeSpanMinutes(startTime, (action.end || action.endTime) as string), SLOT_MINUTES)
      : 60);
    onPatchAction(messageId, index, { start: startTime, startTime, end: addMinutes(startTime, minutes), endTime: addMinutes(startTime, minutes), durationMinutes: minutes });
    setEditMenu(null);
  };
  const patchDuration = (messageId: string, index: number, action: Record<string, unknown>, minutes: number) => {
    const startTime = (action.start || action.startTime) as string | undefined;
    onPatchAction(messageId, index, { durationMinutes: minutes, ...(startTime ? { end: addMinutes(startTime, minutes), endTime: addMinutes(startTime, minutes) } : {}) });
    setEditMenu(null);
  };
  const acceptAttachment = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onAttachment(file);
    event.currentTarget.value = "";
    setComposerPopover(null);
  };
  const selectMention = (mention: AiMention) => {
    setActiveMentions((current) => current.some((item) => item.kind === mention.kind && item.id === mention.id) ? current : [...current, mention]);
    if (composerPopover?.tokenStart !== undefined) {
      const caret = composerTextareaRef.current?.selectionStart ?? input.length;
      const before = input.slice(0, composerPopover.tokenStart);
      const after = input.slice(caret);
      setInput(`${before}${after}`.replace(/^\s+/, ""));
    }
    setComposerPopover(null);
    setPopoverIndex(0);
    composerTextareaRef.current?.focus();
  };
  const submitComposer = () => {
    if (busy) { onCancel(); return; }
    if (!input.trim() && !attachment && activeMentions.length === 0) return;
    const mentions = activeMentions;
    setActiveMentions([]);
    setComposerPopover(null);
    setComposerMenu(null);
    void onSend(undefined, mentions);
  };
  const openComposerMenu = (kind: "safety" | "model", trigger: HTMLElement) => {
    setComposerPopover(null);
    setComposerMenu((current) => {
      if (current?.kind === kind && current.trigger === trigger) return null;
      const rect = trigger.getBoundingClientRect?.() ?? { left: 0, right: 0, top: 0 };
      const x = kind === "model" ? Math.max(8, rect.right - 220) : rect.left;
      return { kind, x, y: Math.max(8, rect.top - 6), trigger };
    });
  };
  const modelName = modelDisplayName(effectiveModel, modelLabels?.[effectiveModel]);
  const modes = reasoningModesForModel(effectiveModel);
  const effort = modes.includes(reasoningMode) ? reasoningMode : "instant";
  const effortText = effortLabel(effort, lang);
  const safetyLabel = safetyLevel === "full"
    ? (zh ? "完全访问" : "Full access")
    : safetyLevel === "ask"
      ? (zh ? "每次询问" : "Ask first")
      : (zh ? "智能批准" : "Approve");
  const copyMessage = (messageId: string, content: string) => {
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clipboard) return;
    void clipboard.writeText(content).then(() => {
      setCopiedMessageId(messageId);
      if (typeof window !== "undefined") {
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedMessageId(null), 1600);
      }
    }).catch(() => undefined);
  };
  const scrollToBottom = () => {
    const body = bodyRef.current;
    if (!body) return;
    followLatestRef.current = true;
    setShowScrollBottom(false);
    body.scrollTo({ top: body.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    if (composerMenu) {
      setComposerMenu(null);
      event.preventDefault();
      event.stopPropagation();
    } else if (composerPopover) {
      setComposerPopover(null);
      composerTextareaRef.current?.focus();
      event.preventDefault?.();
      event.stopPropagation?.();
    } else if (editMenu) {
      setEditMenu(null);
      event.preventDefault();
      event.stopPropagation();
    } else if (headMoreRef.current?.open) {
      headMoreRef.current.open = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const dockLabel = docked
    ? (lang === "zh" ? "恢复浮动窗口" : "Undock to floating window")
    : (lang === "zh" ? "停靠到侧栏" : "Dock to sidebar");
  const showQuotaInFooter = !demoControls && exhausted && messages.length > 0;
  const showHistoryControls = !demoControls && !loginForm && (canChat || messages.length > 0);
  const accessNotice = !demoControls && !canChat && (showQuotaInFooter ? (
    <div className="df-ai-quota-banner" role="status">
      <p>{zh ? "本周免费对话已用完，下周一 00:00（北京时间）重置" : "Free chats reset Monday at 00:00 (UTC+8)"}</p>
      <div className="df-ai-quota-actions">
        <Button onClick={() => openSettings?.({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" })}>{zh ? "配置自己的 API Key" : "Use your API key"}</Button>
        <Button onClick={() => openSettings?.({ category: "integrations", anchor: "mcp" })}>{zh ? "连接 MCP 到 ChatGPT 等 AI" : "Connect external AI (MCP)"}</Button>
        <a href="/plugin-guide#mcp" target="_blank" rel="noreferrer">{zh ? "配置教程 ↗" : "Setup guide ↗"}</a>
      </div>
    </div>
  ) : (
    <div className="df-ai-access-gate">
      <div className="df-ai-access-hero">
        <span className="df-ai-access-mark" aria-hidden="true"><UiChatIcon size={18} strokeWidth={1.75} /></span>
        <h2>{exhausted
          ? zh ? "本周免费对话已用完" : "Weekly free chats used"
          : zh ? "开始使用 Navo AI" : "Start with Navo AI"}</h2>
        <p>{exhausted
          ? zh ? "下周一 00:00（北京时间）自动重置，也可改用自己的接口继续。" : "Resets Monday at 00:00 (UTC+8), or continue with your own setup."
          : zh ? "登录账号即可免费使用，每周 35 次对话，其他辅助功能不限次。" : "Sign in for 35 free weekly chats and unlimited workspace assistance."}</p>
      </div>
      {!globalAgentAvailable && <Button variant="primary" className="df-ai-access-primary" onClick={onOpenSignIn}>{zh ? "登录／注册" : "Sign in / Register"}</Button>}
      <div className="df-ai-access-divider"><span>{zh ? (exhausted ? "继续使用" : "或使用其他方式") : (exhausted ? "Continue with" : "Or connect your own")}</span></div>
      <div className="df-ai-access-list">
        <button type="button" className="df-ai-access-row" onClick={() => openSettings?.({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" })}>
          <UiKeyIcon size={16} />
          <span>
            <strong>{zh ? "配置自己的 API Key" : "Use your API key"}</strong>
            <small>{zh ? "DeepSeek、OpenAI 等兼容接口" : "DeepSeek, OpenAI, or compatible endpoints"}</small>
          </span>
          <UiChevronRightIcon size={15} className="df-ai-access-chevron" />
        </button>
        <button type="button" className="df-ai-access-row" onClick={() => openSettings?.({ category: "integrations", anchor: "mcp" })}>
          <UiCableIcon size={16} />
          <span>
            <strong>{zh ? (exhausted ? "连接 MCP 到 ChatGPT 等 AI" : "连接外部 AI（MCP）") : "Connect external AI (MCP)"}</strong>
            <small>{zh ? "从外部客户端直接读写工作区" : "Connect ChatGPT, Claude, or other MCP clients"}</small>
          </span>
          <UiChevronRightIcon size={15} className="df-ai-access-chevron" />
        </button>
      </div>
      <div className="df-ai-access-links">
        <a className="df-ai-access-guide" href="/plugin-guide#mcp" target="_blank" rel="noreferrer">{zh ? "配置教程 ↗" : "Setup guide ↗"}</a>
        {!globalAgentAvailable && onHideAi && <Button variant="text" className="df-ai-access-hide" onClick={onHideAi}>{zh ? "暂时隐藏 AI" : "Hide AI for now"}</Button>}
      </div>
    </div>
  ));
  const panelTitle = loginForm
    ? (zh ? "登录 NavoPath" : "Sign in to NavoPath")
    : conversationListOpen
      ? text.historyTitle
      : demoControls
        ? (zh ? "Navo AI · 示例体验" : "Navo AI · Example")
        : (!canChat && messages.length === 0)
          ? "NavoPath AI"
          : ((activeConversationTitle === "新对话" && !zh ? "New chat" : activeConversationTitle) || "NavoPath AI");
  return <aside ref={panelRef} data-navo-region="ai-panel" data-workspace-panel={(workspace && !embedded) || undefined} role={workspace ? "dialog" : undefined} aria-label={workspace ? "NavoPath AI" : undefined} data-motion-closing={closing || undefined} inert={closing} className={`df-ai-panel df-ai-panel-reference${embedded ? " is-embedded" : ""}${mobileCollapsed ? " is-mobile-collapsed" : ""}${conversationListOpen ? " is-history-open" : ""}${desktopBounds && !workspace ? " is-desktop-positioned" : ""}${docked && !workspace ? " is-docked" : ""}`} style={desktopBounds ? { "--ai-panel-left": `${desktopBounds.left}px`, "--ai-panel-top": `${desktopBounds.top}px`, "--ai-panel-width": `${desktopBounds.width}px`, "--ai-panel-height": `${desktopBounds.height}px` } as CSSProperties : undefined} onKeyDown={handlePanelKeyDown} onPointerDown={embedded || workspace ? undefined : beginDesktopResizeFromPanel} onPointerMove={(event) => { updateDesktopPanelInteraction(event); updateDesktopResizeCursor(event); }} onPointerUp={endDesktopPanelInteraction} onPointerCancel={endDesktopPanelInteraction} onPointerLeave={() => { panelRef.current?.style.removeProperty("cursor"); panelRef.current?.querySelector<HTMLElement>(".df-ai-panel-head")?.style.removeProperty("cursor"); }}>
    {!embedded && <MobileSheetDismissHandle onDismiss={onClose} onCollapse={workspace ? undefined : () => setMobileCollapsed(true)} onExpand={workspace ? undefined : () => setMobileCollapsed(false)} collapsed={mobileCollapsed} lang={lang} />}
    <div className="df-ai-panel-head" onPointerDown={embedded ? undefined : (event) => beginDesktopPanelInteraction(event, "move")} onPointerMove={updateDesktopPanelInteraction} onPointerUp={endDesktopPanelInteraction} onPointerCancel={endDesktopPanelInteraction}>
      <div className="df-ai-panel-title">
        <strong>{panelTitle}</strong>
      </div>
      <div className="df-ai-head-actions">
        {showHistoryControls && <>
        <button className="df-ai-reference-tool new-chat" onClick={onNewConversation} aria-label={text.newChat} title={text.newChat}><UiSquarePenIcon size={17} /></button>
        <button className={`df-ai-reference-tool history ${conversationListOpen ? "active" : ""}`} onClick={onToggleConversationList} aria-label={text.chats} title={text.chats}><UiHistoryIcon size={17} /></button>
        </>}
        {!workspace && !(embedded && demoControls) && <IconButton className={`df-ai-reference-tool dock${docked ? " active" : ""}`} icon={<UiDockSidebarIcon size={18} />} label={dockLabel} aria-pressed={docked} onClick={() => {
          desktopInteractionRef.current = null;
          onDock(!docked);
        }} />}
        {!demoControls && !loginForm && <details ref={headMoreRef} className="df-ai-head-more">
          <summary className="df-ai-reference-tool" aria-label={lang === "zh" ? "更多选项" : "More options"} title={lang === "zh" ? "更多选项" : "More options"}><UiMoreIcon size={18} /></summary>
          <div className="df-ai-head-menu">
            <button className={auditOpen ? "active" : ""} onClick={() => { if (headMoreRef.current) headMoreRef.current.open = false; onToggleAudit(); }}>{lang === "zh" ? "Agent 审计" : "Agent audit"}</button>
            <button onClick={() => { if (headMoreRef.current) headMoreRef.current.open = false; onOpenMemorySettings(); }}>{lang === "zh" ? "AI 设置" : "AI settings"}</button>
          </div>
        </details>}
        {!(embedded && demoControls) && <CloseButton className="df-ai-reference-tool close" onClick={onClose} label={t(lang, "aiPanel.close")} />}
      </div>
    </div>
    {loginForm ? <div className="df-ai-panel-body df-ai-signin-body">
      <div className="df-ai-signin-nav">
        <Button variant="text" className="df-ai-signin-back" onClick={onCloseSignIn}>{zh ? "返回 Navo AI" : "Back to Navo AI"}</Button>
      </div>
      <div className="df-ai-signin-stage">
        <div className="df-ai-signin-intro">
          <h2>{zh ? "登录或注册账号" : "Sign in or register"}</h2>
          <p>{zh ? "登录云端账号即可开启同步与每周 35 次免费对话。" : "Use one account for cloud sync and 35 free weekly chats."}</p>
        </div>
        {loginForm}
      </div>
    </div> : <>
    {(conversationListOpen || auditOpen) && (
      <Suspense fallback={null}>
        <AiHistoryDrawerLazy
          lang={lang}
          conversationListOpen={conversationListOpen}
          conversations={conversations}
          activeConversationId={activeConversationId}
          onNewConversation={onNewConversation}
          onSelectConversation={onSelectConversation}
          onRenameConversation={onRenameConversation}
          onToggleConversationPinned={onToggleConversationPinned}
          onDeleteConversation={onDeleteConversation}
          auditOpen={auditOpen}
          auditRuns={auditRuns}
          auditLoading={auditLoading}
          auditError={auditError}
        />
      </Suspense>
    )}
    <div className="df-ai-panel-body" ref={bodyRef} onScroll={(event) => {
      const element = event.currentTarget;
      const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
      followLatestRef.current = distanceFromBottom < 72;
      setShowScrollBottom(distanceFromBottom > 140);
    }}>
      {!showQuotaInFooter && accessNotice && <div className="df-ai-reference-empty">{accessNotice}</div>}
      {messages.length === 0 && (canChat || demoControls) && <div className="df-ai-reference-empty">
        {demoControls && <div className="df-ai-reference-prompt">{lang === "zh" ? "今天想推进的几件事" : "A few things for today"}</div>}
        {demoControls}
        {!demoControls && canChat && <div className="df-ai-welcome df-ai-codex-empty">
          <span className="df-ai-codex-mark" aria-hidden="true"><UiChatIcon size={24} strokeWidth={1.7} /></span>
          <h2 className="df-ai-reference-prompt">{welcome.heading}</h2>
          <div className="df-ai-suggestions">
            {welcome.suggestions.map((suggestion) => (
              <button key={suggestion.id} type="button" className="df-ai-suggestion-btn" onClick={() => {
                if (suggestion.kind === "plugin-guide" && suggestion.pluginId) void onEnablePlugin?.(suggestion.pluginId);
                setInput(suggestion.prompt);
                composerTextareaRef.current?.focus();
              }}>
                <span className="df-ai-suggestion-label">
                  <span>{suggestion.label}</span>
                  {suggestion.badge && <small className="df-ai-suggestion-badge">{suggestion.badge}</small>}
                </span>
                <UiArrowRightIcon size={14} />
              </button>
            ))}
          </div>
          {globalAgentAvailable && <div className="df-ai-capability-state ready">
            <span aria-hidden="true">●</span>
            <small>{lang === "zh" ? "已连接完整工作区 · 支持 @任务/项目/习惯 与插件引导" : "Full workspace connected · @mention tasks, projects, habits & plugins"}</small>
          </div>}
        </div>}
      </div>}
      {messages.length > 0 && <div className="df-ai-feed-inner">
      {messages.map((message, messageIndex) => <section key={message.id} className={`df-ai-turn ${message.role}${messageIndex === messages.length - 1 ? " is-latest" : ""}`}>
        {message.role === "user" ? <>
          <div className="df-ai-msg-bubble user"><span>{message.content}</span></div>
          {message.attachment && <AttachmentCard attachment={message.attachment} referenced />}
          {!demoControls && message.content && <div className="df-ai-message-actions" aria-label={lang === "zh" ? "消息操作" : "Message actions"}>
            <button type="button" onClick={() => { setInput(message.content); composerTextareaRef.current?.focus(); }}><UiPencilIcon size={12} /><span>{lang === "zh" ? "修改" : "Edit"}</span></button>
            <button type="button" onClick={() => copyMessage(message.id, message.content)}>{copiedMessageId === message.id ? <UiCheckIcon size={12} /> : <UiCopyIcon size={12} />}<span>{copiedMessageId === message.id ? (zh ? "已复制" : "Copied") : (zh ? "复制" : "Copy")}</span></button>
          </div>}
        </> : <>
          {!(embedded && demoControls) && <div className={`df-ai-assistant-label ${message.status === "thinking" ? "active" : ""}`}><span aria-hidden="true"><UiChatIcon size={14} strokeWidth={1.8} /></span><small>NavoPath AI</small></div>}
          {message.status === "thinking" && !message.content && (!message.steps || message.steps.length === 0) && (
            <div className="df-ai-thinking-indicator" role="status">
              <span className="df-ai-thinking-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>{text.thinking}</span>
            </div>
          )}
          {message.steps && message.steps.length > 0 && <details className={`df-ai-progress ${message.status === "thinking" ? "thinking" : ""}`} open={message.status === "thinking"}>
            <summary>
              <span className="df-ai-progress-icon" aria-hidden="true">{message.status === "error" ? "!" : message.status === "thinking" ? "●" : "✓"}</span>
              <span>{message.status === "thinking" ? aiStepLabel(message.steps.find((step) => step.status === "running") || message.steps[message.steps.length - 1]!, lang) : message.status === "error" ? (lang === "zh" ? "处理失败" : "Processing failed") : (lang === "zh" ? "处理完成" : "Completed")}</span>
              <small>{message.steps.filter((step) => step.status === "done").length}/{message.steps.length}</small>
              <UiChevronDownIcon size={14} className="df-ai-progress-chevron" />
            </summary>
            <div className="df-ai-progress-detail">
              {message.steps.map((step, index) => <div className={`df-ai-step ${step.status}`} key={`${step.label}-${index}`}><span className="df-ai-step-status" aria-hidden="true">{step.status === "done" ? "✓" : step.status === "error" ? "!" : step.status === "running" ? "●" : "·"}</span><span>{aiStepLabel(step, lang)}</span></div>)}
            </div>
          </details>}
          {message.content && <div className={`df-ai-reply ${message.status === "error" ? "error" : ""}`}>{message.streaming || (embedded && demoControls && message.status === "thinking") ? <p className="df-ai-streaming-text" data-streaming={message.streaming || undefined}>{message.content}</p> : <Suspense fallback={<p>{lang === "zh" ? "正在排版答案…" : "Formatting answer…"}</p>}><AiMarkdownLazy>{message.content}</AiMarkdownLazy></Suspense>}</div>}
          {message.clarifications && message.clarifications.length > 0 && <Suspense fallback={<p role="status">{lang === "zh" ? "加载中…" : "Loading…"}</p>}><AiClarificationQuestionsLazy clarifications={message.clarifications} lang={lang} disabled={clarificationDisabled(message, messageIndex)} onSubmit={onSend} /></Suspense>}
          {message.agent && (
            <Suspense fallback={null}>
              <AiAgentCardLazy
                agent={message.agent}
                messageId={message.id}
                busy={busy}
                lang={lang}
                projects={projects}
                onApprove={onApproveAgent}
                onReject={onRejectAgent}
                onUndo={onUndoAgent}
              />
            </Suspense>
          )}
          {message.plan && message.plan.length > 0 && <div className="df-ai-plan">
            <div className="df-ai-plan-header"><span>{lang === "zh" ? "今日时间块" : "Today's time blocks"}</span><small>{message.plan.length} {text.itemUnit}</small></div>
            {message.plan.map((block, pi) => <div key={pi} className="df-ai-plan-row">
              <span className="df-ai-plan-time mono">{block.start} - {block.end}</span>
              <span className="df-ai-plan-title">{block.title}</span>
              {block.durationMinutes ? <span className="df-ai-plan-dur">{block.durationMinutes}m</span> : null}
            </div>)}
          </div>}
          {message.actions && message.actions.length > 0 && <div className="df-ai-actions">
            <div className="df-ai-action-header"><span>{text.parsed}</span><div><button onClick={() => onSetAllActions(message.id, true)}>{text.selectAll}</button><button onClick={() => onSetAllActions(message.id, false)}>{text.selectNone}</button><small>{message.actions.length} {text.itemUnit}</small></div></div>
            {message.actions.map((action, i) => {
            const patchedAction = { ...action, ...(actionPatches[message.id]?.[i] || {}) } as AiAction;
            const a = patchedAction as Record<string, unknown>;
            const title = a.title as string || a.type as string;
            const date = a.date as string | undefined;
            const start = (a.start || a.startTime) as string | undefined;
            const end = (a.end || a.endTime) as string | undefined;
            const dur = a.durationMinutes as number | undefined;
            const projectName = (a.projectName as string) || undefined;
            const projectId = (a.projectId as string) || undefined;
            const reason = typeof a.reason === 'string' ? a.reason : undefined;
            const isSubtaskAction = patchedAction.type === "create_subtasks";
            const subtaskSuggestions = isSubtaskAction ? (patchedAction.subtasks || []) : [];
            const targetTaskTitle = isSubtaskAction
              ? tasks.find((task) => task.id === patchedAction.taskId)?.title || (lang === "zh" ? "所选任务" : "Selected task")
              : "";
            const isAccepted = patchedAction.type === "none";
            const proj = projectId ? projects.find((p: any) => String(p.id) === String(projectId)) : null;
            const finalProjectName = projectName || proj?.title || text.unassigned;
            const projColor = proj?.color;
            return (
            <div key={i} className={`df-ai-task-card ${isAccepted ? "accepted" : ""}`}>
              {(patchedAction.type === "import_schedule_item" || patchedAction.type === "schedule_task") && <input className="df-ai-import-check" aria-label={lang === "zh" ? `选择 ${title}` : `Select ${title}`} type="checkbox" checked={message.selectedActions?.[i] !== false} onChange={() => onToggleAction(message.id, i)} />}
              {projColor && <span className="df-ai-task-strip" style={{ background: projColor }} />}
              <div className="df-ai-task-body">
                {isSubtaskAction ? <>
                  <div className="df-ai-task-row-top"><strong>{lang === "zh" ? `拆解「${targetTaskTitle}」` : `Break down “${targetTaskTitle}”`}</strong></div>
                  <ul className="df-ai-subtask-preview">
                    {subtaskSuggestions.map((subtask, subtaskIndex) => <li key={`${subtask.title}-${subtaskIndex}`}><span>{subtaskIndex + 1}</span><strong>{subtask.title}</strong>{subtask.estimateMinutes ? <small>{formatMinutes(subtask.estimateMinutes)}</small> : null}</li>)}
                  </ul>
                  {reason && <div className="df-ai-task-row-bot"><small>{reason}</small></div>}
                </> : <>
                  <div className="df-ai-task-row-top">
                    <strong>{title}</strong>
                    {start && end && <button className="df-ai-chip-button mono" onClick={() => toggleMenu(message.id, i, "time")}>{start} - {end}</button>}
                  </div>
                  <div className="df-ai-task-row-mid">
                    <span className="df-ai-task-project">{text.task}</span>
                    <button className="df-ai-chip-button" onClick={() => toggleMenu(message.id, i, "project")}># {finalProjectName}</button>
                    {a.recurrence ? <span className="df-ai-task-project">↻ {(a.recurrence as any).frequency}</span> : null}
                  </div>
                  <div className="df-ai-task-row-bot">
                    {dur && <button className="df-ai-chip-button" onClick={() => toggleMenu(message.id, i, "duration")}>{formatMinutes(dur)}</button>}
                    {date && <span className="df-ai-task-dur">{date}</span>}
                    {reason && <small>{reason}</small>}
                    {typeof a.warning === "string" && <small>{a.warning}</small>}
                  </div>
                  {menuIs(message.id, i, "time") && <div className="df-ai-action-menu">{timeOptions.map((option) => <button key={option} onClick={() => patchTime(message.id, i, a, option)}>{option}</button>)}</div>}
                  {menuIs(message.id, i, "duration") && <div className="df-ai-action-menu">{durationOptions.map((option) => <button key={option} onClick={() => patchDuration(message.id, i, a, option)}>{formatMinutes(option)}</button>)}</div>}
                  {menuIs(message.id, i, "project") && <div className="df-ai-action-menu"><button onClick={() => { onPatchAction(message.id, i, { projectId: "", projectName: "" }); setEditMenu(null); }}>{text.unassigned}</button>{projects.map((project) => <button key={project.id} onClick={() => { onPatchAction(message.id, i, { projectId: project.id, projectName: project.title }); setEditMenu(null); }}><span className="df-ai-project-dot" style={{ background: project.color || "var(--accent-active)" }} />{project.title}</button>)}</div>}
                </>}
              </div>
              {!isAccepted && (
                <div className="df-ai-task-actions">
                  <button className="df-ai-task-accept" aria-label={`${t(lang, "aiPanel.adopt")}: ${title}`} onClick={() => onConfirmAction(message.id, patchedAction, i)} title={t(lang, "aiPanel.adopt")}>✓</button>
                  <CloseButton className="df-ai-task-cancel" onClick={() => onDismissAction(message.id, patchedAction, i)} label={t(lang, "aiPanel.cancel")} />
                </div>
              )}
              {isAccepted && <span className="df-ai-task-done">{t(lang, "aiPanel.adopted")}</span>}
            </div>
          );})}
          {message.actions.length > 0 && <div className="df-ai-import-bulk">
            <button onClick={() => onRejectSelected(message.id)}>{text.cancelRound}</button>
            <button className="primary" disabled={!message.actions.some((_, index) => message.selectedActions?.[index] !== false)} onClick={() => onAdoptSelected(message.id)}>{text.addSelected}</button>
          </div>}
        </div>}
          {message.actionState && message.actionState !== "pending" && !(embedded && demoControls && message.actionState === "adopted") && <div className={`df-ai-action-outcome ${message.actionState}`}>
          <span>{message.actionState === "adopted" ? (lang === "zh" ? `已添加 ${message.importCommit?.addedCount || 0} 项` : `Added ${message.importCommit?.addedCount || 0} items`) : message.actionState === "undone" ? (lang === "zh" ? "已撤回本次添加" : "Changes undone") : (lang === "zh" ? "已否决本轮建议" : "Suggestions dismissed")}</span>
          {message.actionState === "adopted" && !(embedded && demoControls) && <div>
            {message.importCommit?.focus && !(embedded && demoControls) && <Button variant="text" onClick={() => onViewImport(message.id)}>{lang === "zh" ? "查看时间轴" : "View timeline"}</Button>}
            <UndoButton onClick={() => onUndoImport(message.id)} aria-label={lang === "zh" ? "撤销本次导入" : "Undo imported changes"}>{t(lang, "toast.undo")}</UndoButton>
          </div>}
          </div>}
          {!demoControls && message.content && <div className="df-ai-message-actions" aria-label={lang === "zh" ? "消息操作" : "Message actions"}>
            <button type="button" onClick={() => { setInput(message.content); composerTextareaRef.current?.focus(); }}><UiPencilIcon size={12} /><span>{lang === "zh" ? "修改" : "Edit"}</span></button>
            <button type="button" onClick={() => copyMessage(message.id, message.content)}>{copiedMessageId === message.id ? <UiCheckIcon size={12} /> : <UiCopyIcon size={12} />}<span>{copiedMessageId === message.id ? (zh ? "已复制" : "Copied") : (zh ? "复制" : "Copy")}</span></button>
          </div>}
        </>}
      </section>)}
      </div>}
    </div>
    {showQuotaInFooter && <div className="df-ai-panel-foot">{accessNotice}</div>}
    {!(demoControls && messages.length === 0) && (demoControls || canChat) && <div className="df-ai-panel-foot">
      {showScrollBottom && messages.length > 0 && (
        <button type="button" className="df-ai-scroll-bottom" aria-label={zh ? "回到底部" : "Scroll to bottom"} title={zh ? "回到底部" : "Scroll to bottom"} onClick={scrollToBottom}>
          <UiChevronDownIcon size={16} />
        </button>
      )}
      {((!byok && quota?.source === "managed") || memoryNotice) && (
        <div className="df-ai-foot-meta">
          {!byok && quota?.source === "managed" && <small>{zh ? "本周剩余" : "Chats left this week"} {quota.remaining}/{quota.limit}</small>}
          {memoryNotice && <button className="df-ai-memory-notice" onClick={onOpenMemorySettings}>{memoryNotice} · {text.viewMemory}</button>}
        </div>
      )}
      {(attachment || attachmentStatus) && <AttachmentCard attachment={attachment ? { name: attachment.name, size: attachment.size, pageCount: attachment.pageCount, truncated: attachment.truncated, status: "ready", statusText: attachmentStatus || "文本已提取", summary: attachment.text.slice(0, 120).replace(/\s+/g, " ") } : { name: "正在解析附件", size: 0, status: "error", statusText: attachmentStatus || "正在解析", summary: "" }} onRemove={onClearAttachment} />}
      {demoControls || <div className="df-ai-composer-dock">
        {composerPopover && (
          <div ref={composerMenuRef} className="df-ai-composer-popover-wrap">
            <Suspense fallback={null}>
              <AiComposerPopoverLazy
                mode={composerPopover.mode}
                query={composerPopover.query}
                activeIndex={popoverIndex}
                lang={lang}
                model={byok ? modelName : ""}
                safetyLevel={safetyLevel}
                filteredMentions={filteredMentions}
                plugins={plugins}
                onModeChange={(nextMode) => { setComposerPopover({ mode: nextMode, query: "" }); setPopoverIndex(0); }}
                onOpenSafetyMenu={(trigger) => openComposerMenu("safety", trigger)}
                onOpenModelMenu={(trigger) => openComposerMenu("model", trigger)}
                onPickFile={() => fileInputRef.current?.click()}
                onPickImage={() => imageInputRef.current?.click()}
                onSelectMention={selectMention}
                onOpenMemorySettings={onOpenMemorySettings}
                onEnablePlugin={onEnablePlugin}
                onClose={() => setComposerPopover(null)}
              />
            </Suspense>
          </div>
        )}
        <div className="df-ai-composer-shelf">
          <span className="df-ai-shelf-scope"><UiMonitorIcon size={13} /><span>{zh ? "此工作区" : "Workspace"}</span></span>
          <button type="button" className={`df-ai-shelf-trigger${composerPopover?.mode === "mention" ? " active" : ""}`} onClick={() => {
            setComposerPopover((current) => current?.mode === "mention" ? null : { mode: "mention", query: "" });
            setPopoverIndex(0);
          }}>
            <UiFolderIcon size={13} />
            <span>{zh ? "引用任务/项目/习惯" : "Select context"}</span>
          </button>
          {activeMentions.map((mention) => (
            <span key={`${mention.kind}-${mention.id}`} className="df-ai-mention-chip">
              <span>@{mention.title}</span>
              <button type="button" aria-label={zh ? `移除 ${mention.title}` : `Remove ${mention.title}`} onClick={() => setActiveMentions((current) => current.filter((item) => !(item.kind === mention.kind && item.id === mention.id)))}>
                <UiCloseIcon size={11} />
              </button>
            </span>
          ))}
        </div>
        <div className={`df-ai-composer-row${dragOver ? " is-drag-over" : ""}`} onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragOver(true); } }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }} onDrop={(event) => { setDragOver(false); const file = event.dataTransfer.files?.[0]; if (file) { event.preventDefault(); onAttachment(file); } }}>
          <input ref={fileInputRef} type="file" accept={ATTACHMENT_ACCEPT} className="df-visually-hidden" onChange={acceptAttachment} />
          <input ref={imageInputRef} type="file" accept="image/*" className="df-visually-hidden" onChange={acceptAttachment} />
          <textarea
            ref={composerTextareaRef}
            value={input}
            onChange={(event) => {
              const nextValue = event.target.value;
              setInput(nextValue);
              const caret = event.target.selectionStart ?? nextValue.length;
              const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(nextValue.slice(0, caret));
              if (match) {
                const tokenStart = caret - match[1].length - 1;
                setComposerPopover({ mode: "mention", query: match[1], tokenStart });
                setPopoverIndex(0);
              } else if (composerPopover?.mode === "mention" && composerPopover.tokenStart !== undefined) {
                setComposerPopover(null);
              }
            }}
            aria-label={t(lang, "aiPanel.message")}
            placeholder={zh ? "随心输入，或输入 @ 引用…" : "Ask anything, or @mention…"}
            onPaste={(event) => { const file = Array.from(event.clipboardData?.files || []).find((item) => item.type.startsWith("image/")); if (file) onAttachment(file); }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "u") {
                event.preventDefault();
                fileInputRef.current?.click();
                return;
              }
              if (composerPopover?.mode === "mention" && filteredMentions.length > 0) {
                if (event.key === "ArrowDown") { event.preventDefault(); setPopoverIndex((index) => (index + 1) % filteredMentions.length); return; }
                if (event.key === "ArrowUp") { event.preventDefault(); setPopoverIndex((index) => (index - 1 + filteredMentions.length) % filteredMentions.length); return; }
                if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  selectMention(filteredMentions[Math.min(popoverIndex, filteredMentions.length - 1)]!);
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submitComposer();
              }
            }}
          />
          <button ref={composerMenuButtonRef} type="button" className={`df-ai-attach-btn${composerPopover?.mode === "add" ? " active" : ""}`} title={zh ? "添加文件、权限与插件" : "Add files, access, and plugins"} aria-label={zh ? "打开更多选项" : "Open more options"} aria-expanded={composerPopover?.mode === "add"} onClick={() => { setComposerMenu(null); setComposerPopover((current) => current?.mode === "add" ? null : { mode: "add", query: "" }); setPopoverIndex(0); }}><UiPlusIcon size={16} /></button>
          <button type="button" className="df-ai-safety-pill" data-level={safetyLevel || "approve"} aria-haspopup="menu" aria-expanded={composerMenu?.kind === "safety"} onClick={(event) => openComposerMenu("safety", event.currentTarget)} title={zh ? "选择 AI 权限级别" : "Choose AI permission level"}><span>{safetyLabel}</span><UiChevronDownIcon size={12} aria-hidden="true" /></button>
          {byok && <button type="button" className="df-ai-inline-model" aria-label={zh ? "选择模型" : "Choose model"} aria-haspopup="menu" aria-expanded={composerMenu?.kind === "model"} onClick={(event) => openComposerMenu("model", event.currentTarget)}>
            <span>{modelName}{onEffort && modes.length > 1 && <small>{effortText}</small>}</span>
            <UiChevronDownIcon size={12} className="df-ai-model-chevron" aria-hidden="true" />
          </button>}
          <button className="df-ai-send-btn" data-ready={Boolean(!busy && (input.trim() || attachment || activeMentions.length > 0)) || undefined} data-busy={busy || undefined} onClick={submitComposer} disabled={!busy && !input.trim() && !attachment && activeMentions.length === 0} title={busy ? (zh ? "取消请求" : "Cancel request") : t(lang, "aiPanel.send")} aria-label={busy ? (zh ? "停止生成" : "Stop generating") : t(lang, "aiPanel.send")}>{busy ? <span className="df-ai-stop-icon" aria-hidden="true" /> : <UiArrowUpIcon size={16} />}</button>
        </div>
      </div>}
      {composerMenu && <Suspense fallback={null}><ComposerMenu {...{ composerMenu, safetyLevel, lang, onSafetyLevelChange, safeModels, effectiveModel, onModelChange, modelLabels, onEffort, effort }} onClose={() => setComposerMenu(null)} /></Suspense>}
    </div>}
    </>}
  </aside>;
}
