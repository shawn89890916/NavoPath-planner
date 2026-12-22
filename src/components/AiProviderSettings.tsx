import { modelDisplayName } from "../utils/aiModels";
import { useEffect, useMemo, useState } from "react";
import type { ChatGptAuthStatus, Language, Settings } from "../types";
import { Button, Input } from "./UiPrimitives";
import { SettingDisclosure, SettingSelect, SettingNotice, SettingRow, SettingActionButton } from "./SettingsControls";
import {
  AI_PROVIDER_MODELS, aiAccountScope, savedService, useManagedAi,
  aiProviderPreset,
  readLocalAiProviderConfig,
  writeLocalAiProviderConfig,
  clearLocalAiProviderConfig,
  type LocalAiProviderConfig,
} from "../aiProviderConfig";
import {
  cancelChatGptSignIn,
  formatChatGptAuthError as localizedChatGptError,
  getCachedChatGptAuthStatus,
  refreshChatGptAuthStatus,
  refreshChatGptModels,
  signInWithChatGpt,
  signOutChatGpt,
  subscribeChatGptAuthStatus,
} from "../chatgptAuth";

export default function AiProviderSettings({ lang, onSave }: { lang: Language; onSave: (patch: Partial<Settings>) => void }) {
  const [config, setConfig] = useState<LocalAiProviderConfig>(() => readLocalAiProviderConfig());
  const [editing, setEditing] = useState(false);
  const owner = aiAccountScope();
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
    const sync = () => {
      const current = readLocalAiProviderConfig();
      setConfig(current);
      setJsonText(JSON.stringify(current, null, 2));
    };
    if (typeof window !== "undefined") window.addEventListener?.("navopath:provider", sync);
    return () => {
      unsubscribe();
      if (typeof window !== "undefined") window.removeEventListener?.("navopath:provider", sync);
    };
  }, []);

  const save = (patch: Partial<LocalAiProviderConfig>) => {
    if (owner !== aiAccountScope()) return;
    let next;
    try { next = writeLocalAiProviderConfig({ ...config, ...patch }); }
    catch { setChatgptError(zh ? "未能保存，请重试" : "Could not save changes"); return; }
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
      merged.set(item.id, { id: item.id, zh: modelDisplayName(item.id, item.label), en: modelDisplayName(item.id, item.label) });
    }
    if (!merged.size) for (const item of AI_PROVIDER_MODELS.chatgpt) {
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
    if (result.status.connected) activateChat(result.status);
  };

  const activateChat = (status: ChatGptAuthStatus) => {
    const remembered = savedService("chatgpt")?.model;
    const model = status.models?.find(m => m.id === remembered)?.id || status.models?.[0]?.id || remembered;
    setEditing(false);
    save({ ...aiProviderPreset("chatgpt"), ...(model ? { model } : {}) });
  };

  const handleChatGptCancel = async () => {
    await cancelChatGptSignIn();
    setChatgptBusy(false);
  };

  const handleChatGptSignOut = async () => {
    setChatgptBusy(true);
    setChatgptError("");
    setChatgptNotice("");
    const result = await signOutChatGpt();
    if (result.ok && owner === aiAccountScope()) useManagedAi();
    setChatgptBusy(false);
    setChatgptNotice(zh ? "已退出 ChatGPT 登录。" : "Signed out of ChatGPT.");
    setConfig(readLocalAiProviderConfig());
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
    if (result.models.length && !result.models.some(m => m.id === config.model)) save({ model: result.models[0].id });
    setChatgptNotice(zh ? `已刷新 ${result.models.length} 个可用模型。` : `Loaded ${result.models.length} available models.`);
  };

  const accountLabel = chatgptStatus.email || chatgptStatus.name || (zh ? "已连接 ChatGPT" : "ChatGPT connected");
  const managed = !config.apiKey && !isChatGpt;
  const active = <span>{zh ? "✓ 使用中" : "✓ Active"}</span>;
  const busy = chatgptBusy || chatgptStatus.signingIn;
  const showApi = !isChatGpt && (editing || !!config.apiKey);
  return (
    <>
      <SettingRow title={zh ? "NavoAI 内置" : "Built-in NavoAI"} control={managed ? active :
        <SettingActionButton onClick={() => { useManagedAi(); setConfig(readLocalAiProviderConfig()); setEditing(false); }}>{zh ? "使用内置" : "Use built-in"}</SettingActionButton>} />
      <SettingRow title="ChatGPT" control={busy ?
        <SettingActionButton onClick={handleChatGptCancel}>{zh ? "取消登录" : "Cancel"}</SettingActionButton>
        : chatgptStatus.connected ? isChatGpt ? active :
        <SettingActionButton onClick={() => activateChat(chatgptStatus)}>{zh ? "使用 ChatGPT" : "Use ChatGPT"}</SettingActionButton>
        : <Button variant="primary" onClick={handleChatGptSignIn}>{zh ? "登录 ChatGPT" : "Sign in with ChatGPT"}</Button>} />
      <SettingNotice error={chatgptError} status={chatgptNotice} />
      {isChatGpt && chatgptStatus.connected && <>
        <SettingRow title={zh ? "模型" : "Model"} control={<SettingSelect ariaLabel={zh ? "模型列表" : "Model list"} value={config.model}
          options={modelOptions.map(m => ({ value: m.id, label: zh ? m.zh : m.en }))} onChange={model => save({ model })} />} />
        <SettingRow title={accountLabel} control={<>
          <SettingActionButton onClick={handleRefreshModels}>{zh ? "刷新模型" : "Refresh models"}</SettingActionButton>
          <SettingActionButton onClick={handleChatGptSignOut}>{zh ? "退出登录" : "Disconnect"}</SettingActionButton>
        </>} />
      </>}
      <SettingRow title={zh ? "自定义 API" : "Custom API"} control={config.apiKey ? active :
        <SettingActionButton onClick={() => {
          if (showApi) { setEditing(false); setConfig(readLocalAiProviderConfig()); return; }
          const api = savedService("api");
          if (api) save(api);
          else if (isChatGpt) { setConfig({ ...aiProviderPreset("deepseek"), apiKey: "" } as LocalAiProviderConfig); }
          setEditing(true);
        }}>{showApi ? (zh ? "收起" : "Collapse") : (zh ? "配置" : "Configure")}</SettingActionButton>} />
      {showApi && <SettingRow layout="stacked" anchor="api-credentials" title={zh ? "服务配置" : "Service configuration"} control={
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
              save({ ...aiProviderPreset(provider as LocalAiProviderConfig["provider"]), apiKey: "" });
            }}
            options={Object.entries(providerLabels).filter(([key]) => key !== "chatgpt").map(([value, label]) => ({ value, label }))}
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
              setEditing(false);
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
    </div>} />}
    </>
  );
}
