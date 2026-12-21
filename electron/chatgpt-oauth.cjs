const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize";
const TOKEN_URL = "https://auth.openai.com/oauth/token";
const MODELS_URL = "https://api.openai.com/v1/models";
const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const CALLBACK_HOST = "127.0.0.1";
const CALLBACK_PORT = 1455;
const CALLBACK_PATH = "/auth/callback";
const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}${CALLBACK_PATH}`;
const SCOPE = "openid profile email offline_access";
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const REFRESH_SKEW_MS = 60 * 1000;

const CURATED_CHATGPT_MODELS = [
  "gpt-5.4",
  "gpt-5.3-codex",
  "gpt-5.2",
  "gpt-5",
  "gpt-5-mini",
];

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createPkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

function decodeJwtPayload(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const parsed = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function extractChatGptMetadata(idToken, accessToken) {
  const idClaims = decodeJwtPayload(idToken) || {};
  const accessClaims = decodeJwtPayload(accessToken) || {};
  const authClaim = (idClaims["https://api.openai.com/auth"] && typeof idClaims["https://api.openai.com/auth"] === "object"
    ? idClaims["https://api.openai.com/auth"]
    : accessClaims["https://api.openai.com/auth"] && typeof accessClaims["https://api.openai.com/auth"] === "object"
      ? accessClaims["https://api.openai.com/auth"]
      : {});
  const profileClaim = (accessClaims["https://api.openai.com/profile"] && typeof accessClaims["https://api.openai.com/profile"] === "object"
    ? accessClaims["https://api.openai.com/profile"]
    : {});
  const email = typeof idClaims.email === "string" ? idClaims.email
    : typeof profileClaim.email === "string" ? profileClaim.email
      : typeof accessClaims.email === "string" ? accessClaims.email : "";
  const name = typeof idClaims.name === "string" ? idClaims.name
    : typeof profileClaim.name === "string" ? profileClaim.name : "";
  const planType = typeof authClaim.chatgpt_plan_type === "string" ? authClaim.chatgpt_plan_type : "";
  const accountId = typeof authClaim.chatgpt_account_id === "string" ? authClaim.chatgpt_account_id : "";
  return { email, name, planType, accountId };
}

function filterChatGptModels(rawIds) {
  const seen = new Set();
  const filtered = [];
  for (const id of rawIds) {
    if (typeof id !== "string") continue;
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    if (!/^(?:gpt-5|gpt-4\.1|gpt-4o|o[134](?:-|$)|chatgpt-)/i.test(trimmed)) continue;
    if (/(?:audio|realtime|transcribe|tts|whisper|image|dall-e|embedding|moderation|search|instruct)/i.test(trimmed)) continue;
    seen.add(trimmed);
    filtered.push(trimmed);
  }
  if (filtered.length === 0) return [...CURATED_CHATGPT_MODELS];
  return Array.from(new Set([...CURATED_CHATGPT_MODELS.filter((id) => seen.has(id)), ...filtered])).slice(0, 24);
}

function callbackHtml(ok, message) {
  const title = ok ? "ChatGPT 已连接到 NavoPath" : "ChatGPT 登录未完成";
  const detail = message || (ok
    ? "授权已完成。你可以关闭此页面并返回 NavoPath，原云同步账号不受影响。"
    : "请返回 NavoPath 重试。");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #F8F7F3; color: #27231E; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  main { max-width: 420px; padding: 28px 32px; background: #FFFFFF; border: 1px solid #E5E1D8; border-radius: 12px; }
  h1 { margin: 0 0 8px; font-size: 18px; font-weight: 600; }
  p { margin: 0; color: #5E584F; font-size: 14px; }
</style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${detail.replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch] || ch))}</p>
  </main>
</body>
</html>`;
}

function buildAuthorizeUrl({ challenge, state, redirectUri = REDIRECT_URI }) {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("id_token_add_organizations", "true");
  url.searchParams.set("codex_cli_simplified_flow", "true");
  return url.toString();
}

function createChatGptOAuthService({
  getUserDataDir,
  safeStorage,
  openExternal,
  fetchImpl = globalThis.fetch,
  httpModule = http,
  now = () => Date.now(),
  callbackPort = CALLBACK_PORT,
}) {
  let activeSignIn = null;
  let refreshInFlight = null;

  function storagePath() {
    return path.join(getUserDataDir(), "chatgpt-auth.json");
  }

  function readBundle() {
    const filePath = storagePath();
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!raw || typeof raw !== "object" || typeof raw.token !== "string") return null;
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      const encoded = raw.token.startsWith("safe:") ? raw.token.slice("safe:".length) : raw.token;
      const decrypted = safeStorage.decryptString(Buffer.from(encoded, "base64"));
      const parsed = JSON.parse(decrypted);
      if (!parsed || typeof parsed !== "object" || typeof parsed.accessToken !== "string" || !parsed.accessToken) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function writeBundle(bundle) {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error("OS secure storage is unavailable on this device.");
    }
    const dir = getUserDataDir();
    fs.mkdirSync(dir, { recursive: true });
    const encrypted = `safe:${safeStorage.encryptString(JSON.stringify(bundle)).toString("base64")}`;
    const filePath = storagePath();
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ version: 1, token: encrypted }, null, 2), "utf8");
    fs.renameSync(tmpPath, filePath);
  }

  function publicStatus(bundle) {
    if (!bundle) {
      return { connected: false };
    }
    return {
      connected: true,
      email: bundle.email || "",
      name: bundle.name || "",
      planType: bundle.planType || "",
      accountId: bundle.accountId || "",
      expiresAt: typeof bundle.expiresAt === "number" ? bundle.expiresAt : undefined,
    };
  }

  async function exchangeToken(bodyParams) {
    const response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(bodyParams).toString(),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || typeof payload.access_token !== "string" || !payload.access_token) {
      const detail = payload?.error_description || payload?.error || `HTTP ${response.status}`;
      throw new Error(`ChatGPT token exchange failed: ${detail}`);
    }
    const expiresInSec = Number(payload.expires_in);
    const expiresAt = now() + (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3600) * 1000;
    const meta = extractChatGptMetadata(payload.id_token, payload.access_token);
    return {
      accessToken: payload.access_token,
      refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : "",
      idToken: typeof payload.id_token === "string" ? payload.id_token : "",
      expiresAt,
      email: meta.email,
      name: meta.name,
      planType: meta.planType,
      accountId: meta.accountId,
      updatedAt: new Date(now()).toISOString(),
    };
  }

  function cancelSignIn() {
    if (!activeSignIn) return { cancelled: false };
    const current = activeSignIn;
    activeSignIn = null;
    current.cancel();
    return { cancelled: true };
  }

  async function signIn() {
    cancelSignIn();
    const { verifier, challenge } = createPkcePair();
    const state = base64Url(crypto.randomBytes(24));

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const server = httpModule.createServer((req, res) => {
        const requestUrl = new URL(req.url || "/", `http://${CALLBACK_HOST}:${callbackPort}`);
        if (requestUrl.pathname !== CALLBACK_PATH) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        const errorParam = requestUrl.searchParams.get("error");
        const errorDesc = requestUrl.searchParams.get("error_description");
        const receivedState = requestUrl.searchParams.get("state");
        const code = requestUrl.searchParams.get("code");

        if (errorParam) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(callbackHtml(false, errorDesc || errorParam));
          finishError(new Error(errorDesc || errorParam));
          return;
        }
        if (!code || receivedState !== state) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(callbackHtml(false, "授权状态校验失败，请重试。"));
          finishError(new Error("Invalid ChatGPT OAuth callback state."));
          return;
        }

        const redirectUri = `http://localhost:${actualPort}${CALLBACK_PATH}`;
        void exchangeToken({
          grant_type: "authorization_code",
          client_id: CLIENT_ID,
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
        }).then((bundle) => {
          writeBundle(bundle);
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(callbackHtml(true));
          finishOk(publicStatus(bundle));
        }).catch((err) => {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(callbackHtml(false, err instanceof Error ? err.message : String(err)));
          finishError(err instanceof Error ? err : new Error(String(err)));
        });
      });

      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (activeSignIn?.server === server) activeSignIn = null;
        try { server.close(); } catch { /* ignore */ }
      };
      const finishOk = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const finishError = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      activeSignIn = {
        server,
        cancel: () => finishError(new Error("CHATGPT_OAUTH_CANCELLED")),
      };

      let actualPort = callbackPort;
      server.on("error", (err) => {
        finishError(new Error(`Unable to start local OAuth callback on port ${callbackPort}: ${err.message}`));
      });

      server.listen(callbackPort, CALLBACK_HOST, () => {
        const address = server.address();
        if (address && typeof address === "object" && address.port) actualPort = address.port;
        const redirectUri = `http://localhost:${actualPort}${CALLBACK_PATH}`;
        const authorizeUrl = buildAuthorizeUrl({ challenge, state, redirectUri });
        timer = setTimeout(() => {
          finishError(new Error("ChatGPT sign-in timed out. Please try again."));
        }, SIGN_IN_TIMEOUT_MS);
        timer.unref?.();
        Promise.resolve(openExternal(authorizeUrl)).catch((err) => {
          finishError(err instanceof Error ? err : new Error(String(err)));
        });
      });
    });
  }

  async function getAccessToken() {
    const bundle = readBundle();
    if (!bundle) return null;
    if (typeof bundle.expiresAt === "number" && bundle.expiresAt - now() > REFRESH_SKEW_MS) {
      return bundle.accessToken;
    }
    if (!bundle.refreshToken) {
      return bundle.accessToken;
    }
    if (!refreshInFlight) {
      refreshInFlight = exchangeToken({
        grant_type: "refresh_token",
        client_id: CLIENT_ID,
        refresh_token: bundle.refreshToken,
      }).then((next) => {
        const merged = {
          ...bundle,
          ...next,
          refreshToken: next.refreshToken || bundle.refreshToken,
          email: next.email || bundle.email,
          name: next.name || bundle.name,
          planType: next.planType || bundle.planType,
          accountId: next.accountId || bundle.accountId,
        };
        writeBundle(merged);
        return merged.accessToken;
      }).finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }

  async function refreshModels() {
    const token = await getAccessToken();
    if (!token) return [...CURATED_CHATGPT_MODELS];
    try {
      const response = await fetchImpl(MODELS_URL, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return [...CURATED_CHATGPT_MODELS];
      const payload = await response.json().catch(() => null);
      const ids = Array.isArray(payload?.data)
        ? payload.data.map((entry) => entry && typeof entry.id === "string" ? entry.id : "")
        : [];
      return filterChatGptModels(ids);
    } catch {
      return [...CURATED_CHATGPT_MODELS];
    }
  }

  function signOut() {
    cancelSignIn();
    const filePath = storagePath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return { connected: false };
  }

  return {
    getStatus: () => publicStatus(readBundle()),
    signIn,
    cancelSignIn,
    getAccessToken,
    refreshModels,
    signOut,
  };
}

module.exports = {
  AUTHORIZE_URL,
  CLIENT_ID,
  CURATED_CHATGPT_MODELS,
  REDIRECT_URI,
  TOKEN_URL,
  buildAuthorizeUrl,
  createChatGptOAuthService,
  decodeJwtPayload,
  extractChatGptMetadata,
  filterChatGptModels,
};
