const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const {
  CURATED_CHATGPT_MODELS,
  createChatGptOAuthService,
  extractChatGptMetadata,
  filterChatGptModels,
} = require("./chatgpt-oauth.cjs");

function fakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function fakeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (str) => Buffer.from(`enc:${str}`, "utf8"),
    decryptString: (buf) => {
      const str = buf.toString("utf8");
      if (!str.startsWith("enc:")) throw new Error("corrupt");
      return str.slice(4);
    },
  };
}

test("extracts email, name, planType, and accountId from JWT claims", () => {
  const idToken = fakeJwt({
    email: "alice@example.com",
    name: "Alice",
    "https://api.openai.com/auth": {
      chatgpt_plan_type: "plus",
      chatgpt_account_id: "acct_123",
    },
  });
  assert.deepEqual(extractChatGptMetadata(idToken, ""), {
    email: "alice@example.com",
    name: "Alice",
    planType: "plus",
    accountId: "acct_123",
  });
});

test("filters OpenAI model lists to assistant models with curated fallback", () => {
  assert.deepEqual(
    filterChatGptModels(["whisper-1", "text-embedding-3-large", "gpt-5.4", "gpt-5-mini", "gpt-image-1"]),
    ["gpt-5.4", "gpt-5-mini"],
  );
  assert.deepEqual(filterChatGptModels(["whisper-1"]), CURATED_CHATGPT_MODELS);
});

test("completes loopback PKCE sign-in, encrypts tokens separately, auto-refreshes, and signs out cleanly", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-chatgpt-oauth-"));
  try {
    let clock = 1_700_000_000_000;
    const idToken = fakeJwt({
      email: "shawn@example.com",
      name: "Shawn",
      "https://api.openai.com/auth": { chatgpt_plan_type: "pro", chatgpt_account_id: "acct_9" },
    });
    const tokenCalls = [];
    const service = createChatGptOAuthService({
      getUserDataDir: () => dir,
      safeStorage: fakeSafeStorage(),
      callbackPort: 0,
      now: () => clock,
      openExternal: async (authorizeUrl) => {
        const parsed = new URL(authorizeUrl);
        assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
        const state = parsed.searchParams.get("state");
        const redirectUri = parsed.searchParams.get("redirect_uri");
        const callbackUrl = new URL(redirectUri);
        callbackUrl.searchParams.set("code", "auth_code_123");
        callbackUrl.searchParams.set("state", state);
        await new Promise((resolve, reject) => {
          http.get(callbackUrl.toString().replace("localhost", "127.0.0.1"), (res) => {
            res.resume();
            res.on("end", resolve);
          }).on("error", reject);
        });
      },
      fetchImpl: async (url, init) => {
        if (String(url).includes("/oauth/token")) {
          const body = new URLSearchParams(String(init?.body || ""));
          tokenCalls.push(body.get("grant_type"));
          if (body.get("grant_type") === "authorization_code") {
            assert.equal(body.get("code"), "auth_code_123");
            assert.ok(body.get("code_verifier"));
            return Response.json({
              access_token: "tok_initial",
              refresh_token: "ref_1",
              id_token: idToken,
              expires_in: 3600,
            });
          }
          if (body.get("grant_type") === "refresh_token") {
            assert.equal(body.get("refresh_token"), "ref_1");
            return Response.json({
              access_token: "tok_refreshed",
              refresh_token: "ref_2",
              id_token: idToken,
              expires_in: 3600,
            });
          }
        }
        if (String(url).includes("/v1/models")) {
          return Response.json({ data: [{ id: "gpt-5.4" }, { id: "gpt-5.2" }, { id: "whisper-1" }] });
        }
        return new Response("not found", { status: 404 });
      },
    });

    assert.deepEqual(service.getStatus(), { connected: false });

    const status = await service.signIn();
    assert.equal(status.connected, true);
    assert.equal(status.email, "shawn@example.com");
    assert.equal(status.planType, "pro");
    assert.equal("accessToken" in status, false);

    // Ensure token is stored encrypted in its own file, not plaintext.
    const rawDisk = fs.readFileSync(path.join(dir, "chatgpt-auth.json"), "utf8");
    assert.equal(rawDisk.includes("tok_initial"), false);
    assert.equal(rawDisk.includes("safe:"), true);

    assert.equal(await service.getAccessToken(), "tok_initial");
    assert.deepEqual(tokenCalls, ["authorization_code"]);

    // Advance clock near expiry and verify single-flight refresh.
    clock += 3550 * 1000;
    const [t1, t2] = await Promise.all([service.getAccessToken(), service.getAccessToken()]);
    assert.equal(t1, "tok_refreshed");
    assert.equal(t2, "tok_refreshed");
    assert.deepEqual(tokenCalls, ["authorization_code", "refresh_token"]);

    const models = await service.refreshModels();
    assert.deepEqual(models, ["gpt-5.4", "gpt-5.2"]);

    service.signOut();
    assert.deepEqual(service.getStatus(), { connected: false });
    assert.equal(await service.getAccessToken(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
