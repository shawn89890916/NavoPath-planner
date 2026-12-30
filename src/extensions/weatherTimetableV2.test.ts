import { describe, expect, it, vi } from "vitest";
import type { CalendarEvent, PlannerData, Settings } from "../types";
import type { ExtensionPackage, PluginLauncherStatus } from "./types";
import { loadV2Preview, type V2PreviewBridge } from "./runtimeV2Host";
import { isCalendarBackgroundVisible } from "./calendarBackgrounds";
import { validateWeatherUrl } from "./runtimeV2Courses";
import { listTimetables } from "../../community-plugins/class-timetable/parser";
import weatherPlugin from "../../plugin-previews/weather/main";
import timetablePlugin from "../../plugin-previews/class-timetable/main";

function makeData(events: CalendarEvent[] = []): PlannerData {
  return {
    version: 2,
    projects: [],
    tasks: [],
    events,
    updatedAt: "2026-12-26T00:00:00.000Z",
  } as unknown as PlannerData;
}

function makeSettings(language: "zh" | "en" = "en"): Settings {
  return { language, dayStartTime: "04:00" } as unknown as Settings;
}

function makePackage(id: string, permissions: string[]): ExtensionPackage {
  return {
    manifest: {
      id,
      name: id,
      version: "2.0.0-beta.1",
      apiVersion: 2,
      kind: "plugin",
      main: "main.js",
      author: "NavoPath",
      description: id,
      minAppVersion: "2.2.3-beta.27",
      platforms: ["desktop", "web", "mobile"],
      permissions: permissions as ExtensionPackage["manifest"]["permissions"],
    },
    files: { "main.js": { encoding: "utf8", data: "export default { onload(){} };" } },
  } as unknown as ExtensionPackage;
}

describe("Weather Runtime 2", () => {
  it("validates weather URLs against SSRF and non-HTTPS schemes", () => {
    expect(validateWeatherUrl("https://api.open-meteo.com/v1/forecast?latitude=30&longitude=120").hostname).toBe("api.open-meteo.com");
    expect(validateWeatherUrl("http://localhost:8080/forecast").hostname).toBe("localhost");
    expect(validateWeatherUrl("http://127.0.0.1:3000/forecast").hostname).toBe("127.0.0.1");
    for (const bad of [
      "http://api.open-meteo.com/v1/forecast",
      "https://user:pass@api.open-meteo.com/v1/forecast",
      "https://10.0.0.1/forecast",
      "https://169.254.169.254/latest/meta-data",
      "https://192.168.1.1/forecast",
      "https://172.16.0.5/forecast",
      "https://internal.local/forecast",
      "file:///etc/passwd",
    ]) {
      expect(() => validateWeatherUrl(bad), bad).toThrow();
    }
  });

  it("denies weather network and launcher status capabilities to other plugins", async () => {
    const pkg = makePackage("other", ["network.weather", "ui.launcherStatus"]);
    const bridge: V2PreviewBridge = {
      key: "official:other",
      platform: "web",
      host: {
        getData: () => makeData(),
        saveData: async () => {},
        getSettings: () => makeSettings(),
        saveSettings: async () => {},
        toast: () => {},
        getAccountId: () => "u1",
        internal: {},
      },
      isCurrent: () => true,
      setLauncherStatus: () => {},
      registerTaskGroup: () => () => {},
      register: () => () => {},
    };
    await expect(loadV2Preview(pkg, bridge, async () => ({ default: { onload() {} } }))).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
  });

  it("seeds legacy forecast cache, isolates device apiKey, falls back offline, and clears launcher status on dispose", async () => {
    const config: Record<string, unknown> = {
      city: "Hangzhou, Zhejiang, China",
      cityShort: "Hangzhou",
      latitude: 30.27,
      longitude: 120.15,
      unit: "celsius",
      intervalMinutes: 30,
      endpoint: "https://api.open-meteo.com/v1/forecast",
    };
    const legacyForecast = {
      latitude: 30.27,
      longitude: 120.15,
      unit: "celsius",
      current: 18,
      high: 21,
      low: 12,
      precipitation: 10,
      weather_code: 2,
      timestamp: Date.now() - 60_000,
    };
    const v2Store = new Map<string, unknown>();
    const deviceStore = new Map<string, unknown>([["apiKey", "device-secret"]]);
    const statuses: Array<PluginLauncherStatus | undefined> = [];
    const requestedUrls: string[] = [];
    let shouldFail = false;

    const bridge: V2PreviewBridge = {
      key: "official:weather",
      platform: "web",
      host: {
        getData: () => makeData(),
        saveData: async () => {},
        getSettings: () => makeSettings("en"),
        saveSettings: async () => {},
        toast: () => {},
        getAccountId: () => "u1",
        internal: {},
      },
      isCurrent: () => true,
      setLauncherStatus: status => { statuses.push(status); },
      registerTaskGroup: () => () => {},
      register: () => () => {},
      settings: {
        read: key => (Object.hasOwn(config, key) ? config[key] as never : null),
        write: async (key, value) => { config[key] = value; },
        update: async patch => { Object.assign(config, patch); },
      },
      storage: {
        read: async key => v2Store.has(key)
          ? { status: "value", revision: "1", value: v2Store.get(key) as never }
          : { status: "absent", revision: null },
        readLegacy: async key => (key === "forecast" ? legacyForecast : null) as never,
        readDevice: async key => (deviceStore.get(key) ?? null) as never,
        writeDevice: async (key, value) => { deviceStore.set(key, value); },
        write: async (key, cmd) => {
          if (cmd.kind === "set") v2Store.set(key, cmd.value);
          return { status: "committed", revision: "2" };
        },
        subscribe: () => () => {},
      },
      fetch: vi.fn(async (input: string | URL | Request) => {
        requestedUrls.push(String(input));
        if (shouldFail) return new Response("boom", { status: 503 });
        return Response.json({
          current: { temperature_2m: 22, weather_code: 0 },
          daily: { temperature_2m_max: [25], temperature_2m_min: [15], precipitation_probability_max: [5] },
        });
      }) as typeof fetch,
    };

    const pkg = makePackage("weather", [
      "network.weather", "settings.read", "settings.write",
      "storage.read", "storage.write", "ui.launcherStatus", "ui.workspace",
    ]);
    const loaded = await loadV2Preview(pkg, bridge, async () => ({ default: weatherPlugin }));
    expect(requestedUrls.length).toBe(1);
    expect(requestedUrls[0]).toContain("apikey=device-secret");
    expect(v2Store.has("forecast")).toBe(true);
    expect(statuses.some(s => s?.label.includes("Hangzhou") && s.label.includes("22°C") && s.weather === "sun")).toBe(true);

    // Simulate offline failure on subsequent activation: legacy cache keeps rendering.
    shouldFail = true;
    v2Store.clear();
    await loaded.dispose();
    expect(statuses.at(-1)).toBeUndefined();

    const offline = await loadV2Preview(pkg, bridge, async () => ({ default: weatherPlugin }));
    expect(statuses.some(s => s?.label.includes("18°C") && s.weather === "cloud")).toBe(true);
    await offline.dispose();
    expect(statuses.at(-1)).toBeUndefined();
  });
});

describe("Class Timetable Runtime 2", () => {
  it("denies calendar.background and calendar.courses to other plugins", async () => {
    const pkg = makePackage("other", ["calendar.background", "calendar.courses"]);
    const bridge: V2PreviewBridge = {
      key: "official:other",
      platform: "web",
      host: {
        getData: () => makeData(),
        saveData: async () => {},
        getSettings: () => makeSettings(),
        saveSettings: async () => {},
        toast: () => {},
        getAccountId: () => "u1",
        internal: {},
      },
      isCurrent: () => true,
      subscribeWorkspace: () => () => {},
      registerTaskGroup: () => () => {},
      register: () => () => {},
    };
    await expect(loadV2Preview(pkg, bridge, async () => ({ default: { onload() {} } }))).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
  });

  it("controls fixed-course background visibility, preserves non-course events, and stays V1-readable on rollback", async () => {
    const personalEvent: CalendarEvent = {
      id: "personal-1",
      title: "Dentist",
      date: "2026-12-28",
      startTime: "10:00",
      endTime: "11:00",
      category: "personal",
      details: "",
      createdAt: "2026-12-26T00:00:00.000Z",
    };
    let data = makeData([personalEvent]);
    let ctxRef: Parameters<typeof timetablePlugin.onload>[0] | undefined;
    const bridge: V2PreviewBridge = {
      key: "official:class-timetable",
      platform: "web",
      host: {
        getData: () => data,
        saveData: async next => { data = next; },
        getSettings: () => makeSettings("en"),
        saveSettings: async () => {},
        toast: () => {},
        getAccountId: () => "u1",
        internal: {},
      },
      isCurrent: () => true,
      subscribeWorkspace: () => () => {},
      registerTaskGroup: () => () => {},
      register: () => () => {},
      settings: {
        read: () => 90,
        write: async () => {},
        update: async () => {},
      },
    };
    const pkg = makePackage("class-timetable", [
      "calendar.background", "calendar.courses", "settings.read", "settings.write", "ui.workspace", "ui.settings",
    ]);
    const wrapped = {
      onload: async (ctx: Parameters<typeof timetablePlugin.onload>[0]) => {
        ctxRef = ctx;
        return timetablePlugin.onload(ctx);
      },
    };
    const loaded = await loadV2Preview(pkg, bridge, async () => ({ default: wrapped }));

    const merged = await ctxRef!.calendar.courses.merge(
      [{ id: "c1", title: "Math", date: "2026-12-28", startTime: "08:00", endTime: "09:30", details: "Room 101" }],
      { id: "fall-2026", name: "Fall 2026", color: "#a9c2f5" },
    );
    expect(merged.added).toBe(1);
    const courseEvent = data.events.find(e => e.fixedCourse === true)!;
    expect(courseEvent).toBeDefined();
    expect(isCalendarBackgroundVisible(courseEvent)).toBe(true);

    // Duplicate merge is ignored; personal event is untouched.
    const dup = await ctxRef!.calendar.courses.merge(
      [{ id: "c1", title: "Math", date: "2026-12-28", startTime: "08:00", endTime: "09:30" }],
      { id: "fall-2026", name: "Fall 2026", color: "#a9c2f5" },
    );
    expect(dup.added).toBe(0);
    expect(data.events.some(e => e.id === "personal-1")).toBe(true);

    // V1 rollback compatibility: V1 parser reads the exact group written by V2.
    const v1Groups = listTimetables(data);
    expect(v1Groups).toHaveLength(1);
    expect(v1Groups[0].name).toBe("Fall 2026");

    // Hiding the group hides its fixed-course background immediately.
    await ctxRef!.calendar.courses.updateGroup("fall-2026", { hidden: true });
    expect(isCalendarBackgroundVisible(data.events.find(e => e.fixedCourse === true)!)).toBe(false);

    // Update, skip, restore, reschedule, holiday, and day-swap operations work via V2 bridge.
    await ctxRef!.calendar.courses.updateCourse(courseEvent.id, { details: "Room 202", repeat: "weekly" });
    expect(data.events.find(e => e.id === courseEvent.id)?.details).toBe("Room 202");
    await ctxRef!.calendar.courses.skipOccurrence(courseEvent.id, "2026-12-28");
    expect(data.events.find(e => e.id === courseEvent.id)?.excludedDates).toEqual(["2026-12-28"]);
    await ctxRef!.calendar.courses.restoreOccurrence(courseEvent.id, "2026-12-28");
    expect(data.events.find(e => e.id === courseEvent.id)?.excludedDates).toBeUndefined();
    await ctxRef!.calendar.courses.rescheduleOccurrence(courseEvent.id, "2026-12-28", {
      date: "2026-12-29", startTime: "10:00", endTime: "11:30", details: "Lab 3", scope: "single",
    });
    expect(data.events.some(e => e.fixedCourse && e.date === "2026-12-29" && e.details === "Lab 3")).toBe(true);
    const holidays = await ctxRef!.calendar.courses.setHolidays(["2026-12-31"], true, { label: "Break" });
    expect(holidays.holidays.map(h => h.date)).toEqual(["2026-12-31"]);
    const swapped = await ctxRef!.calendar.courses.setDaySwap("2027-01-03", 1);
    expect(swapped.daySwaps.map(s => [s.date, s.sourceWeekday])).toEqual([["2027-01-03", 1]]);
    expect((await ctxRef!.calendar.courses.getOverrides()).holidays).toHaveLength(1);

    // Deleting the group removes only its courses, never personal events.
    await ctxRef!.calendar.courses.removeGroup("fall-2026");
    expect(data.events.map(e => e.id)).toEqual(["personal-1"]);

    // Disposing revokes background visibility provider cleanly.
    await loaded.dispose();
    expect(isCalendarBackgroundVisible(courseEvent)).toBe(false);
  });
});
