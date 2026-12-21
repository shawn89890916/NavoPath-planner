import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getChatGptAuthStatus,
  resolveChatGptAccessToken,
  saveWebChatGptToken,
  signInChatGpt,
  signOutChatGpt,
} from "./chatgptAuth";
import { readLocalAiProviderConfig } from "./aiProviderConfig";

function makeJwt(payload: Record<string, unknown>) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("ChatGPT independent auth", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    vi.stubGlobal("window", {
      desktopApi: undefined,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it("stores web ChatGPT token independently without touching Supabase auth keys", async () => {
    store.set("sb-proj-auth-token", '{"access_token":"navo_cloud"}');
    const token = makeJwt({
      email: "user@chatgpt.test",
      "https://api.openai.com/auth": { chatgpt_plan_type: "plus" },
    });

    const status = saveWebChatGptToken(token);
    expect(status).toMatchObject({ connected: true, email: "user@chatgpt.test", planType: "plus", source: "web-token" });
    expect(readLocalAiProviderConfig()).toMatchObject({ provider: "chatgpt", baseUrl: "https://api.openai.com/v1", model: "gpt-5.4" });
    expect(await resolveChatGptAccessToken()).toBe(token);
    expect(store.get("sb-proj-auth-token")).toBe('{"access_token":"navo_cloud"}');

    await signOutChatGpt();
    expect(await getChatGptAuthStatus()).toEqual({ connected: false });
    expect(store.get("sb-proj-auth-token")).toBe('{"access_token":"navo_cloud"}');
  });

  it("uses Electron desktopApi.chatgptAuth when available and activates chatgpt provider", async () => {
    const signIn = vi.fn().mockResolvedValue({ connected: true, email: "desk@chatgpt.test", planType: "pro" });
    const getStatus = vi.fn().mockResolvedValue({ connected: true, email: "desk@chatgpt.test", planType: "pro" });
    const getAccessToken = vi.fn().mockResolvedValue("fresh_oauth_token");
    const refreshModels = vi.fn().mockResolvedValue(["gpt-5.4", "gpt-5.2"]);
    const signOut = vi.fn().mockResolvedValue({ connected: false });
    vi.stubGlobal("window", {
      desktopApi: {
        chatgptAuth: { signIn, getStatus, cancelSignIn: vi.fn(), signOut, getAccessToken, refreshModels },
      },
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const status = await signInChatGpt();
    expect(status).toMatchObject({ connected: true, email: "desk@chatgpt.test", planType: "pro", source: "desktop-oauth" });
    expect(readLocalAiProviderConfig().provider).toBe("chatgpt");
    expect(await resolveChatGptAccessToken()).toBe("fresh_oauth_token");
  });
});
