import appCloud from "../../../deploy/stable-web/app-cloud.json";

const SUPABASE_ORIGIN = "https://qplymrkgsnaaamxggwxw.supabase.co";
const ALLOWED_ROOTS = new Set(["auth", "rest", "functions"]);
const ALLOWED_AUTH_ENDPOINTS = new Set(["token", "signup", "logout", "recover", "verify", "user", "resend"]);

type FunctionContext = {
  request: Request;
  params: { path?: string | string[] };
};

export async function onRequest({ request, params }: FunctionContext) {
  const incomingUrl = new URL(request.url);
  const path = Array.isArray(params.path) ? params.path : [params.path || ""];
  const useNewCloud = path[0] === "web-app";
  if (useNewCloud && !appCloud.hosts.includes(incomingUrl.hostname)) {
    return new Response("Not found", { status: 404 });
  }
  const segments = useNewCloud ? path.slice(1) : path;
  if (segments.some(segment => segment === "." || segment === ".." || /[%\\/]/.test(segment))
    || !ALLOWED_ROOTS.has(segments[0])
    || segments[1] !== "v1"
    || (segments[0] === "auth" && !ALLOWED_AUTH_ENDPOINTS.has(segments[2]))
    || (segments[0] === "functions" && (segments.length !== 3 || segments[2] !== "ai-assistant"))) {
    return new Response("Not found", { status: 404 });
  }

  const upstreamUrl = new URL(`/${segments.map(encodeURIComponent).join("/")}`, useNewCloud ? appCloud.origin : SUPABASE_ORIGIN);
  upstreamUrl.search = incomingUrl.search;

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("cookie");
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ipcountry");
  headers.delete("cf-ray");
  headers.delete("x-forwarded-for");
  headers.delete("x-forwarded-host");
  headers.delete("x-forwarded-proto");

  const method = request.method.toUpperCase();
  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer(),
    redirect: "manual",
  });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.delete("set-cookie");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
