const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");

const AUTHORIZE_ENDPOINT = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_ENDPOINT = "https://auth.openai.com/api/accounts/oauth/token";
const REVOCATION_ENDPOINT = "https://auth.openai.com/api/accounts/oauth/revoke";
const MODELS_ENDPOINT = "https://api.openai.com/v1/models";
const RESOURCE_URI = "https://api.openai.com/v1";
const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
const AGENT_NAME_HINT = "NavoPath";
const REQUIRED_PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${REQUIRED_PLAN_SCOPE}`;
const CALLBACK_PATH = "/auth/callback";
const PREFERRED_PORT = 1455;
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const REFRESH_SKEW_MS = 90 * 1000;
const MAX_STORE_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const NON_TEXT_MODEL_PATTERN = /(?:^|[-_./])(?:tts|whisper|transcribe|dall-e|image|embedding|moderation|realtime|audio|sora|omni-moderation)(?:$|[-_./])/i;

function randomBase64Url(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString("base64url");
}

function sha256Base64Url(value) {
  return crypto.createHash("sha256").update(value).digest("base64url");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => (
    char === "&" ? "&amp;"
      : char === "<" ? "&lt;"
        : char === ">" ? "&gt;"
          : char === '"' ? "&quot;"
            : "&#39;"
  ));
}

function parseJwtPayload(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const raw = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractIssuedClientId({ callbackClientId, tokenClientId, idToken }) {
  for (const candidate of [callbackClientId, tokenClientId]) {
    if (typeof candidate === "string" && candidate.trim() && candidate.trim() !== DYNAMIC_CLIENT_ID) {
      return candidate.trim();
    }
  }
  const claims = parseJwtPayload(idToken);
  const aud = claims?.aud;
  if (typeof aud === "string" && aud.trim() && aud.trim() !== DYNAMIC_CLIENT_ID) {
    return aud.trim();
  }
  if (Array.isArray(aud)) {
    const first = aud.find((item) => typeof item === "string" && item.trim() && item.trim() !== DYNAMIC_CLIENT_ID);
    if (first) return first.trim();
  }
  return "";
}

function extractPlanType(idToken, accessToken) {
  for (const token of [idToken, accessToken]) {
    const claims = parseJwtPayload(token);
    const authClaim = claims?.["https://api.openai.com/auth"];
    if (authClaim && typeof authClaim === "object" && typeof authClaim.chatgpt_plan_type === "string" && authClaim.chatgpt_plan_type.trim()) {
      return authClaim.chatgpt_plan_type.trim();
    }
    if (typeof claims?.chatgpt_plan_type === "string" && claims.chatgpt_plan_type.trim()) {
      return claims.chatgpt_plan_type.trim();
    }
  }
  return "";
}

function extractAccountInfo(idToken, accessToken) {
  const idClaims = parseJwtPayload(idToken) || {};
  const accessClaims = parseJwtPayload(accessToken) || {};
  const email = typeof idClaims.email === "string"
    ? idClaims.email.trim()
    : (typeof accessClaims.email === "string" ? accessClaims.email.trim() : "");
  const name = typeof idClaims.name === "string"
    ? idClaims.name.trim()
    : (typeof idClaims.preferred_username === "string" ? idClaims.preferred_username.trim() : "");
  const planType = extractPlanType(idToken, accessToken);
  return {
    email: email || undefined,
    name: name || undefined,
    planType: planType || undefined,
  };
}

function hasPlanUsageScope(tokenScope, accessToken) {
  if (typeof tokenScope === "string" && tokenScope.trim()) {
    return tokenScope.split(/\s+/).includes(REQUIRED_PLAN_SCOPE);
  }
  const claims = parseJwtPayload(accessToken);
  if (typeof claims?.scope === "string" && claims.scope.trim()) {
    return claims.scope.split(/\s+/).includes(REQUIRED_PLAN_SCOPE);
  }
  if (Array.isArray(claims?.scp)) {
    return claims.scp.includes(REQUIRED_PLAN_SCOPE);
  }
  // If no scope field is exposed at all, let the API enforce entitlement.
  return true;
}

function buildAuthorizeUrl({ clientId, hostId, redirectUri, state, nonce, codeChallenge }) {
  const isInitialDynamic = !clientId || clientId === DYNAMIC_CLIENT_ID;
  const params = new URLSearchParams({
    client_id: isInitialDynamic ? DYNAMIC_CLIENT_ID : clientId,
    ext_agent_host_id: hostId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: SCOPES,
    resource: RESOURCE_URI,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: codeChallenge,
  });
  if (isInitialDynamic) {
    params.set("agent_name_hint", AGENT_NAME_HINT);
  }
  return `${AUTHORIZE_ENDPOINT}?${params.toString()}`;
}

function filterChatGptModels(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload?.models) ? payload.models : []);
  const seen = new Set();
  const list = [];
  for (const row of rows) {
    const id = typeof row === "string" ? row.trim() : (typeof row?.id === "string" ? row.id.trim() : (typeof row?.slug === "string" ? row.slug.trim() : ""));
    if (!id || !/^[A-Za-z0-9._:/-]{2,160}$/.test(id) || seen.has(id)) continue;
    const visibility = typeof row?.visibility === "string" ? row.visibility : undefined;
    if (visibility && visibility !== "list") continue;
    if (NON_TEXT_MODEL_PATTERN.test(id)) continue;
    seen.add(id);
    list.push({
      id,
      label: typeof row?.display_name === "string" && row.display_name.trim() ? row.display_name.trim() : id,
    });
  }
  return list;
}

function renderCallbackPage({ ok, titleZh, titleEn, messageZh, messageEn }) {
  const accent = ok ? "#1d4f3c" : "#9f2f2f";
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'" />
<title>${escapeHtml(titleEn)} — NavoPath</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf8f4;color:#1f1f1c;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;box-sizing:border-box}
  main{max-width:440px;width:100%;background:#fff;border:1px solid #e6e2da;border-radius:16px;padding:28px 24px;text-align:center}
  h1{margin:0 0 8px;font-size:20px;color:${accent}}
  p{margin:6px 0;font-size:14px;line-height:1.6;color:#4f4e48}
  small{display:block;margin-top:14px;font-size:12px;color:#7b7970}
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(titleZh)}</h1>
  <p>${escapeHtml(messageZh)}</p>
  <p>${escapeHtml(titleEn)} · ${escapeHtml(messageEn)}</p>
  <small>You can close this browser tab and return to NavoPath.</small>
</main>
</body>
</html>`;
}

function safeOAuthErrorMessage(payload, fallback) {
  const raw = typeof payload?.error_description === "string"
    ? payload.error_description
    : (typeof payload?.error === "string" ? payload.error : (typeof payload?.error?.message === "string" ? payload.error.message : ""));
  return raw ? raw.replace(/\s+/g, " ").trim().slice(0, 180) : fallback;
}

function isInvalidClientError(payload) {
  const code = typeof payload?.error === "string" ? payload.error : (typeof payload?.error?.code === "string" ? payload.error.code : "");
  return /^invalid_client$/i.test(code);
}

const UNSUPPORTED_REGION_PATTERN = /unsupported_country_region_territory|country,\s*region,\s*or\s*territory\s*not\s*supported/i;

function isUnsupportedRegionError(payload, fallbackText = "") {
  const code = typeof payload?.error === "string" ? payload.error : (typeof payload?.error?.code === "string" ? payload.error.code : "");
  if (/^unsupported_country_region_territory$/i.test(code)) return true;
  return [payload?.error_description, payload?.error?.message, payload?.error, fallbackText]
    .some((value) => typeof value === "string" && UNSUPPORTED_REGION_PATTERN.test(value));
}

function createSystemProxyFetch({ app, net, fallbackFetch = fetch } = {}) {
  return (url, init) => {
    if (net && typeof net.fetch === "function" && (!app || typeof app.isReady !== "function" || app.isReady())) {
      return net.fetch(url, { ...init, credentials: "omit", bypassCustomProtocolHandlers: true });
    }
    return fallbackFetch(url, init);
  };
}

function createChatGptAuth({
  directory,
  safeStorage,
  shell,
  onFocusWindow = () => {},
  fetchImpl = fetch,
  httpModule = http,
  now = () => Date.now(),
  randomUUID = () => crypto.randomUUID(),
}) {
  const storePath = path.join(directory, "chatgpt-auth.enc");
  let activeFlow = null;
  let refreshPromise = null;
  let pendingError = "";

  const isSecureStorageAvailable = () => (
    Boolean(safeStorage)
    && typeof safeStorage.isEncryptionAvailable === "function"
    && safeStorage.isEncryptionAvailable()
    && safeStorage.getSelectedStorageBackend?.() !== "basic_text"
  );

  function readStore() {
    if (!fs.existsSync(storePath)) return {};
    if (!isSecureStorageAvailable()) return { __storageUnavailable: true };
    try {
      const size = fs.statSync(storePath).size;
      if (!Number.isSafeInteger(size) || size < 0 || size > MAX_STORE_BYTES) return {};
      const decrypted = safeStorage.decryptString(fs.readFileSync(storePath));
      const parsed = JSON.parse(decrypted);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeStore(next) {
    if (!isSecureStorageAvailable()) {
      throw new Error("Secure OS credential storage is unavailable on this device.");
    }
    fs.mkdirSync(directory, { recursive: true });
    const tempPath = `${storePath}.${randomUUID()}.tmp`;
    try {
      const encrypted = safeStorage.encryptString(JSON.stringify(next));
      fs.writeFileSync(tempPath, encrypted, { mode: 0o600 });
      fs.renameSync(tempPath, storePath);
    } finally {
      try { fs.unlinkSync(tempPath); } catch { /* ignore */ }
    }
  }

  function ensureHostId(store) {
    if (typeof store.hostId === "string" && /^urn:uuid:[0-9a-f-]{36}$/i.test(store.hostId)) {
      return store.hostId;
    }
    return `urn:uuid:${randomUUID()}`;
  }

  function buildStatus(store) {
    if (store.__storageUnavailable) {
      return {
        supported: true,
        connected: false,
        signingIn: Boolean(activeFlow),
        models: [],
        error: "Secure OS credential storage is unavailable.",
      };
    }
    const connected = Boolean(store.accessToken || store.refreshToken);
    return {
      supported: true,
      connected,
      signingIn: Boolean(activeFlow),
      email: connected ? store.account?.email : undefined,
      name: connected ? store.account?.name : undefined,
      planType: connected ? store.account?.planType : undefined,
      expiresAt: connected && Number.isFinite(store.expiresAt) ? store.expiresAt : undefined,
      models: connected && Array.isArray(store.models) ? store.models : [],
      error: pendingError || undefined,
    };
  }

  function getStatus() {
    return buildStatus(readStore());
  }

  function cleanupFlow(flow) {
    if (!flow) return;
    if (flow.timer) {
      clearTimeout(flow.timer);
      flow.timer = null;
    }
    if (flow.server) {
      try { flow.server.close(); } catch { /* ignore */ }
      try { flow.server.closeIdleConnections?.(); } catch { /* ignore */ }
      flow.server = null;
    }
    if (activeFlow === flow) activeFlow = null;
  }

  function cancelSignIn() {
    if (!activeFlow) return { ok: true, status: getStatus() };
    const flow = activeFlow;
    cleanupFlow(flow);
    flow.resolve({ ok: false, code: "cancelled", message: "Sign-in cancelled.", status: getStatus() });
    return { ok: true, status: getStatus() };
  }

  async function postForm(url, params) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params).toString(),
        signal: controller.signal,
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
      return { ok: response.ok, status: response.status, payload, rawText: text };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchModelsWithToken(accessToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(MODELS_ENDPOINT, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const payload = await response.json();
      const models = filterChatGptModels(payload);
      return models.length > 0 ? models : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function listenLoopback(server) {
    const tryListen = (port) => new Promise((resolve, reject) => {
      const onError = (error) => {
        server.removeListener("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : port);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });

    return tryListen(PREFERRED_PORT).catch((error) => {
      if (error && (error.code === "EADDRINUSE" || error.code === "EACCES")) return tryListen(0);
      throw error;
    });
  }

  async function signIn() {
    if (!isSecureStorageAvailable()) {
      pendingError = "Secure OS credential storage is unavailable.";
      return { ok: false, code: "storage", message: pendingError, status: getStatus() };
    }
    if (activeFlow) {
      return activeFlow.promise;
    }

    pendingError = "";
    const existingStore = readStore();
    const hostId = ensureHostId(existingStore);
    const savedClientId = typeof existingStore.clientId === "string" && existingStore.clientId.trim() && existingStore.clientId.trim() !== DYNAMIC_CLIENT_ID
      ? existingStore.clientId.trim()
      : "";
    const state = randomBase64Url(24);
    const nonce = randomBase64Url(24);
    const codeVerifier = randomBase64Url(48);
    const codeChallenge = sha256Base64Url(codeVerifier);

    let flow;
    let resolveFlow;
    const promise = new Promise((resolve) => {
      resolveFlow = resolve;
    });
    flow = { promise, resolve: resolveFlow, server: null, timer: null, redirectUri: "" };
    activeFlow = flow;

    const sendHtml = (res, statusCode, html) => {
      res.writeHead(statusCode, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Connection": "close",
      });
      res.end(html);
    };

    const server = httpModule.createServer((req, res) => {
      let reqUrl;
      try {
        reqUrl = new URL(req.url || "/", flow.redirectUri || "http://127.0.0.1");
      } catch {
        res.writeHead(400);
        res.end("Bad request");
        return;
      }
      if (reqUrl.pathname !== CALLBACK_PATH) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const errorParam = reqUrl.searchParams.get("error");
      const errorDesc = reqUrl.searchParams.get("error_description");
      if (errorParam) {
        pendingError = errorDesc || errorParam;
        sendHtml(res, 400, renderCallbackPage({
          ok: false,
          titleZh: "ChatGPT 授权未完成",
          messageZh: "请返回 NavoPath 后重试。",
          titleEn: "ChatGPT sign-in failed",
          messageEn: pendingError,
        }));
        cleanupFlow(flow);
        resolveFlow({ ok: false, code: "oauth_error", message: pendingError, status: getStatus() });
        return;
      }

      const returnedState = reqUrl.searchParams.get("state");
      const code = reqUrl.searchParams.get("code");
      const callbackClientId = reqUrl.searchParams.get("client_id") || "";
      if (!code || returnedState !== state) {
        pendingError = "Invalid OAuth callback state.";
        sendHtml(res, 400, renderCallbackPage({
          ok: false,
          titleZh: "登录验证失败",
          messageZh: "回调状态不匹配，请返回 NavoPath 重新登录。",
          titleEn: "Verification failed",
          messageEn: "Callback state mismatch.",
        }));
        cleanupFlow(flow);
        resolveFlow({ ok: false, code: "state_mismatch", message: pendingError, status: getStatus() });
        return;
      }

      void (async () => {
        try {
          const exchangeClientId = callbackClientId || savedClientId || DYNAMIC_CLIENT_ID;
          const tokenRes = await postForm(TOKEN_ENDPOINT, {
            grant_type: "authorization_code",
            client_id: exchangeClientId,
            code,
            redirect_uri: flow.redirectUri,
            code_verifier: codeVerifier,
            resource: RESOURCE_URI,
          });
          if (!tokenRes.ok || !tokenRes.payload?.access_token) {
            if (isInvalidClientError(tokenRes.payload) && savedClientId) {
              writeStore({ hostId });
            }
            const message = safeOAuthErrorMessage(tokenRes.payload, "Token exchange failed.");
            const unsupportedRegion = isUnsupportedRegionError(tokenRes.payload, tokenRes.rawText || message);
            if (unsupportedRegion) {
              pendingError = "Country, region, or territory not supported. Enable your system proxy or VPN on a supported region and retry.";
              sendHtml(res, 403, renderCallbackPage({
                ok: false,
                titleZh: "当前网络地区不支持 ChatGPT 登录",
                messageZh: "OpenAI 拒绝了来自当前网络出口的令牌请求。请开启系统代理或 VPN，并切换至受支持地区节点（如日本、新加坡、美国或欧洲，避免仅使用浏览器扩展代理）后返回 NavoPath 重试。",
                titleEn: "Region not supported by OpenAI",
                messageEn: pendingError,
              }));
              cleanupFlow(flow);
              resolveFlow({ ok: false, code: "unsupported_region", message: pendingError, status: getStatus() });
              return;
            }
            pendingError = message;
            sendHtml(res, 400, renderCallbackPage({
              ok: false,
              titleZh: "ChatGPT 登录失败",
              messageZh: "未能获取授权令牌，请返回 NavoPath 重试。",
              titleEn: "Token exchange failed",
              messageEn: message,
            }));
            cleanupFlow(flow);
            resolveFlow({ ok: false, code: "token_exchange", message, status: getStatus() });
            return;
          }

          const payload = tokenRes.payload;
          if (!hasPlanUsageScope(payload.scope, payload.access_token)) {
            const message = "Plan usage permission (chatgpt.tokens.use.direct) was not granted.";
            pendingError = message;
            sendHtml(res, 403, renderCallbackPage({
              ok: false,
              titleZh: "未授予订阅额度权限",
              messageZh: "请在 ChatGPT 授权页允许使用订阅额度（chatgpt.tokens.use.direct）后重试。",
              titleEn: "Subscription usage not granted",
              messageEn: message,
            }));
            cleanupFlow(flow);
            resolveFlow({ ok: false, code: "missing_scope", message, status: getStatus() });
            return;
          }

          const issuedClientId = extractIssuedClientId({
            callbackClientId,
            tokenClientId: payload.client_id,
            idToken: payload.id_token,
          }) || savedClientId;

          const expiresIn = Number(payload.expires_in);
          const expiresAt = now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000;
          const account = extractAccountInfo(payload.id_token, payload.access_token);
          const models = await fetchModelsWithToken(payload.access_token);

          const nextStore = {
            hostId,
            ...(issuedClientId ? { clientId: issuedClientId } : {}),
            accessToken: payload.access_token,
            ...(typeof payload.refresh_token === "string" && payload.refresh_token ? { refreshToken: payload.refresh_token } : {}),
            ...(typeof payload.id_token === "string" && payload.id_token ? { idToken: payload.id_token } : {}),
            expiresAt,
            scope: typeof payload.scope === "string" ? payload.scope : SCOPES,
            account,
            models: models || existingStore.models || [],
          };
          writeStore(nextStore);
          pendingError = "";

          sendHtml(res, 200, renderCallbackPage({
            ok: true,
            titleZh: "ChatGPT 登录成功",
            messageZh: "已连接到 NavoPath，可以关闭此页面。",
            titleEn: "Connected to NavoPath",
            messageEn: "Authorization completed.",
          }));
          cleanupFlow(flow);
          try { onFocusWindow(); } catch { /* ignore */ }
          resolveFlow({ ok: true, status: buildStatus(nextStore) });
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 180) : "Unexpected sign-in error.";
          pendingError = message;
          sendHtml(res, 500, renderCallbackPage({
            ok: false,
            titleZh: "ChatGPT 登录失败",
            messageZh: "请返回 NavoPath 后重试。",
            titleEn: "Sign-in error",
            messageEn: message,
          }));
          cleanupFlow(flow);
          resolveFlow({ ok: false, code: "network", message, status: getStatus() });
        }
      })();
    });

    flow.server = server;

    try {
      const port = await listenLoopback(server);
      flow.redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`;
      const authorizeUrl = buildAuthorizeUrl({
        clientId: savedClientId,
        hostId,
        redirectUri: flow.redirectUri,
        state,
        nonce,
        codeChallenge,
      });

      flow.timer = setTimeout(() => {
        pendingError = "Sign-in timed out.";
        cleanupFlow(flow);
        resolveFlow({ ok: false, code: "timeout", message: pendingError, status: getStatus() });
      }, SIGN_IN_TIMEOUT_MS);
      flow.timer.unref?.();

      // Persist the generated hostId before launching the browser so retries share the same host ID.
      writeStore({ ...existingStore, hostId });

      await shell.openExternal(authorizeUrl);
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 180) : "Could not start sign-in.";
      pendingError = message;
      cleanupFlow(flow);
      resolveFlow({ ok: false, code: "launch", message, status: getStatus() });
    }

    return promise;
  }

  async function refreshAccessToken() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      const store = readStore();
      if (store.__storageUnavailable) {
        return { ok: false, code: "storage", message: "Secure OS credential storage is unavailable." };
      }
      if (!store.refreshToken || !store.clientId) {
        return { ok: false, code: "not_signed_in", message: "ChatGPT session expired. Sign in again." };
      }
      try {
        const res = await postForm(TOKEN_ENDPOINT, {
          grant_type: "refresh_token",
          client_id: store.clientId,
          refresh_token: store.refreshToken,
          resource: RESOURCE_URI,
        });
        if (!res.ok || !res.payload?.access_token) {
          const message = safeOAuthErrorMessage(res.payload, "Could not refresh ChatGPT session.");
          const unsupportedRegion = isUnsupportedRegionError(res.payload, res.rawText || message);
          if (isInvalidClientError(res.payload)) {
            writeStore({ hostId: ensureHostId(store) });
          } else if (!unsupportedRegion && (res.status === 400 || res.status === 401)) {
            writeStore({ hostId: ensureHostId(store), clientId: store.clientId });
          }
          pendingError = unsupportedRegion
            ? "Country, region, or territory not supported. Enable your system proxy or VPN on a supported region and retry."
            : message;
          return { ok: false, code: unsupportedRegion ? "unsupported_region" : "expired", message: pendingError };
        }
        const payload = res.payload;
        const expiresIn = Number(payload.expires_in);
        const expiresAt = now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000;
        const nextIdToken = typeof payload.id_token === "string" && payload.id_token ? payload.id_token : store.idToken;
        const nextStore = {
          ...store,
          accessToken: payload.access_token,
          refreshToken: typeof payload.refresh_token === "string" && payload.refresh_token ? payload.refresh_token : store.refreshToken,
          ...(nextIdToken ? { idToken: nextIdToken } : {}),
          expiresAt,
          account: extractAccountInfo(nextIdToken, payload.access_token),
        };
        writeStore(nextStore);
        pendingError = "";
        return { ok: true, accessToken: nextStore.accessToken, expiresAt: nextStore.expiresAt };
      } catch (error) {
        return { ok: false, code: "network", message: error instanceof Error ? error.message.slice(0, 180) : "Network error while refreshing ChatGPT session." };
      }
    })();

    try {
      return await refreshPromise;
    } finally {
      refreshPromise = null;
    }
  }

  async function getAccessToken({ forceRefresh = false } = {}) {
    const store = readStore();
    if (store.__storageUnavailable) {
      return { ok: false, code: "storage", message: "Secure OS credential storage is unavailable." };
    }
    if (!store.accessToken && !store.refreshToken) {
      return { ok: false, code: "not_signed_in", message: "Not signed in to ChatGPT." };
    }
    const fresh = store.accessToken && Number.isFinite(store.expiresAt) && store.expiresAt - now() > REFRESH_SKEW_MS;
    if (!forceRefresh && fresh) {
      return { ok: true, accessToken: store.accessToken, expiresAt: store.expiresAt };
    }
    return refreshAccessToken();
  }

  async function listModels() {
    const tokenRes = await getAccessToken();
    if (!tokenRes.ok) {
      return { ok: false, code: tokenRes.code, message: tokenRes.message, models: [], status: getStatus() };
    }
    const models = await fetchModelsWithToken(tokenRes.accessToken);
    if (!models) {
      return { ok: false, code: "models_failed", message: "Could not load ChatGPT models.", models: getStatus().models, status: getStatus() };
    }
    const store = readStore();
    if (!store.__storageUnavailable) {
      writeStore({ ...store, models });
    }
    return { ok: true, models, status: getStatus() };
  }

  async function signOut() {
    cancelSignIn();
    pendingError = "";
    const store = readStore();
    if (!store.__storageUnavailable && store.clientId && (store.refreshToken || store.accessToken)) {
      const tokenToRevoke = store.refreshToken || store.accessToken;
      await postForm(REVOCATION_ENDPOINT, {
        client_id: store.clientId,
        token: tokenToRevoke,
      }).catch(() => null);
    }
    if (isSecureStorageAvailable()) {
      const hostId = ensureHostId(store);
      writeStore({ hostId, ...(typeof store.clientId === "string" && store.clientId ? { clientId: store.clientId } : {}) });
    } else if (fs.existsSync(storePath)) {
      try { fs.unlinkSync(storePath); } catch { /* ignore */ }
    }
    return { ok: true, status: getStatus() };
  }

  function dispose() {
    if (activeFlow) cleanupFlow(activeFlow);
  }

  return {
    getStatus,
    signIn,
    cancelSignIn,
    signOut,
    getAccessToken,
    listModels,
    dispose,
  };
}

module.exports = {
  AUTHORIZE_ENDPOINT,
  TOKEN_ENDPOINT,
  REVOCATION_ENDPOINT,
  MODELS_ENDPOINT,
  RESOURCE_URI,
  DYNAMIC_CLIENT_ID,
  REQUIRED_PLAN_SCOPE,
  SCOPES,
  buildAuthorizeUrl,
  parseJwtPayload,
  extractIssuedClientId,
  filterChatGptModels,
  isUnsupportedRegionError,
  createSystemProxyFetch,
  createChatGptAuth,
};
