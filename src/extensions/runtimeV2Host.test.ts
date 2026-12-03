import { afterEach, describe, expect, it, vi } from "vitest";
import { loadV2Preview, type V2PreviewBridge } from "./runtimeV2Host";
import type { ExtensionPackage, ExtensionContribution, ExtensionTaskGroup, ExtensionHost } from "./types";
import type { PluginContextV2, V2MetricsProvider, V2RecurrenceRules } from "./sdkV2";
import { pluginEntityKeys } from "./pluginTaskCommands";
import scheduleTemplates from "../../plugin-previews/schedule-templates/main";
import pomodoro from "../../plugin-previews/pomodoro/main";
import countdown from "../../plugin-previews/countdown/main";
import flowtime from "../../plugin-previews/flowtime/main";
import habits from "../../plugin-previews/habits/main";
import { getFocusTimerPreset, getTimerMode, onTimerModeRemoving } from "./timers";
import { emitPluginEvent } from "./runtime";

function fixture() {
  const tasks = [
    { id: "one", title: "Read", completed: false, projectId: "project", dueDate: "", estimatedHours: 0.5, notes: "private host field" },
    { id: "two", title: "Done", completed: true },
  ];
  let current = true;
  const views = new Map<string, ExtensionContribution>();
  const settings = new Map<string, ExtensionContribution>();
  const groups = new Map<string, ExtensionTaskGroup>();
  const host: ExtensionHost = {
    getData: () => ({ tasks } as any), saveData: vi.fn(),
    getSettings: () => ({ language: "en" } as any), saveSettings: vi.fn(),
    toast: vi.fn(), getAccountId: () => "alice", internal: { secret: true },
  };
  const bridge: V2PreviewBridge = {
    key: "official:preview-sample", host, platform: "web", isCurrent: () => current,
    registerTaskGroup(group) { groups.set(group.id, group); return () => { groups.delete(group.id); }; },
    register(kind, value) {
      const map = kind === "views" ? views : settings;
      map.set(value.id, value);
      return () => { map.delete(value.id); };
    },
  };
  const pkg: ExtensionPackage = {
    manifest: {
      id: "preview-sample", name: "Sample", description: "Sample", author: "Sample",
      version: "1.0.0", minAppVersion: "1.7.0-beta.139", kind: "plugin",
      platforms: ["web"], apiVersion: 2, main: "main.js",
      permissions: ["tasks.read", "ui.tasksGroup", "ui.workspace", "ui.planning", "ui.settings", "ui.toast"],
    },
    files: { "main.js": { encoding: "utf8", data: "export default {}" } },
  };
  return { bridge, pkg, tasks, views, settings, groups, invalidate: () => { current = false; } };
}
afterEach(() => vi.restoreAllMocks());
describe("protocol 2 production preview bridge", () => {
  it("projects real host task data without exposing raw objects and registers stable native page contributions", async () => {
    const f = fixture();
    let ctx!: PluginContextV2;
    const cleanup = vi.fn();
    const loaded = await loadV2Preview(f.pkg, f.bridge, async () => ({ default: {
      onload(context) {
        ctx = context;
        ctx.ui.registerTaskGroup({ id: "read", name: "Reading", resolve: () => ["one", "unknown"], actions: [{ id: "add", label: "Add reading task", input: "select" }], choices: () => [{ value: "book", label: "Book" }], invoke: (_id, value) => { if (value !== "book") throw new Error("Invalid book"); } });
        ctx.ui.registerWorkspacePage({ id: "work", name: "Work", mount: () => cleanup });
        ctx.ui.registerPlanningView({ id: "plan", name: "Plan", mount: () => {} });
        ctx.ui.registerSettingsPage({ id: "options", name: "Options", mount: () => {} });
      },
    } }));
    expect(ctx).not.toHaveProperty("app");
    expect(await ctx.tasks.list()).toEqual([{ id: "one", title: "Read", completed: false, projectId: "project", dueDate: undefined, estimateMinutes: 30, updatedAt: undefined }]);
    expect((await ctx.tasks.list({ ids: ["two"], includeCompleted: true }))[0].id).toBe("two");
    const projected = await ctx.tasks.list();
    (projected[0] as { title: string }).title = "edited";
    expect(f.tasks[0].title).toBe("Read");
    await expect(ctx.tasks.execute({ kind: "create", operationId: "x", title: "X" })).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(f.bridge.host.saveData).not.toHaveBeenCalled();
    expect(f.views.get("official:preview-sample:ui.planning:plan")?.planningView).toBe(true);
    expect(f.settings.size).toBe(1);
    const group = f.groups.get("official:preview-sample:ui.tasksGroup:read")!;
    expect(await group.resolve(["one"])).toEqual(["one"]);
    expect(await group.choices!("add")).toEqual([{ value: "book", label: "Book" }]);
    await expect(group.invoke!("add")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(group.invoke!("add", "book")).resolves.toBeUndefined();
    const page = f.views.get("official:preview-sample:ui.workspace:work")!;
    const off = await page.mount({} as HTMLElement);
    await loaded.dispose();
    if (typeof off === "function") await off();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(f.views.size + f.settings.size + f.groups.size).toBe(0);
    await expect(ctx.tasks.list()).rejects.toMatchObject({ code: "INACTIVE" });
  });
  it("loads only the official timeline preset editor and revokes its model on cleanup", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["ui.timelinePresets"];
    const importer = vi.fn(async () => ({ default: scheduleTemplates }));
    await expect(loadV2Preview(f.pkg, f.bridge, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();

    f.pkg.manifest.id = "schedule-templates";
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, key: "official:schedule-templates" }, importer);
    const editor = f.views.get("official:schedule-templates:ui.timelinePresets:schedule-templates")!.timelinePresets!;
    const stamp = "2026-12-02T00:00:00Z";
    const custom = { id: "old-profile", title: "Old profile", slots: [], createdAt: stamp, updatedAt: stamp };
    const [builtIn] = editor.resolve([custom], "en");
    const changedBuiltIn = { ...builtIn, title: "My school day", createdAt: stamp, updatedAt: stamp };
    const saved = editor.edit([custom], { kind: "save", preset: changedBuiltIn, expectedUpdatedAt: "" })!;
    expect(editor.resolve(saved, "zh").map(row => row.title)).toEqual(["My school day", "默认 2", "Old profile"]);
    expect(editor.edit(saved, { kind: "delete", id: builtIn.id, expectedUpdatedAt: stamp })).toBeNull();
    expect(editor.edit(saved, { kind: "save", preset: { ...custom, title: "Stale" }, expectedUpdatedAt: "" })).toBeNull();
    expect(f.bridge.host.saveData).not.toHaveBeenCalled();
    await loaded.dispose();
    expect(f.views.size).toBe(0);
    expect(() => editor.resolve(saved, "en")).toThrow("Plugin contribution ended");
  });
  it("registers independently loaded habit recurrence rules without publishing host data or a blank view", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["recurrence.rule", "recurrence.editor"];
    const importer = vi.fn(async () => ({ default: habits }));
    await expect(loadV2Preview(f.pkg, f.bridge, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();

    f.pkg.manifest.id = "habits";
    const unavailable = vi.fn();
    f.pkg.manifest.permissions = ["recurrence.rule"];
    const bridge = { ...f.bridge, key: "official:habits", registerHabitRecurrence: unavailable };
    await expect(loadV2Preview(f.pkg, bridge, importer)).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(unavailable).not.toHaveBeenCalled();
    f.pkg.manifest.permissions = ["recurrence.rule", "recurrence.editor"];
    const providers = new Set<V2RecurrenceRules>();
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, key: "official:habits",
      registerHabitRecurrence(rule) { providers.add(rule); return () => { providers.delete(rule); }; },
    }, importer);
    const [rules] = providers;
    const row = { createdAt: "2026-12-03", startDate: "2026-12-01", endDate: "2026-12-07",
      frequencyRule: "custom" as const, activeWeekdays: [4], notes: "Host-only" };
    expect(rules.isDue(row, "2026-12-03")).toBe(true);
    expect(rules.isDue(row, "2026-12-04")).toBe(false);
    expect(rules.includesDate(row, "2026-12-04")).toBe(true);
    expect(rules.includesDate(row, "2026-12-08")).toBe(false);
    const editor = rules.editor!;
    expect(editor.form("en").fields.map(field => field.key)).toEqual(["project", "enabled", "tracking", "target", "duration", "weekdays"]);
    const draft = { creating: false, title: " Refined ", notes: "A note", projectId: "", trackingType: "duration" as const,
      duration: "31", startDate: "2026-12-01", endDate: "2026-11-30", activeWeekdays: [4], targetCount: "", enabled: true };
    expect(editor.resolve(draft, { title: "Old", defaultDurationMinutes: 45 })).toMatchObject({
      title: "Refined", notes: "A note", defaultDurationMinutes: 45, activeWeekdays: [4], endDate: undefined,
    });
    expect(f.views.size).toBe(0);
    expect(f.bridge.host.saveData).not.toHaveBeenCalled();
    await loaded.dispose();
    expect(providers.size).toBe(0);
    expect(() => rules.isDue(row, "2026-12-03")).toThrow("Plugin contribution ended");
    expect(() => editor.form("en")).toThrow("Plugin contribution ended");
  });
  it("retains live Pomodoro settings and permits final settlement even after the preview is disabled", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["timer.mode", "settings.read", "settings.write", "ui.settings", "ui.toast"];
    let config = { focusMinutes: 8, rounds: 3 };
    const setLauncherStatus = vi.fn(), update = vi.fn(async patch => { config = { ...config, ...patch }; });
    const settings = { read: () => null, write: async () => {}, update };
    let context!: PluginContextV2;
    const importer = vi.fn(async () => ({ default: {
      onload(ctx: PluginContextV2) { context = ctx; pomodoro.onload(ctx); },
    } }));
    const timer = { canSettle: () => true, readConfig: () => config, setLauncherStatus };
    await expect(loadV2Preview(f.pkg, { ...f.bridge, timer, settings }, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();

    f.pkg.manifest.id = "pomodoro";
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, key: "official:pomodoro", timer, settings }, importer);
    let settlement: number | undefined;
    const prefs = { mode: "pomodoro", countdownSeconds: 1500 };
    const settle = onTimerModeRemoving((id, allowed) => {
      const clock = getTimerMode(id);
      if (allowed && clock) settlement = clock.workMilliseconds(clock.createRuntime(1, prefs), prefs, 1, 2001);
    });
    try {
      const clock = getTimerMode("pomodoro")!;
      expect(clock.normalizePreferences(prefs)).toMatchObject({ focusMinutes: 8, longBreakEvery: 3 });
      await context.settings.update({ focusMinutes: 12, autoStartNextPhase: false });
      expect(update).toHaveBeenCalledExactlyOnceWith({ focusMinutes: 12, autoStartNextPhase: false });
      expect(clock.createRuntime(1, prefs).phaseEndsAt).toBe(12 * 60_000 + 1);
      expect([...f.views.values()].map(view => view.timerMode)).toEqual(["pomodoro"]);
      expect(f.settings.size).toBe(1);
      emitPluginEvent("timer:changed", { mode: "pomodoro", phase: "break", running: true, displaySeconds: 120 });
      expect(setLauncherStatus).toHaveBeenLastCalledWith({ label: "Pomodoro · Break 2:00", active: true });
      f.invalidate();
      await loaded.dispose();
      expect(settlement).toBe(2000);
      expect(getTimerMode("pomodoro")).toBeUndefined();
      expect(f.views.size + f.settings.size).toBe(0);
      expect(setLauncherStatus).toHaveBeenLastCalledWith();
      await expect(context.settings.update({ focusMinutes: 1 })).rejects.toMatchObject({ code: "INACTIVE" });
    } finally { settle(); await loaded.dispose(); }
  });
  it("loads the official countdown without a separate timer launcher and restores its absolute deadline", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["timer.mode"];
    const timer = { canSettle: () => true, readConfig: () => ({}), setLauncherStatus: vi.fn() };
    const importer = vi.fn(async () => ({ default: countdown }));
    await expect(loadV2Preview(f.pkg, { ...f.bridge, timer }, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();
    f.pkg.manifest.id = "countdown";
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, timer, key: "official:countdown" }, importer);
    try {
      const clock = getTimerMode("countdown")!;
      const preferences = { mode: "countdown", countdownSeconds: 90 };
      const running = { ...clock.createRuntime(1_000, preferences, 5_000), countdownTaskId: "task", countdownRecordId: "record" };
      const restored = clock.normalizeRuntime(running, preferences, 6_000);
      expect(restored).toMatchObject({ countdownTaskId: "task", countdownRecordId: "record", countdownTargetAt: 5_000, running: true });
      const overrun = clock.advance(restored, preferences, 6_000);
      expect(overrun).toMatchObject({ phase: "overrun", phaseStartedAt: 5_000, displaySeconds: 1, countsAsWork: true, transitions: ["countdownComplete"] });
      expect(clock.advance(overrun.runtime, preferences, 7_000).transitions).toEqual([]);
      expect(clock.workMilliseconds(overrun.runtime, preferences, 6_000, 7_000)).toBe(1_000);
      expect(f.views.size + f.settings.size).toBe(0);
    } finally { await loaded.dispose(); }
    expect(getTimerMode("countdown")).toBeUndefined();
  });

  it("registers Flowtime advice without a clock, revokes it on disable and rejects other packages", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["timer.focusPreset"];
    const importer = vi.fn(async () => ({ default: flowtime }));
    await expect(loadV2Preview(f.pkg, f.bridge, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();
    f.pkg.manifest.id = "flowtime";
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, key: "official:flowtime" }, importer);
    try {
      expect(getFocusTimerPreset("flowtime")?.note(2_490, "en")).toBe("Focused 41m, suggested break 8m");
      expect(getTimerMode("flowtime")).toBeUndefined();
      expect([...f.views.values()].map(view => view.timerMode)).toEqual(["flowtime"]);
    } finally { await loaded.dispose(); }
    expect(getFocusTimerPreset("flowtime")).toBeUndefined();
    expect(f.views.size).toBe(0);
  });
  it("lists only linked tasks for the caller's requested entities", async () => {
    const f = fixture();
    const [digest] = (await pluginEntityKeys(f.bridge.key, ["book"])).keys();
    const taskId = "plugin-task-" + "a".repeat(64) + "-" + digest;
    f.tasks.push({ id: taskId, title: "Read book", completed: false });
    let ctx!: PluginContextV2;
    const loaded = await loadV2Preview(f.pkg, f.bridge, async () => ({ default: { onload(context) { ctx = context; } } }));
    expect(await ctx.tasks.list({ entityIds: ["book"] })).toMatchObject([{ id: taskId, entityId: "book" }]);
    expect(await ctx.tasks.list({ entityIds: [] })).toEqual([]);
    expect(await ctx.tasks.list({ entityIds: ["another"] })).toEqual([]);
    expect((await ctx.tasks.list()).find(task => task.id === taskId)).not.toHaveProperty("entityId");
    f.tasks.splice(f.tasks.findIndex(task => task.id === taskId), 1);
    expect(await ctx.tasks.resolveEntityLinks([taskId, "ordinary"], ["book"])).toEqual([{ taskId, entityId: "book" }]);
    await loaded.dispose();
    await expect(ctx.tasks.resolveEntityLinks([taskId], ["book"])).rejects.toMatchObject({ code: "INACTIVE" });
  });
  it("rejects unwired permissions and non-approved owners before importing code", async () => {
    const f = fixture(), importer = vi.fn();
    await expect(loadV2Preview(f.pkg, { ...f.bridge, key: "imported:preview-sample" }, importer)).rejects.toThrow("approved catalog");
    f.pkg.manifest.permissions = ["tasks.write"];
    await expect(loadV2Preview(f.pkg, f.bridge, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();
  });
  it("grants the WeRead connector only to active approved Reading", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["connections.weread"];
    const request = vi.fn(async () => ({ ok: true as const, connected: false }));
    const weread = { available: true, request };
    const importer = vi.fn();
    await expect(loadV2Preview(f.pkg, { ...f.bridge, weread }, importer)).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(importer).not.toHaveBeenCalled();

    f.pkg.manifest.id = "reading";
    let ctx!: PluginContextV2;
    const loaded = await loadV2Preview(f.pkg, { ...f.bridge, key: "official:reading", weread }, async () => ({
      default: { onload(context) { ctx = context; } },
    }));
    expect(ctx.connections.weread.available).toBe(true);
    await expect(ctx.connections.weread.request({ kind: "status" })).resolves.toEqual({ ok: true, connected: false });
    await loaded.dispose();
    await expect(ctx.connections.weread.request({ kind: "status" })).rejects.toMatchObject({ code: "INACTIVE" });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("delegates approved commands to the core adapter with activation-scoped ownership", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["tasks.write"];
    const execute = vi.fn(async () => ({ status: "accepted" as const, task: { id: "one", title: "Read", completed: false } }));
    f.bridge.host.executePluginTask = execute;
    let ctx!: PluginContextV2;
    const loaded = await loadV2Preview(f.pkg, f.bridge, async () => ({ default: { onload(context) { ctx = context; } } }));
    const command = { kind: "create", operationId: "one", title: "Read" } as const;
    expect(await ctx.tasks.execute(command)).toMatchObject({ status: "accepted" });
    expect(execute).toHaveBeenCalledWith("official:preview-sample", command, expect.any(Function));
    await loaded.dispose();
    await expect(ctx.tasks.execute(command)).rejects.toMatchObject({ code: "INACTIVE" });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("registers scoped metrics providers and removes them on disposal", async () => {
    const f = fixture();
    f.pkg.manifest.permissions = ["metrics.provider"];
    const providers = new Map<string, V2MetricsProvider>();
    const off = vi.fn(), invalidate = vi.fn();
    let emit: (() => void) | undefined;
    f.bridge.registerMetricsProvider = provider => {
      providers.set(provider.id, provider); return () => { providers.delete(provider.id); };
    };
    let ctx!: PluginContextV2;
    const loaded = await loadV2Preview(f.pkg, f.bridge, async () => ({ default: { onload(context) {
      ctx = context;
      ctx.metrics.registerProvider({ id: "minutes", name: "Minutes", query: facts => [{ label: "Actual", value: facts.actual.length }], subscribe: listener => { emit = listener; return off; } });
    } } }));
    const provider = providers.get("official:preview-sample:metrics.provider:minutes")!;
    expect(await provider.query({ planned: [], actual: [] })).toEqual([{ label: "Actual", value: 0 }]);
    provider.subscribe!(invalidate);
    emit!(); expect(invalidate).toHaveBeenCalledTimes(1);
    await expect(ctx.activity.query({ from: "2026-11-01T00:00:00Z", to: "2026-11-02T00:00:00Z" })).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    await loaded.dispose();
    expect(providers.size).toBe(0);
    emit!(); expect(invalidate).toHaveBeenCalledTimes(1); expect(off).toHaveBeenCalledTimes(1);
    await expect(provider.query({ planned: [], actual: [] })).rejects.toMatchObject({ code: "INACTIVE" });
  });
  it("does not activate a module whose import resolves after the account changes", async () => {
    const f = fixture(), onload = vi.fn();
    let finish!: (value: { default: { onload: typeof onload } }) => void;
    const pending = loadV2Preview(f.pkg, f.bridge, () => new Promise(resolve => { finish = resolve; }));
    f.invalidate(); finish({ default: { onload } });
    await expect(pending).rejects.toMatchObject({ code: "INACTIVE" });
    expect(onload).not.toHaveBeenCalled();
    expect(f.views.size).toBe(0);
  });
  it("clears partial registrations on a duplicate page or startup failure", async () => {
    const f = fixture();
    await expect(loadV2Preview(f.pkg, f.bridge, async () => ({ default: {
      onload(ctx) {
        ctx.ui.registerWorkspacePage({ id: "a", name: "A", mount: () => {} });
        ctx.ui.registerWorkspacePage({ id: "b", name: "B", mount: () => {} });
      },
    } }))).rejects.toThrow("Only one page");
    expect(f.views.size).toBe(0);
  });
});
