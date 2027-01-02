import test from "node:test";
import assert from "node:assert/strict";
import { AiGatewayError, callAiGateway, gatewayErrorMessage, reasoningParameters, type AiProviderConfig } from "./gateway.ts";

const providers: AiProviderConfig[] = [
  { name: "deepseek", baseUrl: "https://primary.test/v1", apiKey: "primary", model: "deepseek-v4-flash", supportsReasoning: true },
  { name: "deepseek", baseUrl: "https://backup.test/v1", apiKey: "backup", model: "deepseek-v4-pro", supportsReasoning: true },
];

test("maps reasoning modes to each provider protocol", () => {
  const deepseek = providers[0];
  assert.deepEqual(reasoningParameters(deepseek, "instant"), { thinking: { type: "disabled" } });
  assert.deepEqual(reasoningParameters(deepseek, "high"), { thinking: { type: "enabled" }, reasoning_effort: "high" });
  assert.deepEqual(reasoningParameters(deepseek, "xhigh"), { thinking: { type: "enabled" }, reasoning_effort: "max" });
  const anthropic: AiProviderConfig = { name: "anthropic", baseUrl: "https://api.anthropic.com/v1", apiKey: "key", model: "claude-opus-4-8", supportsReasoning: true };
  assert.deepEqual(reasoningParameters(anthropic, "instant"), {});
  assert.deepEqual(reasoningParameters(anthropic, "high", 2_400), { thinking: { type: "enabled", budget_tokens: 2_399 } });
  assert.deepEqual(reasoningParameters(anthropic, "high", 600), {});
  const zhipu: AiProviderConfig = { name: "zhipu", baseUrl: "https://open.bigmodel.cn/api/paas/v4", apiKey: "key", model: "glm-5.2", supportsReasoning: true };
  assert.deepEqual(reasoningParameters(zhipu, "instant"), { thinking: { type: "disabled" } });
  assert.deepEqual(reasoningParameters(zhipu, "xhigh"), { thinking: { type: "enabled" }, reasoning_effort: "max" });
  const qwen: AiProviderConfig = { name: "qwen", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", apiKey: "key", model: "qwen3.8-max", supportsReasoning: true };
  assert.deepEqual(reasoningParameters(qwen, "instant"), { enable_thinking: false });
  assert.deepEqual(reasoningParameters(qwen, "high"), { enable_thinking: true });
});

test("uses the Anthropic messages protocol", async () => {
  let requestedUrl = "";
  let requestedHeaders: HeadersInit | undefined;
  let requestedBody: Record<string, unknown> | undefined;
  const result = await callAiGateway({
    providers: [{ name: "anthropic", baseUrl: "https://api.anthropic.com/v1", apiKey: "secret", model: "claude-opus-4-8", supportsReasoning: true }],
    messages: [{ role: "system", content: "You are concise." }, { role: "user", content: "hello" }],
    maxTokens: 1_200,
    fetchImpl: async (url, init) => {
      requestedUrl = String(url);
      requestedHeaders = init?.headers;
      requestedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({ content: [{ type: "text", text: "anthropic ok" }] });
    },
  });
  assert.equal(result.content, "anthropic ok");
  assert.equal(requestedUrl, "https://api.anthropic.com/v1/messages");
  assert.equal(new Headers(requestedHeaders).get("x-api-key"), "secret");
  assert.equal(new Headers(requestedHeaders).get("authorization"), null);
  assert.equal(requestedBody?.system, "You are concise.");
  assert.deepEqual(requestedBody?.messages, [{ role: "user", content: "hello" }]);
});

test("returns the primary provider response without a backup call", async () => {
  let calls = 0;
  const result = await callAiGateway({
    providers,
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    fetchImpl: async () => {
      calls += 1;
      return Response.json({ choices: [{ message: { content: "primary ok" } }] });
    },
  });
  assert.equal(result.provider, "deepseek");
  assert.equal(calls, 1);
});

test("accepts a full chat completions endpoint without appending it twice", async () => {
  let requestedUrl = "";
  await callAiGateway({
    providers: [{ ...providers[0], baseUrl: "https://primary.test/v1/chat/completions" }],
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    fetchImpl: async (url) => {
      requestedUrl = String(url);
      return Response.json({ choices: [{ message: { content: "ok" } }] });
    },
  });
  assert.equal(requestedUrl, "https://primary.test/v1/chat/completions");
});

test("falls back immediately after a primary 403", async () => {
  const calls: string[] = [];
  const result = await callAiGateway({
    providers,
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    fetchImpl: async (url) => {
      calls.push(String(url));
      return calls.length === 1
        ? new Response("forbidden", { status: 403 })
        : Response.json({ choices: [{ message: { content: "ok" } }] });
    },
  });
  assert.equal(result.provider, "deepseek");
  assert.equal(result.content, "ok");
  assert.equal(calls.length, 2);
});

test("retries transient provider failures once and exposes a safe upstream detail", async () => {
  let calls = 0;
  const result = await callAiGateway({
    providers: providers.slice(0, 1),
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    fetchImpl: async () => {
      calls += 1;
      return calls === 1
        ? Response.json({ error: { message: "temporary upstream failure" } }, { status: 503 })
        : Response.json({ choices: [{ message: { content: "recovered" } }] });
    },
  });
  assert.equal(result.content, "recovered");
  assert.equal(calls, 2);
});

test("preserves an actionable provider error without exposing credentials", async () => {
  await assert.rejects(
    callAiGateway({
      providers: providers.slice(0, 1),
      messages: [{ role: "user", content: "private task title" }],
      maxTokens: 100,
      fetchImpl: async () => Response.json({ error: { message: "model does not exist for sk-secret1234567890" } }, { status: 400 }),
    }),
    (error: unknown) => error instanceof AiGatewayError
      && error.code === "AI_PROVIDER"
      && error.attempts[0]?.detail?.includes("model does not exist") === true
      && !JSON.stringify(error).includes("sk-secret1234567890"),
  );
});

test("returns a structured error when both providers fail", async () => {
  await assert.rejects(
    callAiGateway({
      providers,
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
      fetchImpl: async () => new Response("busy", { status: 429 }),
    }),
    (error: unknown) => error instanceof AiGatewayError && error.code === "AI_RATE_LIMIT" && error.retryable,
  );
});

test("reports insufficient provider balance as a quota error", async () => {
  await assert.rejects(
    callAiGateway({
      providers: providers.slice(0, 1),
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
      fetchImpl: async () => new Response("insufficient balance", { status: 402 }),
    }),
    (error: unknown) => error instanceof AiGatewayError && error.code === "AI_RATE_LIMIT" && !error.retryable,
  );
});

test("caps each provider attempt with an abort signal", async () => {
  const startedAt = Date.now();
  await assert.rejects(callAiGateway({
    providers: providers.slice(0, 1),
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    perProviderTimeoutMs: 20,
    totalTimeoutMs: 30,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }),
  }), (error: unknown) => error instanceof AiGatewayError && error.code === "AI_TIMEOUT");
  assert.ok(Date.now() - startedAt < 250);
});

test("falls back after a primary timeout within the total budget", async () => {
  const startedAt = Date.now();
  let calls = 0;
  const result = await callAiGateway({
    providers,
    messages: [{ role: "user", content: "private task title" }],
    maxTokens: 100,
    perProviderTimeoutMs: 20,
    totalTimeoutMs: 60,
    fetchImpl: (_url, init) => {
      calls += 1;
      if (calls === 2) return Promise.resolve(Response.json({ choices: [{ message: { content: "backup ok" } }] }));
      return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    },
  });
  assert.equal(result.provider, "deepseek");
  assert.ok(Date.now() - startedAt < 250);
});

test("structured errors do not include credentials or prompt content", async () => {
  const secretProviders = providers.map((provider) => ({ ...provider, apiKey: `secret-${provider.name}` }));
  try {
    await callAiGateway({
      providers: secretProviders,
      messages: [{ role: "user", content: "private task title" }],
      maxTokens: 100,
      fetchImpl: async () => new Response("bad", { status: 403 }),
    });
    assert.fail("expected gateway failure");
  } catch (error) {
    const serialized = JSON.stringify(error);
    assert.equal(serialized.includes("secret-"), false);
    assert.equal(serialized.includes("private task title"), false);
  }
});

test("explains provider failures with actionable configuration messages", () => {
  assert.match(gatewayErrorMessage("AI_AUTH"), /API Key/);
  assert.match(gatewayErrorMessage("AI_AUTH"), /ChatGPT/);
  assert.match(gatewayErrorMessage("AI_RATE_LIMIT"), /额度|频繁/);
  assert.match(gatewayErrorMessage("AI_PROVIDER"), /API 地址.*模型/);
  assert.match(gatewayErrorMessage("AI_PROVIDER", "incomplete: max_output_tokens", "chatgpt"), /ChatGPT.*max_output_tokens/);
  assert.doesNotMatch(gatewayErrorMessage("AI_PROVIDER", undefined, "chatgpt"), /API 地址/);
});

test("handles response.incomplete, output_text.done, output_item.done, and retries empty ChatGPT 200 with larger token budget", async () => {
  const doneOnly = 'event: response.output_text.done\ndata: {"type":"response.output_text.done","text":"from done event"}';
  const rDone = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5.4" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 1200,
    fetchImpl: async () => new Response(doneOnly, { headers: { "Content-Type": "text/event-stream" } }),
  });
  assert.equal(rDone.content, "from done event");

  const itemDoneOnly = 'event: response.output_item.done\ndata: {"type":"response.output_item.done","item":{"content":[{"type":"output_text","text":"from item done"}]}}';
  const rItem = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5.4" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 1200,
    fetchImpl: async () => new Response(itemDoneOnly, { headers: { "Content-Type": "text/event-stream" } }),
  });
  assert.equal(rItem.content, "from item done");

  const incompleteWithText = 'event: response.incomplete\ndata: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"},"output":[{"content":[{"type":"output_text","text":"partial answer"}]}]}}';
  const rPartial = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5.4" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 1200,
    fetchImpl: async () => new Response(incompleteWithText, { headers: { "Content-Type": "text/event-stream" } }),
  });
  assert.equal(rPartial.content, "partial answer");

  const seenBudgets: number[] = [];
  const emptyIncomplete = 'event: response.incomplete\ndata: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"},"output":[]}}';
  const completedOk = 'event: response.completed\ndata: {"type":"response.completed","response":{"output_text":"recovered after bump"}}';
  const rRetry = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5.4" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 1200,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { max_output_tokens: number };
      seenBudgets.push(body.max_output_tokens);
      return seenBudgets.length === 1
        ? new Response(emptyIncomplete, { headers: { "Content-Type": "text/event-stream" } })
        : new Response(completedOk, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(rRetry.content, "recovered after bump");
  assert.deepEqual(seenBudgets, [1200, 8192]);
});

test("uses the OpenAI Responses API SSE protocol for chatgpt provider", async () => {
  let requestedUrl = "";
  let requestedHeaders: HeadersInit | undefined;
  let requestedBody: Record<string, unknown> | undefined;
  const sse = [
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hello "}',
    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"ChatGPT"}',
    'event: response.completed\ndata: {"type":"response.completed","response":{"output_text":"Hello ChatGPT"}}',
  ].join("\n\n");
  const result = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "eyJaaa.bbb.ccc", model: "gpt-5.4", supportsReasoning: true }],
    messages: [{ role: "system", content: "Be concise." }, { role: "user", content: "hi" }],
    maxTokens: 1000,
    reasoningMode: "xhigh",
    fetchImpl: async (url, init) => {
      requestedUrl = String(url);
      requestedHeaders = init?.headers;
      requestedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(sse, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  assert.equal(result.content, "Hello ChatGPT");
  assert.equal(requestedUrl, "https://api.openai.com/v1/responses");
  assert.equal(new Headers(requestedHeaders).get("authorization"), "Bearer eyJaaa.bbb.ccc");
  assert.equal(requestedBody?.instructions, "Be concise.");
  assert.deepEqual(requestedBody?.input, [{ role: "user", content: "hi" }]);
  assert.equal(requestedBody?.store, false);
  assert.equal(requestedBody?.stream, true);
  assert.equal(requestedBody?.max_output_tokens, 1000);
  assert.deepEqual(requestedBody?.reasoning, { effort: "xhigh" });
});

test("falls back to response.completed, handles response.failed, and parses JSON output_text", async () => {
  const completedOnly = 'event: response.completed\ndata: {"type":"response.completed","response":{"output":[{"content":[{"type":"output_text","text":"from completed"}]}]}}';
  const r1 = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 200,
    fetchImpl: async () => new Response(completedOnly, { headers: { "Content-Type": "text/event-stream" } }),
  });
  assert.equal(r1.content, "from completed");

  const r2 = await callAiGateway({
    providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "tok", model: "gpt-5" }],
    messages: [{ role: "user", content: "hi" }],
    maxTokens: 200,
    fetchImpl: async () => Response.json({ output_text: "from json" }),
  });
  assert.equal(r2.content, "from json");

  const fakeJwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturepart";
  const failedSse = `event: response.failed\ndata: {"type":"response.failed","response":{"error":{"message":"Quota exceeded for ${fakeJwt}"}}}`;
  await assert.rejects(
    callAiGateway({
      providers: [{ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: fakeJwt, model: "gpt-5.4" }],
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 200,
      fetchImpl: async () => new Response(failedSse, { headers: { "Content-Type": "text/event-stream" } }),
    }),
    (error: unknown) => error instanceof AiGatewayError
      && error.code === "AI_PROVIDER"
      && error.attempts[0]?.detail?.includes("Quota exceeded") === true
      && !JSON.stringify(error).includes(fakeJwt),
  );
});

test("uses high reasoning effort for non-5.2+ gpt models on chatgpt provider", () => {
  assert.deepEqual(
    reasoningParameters({ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "k", model: "gpt-5.4", supportsReasoning: true }, "instant"),
    {},
  );
  assert.deepEqual(
    reasoningParameters({ name: "chatgpt", baseUrl: "https://api.openai.com/v1", apiKey: "k", model: "gpt-5", supportsReasoning: true }, "xhigh"),
    { reasoning: { effort: "high" } },
  );
});

test("ChatGPT keeps each GPT-6 effort level on the wire", () => {
  const provider = { name: "chatgpt" as const, baseUrl: "https://api.openai.com/v1", apiKey: "test", model: "gpt-6.3-astra", supportsReasoning: true };
  for (const effort of ["low", "medium", "high", "xhigh"] as const) {
    assert.deepEqual(reasoningParameters(provider, effort), { reasoning: { effort } });
  }
  assert.deepEqual(reasoningParameters(provider, "instant"), {});
});

test("does not echo raw non-JSON upstream error bodies", async () => {
  await assert.rejects(
    callAiGateway({
      providers: providers.slice(0, 1),
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
      fetchImpl: async () => new Response("internal metadata secret html", { status: 400 }),
    }),
    (error: unknown) => error instanceof AiGatewayError
      && error.attempts[0]?.detail === undefined
      && !JSON.stringify(error).includes("internal metadata"),
  );
});

test("fails fast without retrying when fetchImpl throws a non-retryable AiGatewayError", async () => {
  let calls = 0;
  await assert.rejects(
    callAiGateway({
      providers,
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
      fetchImpl: async () => {
        calls += 1;
        throw new AiGatewayError("AI_PROVIDER", "Provider URL must be a public HTTPS address", false, [
          { provider: "custom", code: "AI_PROVIDER", elapsedMs: 0, detail: "Provider URL must be a public HTTPS address" },
        ]);
      },
    }),
    (error: unknown) => error instanceof AiGatewayError && !error.retryable && calls === 1,
  );
});
