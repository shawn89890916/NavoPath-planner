import type { ChatGptAuthStatus } from "./types";
import { aiProviderPreset, readCachedChatGptModels, writeCachedChatGptModels, writeLocalAiProviderConfig } from "./aiProviderConfig";

const WEB_CHATGPT_TOKEN_KEY = "navopath.chatgpt-web-token.v1";
const AUTH_CHANGED_EVENT = "navopath:chatgpt-auth-changed";

function notifyChatGptAuthChanged(status?: ChatGptAuthStatus) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: status }));
  }
}

export function subscribeChatGptAuth(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => undefined;
  window.addEventListener(AUTH_CHANGED_EVENT, listener);
  return () => window.removeEventListener(AUTH_CHANGED_EVENT, listener);
}

export function isDesktopChatGptOAuthSupported(): boolean {
  return typeof window !== "undefined" && Boolean(window.desktopApi?.chatgptAuth);
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = typeof atob === "function"
      ? atob(padded)
      : Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function webTokenStatus(token: string): ChatGptAuthStatus {
  const trimmed = token.trim();
  if (!trimmed) return { connected: false };
  const claims = decodeJwtPayload(trimmed);
  const authClaim = claims?.["https://api.openai.com/auth"] && typeof claims["https://api.openai.com/auth"] === "object"
    ? claims["https://api.openai.com/auth"] as Record<string, unknown>
    : undefined;
  const profileClaim = claims?.["https://api.openai.com/profile"] && typeof claims["https://api.openai.com/profile"] === "object"
    ? claims["https://api.openai.com/profile"] as Record<string, unknown>
    : undefined;
  const exp = typeof claims?.exp === "number" ? claims.exp * 1000 : undefined;
  return {
    connected: true,
    email: typeof claims?.email === "string" ? claims.email : typeof profileClaim?.email === "string" ? profileClaim.email : undefined,
    name: typeof claims?.name === "string" ? claims.name : typeof profileClaim?.name === "string" ? profileClaim.name : undefined,
    planType: typeof authClaim?.chatgpt_plan_type === "string" ? authClaim.chatgpt_plan_type : undefined,
    accountId: typeof authClaim?.chatgpt_account_id === "string" ? authClaim.chatgpt_account_id : undefined,
    expiresAt: exp,
    source: "web-token",
  };
}

export function readWebChatGptToken(): string {
  try {
    return (localStorage.getItem(WEB_CHATGPT_TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function saveWebChatGptToken(token: string, options: { activateProvider?: boolean } = {}): ChatGptAuthStatus {
  const trimmed = token.trim();
  try {
    if (trimmed) localStorage.setItem(WEB_CHATGPT_TOKEN_KEY, trimmed);
    else localStorage.removeItem(WEB_CHATGPT_TOKEN_KEY);
  } catch {
    // Ignore storage restrictions.
  }
  if (trimmed && options.activateProvider !== false) {
    writeLocalAiProviderConfig(aiProviderPreset("chatgpt"));
  }
  const status = webTokenStatus(trimmed);
  notifyChatGptAuthChanged(status);
  return status;
}

export async function getChatGptAuthStatus(): Promise<ChatGptAuthStatus> {
  if (isDesktopChatGptOAuthSupported()) {
    try {
      const status = await window.desktopApi!.chatgptAuth!.getStatus();
      if (status?.connected) return { ...status, source: "desktop-oauth" };
    } catch {
      // Fall through to web token check if desktop IPC fails.
    }
  }
  const webToken = readWebChatGptToken();
  return webToken ? webTokenStatus(webToken) : { connected: false };
}

export async function signInChatGpt(options: { activateProvider?: boolean } = {}): Promise<ChatGptAuthStatus> {
  if (!isDesktopChatGptOAuthSupported()) {
    throw new Error("DESKTOP_OAUTH_REQUIRED");
  }
  const status = await window.desktopApi!.chatgptAuth!.signIn();
  const normalized: ChatGptAuthStatus = { ...status, source: "desktop-oauth" };
  if (normalized.connected && options.activateProvider !== false) {
    writeLocalAiProviderConfig(aiProviderPreset("chatgpt"));
  }
  if (normalized.connected) {
    void refreshChatGptModels().catch(() => undefined);
  }
  notifyChatGptAuthChanged(normalized);
  return normalized;
}

export async function cancelChatGptSignIn(): Promise<void> {
  if (!isDesktopChatGptOAuthSupported()) return;
  await window.desktopApi!.chatgptAuth!.cancelSignIn();
}

export async function signOutChatGpt(): Promise<ChatGptAuthStatus> {
  if (isDesktopChatGptOAuthSupported()) {
    await window.desktopApi!.chatgptAuth!.signOut();
  }
  try {
    localStorage.removeItem(WEB_CHATGPT_TOKEN_KEY);
  } catch {
    // Ignore storage errors.
  }
  const status: ChatGptAuthStatus = { connected: false };
  notifyChatGptAuthChanged(status);
  return status;
}

export async function resolveChatGptAccessToken(): Promise<string> {
  if (isDesktopChatGptOAuthSupported()) {
    try {
      const token = await window.desktopApi!.chatgptAuth!.getAccessToken();
      if (typeof token === "string" && token.trim()) return token.trim();
    } catch {
      // Fall through to web token.
    }
  }
  return readWebChatGptToken();
}

export async function refreshChatGptModels(): Promise<string[]> {
  if (isDesktopChatGptOAuthSupported()) {
    try {
      const models = await window.desktopApi!.chatgptAuth!.refreshModels();
      if (Array.isArray(models) && models.length > 0) {
        writeCachedChatGptModels(models);
        notifyChatGptAuthChanged();
        return models;
      }
    } catch {
      // Fall back to curated/cached list.
    }
  }
  return readCachedChatGptModels().map((option) => option.id);
}
