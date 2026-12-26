import { WorkerEntrypoint } from "cloudflare:workers";
import worker, { db, type Env } from "./index";
import { executePrivatePlanner, type PlannerGrant } from "./plannerPrivate";
export { NavoPathMCP } from "./index";

const project = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const api = /^\/api\/super-productivity\/(exchange|snapshot|state|confirm|pause|resolve|restore|revoke)$/;
const feed = /^\/calendar\/(nvc_[a-f0-9]{64}(-history)?|nvh_[0-9a-f-]{36}_[0-9a-f]{64}-history)\.ics$/;

export class McpTaskDataEntrypoint extends WorkerEntrypoint<Env> {
  async execute(grant: PlannerGrant, operation: unknown, mode: "fresh" | "reconcile") {
    if (this.env.SCOPED_OAUTH_DATA_ENABLED !== "enabled") {
      throw new Error("Unavailable");
    }
    return executePrivatePlanner(
      this.env.SUPABASE_URL,
      (path, init) => db(this.env, path, init),
      grant,
      operation,
      mode,
    );
  }
}

// No queue, cron, assistant, Sync Bridge or fallback to a second project.
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (url.protocol !== "https:") return new Response("HTTPS required", { status: 403 });
    if (env.CONNECTIONS_ONLY !== "true" || env.SUPABASE_URL !== project || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return new Response("Gateway not configured", { status: 503 });
    }
    if (path === "/.well-known/caldav") return Response.redirect(new URL("/caldav/", url).href, 307);
    if (!["/mcp", "/mcp/oauth-protected-resource", "/.well-known/oauth-protected-resource",
      "/api/task-split", "/calendar/history-link", "/caldav"].includes(path)
      && !path.startsWith("/caldav/") && !api.test(path) && !feed.test(path)) {
      return new Response("Not found", { status: 404 });
    }
    return worker.fetch(request, env, ctx);
  },
};
