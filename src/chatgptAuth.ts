import { aiAccountScope, readLocalAiProviderConfig, type LocalAiProviderConfig } from "./aiProviderConfig";
import type { ChatGptAccessTokenResult, ChatGptAuthActionResult, ChatGptAuthStatus, ChatGptModelOption, ChatGptModelsResult } from "./types";

const WEB_AUTHORIZE_ENDPOINT = "https://auth.openai.com/api/accounts/authorize";
const WEB_TOKEN_ENDPOINT = "https://auth.openai.com/api/accounts/oauth/token";
const WEB_RESOURCE = "https://api.openai.com/v1";
const WEB_SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const webSessionKey = () => "navopath.chatgpt-web-session.v1:" + aiAccountScope();
const webPkceKey = () => "navopath.chatgpt-web-pkce.v1:" + aiAccountScope();

type WebSession = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email?: string;
  planType?: string;
  models?: ChatGptModelOption[];
};

const EMPTY_STATUS: ChatGptAuthStatus = { supported: false, connected: false, models: [] };

let cachedStatus: ChatGptAuthStatus = EMPTY_STATUS;
const listeners = new Set<(status: ChatGptAuthStatus) => void>();

if (typeof window !== "undefined") window.addEventListener?.("navopath:ai-account", () => emitStatus(EMPTY_STATUS));
function desktopBridge() {
  return typeof window !== "undefined" ? window.desktopApi?.chatgptAuth : undefined;
}

function webClientId(): string {
  const raw = (import.meta as { env?: Record<string, unknown> }).env?.VITE_OPENAI_CHATGPT_CLIENT_ID;
  return typeof raw === "string" ? raw.trim() : "";
}

function emitStatus(next: ChatGptAuthStatus): ChatGptAuthStatus {
  cachedStatus = next;
  listeners.forEach((listener) => listener(next));
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent("navopath:chatgpt-auth-changed", { detail: next }));
    } catch {
      // Ignore in minimal test environments without CustomEvent.
    }
  }
  return next;
}

function readWebSession(): WebSession | null {
  try {
    const raw = window.sessionStorage.getItem(webSessionKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WebSession>;
    return typeof parsed.accessToken === "string" && Number.isFinite(parsed.expiresAt) ? parsed as WebSession : null;
  } catch {
    return null;
  }
}

function writeWebSession(session: WebSession | null) {
  try {
    if (!session) window.sessionStorage.removeItem(webSessionKey());
    else window.sessionStorage.setItem(webSessionKey(), JSON.stringify(session));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function webStatus(error?: string): ChatGptAuthStatus {
  const clientId = webClientId();
  if (!clientId) return { supported: false, connected: false, models: [], error };
  const session = readWebSession();
  if (!session) return { supported: true, connected: false, models: [], error };
  return {
    supported: true,
    connected: true,
    email: session.email,
    planType: session.planType,
    expiresAt: session.expiresAt,
    models: session.models || [],
    error,
  };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function parseEmail(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try {
    const body = idToken.split(".")[1];
    if (!body) return undefined;
    const padded = body.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(body.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded)) as Record<string, unknown>;
    return typeof claims.email === "string" ? claims.email : undefined;
  } catch {
    return undefined;
  }
}

async function completeWebCallbackIfPresent(): Promise<void> {
  if (typeof window === "undefined" || desktopBridge()) return;
  const owner = aiAccountScope();
  const clientId = webClientId();
  if (!clientId) return;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return;
  let stored: { state: string; verifier: string; redirectUri: string } | null = null;
  try {
    const raw = window.sessionStorage.getItem(webPkceKey());
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  if (!stored || stored.state !== state) return;
  window.sessionStorage.removeItem(webPkceKey());
  url.searchParams.delete("code");
  url.searchParams.delete("state");
  url.searchParams.delete("iss");
  url.searchParams.delete("client_id");
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  try {
    const res = await fetch(WEB_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        redirect_uri: stored.redirectUri,
        code_verifier: stored.verifier,
        resource: WEB_RESOURCE,
      }).toString(),
    });
    const payload = await res.json();
    if (owner !== aiAccountScope()) return;
    if (!res.ok || typeof payload?.access_token !== "string") {
      emitStatus(webStatus(payload?.error_description || "Token exchange failed."));
      return;
    }
    const expiresIn = Number(payload.expires_in);
    writeWebSession({
      accessToken: payload.access_token,
      refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : undefined,
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
      email: parseEmail(payload.id_token),
    });
    emitStatus(webStatus());
  } catch {
    if (owner === aiAccountScope()) emitStatus(webStatus("Could not complete ChatGPT sign-in."));
  }
}

export function subscribeChatGptAuthStatus(listener: (status: ChatGptAuthStatus) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getCachedChatGptAuthStatus(): ChatGptAuthStatus {
  if (cachedStatus === EMPTY_STATUS && typeof window !== "undefined" && !desktopBridge()) {
    cachedStatus = webStatus();
  }
  return cachedStatus;
}

export function isChatGptConnected(): boolean {
  return Boolean(getCachedChatGptAuthStatus().connected);
}

export function hasLocalAiProviderAuth(config?: LocalAiProviderConfig): boolean {
  const cfg = config || readLocalAiProviderConfig();
  return Boolean(cfg.apiKey) || (cfg.provider === "chatgpt" && isChatGptConnected());
}

export async function refreshChatGptAuthStatus(): Promise<ChatGptAuthStatus> {
  const bridge = desktopBridge();
  if (bridge) {
    try {
      const owner = aiAccountScope();
      const result = await bridge.getStatus();
      return owner === aiAccountScope() ? emitStatus(result) : cachedStatus;
    } catch {
      return emitStatus({ supported: true, connected: false, models: [], error: "Could not read ChatGPT sign-in status." });
    }
  }
  await completeWebCallbackIfPresent();
  return emitStatus(webStatus());
}

export async function signInWithChatGpt(): Promise<ChatGptAuthActionResult> {
  const bridge = desktopBridge();
  if (bridge) {
    emitStatus({ ...cachedStatus, supported: true, signingIn: true, error: undefined });
    try {
      const owner = aiAccountScope();
      const result = await bridge.signIn();
      if (owner !== aiAccountScope()) return { ok: false, code: "cancelled", status: cachedStatus };
      if (result.status) emitStatus(result.status);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start ChatGPT sign-in.";
      const status = emitStatus({ ...cachedStatus, supported: true, signingIn: false, error: message });
      return { ok: false, code: "ipc", message, status };
    }
  }
  const clientId = webClientId();
  if (!clientId) {
    const status = emitStatus(webStatus());
    return { ok: false, code: "unsupported", message: "ChatGPT sign-in is available on NavoPath Desktop.", status };
  }
  const verifier = randomToken(48);
  const state = randomToken(24);
  const nonce = randomToken(24);
  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  const challenge = await sha256Challenge(verifier);
  window.sessionStorage.setItem(webPkceKey(), JSON.stringify({ state, verifier, redirectUri }));
  const authUrl = new URL(WEB_AUTHORIZE_ENDPOINT);
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: WEB_SCOPES,
    resource: WEB_RESOURCE,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: challenge,
  }).toString();
  window.location.assign(authUrl.href);
  return { ok: true, status: emitStatus({ ...webStatus(), signingIn: true }) };
}

export async function cancelChatGptSignIn(): Promise<ChatGptAuthActionResult> {
  const bridge = desktopBridge();
  if (!bridge) return { ok: true, status: emitStatus(webStatus()) };
  const owner = aiAccountScope();
    const result = await bridge.cancelSignIn();
    if (owner !== aiAccountScope()) return { ok: false, code: "cancelled", status: cachedStatus };
  if (result.status) emitStatus(result.status);
  return result;
}

export async function signOutChatGpt(): Promise<ChatGptAuthActionResult> {
  const bridge = desktopBridge();
  if (bridge) {
    const owner = aiAccountScope();
    const result = await bridge.signOut();
    if (owner !== aiAccountScope()) return { ok: false, code: "cancelled", status: cachedStatus };
    if (result.status) emitStatus(result.status);
    return result;
  }
  writeWebSession(null);
  return { ok: true, status: emitStatus(webStatus()) };
}

export async function getChatGptAccessToken(options?: { forceRefresh?: boolean }): Promise<ChatGptAccessTokenResult> {
  const owner = aiAccountScope();
  const bridge = desktopBridge();
  if (bridge) {
    return bridge.getAccessToken(options);
  }
  const session = readWebSession();
  const clientId = webClientId();
  if (!session || !clientId) {
    return { ok: false, code: "not_signed_in", message: "Not signed in to ChatGPT." };
  }
  if (!options?.forceRefresh && session.expiresAt - Date.now() > 90_000) {
    return { ok: true, accessToken: session.accessToken, expiresAt: session.expiresAt };
  }
  if (!session.refreshToken) {
    writeWebSession(null);
    emitStatus(webStatus());
    return { ok: false, code: "expired", message: "ChatGPT session expired. Sign in again." };
  }
  try {
    const res = await fetch(WEB_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: session.refreshToken,
        resource: WEB_RESOURCE,
      }).toString(),
    });
    const payload = await res.json();
    if (owner !== aiAccountScope()) return { ok: false, code: "cancelled", message: "Account changed" };
    if (!res.ok || typeof payload?.access_token !== "string") {
      writeWebSession(null);
      emitStatus(webStatus());
      return { ok: false, code: "expired", message: "ChatGPT session expired. Sign in again." };
    }
    const expiresIn = Number(payload.expires_in);
    const next: WebSession = {
      ...session,
      accessToken: payload.access_token,
      refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : session.refreshToken,
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
    };
    writeWebSession(next);
    emitStatus(webStatus());
    return { ok: true, accessToken: next.accessToken, expiresAt: next.expiresAt };
  } catch {
    return { ok: false, code: "network", message: "Network error while refreshing ChatGPT session." };
  }
}

export async function refreshChatGptModels(): Promise<ChatGptModelsResult> {
  const bridge = desktopBridge();
  if (bridge) {
    const owner = aiAccountScope();
    const result = await bridge.listModels();
    if (owner !== aiAccountScope()) return { ok: false, code: "cancelled", status: cachedStatus, models: [] };
    if (result.status) emitStatus(result.status);
    return result;
  }
  return { ok: false, code: "unsupported", models: [], status: emitStatus(webStatus()) };
}

export async function invokeWithChatGptAuth<T extends { data?: any; error?: any }>(
  baseCfg: LocalAiProviderConfig,
  lang: "zh" | "en",
  invoke: (cfg: LocalAiProviderConfig) => Promise<T>,
): Promise<T> {
  const authError = (message: string) => ({
    data: null,
    error: { payload: { error: { code: "AI_AUTH", retryable: false, message } } },
  }) as T;
  const withToken = (apiKey: string) => ({ ...baseCfg, baseUrl: WEB_RESOURCE, apiKey });
  const owner = aiAccountScope();
  const tokenRes = await getChatGptAccessToken();
  if (!tokenRes.ok || owner !== aiAccountScope()) {
    return authError(lang === "en" ? "Sign in with ChatGPT in Settings." : "请先在设置中登录 ChatGPT。");
  }
  const first = await invoke(withToken(tokenRes.accessToken));
  const authStatus = (first.error as { context?: Response } | null)?.context?.status;
  if (authStatus !== 401 && authStatus !== 403 && first.data?.error?.code !== "AI_AUTH") return first;
  if (owner !== aiAccountScope()) return authError("Account changed");
  const refreshed = await getChatGptAccessToken({ forceRefresh: true });
  if (refreshed.ok && owner === aiAccountScope()) return invoke(withToken(refreshed.accessToken));
  void refreshChatGptAuthStatus();
  return authError(lang === "en" ? "ChatGPT sign-in expired. Reconnect in Settings." : "ChatGPT 登录已失效，请重新登录。");
}

const UNSUPPORTED_REGION_PATTERN = /unsupported_country_region_territory|country,\s*region,\s*or\s*territory\s*not\s*supported/i;

export function formatChatGptAuthError(lang: "zh" | "en", code?: string, message?: string): string {
  const isRegionError = code === "unsupported_region" || UNSUPPORTED_REGION_PATTERN.test(message || "");
  if (isRegionError) {
    return lang === "zh"
      ? "OpenAI 拒绝了当前网络出口地区（Country, region, or territory not supported）。请确认系统代理或 VPN 已开启并切换至受支持地区节点（如日本、新加坡、美国或欧洲，不要仅使用浏览器插件代理）后重试。"
      : "OpenAI rejected this network region (Country, region, or territory not supported). Enable your system proxy or VPN on a supported region (such as Japan, Singapore, US, or Europe) and retry.";
  }
  if (lang === "zh") {
    if (code === "missing_scope") return "请在 ChatGPT 授权页允许使用订阅额度（chatgpt.tokens.use.direct）后重试。";
    if (code === "state_mismatch") return "登录回调验证失败，请重试。";
    if (code === "timeout") return "登录等待超时，请重试。";
    if (code === "cancelled") return "已取消 ChatGPT 登录。";
    if (code === "storage") return "当前设备不支持系统加密凭证存储，无法安全保存登录状态。";
    if (code === "unsupported") return "网页版暂未开放 ChatGPT 订阅直连；请使用 NavoPath 桌面端，或在下方配置 API Key / ChatGPT MCP。";
  }
  return message || (lang === "zh" ? "ChatGPT 操作失败，请重试。" : "ChatGPT action failed. Please try again.");
}

export function resetChatGptAuthCacheForTests() {
  cachedStatus = EMPTY_STATUS;
  listeners.clear();
}
