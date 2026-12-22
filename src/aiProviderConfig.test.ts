import { beforeEach, describe, expect, it, vi } from "vitest";
import { selectAiAccount, useManagedAi, savedService, aiProviderPreset, readLocalAiProviderConfig, writeLocalAiProviderConfig } from "./aiProviderConfig";

describe("local AI provider configuration", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
  });

  it.each(["siliconflow", "openai-compatible"] as const)(
    "keeps %s selected when individual fields are edited",
    (provider) => {
      writeLocalAiProviderConfig({
        provider,
        apiKey: "initial-key",
        baseUrl: "https://provider.test/v1",
        model: "initial-model",
      });

      writeLocalAiProviderConfig({ apiKey: "updated-key" });
      writeLocalAiProviderConfig({ model: "updated-model" });

      expect(readLocalAiProviderConfig()).toEqual({
        provider,
        apiKey: "updated-key",
        baseUrl: "https://provider.test/v1",
        model: "updated-model",
      });
    },
  );

  it("uses the SiliconFlow endpoint and model identifier together", () => {
    expect(aiProviderPreset("siliconflow")).toEqual({
      provider: "siliconflow",
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "deepseek-ai/DeepSeek-V4-Flash",
    });
  });

  it.each([
    ["openai", "https://api.openai.com/v1", "gpt-5.6-sol"],
    ["chatgpt", "https://api.openai.com/v1", "gpt-5.4"],
    ["anthropic", "https://api.anthropic.com/v1", "claude-opus-4-8"],
    ["zhipu", "https://open.bigmodel.cn/api/paas/v4", "glm-5.2"],
    ["qwen", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen3.8-max"],
  ] as const)("provides the current %s preset", (provider, baseUrl, model) => {
    expect(aiProviderPreset(provider)).toEqual({ provider, baseUrl, model });
  });

  it("never stores an API key in localStorage when provider is chatgpt", () => {
    writeLocalAiProviderConfig({
      provider: "chatgpt",
      apiKey: "should-not-persist",
      baseUrl: "https://evil.example/v1",
      model: "gpt-5.4-mini",
    });

    expect(readLocalAiProviderConfig()).toEqual({
      provider: "chatgpt",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-5.4-mini",
    });
  });

  it("migrates the provider state saved by the earlier SiliconFlow settings bug", () => {
    localStorage.setItem("navopath.ai-provider-config.v1", JSON.stringify({
      provider: "deepseek",
      apiKey: "existing-key",
      baseUrl: "https://api.siliconflow.cn/v1",
      model: "deepseek-v4-flash",
    }));

    expect(readLocalAiProviderConfig()).toMatchObject({
      provider: "siliconflow",
      model: "deepseek-ai/DeepSeek-V4-Flash",
    });
  });

  it("keeps model choices per account and restores API settings after using managed AI", () => {
    vi.stubGlobal("window", new EventTarget());
    try {
      selectAiAccount("one");
      writeLocalAiProviderConfig({ ...aiProviderPreset("openai"), apiKey: "example", model: "custom-a" });
      selectAiAccount("two");
      expect(readLocalAiProviderConfig().apiKey).toBe("");
      writeLocalAiProviderConfig({ ...aiProviderPreset("chatgpt"), model: "custom-b" });
      selectAiAccount("one");
      expect(readLocalAiProviderConfig().model).toBe("custom-a");
      useManagedAi();
      expect(readLocalAiProviderConfig().apiKey).toBe("");
      expect(savedService("api")?.model).toBe("custom-a");
      expect(savedService("chatgpt")).toBeNull();
    } finally {
      selectAiAccount("");
      vi.unstubAllGlobals();
    }
  });
});
