import { describe, expect, it, vi } from "vitest";
import { canManageChatGptMcpInApp, chatGptMcpConfig, createChatGptMcpActions } from "./mcpChatGptConnection";

const resource = "https://resource.example.test/mcp";
const management = "https://app.example.test/app/mcp/manage";
const auth = "https://auth.example.test";
const page = new URL("https://app.example.test/app?untrusted=parameter");
const data = (authorized: boolean) => Response.json({ enabled: true, authorized });
function subject() {
  return { accessToken: "fixture-only", isCurrent: () => true };
}

describe("ChatGPT MCP opt-in", () => {
  it("requires an HTTPS resource, browser management, and active auth origin", () => {
    const config = chatGptMcpConfig(resource, management, auth);
    expect(config).toEqual({ resourceUrl: resource, managementUrl: management, authOrigin: auth });
    expect(chatGptMcpConfig()).toBeNull();
    expect(chatGptMcpConfig(resource, management, undefined)).toBeNull();
    expect(chatGptMcpConfig("https://connect.navopath.com/mcp", management, auth)?.resourceUrl).toBe("https://connect.navopath.com/mcp");
    expect(chatGptMcpConfig("http://resource.example.test/mcp", management, auth)).toBeNull();
    expect(chatGptMcpConfig(resource + "?invite=secret", management, auth)).toBeNull();
    expect(chatGptMcpConfig(resource, management + "#untrusted", auth)).toBeNull();
    expect(chatGptMcpConfig(resource, "https://user@app.example.test/app/mcp/manage", auth)).toBeNull();
    expect(chatGptMcpConfig(resource, management, auth + "/tenant")).toBeNull();
    expect(chatGptMcpConfig(resource + "/not-mcp", management, auth)).toBeNull();
    expect(chatGptMcpConfig(resource, "https://app.example.test/manage", auth)).toBeNull();
  });
  it("allows native to open management externally but reserves session management for the right app origin", () => {
    const config = chatGptMcpConfig(resource, management, auth);
    expect(canManageChatGptMcpInApp(config, page, auth, false)).toBe(true);
    expect(canManageChatGptMcpInApp(config, page, auth, true)).toBe(false);
    expect(canManageChatGptMcpInApp(config, new URL(resource), auth, false)).toBe(false);
    expect(canManageChatGptMcpInApp(config, new URL("file:///app/index.html"), auth, true)).toBe(false);
    expect(canManageChatGptMcpInApp(config, page, "https://legacy.example.test", false)).toBe(false);
    expect(canManageChatGptMcpInApp(null, page, auth, false)).toBe(false);
  });
});

describe("ChatGPT MCP same-origin management", () => {
  it("sends only a first-party session to same-origin paths, never follows redirects or supplies account IDs", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(data(true)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(data(false));
    const actions = createChatGptMcpActions(page, async () => subject(), send);
    await expect(actions.status()).resolves.toBe("authorized");
    await expect(actions.disconnect()).resolves.toBe("not-authorized");
    expect(send.mock.calls.map(([url, init]) => [(url as URL).href, init?.method])).toEqual([
      ["https://app.example.test/mcp-connect/status", "GET"],
      ["https://app.example.test/mcp-connect/disconnect", "POST"],
      ["https://app.example.test/mcp-connect/status", "GET"],
    ]);
    for (const [, init] of send.mock.calls) {
      expect(init).toMatchObject({ credentials: "omit", cache: "no-store", redirect: "error", headers: { Authorization: "Bearer fixture-only", Accept: "application/json" } });
      expect(init).not.toHaveProperty("body");
    }
  });
  it("does not issue a request without a current session and does not show stale authorization after account changes", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(data(true));
    const missing = createChatGptMcpActions(page, async () => null, send);
    await expect(missing.status()).resolves.toBe("signed-out");
    await expect(missing.disconnect()).resolves.toBe("signed-out");
    expect(send).not.toHaveBeenCalled();
    let current = true;
    const changed = createChatGptMcpActions(page, async () => ({ ...subject(), isCurrent: () => current }), async () => {
      current = false;
      return data(true);
    });
    await expect(changed.status()).resolves.toBe("signed-out");
  });
  it("cancels before sending if the panel was closed while the session was loading", async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>();
    const actions = createChatGptMcpActions(page, async () => { controller.abort(); return subject(); }, fetch);
    await expect(actions.status(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("separates unavailable, unsigned, and outage responses without inventing success", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ enabled: false, authorized: true })).mockResolvedValueOnce(Response.json({ enabled: true, authorized: "true" }))
      .mockResolvedValueOnce(new Response("private diagnostics", { status: 503 }));
    const actions = createChatGptMcpActions(page, async () => subject(), send);
    await expect(actions.status()).resolves.toBe("signed-out");
    await expect(actions.status()).resolves.toBe("unavailable");
    await expect(actions.status()).resolves.toBe("unavailable");
    await expect(actions.status()).rejects.toThrow("invalid status");
    await expect(actions.status()).rejects.toThrow("management unavailable");
  });
});
