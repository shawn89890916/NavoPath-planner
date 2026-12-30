import type { ExtensionContribution, ExtensionTaskGroup, ExtensionHost, ExtensionPackage, ExtensionPlatform, Dispose, PluginLauncherStatus } from "./types";
import type { PluginModuleV2, V2ContributionKind, V2Page, V2TaskGroup, V2Task, V2TaskQuery, V2MetricsProvider, V2Command, V2TaskListView, V2TaskBoardView, V2TimelinePresets, V2RecurrenceRules, V2TimerMode, V2FocusTimerPreset } from "./sdkV2";
import { activateV2, negotiateV2, V2ContractError, type V2HostAdapter } from "./runtimeV2";
import { createResourceUrls, emitPluginEvent } from "./runtime";
import { registerCalendarBackground } from "./calendarBackgrounds";
import { registerFocusTimerPreset } from "./timers";
import { registerV2Timer, type V2TimerBridge } from "./runtimeV2Timer";
import { v2PreviewCapabilities, validV2PreviewPermissions } from "./v2PreviewPolicy";

export interface V2PreviewBridge {
  readonly key: string;
  readonly platform: ExtensionPlatform;
  readonly host: ExtensionHost;
  isCurrent(): boolean;
  registerTaskGroup(group: ExtensionTaskGroup): Dispose;
  registerMetricsProvider?(provider: V2MetricsProvider & { owner: string }): Dispose;
  registerHabitRecurrence?(rules: V2RecurrenceRules): Dispose;
  timer?: V2TimerBridge;
  storage?: V2HostAdapter["storage"];
  settings?: V2HostAdapter["settings"];
  subscribeWorkspace?(listener: () => void): Dispose;
  subscribeProjects?(listener: () => void): Dispose;
  registerCommand?(command: V2Command): Dispose;
  setLauncherStatus?(status?: PluginLauncherStatus): void;
  weread?: V2HostAdapter["weread"];
  fetch?: typeof globalThis.fetch;
  engagementEnabled?(): boolean;
  register(kind: "views" | "settingsPages", contribution: ExtensionContribution): Dispose;
}
import { projectPluginTask, validPluginEntityId, pluginEntityKeys, linkedPluginEntity } from "./pluginTaskCommands";

async function listTasks(bridge: V2PreviewBridge, query?: V2TaskQuery): Promise<readonly V2Task[]> {
  if (query !== undefined && (!query || typeof query !== "object" ||
    (query.ids !== undefined && (!Array.isArray(query.ids) || query.ids.some(id => typeof id !== "string"))) ||
    (query.includeCompleted !== undefined && typeof query.includeCompleted !== "boolean") ||
    (query.entityIds !== undefined && (!Array.isArray(query.entityIds) || query.entityIds.length > 1000 || query.entityIds.some(id => !validPluginEntityId(id)))))) {
    throw new V2ContractError("INVALID_INPUT", "Invalid task query");
  }
  const ids = query?.ids ? new Set(query.ids) : undefined;
  const entityKeys = query?.entityIds === undefined ? undefined : await pluginEntityKeys(bridge.key, query.entityIds);
  if (!bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
  return bridge.host.getData().tasks.flatMap(task => {
    if ((ids && !ids.has(task.id)) || (!query?.includeCompleted && task.completed)) return [];
    const entityId = entityKeys && linkedPluginEntity(task.id, entityKeys);
    if (entityKeys && entityId === undefined) return [];
    return [{ ...projectPluginTask(task), ...(entityId === undefined ? {} : { entityId }) }];
  });
}

/** Protocol 2 preview uses the real extension view registry, not native feature IDs.
 * Executable packages still run as trusted renderer code, not sandboxed code. */
export async function loadV2Preview(
  pkg: ExtensionPackage,
  bridge: V2PreviewBridge,
  importer: (url: string) => Promise<{ default?: PluginModuleV2 }> = url => import(/* @vite-ignore */ url),
) {
  if (!bridge.key.startsWith("official:") || pkg.manifest.apiVersion !== 2 ||
    bridge.key !== "official:" + pkg.manifest.id || !validV2PreviewPermissions(pkg.manifest.permissions) ||
    pkg.manifest.desktop !== undefined || pkg.manifest.styles !== undefined || pkg.manifest.mcp !== undefined ||
    pkg.manifest.settingsOptions !== undefined) {
    throw new Error("Protocol 2 preview requires an approved catalog plugin and supported permissions");
  }
  const permissions = pkg.manifest.permissions;
  const manifest = { apiVersion: 2 as const, permissions };
  const resources = createResourceUrls(pkg);
  // Older Pomodoro previews only supply the cycle timer.
  const legacy = bridge.key === "official:pomodoro" && permissions.includes("timer.mode") && !permissions.includes("timer.focusPreset")
    ? await Promise.all([import("../../plugin-previews/countdown/mode"), import("../../plugin-previews/flowtime/preset")]) : undefined;
  const registered = new Set<V2ContributionKind>();
  const boardLayout = bridge.key === "official:kanban" ? "kanban" : bridge.key === "official:matrix" ? "matrix" : undefined;
  const adapter: V2HostAdapter = {
    owner: bridge.key, platform: bridge.platform, language: bridge.host.getSettings().language,
    supported: new Set(v2PreviewCapabilities.filter(capability =>
      (capability !== "tasks.write" || !!bridge.host.executePluginTask) &&
      (capability !== "metrics.provider" || !!bridge.registerMetricsProvider) &&
      (capability !== "activity.recordCounter" || (bridge.key === "official:reading" && !!bridge.host.counterActivity)) &&
      (!capability.startsWith("storage.") || !!bridge.storage) &&
      (!capability.startsWith("settings.") || !!bridge.settings) &&
      (capability !== "projects.read" || !!bridge.subscribeProjects) &&
      (capability !== "workspace.today.read" || !!bridge.subscribeWorkspace) &&
      (capability !== "ui.command" || !!bridge.registerCommand) &&
      (capability !== "ui.taskList" || bridge.key === "official:list") &&
      (capability !== "ui.taskBoard" || boardLayout !== undefined) &&
      (capability !== "timer.mode" || (!!bridge.timer && bridge.key === "official:pomodoro")) &&
      (capability !== "timer.focusPreset" || bridge.key === "official:pomodoro") &&
      (!capability.startsWith("recurrence.") || (bridge.key === "official:habits" && !!bridge.registerHabitRecurrence)) &&
      (capability !== "ui.timelinePresets" || bridge.key === "official:schedule-templates") &&
      (capability !== "connections.weread" || (bridge.key === "official:reading" && !!bridge.weread)) &&
      (capability !== "network.weather" || bridge.key === "official:weather") &&
      (capability !== "ui.launcherStatus" || (bridge.key === "official:weather" && !!bridge.setLauncherStatus)) &&
      (capability !== "calendar.background" || bridge.key === "official:class-timetable") &&
      (capability !== "calendar.courses" || (bridge.key === "official:class-timetable" && !!bridge.subscribeWorkspace)))),
    granted: new Set(permissions), isCurrent: bridge.isCurrent,
    tasks: { list: query => listTasks(bridge, query),
      async resolveEntityLinks(taskIds, entityIds, signal) {
        if (!Array.isArray(taskIds) || taskIds.length > 10000 || taskIds.some(id => typeof id !== "string" || id.length > 200) ||
            !Array.isArray(entityIds) || entityIds.length > 1000 || entityIds.some(id => !validPluginEntityId(id))) throw new V2ContractError("INVALID_INPUT", "Invalid entity link query");
        const keys = await pluginEntityKeys(bridge.key, entityIds);
        if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
        return [...new Set(taskIds)].flatMap(taskId => {
          const entityId = linkedPluginEntity(taskId, keys);
          return entityId === undefined ? [] : [{ taskId, entityId }];
        });
      },
      execute: bridge.host.executePluginTask ? (command, signal) => bridge.host.executePluginTask!(bridge.key, command, () => !signal.aborted && bridge.isCurrent()) : undefined },
    dailyOverview: bridge.subscribeWorkspace && {
      async read() {
        const { readDailyOverviewSnapshot } = await import("./dailyOverviewSnapshot");
        if (!bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
        return readDailyOverviewSnapshot(bridge.host.getData());
      },
      subscribe: bridge.subscribeWorkspace,
    },
    projects: bridge.subscribeProjects && {
      listActive: () => bridge.host.getData().projects.filter(project => !project.completed)
        .map(({ id, title }) => ({ id, title })),
      subscribe: bridge.subscribeProjects,
    },
    settings: bridge.settings,
    storage: bridge.storage,
    weread: bridge.weread,
    setLauncherStatus: bridge.setLauncherStatus,
    network: bridge.key === "official:weather" ? {
      async fetchWeatherJson(rawUrl, options, signal) {
        const { validateWeatherUrl, readBoundedJson } = await import("./runtimeV2Courses");
        const url = validateWeatherUrl(rawUrl);
        if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Weather is inactive");
        const timeoutMs = Math.max(1000, Math.min(15_000, Number(options?.timeoutMs) || 15_000));
        const request = new AbortController();
        const onAbort = () => request.abort();
        signal.addEventListener("abort", onAbort, { once: true });
        const timer = setTimeout(() => request.abort(), timeoutMs);
        try {
          const fetcher = bridge.fetch ?? globalThis.fetch;
          const response = await fetcher(url.href, { signal: request.signal, cache: "no-store", redirect: "error" });
          return await readBoundedJson(response);
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", onAbort);
        }
      },
    } : undefined,
    calendar: bridge.key === "official:class-timetable" ? {
      registerBackground(predicate) {
        let active = true;
        const off = registerCalendarBackground(event => active && bridge.isCurrent() && predicate({
          fixedCourse: event.fixedCourse,
          timetableHidden: event.timetableHidden,
          timetableId: event.timetableId,
        }));
        emitPluginEvent("calendar:backgrounds-changed");
        return () => {
          if (!active) return;
          active = false;
          off();
          emitPluginEvent("calendar:backgrounds-changed");
        };
      },
      courses: bridge.subscribeWorkspace ? {
        async list(signal) {
          const { listCourses } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          return listCourses(bridge.host.getData());
        },
        async merge(events, group, signal) {
          const { mergeCourses } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, result } = mergeCourses(current, events, group);
          if (next !== current) await bridge.host.saveData(next);
          return result;
        },
        async updateGroup(id, patch, signal) {
          const { updateCourseGroup } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = updateCourseGroup(current, id, patch);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async removeGroup(id, signal) {
          const { removeCourseGroup } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = removeCourseGroup(current, id);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async removeCourse(id, signal) {
          const { removeCourseById } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = removeCourseById(current, id);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async updateCourse(id, patch, signal) {
          const { patchCourseById } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = patchCourseById(current, id, patch);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async skipOccurrence(id, date, signal) {
          const { skipCourseDate } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = skipCourseDate(current, id, date);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async restoreOccurrence(id, date, signal) {
          const { restoreCourseDate } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = restoreCourseDate(current, id, date);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async rescheduleOccurrence(id, occurrenceDate, target, signal) {
          const { rescheduleCourseDate } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, changed } = rescheduleCourseDate(current, id, occurrenceDate, target);
          if (changed) await bridge.host.saveData(next);
          return changed;
        },
        async getOverrides(signal) {
          const { getOverrides } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          return getOverrides(bridge.host.getData());
        },
        async setHolidays(dates, enabled, options, signal) {
          const { applyTimetableHolidays } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, overrides } = applyTimetableHolidays(current, dates, enabled, options);
          await bridge.host.saveData(next);
          return overrides;
        },
        async setDaySwap(date, sourceWeekday, options, signal) {
          const { applyTimetableDaySwap } = await import("./runtimeV2Courses");
          if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
          const current = bridge.host.getData();
          const { next, overrides } = applyTimetableDaySwap(current, date, sourceWeekday, options);
          await bridge.host.saveData(next);
          return overrides;
        },
        subscribe: bridge.subscribeWorkspace,
      } : undefined,
    } : undefined,
    activity: {
      ownsBackground: () => bridge.host.counterActivity?.ownsBackground() === true,
      async recordCounter(command, signal) {
        const driver = bridge.host.counterActivity;
        const active = () => !signal.aborted && bridge.isCurrent() && driver?.ownsBackground() === true;
        if (!driver || !active()) return "unavailable";
        if (!command || command.provider !== "weread" || !validPluginEntityId(command.entityId) ||
            typeof command.taskId !== "string" || command.taskId.length > 200) return "invalid";
        const { taskId, entityId } = command;
        const entityKeys = await pluginEntityKeys(bridge.key, [entityId]);
        if (linkedPluginEntity(taskId, entityKeys) !== entityId) {
          // Compatibility for the existing V1 task associations during account cutover.
          const legacy = await bridge.storage?.readLegacy?.("library-v1", signal);
          if (!legacy || typeof legacy !== "object" || Array.isArray(legacy) || !Array.isArray(legacy.taskLinks) ||
              !legacy.taskLinks.some(link => link && typeof link === "object" && !Array.isArray(link) &&
                link.taskId === taskId && link.bookId === entityId)) return "invalid";
        }
        return active() ? driver.record(command, active) : "unavailable";
      },
      async query(query, signal) {
        const [{ queryPluginActivity }, { parseDayStartMinutes }] = await Promise.all([import("../metrics/pluginActivityFacts"), import("../metrics/timeAllocation")]);
        if (signal.aborted || !bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
        return queryPluginActivity(bridge.host.getData(), query, parseDayStartMinutes(bridge.host.getSettings().dayStartTime), bridge.engagementEnabled?.() ?? false);
      },
    },
    contribute(kind, id, value) {
      if (kind === "ui.taskList" || kind === "ui.taskBoard") {
        if (registered.has(kind)) throw new V2ContractError("DUPLICATE_CONTRIBUTION", "Only one task view per plugin");
        const taskList = kind === "ui.taskList" ? value as V2TaskListView : undefined;
        const taskBoard = kind === "ui.taskBoard" ? value as V2TaskBoardView : undefined;
        if (taskBoard && taskBoard.layout !== boardLayout) throw new V2ContractError("INVALID_INPUT", "Board layout must match the official plugin");
        const nativeMode = taskBoard ? taskBoard.layout === "kanban" ? "kanban" : "eisenhower" : "list";
        const off = bridge.register("views", {
          id, owner: bridge.key, name: value.name, taskList, taskBoard, planningView: true, nativeMode, mount() {},
          ...(pkg.manifest.icon ? { iconUrl: resources.get(pkg.manifest.icon) } : {}),
        });
        registered.add(kind);
        return async () => { try { await off(); } finally { registered.delete(kind); } };
      }
      if (kind === "timer.mode") {
        const off = registerV2Timer(value as V2TimerMode, id, bridge);
        if (!legacy) return off;
        const cleanup = [off];
        try {
          cleanup.push(registerV2Timer(legacy[0].countdownMode, "countdown", bridge));
          cleanup.push(registerFocusTimerPreset(legacy[1].flowtimePreset));
        } catch (error) {
          cleanup.reverse().forEach(dispose => void dispose());
          throw error;
        }
        return async () => { for (const dispose of cleanup.reverse()) await dispose(); };
      }
      if (kind === "timer.focusPreset") {
        const preset = value as V2FocusTimerPreset;
        if (bridge.key !== "official:pomodoro" || preset.id !== "flowtime") throw new V2ContractError("INVALID_INPUT", "Invalid focus preset");
        return registerFocusTimerPreset(preset);
      }
      if (kind === "ui.timelinePresets") {
        if (registered.has(kind)) throw new V2ContractError("DUPLICATE_CONTRIBUTION", "Only one timeline preset editor per plugin");
        const off = bridge.register("views", {
          id, owner: bridge.key, name: value.name, timelinePresets: value as V2TimelinePresets, mount() {},
          ...(pkg.manifest.icon ? { iconUrl: resources.get(pkg.manifest.icon) } : {}),
        });
        registered.add(kind);
        return async () => { try { await off(); } finally { registered.delete(kind); } };
      }
      if (kind === "recurrence.rule") return bridge.registerHabitRecurrence!(value as V2RecurrenceRules);
      if (kind === "ui.command") return bridge.registerCommand!(value as V2Command);
      if (kind === "metrics.provider") return bridge.registerMetricsProvider!({ ...(value as V2MetricsProvider), id, owner: bridge.key });
      if (kind === "ui.tasksGroup") return bridge.registerTaskGroup({ ...(value as V2TaskGroup), id, owner: bridge.key });
      if (kind !== "ui.workspace" && kind !== "ui.planning" && kind !== "ui.settings") {
        throw new V2ContractError("UNSUPPORTED_CAPABILITY", kind);
      }
      if (registered.has(kind)) throw new V2ContractError("DUPLICATE_CONTRIBUTION", "Only one page per plugin and surface");
      const page = value as V2Page;
      const off = bridge.register(kind === "ui.settings" ? "settingsPages" : "views", {
        id, owner: bridge.key, name: page.name, mount: page.mount,
        ...(kind === "ui.planning" ? { planningView: true } : {}),
        ...(pkg.manifest.icon ? { iconUrl: resources.get(pkg.manifest.icon) } : {}),
      });
      registered.add(kind);
      return async () => { try { await off(); } finally { registered.delete(kind); } };
    },
    toast: message => bridge.host.toast(message),
  };
  // Check before running module top-level code, not merely before onload.
  try {
    negotiateV2(manifest, adapter);
    if (!bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
    const iconUrl = pkg.manifest.icon ? resources.get(pkg.manifest.icon) : undefined;
    const module = (await importer(resources.get(pkg.manifest.main!))).default;
    if (!module || typeof module.onload !== "function") throw new Error("Plugin must export default { onload(context) }");
    if (!bridge.isCurrent()) throw new V2ContractError("INACTIVE", "Workspace changed");
    const loaded = await activateV2(module, manifest, adapter);
    return {
      iconUrl,
      dispose: async () => { try { await loaded.dispose(); } catch (error) { console.warn("[extensions] v2 cleanup", error); } finally { resources.dispose(); } },
      async configChanged(_config: Record<string, unknown>) { /* v2 settings API not available in this preview */ },
    };
  } catch (error) { resources.dispose(); throw error; }
}
