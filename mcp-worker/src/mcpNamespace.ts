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
  return new Proxy(stub, {
    get(target, property) {
      // McpAgent.serve calls getAgentByName before it calls stub.fetch().
      // The subsequent fetch is itself a PartyServer initialization entry point.
      if (property === "setName") return async () => undefined;

      if (property === "fetch" && propsHeader) {
        const originalFetch = Reflect.get(target, property, target) as (
          input: RequestInfo | URL,
          init?: RequestInit,
        ) => Promise<Response>;
        return (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          const headers = new Headers(request.headers);
          headers.set("x-partykit-props", propsHeader);
          return originalFetch.call(target, new Request(request, { headers }));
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
 * McpAgent.serve currently calls getAgentByName for each streamable HTTP
 * request. PartyServer's getServerByName performs a separate setName RPC
 * before the handler's later stub.fetch() call. The MCP handler only uses
 * that round-trip to initialize the Durable Object and deliver props.
 *
 * Skip the redundant RPC for this name-addressed binding and pass props on
 * the subsequent fetch using PartyServer's supported x-partykit-props
 * header. Server.fetch() reads that header and runs initialization itself.
 * The MCP handler's pre-fetch initialize-request helpers only access storage.
 */
export function withMcpPropsNamespace<TEnv extends { MCP_OBJECT: object }>(
  env: TEnv,
  props: Record<string, unknown> | undefined,
): TEnv {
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
