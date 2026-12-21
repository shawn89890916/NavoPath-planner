import { readLocalAiProviderConfig } from "../aiProviderConfig";
import { Suspense, lazy, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { SettingActionButton, SettingDisclosure, SettingRow, SettingSection, SettingSelect, SettingToggle } from "../components/SettingsControls";
import { Button, Input } from "../components/UiPrimitives";
import { t } from "../i18n";
import { type SettingsTarget } from "../settingsNavigation";
import type { UtilityPanelProps } from "../SettingsPanel";
import type { AiMemory, PlannerData, Settings } from "../types";
import { reasoningModesForModel } from "../utils/aiModels";
import { uid } from "../utils/ids";
import { workspaceNow } from "../workspaceEnvironment";
const AiProviderSettings = lazy(() => import("../components/AiProviderSettings"));
const ProactiveAssistantSettings = lazy(() =>
  import("../components/ProactiveAssistantSettings").then((module) => ({ default: module.ProactiveAssistantSettings })),
);

export default function AiSettings({
  lang,
  settings,
  data,
  cloudReady,
  onSave,
  onSaveData,
  onSaveOperation,
  onClearChatHistory,
  navigateSettings,
  setError,
}: Pick<UtilityPanelProps, "lang" | "settings" | "data" | "cloudReady" | "onSave" | "onSaveData" | "onSaveOperation" | "onClearChatHistory"> & {
  navigateSettings: (target: SettingsTarget) => void;
  setError: (message: string) => void;
}) {
  const [providerConfig, setProviderConfig] = useState(() => readLocalAiProviderConfig());
  const [chatgptConnected, setChatgptConnected] = useState(false);
  useEffect(() => {
    const w = typeof window === "undefined" ? null : window;
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<{ connected?: boolean }>).detail;
      if (d) setChatgptConnected(Boolean(d.connected));
    };
    w?.addEventListener?.("navopath:chatgpt-auth-changed", onChanged);
    let active = true;
    if (providerConfig.provider === "chatgpt") {
      void import("../chatgptAuth").then((m) => m.refreshChatGptAuthStatus()).then((s) => {
        if (active) setChatgptConnected(s.connected);
      });
    }
    return () => {
      active = false;
      w?.removeEventListener?.("navopath:chatgpt-auth-changed", onChanged);
    };
  }, [providerConfig.provider]);
  const hasLocalApiKey = Boolean(providerConfig.apiKey);
  const usingChatGpt = providerConfig.provider === "chatgpt" && chatgptConnected;
  const visibleMemories = (data.aiMemories || [])
    .filter((memory) => !memory.archived)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  const saveMemory = (memoryId: string, patch: Partial<AiMemory>) => {
    const now = workspaceNow().toISOString();
    const next: PlannerData = {
      ...data,
      aiMemories: (data.aiMemories || []).map((memory) => (memory.id === memoryId ? { ...memory, ...patch, updatedAt: now } : memory)),
    };
    const memory = (data.aiMemories || []).find((item) => item.id === memoryId);
    if (onSaveOperation) void onSaveOperation(next, "edit", { title: (patch.content ?? memory?.content ?? "").slice(0, 40) });
    else void onSaveData(next);
  };
  const addManualMemory = () => {
    const now = workspaceNow().toISOString();
    const content = lang === "zh" ? "新的 AI 记忆" : "New AI memory";
    const next: PlannerData = {
      ...data,
      aiMemories: [
        ...(data.aiMemories || []),
        {
          id: uid("memory"),
          content,
          tags: ["manual"],
          source: "manual",
          createdAt: now,
          updatedAt: now,
          pinned: false,
          archived: false,
        },
      ],
    };
    if (onSaveOperation) void onSaveOperation(next, "create", { title: content });
    else void onSaveData(next);
  };

  const requestProactiveLocation = () => {
    setError("");
    if (!navigator.geolocation) {
      setError(lang === "zh" ? "此设备不支持定位服务。" : "Location is not supported on this device.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        onSave({
          proactiveAssistantLocation: {
            latitude: Math.round(position.coords.latitude * 10_000) / 10_000,
            longitude: Math.round(position.coords.longitude * 10_000) / 10_000,
            capturedAt: workspaceNow().toISOString(),
          },
        }),
      () =>
        setError(
          lang === "zh" ? "未获得定位权限；晨间简报会跳过天气建议。" : "Location permission was not granted; morning briefs will skip weather.",
        ),
      { enableHighAccuracy: false, maximumAge: 24 * 60 * 60_000, timeout: 10_000 },
    );
  };
  return (
    <>
      <SettingSection variant="grouped" title={lang === "zh" ? "智能辅助" : "Smart assistance"}>
        <SettingRow anchor="show-navo-ai" title={lang === "zh" ? "显示 Navo AI 入口" : "Show Navo AI shortcut"}
          control={<SettingToggle checked={!settings.hideAi} ariaLabel={lang === "zh" ? "显示 Navo AI 入口" : "Show Navo AI shortcut"}
            onChange={(show) => onSave({ hideAi: !show })} />}
        />
        <SettingRow
          anchor="ai-estimate"
          title={lang === "zh" ? "自动估算任务用时" : "Estimate task duration"}
          description={lang === "zh" ? "影响之后新增的任务；已有任务不变。" : "Applies to new tasks; existing tasks stay unchanged."}
          control={
            <SettingToggle
              checked={settings.autoEstimateTaskDuration !== false}
              ariaLabel={lang === "zh" ? "自动估算任务用时" : "Estimate task duration"}
              onChange={(next) => onSave({ autoEstimateTaskDuration: next })}
            />
          }
        />
        <SettingRow
          anchor="ai-project"
          title={lang === "zh" ? "自动归入项目" : "Auto-assign project"}
          description={
            lang === "zh" ? "新增任务时，仅在判断置信度较高时归入已有项目。" : "Assign new tasks to an existing project only at high confidence."
          }
          control={
            <SettingToggle
              checked={settings.autoAssignTaskProject !== false}
              ariaLabel={lang === "zh" ? "自动归入项目" : "Auto-assign project"}
              onChange={(next) => onSave({ autoAssignTaskProject: next })}
            />
          }
        />
        <SettingRow
          anchor="ai-memory"
          title={t(lang, "settings.allowAiContext")}
          control={
            <SettingToggle
              checked={Boolean(settings.aiMemoryEnabled)}
              ariaLabel={t(lang, "settings.allowAiContext")}
              onChange={(next) => onSave({ aiMemoryEnabled: next })}
            />
          }
        />
        <SettingRow
          anchor="ai-adaptive-personalization"
          title={lang === "zh" ? "个性化推荐与后台总结" : "Adaptive suggestions & background summary"}
          description={
            lang === "zh"
              ? "在后台自动总结你的任务、习惯与使用偏好，自适应调整 AI 欢迎语、候选问题与插件推荐。"
              : "Automatically summarizes your tasks, habits, and preferences in the background to tailor AI welcome copy, suggestions, and plugin tips."
          }
          control={
            <SettingToggle
              checked={settings.aiAdaptivePersonalization !== false}
              ariaLabel={lang === "zh" ? "个性化推荐与后台总结" : "Adaptive suggestions & background summary"}
              onChange={(next) => onSave({ aiAdaptivePersonalization: next })}
            />
          }
        />
      </SettingSection>
      <SettingSection title={lang === "zh" ? "进阶" : "Advanced"}>
          <SettingRow
            layout="stacked"
            anchor="ai-provider"
            title={lang === "zh" ? "AI 提供商与密钥" : "AI provider and key"}
            description={
              usingChatGpt
                ? lang === "zh" ? "当前使用 ChatGPT 账号订阅额度（不消耗托管次数）" : "Using your ChatGPT subscription. Managed quota is unaffected."
                : hasLocalApiKey
                  ? lang === "zh" ? "当前使用自定义 API Key（不消耗托管次数）" : "Using your API key. Managed quota is unaffected."
                  : lang === "zh" ? "当前使用 NavoPath 托管模型（DeepSeek V4.1 Flash，每周 35 次对话，其他辅助功能无限）" : "NavoPath hosts DeepSeek V4.1 Flash with 35 weekly chats and unlimited assistance."
            }
            control={
              <Suspense fallback={null}>
                <AiProviderSettings lang={lang} onSave={(patch) => {
                  setProviderConfig(readLocalAiProviderConfig());
                  onSave(patch);
                }} />
              </Suspense>
            }
          />
          <SettingRow
            anchor="ai-reasoning"
            title={lang === "zh" ? "思考模式" : "Reasoning mode"}
            control={
              <SettingSelect
                value={settings.reasoningMode || "instant"}
                ariaLabel={lang === "zh" ? "思考模式" : "Reasoning mode"}
                onChange={(value) => onSave({ reasoningMode: value as Settings["reasoningMode"] })}
                options={[
                  { value: "instant", label: lang === "zh" ? "即时" : "Instant" },
                  ...reasoningModesForModel(settings.model)
                    .filter((mode) => mode === "high" || mode === "xhigh")
                    .map((mode) => ({ value: mode, label: mode === "xhigh" ? "Xhigh" : "High" })),
                ]}
              />
            }
          />

        <SettingDisclosure title={lang === "zh" ? "简报与主动助理" : "Briefs and proactive assistant"}>
          <SettingRow
            anchor="ai-briefs"
            title={lang === "zh" ? "每日开工与收工简报" : "Daily start and end briefs"}
            description={
              cloudReady
                ? lang === "zh"
                  ? "由云端按工作时间调度；应用关闭时邮件仍可送达，打开应用后收工复盘会追加到固定的每日复盘对话。简报只读。"
                  : "Scheduled in the cloud using your work hours; morning email can arrive while the app is closed, and the end-of-day review is appended to the fixed Daily review conversation when you open the app. Briefs are read-only."
                : lang === "zh"
                  ? "登录云端账号后可启用。"
                  : "Sign in to a cloud account to enable briefs."
            }
            control={
              <SettingToggle
                checked={Boolean(settings.aiBriefsEnabled)}
                disabled={!cloudReady}
                ariaLabel={lang === "zh" ? "每日 AI 简报" : "Daily AI briefs"}
                onChange={(next) => onSave({ aiBriefsEnabled: next })}
              />
            }
          />
          <SettingRow
            title={lang === "zh" ? "简报工作时段" : "Brief work hours"}
            description={lang === "zh" ? "与智能排程共用工作时段。" : "Uses the same working hours as smart scheduling."}
            control={
              <SettingActionButton onClick={() => navigateSettings({ category: "workflow", anchor: "schedule-start" })}>
                {lang === "zh" ? "调整" : "Edit"}
              </SettingActionButton>
            }
          />
          <Suspense fallback={null}>
            <ProactiveAssistantSettings
              settings={settings}
              data={data}
              lang={lang}
              cloudReady={Boolean(cloudReady)}
              onSave={onSave}
              onSaveData={onSaveData}
              onRequestLocation={requestProactiveLocation}
            />
          </Suspense>
        </SettingDisclosure>

        <SettingDisclosure title={lang === "zh" ? "AI 数据与记忆管理" : "AI data and memory management"}>
          <SettingRow
            anchor="ai-reset"
            title={lang === "zh" ? "AI 数据操作" : "AI data actions"}
            description={
              lang === "zh"
                ? "重置个性化不会删除任务；清空对话只移除对话历史。"
                : "Resetting personalization keeps tasks; clearing conversations removes chat history only."
            }
            control={
              <>
                <SettingActionButton
                  onClick={() => {
                    const now = workspaceNow().toISOString();
                    onSaveData({
                      ...data,
                      aiProfile: {
                        version: 1,
                        updatedAt: now,
                        historySince: now,
                        durationByProject: {},
                        projectTokenWeights: {},
                        preferredStartHourByProject: {},
                        feedback: { durationCorrections: 0, projectCorrections: 0, assignmentUndos: 0, scheduleAccepts: 0, scheduleRejects: 0 },
                      },
                    });
                  }}
                >
                  {lang === "zh" ? "重置个性化" : "Reset personalization"}
                </SettingActionButton>
                <SettingActionButton disabled={(data.chat || []).length === 0} onClick={onClearChatHistory}>
                  {lang === "zh" ? "清空对话" : "Clear conversations"}
                </SettingActionButton>
              </>
            }
          />
          {Boolean(settings.aiMemoryEnabled) && (
            <section className="df-ai-memory-settings" data-settings-anchor="ai-memory-list" tabIndex={-1}>
              <div className="df-ai-memory-settings-head">
                <div>
                  <strong>{lang === "zh" ? "AI 记忆" : "AI memory"}</strong>
                  <small>{lang === "zh" ? `${visibleMemories.length} 条会参与上下文` : `${visibleMemories.length} available to context`}</small>
                </div>
                <Button onClick={addManualMemory}>{lang === "zh" ? "新增" : "Add"}</Button>
              </div>
              <div className="df-ai-memory-list">
                {visibleMemories.length === 0 && (
                  <EmptyState compact title={lang === "zh" ? "还没有保存的记忆" : "No saved memories yet"}>
                    <Button onClick={addManualMemory}>{lang === "zh" ? "新增记忆" : "Add memory"}</Button>
                  </EmptyState>
                )}
                {visibleMemories.map((memory) => (
                  <article key={memory.id} className={`df-ai-memory-item ${memory.pinned ? "pinned" : ""}`}>
                    <textarea value={memory.content} onChange={(event) => saveMemory(memory.id, { content: event.target.value })} />
                    <Input
                      value={(memory.tags || []).join(", ")}
                      onChange={(event) =>
                        saveMemory(memory.id, {
                          tags: event.target.value
                            .split(",")
                            .map((tag) => tag.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="tags"
                    />
                    {memory.sourceMessages && memory.sourceMessages.length > 0 && (
                      <small>
                        {lang === "zh" ? `保存自 ${memory.sourceMessages.length} 条对话原文` : `Saved from ${memory.sourceMessages.length} messages`}
                      </small>
                    )}
                    <div className="df-ai-memory-actions">
                      <span>{memory.source || "auto"}</span>
                      <Button onClick={() => saveMemory(memory.id, { pinned: !memory.pinned })}>
                        {memory.pinned ? (lang === "zh" ? "取消置顶" : "Unpin") : lang === "zh" ? "置顶" : "Pin"}
                      </Button>
                      <Button variant="danger" onClick={() => saveMemory(memory.id, { archived: true })}>
                        {lang === "zh" ? "删除" : "Delete"}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </SettingDisclosure>
      </SettingSection>
    </>
  );
}
