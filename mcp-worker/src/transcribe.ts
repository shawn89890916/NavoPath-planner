import { admit, limited } from "./resourceMeter.ts";

export interface TranscribeEnv {
  AI?: Ai;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_KEY?: string;
  GATEWAY_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESOURCE_MONITOR?: string;
  ADMIN_ALERT_EMAILS?: string;
  SUPABASE_EGRESS_LIMIT_BYTES?: string;
  SUPABASE_DB_LIMIT_BYTES?: string;
}

const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_REQUEST_BYTES = 6_000_000;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_CLOCK_SKEW_MS = 300_000;

function constantTimeEqualHex(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  let mismatch = left.length ^ right.length;
  const maxLen = Math.max(left.length, right.length);
  for (let i = 0; i < maxLen; i += 1) {
    mismatch |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return mismatch === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signServiceSttProof(secret: string, timestampMs = Date.now()): Promise<{ ts: string; sig: string }> {
  const ts = String(Math.floor(timestampMs));
  const sig = await hmacHex(secret, `navopath-stt:${ts}`);
  return { ts, sig };
}

export async function verifyServiceSttProof(ts: string, sig: string, secret: string, nowMs = Date.now()): Promise<boolean> {
  if (!secret || !/^\d{10,16}$/.test(ts) || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  const parsedTs = Number(ts);
  if (!Number.isSafeInteger(parsedTs)) return false;
  if (Math.abs(nowMs - parsedTs) > MAX_CLOCK_SKEW_MS) return false;
  const expected = await hmacHex(secret, `navopath-stt:${ts}`);
  return constantTimeEqualHex(sig, expected);
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function cleanAudioBase64(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
}

function estimateDecodedBytes(b64: string): number {
  if (!b64) return 0;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

async function verifySupabaseUserJwt(authorization: string, env: TranscribeEnv, fetchImpl: typeof fetch): Promise<string | null> {
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
  const response = await fetchImpl(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      authorization: `Bearer ${match[1].trim()}`,
    },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null) as { id?: unknown } | null;
  return typeof payload?.id === "string" && payload.id ? payload.id : null;
}

export async function handleTranscribeRequest(
  request: Request,
  env: TranscribeEnv,
  deps: { fetchImpl?: typeof fetch; nowMs?: number; admitImpl?: typeof admit } = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "POST", "cache-control": "no-store" },
    });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ ok: false, error: "Payload too large" }, 413);
  }

  const serviceSecret = env.SUPABASE_SERVICE_ROLE_KEY || "";
  const sttTs = request.headers.get("x-navopath-stt-ts") || "";
  const sttSig = request.headers.get("x-navopath-stt-sig") || "";
  let authenticated = false;

  if (sttTs && sttSig && serviceSecret) {
    authenticated = await verifyServiceSttProof(sttTs, sttSig, serviceSecret, deps.nowMs);
  }

  if (!authenticated) {
    const authHeader = request.headers.get("authorization") || "";
    if (authHeader) {
      const userId = await verifySupabaseUserJwt(authHeader, env, deps.fetchImpl || fetch).catch(() => null);
      if (userId) {
        const allow = await (deps.admitImpl || admit)(env, userId, "mcp").catch(() => true);
        if (!allow) return limited();
        authenticated = true;
      }
    }
  }

  if (!authenticated) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
  }

  if (!env.AI) {
    return jsonResponse({ ok: false, error: "Workers AI binding is unavailable" }, 503);
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ ok: false, error: "Payload too large" }, 413);
  }

  let body: { audioBase64?: unknown; language?: unknown; prompt?: unknown };
  try {
    body = JSON.parse(rawText) as { audioBase64?: unknown; language?: unknown; prompt?: unknown };
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const cleaned = cleanAudioBase64(body?.audioBase64);
  if (!cleaned) {
    return jsonResponse({ ok: false, error: "Empty audio payload" }, 400);
  }
  if (estimateDecodedBytes(cleaned) > MAX_AUDIO_BYTES) {
    return jsonResponse({ ok: false, error: "Audio payload is too large (max 4 MB)" }, 413);
  }

  const language = body.language === "zh" || body.language === "en" ? body.language : undefined;
  const prompt = typeof body.prompt === "string" && body.prompt.trim()
    ? body.prompt.trim().slice(0, 400)
    : undefined;

  try {
    const output = await env.AI.run(WHISPER_MODEL, {
      audio: cleaned,
      task: "transcribe",
      ...(language ? { language } : {}),
      vad_filter: true,
      condition_on_previous_text: false,
      ...(prompt ? { initial_prompt: prompt } : {}),
    }) as { text?: unknown };

    const text = typeof output?.text === "string" ? output.text.trim() : "";
    return jsonResponse({ ok: true, text, model: WHISPER_MODEL });
  } catch (error) {
    console.error("Workers AI transcribe failed", {
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
    return jsonResponse({ ok: false, error: "Transcription failed" }, 502);
  }
}
