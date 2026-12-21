const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  DYNAMIC_CLIENT_ID,
  REQUIRED_PLAN_SCOPE,
  RESOURCE_URI,
  buildAuthorizeUrl,
  createChatGptAuth,
  extractIssuedClientId,
  filterChatGptModels,
} = require("./chatgpt-auth.cjs");

function fakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function createMemorySafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "dpapi",
    encryptString: (text) => Buffer.from(`enc:${Buffer.from(text, "utf8").toString("base64")}`, "utf8"),
    decryptString: (buf) => {
      const raw = buf.toString("utf8");
      assert.ok(raw.startsWith("enc:"));
      return Buffer.from(raw.slice(4), "base64").toString("utf8");
    },
  };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "navopath-chatgpt-auth-"));
}

test("buildAuthorizeUrl uses dynamic_agent_client and agent_name_hint only on initial sign-in", () => {
  const initial = new URL(buildAuthorizeUrl({
    clientId: "",
    hostId: "urn:uuid:11111111-1111-4111-8111-111111111111",
    redirectUri: "http://127.0.0.1:1455/auth/callback",
    state: "st",
    nonce: "nc",
    codeChallenge: "cc",
  }));
  assert.equal(initial.searchParams.get("client_id"), DYNAMIC_CLIENT_ID);
  assert.equal(initial.searchParams.get("agent_name_hint"), "NavoPath");
  assert.equal(initial.searchParams.get("ext_agent_host_id"), "urn:uuid:11111111-1111-4111-8111-111111111111");
  assert.equal(initial.searchParams.get("code_challenge_method"), "S256");
  assert.equal(initial.searchParams.get("resource"), RESOURCE_URI);
  assert.ok(initial.searchParams.get("scope").split(" ").includes(REQUIRED_PLAN_SCOPE));
  assert.equal(initial.searchParams.get("redirect_uri"), "http://127.0.0.1:1455/auth/callback");

  const reauth = new URL(buildAuthorizeUrl({
    clientId: "oaiapp_existing",
    hostId: "urn:uuid:11111111-1111-4111-8111-111111111111",
    redirectUri: "http://127.0.0.1:1455/auth/callback",
    state: "st2",
    nonce: "nc2",
    codeChallenge: "cc2",
  }));
  assert.equal(reauth.searchParams.get("client_id"), "oaiapp_existing");
  assert.equal(reauth.searchParams.get("agent_name_hint"), null);
});

test("extractIssuedClientId prefers callback, then token response, then id_token aud", () => {
  const idToken = fakeJwt({ aud: "oaiapp_from_aud" });
  assert.equal(extractIssuedClientId({ callbackClientId: "oaiapp_cb", tokenClientId: "oaiapp_tok", idToken }), "oaiapp_cb");
  assert.equal(extractIssuedClientId({ callbackClientId: DYNAMIC_CLIENT_ID, tokenClientId: "oaiapp_tok", idToken }), "oaiapp_tok");
  assert.equal(extractIssuedClientId({ idToken }), "oaiapp_from_aud");
  assert.equal(extractIssuedClientId({ idToken: fakeJwt({ aud: ["oaiapp_arr", "other"] }) }), "oaiapp_arr");
});

test("filterChatGptModels respects visibility === list and excludes non-text models", () => {
  const filtered = filterChatGptModels({
    data: [
      { id: "gpt-5.4", visibility: "list", display_name: "GPT-5.4" },
      { id: "gpt-internal", visibility: "hide" },
      { id: "gpt-image-1", visibility: "list" },
      { id: "whisper-1", visibility: "list" },
      { id: "gpt-5.4-mini", visibility: "list" },
      { id: "gpt-5.4", visibility: "list" },
    ],
  });
  assert.deepEqual(filtered, [
    { id: "gpt-5.4", label: "GPT-5.4" },
    { id: "gpt-5.4-mini", label: "gpt-5.4-mini" },
  ]);
});

test("completes dynamic loopback sign-in, refreshes token, deduplicates concurrent refreshes, and signs out", async () => {
  const dir = tempDir();
  const safeStorage = createMemorySafeStorage();
  let currentTime = 1_700_000_000_000;
  let focused = 0;
  let tokenRequests = 0;
  const authUrls = [];
  const tokenBodies = [];
  let revoked = false;

  const auth = createChatGptAuth({
    directory: dir,
    safeStorage,
    now: () => currentTime,
    onFocusWindow: () => { focused += 1; },
    shell: {
      openExternal: async (url) => {
        authUrls.push(url);
        const parsed = new URL(url);
        const callback = new URL(parsed.searchParams.get("redirect_uri"));
        callback.searchParams.set("code", "auth_code_123");
        callback.searchParams.set("state", parsed.searchParams.get("state"));
        callback.searchParams.set("client_id", "oaiapp_issued_1");
        const cbRes = await fetch(callback.href);
        assert.equal(cbRes.status, 200);
        assert.match(cbRes.headers.get("content-security-policy") || "", /default-src 'none'/);
      },
    },
    fetchImpl: async (url, init) => {
      const target = String(url);
      if (target.endsWith("/oauth/token")) {
        tokenRequests += 1;
        const body = new URLSearchParams(String(init.body));
        tokenBodies.push(Object.fromEntries(body.entries()));
        if (body.get("grant_type") === "authorization_code") {
          return Response.json({
            access_token: fakeJwt({ email: "user@example.com", "https://api.openai.com/auth": { chatgpt_plan_type: "plus" } }),
            refresh_token: "rt_1",
            id_token: fakeJwt({ email: "user@example.com", name: "Ada", aud: "oaiapp_issued_1", "https://api.openai.com/auth": { chatgpt_plan_type: "plus" } }),
            expires_in: 3600,
            scope: `openid profile email offline_access resource.invoke ${REQUIRED_PLAN_SCOPE}`,
          });
        }
        if (body.get("grant_type") === "refresh_token") {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return Response.json({
            access_token: "at_refreshed",
            refresh_token: "rt_2",
            expires_in: 3600,
          });
        }
      }
      if (target.endsWith("/v1/models")) {
        return Response.json({
          data: [
            { id: "gpt-5.4", visibility: "list", display_name: "GPT-5.4" },
            { id: "gpt-5.4-mini", visibility: "list" },
          ],
        });
      }
      if (target.endsWith("/oauth/revoke")) {
        revoked = true;
        return new Response("", { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    },
  });

  try {
    const signInResult = await auth.signIn();
    assert.equal(signInResult.ok, true);
    assert.equal(focused, 1);
    assert.equal(signInResult.status.connected, true);
    assert.equal(signInResult.status.email, "user@example.com");
    assert.equal(signInResult.status.planType, "plus");
    assert.equal(signInResult.status.models.length, 2);
    assert.equal(tokenBodies[0].client_id, "oaiapp_issued_1");
    assert.equal(tokenBodies[0].resource, RESOURCE_URI);
    assert.ok(new URL(authUrls[0]).searchParams.get("redirect_uri").startsWith("http://127.0.0.1:"));

    // Ensure token is cached when fresh
    const cached = await auth.getAccessToken();
    assert.equal(cached.ok, true);
    assert.equal(tokenRequests, 1);

    // Ensure concurrent refreshes are deduplicated and rotate refresh token
    currentTime += 3550 * 1000;
    const [r1, r2] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r1.accessToken, "at_refreshed");
    assert.equal(r2.accessToken, "at_refreshed");
    assert.equal(tokenRequests, 2);
    assert.equal(tokenBodies[1].resource, RESOURCE_URI);

    // Sign out revokes best-effort and clears tokens while keeping clientId on next sign-in
    const signOutRes = await auth.signOut();
    assert.equal(signOutRes.ok, true);
    assert.equal(signOutRes.status.connected, false);
    assert.equal(revoked, true);

    const statusAfter = auth.getStatus();
    assert.equal(statusAfter.connected, false);

    // Second sign-in reuses oaiapp_issued_1 and omits agent_name_hint
    const signIn2 = await auth.signIn();
    assert.equal(signIn2.ok, true);
    const secondAuthUrl = new URL(authUrls[1]);
    assert.equal(secondAuthUrl.searchParams.get("client_id"), "oaiapp_issued_1");
    assert.equal(secondAuthUrl.searchParams.get("agent_name_hint"), null);
    assert.equal(
      new URL(authUrls[0]).searchParams.get("ext_agent_host_id"),
      secondAuthUrl.searchParams.get("ext_agent_host_id"),
    );
  } finally {
    auth.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects state mismatch and missing chatgpt.tokens.use.direct scope", async () => {
  const dir = tempDir();
  const safeStorage = createMemorySafeStorage();

  const authBadState = createChatGptAuth({
    directory: dir,
    safeStorage,
    shell: {
      openExternal: async (url) => {
        const parsed = new URL(url);
        const callback = new URL(parsed.searchParams.get("redirect_uri"));
        callback.searchParams.set("code", "abc");
        callback.searchParams.set("state", "wrong-state");
        const res = await fetch(callback.href);
        assert.equal(res.status, 400);
      },
    },
  });
  const res1 = await authBadState.signIn();
  assert.equal(res1.ok, false);
  assert.equal(res1.code, "state_mismatch");
  authBadState.dispose();

  const authNoScope = createChatGptAuth({
    directory: dir,
    safeStorage,
    shell: {
      openExternal: async (url) => {
        const parsed = new URL(url);
        const callback = new URL(parsed.searchParams.get("redirect_uri"));
        callback.searchParams.set("code", "abc");
        callback.searchParams.set("state", parsed.searchParams.get("state"));
        const res = await fetch(callback.href);
        assert.equal(res.status, 403);
      },
    },
    fetchImpl: async () => Response.json({
      access_token: fakeJwt({ scope: "openid profile email" }),
      expires_in: 3600,
      scope: "openid profile email",
    }),
  });
  const res2 = await authNoScope.signIn();
  assert.equal(res2.ok, false);
  assert.equal(res2.code, "missing_scope");
  authNoScope.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("clears saved clientId on invalid_client during refresh", async () => {
  const dir = tempDir();
  const safeStorage = createMemorySafeStorage();
  let currentTime = 1_700_000_000_000;
  const seenClientIds = [];

  const auth = createChatGptAuth({
    directory: dir,
    safeStorage,
    now: () => currentTime,
    shell: {
      openExternal: async (url) => {
        const parsed = new URL(url);
        seenClientIds.push(parsed.searchParams.get("client_id"));
        const callback = new URL(parsed.searchParams.get("redirect_uri"));
        callback.searchParams.set("code", "code1");
        callback.searchParams.set("state", parsed.searchParams.get("state"));
        callback.searchParams.set("client_id", "oaiapp_stale");
        await fetch(callback.href);
      },
    },
    fetchImpl: async (url, init) => {
      const target = String(url);
      if (target.endsWith("/oauth/token")) {
        const body = new URLSearchParams(String(init.body));
        if (body.get("grant_type") === "authorization_code") {
          return Response.json({
            access_token: "at_1",
            refresh_token: "rt_1",
            expires_in: 60,
            scope: `openid profile email offline_access resource.invoke ${REQUIRED_PLAN_SCOPE}`,
          });
        }
        return Response.json({ error: "invalid_client" }, { status: 400 });
      }
      return Response.json({ data: [] });
    },
  });

  try {
    await auth.signIn();
    currentTime += 120 * 1000;
    const refreshRes = await auth.getAccessToken();
    assert.equal(refreshRes.ok, false);
    await auth.signIn();
    assert.deepEqual(seenClientIds, [DYNAMIC_CLIENT_ID, DYNAMIC_CLIENT_ID]);
  } finally {
    auth.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
