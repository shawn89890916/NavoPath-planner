import "./AiProviderSettings.css";
import { useEffect, useState } from "react";
import type { ChatGptAuthStatus, Language, Settings } from "../types";
import {
  aiProviderPreset,
  clearLocalAiProviderConfig,
  getAiProviderModels,
  readLocalAiProviderConfig,
  writeLocalAiProviderConfig,
  type LocalAiProviderConfig,
} from "../aiProviderConfig";
import {
  cancelChatGptSignIn,
  getChatGptAuthStatus,
  isDesktopChatGptOAuthSupported,
  readWebChatGptToken,
  refreshChatGptModels,
  saveWebChatGptToken,
  signInChatGpt,
  signOutChatGpt,
  subscribeChatGptAuth,
} from "../chatgptAuth";
import { SettingActionButton } from "./SettingsControls";

export default function AiProviderSettings({ lang, onSave }: { lang: Language; onSave: (patch: Partial<Settings>) => void }) {
  const [config, setConfig] = useState<LocalAiProviderConfig>(() => readLocalAiProviderConfig());
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [jsonText, setJsonText] = useState(() => JSON.stringify(readLocalAiProviderConfig(), null, 2));
  const [chatGptStatus, setChatGptStatus] = useState<ChatGptAuthStatus>({ connected: false });
  const [chatGptBusy, setChatGptBusy] = useState(false);
  const [chatGptRefreshing, setChatGptRefreshing] = useState(false);
  const [chatGptError, setChatGptError] = useState("");
  const [webTokenDraft, setWebTokenDraft] = useState(() => readWebChatGptToken());
  const [modelRevision, setModelRevision] = useState(0);
  const desktopOAuth = isDesktopChatGptOAuthSupported();
  const zh = lang === "zh";

  useEffect(() => {
    let active = true;
    const syncStatus = () => {
      setConfig(readLocalAiProviderConfig());
      setModelRevision((value) => value + 1);
      void getChatGptAuthStatus().then((status) => {
        if (active) setChatGptStatus(status);
      });
    };
    syncStatus();
    const unsubscribe = subscribeChatGptAuth(syncStatus);
    const onProviderChanged = () => {
      const next = readLocalAiProviderConfig();
      setConfig(next);
      setJsonText(JSON.stringify(next, null, 2));
    };
    window.addEventListener("navopath:ai-provider-changed", onProviderChanged);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener("navopath:ai-provider-changed", onProviderChanged);
    };
  }, []);

  const save = (patch: Partial<LocalAiProviderConfig>) => {
    const next = writeLocalAiProviderConfig(patch);
    setConfig(next);
    setJsonText(JSON.stringify(next, null, 2));
    onSave({ model: next.model, baseUrl: next.baseUrl });
  };

  const modelOptions = getAiProviderModels(config.provider);
  void modelRevision;
  const providerLabels: Record<LocalAiProviderConfig["provider"], string> = {
    chatgpt: zh ? "ChatGPT 账号登录" : "ChatGPT account",
    deepseek: zh ? "DeepSeek 官方" : "DeepSeek official",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    anthropic: "Anthropic",
    zhipu: "GLM",
    qwen: zh ? "通义千问" : "Qwen",
    "openai-compatible": zh ? "其他 OpenAI 兼容服务" : "Other OpenAI-compatible",
  };

  const handleChatGptSignIn = async () => {
    setChatGptBusy(true);
    setChatGptError("");
    try {
      const status = await signInChatGpt({ activateProvider: true });
      setChatGptStatus(status);
      const next = readLocalAiProviderConfig();
      setConfig(next);
      setJsonText(JSON.stringify(next, null, 2));
      onSave({ model: next.model, baseUrl: next.baseUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== "CHATGPT_OAUTH_CANCELLED") {
        setChatGptError(message);
      }
    } finally {
      setChatGptBusy(false);
    }
  };

  const handleChatGptSignOut = async () => {
    setChatGptError("");
    const status = await signOutChatGpt();
    setChatGptStatus(status);
    setWebTokenDraft("");
  };

  const handleRefreshModels = async () => {
    setChatGptRefreshing(true);
    setChatGptError("");
    try {
      await refreshChatGptModels();
      setModelRevision((value) => value + 1);
    } catch (error) {
      setChatGptError(error instanceof Error ? error.message : String(error));
    } finally {
      setChatGptRefreshing(false);
    }
  };

  const isChatGpt = config.provider === "chatgpt";
  const planBadge = chatGptStatus.planType
    ? chatGptStatus.planType.charAt(0).toUpperCase() + chatGptStatus.planType.slice(1)
    : "";

  return <div className="df-ai-provider-settings">
    <div className="df-ai-provider-grid">
      <label>
        <span>{zh ? "提供商" : "Provider"}</span>
        <select
          value={config.provider}
          onChange={(event) => save(aiProviderPreset(event.target.value as LocalAiProviderConfig["provider"]))}
        >
          {Object.entries(providerLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {!isChatGpt && (
        <label>
          <span>{zh ? "API Key" : "API key"}</span>
          <input type="password" value={config.apiKey} placeholder="sk-..." autoComplete="off" onChange={(event) => save({ apiKey: event.target.value })} />
        </label>
      )}
      {!isChatGpt && (
        <label>
          <span>{zh ? "API 地址" : "Base URL"}</span>
          <input value={config.baseUrl} placeholder="https://provider.example/v1" inputMode="url" onChange={(event) => save({ baseUrl: event.target.value })} />
        </label>
      )}
      <label>
        <span>{zh ? "模型列表" : "Model list"}</span>
        <select
          value={modelOptions.some((option) => option.id === config.model) ? config.model : "__custom__"}
          onChange={(event) => { if (event.target.value !== "__custom__") save({ model: event.target.value }); }}
        >
          <option value="__custom__">{zh ? "自定义模型 ID" : "Custom model ID"}</option>
          {modelOptions.map((option) => <option key={option.id} value={option.id}>{zh ? option.zh : option.en}</option>)}
        </select>
      </label>
      <label>
        <span>{zh ? "模型 ID" : "Model ID"}</span>
        <input value={config.model} placeholder={zh ? "输入供应商模型 ID" : "Enter the provider model ID"} onChange={(event) => save({ model: event.target.value })} />
      </label>
    </div>

    {isChatGpt ? (
      <div className="df-chatgpt-auth-box" data-connected={chatGptStatus.connected ? "true" : "false"}>
        <div className="df-chatgpt-auth-head">
          <div className="df-chatgpt-auth-copy">
            <strong>
              {chatGptStatus.connected
                ? (zh ? "ChatGPT 账号已连接" : "ChatGPT account connected")
                : (zh ? "使用 ChatGPT 账号登录（无需退出云同步）" : "Sign in with ChatGPT (stays independent of cloud sync)")}
              {chatGptStatus.connected && planBadge ? <span className="df-chatgpt-plan-badge">{planBadge}</span> : null}
            </strong>
            <small>
              {chatGptStatus.connected
                ? (chatGptStatus.email || chatGptStatus.name || (zh ? "本机安全令牌已就绪 · 多账号工作区共用此 AI 额度" : "Local token ready · Shared across all workspaces"))
                : (zh
                  ? "直接使用个人 ChatGPT Plus / Pro / Business 订阅额度驱动 Navo AI。此登录完全独立于 NavoPath 云同步账号，切换或退出工作区均不受影响。"
                  : "Use your personal ChatGPT Plus / Pro / Business subscription quota for Navo AI. Completely independent from NavoPath cloud sync accounts — switching or signing out of workspaces will not disconnect it.")}
            </small>
          </div>
          <div className="df-chatgpt-auth-actions">
            {desktopOAuth ? (
              chatGptStatus.connected ? (
                <>
                  <SettingActionButton disabled={chatGptRefreshing} onClick={() => { void handleRefreshModels(); }}>
                    {chatGptRefreshing ? (zh ? "刷新中…" : "Refreshing…") : (zh ? "刷新模型" : "Refresh models")}
                  </SettingActionButton>
                  <SettingActionButton onClick={() => { void handleChatGptSignOut(); }}>
                    {zh ? "断开 ChatGPT" : "Disconnect ChatGPT"}
                  </SettingActionButton>
                </>
              ) : chatGptBusy ? (
                <SettingActionButton onClick={() => { void cancelChatGptSignIn(); }}>
                  {zh ? "取消登录" : "Cancel sign-in"}
                </SettingActionButton>
              ) : (
                <SettingActionButton onClick={() => { void handleChatGptSignIn(); }}>
                  {zh ? "使用 ChatGPT 登录" : "Sign in with ChatGPT"}
                </SettingActionButton>
              )
            ) : chatGptStatus.connected ? (
              <SettingActionButton onClick={() => { void handleChatGptSignOut(); }}>
                {zh ? "清除令牌" : "Clear token"}
              </SettingActionButton>
            ) : null}
          </div>
        </div>
        {!desktopOAuth && (
          <div className="df-chatgpt-web-token">
            <label>
              <span>{zh ? "ChatGPT OAuth 访问令牌（仅保存在本机浏览器）" : "ChatGPT OAuth access token (stored only in this browser)"}</span>
              <input
                type="password"
                value={webTokenDraft}
                autoComplete="off"
                placeholder="eyJ..."
                onChange={(event) => {
                  const value = event.target.value;
                  setWebTokenDraft(value);
                  setChatGptStatus(saveWebChatGptToken(value, { activateProvider: false }));
                }}
              />
            </label>
            <small>
              {zh
                ? "网页端受浏览器回调限制暂无法一键拉起 ChatGPT OAuth；桌面端支持一键登录并自动刷新令牌。直接粘贴访问令牌也可在不退出云同步账号的前提下共用额度。"
                : "One-click ChatGPT browser OAuth with auto-refresh is available in the NavoPath desktop app. On the web, you can paste a ChatGPT OAuth access token here without affecting your cloud sync account."}
            </small>
          </div>
        )}
        {chatGptError && <p className="df-chatgpt-auth-error" role="alert">{chatGptError}</p>}
      </div>
    ) : (
      <small>{config.apiKey ? (zh ? "Key 仅保存在本机浏览器/桌面应用中。" : "The key is stored only on this device.") : (zh ? "请填写 API Key，或切换为「ChatGPT 账号登录」。" : "Enter an API key, or switch to ChatGPT account login.")}</small>
    )}

    <button type="button" className="df-settings-disclosure" onClick={() => setAdvancedOpen((open) => !open)}>{advancedOpen ? "−" : "+"} {zh ? "高级配置" : "Advanced configuration"}</button>
    {advancedOpen && <div className="df-ai-provider-advanced"><label><span>JSON</span><textarea value={jsonText} spellCheck={false} onChange={(event) => setJsonText(event.target.value)} onBlur={() => { try { save(JSON.parse(jsonText) as Partial<LocalAiProviderConfig>); } catch { /* Keep the draft visible until valid JSON is entered. */ } }} /></label><button type="button" onClick={() => { clearLocalAiProviderConfig(); const next = readLocalAiProviderConfig(); setConfig(next); setJsonText(JSON.stringify(next, null, 2)); onSave({ model: next.model, baseUrl: next.baseUrl }); }}>{zh ? "清除本机 Key" : "Clear local key"}</button></div>}
  </div>;
}
