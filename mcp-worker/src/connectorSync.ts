import { prepareTask, type ExternalTask } from "./connectorTasks.ts";
type Fields = { title: string; dueDate: string | null; completed: boolean };
type Mapping = {
  key: string;
  taskId: string;
  local: Fields | null;
  base: Fields | null;
};
type Conflict = {
  taskId: string;
  local: Fields;
  remote: Fields;
  fields: string[];
};
const keys = ["title", "dueDate", "completed"] as const;
const equal = (a: Fields, b: Fields) => keys.every((k) => a[k] === b[k]);
export const keyOf = (x: ExternalTask) =>
  JSON.stringify([x.source, x.externalId]);
export function reconcile(
  tasks: ExternalTask[],
  mapping: Mapping[],
  write: boolean,
  choice?: { taskId: string; prefer: string; local: Fields; remote: Fields },
) {
  const known = new Map(mapping.map((m) => [m.key, m]));
  const items: ReturnType<typeof prepareTask>[] = [],
    bases: { key: string; base: Fields }[] = [],
    updates: { taskId: string; before: Fields; after: Fields }[] = [],
    conflicts: Conflict[] = [],
    writes: {
      id: string;
      body?: Record<string, unknown>;
      action?: string;
      taskId: string;
      before: Fields;
    }[] = [];
  let blocked = 0,
    resolved = false;
  const seen = new Set<string>();
  for (const x of tasks) {
    const key = keyOf(x),
      m = known.get(key);
    if (seen.has(key)) continue;
    seen.add(key);
    const remote = {
      title: x.title,
      dueDate: x.dueDate || null,
      completed: !!x.completed,
    };
    if (!m) {
      if (x.completed) continue;
      if (!x.title.trim() || x.title.length > 300) {
        blocked++;
        continue;
      }
      const item = prepareTask(x);
      items.push(item);
      if (
        x.source === "Todoist" &&
        !x.protected &&
        (item.task as Fields).title === x.title
      )
        bases.push({ key, base: remote });
      continue;
    }
    if (!write || !m.local) continue;
    const { local, base, taskId } = m;
    if (
      x.protected ||
      !local.title.trim() ||
      local.title.length > 300 ||
      x.title.length > 300
    ) {
      blocked++;
      continue;
    }
    const after = { ...local },
      fields: string[] = [];
    const resolving =
      choice?.taskId === taskId &&
      equal(local, choice.local) &&
      equal(remote, choice.remote);
    for (const k of keys) {
      if (remote[k] === local[k]) continue;
      if (base && remote[k] === base[k]) continue;
      if (!base || local[k] !== base[k]) {
        fields.push(k);
        if (!resolving || choice?.prefer === "local") continue;
      }
      Object.assign(after, { [k]: remote[k] });
    }
    if (fields.length) {
      if (!resolving) {
        conflicts.push({ taskId, local, remote, fields });
        continue;
      }
      resolved = true;
    }
    if (!equal(after, remote)) {
      // Reopening a closed item and editing it need different ordering. Retry edits after reopening.
      if (writes.length >= 6 || (remote.completed && after.completed)) {
        blocked++;
        continue;
      }
      const body: Record<string, unknown> = {};
      if (after.title !== remote.title) body.content = after.title;
      if (after.dueDate !== remote.dueDate) {
        if (x.deadline) body.deadline_date = after.dueDate;
        else if (after.dueDate) body.due_date = after.dueDate;
        else body.due_string = "no date";
      }
      writes.push({
        taskId,
        before: local,
        id: x.externalId,
        body: Object.keys(body).length ? body : undefined,
        action:
          after.completed === remote.completed
            ? undefined
            : after.completed
              ? "close"
              : "reopen",
      });
    }
    if (!equal(after, local)) updates.push({ taskId, before: local, after });
    if (!base || !equal(after, base)) bases.push({ key, base: after });
  }
  return { items, bases, updates, conflicts, writes, blocked, resolved };
}
export async function writeTodoist(
  access: string,
  writes: ReturnType<typeof reconcile>["writes"],
  guard: (taskId: string, before: Fields) => Promise<void>,
) {
  for (const w of writes) {
    const send = async (path: string, body?: Record<string, unknown>) => {
      await guard(w.taskId, w.before);
      const r = await fetch(
        "https://api.todoist.com/api/v1/tasks/" +
          encodeURIComponent(w.id) +
          path,
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + access,
            "content-type": "application/json",
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(10000),
          redirect: "manual",
        },
      );
      if (!r.ok) throw Error("Todoist write failed");
    };
    if (w.action === "reopen") await send("/reopen");
    if (w.body) await send("", w.body);
    if (w.action === "close") await send("/close");
  }
}
