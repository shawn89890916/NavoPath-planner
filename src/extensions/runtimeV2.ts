import type {
  PluginContextV2, PluginModuleV2, V2ActivityFacts, V2ActivityQuery, V2Capability,
  V2ContributionKind, V2ContributionMap, V2Dispose, V2ErrorCode, V2ManifestContract,
  V2MetricsProvider, V2Page, V2StorageRead, V2StorageResult, V2StorageWrite, V2Json,
  V2Task, V2TaskCommand, V2TaskGroup, V2TaskQuery, V2TaskResult, V2EntityTaskLink, V2WeReadRequest, V2WeReadReply, V2CounterActivity, V2CounterActivityResult, V2ProjectOption, V2Command, V2DailyOverviewSnapshot, V2TaskListView, V2TaskBoardView, V2TaskBoardTarget, V2RecurrenceInput, V2RecurrenceRules, V2HabitEditorDraft, V2HabitEdit, V2HabitEditorForm, V2TimelinePresets, V2TimelinePreset, V2TimelinePresetEdit, V2TimerMode, V2FocusTimerPreset,
  V2LauncherStatus, V2WeatherGlyph, V2CalendarBackgroundEvent, V2CourseEvent, V2CourseGroupMeta, V2CourseGroupPatch, V2CourseMergeResult, V2CoursePatch, V2CourseRescheduleInput, V2TimetableOverrides, V2TimetableScopeOptions,
} from "./sdkV2";

function checkedHabitEditorForm(form: V2HabitEditorForm) {
  const validText = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
  const validNumber = (value: unknown) => Number.isFinite(value) && Number(value) >= 0;
  if (!form || ![form.titleLabel, form.startLabel, form.endLabel, form.emptyEndLabel].every(validText) || !Array.isArray(form.fields as unknown)) {
    throw new V2ContractError("INVALID_INPUT", "Invalid habit editor form");
  }
  const keys = new Set<string>();
  for (const field of form.fields) {
    if (!field || !validText(field.label) || keys.has(field.key)) throw new V2ContractError("INVALID_INPUT", "Invalid habit editor field");
    keys.add(field.key);
    const valid = field.key === "project" ? validText(field.emptyLabel)
      : field.key === "enabled" ? validText(field.ariaLabel)
      : field.key === "tracking" ? validText(field.ariaLabel) && Array.isArray(field.options as unknown) && field.options.length === 2 &&
        new Set(field.options.map(option => option?.value)).size === 2 && field.options.every(option =>
          (option?.value === "click-counter" || option?.value === "duration") && validText(option.label))
      : field.key === "target" ? validNumber(field.min)
        && (field.step === undefined || (validNumber(field.step) && field.step > 0))
        && (field.placeholder === undefined || validText(field.placeholder))
        && (field.help === undefined || validText(field.help))
      : field.key === "duration" ? [field.min, field.max, field.step].every(validNumber) && field.step > 0 && field.max >= field.min && validText(field.help)
      : field.key === "weekdays" && Array.isArray(field.order as unknown) && field.order.length > 0 && new Set(field.order).size === field.order.length &&
        field.order.every(day => Number.isInteger(day) && day >= 0 && day <= 6);
    if (!valid) throw new V2ContractError("INVALID_INPUT", "Invalid habit editor field");
  }
  return structuredClone(form);
}
/** Host-only adapter. All writes must be owned by the eventual authoritative
 * host command/transport implementation; this layer never simulates cloud CAS. */
export interface V2HostAdapter {
  readonly owner: string;
  readonly language: PluginContextV2["language"];
  readonly platform: PluginContextV2["platform"];
  readonly supported: ReadonlySet<V2Capability>;
  readonly granted: ReadonlySet<V2Capability>;
  isCurrent(): boolean;
  tasks?: {
    list?(query: V2TaskQuery | undefined, signal: AbortSignal): Promise<readonly V2Task[]>;
    resolveEntityLinks?(taskIds: readonly string[], entityIds: readonly string[], signal: AbortSignal): Promise<readonly V2EntityTaskLink[]>;
    execute?(command: V2TaskCommand, signal: AbortSignal): Promise<V2TaskResult>;
  };
  dailyOverview?: {
    read(): Promise<V2DailyOverviewSnapshot>;
    subscribe(listener: () => void): V2Dispose;
  };
  projects?: {
    listActive(): readonly V2ProjectOption[];
    subscribe(listener: () => void): V2Dispose;
  };
  settings?: {
    read(key: string): V2Json;
    write(key: string, value: V2Json): Promise<void>;
    update?(patch: Record<string, V2Json>): Promise<void>;
  };
  activity?: {
    query(query: V2ActivityQuery, signal: AbortSignal): Promise<V2ActivityFacts>;
    ownsBackground?(): boolean;
    recordCounter?(command: V2CounterActivity, signal: AbortSignal): Promise<V2CounterActivityResult>;
  };
  storage?: {
    read(key: string, signal: AbortSignal): Promise<V2StorageRead>;
    readLegacy?(key: string, signal: AbortSignal): Promise<V2Json>;
    readDevice?(key: string, signal: AbortSignal): Promise<V2Json>;
    writeDevice?(key: string, value: V2Json, signal: AbortSignal): Promise<void>;
    write(key: string, command: V2StorageWrite, signal: AbortSignal): Promise<V2StorageResult>;
    subscribe(key: string, listener: () => void): V2Dispose;
  };
  weread?: {
    readonly available: boolean;
    request(command: V2WeReadRequest, signal: AbortSignal): Promise<V2WeReadReply>;
  };
  contribute?<K extends V2ContributionKind>(kind: K, stableId: string, value: V2ContributionMap[K]): V2Dispose;
  network?: {
    fetchWeatherJson(url: string, options: { readonly timeoutMs?: number } | undefined, signal: AbortSignal): Promise<V2Json>;
  };
  setLauncherStatus?(status?: V2LauncherStatus): void;
  calendar?: {
    registerBackground?(predicate: (event: V2CalendarBackgroundEvent) => boolean): V2Dispose;
    courses?: {
      list(signal: AbortSignal): Promise<readonly V2CourseEvent[]>;
      merge(events: readonly V2CourseEvent[], group: V2CourseGroupMeta | undefined, signal: AbortSignal): Promise<V2CourseMergeResult>;
      updateGroup(id: string, patch: V2CourseGroupPatch, signal: AbortSignal): Promise<boolean>;
      removeGroup(id: string, signal: AbortSignal): Promise<boolean>;
      removeCourse(id: string, signal: AbortSignal): Promise<boolean>;
      updateCourse?(id: string, patch: V2CoursePatch, signal: AbortSignal): Promise<boolean>;
      skipOccurrence?(id: string, date: string, signal: AbortSignal): Promise<boolean>;
      restoreOccurrence?(id: string, date: string, signal: AbortSignal): Promise<boolean>;
      rescheduleOccurrence?(id: string, occurrenceDate: string, target: V2CourseRescheduleInput, signal: AbortSignal): Promise<boolean>;
      getOverrides?(signal: AbortSignal): Promise<V2TimetableOverrides>;
      setHolidays?(dates: readonly string[], enabled: boolean, options: V2TimetableScopeOptions | undefined, signal: AbortSignal): Promise<V2TimetableOverrides>;
      setDaySwap?(date: string, sourceWeekday: number | null, options: V2TimetableScopeOptions | undefined, signal: AbortSignal): Promise<V2TimetableOverrides>;
      subscribe(listener: () => void): V2Dispose;
    };
  };
  toast?(message: string): void;
}
export class V2ContractError extends Error {
  constructor(readonly code: V2ErrorCode, message: string) { super(message); this.name = "V2ContractError"; }
}
const capabilities = new Set<V2Capability>([
  "tasks.read", "tasks.write", "activity.read", "storage.read", "storage.write", "projects.read", "settings.read", "settings.write",
  "ui.tasksGroup", "ui.workspace", "ui.planning", "ui.settings", "ui.toast", "metrics.provider", "connections.weread", "activity.recordCounter", "workspace.today.read", "ui.command", "ui.taskList", "ui.taskBoard", "ui.timelinePresets", "timer.mode", "timer.focusPreset", "recurrence.rule", "recurrence.editor",
  "network.weather", "ui.launcherStatus", "calendar.background", "calendar.courses",
]);
const weatherGlyphSet = new Set<V2WeatherGlyph>(["sun", "cloud", "fog", "rain", "snow", "storm", "unknown"]);
function validId(id: string) { return typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(id); }
function validateTaskBoard(board: V2TaskBoardView): V2TaskBoardView {
  const invalid = () => new V2ContractError("INVALID_INPUT", "Task board groups must cover each allowed destination once");
  const { layout, groups } = board;
  if ((layout !== "kanban" && layout !== "matrix") || !Array.isArray(groups) ||
      groups.length !== (layout === "kanban" ? 2 : 4)) throw invalid();
  const ids = new Set<string>();
  const copy = Array.from(groups, group => {
    if (!group || ids.has(group.id) ||
        typeof group.label?.en !== "string" || typeof group.label?.zh !== "string" ||
        !group.label.en.trim() || !group.label.zh.trim() ||
        group.label.en.length > 100 || group.label.zh.length > 100) throw invalid();
    const { target } = group;
    let declaredTarget: V2TaskBoardTarget;
    let id: string;
    if (layout === "kanban" && target?.kind === "workflow" && typeof target.completed === "boolean") {
      id = target.completed ? "done" : "backlog";
      declaredTarget = { kind: "workflow", completed: target.completed };
    } else if (layout === "matrix" && target?.kind === "priority" &&
        typeof target.important === "boolean" && typeof target.urgent === "boolean") {
      id = "q" + (1 + Number(!target.important) * 2 + Number(!target.urgent));
      declaredTarget = { kind: "priority", important: target.important, urgent: target.urgent };
    } else throw invalid();
    if (group.id !== id) throw invalid();
    ids.add(id);
    return Object.freeze({ id, label: Object.freeze({ en: group.label.en, zh: group.label.zh }), target: Object.freeze(declaredTarget) });
  });
  return Object.freeze({ id: board.id, name: board.name, layout, groups: Object.freeze(copy) });
}
function storageKey(key: string) {
  if (typeof key !== "string" || !key || key.length > 200 || /[\x00-\x1f]/.test(key)) {
    throw new V2ContractError("INVALID_INPUT", "Invalid storage key");
  }
  return key;
}
function settingsKey(key: string) {
  if (!validId(key) || key === "constructor" || key === "prototype") {
    throw new V2ContractError("INVALID_INPUT", "Invalid settings key");
  }
  return key;
}
export function negotiateV2(manifest: V2ManifestContract, host: V2HostAdapter): readonly V2Capability[] {
  if (manifest.apiVersion !== 2) throw new V2ContractError("UNSUPPORTED_PROTOCOL", "Expected protocol 2");
  if (!Array.isArray(manifest.permissions) || new Set(manifest.permissions).size !== manifest.permissions.length) {
    throw new V2ContractError("INVALID_INPUT", "Invalid permission declaration");
  }
  for (const capability of manifest.permissions) {
    if (!capabilities.has(capability) || !host.supported.has(capability)) {
      throw new V2ContractError("UNSUPPORTED_CAPABILITY", capability);
    }
    if (!host.granted.has(capability)) throw new V2ContractError("PERMISSION_DENIED", capability);
    const adapter = capability === "tasks.read" ? host.tasks?.list
      : capability === "tasks.write" ? host.tasks?.execute
      : capability === "workspace.today.read" ? host.dailyOverview?.read
      : capability === "projects.read" ? host.projects?.listActive
      : capability === "settings.read" ? host.settings?.read
      : capability === "settings.write" ? host.settings?.write
      : capability === "activity.read" ? host.activity?.query
      : capability === "activity.recordCounter" ? host.activity?.recordCounter
      : capability === "storage.read" ? host.storage?.read
      : capability === "storage.write" ? host.storage?.write
      : capability === "connections.weread" ? host.weread?.request
      : capability === "network.weather" ? host.network?.fetchWeatherJson
      : capability === "ui.launcherStatus" ? host.setLauncherStatus
      : capability === "calendar.background" ? host.calendar?.registerBackground
      : capability === "calendar.courses" ? host.calendar?.courses?.list
      : capability === "ui.toast" ? host.toast : host.contribute;
    if (!adapter || (capability === "workspace.today.read" && !host.dailyOverview?.subscribe) || (capability === "projects.read" && !host.projects?.subscribe) || (capability === "activity.recordCounter" && !host.activity?.ownsBackground) || (capability === "storage.read" && !host.storage?.subscribe) ||
        (capability === "calendar.courses" && (!host.calendar?.courses?.merge || !host.calendar?.courses?.updateGroup || !host.calendar?.courses?.removeGroup || !host.calendar?.courses?.removeCourse || !host.calendar?.courses?.subscribe))) {
      throw new V2ContractError("UNSUPPORTED_CAPABILITY", capability);
    }
  }
  return Object.freeze([...manifest.permissions]);
}
export function createV2Session(manifest: V2ManifestContract, host: V2HostAdapter) {
  const granted = negotiateV2(manifest, host);
  const controller = new AbortController();
  const cleanups = new Set<V2Dispose>();
  const contributionKeys = new Set<string>();
  let launcherStatusTracked = false;
  let closing: Promise<void> | undefined;
  const check = (capability?: V2Capability) => {
    if (controller.signal.aborted || !host.isCurrent()) throw new V2ContractError("INACTIVE", "Plugin activation ended");
    if (capability && !granted.includes(capability)) throw new V2ContractError("PERMISSION_DENIED", capability);
  };
  const track = (cleanup: V2Dispose): V2Dispose => {
    check();
    let done = false;
    const once = async () => {
      if (done) return;
      done = true;
      cleanups.delete(once);
      await cleanup();
    };
    cleanups.add(once);
    return once;
  };
  const call = async <T>(capability: V2Capability, run: () => Promise<T>): Promise<T> => {
    check(capability);
    const value = await run();
    check(capability);
    return structuredClone(value);
  };
  const wrapPage = (page: V2Page, ensure: () => void, active: () => boolean, pageCleanups: Set<V2Dispose>): V2Page => ({
    id: page.id, name: page.name,
    async mount(container) {
      ensure();
      const cleanup = await page.mount(container);
      if (!active()) { if (cleanup) await cleanup(); return; }
      if (!cleanup) return undefined;
      const off = track(async () => { pageCleanups.delete(off); await cleanup(); });
      pageCleanups.add(off);
      return off;
    },
  });
  const wrapGroup = (group: V2TaskGroup, ensure: () => void, active: () => boolean, ownedCleanups: Set<V2Dispose>): V2TaskGroup => ({
    id: group.id, name: group.name, actions: structuredClone(group.actions),
    async resolve(candidateIds) {
      ensure();
      const allowed = new Set(candidateIds);
      const ids = await call("ui.tasksGroup", async () => group.resolve([...candidateIds]));
      ensure();
      return [...new Set(ids)].filter(id => allowed.has(id));
    },
    subscribe: group.subscribe ? listener => {
      ensure();
      const cleanup = group.subscribe!(() => { if (active()) listener(); });
      const off = track(async () => { ownedCleanups.delete(off); await cleanup(); });
      ownedCleanups.add(off);
      return off;
    } : undefined,
    choices: group.choices ? async id => {
      ensure();
      if (!group.actions?.some(action => action.id === id && action.input === "select")) throw new V2ContractError("INVALID_INPUT", "Unknown select action");
      const choices = await call("ui.tasksGroup", async () => group.choices!(id));
      ensure();
      if (!Array.isArray(choices) || choices.length > 1000 || choices.some(choice => !choice || typeof choice.value !== "string" || !choice.value || choice.value.length > 200 || typeof choice.label !== "string" || !choice.label || choice.label.length > 240) || new Set(choices.map(choice => choice.value)).size !== choices.length) throw new V2ContractError("INVALID_INPUT", "Invalid group choices");
      return choices.map(({ value, label }) => ({ value, label }));
    } : undefined,
    invoke: group.invoke ? async (id, value) => {
      ensure();
      const action = group.actions?.find(item => item.id === id);
      if (!action || (action.input === "select" ? typeof value !== "string" || !value || value.length > 200 : value !== undefined)) throw new V2ContractError("INVALID_INPUT", "Invalid group action");
      await group.invoke!(id, value);
      ensure();
    } : undefined,
  });
  const wrapMetrics = (provider: V2MetricsProvider, ensure: () => void, active: () => boolean, ownedCleanups: Set<V2Dispose>): V2MetricsProvider => ({
    id: provider.id, name: provider.name,
    async query(facts) {
      ensure();
      const rows = await call("metrics.provider", async () => provider.query(structuredClone(facts)));
      ensure();
      return rows;
    },
    subscribe: provider.subscribe ? listener => {
      ensure();
      const cleanup = provider.subscribe!(() => { if (active()) listener(); });
      const off = track(async () => { ownedCleanups.delete(off); await cleanup(); });
      ownedCleanups.add(off);
      return off;
    } : undefined,
  });
  const contribute = <K extends V2ContributionKind>(kind: K, value: V2ContributionMap[K]): V2Dispose => {
    check(kind);
    if (!validId(value.id) || typeof value.name !== "string" || !value.name.trim() || value.name.length > 200) {
      throw new V2ContractError("INVALID_INPUT", "Invalid contribution");
    }
    if (kind === "ui.command" && typeof (value as V2Command).run !== "function") {
      throw new V2ContractError("INVALID_INPUT", "Invalid plugin command");
    }
    if (kind === "ui.taskList" && typeof (value as V2TaskListView).arrange !== "function") {
      throw new V2ContractError("INVALID_INPUT", "Invalid task list");
    }
    const presets = kind === "ui.timelinePresets" ? value as V2TimelinePresets : undefined;
    if (presets && (typeof presets.resolve !== "function" || typeof presets.isBuiltIn !== "function" || typeof presets.edit !== "function")) {
      throw new V2ContractError("INVALID_INPUT", "Invalid timeline preset editor");
    }
    const recurrence = kind === "recurrence.rule" ? value as V2RecurrenceRules : undefined;
    if (recurrence && [recurrence.startDate, recurrence.includesDate, recurrence.isDue].some(rule => typeof rule !== "function")) {
      throw new V2ContractError("INVALID_INPUT", "Invalid recurrence rules");
    }
    const editor = recurrence?.editor;
    if (editor) {
      check("recurrence.editor");
      if (typeof editor.form !== "function" || typeof editor.resolve !== "function") {
        throw new V2ContractError("INVALID_INPUT", "Invalid recurrence editor");
      }
      checkedHabitEditorForm(editor.form(host.language));
    }
    const publicRule = ({ createdAt, startDate, endDate, archived, frequencyRule, weeklyTarget, activeWeekdays }: V2RecurrenceInput): V2RecurrenceInput =>
      ({ createdAt, startDate, endDate, archived, frequencyRule, weeklyTarget, activeWeekdays: activeWeekdays?.slice() });
    const stableId = host.owner + ":" + kind + ":" + value.id;
    if (contributionKeys.has(stableId)) throw new V2ContractError("DUPLICATE_CONTRIBUTION", stableId);
    const pageCleanups = new Set<V2Dispose>();
    let registered = true;
    const active = () => registered && !controller.signal.aborted && host.isCurrent();
    const ensure = () => {
      if (!active()) throw new V2ContractError("INACTIVE", "Plugin contribution ended");
      check(kind);
    };
    // Timer callbacks are called by the host registry. They remain callable for
    // the synchronous settlement of an in-flight clock during removal.
    const wrapped = (kind === "timer.mode" || kind === "timer.focusPreset" ? value : recurrence ? {
      id: recurrence.id, name: recurrence.name,
      startDate(rule: V2RecurrenceInput) { ensure(); return recurrence.startDate(publicRule(rule)); },
      includesDate(rule: V2RecurrenceInput, date: string) { ensure(); return recurrence.includesDate(publicRule(rule), date); },
      isDue(rule: V2RecurrenceInput, date: string) { ensure(); return recurrence.isDue(publicRule(rule), date); },
      ...(editor && { editor: {
        form(language: PluginContextV2["language"]) {
          ensure();
          check("recurrence.editor");
          return checkedHabitEditorForm(editor.form(language));
        },
        resolve(draft: V2HabitEditorDraft, previous: Pick<V2HabitEdit, "title" | "defaultDurationMinutes">) {
          ensure();
          check("recurrence.editor");
          const result = editor.resolve(structuredClone(draft), structuredClone(previous));
          if (result === null) return null;
          const { title, projectId, notes, trackingType, defaultDurationMinutes, startDate, endDate, activeWeekdays, frequencyRule, targetCount, archived } = result;
          if (typeof title !== "string" || typeof notes !== "string" || typeof startDate !== "string" ||
              (projectId !== undefined && typeof projectId !== "string") || (endDate !== undefined && typeof endDate !== "string") ||
              (trackingType !== "click-counter" && trackingType !== "duration") || typeof archived !== "boolean" ||
              (frequencyRule !== undefined && frequencyRule !== "daily" && frequencyRule !== "custom") ||
              !Number.isFinite(defaultDurationMinutes) || defaultDurationMinutes <= 0 ||
              (targetCount !== undefined && (!Number.isFinite(targetCount) || targetCount < 0)) ||
              !Array.isArray(activeWeekdays) || activeWeekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
            throw new V2ContractError("INVALID_INPUT", "Invalid recurrence edit");
          }
          return { title, projectId, notes, trackingType, defaultDurationMinutes, startDate, endDate, activeWeekdays: [...activeWeekdays], ...(frequencyRule ? { frequencyRule } : {}), targetCount, archived };
        },
      } }),
    } : presets ? {
      id: presets.id, name: presets.name,
      resolve(saved: V2TimelinePreset[], language: PluginContextV2["language"]) {
        ensure();
        return structuredClone(presets.resolve(structuredClone(saved), language));
      },
      isBuiltIn(id: string) { ensure(); return presets.isBuiltIn(id); },
      edit(saved: V2TimelinePreset[], edit: V2TimelinePresetEdit) {
        ensure();
        return structuredClone(presets.edit(structuredClone(saved), structuredClone(edit)));
      },
    } : kind === "ui.taskBoard" ? validateTaskBoard(value as V2TaskBoardView) : kind === "ui.taskList" ? {
      id: value.id, name: value.name,
      arrange(items: Parameters<V2TaskListView["arrange"]>[0]) {
        ensure();
        const original = items.map(item => item.id);
        const rows = (value as V2TaskListView).arrange(structuredClone(items));
        const expected = new Set(original);
        if (!Array.isArray(rows) || rows.length !== items.length || !rows.every(id => expected.delete(id)) || expected.size !== 0) {
          throw new V2ContractError("INVALID_INPUT", "Task list must return each eligible row once");
        }
        ensure();
        return [...rows];
      },
    } : kind === "ui.command" ? {
      id: value.id, name: value.name, launcherMenu: (value as V2Command).launcherMenu === true || undefined,
      async run() { ensure(); await (value as V2Command).run(); ensure(); },
    } : kind === "ui.tasksGroup" ? wrapGroup(value as V2TaskGroup, ensure, active, pageCleanups)
      : kind === "metrics.provider" ? wrapMetrics(value as V2MetricsProvider, ensure, active, pageCleanups)
      : wrapPage(value as V2Page, ensure, active, pageCleanups)) as V2ContributionMap[K];
    contributionKeys.add(stableId);
    let off: V2Dispose;
    try { off = host.contribute!(kind, stableId, wrapped); }
    catch (error) { registered = false; contributionKeys.delete(stableId); throw error; }
    return track(async () => {
      registered = false;
      const errors: unknown[] = [];
      for (const cleanup of [...pageCleanups]) {
        try { await cleanup(); } catch (error) { errors.push(error); }
      }
      try { await off(); } catch (error) { errors.push(error); }
      finally { contributionKeys.delete(stableId); }
      if (errors.length) throw new AggregateError(errors, "Plugin contribution cleanup failed");
    });
  };
  const context: PluginContextV2 = Object.freeze({
    apiVersion: 2 as const, id: host.owner, language: host.language, platform: host.platform,
    capabilities: granted, signal: controller.signal, register: track,
    tasks: Object.freeze({
      list: (query?: V2TaskQuery) => call("tasks.read", () => host.tasks!.list!(structuredClone(query), controller.signal)),
      resolveEntityLinks: (taskIds: readonly string[], entityIds: readonly string[]) => call("tasks.read", () => {
        if (!host.tasks?.resolveEntityLinks) throw new V2ContractError("UNSUPPORTED_CAPABILITY", "tasks.resolveEntityLinks");
        return host.tasks.resolveEntityLinks(structuredClone(taskIds), structuredClone(entityIds), controller.signal);
      }),
      execute: (command: V2TaskCommand) => call("tasks.write", () => host.tasks!.execute!(structuredClone(command), controller.signal)),
    }),
    dailyOverview: Object.freeze({
      read: () => call("workspace.today.read", () => host.dailyOverview!.read()),
      subscribe: (listener: () => void) => {
        check("workspace.today.read");
        return track(host.dailyOverview!.subscribe(() => {
          if (!controller.signal.aborted && host.isCurrent()) listener();
        }));
      },
    }),
    projects: Object.freeze({
      listActive: () => call("projects.read", async () => host.projects!.listActive()),
      subscribe: (listener: () => void) => {
        check("projects.read");
        return track(host.projects!.subscribe(() => {
          if (!controller.signal.aborted && host.isCurrent()) listener();
        }));
      },
    }),
    settings: Object.freeze({
      read: (key: string) => call("settings.read", async () => host.settings!.read(settingsKey(key))),
      write: (key: string, value: V2Json) => call("settings.write", () => host.settings!.write(settingsKey(key), structuredClone(value))),
      update: (patch: Record<string, V2Json>) => call("settings.write", () => {
        if (!host.settings?.update) throw new V2ContractError("UNSUPPORTED_CAPABILITY", "settings.update");
        if (!patch || Array.isArray(patch) || typeof patch !== "object") throw new V2ContractError("INVALID_INPUT", "Invalid settings patch");
        for (const key of Object.keys(patch)) settingsKey(key);
        return host.settings.update(structuredClone(patch));
      }),
    }),
    activity: Object.freeze({
      query: (query: V2ActivityQuery) => call("activity.read", () => host.activity!.query(structuredClone(query), controller.signal)),
      ownsBackground: () => !controller.signal.aborted && host.isCurrent() &&
        granted.includes("activity.recordCounter") && host.activity?.ownsBackground?.() === true,
      recordCounter: (command: V2CounterActivity) => call("activity.recordCounter", async () => {
        if (!host.activity?.ownsBackground?.()) return "unavailable";
        return host.activity.recordCounter!(structuredClone(command), controller.signal);
      }),
    }),
    storage: Object.freeze({
      read: (key: string) => call("storage.read", () => host.storage!.read(storageKey(key), controller.signal)),
      readLegacy: (key: string) => call("storage.read", () => {
        if (!host.storage?.readLegacy) throw new V2ContractError("UNSUPPORTED_CAPABILITY", "storage.readLegacy");
        return host.storage.readLegacy(storageKey(key), controller.signal);
      }),
      readDevice: (key: string) => call("storage.read", () => {
        if (!host.storage?.readDevice) throw new V2ContractError("UNSUPPORTED_CAPABILITY", "storage.readDevice");
        return host.storage.readDevice(storageKey(key), controller.signal);
      }),
      writeDevice: (key: string, value: V2Json) => call("storage.write", () => {
        if (!host.storage?.writeDevice) throw new V2ContractError("UNSUPPORTED_CAPABILITY", "storage.writeDevice");
        return host.storage.writeDevice(storageKey(key), structuredClone(value), controller.signal);
      }),
      write: (key: string, command: V2StorageWrite) => call("storage.write", () => host.storage!.write(storageKey(key), structuredClone(command), controller.signal)),
      subscribe: (key: string, listener: () => void) => {
        check("storage.read");
        return track(host.storage!.subscribe(storageKey(key), () => {
          if (!controller.signal.aborted && host.isCurrent()) listener();
        }));
      },
    }),
    timers: Object.freeze({
      registerMode: (mode: V2TimerMode) => contribute("timer.mode", mode),
      registerFocusPreset: (preset: V2FocusTimerPreset) => {
        if (typeof preset?.note !== "function") throw new V2ContractError("INVALID_INPUT", "Invalid focus preset");
        return contribute("timer.focusPreset", preset);
      },
    }),
    ui: Object.freeze({
      registerCommand: (command: V2Command) => contribute("ui.command", command),
      registerTaskList: (view: V2TaskListView) => contribute("ui.taskList", view),
      registerTaskBoard: (view: V2TaskBoardView) => contribute("ui.taskBoard", view),
      registerTimelinePresets: (presets: V2TimelinePresets) => contribute("ui.timelinePresets", presets),
      registerTaskGroup: (group: V2TaskGroup) => contribute("ui.tasksGroup", group),
      registerWorkspacePage: (page: V2Page) => contribute("ui.workspace", page),
      registerPlanningView: (page: V2Page) => contribute("ui.planning", page),
      registerSettingsPage: (page: V2Page) => contribute("ui.settings", page),
      setLauncherStatus: (status: V2LauncherStatus | null) => {
        check("ui.launcherStatus");
        if (!launcherStatusTracked) {
          launcherStatusTracked = true;
          cleanups.add(() => { host.setLauncherStatus?.(undefined); });
        }
        if (status === null) { host.setLauncherStatus!(undefined); return; }
        if (!status || typeof status.label !== "string" || !status.label.trim()) {
          throw new V2ContractError("INVALID_INPUT", "Invalid launcher status");
        }
        if (status.weather !== undefined && !weatherGlyphSet.has(status.weather)) {
          throw new V2ContractError("INVALID_INPUT", "Invalid weather glyph");
        }
        host.setLauncherStatus!({
          label: status.label.slice(0, 240),
          ...(status.weather !== undefined ? { weather: status.weather } : {}),
          active: status.active === true,
        });
      },
      toast: (message: string) => { check("ui.toast"); host.toast!(message); },
    }),
    network: Object.freeze({
      fetchWeatherJson: (url: string, options?: { readonly timeoutMs?: number }) => call("network.weather", () => {
        if (typeof url !== "string" || !url.trim()) throw new V2ContractError("INVALID_INPUT", "Invalid weather URL");
        return host.network!.fetchWeatherJson(url, options ? { timeoutMs: options.timeoutMs } : undefined, controller.signal);
      }),
    }),
    calendar: Object.freeze({
      registerBackground: (predicate: (event: V2CalendarBackgroundEvent) => boolean) => {
        check("calendar.background");
        if (typeof predicate !== "function") throw new V2ContractError("INVALID_INPUT", "Invalid calendar background predicate");
        let active = true;
        const off = host.calendar!.registerBackground!(event => {
          if (!active || controller.signal.aborted || !host.isCurrent()) return false;
          return predicate({
            fixedCourse: event.fixedCourse === true,
            timetableHidden: event.timetableHidden === true,
            ...(event.timetableId ? { timetableId: event.timetableId } : {}),
          }) === true;
        });
        return track(async () => { active = false; await off(); });
      },
      courses: Object.freeze({
        list: () => call("calendar.courses", () => host.calendar!.courses!.list(controller.signal)),
        merge: (events: readonly V2CourseEvent[], group?: V2CourseGroupMeta) => call("calendar.courses", () =>
          host.calendar!.courses!.merge(structuredClone(events), structuredClone(group), controller.signal)),
        updateGroup: (id: string, patch: V2CourseGroupPatch) => call("calendar.courses", () =>
          host.calendar!.courses!.updateGroup(id, structuredClone(patch), controller.signal)),
        removeGroup: (id: string) => call("calendar.courses", () =>
          host.calendar!.courses!.removeGroup(id, controller.signal)),
        removeCourse: (id: string) => call("calendar.courses", () =>
          host.calendar!.courses!.removeCourse(id, controller.signal)),
        updateCourse: (id: string, patch: V2CoursePatch) => call("calendar.courses", () =>
          host.calendar!.courses!.updateCourse!(id, structuredClone(patch), controller.signal)),
        skipOccurrence: (id: string, date: string) => call("calendar.courses", () =>
          host.calendar!.courses!.skipOccurrence!(id, date, controller.signal)),
        restoreOccurrence: (id: string, date: string) => call("calendar.courses", () =>
          host.calendar!.courses!.restoreOccurrence!(id, date, controller.signal)),
        rescheduleOccurrence: (id: string, occurrenceDate: string, target: V2CourseRescheduleInput) => call("calendar.courses", () =>
          host.calendar!.courses!.rescheduleOccurrence!(id, occurrenceDate, structuredClone(target), controller.signal)),
        getOverrides: () => call("calendar.courses", () =>
          host.calendar!.courses!.getOverrides!(controller.signal)),
        setHolidays: (dates: readonly string[], enabled: boolean, options?: V2TimetableScopeOptions) => call("calendar.courses", () =>
          host.calendar!.courses!.setHolidays!(structuredClone(dates), enabled, structuredClone(options), controller.signal)),
        setDaySwap: (date: string, sourceWeekday: number | null, options?: V2TimetableScopeOptions) => call("calendar.courses", () =>
          host.calendar!.courses!.setDaySwap!(date, sourceWeekday, structuredClone(options), controller.signal)),
        subscribe: (listener: () => void) => {
          check("calendar.courses");
          return track(host.calendar!.courses!.subscribe(() => {
            if (!controller.signal.aborted && host.isCurrent()) listener();
          }));
        },
      }),
    }),
    connections: Object.freeze({
      weread: Object.freeze({
        available: granted.includes("connections.weread") && host.weread?.available === true,
        request: (command: V2WeReadRequest) => call("connections.weread", () =>
          host.weread!.request(structuredClone(command), controller.signal)),
      }),
    }),
    recurrence: Object.freeze({ registerRules: (rules: V2RecurrenceRules) => contribute("recurrence.rule", rules) }),
    metrics: Object.freeze({ registerProvider: (provider: V2MetricsProvider) => contribute("metrics.provider", provider) }),
  });
  async function close(onunload?: () => void | Promise<void>) {
    if (!closing) {
      // Revoke before invoking any plugin code. Defer cleanup so re-entrant close
      // from an abort listener observes the same promise.
      closing = Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        try { await onunload?.(); } catch (error) { errors.push(error); }
        for (const cleanup of [...cleanups].reverse()) {
          try { await cleanup(); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, "Plugin cleanup failed");
      });
      controller.abort();
    }
    return closing;
  }
  return { context, close };
}
export async function activateV2(module: PluginModuleV2, manifest: V2ManifestContract, host: V2HostAdapter) {
  const session = createV2Session(manifest, host);
  try {
    const cleanup = await module.onload(session.context);
    if (cleanup) {
      if (session.context.signal.aborted || !host.isCurrent()) await cleanup();
      else session.context.register(cleanup);
    }
    if (!host.isCurrent()) throw new V2ContractError("INACTIVE", "Plugin activation ended during startup");
    return { context: session.context, dispose: () => session.close(() => module.onunload?.()) };
  } catch (error) {
    try { await session.close(() => module.onunload?.()); }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Plugin activation and cleanup failed"); }
    throw error;
  }
}
