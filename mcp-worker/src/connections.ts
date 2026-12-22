import {admit} from "./resourceMeter.ts";
import { privateTodoistDb, type PrivateTodoist, type PrivateTodoistBinding } from "./privateTodoistDb.ts";
import { keyProviders, identify, readIssues } from "./providerTasks.ts";
import { keyOf, reconcile, writeTodoist } from "./connectorSync.ts";
import { createTodoistCounterpart, eligibleOutbound, isOutboundEcho, outboundUuid, verifyTodoistDestination, type OutboundTask } from "./todoistOutbound.ts";
import {
  prepareTask,
  remote,
  readTasks,
  type Native,
} from "./connectorTasks.ts";

type Env = {
  RESOURCE_MONITOR?: string;
  TODOIST_OUTBOUND_DB?: PrivateTodoistBinding;
  TODOIST_OUTBOUND_ENABLED?: string;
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
const todoistExportAvailable = (env: Env) => env.TODOIST_OUTBOUND_ENABLED === "1" && Boolean(env.TODOIST_OUTBOUND_DB?.connectionString);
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
    env.SUPABASE_URL + "/rest/v1/rpc/navopath_connect_v2",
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
const enabled = (env: Env) => [
  ...(["feishu", "todoist"] as const).filter((p) => config(env, p)),
  ...(env.TOKEN_KEY ? keyProviders : []),
];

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
    granted: String(r.scope).split(/[\s,]+/).includes("data:read_write"),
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
    granted: token.granted,
    credential: await (await vault(env, pending.uid, p)).seal(token),
  });
  return new Response(
    "已授权，请返回 NavoPath 预览任务。 Return to NavoPath to preview tasks.",
    { headers: { ...headers, "content-type": "text/plain;charset=utf-8" } },
  );
}
async function sync(env: Env, link: Data, action: string, input: Data,
  manual?: { verifiedUid: string; outboundDb: PrivateTodoist }) {
  const { uid, provider, generation } = link;
  const outbound = action === "exportPreview" || action === "exportConfirm";
  if (outbound && (!manual || manual.verifiedUid !== uid)) return reply({}, 403);
  if (outbound && !todoistExportAvailable(env)) return reply({ error: "Connection unavailable" }, 503);
  const claim = await rpc(env, "claim", { uid, provider, generation });
  if (!claim) return reply({ error: "Busy or paused" }, 409);
  const args = { uid, provider, generation, lease: claim.lease };
  let finished = false,
    problem: string | undefined;
  try {
    const cipher = await vault(env, uid, provider);
    let token = await cipher.open(claim.credential);
    if (token.expires && token.expires < Date.now() + 120000) {
      if (!token.refresh) throw Error("Authorization expired");
      token = await exchange(env, provider, {
        grant_type: "refresh_token",
        refresh_token: token.refresh,
      });
      await rpc(env, "saveToken", {
        ...args,
        credential: await cipher.seal(token),
      });
    }
    if (action === "options" && provider === "todoist") {
      const projects = [];
      let cursor = "";
      for (let i = 0; i < 10; i++) {
        const r = await remote(
          "https://api.todoist.com/api/v1/projects?limit=100" +
            (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
          { headers: { authorization: "Bearer " + token.access } },
        );
        projects.push(
          ...r.results.map((p: Data) => ({ id: p.id, title: p.name })),
        );
        if (!r.next_cursor) return reply({ projects });
        cursor = r.next_cursor;
      }
      throw Error("Too many projects");
    }
    if (action === "exportPreview" || action === "exportConfirm") {
      if (provider !== "todoist" || !claim.writable || !token.granted || !claim.scope || !claim.rule?.write)
        return reply({ error: "Authorization required" }, 403);
      const db = (op: "preview" | "reserve" | "link", data: Data = {}) =>
        manual!.outboundDb(env.TODOIST_OUTBOUND_DB!, { uid: manual!.verifiedUid, generation, lease: claim.lease }, op, data);
      const rule = claim.rule;
      const projectId = typeof rule.projectId === "string" ? rule.projectId : "";
      const label = typeof rule.label === "string" ? rule.label : "";
      const details = (task: OutboundTask) => [
        ...(task.notes !== undefined || task.priority !== undefined ? [task.notes ?? null, task.priority ?? null] : []),
      ];
      const fingerprint = (task: OutboundTask) =>
        digest(JSON.stringify([generation, claim.account, projectId, label, task.id, task.title, task.dueDate, ...details(task)]));
      if (action === "exportPreview") {
        const destination = await verifyTodoistDestination(token.access, projectId);
        const page = input.exportPage;
        const project = input.exportProject;
        if (page !== undefined && (!Number.isSafeInteger(page) || page<0 || page>100000 ||
          (project !== undefined && (typeof project !== "string" || project.length>240)))) return reply({},400);
        const selection = await db("preview", {page,project});
        const candidates = ((Array.isArray(selection) ? selection : selection.tasks) as OutboundTask[]).filter(task => eligibleOutbound(task) && (claim.scope !== "dated" || !!task.dueDate));
        return reply({
          exportDestination: destination,
          ...(selection.groups ? {exportGroups:selection.groups,exportPage:page,exportProject:project} : {}),
          exportTasks: await Promise.all(candidates.map(async (task) =>
            ({ ...task, fingerprint: await fingerprint(task) }))),
        });
      }
      const task = input.exportTask as OutboundTask | undefined;
      if (!task || typeof task.id !== "string" || !task.id || task.id.length > 240 ||
          (task.dueDate !== null && typeof task.dueDate !== "string") ||
          !eligibleOutbound(task) || (claim.scope === "dated" && !task.dueDate) || typeof input.fingerprint !== "string")
        return reply({ error: "Invalid task" }, 400);
      if (input.fingerprint !== await fingerprint(task))
        return reply({ error: "Preview changed" }, 409);
      await verifyTodoistDestination(token.access, projectId);
      const snapshot = await digest(JSON.stringify([projectId, label, task.id, task.title, task.dueDate, ...details(task)]));
      const reservation = await db("reserve", {
        taskId: task.id, expected: { id: task.id, title: task.title, dueDate: task.dueDate, notes: task.notes, priority: task.priority }, snapshot,
      });
      if (reservation.reservation !== "ok")
        return reply({ error: "Preview changed" }, 409);
      const id = outboundUuid(await digest(JSON.stringify(["navopath-todoist-export", uid, claim.account, ...(claim.workspace_id ? [claim.workspace_id] : []), task.id])));
      const externalId = await createTodoistCounterpart(token.access, task, { projectId, label }, id, reservation.allowCreate === true);
      const result = await db("link", {
        externalId, taskId: task.id, snapshot,
      });
      if (!result.linked) return reply({ error: "Mapping conflict" }, 409);
      return reply({ exported: 1 });
    }
    const setup = action === "preview" || action === "confirm";
    const scope = setup ? input.scope : claim.scope;
    if (!["all", "dated"].includes(scope))
      return reply({ error: "Preview required" }, 409);
    const raw = setup ? input.rule : claim.rule;
    const rule =
      provider === "todoist"
        ? {
            projectId: String(raw?.projectId || ""),
            label: String(raw?.label || "").trim(),
            write: raw?.write === true,
          }
        : {};
    if (rule.write && !claim.writable)
      return reply({ error: "Authorization required" }, 403);
    let tasks = keyProviders.includes(provider)
      ? (await readIssues(provider, token.access, claim.account)).filter(
          (x) => scope === "all" || x.dueDate,
        )
      : await readTasks(provider, token.access, scope, rule);
    const known = new Set(claim.mapping.map((m: Data) => m.key));
    const uncertain = new Set((claim.unresolved || []).map((x:Data) => JSON.stringify([x.title,x.dueDate || null])));
    tasks = tasks.filter((x) => known.has(keyOf(x)) || (!isOutboundEcho(x) && !uncertain.has(JSON.stringify([x.title,x.dueDate || null]))));
    if (setup) {
      tasks.sort((a, b) => a.externalId.localeCompare(b.externalId));
      const preview = tasks.map((x) => ({ ...x, known: known.has(keyOf(x)) }));
      const fingerprint = await digest(
        JSON.stringify([generation, scope, rule, input.project, preview]),
      );
      if (action === "preview") return reply({ tasks: preview, fingerprint });
      if (input.fingerprint !== fingerprint)
        return reply({ error: "Preview changed" }, 409);
    } else if (rule.write && known.size) {
      tasks.push(
        ...(await readTasks("todoist", token.access, scope, rule, true)),
      );
    }
    tasks = tasks.filter((x) => known.has(keyOf(x)) || (!isOutboundEcho(x) && !uncertain.has(JSON.stringify([x.title,x.dueDate || null]))));
    const { writes, resolved, ...plan } = reconcile(
      tasks,
      claim.mapping,
      !setup && !!rule.write,
      action === "resolve" ? input.choice : undefined,
    );
    if (action === "resolve" && !resolved)
      return reply({ error: "Conflict changed" }, 409);
    await writeTodoist(token.access, writes, async (taskId, before) => {
      await rpc(env, "guard", { ...args, taskId, before });
    });
    const result = await rpc(env, "finish", {
      ...args,
      ...plan,
      written: writes.length,
      ...(setup ? { scope, project: input.project, rule } : {}),
    });
    finished = true;
    return reply(result);
  } catch {
    if (action !== "exportPreview" && action !== "exportConfirm") problem = "refresh";
    return reply({ error: "Refresh failed" }, 502);
  } finally {
    if (!finished) await rpc(env, "release", { ...args, problem });
  }
}
export async function handle(request: Request, env: Env, outboundDb: PrivateTodoist = privateTodoistDb) {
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
    if (link.limited || !await admit(env,link.uid,"webhook")) return reply({}, 429);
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
  if (!["disconnect","pause"].includes(action) && !await admit(env,uid,"connector")) return reply({},429);
  const workspaceId = body.workspaceId;
  if (workspaceId != null && (typeof workspaceId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(workspaceId))) return reply({},400);
  const args = { uid, provider: p, ...(workspaceId ? {workspaceId} : {}) };
  if (action === "list")
    return reply({
      ...(await rpc(env, "list", workspaceId ? {uid, workspaceId} : {uid})),
      enabled: enabled(env),
      todoistExportAvailable: enabled(env).includes("todoist") && todoistExportAvailable(env),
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
  if (action === "pause" && typeof body.paused === "boolean")
    return reply(await rpc(env, "pause", { ...args, paused: body.paused }));
  if (action === "bind" && keyProviders.includes(p)) {
    const account = await identify(
      p,
      body.access,
      String(body.sourceId || "").replaceAll("-", ""),
    );
    if (!account) return reply({}, 400);
    const credential = await (
      await vault(env, uid, p)
    ).seal({ access: body.access });
    return reply(
      await rpc(env, "bind", { ...args, account: String(account), credential }),
    );
  }
  if (action === "authorize" && !keyProviders.includes(p)) {
    const write = p === "todoist" && body.write === true;
    const state = random();
    await rpc(env, "begin", { ...args, write, ...(body.resolveDuplicate === true ? {resolveDuplicate:true} : {}), digest: await digest(state) });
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
          scope: td
            ? write
              ? "data:read_write"
              : "data:read"
            : "task:task:readonly offline_access",
          state,
        }),
    });
  }
  if (!["preview", "confirm", "refresh", "resolve", "options", "exportPreview", "exportConfirm"].includes(action))
    return reply({}, 400);
  const link = await rpc(env, "get", args);
  return link ? sync(env, link, action, body, { verifiedUid: uid, outboundDb }) : reply({}, 404);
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
      for (const link of links) if(await admit(env,link.uid,"scheduled")) await sync(env, link, "refresh", {});
    }
  },
};
