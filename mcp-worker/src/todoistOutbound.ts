import { remote, type ExternalTask } from "./connectorTasks.ts";
export type OutboundTask = { id: string; title: string; dueDate: string | null; notes?: string; priority?: number };
export type OutboundRule = { projectId?: string; label?: string };
export const outboundPrefix = "NavoPath sync reference: ";
const endpoint = "https://api.todoist.com/api/v1";
const auth = (token: string) => ({ authorization: "Bearer " + token });
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,240}$/.test(id);
export const isOutboundEcho = (task: ExternalTask) =>
  task.source === "Todoist" &&
  !!task.notes?.match(/^NavoPath sync reference: [a-f0-9-]{36}$/);

export function outboundUuid(digest: string) {
  // Stable RFC 9562 custom UUID, scoped by workspace, provider account and local ID.
  return [digest.slice(0, 8), digest.slice(8, 12), "8" + digest.slice(13, 16),
    "8" + digest.slice(17, 20), digest.slice(20, 32)].join("-");
}
export const eligibleOutbound = (task: OutboundTask) =>
  (task.notes === undefined || (typeof task.notes === "string" && task.notes.length <= 3000)) &&
  (task.priority === undefined || [2,3,4].includes(task.priority)) &&
  typeof task.title === "string" && task.title.trim().length > 0 &&
  task.title.length <= 300 && (!task.dueDate || (
    /^\d{4}-\d\d-\d\d$/.test(task.dueDate) &&
    Number.isFinite(Date.parse(task.dueDate)) &&
    new Date(task.dueDate).toISOString().slice(0, 10) === task.dueDate
  ));

async function recoverRemoteId(token: string, marker: string) {
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const url = new URL(endpoint + "/tasks?limit=100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const result = await remote(url.href, { headers: auth(token) });
    const matched = result.results.find((task: { id: unknown; description?: string }) =>
      task.description === marker && validId(task.id));
    if (matched) return matched.id as string;
    if (!result.next_cursor) break;
    cursor = result.next_cursor;
  }
  throw Error("Todoist task may already exist; cannot recover its link");
}

export async function verifyTodoistDestination(token: string, projectId?: string) {
  if (!projectId) return "Todoist Inbox";
  if (!validId(projectId)) throw Error("Invalid Todoist project");
  const p = await remote(endpoint + "/projects/" + encodeURIComponent(projectId), { headers: auth(token) });
  // Do not send planner task data to a shared team or collaborator project.
  if (p.is_shared !== false || p.workspace_id || p.is_archived || p.is_deleted)
    throw Error("Choose a private Todoist project or Inbox");
  return typeof p.name === "string" ? p.name : "Todoist";
}

export async function createTodoistCounterpart(token: string, task: OutboundTask, rule: OutboundRule, id: string, allowCreate: boolean) {
  if (!eligibleOutbound(task)) throw Error("Invalid planner task");
  const marker = outboundPrefix + id;
  if (!allowCreate) return recoverRemoteId(token, marker);
  const result = await remote(endpoint + "/sync", {
    method: "POST",
    headers: auth(token),
    body: new URLSearchParams({ commands: JSON.stringify([{
      type: "item_add", uuid: id, temp_id: id,
      args: { content: task.title,
        ...(task.notes ? {description:task.notes} : {}),
        ...(task.priority ? {priority:task.priority} : {}),
        ...(rule.projectId ? { project_id: rule.projectId } : {}),
        ...(rule.label ? { labels: [rule.label] } : {}),
        ...(task.dueDate ? { due: { date: task.dueDate } } : {}) },
    }]) }),
  });
  if (result.sync_status?.[id] !== "ok") throw Error("Todoist task creation failed");
  const mapped = result.temp_id_mapping?.[id];
  return validId(mapped) ? mapped : recoverRemoteId(token, marker);
}
