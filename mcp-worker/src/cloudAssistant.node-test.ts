// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { navoAiPluginEnabled, batchUpdateTasks, buildBehaviorProfile, buildAssistantSnapshots, findUnrecordedGap, findUpcomingTaskStarts, findUnfinishedTasks, getLatestCloudProfile, getWorkspaceEvents, hasReusableAssistantSnapshots, ingestWorkspaceEvent, isQuarterHourTime, normalizeTaskOperations, previewTaskOperations, processAssistantMessage, processNotificationTicks, verifyWebhookSignature, type CloudAssistantEnv } from "./cloudAssistant.ts";

test("workspace reads start from recent account-owned events, including processed changes", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("user_id"), "eq.owner-1");
    assert.equal(url.searchParams.get("order"), "event_cursor.desc");
    assert.equal(url.searchParams.has("status"), false);
    assert.equal(url.searchParams.has("event_cursor"), false);
    assert.equal(url.searchParams.get("limit"), "3");
    assert.equal(init.method, undefined);
    return Response.json([
      { event_cursor: 12, status: "processed", fragments: [{ path: "升学/资料/plan.md", excerpt: "截止：明天" }] },
      { event_cursor: 9, status: "pending" },
      { event_cursor: 8, status: "processed" },
    ]);
  };
  const result = await getWorkspaceEvents({ SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "test" }, "owner-1", undefined, 2);
  assert.deepEqual(result.events.map(event => event.event_cursor), [9, 12]);
  assert.equal(result.events[1].fragments[0].excerpt, "截止：明天");
  assert.equal(result.next_cursor, 12);
  assert.equal(result.older_events_omitted, true);
  assert.equal(result.has_more, false);
});

test("workspace event cursors paginate without dropping or repeating changes", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("user_id"), "eq.owner-2");
    assert.equal(url.searchParams.get("order"), "event_cursor.asc");
    const cursor = Number(url.searchParams.get("event_cursor").slice(3));
    return Response.json([5, 7, 9].filter(value => value > cursor).map(event_cursor => ({ event_cursor })));
  };
  const env = { SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "test" };
  const first = await getWorkspaceEvents(env, "owner-2", 3, 2);
  assert.deepEqual(first.events.map(event => event.event_cursor), [5, 7]);
  assert.equal(first.has_more, true);
  const second = await getWorkspaceEvents(env, "owner-2", first.next_cursor, 2);
  assert.deepEqual(second.events.map(event => event.event_cursor), [9]);
  assert.equal(second.has_more, false);
  const empty = await getWorkspaceEvents(env, "owner-2", second.next_cursor, 2);
  assert.equal(empty.next_cursor, 9);
  assert.deepEqual(empty.events, []);
});

test("invalid event queries never reach storage and storage failures are not reported as no changes", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ message: "storage unavailable" }, { status: 503 }); };
  const env = { SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "test" };
  for (const cursor of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(getWorkspaceEvents(env, "owner", cursor), /cursor/);
  for (const limit of [0, 11, 1.5]) await assert.rejects(getWorkspaceEvents(env, "owner", 0, limit), /limit/);
  assert.equal(calls, 0);
  await assert.rejects(getWorkspaceEvents(env, "owner"), /storage unavailable/);
  assert.equal(calls, 1);
});

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    title: "Prepare ESAT practice",
    dueDate: "2026-08-28",
    completed: false,
    estimatedHours: 1,
    timelineRecords: [{
      id: "record-1",
      taskId: "task-1",
      scheduledDate: "2026-08-28",
      scheduledStart: "09:00",
      scheduledEndDate: "2026-08-28",
      scheduledEnd: "10:00",
      executionStatus: "scheduled",
      createdAt: "2026-08-28T00:00:00.000Z",
    }],
    createdAt: "2026-08-28T00:00:00.000Z",
    updatedAt: "2026-08-28T00:00:00.000Z",
    ...overrides,
  };
}

test("normalizes only bounded, allowlisted task operations", () => {
  const operations = normalizeTaskOperations([
    { type: "reschedule_task", taskId: "task-1", date: "2026-08-29", startTime: "23:50", durationMinutes: 10_000, reason: "Move it" },
    { type: "delete_task", taskId: "task-1" },
    { type: "update_task", taskId: "bad id with spaces", patch: { completed: true } },
  ]);
  assert.deepEqual(operations, []);
});

test("accepts only quarter-hour task schedule times", () => {
  assert.equal(isQuarterHourTime("09:00"), true);
  assert.equal(isQuarterHourTime("09:15"), true);
  assert.equal(isQuarterHourTime("09:07"), false);
});

test("creates an unscheduled task without inventing a due date", () => {
  const preview = previewTaskOperations({ tasks: [] }, [{ type: "create_task", title: "Unscheduled task" }]);
  assert.equal(preview.changes.length, 1);
  assert.equal(preview.data.tasks[0].dueDate, undefined);
  assert.equal(preview.data.tasks[0].timelineRecords, undefined);
});

test("creates a scheduled task with a separate schedule date and correct next-day end", () => {
  const preview = previewTaskOperations({ tasks: [] }, [{
    type: "create_task",
    title: "Late study block",
    date: "2026-08-29",
    startTime: "23:45",
    durationMinutes: 30,
  }]);
  assert.equal(preview.data.tasks[0].dueDate, undefined);
  assert.deepEqual(preview.data.tasks[0].timelineRecords[0], {
    id: preview.data.tasks[0].timelineRecords[0].id,
    taskId: preview.data.tasks[0].id,
    scheduledDate: "2026-08-29",
    scheduledStart: "23:45",
    scheduledEndDate: "2026-08-30",
    scheduledEnd: "00:15",
    executionStatus: "scheduled",
    createdAt: preview.data.tasks[0].timelineRecords[0].createdAt,
  });
});

test("checks create-task schedule conflicts against blocks on the following day", () => {
  const nextDayBlock = task({
    id: "task-next-day",
    timelineRecords: [{ id: "record-next-day", taskId: "task-next-day", scheduledDate: "2026-08-30", scheduledStart: "00:00", scheduledEndDate: "2026-08-30", scheduledEnd: "00:30", executionStatus: "scheduled", createdAt: "now" }],
  });
  assert.throws(() => previewTaskOperations({ tasks: [nextDayBlock] }, [{
    type: "create_task",
    title: "Late study block",
    date: "2026-08-29",
    startTime: "23:45",
    durationMinutes: 30,
  }]), /SCHEDULE_CONFLICT/);
});

test("reschedules an existing block across midnight and records exact before and after values", () => {
  const preview = previewTaskOperations({ tasks: [task()] }, [{ type: "reschedule_task", taskId: "task-1", date: "2026-08-29", startTime: "23:45", durationMinutes: 30, reason: "Prepare tomorrow" }]);
  assert.equal(preview.confirmationRequired.length, 0);
  assert.equal(preview.changes.length, 1);
  assert.deepEqual(preview.data.tasks[0].timelineRecords[0], {
    id: "record-1",
    taskId: "task-1",
    scheduledDate: "2026-08-29",
    scheduledStart: "23:45",
    scheduledEndDate: "2026-08-30",
    scheduledEnd: "00:15",
    executionStatus: "scheduled",
    createdAt: "2026-08-28T00:00:00.000Z",
  });
  assert.equal(preview.changes[0].before.id, "record-1");
  assert.equal(preview.changes[0].after.scheduledEndDate, "2026-08-30");
  assert.equal(preview.inverseOperations[0].type, "restore_schedule_block");
});

test("requires confirmation for locked schedules and hard-deadline moves", () => {
  const locked = previewTaskOperations({ tasks: [task({ agentLocked: true, hardDeadline: true })] }, [
    { type: "reschedule_task", taskId: "task-1", date: "2026-08-29", startTime: "11:00", durationMinutes: 60 },
    { type: "update_task", taskId: "task-1", patch: { dueDate: "2026-08-30" } },
  ]);
  assert.equal(locked.changes.length, 0);
  assert.equal(locked.confirmationRequired.length, 2);
  assert.equal(locked.data.tasks[0].dueDate, "2026-08-28");
  assert.equal(locked.data.tasks[0].timelineRecords[0].scheduledStart, "09:00");

  const confirmed = previewTaskOperations({ tasks: [task({ agentLocked: true, hardDeadline: true })] }, [
    { type: "reschedule_task", taskId: "task-1", date: "2026-08-29", startTime: "11:00", durationMinutes: 60 },
    { type: "update_task", taskId: "task-1", patch: { dueDate: "2026-08-30" } },
  ], { allowProtected: true });
  assert.equal(confirmed.confirmationRequired.length, 0);
  assert.equal(confirmed.changes.length, 2);
  assert.equal(confirmed.data.tasks[0].dueDate, "2026-08-30");
  assert.equal(confirmed.data.tasks[0].timelineRecords[0].scheduledStart, "11:00");
});

test("rejects schedule conflicts before any committed payload is built", () => {
  const other = task({ id: "task-2", title: "Fixed class", timelineRecords: [{ id: "record-2", taskId: "task-2", scheduledDate: "2026-08-29", scheduledStart: "11:00", scheduledEndDate: "2026-08-29", scheduledEnd: "12:00", executionStatus: "scheduled", createdAt: "now" }] });
  assert.throws(() => previewTaskOperations({ tasks: [task(), other] }, [{ type: "reschedule_task", taskId: "task-1", date: "2026-08-29", startTime: "11:30", durationMinutes: 30 }]), /SCHEDULE_CONFLICT/);
});

test("a duplicate workspace event is accepted without another queue message", async () => {
  const originalFetch = globalThis.fetch;
  let queueCalls = 0;
  globalThis.fetch = async () => new Response(JSON.stringify([{ id: "event-1", event_cursor: 7, status: "processed" }]), { status: 200, headers: { "content-type": "application/json" } });
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    ASSISTANT_QUEUE: { send: async () => { queueCalls += 1; } },
  } as unknown as CloudAssistantEnv;
  try {
    const result = await ingestWorkspaceEvent(env, "user-1", { changed_files: ["升学/资料/plan.md"], summary: "Updated plan", schedule_impact: "none", timestamp: "2026-08-28T08:00:00+08:00", dedupe_key: "event-key-0001" });
    assert.equal(result.duplicate, true);
    assert.equal(queueCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an event wake-up with no newly claimable events does not call the model", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = async (input) => {
    requestedUrls.push(String(input));
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    ASSISTANT_QUEUE: { send: async () => undefined },
  } as unknown as CloudAssistantEnv;
  try {
    assert.deepEqual(await processAssistantMessage(env, { userId: "user-1", trigger: "workspace_event" }), { skipped: "no_new_events" });
    assert.equal(requestedUrls.length, 1);
    assert.equal(requestedUrls.some((url) => url.includes("/functions/v1/ai-assistant")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("accepts a fresh event signature and rejects replay or body tampering", async () => {
  const token = `nvp_${"a".repeat(64)}`;
  const body = JSON.stringify({ dedupe_key: "event-1" });
  const now = Date.parse("2026-08-28T01:00:00.000Z");
  const timestamp = String(Math.floor(now / 1000));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
  const signature = `sha256=${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

  assert.equal(await verifyWebhookSignature(timestamp, signature, body, token, now), true);
  assert.equal(await verifyWebhookSignature(timestamp, signature, `${body} `, token, now), false);
  assert.equal(await verifyWebhookSignature(timestamp, signature, body, token, now + 6 * 60 * 1000), false);
});

test("promotes a project routine only after repeated work across two days", () => {
  const profile = buildBehaviorProfile({
    tasks: [{ id: "task-1", projectId: "esat" }],
    timeEntries: [
      { taskId: "task-1", startAt: "2026-08-29T01:00:00.000Z", durationMinutes: 60 },
      { taskId: "task-1", startAt: "2026-08-30T01:15:00.000Z", durationMinutes: 45 },
      { taskId: "task-1", startAt: "2026-08-31T01:00:00.000Z", durationMinutes: 60 },
    ], aiMemories: [{ content: "上午优先复习", tags: ["user-preference"] }],
  }, "2026-08-31");
  assert.equal(profile.projects.esat.confidence, "high");
  assert.equal(profile.projects.esat.preferredStart, "09:00");
  assert.equal(profile.gapThresholdConfidence, "high");
  assert.equal(profile.gapThresholdMinutes, 60);
  assert.deepEqual(profile.explicitPreferences, ["上午优先复习"]);
});

test("finds only a past unplanned interval and excludes task blocks and actual logs", () => {
  const result = findUnrecordedGap({
    tasks: [{ timelineRecords: [{ scheduledDate: "2026-08-31", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }],
    timeEntries: [{ startAt: "2026-08-31T02:00:00.000Z", durationMinutes: 30 }],
  }, { date: "2026-08-31", nowMinutes: 12 * 60, startMinutes: 9 * 60, endMinutes: 19 * 60, thresholdMinutes: 30 });
  assert.deepEqual(result, { start: 630, end: 720, startTime: "10:30", endTime: "12:00" });
});

test("respects the configured gap threshold at the exact minute boundary", () => {
  const data = { tasks: [{ timelineRecords: [{ scheduledDate: "2026-08-31", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }], timeEntries: [] };
  assert.equal(findUnrecordedGap(data, { date: "2026-08-31", nowMinutes: 10 * 60 + 59, startMinutes: 9 * 60, endMinutes: 19 * 60, thresholdMinutes: 60 }), null);
  assert.deepEqual(findUnrecordedGap(data, { date: "2026-08-31", nowMinutes: 11 * 60, startMinutes: 9 * 60, endMinutes: 19 * 60, thresholdMinutes: 60 }), { start: 600, end: 660, startTime: "10:00", endTime: "11:00" });
});

test("finds one-minute task starts and excludes completed or cancelled blocks", () => {
  const result = findUpcomingTaskStarts({ tasks: [
    task({ timelineRecords: [{ id: "record-1", taskId: "task-1", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }),
    task({ id: "task-done", completed: true, timelineRecords: [{ id: "record-done", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }),
    task({ id: "task-cancelled", timelineRecords: [{ id: "record-cancelled", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "cancelled" }] }),
  ] }, new Date("2026-08-28T00:59:00.000Z"));
  assert.deepEqual(result.map((item) => item.recordId), ["record-1"]);
  assert.deepEqual(findUpcomingTaskStarts({ tasks: [task()] }, new Date("2026-08-28T01:01:31.000Z")), []);
});

test("aggregates unfinished blocks at workday end and handles a block crossing midnight", () => {
  const result = findUnfinishedTasks({ tasks: [
    task({ timelineRecords: [{ id: "record-1", taskId: "task-1", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }),
    task({ id: "task-complete", completed: true, timelineRecords: [{ id: "record-complete", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] }),
    task({ id: "task-crossing", timelineRecords: [{ id: "record-crossing", scheduledDate: "2026-08-28", scheduledStart: "23:30", scheduledEndDate: "2026-08-29", scheduledEnd: "00:30", executionStatus: "scheduled" }] }),
    task({ id: "task-running", timelineRecords: [{ id: "record-running", scheduledDate: "2026-08-28", scheduledStart: "21:30", scheduledEnd: "22:30", executionStatus: "scheduled" }] }),
  ] }, "2026-08-28", new Date("2026-08-28T14:00:00.000Z"));
  assert.deepEqual(result.map((item) => item.recordId), ["record-1", "record-running"]);
  assert.deepEqual(findUnfinishedTasks({ tasks: [task({ timelineRecords: [{ id: "record-1", taskId: "task-1", scheduledDate: "2026-08-28", scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" }] })] }, "2026-08-28", new Date("2026-08-28T00:59:59.000Z")), []);
});


test("AI lifecycle rejects disabled and removed packages without disabling legacy MCP", () => {
  const key = "official:navo-ai";
  assert.equal(navoAiPluginEnabled({}), true);
  assert.equal(navoAiPluginEnabled({ hideAi: true }), false);
  assert.equal(navoAiPluginEnabled({ hideAi: true, extensions: { installed: { [key]: { enabled: true } } } }), true);
  assert.equal(navoAiPluginEnabled({ extensions: { installed: { [key]: { enabled: false } } } }), false);
  assert.equal(navoAiPluginEnabled({ extensions: { removed: { [key]: "2026-11-27" } } }), false);
  assert.equal(navoAiPluginEnabled({ extensions: { removed: { [key]: "2026-11-27" }, installed: { [key]: { enabled: true } } } }), true);
});


test("reuses Queue planner and behavior snapshots only for the same revision and date", () => {
  const profile = {
    data: { tasks: [task()], habits: [], habitDailyStates: [], timeEntries: [], aiMemories: [] },
    settings: {},
    revision: 7,
  };
  const cachedPlanner = { revision: 7, date: "2026-08-28", tasks: [{ id: "cached-task" }] };
  const cachedBehavior = { version: 1, projects: { cached: true } };
  const cachedFiles = [{ path: "existing.md", timestamp: "2026-08-28T00:00:00.000Z" }];
  const state = {
    last_snapshot: { version: 1, planner: cachedPlanner, files: cachedFiles },
    behavior_profile: cachedBehavior,
  };

  const cached = buildAssistantSnapshots({ ...profile, data: {} }, state, [], "2026-08-28");
  assert.deepEqual(cached.cacheHits, { planner: true, behaviorProfile: true, fileSnapshot: true });
  assert.strictEqual(cached.plannerSnapshot, cachedPlanner);
  assert.strictEqual(cached.behaviorProfile, cachedBehavior);
  assert.strictEqual(cached.fileSnapshot, cachedFiles);

  const changedRevision = buildAssistantSnapshots({ ...profile, revision: 8 }, state, [], "2026-08-28");
  assert.equal(changedRevision.cacheHits.planner, false);
  assert.equal(changedRevision.cacheHits.behaviorProfile, false);
  assert.equal(changedRevision.plannerSnapshot.revision, 8);

  const newEvent = [{
    changed_files: [{ path: "existing.md", change_type: "deleted" }],
    fragments: [{ path: "new.md", excerpt: "latest context" }],
    source_timestamp: "2026-08-28T01:00:00.000Z",
  }];
  const eventUpdate = buildAssistantSnapshots(profile, state, newEvent, "2026-08-28");
  assert.equal(eventUpdate.cacheHits.planner, true);
  assert.equal(eventUpdate.cacheHits.behaviorProfile, true);
  assert.equal(eventUpdate.cacheHits.fileSnapshot, false);
  assert.deepEqual(eventUpdate.fileSnapshot.map((file) => file.path), ["new.md"]);
});

test("gap-check Queue jobs skip the unused recent activity query", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedUrls.push(url.toString());
    if (url.pathname.endsWith("/rpc/claim_navopath_assistant_job")) {
      return Response.json([{ claimed: true, job_id: "job-1" }]);
    }
    if (url.pathname.endsWith("/dayflow_profiles")) {
      return Response.json([{ data: { tasks: [] }, settings: {}, revision: 1 }]);
    }
    if (url.pathname.endsWith("/navopath_cloud_assistant_settings")) {
      assert.equal(url.searchParams.get("select"), "enabled,intro_seen,preferences,quiet_after");
      return Response.json([{ enabled: true, intro_seen: true, preferences: { gapCheck: { enabled: false } } }]);
    }
    if (url.pathname.endsWith("/navopath_cloud_assistant_state")) {
      assert.equal(url.searchParams.get("select"), "last_snapshot,behavior_profile,last_scan_summary,event_cursor");
      return Response.json([{ last_snapshot: {}, behavior_profile: {} }]);
    }
    return Response.json([]);
  };
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv;

  assert.deepEqual(
    await processAssistantMessage(env, { userId: "user-1", trigger: "gap_check", scheduledDate: "2026-08-28" }),
    { skipped: "gap_check_disabled" },
  );
  assert.equal(requestedUrls.some((url) => url.includes("/navopath_cloud_change_sets?")), false);
  assert.equal(requestedUrls.some((url) => url.includes("/navopath_calendar_occurrences?")), false);
});

test("scheduled notification ticks use one shared timestamp for every enabled user", async (t) => {
  const originalFetch = globalThis.fetch;
  const notifications: Json[] = [];
  const requestedUrls: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requestedUrls.push(url.toString());
    if (url.pathname.endsWith("/navopath_cloud_assistant_settings")) {
      const select = url.searchParams.get("select") || "";
      if (select.startsWith("user_id,")) {
        return Response.json([
          { user_id: "user-1", enabled: true, email_enabled: false, morning_time: "08:30", evening_time: "20:30", quiet_after: "19:00", quiet_until: "08:30", preferences: {} },
          { user_id: "user-2", enabled: true, email_enabled: false, morning_time: "08:30", evening_time: "20:30", quiet_after: "19:00", quiet_until: "08:30", preferences: {} },
        ]);
      }
      return Response.json([{ email_enabled: false }]);
    }
    if (url.pathname.endsWith("/dayflow_profiles")) {
      assert.equal(url.searchParams.get("user_id"), "in.(user-1,user-2)");
      return Response.json([
        {
          user_id: "user-1",
          revision: 1,
          settings: {},
          tasks: [{
            id: "task-1",
            title: "Scheduled task",
            completed: false,
            timelineRecords: [{
              id: "record-1",
              taskId: "task-1",
              scheduledDate: "2026-08-28",
              scheduledStart: "09:00",
              scheduledEnd: "10:00",
              executionStatus: "scheduled",
            }],
          }],
        },
        {
          user_id: "user-2",
          revision: 1,
          settings: {},
          tasks: [{
            id: "task-2",
            title: "Second scheduled task",
            completed: false,
            timelineRecords: [{
              id: "record-2",
              taskId: "task-2",
              scheduledDate: "2026-08-28",
              scheduledStart: "09:00",
              scheduledEnd: "10:00",
              executionStatus: "scheduled",
            }],
          }],
        },
      ]);
    }
    if (url.pathname.endsWith("/navopath_notifications")) {
      if (init?.method === "POST") {
        notifications.push(JSON.parse(String(init.body || "{}")));
        return Response.json([{ id: "notification-1" }]);
      }
      return Response.json([]);
    }
    return Response.json([]);
  };
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv;

  const count = await processNotificationTicks(env, "2026-08-28", new Date("2026-08-28T00:59:00.000Z"));
  assert.equal(count, 2);
  assert.deepEqual(notifications.map((notification) => notification.user_id).sort(), ["user-1", "user-2"]);
  assert.deepEqual(notifications.map((notification) => notification.metadata.taskId).sort(), ["task-1", "task-2"]);
  assert.ok(notifications.every((notification) => notification.idempotency_key.startsWith("task-start:2026-08-28:record-")));
  assert.equal(requestedUrls.filter((url) => url.includes("/dayflow_profiles?")).length, 1);
});

test("scheduled notification ticks isolate a missing user profile after the batched read", async (t) => {
  const originalFetch = globalThis.fetch;
  const notifications: Json[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/navopath_cloud_assistant_settings")) {
      return Response.json([
        { user_id: "user-1", enabled: true, email_enabled: false, morning_time: "08:30", evening_time: "20:30", quiet_after: "19:00", quiet_until: "08:30", preferences: {} },
        { user_id: "user-2", enabled: true, email_enabled: false, morning_time: "08:30", evening_time: "20:30", quiet_after: "19:00", quiet_until: "08:30", preferences: {} },
      ]);
    }
    if (url.pathname.endsWith("/dayflow_profiles")) {
      return Response.json([{
        user_id: "user-1",
        revision: 1,
        settings: {},
        tasks: [{
          id: "task-1",
          title: "Scheduled task",
          completed: false,
          timelineRecords: [{
            id: "record-1",
            taskId: "task-1",
            scheduledDate: "2026-08-28",
            scheduledStart: "09:00",
            scheduledEnd: "10:00",
            executionStatus: "scheduled",
          }],
        }],
      }]);
    }
    if (url.pathname.endsWith("/navopath_notifications")) {
      if (init?.method === "POST") {
        notifications.push(JSON.parse(String(init.body || "{}")));
        return Response.json([{ id: "notification-1" }]);
      }
      return Response.json([]);
    }
    return Response.json([]);
  };
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv;

  await assert.rejects(
    processNotificationTicks(env, "2026-08-28", new Date("2026-08-28T00:59:00.000Z")),
    /1 notification tick\(s\) failed/,
  );
  assert.deepEqual(notifications.map((notification) => notification.user_id), ["user-1"]);
});


test("reuses cached assistant workspace data when the revision is unchanged and refreshes settings", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedUrls.push(url.toString());
    assert.equal(url.pathname.endsWith("/dayflow_profiles"), true);
    assert.equal(url.searchParams.get("select"), "revision,settings");
    return Response.json([{ revision: 7, settings: { proactiveAssistantEnabled: false } }]);
  };
  const cachedData = { tasks: [{ id: "cached-task" }], timeEntries: [] };
  const cachedProfile = { data: cachedData, settings: { proactiveAssistantEnabled: true }, revision: 7 };
  const latest = await getLatestCloudProfile({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv, "user-1", cachedProfile, { requireData: true, cachedDataLoaded: true });

  assert.strictEqual(latest.data, cachedData);
  assert.deepEqual(latest.settings, { proactiveAssistantEnabled: false });
  assert.equal(latest.revision, 7);
  assert.equal(requestedUrls.length, 1);
});

test("reloads the full assistant workspace only when the cached revision has drifted", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedSelects: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedSelects.push(url.searchParams.get("select") || "");
    if (url.searchParams.get("select") === "revision,settings") {
      return Response.json([{ revision: 8, settings: { proactiveAssistantEnabled: true } }]);
    }
    return Response.json([{
      revision: 8,
      settings: { proactiveAssistantEnabled: true },
      data: { tasks: [{ id: "fresh-task" }], timeEntries: [] },
    }]);
  };
  const cachedProfile = {
    data: { tasks: [{ id: "stale-task" }], timeEntries: [] },
    settings: {},
    revision: 7,
  };
  const latest = await getLatestCloudProfile({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv, "user-1", cachedProfile, { requireData: true, cachedDataLoaded: true });

  assert.deepEqual(requestedSelects, ["revision,settings", "data,settings,revision"]);
  assert.equal(latest.revision, 8);
  assert.deepEqual(latest.data.tasks.map((task) => task.id), ["fresh-task"]);
});


test("batch task updates use a revision-validated profile without another workspace read", async (t) => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json([]);
  };
  const profile = {
    data: { tasks: [], timeEntries: [] },
    settings: {},
    revision: 7,
  };
  const result = await batchUpdateTasks({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv, "user-1", {
    operations: [],
    dryRun: false,
    commit: true,
    idempotencyKey: "queue-cache-0001",
    profile,
  });

  assert.deepEqual(result, { applied: false, revision: 7, changes: [] });
  assert.equal(fetchCalls, 0);
});


test("reuses assistant snapshots only when revision, date and behavior cache all match", () => {
  const state = {
    last_snapshot: { version: 1, planner: { revision: 7, date: "2026-08-28" } },
    behavior_profile: { version: 1, projects: {} },
  };
  assert.equal(hasReusableAssistantSnapshots(state, 7, "2026-08-28"), true);
  assert.equal(hasReusableAssistantSnapshots(state, 8, "2026-08-28"), false);
  assert.equal(hasReusableAssistantSnapshots(state, 7, "2026-08-29"), false);
  assert.equal(hasReusableAssistantSnapshots({ last_snapshot: state.last_snapshot }, 7, "2026-08-28"), false);
  assert.equal(hasReusableAssistantSnapshots({ last_snapshot: { ...state.last_snapshot, version: 0 }, behavior_profile: state.behavior_profile }, 7, "2026-08-28"), false);
});

test("metadata-only Queue updates avoid loading full workspace JSON when no task changes are needed", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedSelects: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedSelects.push(url.searchParams.get("select") || "");
    return Response.json([{ revision: 7, settings: { proactiveAssistantEnabled: true } }]);
  };
  const emptyProfile = { data: {}, settings: {}, revision: 7 };
  const latest = await getLatestCloudProfile({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv, "user-1", emptyProfile, {
    requireData: false,
    cachedDataLoaded: false,
  });

  assert.strictEqual(latest.data, emptyProfile.data);
  assert.equal(latest.revision, 7);
  assert.deepEqual(requestedSelects, ["revision,settings"]);
});


test("loads full workspace data for task validation when a cached snapshot is available but data was not loaded", async (t) => {
  const originalFetch = globalThis.fetch;
  const requestedSelects: string[] = [];
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedSelects.push(url.searchParams.get("select") || "");
    return Response.json([{
      revision: 7,
      settings: { proactiveAssistantEnabled: true },
      data: { tasks: [{ id: "task-1" }], timeEntries: [] },
    }]);
  };
  const metadataProfile = { data: {}, settings: {}, revision: 7 };
  const latest = await getLatestCloudProfile({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  } as unknown as CloudAssistantEnv, "user-1", metadataProfile, {
    requireData: true,
    cachedDataLoaded: false,
    latestMeta: { revision: 7, settings: { proactiveAssistantEnabled: true } },
  });

  assert.deepEqual(requestedSelects, ["data,settings,revision"]);
  assert.deepEqual(latest.data.tasks.map((task) => task.id), ["task-1"]);
});


test("snapshot schema version changes invalidate planner, behavior and file caches together", () => {
  const profile = {
    data: { tasks: [], habits: [], habitDailyStates: [], timeEntries: [], aiMemories: [] },
    settings: {},
    revision: 7,
  };
  const state = {
    last_snapshot: {
      version: 0,
      planner: { revision: 7, date: "2026-08-28", tasks: [{ id: "stale" }] },
      files: [{ path: "stale.md" }],
    },
    behavior_profile: { version: 1, projects: { stale: true } },
  };
  const snapshots = buildAssistantSnapshots(profile, state, [], "2026-08-28");

  assert.deepEqual(snapshots.cacheHits, { planner: false, behaviorProfile: false, fileSnapshot: false });
  assert.deepEqual(snapshots.fileSnapshot, []);
  assert.deepEqual(snapshots.plannerSnapshot.tasks, []);
});
