export type ChatGptMcpConnectionStatus = "signed-out" | "unavailable" | "not-authorized" | "authorized";

type ChatGptMcpConfig = {
  resourceUrl: string;
  managementUrl: string;
  authOrigin: string;
};

function httpsUrl(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url : null;
  } catch { return null; }
}

/** Opt in only after the resource and first-party management page are both verified. */
export function chatGptMcpConfig(resource?: string, management?: string, auth?: string): ChatGptMcpConfig | null {
  const resourceUrl = httpsUrl(resource), managementUrl = httpsUrl(management), authUrl = httpsUrl(auth);
  if (!resourceUrl || resourceUrl.pathname !== "/mcp"
    || !managementUrl || managementUrl.pathname !== "/app/mcp/manage" || !authUrl || authUrl.pathname !== "/") return null;
  return { resourceUrl: resourceUrl.href, managementUrl: managementUrl.href, authOrigin: authUrl.origin };
}

export function configuredChatGptMcp() {
  return chatGptMcpConfig(import.meta.env.VITE_CHATGPT_MCP_RESOURCE_URL, import.meta.env.VITE_CHATGPT_MCP_MANAGEMENT_URL,
    import.meta.env.VITE_CHATGPT_MCP_AUTH_ORIGIN);
}

export function canManageChatGptMcpInApp(config: ChatGptMcpConfig | null, page: URL, activeAuthOrigin: string, desktop: boolean) {
  return !desktop && !!config && page.origin === new URL(config.managementUrl).origin && activeAuthOrigin === config.authOrigin;
}

export type ChatGptMcpActions = {
  status: (signal?: AbortSignal) => Promise<ChatGptMcpConnectionStatus>;
  disconnect: (signal?: AbortSignal) => Promise<ChatGptMcpConnectionStatus>;
};

/** Called only by the matching first-party cloud API. Never send the app session to the MCP resource. */
export function createChatGptMcpActions(
  page: URL,
  readSession: () => Promise<{ accessToken: string; isCurrent: () => boolean } | null>,
  send: typeof fetch,
): ChatGptMcpActions {
  async function request(disconnect: boolean, signal?: AbortSignal): Promise<ChatGptMcpConnectionStatus> {
    const session = await readSession();
    signal?.throwIfAborted();
    if (!session || !session.isCurrent()) return "signed-out";
    const { accessToken } = session;
    const timeout = AbortSignal.timeout(10_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    async function call(path: string, method: "GET" | "POST") {
      return send(new URL(path, page.origin), {
        method, signal: requestSignal, cache: "no-store", credentials: "omit", redirect: "error",
        headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
      } as RequestInit & { cache: "no-store" });
    }
    function failure(response: Response): ChatGptMcpConnectionStatus {
      if (response.status === 401) return "signed-out";
      if (response.status === 403 || response.status === 404) return "unavailable";
      throw new Error("ChatGPT MCP management unavailable");
    }
    if (disconnect) {
      const result = await call("/mcp-connect/disconnect", "POST");
      if (!session.isCurrent()) return "signed-out";
      if (!result.ok) return failure(result);
    }
    const result = await call("/mcp-connect/status", "GET");
    if (!session.isCurrent()) return "signed-out";
    if (!result.ok) return failure(result);
    const body: unknown = await result.json();
    if (!session.isCurrent()) return "signed-out";
    if (body && typeof body === "object" && "enabled" in body) {
      if (body.enabled === false) return "unavailable";
      if (body.enabled === true && "authorized" in body && typeof body.authorized === "boolean") {
        return body.authorized ? "authorized" : "not-authorized";
      }
    }
    throw new Error("ChatGPT MCP management returned an invalid status");
  }
  return { status: (signal) => request(false, signal), disconnect: (signal) => request(true, signal) };
}
