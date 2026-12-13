import { describe, expect, it, vi } from "vitest";
import { onRequest } from "../functions/index";

const route = (asset: Response) => ({
  env: { ASSETS: { fetch: vi.fn(async (_request: Request) => asset) } },
  next: vi.fn(async () => new Response("existing route")),
});
const app = "https://app.navopath.com";

describe("stable web app page", () => {
  it("serves the stable HTML at the existing app origin without redirecting", async () => {
    const context = route(new Response('<script src="/stable-app/assets/app.js"></script>', {
      headers: { "Content-Type": "text/html" },
    }));
    const response = await onRequest({ ...context, request: new Request(app + "/?view=week") });
    const [request] = context.env.ASSETS.fetch.mock.calls[0];
    expect(request.url).toBe(app + "/stable-app/");
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(response.headers.get("Location")).toBeNull();
    expect(await response.text()).toContain("/stable-app/assets/app.js");
    expect(context.next).not.toHaveBeenCalled();
  });

  it("preserves HEAD and ignores calls to other paths or methods", async () => {
    const context = route(new Response(null, { headers: { "Content-Type": "text/html" } }));
    await onRequest({ ...context, request: new Request(app + "/", { method: "HEAD" }) });
    expect(context.env.ASSETS.fetch.mock.calls[0][0].method).toBe("HEAD");
    await onRequest({ ...context, request: new Request(app + "/api/supabase/rest/v1/test") });
    await onRequest({ ...context, request: new Request(app + "/", { method: "POST" }) });
    expect(context.next).toHaveBeenCalledTimes(2);
  });

  it("does not silently fall back to another app if stable HTML is unavailable", async () => {
    const context = route(new Response("missing", { status: 404 }));
    const response = await onRequest({ ...context, request: new Request(app) });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(context.next).not.toHaveBeenCalled();
  });

  it("passes through the existing apex app and OAuth callback", async () => {
    const context = route(new Response("stable"));
    await onRequest({ ...context, request: new Request("https://navopath.com/app?auth_callback=recovery") });
    await onRequest({ ...context, request: new Request("https://navopath.com/?auth_callback=1") });
    expect(context.next).toHaveBeenCalledTimes(2);
    expect(context.env.ASSETS.fetch).not.toHaveBeenCalled();
  });
});
