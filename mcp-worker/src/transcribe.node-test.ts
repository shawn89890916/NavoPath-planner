import test from "node:test";
import assert from "node:assert/strict";
import { handleTranscribeRequest, signServiceSttProof, type TranscribeEnv } from "./transcribe.ts";

const sampleB64 = btoa("RIFF\x24\x00\x00\x00WAVEfmt ");

function makeEnv(overrides: Partial<TranscribeEnv> = {}): TranscribeEnv {
  return {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SERVICE_ROLE_KEY: "service_secret_123456",
    AI: {
      run: async () => ({ text: "明天下午三点开会" }),
    } as unknown as Ai,
    ...overrides,
  };
}

test("handleTranscribeRequest rejects unauthenticated requests with 401", async () => {
  const res = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ audioBase64: sampleB64, language: "zh" }),
    }),
    makeEnv(),
  );
  assert.equal(res.status, 401);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("handleTranscribeRequest authenticates HMAC service proof and runs Whisper Large v3 Turbo", async () => {
  const nowMs = 1_700_000_000_000;
  let capturedModel = "";
  let capturedInput: Record<string, unknown> = {};
  const env = makeEnv({
    AI: {
      run: async (model: string, input: Record<string, unknown>) => {
        capturedModel = model;
        capturedInput = input;
        return { text: "  今天晚上八点复习高数  " };
      },
    } as unknown as Ai,
  });
  const proof = await signServiceSttProof(env.SUPABASE_SERVICE_ROLE_KEY!, nowMs);
  const res = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-navopath-stt-ts": proof.ts,
        "x-navopath-stt-sig": proof.sig,
      },
      body: JSON.stringify({
        audioBase64: `data:audio/wav;base64,${sampleB64}`,
        language: "zh",
        prompt: "NavoPath 语音指令：排程、时间轴",
      }),
    }),
    env,
    { nowMs },
  );
  assert.equal(res.status, 200);
  const data = await res.json() as { ok: boolean; text: string; model: string };
  assert.equal(data.ok, true);
  assert.equal(data.text, "今天晚上八点复习高数");
  assert.equal(data.model, "@cf/openai/whisper-large-v3-turbo");
  assert.equal(capturedModel, "@cf/openai/whisper-large-v3-turbo");
  assert.equal(capturedInput.audio, sampleB64);
  assert.equal(capturedInput.language, "zh");
  assert.equal(capturedInput.vad_filter, true);
  assert.equal(capturedInput.condition_on_previous_text, false);
  assert.equal(capturedInput.initial_prompt, "NavoPath 语音指令：排程、时间轴");
});

test("handleTranscribeRequest rejects stale or tampered HMAC proofs", async () => {
  const nowMs = 1_700_000_000_000;
  const env = makeEnv();
  const stale = await signServiceSttProof(env.SUPABASE_SERVICE_ROLE_KEY!, nowMs - 400_000);
  const staleRes = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-navopath-stt-ts": stale.ts,
        "x-navopath-stt-sig": stale.sig,
      },
      body: JSON.stringify({ audioBase64: sampleB64 }),
    }),
    env,
    { nowMs },
  );
  assert.equal(staleRes.status, 401);

  const valid = await signServiceSttProof(env.SUPABASE_SERVICE_ROLE_KEY!, nowMs);
  const badSigRes = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-navopath-stt-ts": valid.ts,
        "x-navopath-stt-sig": "0".repeat(64),
      },
      body: JSON.stringify({ audioBase64: sampleB64 }),
    }),
    env,
    { nowMs },
  );
  assert.equal(badSigRes.status, 401);
});

test("handleTranscribeRequest accepts valid Supabase user JWT fallback", async () => {
  const res = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer user_jwt_token",
      },
      body: JSON.stringify({ audioBase64: sampleB64, language: "en" }),
    }),
    makeEnv(),
    {
      fetchImpl: async (input) => {
        assert.equal(String(input), "https://example.supabase.co/auth/v1/user");
        return new Response(JSON.stringify({ id: "user-123" }), { status: 200 });
      },
      admitImpl: async () => true,
    },
  );
  assert.equal(res.status, 200);
  const data = await res.json() as { ok: boolean; text: string };
  assert.equal(data.ok, true);
  assert.equal(data.text, "明天下午三点开会");
});

test("handleTranscribeRequest rejects empty or oversized audio payloads", async () => {
  const nowMs = 1_700_000_000_000;
  const env = makeEnv();
  const proof = await signServiceSttProof(env.SUPABASE_SERVICE_ROLE_KEY!, nowMs);
  const headers = {
    "content-type": "application/json",
    "x-navopath-stt-ts": proof.ts,
    "x-navopath-stt-sig": proof.sig,
  };
  const emptyRes = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers,
      body: JSON.stringify({ audioBase64: "" }),
    }),
    env,
    { nowMs },
  );
  assert.equal(emptyRes.status, 400);

  const oversizedRes = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers,
      body: JSON.stringify({ audioBase64: "A".repeat(5_700_000) }),
    }),
    env,
    { nowMs },
  );
  assert.equal(oversizedRes.status, 413);
});

test("handleTranscribeRequest answers OPTIONS CORS preflight and attaches CORS headers on POST", async () => {
  const preflight = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "OPTIONS",
      headers: { origin: "https://app.navopath.com" },
    }),
    makeEnv(),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.match(preflight.headers.get("access-control-allow-methods") || "", /POST/);
  assert.match(preflight.headers.get("access-control-allow-headers") || "", /authorization/i);

  const sampleB64 = Buffer.from("RIFF0000WAVE").toString("base64");
  const postRes = await handleTranscribeRequest(
    new Request("https://worker.test/api/transcribe", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-jwt" },
      body: JSON.stringify({ audioBase64: sampleB64, language: "zh" }),
    }),
    makeEnv(),
    {
      fetchImpl: async () => new Response(JSON.stringify({ id: "user-cors" }), { status: 200 }),
      admitImpl: async () => true,
    },
  );
  assert.equal(postRes.status, 200);
  assert.equal(postRes.headers.get("access-control-allow-origin"), "*");
});
