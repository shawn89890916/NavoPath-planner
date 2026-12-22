import { previewTaskOperations } from "./cloudAssistant.ts";

export interface ExternalTask {
  externalId: string;
  title: string;
  dueDate?: string;
  completed?: boolean;
  protected?: boolean;
  deadline?: boolean;
  source?: string;
  url?: string;
  notes?: string;
  priority?: number;
  plannedForDate?: string;
}
export function prepareTask(input: ExternalTask) {
  const { externalId, title, dueDate, source = "Webhook", url, notes } = input;
  if (
    typeof externalId !== "string" ||
    !externalId.trim() ||
    externalId.length > 240 ||
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 300 ||
    typeof source !== "string" ||
    !source.trim() ||
    source.length > 80 ||
    (notes !== undefined &&
      (typeof notes !== "string" || notes.length > 3000)) ||
    (url !== undefined &&
      (typeof url !== "string" ||
        url.length > 800 ||
        !/^https:\/\/[^\s]+$/i.test(url) ||
        !new URL(url).hostname)) ||
    (dueDate !== undefined &&
      (typeof dueDate !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(dueDate) ||
        !Number.isFinite(Date.parse(dueDate)) ||
        new Date(dueDate).toISOString().slice(0, 10) !== dueDate))
  )
    throw new Error("Invalid task");
  const result = previewTaskOperations({ tasks: [] }, [
    {
      type: "create_task",
      title,
      dueDate,
      notes: [source, url, notes].filter(Boolean).join("\n"),
    },
  ]);
  const task = result.changes[0]?.after as RecordData | undefined;
  if (!task) throw new Error("Invalid task");
  if (source === "Todoist") {
    // Keep provenance in imports. Never append it to user-authored text.
    task.notes = notes ?? "";
    task.priority = input.priority === 4 ? "high" : input.priority === 3 ? "medium" : input.priority === 2 ? "low" : null;
    if (input.plannedForDate && /^\d{4}-\d{2}-\d{2}$/.test(input.plannedForDate)
        && Number.isFinite(Date.parse(input.plannedForDate))
        && new Date(input.plannedForDate).toISOString().slice(0,10) === input.plannedForDate)
      task.plannedForDate = input.plannedForDate;
  }
  return {
    externalId: JSON.stringify([source.trim(), externalId.trim()]),
    task,
  };
}

export type Native = "feishu" | "todoist";
type RecordData = Record<string, any>;
export function normalizeTask(
  provider: Native,
  item: RecordData,
): ExternalTask {
  if (provider === "todoist")
    return {
      externalId: item.id,
      title: item.content,
      source: "Todoist",
      priority: item.priority,
      plannedForDate: item.deadline && item.due?.date ? item.due.date.slice(0,10) : undefined,
      notes: item.description?.slice(0, 3000),
      url:
        item.url ||
        "https://app.todoist.com/app/task/" + encodeURIComponent(item.id),
      dueDate: (item.deadline?.date || item.due?.date)?.slice(0, 10),
    };
  const timestamp = Number(item.due?.timestamp);
  return {
    externalId: item.guid,
    title: item.summary,
    source: "飞书 / Feishu",
    notes: item.description?.slice(0, 3000),
    url:
      item.url ||
      "https://applink.feishu.cn/client/todo/detail?guid=" +
        encodeURIComponent(item.guid),
    dueDate: timestamp
      ? new Date(timestamp + 28800000).toISOString().slice(0, 10)
      : undefined,
  };
}

export async function remote(url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    // Workers support manual/follow only. Non-2xx responses below reject redirects without forwarding credentials.
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("Provider unavailable");
  const body = (await response.json()) as RecordData;
  if (body.error || body.code) throw new Error("Authorization required");
  return body;
}
export async function readTasks(
  provider: Native,
  access: string,
  scope: string,
  rule: RecordData = {},
  completed = false,
) {
  const tasks: ExternalTask[] = [];
  let cursor = "";
  const td = provider === "todoist";
  for (let page = 0; page < 10; page++) {
    const url = new URL(
      td
        ? "https://api.todoist.com/api/v1/tasks?limit=100"
        : "https://open.feishu.cn/open-apis/task/v2/tasks?type=my_tasks&completed=false&page_size=100",
    );
    if (td && completed) {
      url.pathname += "/completed/by_completion_date";
      url.searchParams.set(
        "since",
        new Date(Date.now() - 89 * 86400000).toISOString(),
      );
      url.searchParams.set("until", new Date().toISOString());
    }
    if (cursor) url.searchParams.set(td ? "cursor" : "page_token", cursor);
    const r = await remote(url.href, {
      headers: { authorization: "Bearer " + access },
    });
    for (const item of td
      ? completed
        ? r.items
        : r.results
      : (r.data.items ?? [])) {
      if (
        td &&
        ((rule.projectId && item.project_id !== rule.projectId) ||
          (rule.label && !item.labels?.includes(rule.label)))
      )
        continue;
      const task = normalizeTask(provider, item);
      if (td) {
        task.completed = completed;
        task.deadline = !!item.deadline;
        task.protected = !!(
          item.due?.is_recurring ||
          item.due?.datetime ||
          item.due?.date?.includes("T") ||
          item.parent_id ||
          item.content.length > 300 ||
          (item.deadline && item.due)
        );
      }
      if (scope === "all" || task.dueDate) tasks.push(task);
    }
    cursor = td ? r.next_cursor : r.data.has_more && r.data.page_token;
    if (!cursor) return tasks;
  }
  throw new Error("Too many tasks");
}
