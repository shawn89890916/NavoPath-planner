import { z } from "zod";
import { previewTaskOperations } from "./cloudAssistant.ts";

export const CANONICAL_RESOURCE = "https://connect.navopath.com/mcp";
export const CANONICAL_ISSUER = "https://mcp-beta.navopath.com/mcp-connect";
export const PLANNER_SCOPE = "planner:tasks-schedule";

const SUPABASE_PROJECT_URL = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const SCOPED_USER_ID = /^qbfqiruwgyaxbzdyshdf_([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SafeId = z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/);
const Title = z.string().trim().min(1).max(300);
const Notes = z.string().max(10_000);
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9._:-]{8,220}$/);
const QuarterHourTime = z.string().regex(/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/);

export const PlannerOperationSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("list_tasks"),
    completed: z.boolean().optional(),
    projectId: SafeId.optional(),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).max(5000).default(0),
  }),
  z.strictObject({
    type: z.literal("list_calendar"),
    from: IsoDate,
    to: IsoDate,
    limit: z.number().int().min(1).max(200).default(100),
  }),
  z.strictObject({
    type: z.literal("get_task"),
    taskId: SafeId,
  }),
  z.strictObject({
    type: z.literal("list_projects"),
    limit: z.number().int().min(1).max(100).default(50),
  }),
  z.strictObject({
    type: z.literal("create_project"),
    title: z.string().trim().min(1).max(200),
    notes: z.string().max(5000).optional(),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("create_task"),
    title: Title,
    projectId: SafeId.optional(),
    dueDate: IsoDate.optional(),
    date: IsoDate.optional(),
    startTime: QuarterHourTime.optional(),
    durationMinutes: z.number().int().min(15).max(1440).multipleOf(15).optional(),
    notes: Notes.optional(),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("update_task"),
    taskId: SafeId,
    patch: z.strictObject({
      title: Title.optional(),
      dueDate: IsoDate.optional(),
      completed: z.boolean().optional(),
      notes: Notes.optional(),
      projectId: SafeId.nullable().optional(),
    }).refine((value) => Object.keys(value).length > 0),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("reschedule_task"),
    taskId: SafeId,
    date: IsoDate,
    startTime: QuarterHourTime,
    durationMinutes: z.number().int().min(15).max(1440).multipleOf(15),
    idempotencyKey: IdempotencyKey,
  }),
  z.strictObject({
    type: z.literal("delete_task"),
    taskId: SafeId,
    idempotencyKey: IdempotencyKey,
  }),
]);

export type PlannerGrant = {
  userId: string;
  issuer: string;
  audience: string;
  clientId: string;
  expiresAt: number;
  scope: string[];
};

export type PlannerOperation = z.infer<typeof PlannerOperationSchema>;
type Json = Record<string, any>;
type DbFetch = (path: string, init?: RequestInit) => Promise<Response>;

function formatTask(task: Json) {
  return {
    id: task.id,
    title: task.title,
    dueDate: task.dueDate,
    completed: task.completed === true,
    notes: typeof task.notes === "string" ? task.notes : "",
    ...(task.projectId ? { projectId: task.projectId } : {}),
  };
}

function formatSchedule(record: Json, task: Json) {
  return {
    taskId: task.id,
    title: task.title,
    id: record.id,
    date: record.scheduledDate,
    start: record.scheduledStart,
    end: record.scheduledEnd,
    endDate: record.scheduledEndDate,
    executionStatus: record.executionStatus || "scheduled",
  };
}

async function sha256Hex(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Json).sort().map((key) => [key, canonicalJson((value as Json)[key])]),
    );
  }
  return value;
}

function jsonEqual(left: unknown, right: unknown) {
  return JSON.stringify(canonicalJson(left)) === JSON.stringify(canonicalJson(right));
}

function computeEnd(date: string, startTime: string, durationMinutes: number) {
  const end = new Date(Date.parse(`${date}T${startTime}:00Z`) + durationMinutes * 60_000).toISOString();
  return { day: end.slice(0, 10), time: end.slice(11, 16) };
}

function createStore(supabaseUrl: string, requestDb: DbFetch) {
  if (supabaseUrl !== SUPABASE_PROJECT_URL) throw new Error("Wrong project");
  const assertUser = (userId: string) => {
    if (!UUID.test(userId)) throw new Error("Wrong account");
  };
  return {
    async load(userId: string) {
      assertUser(userId);
      const res = await requestDb(`dayflow_profiles?select=data,settings,revision&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
      if (!res.ok) throw new Error("Workspace unavailable");
      const [row] = await res.json() as Array<{ data?: Json; settings?: Json; revision?: unknown }>;
      if (!row?.data || !row?.settings || !Number.isSafeInteger(Number(row.revision))) {
        throw new Error("Workspace unavailable");
      }
      return { data: row.data, settings: row.settings, revision: Number(row.revision) };
    },
    async save(userId: string, expectedRevision: number, nextData: Json, nextSettings: Json) {
      assertUser(userId);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("Invalid revision");
      const res = await requestDb("rpc/save_dayflow_profile_as_service_ack", {
        method: "POST",
        body: JSON.stringify({
          target_user_id: userId,
          expected_revision: expectedRevision,
          next_data: nextData,
          next_settings: nextSettings,
        }),
      });
      if (!res.ok) throw new Error("Profile save not confirmed");
      const rows = await res.json() as Array<{ revision?: unknown }>;
      const revision = Number(rows?.[0]?.revision);
      if (!Number.isSafeInteger(revision) || revision <= expectedRevision) {
        throw new Error("Profile save not confirmed");
      }
      return { revision };
    },
  };
}

function assertValidGrant(grant: PlannerGrant, nowMs: number): string {
  const userId = SCOPED_USER_ID.exec(grant?.userId || "")?.[1];
  const nowSec = Math.floor(nowMs / 1000);
  if (
    !userId
    || grant.issuer !== CANONICAL_ISSUER
    || grant.audience !== CANONICAL_RESOURCE
    || typeof grant.clientId !== "string"
    || grant.clientId.length < 1
    || grant.clientId.length > 512
    || !Number.isSafeInteger(grant.expiresAt)
    || grant.expiresAt <= nowSec
    || grant.expiresAt > nowSec + 600
    || !Array.isArray(grant.scope)
    || !grant.scope.includes(PLANNER_SCOPE)
  ) {
    throw new Error("Scoped grant required");
  }
  return userId;
}

export async function executePrivatePlanner(
  supabaseUrl: string,
  requestDb: DbFetch,
  grant: PlannerGrant,
  rawOperation: unknown,
  mode: "fresh" | "reconcile",
  nowFn: () => number = Date.now,
) {
  if (mode !== "fresh" && mode !== "reconcile") throw new Error("Unavailable");
  const userId = assertValidGrant(grant, nowFn());
  const op = PlannerOperationSchema.parse(rawOperation);
  const store = createStore(supabaseUrl, requestDb);

  if (op.type === "list_tasks") {
    const { data } = await store.load(userId);
    return (data.tasks || [])
      .filter((task: Json) => (!op.projectId || task.projectId === op.projectId)
        && (op.completed === undefined || Boolean(task.completed) === op.completed))
      .slice(op.offset, op.offset + op.limit)
      .map(formatTask);
  }

  if (op.type === "list_calendar") {
    if (op.to < op.from || Date.parse(op.to) - Date.parse(op.from) > 30 * 86_400_000) {
      throw new Error("Use an inclusive range of up to 31 days");
    }
    const { data } = await store.load(userId);
    return (data.tasks || [])
      .flatMap((task: Json) => (task.timelineRecords || [])
        .filter((record: Json) => record.scheduledDate >= op.from && record.scheduledDate <= op.to)
        .map((record: Json) => formatSchedule(record, task)))
      .slice(0, op.limit);
  }

  if (op.type === "get_task") {
    const { data } = await store.load(userId);
    const task = (data.tasks || []).find((item: Json) => item.id === op.taskId);
    if (!task) throw new Error("Task not found");
    return {
      ...formatTask(task),
      timelineRecords: (task.timelineRecords || []).map((record: Json) => formatSchedule(record, task)),
      subtasks: task.subtasks || [],
    };
  }

  if (op.type === "list_projects") {
    const { data } = await store.load(userId);
    return [...(data.projects || [])]
      .sort((a: Json, b: Json) => Number(a.order || 0) - Number(b.order || 0))
      .slice(0, op.limit)
      .map((project: Json) => ({
        id: project.id,
        title: project.title,
        notes: typeof project.notes === "string" ? project.notes : "",
        completed: project.completed === true,
      }));
  }

  const assertActive = () => {
    if (grant.expiresAt <= Math.floor(nowFn() / 1000)) throw new Error("Authorization revoked");
  };

  if (op.type === "create_project") {
    const deterministicId = "project_mcp_" + (await sha256Hex(`${userId}:${op.idempotencyKey}`)).slice(0, 32);
    const profile = await store.load(userId);
    const projects: Json[] = profile.data.projects || [];
    const existing = projects.find((item) => item.id === deterministicId);
    if (existing) {
      return { applied: true, reconciled: true, project: { id: existing.id, title: existing.title, notes: existing.notes || "" } };
    }
    if (mode === "reconcile") throw new Error("Previous write not confirmed; inspect before sending a new request");
    assertActive();
    const timestamp = new Date(nowFn()).toISOString();
    const project = {
      id: deterministicId,
      title: op.title,
      category: "project",
      notes: op.notes || "",
      completed: false,
      order: projects.length,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const nextData = { ...profile.data, projects: [...projects, project], events: [] };
    const saved = await store.save(userId, profile.revision, nextData, profile.settings);
    return { applied: true, revision: saved.revision, project: { id: project.id, title: project.title, notes: project.notes } };
  }

  if (op.type === "delete_task") {
    const profile = await store.load(userId);
    const tasks: Json[] = profile.data.tasks || [];
    const hasTask = tasks.some((item) => item.id === op.taskId);
    const hasTombstone = Boolean(profile.data.sync?.deleted?.[`tasks:${op.taskId}`]);
    if (!hasTask && hasTombstone) {
      return { applied: true, reconciled: true, deleted: op.taskId };
    }
    if (mode === "reconcile") throw new Error("Previous write not confirmed; inspect before sending a new request");
    if (!hasTask) throw new Error("Task not found");
    assertActive();
    const timestamp = new Date(nowFn()).toISOString();
    const nextData = {
      ...profile.data,
      tasks: tasks.filter((item) => item.id !== op.taskId),
      events: [],
      sync: {
        ...(profile.data.sync || {}),
        deleted: { ...(profile.data.sync?.deleted || {}), [`tasks:${op.taskId}`]: timestamp },
      },
    };
    const saved = await store.save(userId, profile.revision, nextData, profile.settings);
    return { applied: true, revision: saved.revision, deleted: op.taskId };
  }

  const { idempotencyKey, ...mutation } = op;
  const deterministicTaskId = "task_mcp_" + (await sha256Hex(`${userId}:${idempotencyKey}`)).slice(0, 32);

  function matchesState(profile: { data: Json }): boolean {
    const targetId = mutation.type === "create_task" ? deterministicTaskId : mutation.taskId;
    const task = (profile.data.tasks || []).find((item: Json) => item.id === targetId);
    if (!task) return false;
    if (mutation.type === "create_task") {
      return task.title === mutation.title && task.dueDate === mutation.dueDate;
    }
    if (mutation.type === "update_task") {
      return Object.entries(mutation.patch).every(([key, value]) => {
        if (key === "projectId" && value === null) return task.projectId === undefined || task.projectId === null;
        return jsonEqual(task[key], value);
      });
    }
    const block = (task.timelineRecords || []).find((item: Json) => !item.executionStatus || item.executionStatus === "scheduled");
    const end = computeEnd(mutation.date, mutation.startTime, mutation.durationMinutes);
    return Boolean(
      block
      && block.scheduledDate === mutation.date
      && block.scheduledStart === mutation.startTime
      && block.scheduledEnd === end.time
      && (block.scheduledEndDate || block.scheduledDate) === end.day,
    );
  }

  assertActive();
  const profile = await store.load(userId);
  if (matchesState(profile)) {
    return { applied: true, reconciled: true, changes: [] };
  }
  if (mode === "reconcile") {
    throw new Error("Previous write not confirmed; inspect before sending a new request");
  }

  const preview = previewTaskOperations(profile.data, [mutation]);
  if (preview.operations.length !== 1 || preview.changes.length > 1) {
    throw new Error("Invalid scoped operation");
  }
  if (preview.confirmationRequired.length) {
    return { applied: false, blocked: true, changes: [] };
  }
  if (!preview.changes.length) {
    return { applied: false, blocked: false, changes: [] };
  }
  const change = preview.changes[0];
  if (mutation.type === "create_task") {
    if ((profile.data.tasks || []).some((item: Json) => item.id === deterministicTaskId)) {
      throw new Error("Request already used");
    }
    const createdTask = (preview.data.tasks || []).find((item: Json) => item.id === change.taskId);
    if (!createdTask) throw new Error("Task creation failed");
    createdTask.id = deterministicTaskId;
    if (Array.isArray(createdTask.timelineRecords)) {
      createdTask.timelineRecords = createdTask.timelineRecords.map((record: Json) => ({
        ...record,
        taskId: deterministicTaskId,
      }));
    }
    change.taskId = deterministicTaskId;
    change.after = { ...(change.after as Json), id: deterministicTaskId };
  }
  assertActive();
  const saved = await store.save(userId, profile.revision, preview.data, profile.settings);
  return {
    applied: true,
    blocked: false,
    revision: saved.revision,
    changes: [
      change.entity === "task"
        ? { entity: "task", task: formatTask((change.after as Json) || {}) }
        : { entity: "schedule_block", schedule: formatSchedule((change.after as Json) || {}, { id: change.taskId }) },
    ],
  };
}
