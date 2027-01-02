// Frontend wrapper for the NavoPath AI gateway.
// The optional local provider configuration is forwarded only for the current request.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { localIsoDate } from "./utils/localDate";
import { filterAiModels } from "./utils/aiModels";
import { readLocalAiProviderConfig } from "./aiProviderConfig";
import type { AgentAuditEntry, AgentRunState, Language } from "./types";

export type AiMode = "quota" | "health" | "agent" | "voice_agent" | "agent_audit" | "agent_confirm" | "agent_reject" | "agent_undo" | "chat" | "suggest_subtasks" | "parse_task" | "plan_day" | "plan_schedule" | "enrich_task" | "import_schedule" | "summarize_memory" | "transcribe" | "semantic_search";
export type AiSemanticSearchMatch = { id: string; score: number; promote: boolean; reason?: string };
export type AiStep = { label: string; status: "pending" | "running" | "done" | "error" };
export type AiChatMessage = { role: "user" | "assistant" | "system"; content: string };
export type AiMemoryPatch = { content: string; tags?: string[] };
export type AiClarification = { id: string; question: string; options: string[] };

export type AiAction =
  | { type: "create_subtasks"; taskId?: string; projectId?: string; subtasks?: { title: string; estimateMinutes?: number }[]; reason?: string }
  | { type: "create_task"; title?: string; projectId?: string; date?: string; start?: string; end?: string; durationMinutes?: number; reason?: string }
  | { type: "schedule_task"; taskId?: string; recordId?: string; date?: string; start?: string; end?: string; reason?: string }
  | { type: "create_scheduled_task"; title?: string; projectId?: string; projectName?: string; date?: string; start?: string; end?: string; durationMinutes?: number; reason?: string }
  | { type: "plan_day"; reason?: string }
  | { type: "none"; reason?: string }
  | {
      type: "import_schedule_item";
      kind?: "task" | "event";
      title?: string;
      date?: string;
      endDate?: string;
      startTime?: string;
      endTime?: string;
      durationMinutes?: number;
      category?: string;
      priority?: string;
      projectId?: string;
      projectName?: string;
      notes?: string;
      recurrence?: {
        mode?: "flexible" | "scheduled";
        frequency?: "none" | "daily" | "weekdays" | "weekends" | "weekly" | "biweekly" | "monthly" | "quarterly";
        startDate?: string;
        startTime?: string;
        durationMinutes?: number;
        endDate?: string;
        count?: number;
      };
      warning?: string;
    };

export type AiPlanBlock = { taskId?: string; title: string; start: string; end: string; durationMinutes?: number; reason?: string };
export type AiQuota = { source: "managed" | "byok"; used?: number; limit?: number; remaining?: number; resetAt?: string };
export type AiServiceError = {
  quota?: AiQuota;
  code: "AI_QUOTA_EXCEEDED" | "AI_NOT_CONFIGURED" | "STT_NOT_CONFIGURED" | "AI_AUTH" | "AI_RATE_LIMIT" | "AI_TIMEOUT" | "AI_CANCELLED" | "AI_PROVIDER" | "AI_NETWORK" | "AI_BAD_RESPONSE" | "AI_PLAN_EXPIRED";
  retryable: boolean;
  requestId?: string;
  message: string;
};

type AiAssistantPayload = {
  quota?: AiQuota;
  reply: string;
  actions: AiAction[];
  steps?: AiStep[];
  memories?: AiMemoryPatch[];
  intent?: string;
  plan?: AiPlanBlock[];
  format?: "text" | "markdown";
  enrichment?: {
    durationMinutes?: number;
    projectId?: string;
    confidence?: number;
    durationConfidence?: number;
    projectConfidence?: number;
    durationProbabilities?: Record<string, number>;
    projectProbabilities?: Record<string, number>;
    modelVersion?: string;
    provider?: "jev" | "generative";
  };
  agent?: AgentRunState;
  audits?: AgentAuditEntry[];
  clarifications?: AiClarification[];
  transcript?: string;
  searchMatches?: AiSemanticSearchMatch[];
};

export type AiAssistantResponse =
  | (AiAssistantPayload & { ok: true; error?: never })
  | (AiAssistantPayload & { ok: false; error: AiServiceError });

export type AiHealthResponse = { quota?: AiQuota; ok: boolean; status: "ready" | "degraded" | "unavailable"; version?: string; configuredProviders?: string[] };

const AI_REQUEST_TIMEOUT_MS = 25_000;
// Supabase Edge Functions return a gateway timeout at 150s. Leave time for
// authentication refresh, server cleanup, and audit persistence before that.
const AI_AGENT_REQUEST_TIMEOUT_MS = 135_000;

function failure(error: AiServiceError): AiAssistantResponse {
  return { ok: false, quota: error.quota, reply: error.message, actions: [], steps: [{ label: error.message, status: "error" }], error };
}

function unwrapNestedResponse(result: AiAssistantResponse): AiAssistantResponse {
  let reply = result.reply;
  for (let i = 0; i < 8; i += 1) {
    const trimmed = reply.trim();
    if (!trimmed.startsWith("{")) break;
    try {
      const nested = JSON.parse(trimmed) as Partial<AiAssistantPayload>;
      if (typeof nested.reply === "string" && nested.reply !== trimmed) {
        reply = nested.reply;
        continue;
      }
    } catch {
      // Plain text is already safe to render.
    }
    break;
  }
  return { ...result, reply };
}

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
}

let cachedClient: SupabaseClient | null = null;

export function aiGatewayUrl(inputUrl: string, pageUrl: string, supabaseUrl: string): string {
  const requestUrl = new URL(inputUrl);
  const page = new URL(pageUrl);
  const useSameOriginProxy = page.protocol === "https:"
    && (page.hostname === "navopath.com" || page.hostname.endsWith(".navopath-xiaoyang.pages.dev"));
  if (!useSameOriginProxy || requestUrl.origin !== new URL(supabaseUrl).origin) return requestUrl.href;
  requestUrl.protocol = page.protocol;
  requestUrl.host = page.host;
  requestUrl.pathname = `/api/supabase${requestUrl.pathname}`;
  return requestUrl.href;
}

function getClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const url = (import.meta as any).env?.VITE_SUPABASE_URL;
  const key = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const nativeFetch = globalThis.fetch.bind(globalThis);
  cachedClient = createClient(url, key, {
    global: {
      fetch: (input, init) => {
        const inputUrl = input instanceof Request ? input.url : input.toString();
        const rewritten = aiGatewayUrl(inputUrl, window.location.href, url);
        const request = input instanceof Request ? new Request(rewritten, input) : rewritten;
        return nativeFetch(request, init);
      },
    },
  });
  return cachedClient;
}

function resolveAiLang(lang?: Language, context?: unknown): Language {
  if (lang === "zh" || lang === "en") return lang;
  const ctxLang = (context as { language?: unknown } | undefined)?.language;
  if (ctxLang === "zh" || ctxLang === "en") return ctxLang;
  if (typeof navigator !== "undefined" && String(navigator.language || "").toLowerCase().startsWith("zh")) return "zh";
  return "zh";
}

function aiMsg(lang: Language, zh: string, en: string) {
  return lang === "en" ? en : zh;
}

async function readFunctionError(error: unknown, lang: Language): Promise<AiServiceError> {
  const candidate = error as { message?: string; context?: Response; payload?: any };
  let payload: any = candidate.payload || null;
  try {
    payload = payload || (candidate.context ? await candidate.context.clone().json() : null);
  } catch {
    payload = null;
  }
  if (payload?.error?.code) {
    return {
      quota: payload.quota,
      code: payload.error.code,
      retryable: Boolean(payload.error.retryable),
      requestId: payload.error.requestId,
      message: payload.error.message || aiMsg(lang, "AI 服务暂时不可用。", "AI service is temporarily unavailable."),
    };
  }
  const message = candidate.message || "";
  if (/not found|not deployed/i.test(message)) {
    return { code: "AI_NOT_CONFIGURED", retryable: false, message: aiMsg(lang, "云端 AI 服务暂未就绪。", "Cloud AI service is not ready yet.") };
  }
  const status = candidate.context?.status;
  if (status === 401 || status === 403) {
    return { code: "AI_AUTH", retryable: false, message: aiMsg(lang, "账户登录已失效，请重新登录后重试。", "Your sign-in session expired. Sign in again and retry.") };
  }
  if (status === 402 || status === 429) {
    return { code: "AI_RATE_LIMIT", retryable: status === 429, message: aiMsg(lang, "AI 服务额度不足或请求过于频繁，请稍后重试。", "AI usage limit reached or too many requests. Try again shortly.") };
  }
  if (status === 404) {
    return { code: "AI_NOT_CONFIGURED", retryable: false, message: aiMsg(lang, "云端 AI 服务暂未就绪。", "Cloud AI service is not ready yet.") };
  }
  return { code: "AI_PROVIDER", retryable: true, message: aiMsg(lang, "AI 服务暂时不可用，请稍后重试。", "AI service is temporarily unavailable. Please try again.") };
}

function localIsoTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export async function invokeAiAssistant(client: SupabaseClient, params: {
  mode: AiMode;
  message?: string;
  model?: string;
  reasoningMode?: "instant" | "low" | "medium" | "high" | "xhigh";
  context?: unknown;
  history?: AiChatMessage[];
  memories?: AiMemoryPatch[];
  conversationId?: string;
  trigger?: "manual" | "start_brief" | "end_review";
  attachmentText?: string;
  attachmentName?: string;
  audioBase64?: string;
  mimeType?: string;
  runId?: string;
  commandId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  lang?: Language;
  providerConfig?: ReturnType<typeof readLocalAiProviderConfig>;
}): Promise<AiAssistantResponse> {
  const lang = resolveAiLang(params.lang, params.context);
  const timeoutMs = params.timeoutMs || (params.mode === "agent" || params.mode === "voice_agent" ? AI_AGENT_REQUEST_TIMEOUT_MS : AI_REQUEST_TIMEOUT_MS);
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const abort = () => controller.abort();
  if (params.signal?.aborted) controller.abort();
  else params.signal?.addEventListener("abort", abort, { once: true });

  try {
    const currentDate = localIsoDate();
    const currentTime = localIsoTime();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const context = { ...((params.context as Record<string, unknown>) || {}), currentDate, currentTime, timezone };
    const cfg = params.providerConfig || readLocalAiProviderConfig();
    const invoke = (providerConfig: typeof cfg) => client.functions.invoke("ai-assistant", {
      body: { ...params, model: providerConfig.apiKey ? providerConfig.model : params.model, providerConfig, context, signal: undefined, timeoutMs: undefined },
      signal: controller.signal,
      timeout: timeoutMs,
    });
    let invocation = cfg.provider === "chatgpt"
      ? await (await import("./chatgptAuth")).invokeWithChatGptAuth(cfg, lang, invoke)
      : await invoke(cfg);
    const authStatus = (invocation.error as { context?: Response } | null)?.context?.status;
    if (cfg.provider !== "chatgpt" && authStatus === 401 && typeof client.auth?.refreshSession === "function") {
      const { error: refreshError } = await client.auth.refreshSession();
      if (!refreshError) invocation = await invoke(cfg);
    }
    const { data, error } = invocation;
    if (error) return failure(await readFunctionError(error, lang));
    if (!data) return failure({ code: "AI_BAD_RESPONSE", retryable: true, message: aiMsg(lang, "AI 返回格式异常，请重试。", "AI returned an unexpected response. Please retry.") });
    if (typeof data === "string") return { ok: true, reply: data, actions: [], steps: [{ label: aiMsg(lang, "AI 回复", "AI reply"), status: "done" }] };
    if (data.ok === false && data.error) return failure({
      quota: data.quota,
      code: data.error.code || "AI_PROVIDER",
      retryable: Boolean(data.error.retryable),
      requestId: data.error.requestId,
      message: data.error.message || aiMsg(lang, "AI 服务暂时不可用。", "AI service is temporarily unavailable."),
    });
    return unwrapNestedResponse({
      quota: data.quota,
      ok: true,
      reply: data.reply || aiMsg(lang, "完成", "Done"),
      actions: Array.isArray(data.actions) ? data.actions : [],
      steps: Array.isArray(data.steps) ? data.steps : [],
      memories: Array.isArray(data.memories) ? data.memories : [],
      intent: typeof data.intent === "string" ? data.intent : undefined,
      plan: Array.isArray(data.plan) ? data.plan : undefined,
      format: data.format === "markdown" ? "markdown" : "text",
      enrichment: data.enrichment && typeof data.enrichment === "object" ? data.enrichment : undefined,
      agent: data.agent && typeof data.agent === "object" ? data.agent as AgentRunState : undefined,
      audits: Array.isArray(data.audits) ? data.audits as AgentAuditEntry[] : undefined,
      transcript: typeof data.transcript === "string" ? data.transcript : undefined,
      searchMatches: data.searchMatches,
      clarifications: Array.isArray(data.clarifications) ? data.clarifications.slice(0, 3).flatMap((item: any, index: number) => {
        if (!item || typeof item.question !== "string") return [];
        const options = Array.isArray(item.options) ? item.options.filter((option: unknown): option is string => typeof option === "string").slice(0, 3) : [];
        return [{ id: typeof item.id === "string" ? item.id.slice(0, 80) : `clarification_${index}`, question: item.question.slice(0, 300), options }];
      }) : undefined,
    });
  } catch (error) {
    console.error("AI Assistant network error:", error);
    if (controller.signal.aborted) {
      return failure({
        code: timedOut ? "AI_TIMEOUT" : "AI_CANCELLED",
        retryable: true,
        message: timedOut ? aiMsg(lang, "AI 响应超时，请重试。", "AI request timed out. Please retry.") : aiMsg(lang, "请求已取消。", "Request cancelled."),
      });
    }
    return failure({ code: "AI_NETWORK", retryable: true, message: aiMsg(lang, "网络异常，请检查连接后重试。", "Network error. Check your connection and retry.") });
  } finally {
    window.clearTimeout(timeoutId);
    params.signal?.removeEventListener("abort", abort);
  }
}

const quotaListeners = new Set<(quota: AiQuota) => void>();
export function watchAiQuota(listener: (quota: AiQuota) => void) {
  quotaListeners.add(listener);
  return () => { quotaListeners.delete(listener); };
}
export async function fetchAiQuota(signedIn: boolean) {
  const cfg = readLocalAiProviderConfig();
  if (!signedIn || cfg.apiKey) return;
  if (cfg.provider === "chatgpt") {
    const { refreshChatGptAuthStatus } = await import("./chatgptAuth");
    if ((await refreshChatGptAuthStatus()).connected) return;
  }
  return (await requestAssistant({ mode: "quota" })).quota;
}
export async function callAiAssistant(params: Parameters<typeof invokeAiAssistant>[1]): Promise<AiAssistantResponse> {
  const result = await requestAssistant(params);
  if (params.mode === "chat" || params.mode === "agent" || params.mode === "voice_agent") {
    const quota = result.quota || (result.error?.code === "AI_QUOTA_EXCEEDED" ? { source: "managed" as const, remaining: 0 } : undefined);
    if (quota) quotaListeners.forEach(listener => listener(quota));
  }
  return result;
}

async function requestAssistant(params: Parameters<typeof invokeAiAssistant>[1]): Promise<AiAssistantResponse> {
  const sharedInvoker = window.plannerApi?.invokeEdgeFunction;
  if (sharedInvoker) {
    const adapter = {
      functions: {
        invoke: async (_name: string, options: { body: unknown; signal?: AbortSignal }) => {
          try {
            return { data: await sharedInvoker("ai-assistant", options.body, options.signal), error: null };
          } catch (error) {
            return { data: null, error };
          }
        },
      },
    } as unknown as SupabaseClient;
    return invokeAiAssistant(adapter, params);
  }
  const lang = resolveAiLang(params.lang, params.context);
  const client = getClient();
  if (!client) return failure({ code: "AI_NOT_CONFIGURED", retryable: false, message: aiMsg(lang, "云端 AI 服务暂未配置，请先连接或登录账户。", "Cloud AI is not configured yet. Connect or sign in to an account first.") });
  return invokeAiAssistant(client, params);
}

export function decideAgentRun(mode: "agent_confirm" | "agent_reject" | "agent_undo", runId: string, signal?: AbortSignal, commandId?: string) {
  return callAiAssistant({ mode, runId, signal, ...(commandId ? { commandId } : {}), timeoutMs: 30_000 });
}

export async function listAgentAuditRuns(signal?: AbortSignal): Promise<AgentAuditEntry[]> {
  const result = await callAiAssistant({ mode: "agent_audit", signal, timeoutMs: 20_000 });
  if (!result.ok) throw new Error(result.error.message);
  return result.audits || [];
}

export async function getAiHealth(): Promise<AiHealthResponse> {
  const client = getClient();
  if (!client) return { ok: false, status: "unavailable" };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const { data, error } = await client.functions.invoke("ai-assistant", { body: { mode: "health" }, signal: controller.signal, timeout: 5_000 });
    if (error || !data) return { ok: false, status: "unavailable" };
    return data as AiHealthResponse;
  } catch {
    return { ok: false, status: "unavailable" };
  } finally {
    window.clearTimeout(timer);
  }
}

export const FALLBACK_AI_MODELS = [
  "deepseek-v4.1-flash",
  "deepseek-v4-pro",
] as const;

export async function listAiModels(): Promise<string[]> {
  return filterAiModels([...FALLBACK_AI_MODELS]);
}

export { uid };
