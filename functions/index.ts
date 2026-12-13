// Runtime API provided by Cloudflare Pages Functions.
interface RewriteElement {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string): void;
  append(content: string, options?: { html?: boolean }): void;
}
declare class HTMLRewriter {
  on(selector: string, handlers: { element(el: RewriteElement): void }): this;
  transform(response: Response): Response;
}

interface HomepageEnvironment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const canonical = "https://navopath.com/";
const titles = { zh: "NavoPath · 任务与时间轴工作台", en: "NavoPath · Tasks & Timeline Workspace" };
const descriptions = {
  zh: "在同一页挑任务、排时间、改日程。通过插件市场按需添加课表、快速收集等功能。",
  en: "Pick tasks, schedule them, and adjust your day on one page. Add tools like Class Timetable and Quick Capture from the plugin market.",
};

function isAppRequest(params: URLSearchParams) {
  return ["auth_callback", "code", "token_hash", "access_token", "error", "error_description"].some(key => params.has(key))
    || ["recovery", "signup"].includes(params.get("type") ?? "")
    || ["compactWindow", "widget", "widgetPopover"].some(key => params.get(key) === "1");
}

export async function onRequest({ request, env, next }: {
  request: Request;
  env: HomepageEnvironment;
  next: () => Promise<Response>;
}) {
  const url = new URL(request.url);
  const isNavigation = request.method === "GET" || request.method === "HEAD";
  if (url.hostname === "app.navopath.com") {
    if (!isNavigation || url.pathname !== "/") return next();
    const app = await env.ASSETS.fetch(new Request(new URL("/stable-app/", url), { method: request.method }));
    if (!app.ok || !app.headers.get("content-type")?.includes("text/html")) {
      return new Response("The stable web app is temporarily unavailable.", {
        status: 503, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
      });
    }
    const response = new Response(app.body, app);
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  }
  if (url.hostname === "404.navopath.com" && url.pathname === "/" && isNavigation) {
    const asset = await env.ASSETS.fetch(new Request(new URL("/404", url), { method: request.method }));
    const response = new Response(asset.body, { status: 404, headers: asset.headers });
    response.headers.set("X-Robots-Tag", "noindex");
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
  if (url.pathname !== "/" || isAppRequest(url.searchParams)
      || !isNavigation) return next();

  const preferred = request.headers.get("Accept-Language")?.split(",")[0]?.toLowerCase();
  const explicit = url.searchParams.get("lang");
  const lang = explicit === "zh" || explicit === "en" ? explicit : preferred?.startsWith("zh") ? "zh" : "en";
  const asset = await env.ASSETS.fetch(new Request(new URL("/promoted-site/", url), { method: request.method }));
  if (!asset.ok || !asset.headers.get("content-type")?.includes("text/html")) return next();

  const response = new Response(asset.body, asset);
  response.headers.delete("X-Robots-Tag");
  response.headers.delete("ETag");
  response.headers.delete("Content-Length");
  response.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  response.headers.append("Vary", "Accept-Language");
  if (request.method === "HEAD") return response;
  return new HTMLRewriter()
    .on("html", { element: el => { el.setAttribute("lang", lang === "zh" ? "zh-CN" : "en"); } })
    .on("title", { element: el => { el.setInnerContent(titles[lang]); } })
    .on('meta[name="description"]', { element: el => { el.setAttribute("content", descriptions[lang]); } })
    .on("head", { element: el => {
      const title = titles[lang].replaceAll("&", "&amp;");
      el.append([
        `<link rel="canonical" href="${canonical}">`,
        `<link rel="alternate" hreflang="zh-CN" href="${canonical}?lang=zh">`,
        `<link rel="alternate" hreflang="en" href="${canonical}?lang=en">`,
        `<link rel="alternate" hreflang="x-default" href="${canonical}">`,
        `<meta property="og:title" content="${title}">`,
        `<meta property="og:description" content="${descriptions[lang]}">`,
        `<meta property="og:url" content="${canonical}">`,
        `<meta property="og:image" content="${canonical}navopath-share.jpg">`,
      ].join(""), { html: true });
    } })
    .transform(response);
}
