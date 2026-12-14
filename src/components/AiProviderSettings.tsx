import { useState } from "react";
import type { Language, Settings } from "../types";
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

export default function AiProviderSettings({ lang, onSave }: { lang: Language; onSave: (patch: Partial<Settings>) => void }) {
  const [config, setConfig] = useState<LocalAiProviderConfig>(() => readLocalAiProviderConfig());
  const [jsonText, setJsonText] = useState(() => JSON.stringify(readLocalAiProviderConfig(), null, 2));
  const [jsonError, setJsonError] = useState("");
  const save = (patch: Partial<LocalAiProviderConfig>) => {
    const next = writeLocalAiProviderConfig(patch);
    setJsonError("");
    setConfig(next);
    setJsonText(JSON.stringify(next, null, 2));
    onSave({ model: next.model, baseUrl: next.baseUrl });
  };
  const modelOptions = AI_PROVIDER_MODELS[config.provider];
  const providerLabels: Record<LocalAiProviderConfig["provider"], string> = {
    deepseek: lang === "zh" ? "DeepSeek 官方" : "DeepSeek official",
    siliconflow: "SiliconFlow",
    openai: "OpenAI",
    anthropic: "Anthropic",
    zhipu: "GLM",
    qwen: lang === "zh" ? "通义千问" : "Qwen",
    "openai-compatible": lang === "zh" ? "其他 OpenAI 兼容服务" : "Other OpenAI-compatible",
  };
  return (
    <div className="df-ai-provider-settings">
      <div className="df-ai-provider-grid">
        <label>
          <span>{lang === "zh" ? "提供商" : "Provider"}</span>
          <SettingSelect
            ariaLabel={lang === "zh" ? "提供商" : "Provider"}
            value={config.provider}
            onChange={(provider) => save(aiProviderPreset(provider as LocalAiProviderConfig["provider"]))}
            options={Object.entries(providerLabels).map(([value, label]) => ({ value, label }))}
          />
        </label>
        <label>
          <span>{lang === "zh" ? "API Key" : "API key"}</span>
          <Input
            type="password"
            value={config.apiKey}
            placeholder="sk-..."
            autoComplete="off"
            onChange={(event) => save({ apiKey: event.target.value })}
          />
        </label>
        <label>
          <span>{lang === "zh" ? "API 地址" : "Base URL"}</span>
          <Input
            value={config.baseUrl}
            placeholder="https://provider.example/v1"
            inputMode="url"
            onChange={(event) => save({ baseUrl: event.target.value })}
          />
        </label>
        <label>
          <span>{lang === "zh" ? "模型列表" : "Model list"}</span>
          <SettingSelect
            ariaLabel={lang === "zh" ? "模型列表" : "Model list"}
            value={modelOptions.some((option) => option.id === config.model) ? config.model : "__custom__"}
            onChange={(model) => {
              if (model !== "__custom__") save({ model });
            }}
            options={[
              { value: "__custom__", label: lang === "zh" ? "自定义模型 ID" : "Custom model ID" },
              ...modelOptions.map((option) => ({ value: option.id, label: lang === "zh" ? option.zh : option.en })),
            ]}
          />
        </label>
        <label>
          <span>{lang === "zh" ? "模型 ID" : "Model ID"}</span>
          <Input
            value={config.model}
            placeholder={lang === "zh" ? "输入供应商模型 ID" : "Enter the provider model ID"}
            onChange={(event) => save({ model: event.target.value })}
          />
        </label>
      </div>
      <small>
        {config.apiKey
          ? lang === "zh"
            ? "Key 仅保存在本机浏览器/桌面应用中。"
            : "The key is stored only on this device."
          : lang === "zh"
            ? "使用自选服务时需填写 API Key。"
            : "Enter a key to use your own provider."}
      </small>
      <SettingDisclosure title={lang === "zh" ? "高级配置" : "Advanced configuration"}>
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
                    lang === "zh"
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
              clearLocalAiProviderConfig();
              const next = readLocalAiProviderConfig();
              setConfig(next);
              setJsonText(JSON.stringify(next, null, 2));
              onSave({ model: next.model, baseUrl: next.baseUrl });
            }}
          >
            {lang === "zh" ? "清除本机 Key" : "Clear local key"}
          </Button>
        </div>
      </SettingDisclosure>
    </div>
  );
}
