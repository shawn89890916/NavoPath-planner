export type GatewayMessage = { role: string; content: string };

export type AiProviderConfig = {
  name: "deepseek" | "siliconflow" | "openai" | "chatgpt" | "anthropic" | "zhipu" | "qwen" | "openai-compatible";
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsReasoning?: boolean;
};

export type GatewayErrorCode = "AI_AUTH" | "AI_RATE_LIMIT" | "AI_TIMEOUT" | "AI_PROVIDER" | "AI_NOT_CONFIGURED";

export class AiGatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly retryable: boolean;
  readonly attempts: Array<{ provider: string; code: GatewayErrorCode; status?: number; elapsedMs: number; detail?: string }>;

  constructor(
    code: GatewayErrorCode,
    message: string,
    retryable: boolean,
    attempts: Array<{ provider: string; code: GatewayErrorCode; status?: number; elapsedMs: number; detail?: string }>,
  ) {
    super(message);
    this.name = "AiGatewayError";
    this.code = code;
    this.retryable = retryable;
    this.attempts = attempts;
  }
}

function codeForStatus(status: number): GatewayErrorCode {
  if (status === 401 || status === 403) return "AI_AUTH";
  if (status === 402 || status === 429) return "AI_RATE_LIMIT";
  return "AI_PROVIDER";
}

function safeProviderDetail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const detail = value
    .replace(/\s+/g, " ")
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/(?:sk|key|token)[-_]?[A-Za-z0-9_-]{12,}/gi, "[redacted]")
    .trim()
    .slice(0, 180);
  return detail || undefined;
}

async function responseDetail(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    if (!text) return undefined;
    const payload = JSON.parse(text) as Record<string, unknown>;
    const nested = payload.error && typeof payload.error === "object" ? payload.error as Record<string, unknown> : undefined;
    return safeProviderDetail(nested?.message || payload.message || nested?.code || payload.code);
  } catch {
    return undefined;
  }
}

function shouldRetryProvider(status?: number, code?: GatewayErrorCode) {
  return code === "AI_PROVIDER" && (status === undefined || [408, 425, 500, 502, 503, 504].includes(status));
}

export function wireModel(baseUrl: string, model: string) {
  return /^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(baseUrl) && model === "deepseek-v4.1-flash"
    ? "deepseek-flash" : model;
}

function providerUrl(baseUrl: string, provider: AiProviderConfig["name"]): string {
  const normalized = baseUrl.replace(/\/$/, "");
  if (provider === "chatgpt") return /\/responses$/i.test(normalized) ? normalized : `${normalized}/responses`;
  if (provider === "anthropic") return /\/messages$/i.test(normalized) ? normalized : `${normalized}/messages`;
  return /\/chat\/completions$/i.test(normalized) ? normalized : `${normalized}/chat/completions`;
}

export function gatewayErrorMessage(code: GatewayErrorCode, detail?: string, providerName?: string): string {
  if (code === "AI_AUTH") return "API Key 或 ChatGPT 登录授权无效，或无权访问所选模型。";
  if (code === "AI_RATE_LIMIT") return "AI 服务额度不足或请求过于频繁，请稍后重试。";
  if (code === "AI_TIMEOUT") return "AI 服务响应超时，请重试。";
  if (code === "AI_NOT_CONFIGURED") return "请先配置 AI 提供商和 API Key。";
  if (providerName === "chatgpt") {
    return detail ? `ChatGPT 未返回有效结果（${detail}），请重试或切换模型。` : "ChatGPT 未返回有效结果，请重试或切换模型。";
  }
  return detail ? `AI 服务拒绝了请求（${detail}），请检查 API 地址和模型名称。` : "AI 服务拒绝了请求，请检查 API 地址和模型名称。";
}

function textFromResponsesItem(item: unknown): string {
  if (!item || typeof item !== "object") return "";
  const content = (item as Record<string, unknown>).content;
  if (!Array.isArray(content)) return "";
  const chunks: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const partRec = part as Record<string, unknown>;
    if ((partRec.type === "output_text" || partRec.type === "text") && typeof partRec.text === "string") {
      chunks.push(partRec.text);
    }
  }
  return chunks.join("");
}

function textFromResponsesPayload(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  if (typeof record.output_text === "string" && record.output_text) return record.output_text;
  if (!Array.isArray(record.output)) return "";
  return record.output.map(textFromResponsesItem).join("");
}

function extractResponsesFailureDetail(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const record = payload as Record<string, unknown>;
  const errorObj = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : undefined;
  if (errorObj) {
    const err = safeProviderDetail(errorObj.message || errorObj.code);
    if (err) return err;
  }
  if (Array.isArray(record.output)) {
    for (const item of record.output) {
      const content = item && typeof item === "object" ? (item as Record<string, unknown>).content : undefined;
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        if (!part || typeof part !== "object") continue;
        const partRec = part as Record<string, unknown>;
        if (partRec.type === "refusal" && typeof partRec.refusal === "string") {
          const ref = safeProviderDetail(partRec.refusal);
          if (ref) return ref;
        }
      }
    }
  }
  const incomplete = record.incomplete_details && typeof record.incomplete_details === "object"
    ? record.incomplete_details as Record<string, unknown>
    : undefined;
  if (typeof incomplete?.reason === "string" && incomplete.reason.trim()) {
    return safeProviderDetail(`incomplete: ${incomplete.reason}`);
  }
  if (record.status === "incomplete" || record.status === "failed") {
    return safeProviderDetail(`status: ${record.status}`);
  }
  return undefined;
}

export async function extractResponsesContent(response: Response): Promise<{ text: string; errorDetail?: string }> {
  const contentType = response.headers.get("content-type") || "";
  const raw = await response.text();
  if (!raw.trim()) return { text: "" };
  const isSse = /text\/event-stream/i.test(contentType) || /^(?:event:|data:)/m.test(raw.trimStart());
  if (!isSse) {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const text = textFromResponsesPayload(payload);
    if (!text) {
      return { text: "", errorDetail: extractResponsesFailureDetail(payload) };
    }
    return { text };
  }
  let deltaText = "";
  let doneText = "";
  let partText = "";
  let itemText = "";
  let completedText = "";
  let incompleteText = "";
  let errorDetail: string | undefined;
  const blocks = raw.replace(/\r\n/g, "\n").split(/\n\n+/);
  for (const block of blocks) {
    let eventName = "";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) continue;
    const dataRaw = dataLines.join("\n").trim();
    if (!dataRaw || dataRaw === "[DONE]") continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(dataRaw) as Record<string, unknown>;
    } catch {
      continue;
    }
    const eventType = eventName || (typeof parsed.type === "string" ? parsed.type : "");
    if (eventType === "response.output_text.delta" && typeof parsed.delta === "string") {
      deltaText += parsed.delta;
    } else if (eventType === "response.output_text.done" && typeof parsed.text === "string" && parsed.text) {
      doneText += parsed.text;
    } else if (eventType === "response.content_part.done" && parsed.part && typeof parsed.part === "object") {
      const part = parsed.part as Record<string, unknown>;
      if ((part.type === "output_text" || part.type === "text") && typeof part.text === "string" && part.text) {
        partText += part.text;
      } else if (part.type === "refusal" && typeof part.refusal === "string") {
        errorDetail = safeProviderDetail(part.refusal) || errorDetail;
      }
    } else if (eventType === "response.output_item.done" && parsed.item) {
      const candidate = textFromResponsesItem(parsed.item);
      if (candidate) itemText += candidate;
      else {
        const content = (parsed.item as Record<string, unknown>)?.content;
        if (Array.isArray(content)) {
          for (const p of content) {
            if (p && typeof p === "object" && (p as Record<string, unknown>).type === "refusal" && typeof (p as Record<string, unknown>).refusal === "string") {
              errorDetail = safeProviderDetail((p as Record<string, unknown>).refusal) || errorDetail;
            }
          }
        }
      }
    } else if (eventType === "response.completed" && parsed.response) {
      const candidate = textFromResponsesPayload(parsed.response);
      if (candidate) completedText = candidate;
      else errorDetail = extractResponsesFailureDetail(parsed.response) || errorDetail;
    } else if (eventType === "response.incomplete" && parsed.response) {
      const candidate = textFromResponsesPayload(parsed.response);
      if (candidate) incompleteText = candidate;
      else errorDetail = extractResponsesFailureDetail(parsed.response) || errorDetail;
    } else if (eventType === "response.failed" || eventType === "error") {
      const respDetail = extractResponsesFailureDetail(parsed.response);
      const topErr = parsed.error && typeof parsed.error === "object" ? parsed.error as Record<string, unknown> : undefined;
      errorDetail = respDetail || safeProviderDetail(topErr?.message || parsed.message || topErr?.code || parsed.code || "Responses stream failed");
    }
  }
  const text = deltaText || doneText || partText || itemText || completedText || incompleteText;
  return text ? { text } : { text: "", errorDetail };
}

export function reasoningParameters(provider: AiProviderConfig, reasoningMode: "instant" | "low" | "medium" | "high" | "xhigh" = "instant", maxTokens = 2_400) {
  if (!provider.supportsReasoning) return {};
  if (provider.name === "chatgpt") {
    if (reasoningMode === "instant") return {};
    const extended = /^gpt-(?:[6-9]|[1-9]\d+|5\.(?:[2-9]|\d{2,}))(?:[.-]|$)/i.test(provider.model);
    return { reasoning: { effort: reasoningMode === "xhigh" && !extended ? "high" : reasoningMode } };
  }
  if (provider.name === "anthropic") {
    if (reasoningMode === "instant" || maxTokens < 1_025) return {};
    return { thinking: { type: "enabled", budget_tokens: Math.max(1_024, Math.min(maxTokens - 1, reasoningMode === "xhigh" ? 8_192 : 4_096)) } };
  }
  if (provider.name === "deepseek") {
    if (reasoningMode === "instant") return { thinking: { type: "disabled" } };
    return { thinking: { type: "enabled" }, reasoning_effort: reasoningMode === "xhigh" ? "max" : "high" };
  }
  if (provider.name === "siliconflow") {
    if (reasoningMode === "instant") return { enable_thinking: false };
    return { enable_thinking: true, ...(reasoningMode === "xhigh" ? { reasoning_effort: "max" } : {}) };
  }
  if (provider.name === "zhipu") {
    if (reasoningMode === "instant") return { thinking: { type: "disabled" } };
    return { thinking: { type: "enabled" }, reasoning_effort: reasoningMode === "xhigh" ? "max" : "high" };
  }
  if (provider.name === "qwen") {
    return reasoningMode === "instant" ? { enable_thinking: false } : { enable_thinking: true };
  }
  if (/^gpt-/i.test(provider.model) && reasoningMode !== "instant") return { reasoning_effort: reasoningMode };
  return reasoningMode === "instant" ? {} : { reasoning_effort: reasoningMode === "xhigh" ? "max" : "high" };
}

export async function callAiGateway(params: {
  providers: AiProviderConfig[];
  messages: GatewayMessage[];
  maxTokens: number;
  reasoningMode?: "instant" | "low" | "medium" | "high" | "xhigh";
  perProviderTimeoutMs?: number;
  totalTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onAttempt?: (entry: { provider: string; ok: boolean; code?: GatewayErrorCode; status?: number; elapsedMs: number }) => void;
}): Promise<{ content: string; provider: string; model: string; attempts: number }> {
  const providers = params.providers.filter((provider) => provider.apiKey).slice(0, 2);
  if (providers.length === 0) throw new AiGatewayError("AI_NOT_CONFIGURED", "No AI provider is configured", false, []);

  const fetchImpl = params.fetchImpl || fetch;
  const perProviderTimeoutMs = params.perProviderTimeoutMs || 10_000;
  const deadline = Date.now() + (params.totalTimeoutMs || 24_000);
  const attempts: AiGatewayError["attempts"] = [];

  for (const provider of providers) {
    if (params.signal?.aborted) break;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const maxAttempts = 2;
    for (let providerAttempt = 0; providerAttempt < maxAttempts; providerAttempt += 1) {
      const remainingAttemptBudget = deadline - Date.now();
      if (remainingAttemptBudget <= 0) break;
      const startedAt = Date.now();
      const controller = new AbortController();
      const abort = () => controller.abort();
      params.signal?.addEventListener("abort", abort, { once: true });
      const timeoutId = setTimeout(() => controller.abort(), Math.min(perProviderTimeoutMs, remainingAttemptBudget));
      try {
      const isAnthropic = provider.name === "anthropic";
      const isChatGpt = provider.name === "chatgpt";
      const systemMessages = isAnthropic || isChatGpt
        ? params.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n")
        : "";
      const messages = isAnthropic || isChatGpt
        ? params.messages.filter((message) => message.role !== "system")
        : params.messages;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isAnthropic) {
        headers["x-api-key"] = provider.apiKey;
        headers["anthropic-version"] = "2023-06-01";
      } else {
        headers.Authorization = `Bearer ${provider.apiKey}`;
      }
      const effectiveMaxTokens = isChatGpt && providerAttempt > 0 ? Math.max(params.maxTokens, 8_192) : params.maxTokens;
      const body = isChatGpt
        ? {
            model: provider.model,
            ...(systemMessages ? { instructions: systemMessages } : {}),
            input: messages.map((message) => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.content })),
            max_output_tokens: effectiveMaxTokens,
            store: false,
            stream: true,
            ...reasoningParameters(provider, params.reasoningMode, effectiveMaxTokens),
          }
        : isAnthropic
          ? { model: provider.model, ...(systemMessages ? { system: systemMessages } : {}), messages, max_tokens: params.maxTokens, ...reasoningParameters(provider, params.reasoningMode, params.maxTokens) }
          : { model: wireModel(provider.baseUrl, provider.model), messages, max_tokens: params.maxTokens, stream: false, ...reasoningParameters(provider, params.reasoningMode, params.maxTokens) };
      const response = await fetchImpl(providerUrl(provider.baseUrl, provider.name), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const elapsedMs = Date.now() - startedAt;
      if (!response.ok) {
        const code = codeForStatus(response.status);
        const detail = await responseDetail(response);
        attempts.push({ provider: provider.name, code, status: response.status, elapsedMs, detail });
        params.onAttempt?.({ provider: provider.name, ok: false, code, status: response.status, elapsedMs });
        if (providerAttempt + 1 < maxAttempts && shouldRetryProvider(response.status, code) && deadline - Date.now() > 0) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          continue;
        }
        break;
      }
      let content: unknown;
      let detail: string | undefined;
      if (isChatGpt) {
        const extracted = await extractResponsesContent(response);
        content = extracted.text;
        detail = extracted.errorDetail;
      } else {
        const payload = await response.json();
        content = isAnthropic
          ? payload?.content?.filter((item: { type?: string; text?: string }) => item?.type === "text").map((item: { text?: string }) => item.text || "").join("")
          : payload?.choices?.[0]?.message?.content;
      }
      if (typeof content !== "string" || !content.trim()) {
        attempts.push({ provider: provider.name, code: "AI_PROVIDER", status: response.status, elapsedMs, ...(detail ? { detail } : {}) });
        params.onAttempt?.({ provider: provider.name, ok: false, code: "AI_PROVIDER", status: response.status, elapsedMs });
        if (isChatGpt && providerAttempt + 1 < maxAttempts && (!detail || /max_output_tokens|incomplete/i.test(detail)) && deadline - Date.now() > 0) {
          continue;
        }
        break;
      }
      params.onAttempt?.({ provider: provider.name, ok: true, status: response.status, elapsedMs });
      return { content, provider: provider.name, model: provider.model, attempts: attempts.length + 1 };
    } catch (error) {
      if (error instanceof AiGatewayError && !error.retryable) throw error;
      const elapsedMs = Date.now() - startedAt;
      const code: GatewayErrorCode = error instanceof DOMException && error.name === "AbortError" ? "AI_TIMEOUT" : "AI_PROVIDER";
      attempts.push({ provider: provider.name, code, elapsedMs });
      params.onAttempt?.({ provider: provider.name, ok: false, code, elapsedMs });
      if (providerAttempt + 1 < maxAttempts && code === "AI_PROVIDER" && deadline - Date.now() > 0) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        continue;
      }
      break;
    } finally {
      clearTimeout(timeoutId);
      params.signal?.removeEventListener("abort", abort);
    }
    }
  }

  if (params.signal?.aborted) throw new AiGatewayError("AI_TIMEOUT", "AI run deadline exceeded", true, attempts);
  const last = attempts[attempts.length - 1];
  const retryable = attempts.some((attempt) => attempt.code === "AI_TIMEOUT" || attempt.code === "AI_PROVIDER" || (attempt.code === "AI_RATE_LIMIT" && attempt.status !== 402));
  throw new AiGatewayError(last?.code || "AI_PROVIDER", "All configured AI providers failed", retryable, attempts);
}
