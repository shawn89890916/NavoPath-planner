import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatChatGptAuthError,
  getCachedChatGptAuthStatus,
  getChatGptAccessToken,
  hasLocalAiProviderAuth,
  refreshChatGptAuthStatus,
  refreshChatGptModels,
  resetChatGptAuthCacheForTests,
  signInWithChatGpt,
  signOutChatGpt,
  subscribeChatGptAuthStatus,
} from "./chatgptAuth";

afterEach(() => {
  resetChatGptAuthCacheForTests();
  vi.unstubAllGlobals();
});

describe("chatgptAuth facade", () => {
  it("reports unsupported on web when no client ID is configured", async () => {
    vi.stubGlobal("window", { location: { href: "https://navopath.com/", origin: "https://navopath.com", pathname: "/" }, sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
    const status = await refreshChatGptAuthStatus();
    expect(status.supported).toBe(false);
    expect(status.connected).toBe(false);
    const signIn = await signInWithChatGpt();
    expect(signIn.ok).toBe(false);
    expect(signIn.code).toBe("unsupported");
  });

  it("delegates to desktopApi.chatgptAuth and broadcasts status updates", async () => {
    const connectedStatus = {
      supported: true,
      connected: true,
      email: "ada@example.com",
      planType: "plus",
      models: [{ id: "gpt-5.4", label: "GPT-5.4" }],
    };
    const bridge = {
      getStatus: vi.fn().mockResolvedValue({ supported: true, connected: false, models: [] }),
      signIn: vi.fn().mockResolvedValue({ ok: true, status: connectedStatus }),
      cancelSignIn: vi.fn().mockResolvedValue({ ok: true, status: { supported: true, connected: false, models: [] } }),
      signOut: vi.fn().mockResolvedValue({ ok: true, status: { supported: true, connected: false, models: [] } }),
      getAccessToken: vi.fn().mockResolvedValue({ ok: true, accessToken: "tok_desktop" }),
      listModels: vi.fn().mockResolvedValue({ ok: true, models: [{ id: "gpt-5.4", label: "GPT-5.4" }], status: connectedStatus }),
    };
    vi.stubGlobal("window", { desktopApi: { chatgptAuth: bridge } });

    const seen: boolean[] = [];
    const unsubscribe = subscribeChatGptAuthStatus((status) => seen.push(status.connected));
    await refreshChatGptAuthStatus();
    expect(getCachedChatGptAuthStatus().connected).toBe(false);
    expect(hasLocalAiProviderAuth({ provider: "chatgpt", apiKey: "", baseUrl: "https://api.openai.com/v1", model: "gpt-5.4" })).toBe(false);

    const res = await signInWithChatGpt();
    expect(res.ok).toBe(true);
    expect(getCachedChatGptAuthStatus().email).toBe("ada@example.com");
    expect(hasLocalAiProviderAuth({ provider: "chatgpt", apiKey: "", baseUrl: "https://api.openai.com/v1", model: "gpt-5.4" })).toBe(true);

    const token = await getChatGptAccessToken();
    expect(token).toEqual({ ok: true, accessToken: "tok_desktop" });
    await refreshChatGptModels();
    await signOutChatGpt();
    expect(getCachedChatGptAuthStatus().connected).toBe(false);
    expect(seen).toContain(true);
    expect(seen[seen.length - 1]).toBe(false);
    unsubscribe();
  });

  it("formats unsupported region errors with proxy guidance in zh and en", () => {
    expect(formatChatGptAuthError("zh", "unsupported_region")).toContain("系统代理");
    expect(formatChatGptAuthError("en", "unsupported_region")).toContain("system proxy or VPN");
    expect(formatChatGptAuthError("zh", "token_exchange", "Country, region, or territory not supported")).toContain("系统代理");
    expect(formatChatGptAuthError("en", "token_exchange", "unsupported_country_region_territory")).toContain("supported region");
    expect(formatChatGptAuthError("zh", "missing_scope")).toContain("chatgpt.tokens.use.direct");
  });
});
