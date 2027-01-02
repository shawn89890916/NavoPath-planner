import test from "node:test";
import assert from "node:assert/strict";
import { transcribeAudio, TranscribeError } from "./transcribe.ts";

const sampleBase64 = btoa("RIFF\x24\x00\x00\x00WAVEfmt ");

test("transcribeAudio rejects empty or oversized payloads", async () => {
  await assert.rejects(
    () => transcribeAudio({ audioBase64: "", language: "zh" }),
    (error: unknown) => error instanceof TranscribeError && error.code === "AI_BAD_RESPONSE",
  );
  const oversized = "A".repeat(6_000_000);
  await assert.rejects(
    () => transcribeAudio({ audioBase64: oversized, language: "zh" }),
    (error: unknown) => error instanceof TranscribeError && error.code === "AI_BAD_RESPONSE" && error.status === 413,
  );
});

test("transcribeAudio returns STT_NOT_CONFIGURED when no provider key exists", async () => {
  await assert.rejects(
    () => transcribeAudio({ audioBase64: sampleBase64, mimeType: "audio/wav", language: "zh" }),
    (error: unknown) => error instanceof TranscribeError && error.code === "STT_NOT_CONFIGURED",
  );
});

test("transcribeAudio posts multipart audio to BYOK OpenAI transcription endpoint", async () => {
  let seenUrl = "";
  let seenAuth = "";
  let seenContentType = "";
  let seenBodyLength = 0;

  const result = await transcribeAudio({
    audioBase64: sampleBase64,
    mimeType: "audio/wav",
    language: "zh",
    providerConfig: { provider: "openai", apiKey: "sk-test-123" },
    fetchImpl: async (input, init) => {
      seenUrl = String(input);
      const headers = new Headers(init?.headers);
      seenAuth = headers.get("Authorization") || "";
      seenContentType = headers.get("Content-Type") || "";
      seenBodyLength = init?.body instanceof Uint8Array ? init.body.byteLength : 0;
      return new Response(JSON.stringify({ text: "记一条升学投入记录" }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.equal(result.transcript, "记一条升学投入记录");
  assert.equal(result.provider, "byok-openai");
  assert.equal(seenUrl, "https://api.openai.com/v1/audio/transcriptions");
  assert.equal(seenAuth, "Bearer sk-test-123");
  assert.match(seenContentType, /^multipart\/form-data; boundary=/);
  assert.ok(seenBodyLength > 50);
});

test("transcribeAudio supports BYOK SiliconFlow SenseVoice endpoint", async () => {
  let seenUrl = "";
  const result = await transcribeAudio({
    audioBase64: sampleBase64,
    mimeType: "audio/wav",
    language: "zh",
    providerConfig: { provider: "siliconflow", apiKey: "sf-test-123" },
    fetchImpl: async (input, init) => {
      seenUrl = String(input);
      const text = new TextDecoder().decode(init?.body as Uint8Array);
      assert.match(text, /FunAudioLLM\/SenseVoiceSmall/);
      return new Response(JSON.stringify({ text: "明天上午九点复习微积分" }), { status: 200 });
    },
  });
  assert.equal(seenUrl, "https://api.siliconflow.cn/v1/audio/transcriptions");
  assert.equal(result.transcript, "明天上午九点复习微积分");
});

test("transcribeAudio falls back to signed Cloudflare Workers AI STT endpoint", async () => {
  let seenUrl = "";
  let seenTs = "";
  let seenSig = "";
  let seenBody: Record<string, unknown> = {};
  const result = await transcribeAudio({
    audioBase64: `data:audio/wav;base64,${sampleBase64}`,
    mimeType: "audio/wav",
    language: "zh",
    serviceKey: "service_secret_123456",
    fetchImpl: async (input, init) => {
      seenUrl = String(input);
      const headers = new Headers(init?.headers);
      seenTs = headers.get("X-NavoPath-STT-Ts") || "";
      seenSig = headers.get("X-NavoPath-STT-Sig") || "";
      seenBody = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({ ok: true, text: "打开规划页" }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  assert.equal(result.provider, "cloudflare-workers-ai");
  assert.equal(result.transcript, "打开规划页");
  assert.equal(seenUrl, "https://navopath-mcp.shawn89890916.workers.dev/api/transcribe");
  assert.match(seenTs, /^\d{10,16}$/);
  assert.match(seenSig, /^[a-f0-9]{64}$/);
  assert.equal(seenBody.audioBase64, sampleBase64);
  assert.equal(seenBody.language, "zh");
  assert.match(String(seenBody.prompt || ""), /NavoPath/);
});

test("transcribeAudio forwards workspace vocabulary hints into Cloudflare STT prompt", async () => {
  let seenBody: Record<string, unknown> = {};
  await transcribeAudio({
    audioBase64: sampleBase64,
    mimeType: "audio/wav",
    language: "zh",
    vocabulary: ["Mock3分析", "TARA", "x", "Mock3分析"],
    serviceKey: "service_secret_123456",
    fetchImpl: async (_input, init) => {
      seenBody = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({ ok: true, text: "Mock3分析" }), { status: 200 });
    },
  });
  const prompt = String(seenBody.prompt || "");
  assert.match(prompt, /Mock3分析/);
  assert.match(prompt, /TARA/);
  assert.equal(prompt.indexOf("Mock3分析"), prompt.lastIndexOf("Mock3分析"));
  assert.ok(prompt.length <= 400);
});
