import { useEffect, useMemo, useState } from "react";
import type { ChatGptAuthStatus, Language, Settings } from "../types";
import { Button, Input } from "./UiPrimitives";
import { SettingDisclosure, SettingSelect, SettingNotice } from "./SettingsControls";
import {
  AI_PROVIDER_MODELS,
  aiProviderPreset,
  readLocalAiProviderConfig,
  writeLocalAiProviderConfig,
  clearLocalAiProviderConfig,
  type LocalAiProviderConfig,
} from "../aiProviderConfig";
import {
  cancelChatGptSignIn,
  getCachedChatGptAuthStatus,
  refreshChatGptAuthStatus,
  refreshChatGptModels,
  signInWithChatGpt,
  signOutChatGpt,
  subscribeChatGptAuthStatus,
} from "../chatgptAuth";

function localizedChatGptError(lang: Language, code?: string, message?: string) {
  if (lang === "zh") {
    if (code === "missing_scope") return "请在 ChatGPT 授权页允许使用订阅额度（chatgpt.tokens.use.direct）后重试。";
    if (code === "state_mismatch") return "登录回调验证失败，请重试。";
    if (code === "timeout") return "登录等待超时，请重试。";
    if (code === "cancelled") return "已取消 ChatGPT 登录。";
    if (code === "storage") return "当前设备不支持系统加密凭证存储，无法安全保存登录状态。";
    if (code === "unsupported") return "网页版暂未开放 ChatGPT 订阅直连；请使用 NavoPath 桌面端，或在下方配置 API Key / ChatGPT MCP。";
  }
  return message || (lang === "zh" ? "ChatGPT 操作失败，请重试。" : "ChatGPT action failed. Please try again.");
}

export default function AiProviderSettings({ lang, onSave }: { lang: Language; onSave: (patch: Partial<Settings>) => void }) {
  const [config, setConfig] = useState<LocalAiProviderConfig>(() => readLocalAiProviderConfig());
  const [jsonText, setJsonText] = useState(() => JSON.stringify(readLocalAiProviderConfig(), null, 2));
  const [jsonError, setJsonError] = useState("");
  const [chatgptStatus, setChatgptStatus] = useState<ChatGptAuthStatus>(() => getCachedChatGptAuthStatus());
  const [chatgptBusy, setChatgptBusy] = useState(false);
  const [chatgptError, setChatgptError] = useState("");
  const [chatgptNotice, setChatgptNotice] = useState("");
  const zh = lang === "zh";

  useEffect(() => {
    const unsubscribe = subscribeChatGptAuthStatus(setChatgptStatus);
    void refreshChatGptAuthStatus();
    return unsubscribe;
  }, []);

  const save = (patch: Partial<LocalAiProviderConfig>) => {
    const next = writeLocalAiProviderConfig(patch);
    setJsonError("");
    setConfig(next);
    setJsonText(JSON.stringify(next, null, 2));
    onSave({ model: next.model, baseUrl: next.baseUrl });
  };

  const isChatGpt = config.provider === "chatgpt";
  const modelOptions = useMemo(() => {
    if (!isChatGpt) return AI_PROVIDER_MODELS[config.provider];
    const merged = new Map<string, { id: string; zh: string; en: string }>();
    for (const item of chatgptStatus.models || []) {
      merged.set(item.id, { id: item.id, zh: item.label || item.id, en: item.label || item.id });
    }
    for (const item of AI_PROVIDER_MODELS.chatgpt) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    return Array.from(merged.values());
  }, [isChatGpt, config.provider, chatgptStatus.models]);

  const providerLabels: Record<LocalAiProviderConfig["provider"], string> = {
    deepseek: zh ? "DeepSeek 官方" : "DeepSeek official",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    chatgpt: zh ? "ChatGPT 账号登录（Plus / Pro）" : "ChatGPT account (Plus / Pro)",
    anthropic: "Anthropic",
    zhipu: "GLM",
    qwen: zh ? "通义千问" : "Qwen",
    "openai-compatible": zh ? "其他 OpenAI 兼容服务" : "Other OpenAI-compatible",
  };

  const handleChatGptSignIn = async () => {
    setChatgptBusy(true);
    setChatgptError("");
    setChatgptNotice("");
    const result = await signInWithChatGpt();
    setChatgptBusy(false);
    if (!result.ok) {
      if (result.code !== "cancelled") setChatgptError(localizedChatGptError(lang, result.code, result.message));
      else setChatgptNotice(localizedChatGptError(lang, result.code, result.message));
      return;
    }
    const availableModels = result.status.models || [];
    if (availableModels.length > 0 && !availableModels.some((m) => m.id === config.model)) {
      save({ model: availableModels[0].id });
    } else {
      onSave({ model: config.model, baseUrl: "https://api.openai.com/v1" });
    }
    setChatgptNotice(zh ? "已连接 ChatGPT 账号。" : "Connected to ChatGPT.");
  };

  const handleChatGptCancel = async () => {
    await cancelChatGptSignIn();
    setChatgptBusy(false);
  };

  const handleChatGptSignOut = async () => {
    setChatgptBusy(true);
    setChatgptError("");
    setChatgptNotice("");
    await signOutChatGpt();
    setChatgptBusy(false);
    setChatgptNotice(zh ? "已退出 ChatGPT 登录。" : "Signed out of ChatGPT.");
    onSave({ model: config.model, baseUrl: config.baseUrl });
  };

  const handleRefreshModels = async () => {
    setChatgptBusy(true);
    setChatgptError("");
    setChatgptNotice("");
    const result = await refreshChatGptModels();
    setChatgptBusy(false);
    if (!result.ok) {
      setChatgptError(localizedChatGptError(lang, result.code, result.message));
      return;
    }
    setChatgptNotice(zh ? `已刷新 ${result.models.length} 个可用模型。` : `Loaded ${result.models.length} available models.`);
  };

  const accountLabel = chatgptStatus.email || chatgptStatus.name || (zh ? "已连接 ChatGPT" : "ChatGPT connected");
  const planBadge = chatgptStatus.planType ? chatgptStatus.planType.toUpperCase() : "";

  return (
    <div className="df-ai-provider-settings">
      <div className="df-ai-provider-grid">
        <label>
          <span>{zh ? "提供商" : "Provider"}</span>
          <SettingSelect
            ariaLabel={zh ? "提供商" : "Provider"}
            value={config.provider}
            onChange={(provider) => {
              setChatgptError("");
              setChatgptNotice("");
              save(aiProviderPreset(provider as LocalAiProviderConfig["provider"]));
            }}
            options={Object.entries(providerLabels).map(([value, label]) => ({ value, label }))}
          />
        </label>
        {!isChatGpt && (
          <>
            <label>
              <span>{zh ? "API Key" : "API key"}</span>
              <Input
                type="password"
                value={config.apiKey}
                placeholder="sk-..."
                autoComplete="off"
                onChange={(event) => save({ apiKey: event.target.value })}
              />
            </label>
            <label>
              <span>{zh ? "API 地址" : "Base URL"}</span>
              <Input
                value={config.baseUrl}
                placeholder="https://provider.example/v1"
                inputMode="url"
                onChange={(event) => save({ baseUrl: event.target.value })}
              />
            </label>
          </>
        )}
        <label>
          <span>{zh ? "模型列表" : "Model list"}</span>
          <SettingSelect
            ariaLabel={zh ? "模型列表" : "Model list"}
            value={modelOptions.some((option) => option.id === config.model) ? config.model : "__custom__"}
            onChange={(model) => {
              if (model !== "__custom__") save({ model });
            }}
            options={[
              { value: "__custom__", label: zh ? "自定义模型 ID" : "Custom model ID" },
              ...modelOptions.map((option) => ({ value: option.id, label: zh ? option.zh : option.en })),
            ]}
          />
        </label>
        <label>
          <span>{zh ? "模型 ID" : "Model ID"}</span>
          <Input
            value={config.model}
            placeholder={zh ? "输入供应商模型 ID" : "Enter the provider model ID"}
            onChange={(event) => save({ model: event.target.value })}
          />
        </label>
      </div>
      {isChatGpt && (
        <div className="df-ai-chatgpt-auth" role="region" aria-label={zh ? "ChatGPT 登录" : "ChatGPT sign-in"}>
          {!chatgptStatus.supported ? (
            <p className="df-ai-chatgpt-auth-meta">
              {zh
                ? "网页版暂未配置 ChatGPT 订阅直连。请在 NavoPath 桌面端登录 ChatGPT，或在「提供商」中选择 OpenAI 填写 API Key；也可以在「连接」页面通过 MCP 连接 ChatGPT。"
                : "ChatGPT subscription sign-in is not enabled on this web build. Sign in on NavoPath Desktop, switch to OpenAI with an API key, or connect ChatGPT via MCP under Connections."}
            </p>
          ) : chatgptStatus.connected ? (
            <>
              <div className="df-ai-chatgpt-auth-head">
                <strong>{accountLabel}</strong>
                {planBadge && <span className="df-ai-chatgpt-auth-badge">{planBadge}</span>}
              </div>
              <p className="df-ai-chatgpt-auth-meta">
                {zh
                  ? "令牌通过系统加密凭证存储在当前设备，仅用于调用 OpenAI Responses API。"
                  : "Tokens are encrypted with OS credential storage on this device and used only for OpenAI Responses API requests."}
              </p>
              <div className="df-ai-chatgpt-auth-actions">
                <Button disabled={chatgptBusy} onClick={() => void handleRefreshModels()}>{zh ? "刷新模型" : "Refresh models"}</Button>
                <Button disabled={chatgptBusy} onClick={() => void handleChatGptSignIn()}>{zh ? "重新授权" : "Reconnect"}</Button>
                <Button variant="danger" disabled={chatgptBusy} onClick={() => void handleChatGptSignOut()}>{zh ? "退出登录" : "Disconnect"}</Button>
              </div>
            </>
          ) : (
            <>
              <p className="df-ai-chatgpt-auth-meta">
                {chatgptStatus.signingIn || chatgptBusy
                  ? (zh ? "正在等待浏览器完成 ChatGPT 授权……请在打开的页面中允许使用订阅额度。" : "Waiting for ChatGPT authorization in your browser… Allow subscription usage to continue.")
                  : (zh ? "通过浏览器登录你的 ChatGPT Plus / Pro / Business 账号，无需填写 API Key，直接调用订阅额度。" : "Sign in with your ChatGPT Plus / Pro / Business account in the browser to use your subscription quota without an API key.")}
              </p>
              <div className="df-ai-chatgpt-auth-actions">
                {chatgptStatus.signingIn || chatgptBusy ? (
                  <Button onClick={() => void handleChatGptCancel()}>{zh ? "取消" : "Cancel"}</Button>
                ) : (
                  <Button variant="primary" onClick={() => void handleChatGptSignIn()}>{zh ? "使用 ChatGPT 登录" : "Sign in with ChatGPT"}</Button>
                )}
              </div>
            </>
          )}
          <SettingNotice error={chatgptError} status={chatgptNotice} />
        </div>
      )}
      <small>
        {isChatGpt
          ? (chatgptStatus.connected
            ? (zh ? "使用你的 ChatGPT 订阅额度（可在 ChatGPT 设置 → 用量中管理限额）。" : "Uses your ChatGPT subscription quota. Manage limits in ChatGPT Settings → Usage.")
            : (zh ? "登录凭证仅加密保存在本机，不会同步到云端。" : "Credentials stay encrypted on this device and never sync to the cloud."))
          : config.apiKey
            ? zh
              ? "Key 仅保存在本机浏览器/桌面应用中。"
              : "The key is stored only on this device."
            : zh
              ? "使用自选服务时需填写 API Key。"
              : "Enter a key to use your own provider."}
      </small>
      <SettingDisclosure title={zh ? "高级配置" : "Advanced configuration"}>
        <div className="df-ai-provider-advanced">
          <label>
            <span>JSON</span>
            <textarea
              value={jsonText}
              spellCheck={false}
              onChange={(event) => setJsonText(event.target.value)}
              aria-invalid={Boolean(jsonError)}
              onBlur={() => {
                try {
                  const draft: unknown = JSON.parse(jsonText);
                  if (!draft || typeof draft !== "object" || Array.isArray(draft) || Object.values(draft).some((value) => typeof value !== "string"))
                    throw new Error();
                  save(draft);
                } catch {
                  setJsonError(
                    zh
                      ? "配置未保存。请检查 JSON 格式，字段值应为字符串。"
                      : "Configuration not saved. Check the JSON syntax and use string values.",
                  );
                }
              }}
            />
          </label>
          <SettingNotice error={jsonError} />
          <Button
            onClick={() => {
              setJsonError("");
              setChatgptError("");
              setChatgptNotice("");
              if (chatgptStatus.connected) void signOutChatGpt();
              clearLocalAiProviderConfig();
              const next = readLocalAiProviderConfig();
              setConfig(next);
              setJsonText(JSON.stringify(next, null, 2));
              onSave({ model: next.model, baseUrl: next.baseUrl });
            }}
          >
            {zh ? "清除本机 Key" : "Clear local key"}
          </Button>
        </div>
      </SettingDisclosure>
    </div>
  );
}
