import { selectedSpace } from "./workspaceScope";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publishedDesktopCloud } from "./desktopCloudConfig";
export const CONNECTION_ORIGIN =
  "https://navopath-connections.shawn89890916.workers.dev";
import type { ConnectionRequest } from "./connectionTypes";
export type { ConnectionRequest, ConnectionLink, ConnectionResponse } from "./connectionTypes";
export async function reviewTaskSplit(
  supabase: SupabaseClient,
  owner: string,
  request: import("../shared/taskSplit").SplitRequest,
  origin: string,
  isCurrent: (space: string) => boolean,
) {
  const space = request.workspaceId === "default" ? "" : request.workspaceId;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || session.user.id !== owner || !isCurrent(space)) throw new Error("Workspace changed");
  const response = await fetch(origin + "/api/task-split", {
    method: "POST", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(30000),
    headers: { Authorization: "Bearer " + session.access_token, "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(response.status === 409 ? "PROFILE_REVISION_CONFLICT" : "Split request failed");
  const result = await response.json();
  if (!isCurrent(space)) throw new Error("Workspace changed");
  return result;
}

export async function requestConnection(
  payload: ConnectionRequest,
  userId: string,
  supabase: SupabaseClient,
  upstreamOrigin: string,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (
    !session ||
    (payload.expectedOwner !== undefined && payload.expectedOwner !== userId) ||
    session.user.id !== userId ||
    upstreamOrigin !== publishedDesktopCloud.origin
  )
    throw new Error("Cloud account required");

  const response = await fetch(CONNECTION_ORIGIN + "/manage", {
    method: "POST",
    headers: {
      authorization: "Bearer " + session.access_token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...payload, expectedOwner: undefined, workspaceId: selectedSpace(userId) || undefined }),
    signal: AbortSignal.timeout(30000),
    redirect: "error",
    credentials: "omit",
  });
  if (!response.ok)
    throw new Error(
      response.status === 409 ? "PREVIEW_CHANGED" : "Connection unavailable",
    );
  return response.json();
}

export async function requestSuperProductivitySync(
  path: string,
  method: string,
  body: unknown,
  supabase: SupabaseClient,
  endpoint: string,
) {
  if (
    !(
      /^\/state(?:\?(?:pairId=[0-9a-f-]{36}(?:&knownStateRevision=[0-9]{1,18})?|knownStateRevision=[0-9]{1,18}))?$/i.test(
        path,
      ) && method === "GET"
    ) &&
    !(
      /^\/(snapshot|confirm|resolve|restore|revoke|pause)$/.test(path) &&
      method === "POST"
    )
  )
    throw new Error("Invalid synchronization endpoint");
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.access_token)
    throw new Error("Sign in to NavoPath Cloud to manage this connection");
  const response = await fetch(
    `${endpoint.replace(/\/mcp\/?$/, "")}/api/super-productivity${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${sessionData.session.access_token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
      redirect: "error",
    },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      result.error || `Connection request failed (${response.status})`,
    );
  return result;
}

export async function getCalendarHistoryToken(
  userId: string,
  supabase: SupabaseClient,
  calendar: string,
) {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session || data.session.user.id !== userId)
    throw new Error("Sign in to NavoPath");
  const endpoint = new URL(calendar);
  endpoint.pathname =
    endpoint.pathname.replace(/\/mcp\/?$/, "").replace(/\/$/, "") +
    "/calendar/history-link";
  endpoint.search = "";
  endpoint.hash = "";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + data.session.access_token },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      result?.error || "Calendar request failed (" + response.status + ")",
    );
  if (
    typeof result?.token !== "string" ||
    !/^nvh_[0-9a-f-]{36}_[0-9a-f]{64}$/.test(result.token)
  )
    throw new Error("Invalid calendar history response");
  return result.token;
}
