/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarEvent, Task, TimelineRecord } from "../../src/types";
import { handleCalDav, type CalDavProfile } from "./caldav.ts";
import { readAppointment, writeAppointment } from "./caldavEvents.ts";

const user = "33b995cd-fb50-4536-8cd2-e5bde9cc261f";
const otherUser = "66b995cd-fb50-4536-8cd2-e5bde9cc261f";
const password = "nvd_" + "a".repeat(64);
const origin = "https://navopath.com";
const calendar = "/caldav/calendars/" + user + "/navopath/";
const item = calendar + "phone-event.ics";
const authorization = "Basic " + btoa(user + ":" + password);
const native: CalendarEvent = {
  id: "native", calendarKind: "appointment", fixedCourse: true,
  title: "Native event", details: "", date: "2026-11-06", startTime: "13:00", endTime: "14:00",
  category: "personal", createdAt: "2026-11-06T00:00:00Z",
};
const appleEvent = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple//iPhone//EN", "BEGIN:VEVENT",
  "UID:calendar-smoke", "DTSTAMP:20261106T010000Z", "DTSTART:20261106T070000Z", "DTEND:20261106T080000Z",
  "SUMMARY:Apple meeting", "DESCRIPTION:Notes", "LOCATION:Library",
  "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "DESCRIPTION:Reminder", "END:VALARM",
  "END:VEVENT", "END:VCALENDAR", "",
].join("\r\n");

function fixture(tasks: Task[] = []) {
  let profile: CalDavProfile = { data: { tasks, events: [native, { ...native, id: "course", calendarKind: undefined }] }, settings: {}, revision: 4 };
  let conflict = false;
  const store: Parameters<typeof handleCalDav>[1] = {
    async authenticate(username, secret) {
      return username === user && secret === password ? { userId: user, timezone: "Asia/Shanghai" } : null;
    },
    async load(userId) {
      assert.equal(userId, user);
      return profile;
    },
    async save(userId, expected, data) {
      assert.equal(userId, user);
      if (conflict) {
        conflict = false;
        profile = { ...profile, revision: profile.revision + 1, data: { ...profile.data, savedAt: "2026-11-06T03:00:00Z" } };
        return false;
      }
      assert.equal(expected.revision, profile.revision);
      profile = { ...profile, data, revision: profile.revision + 1 };
      return true;
    },
  };
  return {
    request(method: string, path: string, body?: string, headers?: Record<string, string>) {
      return handleCalDav(new Request(origin + path, {
        method, body, headers: { authorization, ...headers },
      }), store);
    },
    conflictNextSave() { conflict = true; },
    get profile() { return profile; },
  };
}

test("discovers a private CalDAV calendar and lists only appointments", async () => {
  const api = fixture();
  const options = await api.request("OPTIONS", "/caldav/", undefined, { authorization: "" });
  assert.match(options.headers.get("DAV") || "", /calendar-access/);
  const challenge = await api.request("PROPFIND", "/caldav/", undefined, { authorization: "" });
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get("WWW-Authenticate") || "", /^Basic/);
  const root = await api.request("PROPFIND", "/caldav/", '<x:propfind xmlns:x="DAV:"><x:prop><x:current-user-principal/></x:prop></x:propfind>');
  assert.equal(root.status, 207);
  assert.match(await root.text(), new RegExp("/caldav/principals/" + user + "/"));
  const principal = await api.request("PROPFIND", "/caldav/principals/" + user + "/");
  assert.match(await principal.text(), /calendar-home-set/);
  const home = await api.request("PROPFIND", "/caldav/calendars/" + user + "/", undefined, { Depth: "1" });
  assert.match(await home.text(), /<c:calendar\/>/);
  const query = await api.request("PROPFIND", calendar, undefined, { Depth: "1" });
  const xml = await query.text();
  const version = options.headers.get("NavoPath-Calendar-Version");
  assert.equal(version, "native-tasks-2");
  assert.match(xml, new RegExp(`<cs:getctag>${version}-4</cs:getctag>`));
  assert.match(xml, /event-native\.ics/);
  assert.doesNotMatch(xml, /event-course\.ics/);
  const crossAccount = await api.request("GET", calendar.replace(user, otherUser) + "event-native.ics");
  assert.equal(crossAccount.status, 404);
});

test("creates, retrieves and revises appointments, cancelling only their schedule on deletion", async () => {
  const api = fixture();
  api.conflictNextSave();
  const created = await api.request("PUT", item, appleEvent, { "If-None-Match": "*" });
  assert.equal(created.status, 201);
  const etag = created.headers.get("ETag")!;
  const stored = api.profile.data.tasks!.at(-1)!;
  assert.equal(stored.timelineRecords?.[0].scheduledStart, "15:00");
  assert.equal(stored.timelineRecords?.[0].scheduledEnd, "16:00");
  assert.equal(stored.caldav?.uid, "calendar-smoke");
  assert.equal(stored.fixedCourse, undefined);
  assert.equal((await api.request("PUT", item, appleEvent, { "If-None-Match": "*" })).status, 412);
  assert.equal((await api.request("PUT", calendar + "duplicate.ics", appleEvent)).status, 403);
  assert.equal((await api.request("GET", item, undefined, { "If-None-Match": etag })).status, 304);
  const report = await api.request("REPORT", calendar, '<c:calendar-multiget xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><d:getetag/><c:calendar-data/></d:prop><d:href>' + item + '</d:href><d:href>' + calendar + 'missing.ics</d:href></c:calendar-multiget>');
  assert.equal(report.status, 207);
  assert.match(await report.text(), /SUMMARY:Apple meeting[\s\S]+404 Not Found/);
  const revised = await api.request("PUT", item, appleEvent.replace("Apple meeting", "Revised meeting"), { "If-Match": etag });
  assert.equal(revised.status, 204);
  assert.equal((await api.request("DELETE", item, undefined, { "If-Match": etag })).status, 412);
  assert.equal((await api.request("DELETE", item, undefined, { "If-Match": revised.headers.get("ETag")! })).status, 204);
  assert.equal(api.profile.data.tasks!.find(task => task.id === stored.id)?.timelineRecords?.[0].executionStatus, "cancelled");
  assert.equal(api.profile.data.sync?.deleted?.["tasks:" + stored.id], undefined);
  assert.equal((await api.request("GET", item)).status, 404);
});

test("round-trips all-day events and preserves Apple details after a native title edit", () => {
  const parsed = readAppointment(appleEvent, "Asia/Shanghai");
  const existing: CalendarEvent = {
    ...native, ...parsed.fields, title: "Renamed locally",
    caldav: { file: "phone-event.ics", uid: parsed.uid, ics: appleEvent, projection: parsed.projection },
  };
  const encoded = writeAppointment(existing, "Asia/Shanghai");
  assert.match(encoded, /SUMMARY:Renamed locally/);
  assert.match(encoded, /DTSTART:20261106T070000Z/);
  assert.match(encoded, /LOCATION:Library/);
  assert.match(encoded, /BEGIN:VALARM/);
  const allDay = writeAppointment({ ...native, startTime: undefined, endTime: undefined, endDate: "2026-11-08" }, "Asia/Shanghai");
  assert.match(allDay, /DTEND;VALUE=DATE:20261109/);
  assert.equal(readAppointment(allDay, "Asia/Shanghai").fields.endDate, "2026-11-08");
});

test("handles time range discovery and rejects unsupported input without mutating the workspace", async () => {
  const api = fixture();
  const report = await api.request("REPORT", calendar, '<c:calendar-query xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="20261106T050000Z" end="20261106T060000Z"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>');
  assert.equal(report.status, 207);
  assert.match(await report.text(), /event-native\.ics/);
  const dtd = await api.request("PROPFIND", calendar, '<!DOCTYPE d:propfind SYSTEM "https://example.invalid/"><d:propfind xmlns:d="DAV:"/>');
  assert.equal(dtd.status, 400);
  const unsupported = await api.request("PUT", item, appleEvent.replace("LOCATION:Library", "RRULE:FREQ=YEARLY"));
  assert.equal(unsupported.status, 403);
  assert.equal(api.profile.revision, 4);
});

const taskFixture = (patch: Partial<Task> = {}): Task => ({
  id: "native-task", title: "NavoPath task", notes: "Task notes", dueDate: "2026-11-08",
  category: "personal", priority: "high", goalId: "goal", projectId: "project", completed: false,
  subtasks: [{ id: "child", title: "Keep this child", completed: false, createdAt: "2026-11-01T00:00:00Z" }],
  createdAt: "2026-11-01T20:00:00Z", updatedAt: "2026-11-02T00:00:00Z", ...patch,
});
const slotFixture = (id: string, patch: Partial<TimelineRecord> = {}): TimelineRecord => ({
  id, taskId: "native-task", scheduledDate: "2026-11-06", scheduledStart: "15:00",
  scheduledEndDate: "2026-11-06", scheduledEnd: "16:00", executionStatus: "scheduled",
  createdAt: "2026-11-01T00:00:00Z", ...patch,
});
async function nativeResources(api: ReturnType<typeof fixture>) {
  const listing = await api.request("PROPFIND", calendar, undefined, { Depth: "1" });
  assert.equal(listing.status, 207);
  const paths = [...(await listing.text()).matchAll(/<d:href>([^<]+\.ics)<\/d:href>/g)].map(match => match[1]);
  const resources = await Promise.all(paths.filter(path => !path.endsWith("event-native.ics")).map(async path => {
    const response = await api.request("GET", path);
    assert.equal(response.status, 200);
    const body = await response.text();
    return { path, body, etag: response.headers.get("ETag")!, parsed: readAppointment(body, "Asia/Shanghai") };
  }));
  return resources;
}

test("exports ordinary tasks and dates without writes, using the account time zone for undated tasks", async () => {
  const api = fixture([
    taskFixture(), taskFixture({ id: "planned", plannedForDate: "2026-11-09" }),
    taskFixture({ id: "undated", dueDate: "" }), taskFixture({ id: "done", completed: true }),
    taskFixture({ id: "course-task", fixedCourse: true }),
  ]);
  const resources = await nativeResources(api);
  assert.equal(resources.length, 3);
  assert.deepEqual(resources.map(item => item.parsed.fields.date).sort(), ["2026-11-02", "2026-11-08", "2026-11-09"]);
  assert.ok(resources.every(item => !item.parsed.fields.startTime));
  assert.equal(api.profile.revision, 4);
  assert.deepEqual((await nativeResources(api)).map(item => [item.path, item.etag]), resources.map(item => [item.path, item.etag]));
});

test("round-trips an ordinary task into a timed Apple event without changing its identity or deadline", async () => {
  const original = taskFixture();
  const api = fixture([original]);
  const [resource] = await nativeResources(api);
  const body = writeAppointment({ ...native, id: "unused", title: "Edited in Apple", details: "New notes",
    caldav: { file: "unused", uid: resource.parsed.uid, ics: resource.body, projection: resource.parsed.projection },
  }, "Asia/Shanghai");
  assert.equal((await api.request("PUT", resource.path, body, { "If-Match": resource.etag })).status, 204);
  const stored = api.profile.data.tasks![0];
  assert.equal(stored.id, original.id);
  assert.equal(stored.title, "Edited in Apple");
  assert.equal(stored.dueDate, original.dueDate);
  assert.equal(stored.timelineRecords?.[0].scheduledStart, "13:00");
  assert.deepEqual(stored.subtasks, original.subtasks);
  assert.equal(stored.projectId, original.projectId);
  const [reloaded] = await nativeResources(api);
  assert.equal(reloaded.path, resource.path);
  assert.equal(reloaded.parsed.uid, resource.parsed.uid);
  assert.equal((await api.request("PUT", resource.path, resource.body, { "If-Match": resource.etag })).status, 412);
  stored.title = "Edited again in NavoPath";
  stored.timelineRecords![0].scheduledStart = "14:00";
  stored.updatedAt = "2026-11-07T00:00:00Z";
  const [localEdit] = await nativeResources(api);
  assert.equal(localEdit.path, resource.path);
  assert.equal(localEdit.parsed.fields.title, stored.title);
  assert.equal(localEdit.parsed.fields.startTime, "14:00");
  assert.notEqual(localEdit.etag, reloaded.etag);
});

test("edits and cancels one of several slots without discarding another slot, history or task fields", async () => {
  const history = slotFixture("history", { executionStatus: "completed" });
  const second = slotFixture("second", { scheduledStart: "17:00", scheduledEnd: "18:00" });
  const original = taskFixture({ timelineRecords: [slotFixture("first"), second, history] });
  const api = fixture([original]);
  const resources = await nativeResources(api);
  assert.equal(resources.length, 2);
  const first = resources.find(item => item.parsed.fields.startTime === "15:00")!;
  const body = first.body.replace("DTSTART:20261106T070000Z", "DTSTART:20261106T080000Z")
    .replace("DTEND:20261106T080000Z", "DTEND:20261106T090000Z");
  api.conflictNextSave();
  const revised = await api.request("PUT", first.path, body, { "If-Match": first.etag });
  assert.equal(revised.status, 204);
  const stored = api.profile.data.tasks![0];
  assert.equal(stored.timelineRecords?.length, 3);
  assert.deepEqual(stored.timelineRecords?.find(item => item.id === second.id), second);
  assert.deepEqual(stored.timelineRecords?.find(item => item.id === history.id), history);
  assert.equal(stored.dueDate, original.dueDate);
  assert.equal(stored.estimatedHours, original.estimatedHours);
  assert.equal((await api.request("DELETE", first.path, undefined, { "If-Match": revised.headers.get("ETag")! })).status, 204);
  assert.equal((await api.request("GET", first.path)).status, 404);
  assert.equal(api.profile.data.tasks![0].timelineRecords?.find(item => item.id === "first")?.executionStatus, "cancelled");
  assert.deepEqual(api.profile.data.tasks![0].timelineRecords?.find(item => item.id === "second"), second);
  assert.equal((await nativeResources(api)).length, 1);
});

test("cancelling the last slot keeps the task and cannot recreate the cancelled resource", async () => {
  const api = fixture([taskFixture()]);
  const [allDay] = await nativeResources(api);
  const timed = allDay.body.replace(/DTSTART;VALUE=DATE:\d+/, "DTSTART:20261106T070000Z")
    .replace(/DTEND;VALUE=DATE:\d+/, "DTEND:20261106T080000Z");
  const updated = await api.request("PUT", allDay.path, timed, { "If-Match": allDay.etag });
  assert.equal(updated.status, 204);
  assert.equal((await api.request("DELETE", allDay.path, undefined, { "If-Match": updated.headers.get("ETag")! })).status, 204);
  assert.equal(api.profile.data.tasks?.length, 1);
  assert.equal((await api.request("GET", allDay.path)).status, 404);
  const [fallback] = await nativeResources(api);
  assert.notEqual(fallback.path, allDay.path);
  assert.equal((await api.request("PUT", fallback.path, fallback.body.replace("SUMMARY:NavoPath task", "SUMMARY:Still a task"))).status, 204);
  const [editedFallback] = await nativeResources(api);
  assert.equal(editedFallback.path, fallback.path);
  assert.equal(editedFallback.parsed.fields.title, "Still a task");
  assert.equal((await api.request("PUT", allDay.path, timed)).status, 404);
  assert.equal(api.profile.data.tasks?.length, 1);
});

test("deleting an unscheduled task writes a task tombstone; local task deletion removes all its slots", async () => {
  const api = fixture([taskFixture()]);
  const [resource] = await nativeResources(api);
  assert.equal((await api.request("DELETE", resource.path, undefined, { "If-Match": resource.etag })).status, 204);
  assert.equal(api.profile.data.tasks?.length, 0);
  assert.ok(api.profile.data.sync?.deleted?.["tasks:native-task"]);
  assert.equal((await api.request("PUT", resource.path, resource.body)).status, 404);
  const slots = fixture([taskFixture({ timelineRecords: [slotFixture("one"), slotFixture("two")] })]);
  const paths = await nativeResources(slots);
  slots.profile.data.tasks = [];
  for (const { path } of paths) assert.equal((await slots.request("GET", path)).status, 404);
});

test("preserves overnight slots, legacy schedules and Apple alarms on individual slots", async () => {
  const api = fixture([taskFixture({ timelineRecords: [slotFixture("night", {
    scheduledStart: "23:00", scheduledEnd: "01:00", scheduledEndDate: "2026-11-07",
  })] }), taskFixture({ id: "legacy", scheduledDate: "2026-11-06", scheduledStart: "10:00", scheduledEnd: "11:00" })]);
  const resources = await nativeResources(api);
  const night = resources.find(item => item.parsed.fields.startTime === "23:00")!;
  assert.equal(night.parsed.fields.endDate, "2026-11-07");
  const alarm = night.body.replace("END:VEVENT", "LOCATION:Library\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder\r\nEND:VALARM\r\nEND:VEVENT");
  assert.equal((await api.request("PUT", night.path, alarm)).status, 204);
  api.profile.data.tasks![0].title = "Renamed after Apple edit";
  const reloaded = await api.request("GET", night.path);
  assert.match(await reloaded.text(), /LOCATION:Library[\s\S]+BEGIN:VALARM/);
  const legacy = resources.find(item => item.parsed.fields.startTime === "10:00")!;
  assert.equal((await api.request("PUT", legacy.path, legacy.body.replace("SUMMARY:NavoPath task", "SUMMARY:Legacy edit"))).status, 204);
  assert.equal((await api.request("GET", legacy.path)).status, 200);
  assert.equal(api.profile.data.tasks![1].scheduledDate, undefined);
  assert.equal(api.profile.data.tasks![1].timelineRecords?.[0].scheduledStart, "10:00");
});

test("exports native recurring tasks once and supports whole-series changes", async () => {
  const api = fixture([taskFixture({ recurrence: { mode: "scheduled", frequency: "weekly", startDate: "2026-11-06", startTime: "23:00", durationMinutes: 120 } })]);
  const [series] = await nativeResources(api);
  assert.equal(series.parsed.fields.recurrence?.frequency, "weekly");
  assert.equal(series.parsed.fields.endDate, "2026-11-07");
  assert.equal((await api.request("PUT", series.path, series.body.replace("FREQ=WEEKLY", "FREQ=DAILY"))).status, 204);
  assert.equal(api.profile.data.tasks![0].recurrence?.frequency, "daily");
  assert.equal((await nativeResources(api)).length, 1);
});

test("slot identities survive reordering and remain distinct for Unicode and escaped-looking identifiers", async () => {
  const api = fixture([taskFixture({ id: "中文任务", timelineRecords: [
    slotFixture("slot.x"), slotFixture("slot_2e_x"),
  ] })]);
  const before = (await nativeResources(api)).map(item => [item.path, item.parsed.uid]).sort();
  assert.equal(new Set(before.map(item => item[0])).size, 2);
  api.profile.data.tasks![0].timelineRecords!.reverse();
  assert.deepEqual((await nativeResources(api)).map(item => [item.path, item.parsed.uid]).sort(), before);
});

test("cancels a legacy schedule without reusing its deleted calendar URL", async () => {
  const api = fixture([taskFixture({ scheduledDate: "2026-11-06", scheduledStart: "10:00", scheduledEnd: "11:00" })]);
  const [legacy] = await nativeResources(api);
  assert.equal((await api.request("DELETE", legacy.path)).status, 204);
  assert.equal((await api.request("GET", legacy.path)).status, 404);
  assert.equal(api.profile.data.tasks?.length, 1);
  const [allDay] = await nativeResources(api);
  assert.notEqual(allDay.path, legacy.path);
  assert.equal(allDay.parsed.fields.startTime, undefined);
});

test("accepts iCloud-originated events moved to NavoPath with organizer, attendee, METHOD:PUBLISH, VTIMEZONE, and preserves Apple fields", async () => {
  const api = fixture();
  const movedEvent = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Apple Inc.//Mac OS X 15.0//EN",
    "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE",
    "TZID:GMT+0800",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:GMT+8",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:icloud-moved-event-1",
    "DTSTAMP:20261221T010000Z",
    "DTSTART;TZID=GMT+0800:20261221T140000",
    "DTEND;TZID=GMT+0800:20261221T153000",
    "SUMMARY:Moved from iCloud",
    "DESCRIPTION:Original notes",
    "LOCATION:Study Room",
    "X-APPLE-STRUCTURED-LOCATION;VALUE=URI:geo:31.2304,121.4737",
    'ORGANIZER;CN="Owner":mailto:owner@icloud.com',
    "ATTENDEE;CN=Guest;PARTSTAT=ACCEPTED:mailto:guest@example.com",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Alert",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const movedPath = calendar + "icloud-moved-event-1.ics";
  const created = await api.request("PUT", movedPath, movedEvent, { "If-None-Match": "*" });
  assert.equal(created.status, 201);
  const stored = api.profile.data.tasks!.at(-1)!;
  assert.equal(stored.title, "Moved from iCloud");
  assert.equal(stored.timelineRecords?.[0].scheduledDate, "2026-12-21");
  assert.equal(stored.timelineRecords?.[0].scheduledStart, "14:00");
  assert.equal(stored.timelineRecords?.[0].scheduledEnd, "15:30");

  // Rename in NavoPath and confirm Apple metadata survives round-trip
  stored.title = "Renamed in NavoPath";
  stored.updatedAt = "2026-12-21T02:00:00Z";
  const fetched = await api.request("GET", movedPath);
  assert.equal(fetched.status, 200);
  const text = await fetched.text();
  assert.match(text, /SUMMARY:Renamed in NavoPath/);
  assert.match(text, /ORGANIZER/);
  assert.match(text, /ATTENDEE/);
  assert.match(text, /X-APPLE-STRUCTURED-LOCATION/);
  assert.match(text, /BEGIN:VALARM/);
});

test("accepts zero-duration timed events, all-day events without DTEND, and WEEKLY with WKST while rejecting YEARLY", async () => {
  const api = fixture();
  const zeroTimed = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple//iPad//EN", "BEGIN:VEVENT",
    "UID:zero-duration", "DTSTAMP:20261221T010000Z",
    "DTSTART:20261221T155000Z", "DTEND:20261221T155000Z",
    "SUMMARY:Milestone", "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const zeroRes = await api.request("PUT", calendar + "zero.ics", zeroTimed, { "If-None-Match": "*" });
  assert.equal(zeroRes.status, 201);
  const zeroTask = api.profile.data.tasks!.at(-1)!;
  assert.equal(zeroTask.timelineRecords?.[0].scheduledDate, "2026-12-21");
  assert.equal(zeroTask.timelineRecords?.[0].scheduledStart, "23:50");
  assert.equal(zeroTask.timelineRecords?.[0].scheduledEndDate, "2026-12-22");
  assert.equal(zeroTask.timelineRecords?.[0].scheduledEnd, "00:05");

  const allDayNoEnd = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple//iPad//EN", "BEGIN:VEVENT",
    "UID:all-day-no-end", "DTSTAMP:20261221T010000Z",
    "DTSTART;VALUE=DATE:20261222",
    "SUMMARY:Single Day", "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const dayRes = await api.request("PUT", calendar + "day.ics", allDayNoEnd, { "If-None-Match": "*" });
  assert.equal(dayRes.status, 201);
  const dayTask = api.profile.data.tasks!.at(-1)!;
  assert.equal(dayTask.timelineRecords?.[0].scheduledDate, "2026-12-22");
  assert.equal(dayTask.timelineRecords?.[0].scheduledEndDate, "2026-12-22");

  const wkstWeekly = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple//iPad//EN", "BEGIN:VEVENT",
    "UID:wkst-weekly", "DTSTAMP:20261221T010000Z",
    "DTSTART:20261221T070000Z", "DTEND:20261221T080000Z",
    "RRULE:FREQ=WEEKLY;WKST=SU",
    "SUMMARY:Weekly Sync", "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const wkstRes = await api.request("PUT", calendar + "wkst.ics", wkstWeekly, { "If-None-Match": "*" });
  assert.equal(wkstRes.status, 201);
  assert.equal(api.profile.data.tasks!.at(-1)!.recurrence?.frequency, "weekly");

  const yearly = wkstWeekly.replace("wkst-weekly", "yearly-bad").replace("FREQ=WEEKLY;WKST=SU", "FREQ=YEARLY");
  assert.equal((await api.request("PUT", calendar + "yearly.ics", yearly, { "If-None-Match": "*" })).status, 403);
});
