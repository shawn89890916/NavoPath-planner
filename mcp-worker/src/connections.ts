import {
  prepareTask,
  remote,
  readTasks,
  type Native,
} from "./connectorTasks.ts";

type Env = {
  GATEWAY_KEY: string;
  TOKEN_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
  ORIGIN: string;
  VERIFIED_PROVIDERS: string;
  TODOIST_ID?: string;
  TODOIST_SECRET?: string;
  FEISHU_ID?: string;
  FEISHU_SECRET?: string;
};
type Data = Record<string, any>;
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization,content-type",
  "access-control-allow-methods": "POST,OPTIONS",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
};
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers });
const encode = (s: string) => new TextEncoder().encode(s);
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const digest = async (s: string) =>
  hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encode(s))));
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
async function rpc(env: Env, op: string, args: Data) {
  const response = await fetch(
    env.SUPABASE_URL + "/rest/v1/rpc/navopath_connect_v1",
    {
      method: "POST",
      headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" },
      body: JSON.stringify({ gateway_key: env.GATEWAY_KEY, op, args }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw new Error("Connection storage unavailable");
  return JSON.parse((await response.text()) || "null");
}
function config(env: Env, p: Native) {
  const td = p === "todoist";
  const client_id = td ? env.TODOIST_ID : env.FEISHU_ID,
    client_secret = td ? env.TODOIST_SECRET : env.FEISHU_SECRET;
  if (
    !env.VERIFIED_PROVIDERS.split(",").includes(p) ||
    !client_id ||
    !client_secret ||
    !env.TOKEN_KEY
  )
    return;
  return {
    client_id,
    client_secret,
    redirect_uri: env.ORIGIN + "/callback/" + p,
  };
}
const enabled = (env: Env) =>
  (["feishu", "todoist"] as const).filter((p) => config(env, p));

async function vault(env: Env, uid: string, p: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", encode(env.TOKEN_KEY)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const additionalData = encode(uid + ":" + p);
  return {
    async seal(data: Data) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        encode(JSON.stringify(data)),
      );
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
    },
    async open(value: string) {
      const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
      const clear = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData },
        key,
        bytes.slice(12),
      );
      return JSON.parse(new TextDecoder().decode(clear));
    },
  };
}
async function exchange(env: Env, p: Native, grant: Record<string, string>) {
  const fields = { ...config(env, p), ...grant };
  const r =
    p === "todoist"
      ? await remote("https://api.todoist.com/oauth/access_token", {
          method: "POST",
          body: new URLSearchParams(fields),
        })
      : await remote("https://open.feishu.cn/open-apis/authen/v2/oauth/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(fields),
        });
  if (!r.access_token) throw new Error("Missing access token");
  return {
    access: r.access_token,
    refresh: r.refresh_token || grant.refresh_token,
    expires: r.expires_in ? Date.now() + r.expires_in * 1000 : 0,
  };
}
async function callback(env: Env, url: URL, p: Native) {
  const code = url.searchParams.get("code"),
    state = url.searchParams.get("state");
  if (!config(env, p) || !code || !state)
    return reply({ error: "Invalid authorization" }, 400);
  const args = { provider: p, digest: await digest(state) };
  const pending = await rpc(env, "check", args);
  if (!pending) return reply({ error: "Expired authorization" }, 400);
  const token = await exchange(env, p, {
    code,
    grant_type: "authorization_code",
  });
  const info = await remote(
    p === "todoist"
      ? "https://api.todoist.com/api/v1/user"
      : "https://open.feishu.cn/open-apis/authen/v1/user_info",
    { headers: { authorization: "Bearer " + token.access } },
  );
  const account = p === "todoist" ? info.id : info.data.open_id;
  if (!account) throw new Error("Account unavailable");
  await rpc(env, "authorize", {
    ...args,
    account: String(account),
    credential: await (await vault(env, pending.uid, p)).seal(token),
  });
  return new Response(
    "已授权，请返回 NavoPath 预览任务。 Return to NavoPath to preview tasks.",
    { headers: { ...headers, "content-type": "text/plain;charset=utf-8" } },
  );
}
async function sync(env: Env, link: Data, action: string, input: Data) {
  const { uid, provider, generation } = link;
  const args = { uid, provider, generation };
  const setup = action === "preview" || action === "confirm";
  const scope = setup ? input.scope : link.scope;
  if (!["dated", "all"].includes(scope))
    return reply({ error: "Preview required" }, 409);
  try {
    const cipher = await vault(env, uid, provider);
    let token = await cipher.open(link.credential);
    if (token.expires && token.expires < Date.now() + 120000) {
      if (!token.refresh) throw new Error("Authorization expired");
      token = await exchange(env, provider, {
        grant_type: "refresh_token",
        refresh_token: token.refresh,
      });
      await rpc(env, "token", {
        ...args,
        credential: await cipher.seal(token),
      });
    }
    const tasks = await readTasks(provider, token.access, scope);
    const fingerprint = await digest(
      JSON.stringify([generation, scope, input.project, tasks]),
    );
    if (action === "preview") return reply({ tasks, fingerprint });
    if (action === "confirm" && input.fingerprint !== fingerprint)
      return reply({ error: "Preview changed" }, 409);
    return reply(
      await rpc(env, "import", {
        ...args,
        ...(setup ? { scope, project: input.project } : {}),
        items: tasks.map(prepareTask),
      }),
    );
  } catch {
    await rpc(env, "error", args);
    return reply({ error: "Refresh failed" }, 502);
  }
}
export async function handle(request: Request, env: Env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  const match = url.pathname.match(/^\/callback\/(feishu|todoist)$/);
  if (match && request.method === "GET")
    return callback(env, url, match[1] as Native);
  if (request.method !== "POST") return reply({}, 405);
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply({}, 401);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({}, 415);
  if (Number(request.headers.get("content-length")) > 32768)
    return reply({}, 413);
  const reader = request.body?.getReader();
  if (!reader) return reply({}, 400);
  const decoder = new TextDecoder();
  let size = 0,
    raw = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 32768) {
      await reader.cancel();
      return reply({}, 413);
    }
    raw += decoder.decode(chunk.value, { stream: true });
  }
  let body: Data;
  try {
    body = JSON.parse(raw + decoder.decode());
    if (!body || Array.isArray(body) || typeof body !== "object")
      throw new Error();
  } catch {
    return reply({}, 400);
  }
  if (url.pathname === "/inbox") {
    if (!/^nvw_[a-f0-9]{64}$/.test(token)) return reply({}, 401);
    const link = await rpc(env, "hook", { digest: await digest(token) });
    if (!link) return reply({}, 401);
    if (link.limited) return reply({}, 429);
    let item;
    try {
      item = prepareTask(body as any);
    } catch {
      return reply({ error: "Invalid task" }, 400);
    }
    return reply(
      await rpc(env, "import", {
        uid: link.uid,
        provider: "webhook",
        generation: link.generation,
        items: [item],
      }),
    );
  }
  if (url.pathname !== "/manage") return reply({}, 404);
  const auth = await fetch(env.SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: env.SUPABASE_KEY, authorization: "Bearer " + token },
  });
  if (!auth.ok) return reply({}, 401);
  const { id: uid } = (await auth.json()) as { id: string };
  if (!uid) return reply({}, 401);
  const { action, provider: p, project } = body;
  const args = { uid, provider: p };
  if (action === "list")
    return reply({
      ...(await rpc(env, "list", { uid })),
      enabled: enabled(env),
    });
  if (action === "disconnect") return reply(await rpc(env, "disconnect", args));
  if (action === "rotate" && p === "webhook") {
    const secret = "nvw_" + random();
    await rpc(env, "rotate", {
      ...args,
      digest: await digest(secret),
      project,
    });
    return reply({ secret });
  }
  if (!enabled(env).includes(p)) return reply({}, 404);
  if (action === "authorize") {
    const state = random();
    await rpc(env, "begin", { ...args, digest: await digest(state) });
    const { client_id, redirect_uri } = config(env, p)!;
    const td = p === "todoist";
    const endpoint = td
      ? "https://app.todoist.com/oauth/authorize"
      : "https://accounts.feishu.cn/open-apis/authen/v1/authorize";
    return reply({
      url:
        endpoint +
        "?" +
        new URLSearchParams({
          client_id,
          redirect_uri,
          response_type: "code",
          scope: td ? "data:read" : "task:task:readonly offline_access",
          state,
        }),
    });
  }
  if (!["preview", "confirm", "refresh"].includes(action))
    return reply({}, 400);
  const link = await rpc(env, "get", args);
  return link ? sync(env, link, action, body) : reply({}, 404);
}
export default {
  async fetch(request: Request, env: Env) {
    try {
      return await handle(request, env);
    } catch {
      return reply({ error: "Connection unavailable" }, 503);
    }
  },
  async scheduled(_event: ScheduledController, env: Env) {
    for (const provider of enabled(env)) {
      const links = await rpc(env, "due", { provider });
      for (const link of links) await sync(env, link, "refresh", {});
    }
  },
};
