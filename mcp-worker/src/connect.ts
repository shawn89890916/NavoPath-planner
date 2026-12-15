import worker from "./index";
export { NavoPathMCP } from "./index";

const project = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const api = /^\/api\/super-productivity\/(exchange|snapshot|state|confirm|pause|resolve|restore|revoke)$/;
const feed = /^\/calendar\/(nvc_[a-f0-9]{64}(-history)?|nvh_[0-9a-f-]{36}_[0-9a-f]{64}-history)\.ics$/;

// No queue, cron, assistant, Sync Bridge or fallback to a second project.
export default {
  async fetch(request: Request, env: Parameters<typeof worker.fetch>[1], ctx: ExecutionContext) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (url.protocol !== "https:") return new Response("HTTPS required", { status: 403 });
    if (env.CONNECTIONS_ONLY !== "true" || env.SUPABASE_URL !== project || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return new Response("Gateway not configured", { status: 503 });
    }
    if (path === "/.well-known/caldav") return Response.redirect(new URL("/caldav/", url).href, 307);
    if (!["/mcp", "/mcp/oauth-protected-resource", "/.well-known/oauth-protected-resource",
      "/calendar/history-link", "/caldav"].includes(path)
      && !path.startsWith("/caldav/") && !api.test(path) && !feed.test(path)) {
      return new Response("Not found", { status: 404 });
    }
    return worker.fetch(request, env, ctx);
  },
};
