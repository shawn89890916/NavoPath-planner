interface Env {
  NAVO_MCP_BROKER: Fetcher;
  ASSETS: Fetcher;
}

const FORWARD_PREFIXES = [
  "/.well-known/oauth-authorization-server/mcp-connect",
  "/mcp-connect/",
];

function shouldForward(pathname: string): boolean {
  return FORWARD_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix,
  );
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  if (shouldForward(url.pathname)) {
    return context.env.NAVO_MCP_BROKER.fetch(context.request);
  }
  return context.env.ASSETS.fetch(context.request);
};
