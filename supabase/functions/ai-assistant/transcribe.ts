import { createPinnedAiFetch, validateAiProviderBaseUrl } from "./network.ts";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

export class TranscribeError extends Error {
  readonly code: "STT_NOT_CONFIGURED" | "AI_PROVIDER" | "AI_BAD_RESPONSE";
  readonly status: number;

  constructor(code: "STT_NOT_CONFIGURED" | "AI_PROVIDER" | "AI_BAD_RESPONSE", message: string, status = 503) {
    super(message);
    this.name = "TranscribeError";
    this.code = code;
    this.status = status;
  }
}

export type TranscribeParams = {
  audioBase64: string;
  mimeType?: string;
  language?: "zh" | "en";
  vocabulary?: string[];
  providerConfig?: { provider?: string; apiKey?: string; baseUrl?: string; model?: string };
  userAuthorization?: string;
  serviceKey?: string;
  cloudflareSttUrl?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
};

const DEFAULT_CLOUDFLARE_STT_URL = "https://navopath-mcp.shawn89890916.workers.dev/api/transcribe";

function navoPathSttPrompt(language?: "zh" | "en", vocabulary?: string[]): string {
  const base = language === "en"
    ? "NavoPath commands: schedule, timeline, planning view, timetable, holiday, day swap, skip class, habit check-in, focus timer, engagement, subtask, dark mode, light mode."
    : "NavoPath 语音指令：排程、时间轴、规划页、课表、调休、停课、打卡、专注计时、投入度、子任务、深色模式、浅色模式、待办任务。";
  const terms = Array.isArray(vocabulary)
    ? [...new Set(vocabulary.map((v) => String(v || "").trim().replace(/\s+/g, " ")).filter((v) => v.length >= 2 && v.length <= 24))].slice(0, 24)
    : [];
  if (!terms.length) return base;
  return `${base}${language === "en" ? " Tasks/projects: " : " 任务与项目："}${terms.join(language === "en" ? ", " : "、")}`.slice(0, 400);
}

async function signCloudflareSttProof(serviceKey: string, timestampMs = Date.now()): Promise<{ ts: string; sig: string }> {
  const ts = String(Math.floor(timestampMs));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(serviceKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBytes = await crypto.subtle.sign("HMAC", key, enc.encode(`navopath-stt:${ts}`));
  const sig = Array.from(new Uint8Array(sigBytes), (b) => b.toString(16).padStart(2, "0")).join("");
  return { ts, sig };
}

async function callCloudflareWorkersStt(params: {
  url: string;
  audioBase64: string;
  language?: "zh" | "en";
  vocabulary?: string[];
  userAuthorization?: string;
  serviceKey?: string;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<string> {
  const cleaned = params.audioBase64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (params.serviceKey) {
    const proof = await signCloudflareSttProof(params.serviceKey);
    headers["X-NavoPath-STT-Ts"] = proof.ts;
    headers["X-NavoPath-STT-Sig"] = proof.sig;
  }
  if (params.userAuthorization) {
    headers.Authorization = params.userAuthorization;
  }
  const response = await params.fetchImpl(params.url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      audioBase64: cleaned,
      language: params.language,
      prompt: navoPathSttPrompt(params.language, params.vocabulary),
    }),
    signal: params.signal,
  });
  if (!response.ok) throw new Error(`Cloudflare Workers AI STT HTTP ${response.status}`);
  const payload = await response.json() as { ok?: unknown; text?: unknown };
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) throw new Error("Cloudflare Workers AI STT returned empty text");
  return text;
}

function decodeBase64(input: string): Uint8Array {
  const cleaned = input.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  if (!cleaned) throw new TranscribeError("AI_BAD_RESPONSE", "Empty audio payload", 400);
  if (cleaned.length > Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 16) {
    throw new TranscribeError("AI_BAD_RESPONSE", "Audio payload is too large (max 4 MB)", 413);
  }
  const binary = atob(cleaned);
  if (binary.length > MAX_AUDIO_BYTES) {
    throw new TranscribeError("AI_BAD_RESPONSE", "Audio payload is too large (max 4 MB)", 413);
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("wav")) return "wav";
  if (lower.includes("webm")) return "webm";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  return "wav";
}

function buildMultipartBody(fields: Array<{ name: string; value: string }>, file: { name: string; filename: string; mimeType: string; bytes: Uint8Array }) {
  const boundary = `----NavoPathSTT${crypto.randomUUID().replace(/-/g, "")}`;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const field of fields) {
    parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"\r\n\r\n${field.value}\r\n`));
  }
  parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`));
  parts.push(file.bytes);
  parts.push(encoder.encode(`\r\n--${boundary}--\r\n`));
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.byteLength;
  }
  return { contentType: `multipart/form-data; boundary=${boundary}`, body };
}

function normalizeTranscriptionEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (/\/audio\/transcriptions$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/audio/transcriptions`;
  return `${trimmed}/v1/audio/transcriptions`;
}

async function callWhisperEndpoint(params: {
  url: string;
  apiKey: string;
  model: string;
  bytes: Uint8Array;
  mimeType: string;
  language?: "zh" | "en";
  vocabulary?: string[];
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<string> {
  const fields: Array<{ name: string; value: string }> = [{ name: "model", value: params.model }];
  if (!/sensevoice/i.test(params.model)) {
    if (params.language) fields.push({ name: "language", value: params.language });
    fields.push({
      name: "prompt",
      value: navoPathSttPrompt(params.language, params.vocabulary),
    });
  }
  const ext = extensionForMime(params.mimeType);
  const { contentType, body } = buildMultipartBody(fields, {
    name: "file",
    filename: `voice.${ext}`,
    mimeType: params.mimeType,
    bytes: params.bytes,
  });
  const response = await params.fetchImpl(params.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": contentType,
    },
    body,
    signal: params.signal,
  });
  if (!response.ok) throw new Error(`STT HTTP ${response.status}`);
  const payload = await response.json() as { text?: unknown };
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) throw new Error("STT returned empty text");
  return text;
}

async function callOpenRouterAudioFallback(params: {
  apiKey: string;
  model: string;
  audioBase64: string;
  mimeType: string;
  language?: "zh" | "en";
  vocabulary?: string[];
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<string> {
  const cleaned = params.audioBase64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  const format = extensionForMime(params.mimeType) === "mp3" ? "mp3" : "wav";
  const terms = Array.isArray(params.vocabulary)
    ? [...new Set(params.vocabulary.map((v) => String(v || "").trim().replace(/\s+/g, " ")).filter((v) => v.length >= 2 && v.length <= 24))].slice(0, 24)
    : [];
  const termsNote = terms.length ? (params.language === "en" ? ` Workspace tasks/projects: ${terms.join(", ")}.` : ` 工作区任务/项目：${terms.join("、")}。`) : "";
  const prompt = (params.language === "en"
    ? "Transcribe this NavoPath voice command verbatim with clean punctuation. Common terms: NavoPath, schedule, timeline, planning, timetable, check-in, focus timer, subtask, dark mode. Strip pure filler noises (um, uh). Output only the cleaned spoken text."
    : "请准确转写这段 NavoPath 语音指令，保留自然标点并去掉无意义语气词（嗯、呃、啊）。常见词：NavoPath、排程、时间轴、规划页、课表、调休、停课、打卡、专注计时、投入度、子任务、深色模式、浅色模式。只输出文字，不要解释。") + termsNote;
  const response = await params.fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: params.model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "input_audio", input_audio: { data: cleaned, format } },
          ],
        },
      ],
      max_tokens: 400,
    }),
    signal: params.signal,
  });
  if (!response.ok) throw new Error(`OpenRouter STT HTTP ${response.status}`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
  const text = typeof payload?.choices?.[0]?.message?.content === "string" ? payload.choices[0].message.content.trim() : "";
  if (!text) throw new Error("OpenRouter STT returned empty text");
  return text;
}

export async function transcribeAudio(params: TranscribeParams): Promise<{ transcript: string; provider: string }> {
  const mimeType = (params.mimeType || "audio/wav").split(";")[0].trim() || "audio/wav";
  const bytes = decodeBase64(params.audioBase64);
  const defaultFetch = params.fetchImpl || fetch;
  const envGet = (key: string) => (typeof Deno !== "undefined" ? Deno.env.get(key)?.trim() || "" : "");

  type Attempt = { label: string; run: () => Promise<string> };
  const attempts: Attempt[] = [];

  const sttKey = envGet("STT_API_KEY");
  if (sttKey) {
    const base = envGet("STT_BASE_URL") || "https://api.openai.com/v1";
    const model = envGet("STT_MODEL") || "gpt-4o-mini-transcribe";
    attempts.push({
      label: "managed-stt",
      run: () => callWhisperEndpoint({ url: normalizeTranscriptionEndpoint(base), apiKey: sttKey, model, bytes, mimeType, language: params.language, vocabulary: params.vocabulary, fetchImpl: defaultFetch, signal: params.signal }),
    });
  }

  const sfKey = envGet("SILICONFLOW_API_KEY");
  if (sfKey) {
    attempts.push({
      label: "siliconflow",
      run: () => callWhisperEndpoint({ url: "https://api.siliconflow.cn/v1/audio/transcriptions", apiKey: sfKey, model: envGet("SILICONFLOW_STT_MODEL") || "FunAudioLLM/SenseVoiceSmall", bytes, mimeType, language: params.language, vocabulary: params.vocabulary, fetchImpl: defaultFetch, signal: params.signal }),
    });
  }

  const openaiKey = envGet("OPENAI_API_KEY");
  if (openaiKey) {
    attempts.push({
      label: "openai",
      run: () => callWhisperEndpoint({ url: "https://api.openai.com/v1/audio/transcriptions", apiKey: openaiKey, model: envGet("OPENAI_STT_MODEL") || "gpt-4o-mini-transcribe", bytes, mimeType, language: params.language, vocabulary: params.vocabulary, fetchImpl: defaultFetch, signal: params.signal }),
    });
  }

  const byokKey = typeof params.providerConfig?.apiKey === "string" ? params.providerConfig.apiKey.trim() : "";
  const byokProvider = params.providerConfig?.provider || "";
  if (byokKey && (byokProvider === "siliconflow" || byokProvider === "openai" || byokProvider === "openai-compatible")) {
    const baseUrl = byokProvider === "siliconflow"
      ? "https://api.siliconflow.cn/v1"
      : byokProvider === "openai"
        ? "https://api.openai.com/v1"
        : (params.providerConfig?.baseUrl || "").trim();
    if (baseUrl) {
      let valid = true;
      if (byokProvider === "openai-compatible") {
        try { validateAiProviderBaseUrl(baseUrl); } catch { valid = false; }
      }
      if (valid) {
        const model = byokProvider === "siliconflow" ? "FunAudioLLM/SenseVoiceSmall" : "gpt-4o-mini-transcribe";
        const safeFetch = params.fetchImpl || (byokProvider === "openai-compatible" ? createPinnedAiFetch() : defaultFetch);
        attempts.push({
          label: `byok-${byokProvider}`,
          run: () => callWhisperEndpoint({ url: normalizeTranscriptionEndpoint(baseUrl), apiKey: byokKey, model, bytes, mimeType, language: params.language, vocabulary: params.vocabulary, fetchImpl: safeFetch, signal: params.signal }),
        });
      }
    }
  }

  const rawCfSttUrl = params.cloudflareSttUrl !== undefined
    ? params.cloudflareSttUrl.trim()
    : (envGet("CLOUDFLARE_STT_URL") || DEFAULT_CLOUDFLARE_STT_URL);
  const cfSttEnabled = Boolean(rawCfSttUrl) && !/^(?:disabled|off|false|0)$/i.test(rawCfSttUrl);
  if (cfSttEnabled && (params.serviceKey || params.userAuthorization)) {
    attempts.push({
      label: "cloudflare-workers-ai",
      run: () => callCloudflareWorkersStt({
        url: rawCfSttUrl,
        audioBase64: params.audioBase64,
        language: params.language,
        vocabulary: params.vocabulary,
        userAuthorization: params.userAuthorization,
        serviceKey: params.serviceKey,
        fetchImpl: defaultFetch,
        signal: params.signal,
      }),
    });
  }

  const openRouterKey = envGet("OPENROUTER_API_KEY");
  if (openRouterKey) {
    const orModel = envGet("STT_OPENROUTER_MODEL") || "google/gemini-2.5-flash";
    attempts.push({
      label: "openrouter-audio",
      run: () => callOpenRouterAudioFallback({ apiKey: openRouterKey, model: orModel, audioBase64: params.audioBase64, mimeType, language: params.language, vocabulary: params.vocabulary, fetchImpl: defaultFetch, signal: params.signal }),
    });
  }

  if (attempts.length === 0) {
    throw new TranscribeError("STT_NOT_CONFIGURED", params.language === "en" ? "Cloud voice transcription is not configured yet." : "云端语音转写暂未配置，可先直接输入文字。", 503);
  }

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const transcript = await attempt.run();
      return { transcript, provider: attempt.label };
    } catch (error) {
      lastError = error;
    }
  }

  throw new TranscribeError(
    "AI_PROVIDER",
    params.language === "en" ? "Voice transcription failed. Try again or type instead." : "语音转写失败，请重试或直接输入。",
    502,
  );
}
