type NamespaceLike = {
  idFromName(name: string): unknown;
  newUniqueId(): unknown;
  get(id: any, options?: any): object;
  jurisdiction?: (value: any) => NamespaceLike;
};

function encodePropsHeader(props: Record<string, unknown>) {
  const bytes = new TextEncoder().encode(JSON.stringify(props));
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
}

function wrapStub<TStub extends object>(stub: TStub, propsHeader?: string): TStub {
  let pendingInitializeRequest: unknown;
  let hasPendingInitializeRequest = false;
  let fetchCompleted = false;

  return new Proxy(stub, {
    get(target, property) {
      // getAgentByName -> PartyServer.getServerByName uses setName() to
      // initialize the DO before returning its stub. The following fetch()
      // is already an initialization entry point for a name-addressed DO.
      if (property === "setName") return async () => undefined;

      // McpAgent.serve persists a new initialize request before fetch().
      // Defer that storage write until after fetch() has run onStart(), because
      // onStart() replays any persisted initialize request to recover a session.
      if (property === "setInitializeRequest") {
        const originalSetInitializeRequest = Reflect.get(target, property, target) as (
          request: unknown,
        ) => Promise<void>;
        return async (request: unknown) => {
          if (!fetchCompleted) {
            pendingInitializeRequest = request;
            hasPendingInitializeRequest = true;
            return;
          }
          return originalSetInitializeRequest.call(target, request);
        };
      }

      if (property === "fetch" && (propsHeader !== undefined || hasPendingInitializeRequest)) {
        const originalFetch = Reflect.get(target, property, target) as (
          input: RequestInfo | URL,
          init?: RequestInit,
        ) => Promise<Response>;
        return async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = input instanceof Request && init === undefined ? input : new Request(input, init);
          const headers = new Headers(request.headers);
          if (propsHeader) headers.set("x-partykit-props", propsHeader);

          const initialize = pendingInitializeRequest;
          const pending = hasPendingInitializeRequest;
          pendingInitializeRequest = undefined;
          hasPendingInitializeRequest = false;
          const response = await originalFetch.call(target, new Request(request, { headers }));
          // Streamable HTTP tunnels POST through a WebSocket upgrade (101).
          const upgraded = headers.get("upgrade")?.toLowerCase() === "websocket";
          if (upgraded ? !response.webSocket : !response.ok) return response;
          if (pending) {
            const persist = Reflect.get(target, "setInitializeRequest", target) as (value: unknown) => Promise<void>;
            await persist.call(target, initialize);
          }
          fetchCompleted = true;
          return response;
        };
      }

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function wrapNamespace<TNamespace extends NamespaceLike>(namespace: TNamespace, propsHeader?: string): TNamespace {
  return new Proxy(namespace, {
    get(target, property) {
      if (property === "get") {
        return (id: unknown, options?: unknown) => wrapStub(target.get(id, options), propsHeader);
      }
      if (property === "jurisdiction" && typeof target.jurisdiction === "function") {
        return (value: unknown) => wrapNamespace(target.jurisdiction!(value), propsHeader);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * Defer the MCP-only PartyServer initialization RPC to the request fetch path.
 *
 * McpAgent.serve uses getAgentByName for each Streamable HTTP request. For a
 * name-addressed DO, getServerByName calls setName() only to ensure onStart()
 * has completed and deliver props. The subsequent Server.fetch() already
 * performs that initialization and accepts the same props through the
 * x-partykit-props header.
 *
 * The Streamable HTTP handler's pre-fetch initialize-request methods only
 * access storage. A new initialize request is buffered locally and persisted
 * immediately after fetch() has initialized the DO, preserving the ordering
 * required by McpAgent.onStart()'s handshake replay.
 */
export function withMcpPropsNamespace<TEnv extends { MCP_OBJECT: object }>(
  env: TEnv,
  props: Record<string, unknown> | undefined,
  method = "POST",
): TEnv {
  // DELETE calls _cf_scheduleDestroy directly, without a subsequent fetch.
  if (method !== "GET" && method !== "POST") return env;
  const namespace = env.MCP_OBJECT as NamespaceLike;
  const propsHeader = props === undefined ? undefined : encodePropsHeader(props);
  const wrappedNamespace = wrapNamespace(namespace, propsHeader);
  return new Proxy(env, {
    get(target, property, receiver) {
      if (property === "MCP_OBJECT") return wrappedNamespace;
      return Reflect.get(target, property, receiver);
    },
  });
}
