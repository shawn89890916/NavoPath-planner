/**
 * Experimental protocol-2 contract. Production preview supports only approved
 * catalog packages requesting the implemented capabilities.
 * No host-internal types or runtime dependencies are exported from this file.
 */
export type V2Dispose = () => void | Promise<void>;
export type V2Json = null | boolean | number | string | V2Json[] | { [key: string]: V2Json };
export type V2Capability =
  | "tasks.read" | "tasks.write" | "activity.read"
  | "storage.read" | "storage.write" | "projects.read" | "settings.read" | "settings.write"
  | "ui.tasksGroup" | "ui.workspace" | "ui.planning" | "ui.settings" | "ui.toast"
  | "metrics.provider" | "connections.weread" | "activity.recordCounter" | "workspace.today.read" | "ui.command" | "ui.taskList" | "ui.taskBoard" | "ui.timelinePresets" | "timer.mode" | "timer.focusPreset" | "recurrence.rule" | "recurrence.editor"
  | "network.weather" | "ui.launcherStatus" | "calendar.background" | "calendar.courses";

export interface V2ManifestContract {
  readonly apiVersion: 2;
  readonly permissions: readonly V2Capability[];
}
export type V2ErrorCode = "UNSUPPORTED_PROTOCOL" | "UNSUPPORTED_CAPABILITY" |
  "PERMISSION_DENIED" | "INACTIVE" | "DUPLICATE_CONTRIBUTION" | "INVALID_INPUT";
export interface V2Task {
  readonly id: string;
  readonly title: string;
  readonly completed: boolean;
  readonly projectId?: string;
  readonly dueDate?: string;
  readonly estimateMinutes?: number;
  readonly updatedAt?: string;
  /** Returned for the calling plugin's entity-filtered query or linked creation only. */
  readonly entityId?: string;
}
export interface V2ProjectOption { readonly id: string; readonly title: string }
export interface V2TaskQuery {
  readonly ids?: readonly string[];
  readonly includeCompleted?: boolean;
  /** Only tasks created with a matching entity ID in this plugin's namespace. */
  readonly entityIds?: readonly string[];
}
export interface V2EntityTaskLink { readonly taskId: string; readonly entityId: string }
export type V2TaskCommand =
  | { readonly kind: "create"; readonly operationId: string; readonly title: string;
      readonly projectId?: string; readonly estimateMinutes?: number; readonly entityId?: string;
      /** A captured task goes into today's candidates with no implicit estimate. */
      readonly placement?: "today-candidate" }
  | { readonly kind: "complete"; readonly operationId: string; readonly taskId: string; readonly completed: boolean; readonly expectedUpdatedAt?: string }
  | { readonly kind: "rename"; readonly operationId: string; readonly taskId: string; readonly title: string; readonly expectedUpdatedAt?: string };
export type V2TaskResult =
  /** Accepted by the core local mutation/history path; cloud sync may still be pending. */
  | { readonly status: "accepted" | "committed"; readonly task: V2Task }
  | { readonly status: "conflict" | "unavailable"; readonly message: string };
export type V2ActivityQuery =
  /** Half-open ISO timestamp interval; actual and planned records are separate. */
  | { readonly from: string; readonly to: string; readonly taskIds?: readonly string[] }
  /** All recorded intervals, without projected recurrences or all-day estimates. */
  | { readonly range: "all"; readonly taskIds?: readonly string[] };
export interface V2ActivityFact {
  readonly id: string;
  readonly taskId: string;
  readonly start: string;
  readonly end: string;
  readonly minutes: number;
  /** Optional engagement-weighted duration; never used in place of actual minutes. */
  readonly weightedMinutes?: number;
}
export interface V2CounterActivity {
  readonly provider: "weread";
  readonly entityId: string;
  readonly taskId: string;
  readonly streamId: string;
  readonly fromSeconds: number;
  readonly toSeconds: number;
  readonly startAt: string;
  readonly endAt: string;
}
export type V2CounterActivityResult = "recorded" | "duplicate" | "conflict" | "invalid" | "unavailable";

export interface V2ActivityFacts {
  readonly planned: readonly V2ActivityFact[];
  readonly actual: readonly V2ActivityFact[];
}
export type V2StorageSnapshot =
  | { readonly status: "value"; readonly revision: string; readonly value: V2Json }
  | { readonly status: "absent"; readonly revision: string | null };
export type V2StorageRead =
  | V2StorageSnapshot
  | { readonly status: "pending"; readonly revision: string | null; readonly value: V2Json; readonly operation: V2StorageWrite }
  /** A rejected queued edit survives reload; resolve with a new operation and the current revision. */
  | { readonly status: "conflict"; readonly current: V2StorageSnapshot; readonly rejected: V2StorageWrite }
  | { readonly status: "unavailable" };
export type V2StorageWrite =
  | { readonly kind: "set"; readonly value: V2Json; readonly expectedRevision: string | null; readonly operationId: string }
  | { readonly kind: "remove"; readonly expectedRevision: string | null; readonly operationId: string };
export type V2StorageResult =
  | { readonly status: "committed"; readonly revision: string }
  | { readonly status: "pending"; readonly operationId: string }
  | { readonly status: "conflict"; readonly current: V2StorageRead }
  | { readonly status: "unavailable" };

export interface V2DailyTask { readonly id: string; readonly title: string; readonly projectTitle?: string; readonly dueDate?: string }
export interface V2DailyEvent { readonly id: string; readonly title: string; readonly startTime?: string; readonly endTime?: string }
export interface V2DailyOverviewSnapshot {
  readonly date: string;
  readonly today: readonly V2DailyTask[];
  readonly overdue: readonly V2DailyTask[];
  readonly calendar: readonly V2DailyEvent[];
}
export interface V2ContributionBase { readonly id: string; readonly name: string }
export interface V2TaskGroupAction { readonly id: string; readonly label: string; readonly input?: "select" }
export interface V2SelectOption { readonly value: string; readonly label: string }
export interface V2TaskGroup extends V2ContributionBase {
  /** Only these existing candidate IDs are eligible; the host renders task rows. */
  resolve(candidateIds: readonly string[]): readonly string[] | Promise<readonly string[]>;
  /** Notify the host when plugin-private membership changes. */
  subscribe?(invalidate: () => void): V2Dispose;
  readonly actions?: readonly V2TaskGroupAction[];
  choices?(actionId: string): readonly V2SelectOption[] | Promise<readonly V2SelectOption[]>;
  invoke?(actionId: string, value?: string): void | Promise<void>;
}
/** Trusted plugin DOM mount. This is deliberately not an untrusted-code sandbox. */
export interface V2Page extends V2ContributionBase {
  mount(container: HTMLElement): void | V2Dispose | Promise<void | V2Dispose>;
}
export interface V2MetricRow { readonly label: string; readonly value: number; readonly unit?: string }
export interface V2MetricsProvider extends V2ContributionBase {
  /** Host supplies already-filtered facts; providers must not start extra collectors. */
  query(facts: V2ActivityFacts): readonly V2MetricRow[] | Promise<readonly V2MetricRow[]>;
  /** Invalidate when plugin-private data changes. The host owns subscription lifetime. */
  subscribe?(invalidate: () => void): V2Dispose;
}
export interface V2Command extends V2ContributionBase {
  /** Also display this command in the owner's launcher context menu. */
  readonly launcherMenu?: boolean;
  run(): void | Promise<void>;
}
export interface V2TaskListItem {
  readonly id: string;
  readonly order?: number;
  readonly createdAt: string;
}
export interface V2TaskListView extends V2ContributionBase {
  /** Reorder the eligible rows. The host owns task cards, interaction and persistence. */
  arrange(items: readonly V2TaskListItem[]): readonly string[];
}
export type V2TaskBoardTarget =
  | { readonly kind: "workflow"; readonly completed: boolean }
  | { readonly kind: "priority"; readonly important: boolean; readonly urgent: boolean };
export interface V2TaskBoardGroup {
  readonly id: string;
  readonly label: { readonly en: string; readonly zh: string };
  readonly target: V2TaskBoardTarget;
}
/** Each target both matches a task's current group and describes an allowed drop. */
export interface V2TaskBoardView extends V2ContributionBase {
  readonly layout: "kanban" | "matrix";
  readonly groups: readonly V2TaskBoardGroup[];
}
/** Calendar-day rule fields. Task data and check-in records remain host-owned. */
export interface V2RecurrenceInput {
  readonly createdAt: string;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly archived?: boolean;
  readonly frequencyRule?: "daily" | "weekly" | "custom";
  readonly weeklyTarget?: number;
  readonly activeWeekdays?: readonly number[];
}
export type V2HabitTracking = "click-counter" | "duration";
export type V2HabitEditorField =
  | { readonly key: "project"; readonly label: string; readonly emptyLabel: string }
  | { readonly key: "enabled"; readonly label: string; readonly ariaLabel: string }
  | { readonly key: "tracking"; readonly label: string; readonly ariaLabel: string; readonly options: readonly { readonly value: V2HabitTracking; readonly label: string }[] }
  | { readonly key: "target"; readonly label: string; readonly min: number; readonly step?: number; readonly placeholder?: string; readonly help?: string }
  | { readonly key: "duration"; readonly label: string; readonly min: number; readonly max: number; readonly step: number; readonly help: string }
  | { readonly key: "weekdays"; readonly label: string; readonly order: readonly number[] };
export interface V2HabitEditorForm {
  readonly titleLabel: string;
  readonly startLabel: string;
  readonly endLabel: string;
  readonly emptyEndLabel: string;
  readonly fields: readonly V2HabitEditorField[];
}
export interface V2HabitEdit {
  title: string; projectId?: string; notes: string; trackingType: V2HabitTracking;
  defaultDurationMinutes: number; startDate: string; endDate?: string;
  activeWeekdays: number[]; frequencyRule?: "daily" | "custom"; targetCount?: number; archived: boolean;
}
export interface V2HabitEditorDraft {
  readonly creating: boolean; readonly title: string; readonly projectId: string; readonly notes: string;
  readonly trackingType: V2HabitTracking; readonly duration: string; readonly startDate: string; readonly endDate: string;
  readonly activeWeekdays: readonly number[]; readonly targetCount: string; readonly enabled: boolean;
}
export interface V2RecurrenceEditor {
  form(language: PluginContextV2["language"]): V2HabitEditorForm;
  resolve(draft: V2HabitEditorDraft, previous: Pick<V2HabitEdit, "title" | "defaultDurationMinutes">): V2HabitEdit | null;
}

export interface V2RecurrenceRules extends V2ContributionBase {
  readonly editor?: V2RecurrenceEditor;
  startDate(rule: V2RecurrenceInput): string;
  includesDate(rule: V2RecurrenceInput, date: string): boolean;
  isDue(rule: V2RecurrenceInput, date: string): boolean;
}

export interface V2TimelinePreset {
  id: string;
  title: string;
  slots: { id: string; label: string; start: string; end: string }[];
  createdAt: string;
  updatedAt: string;
}
export type V2TimelinePresetEdit =
  | { kind: "save"; preset: V2TimelinePreset; expectedUpdatedAt?: string }
  | { kind: "delete"; id: string; expectedUpdatedAt: string }
  | { kind: "reorder"; id: string; targetId: string; position: "before" | "after" };
/** Provides the model for the shared timeline editor. Only the host can persist edits or schedule tasks. */
export interface V2TimelinePresets extends V2ContributionBase {
  resolve(saved: V2TimelinePreset[], language: PluginContextV2["language"]): V2TimelinePreset[];
  isBuiltIn(id: string): boolean;
  edit(saved: V2TimelinePreset[], edit: V2TimelinePresetEdit): V2TimelinePreset[] | null;
}
export type V2TimerPreferences = { mode: string; countdownSeconds: number; [key: string]: V2Json | undefined };
export interface V2TimerState {
  mode: string;
  phase: string;
  running: boolean;
  round: number;
  phaseStartedAt: number;
  phaseEndsAt?: number;
  pausedAt?: number;
  [key: string]: V2Json | undefined;
}
export interface V2TimerDisplay {
  mode: string;
  phase: string;
  running: boolean;
  displaySeconds: number;
}
export interface V2TimerTick {
  runtime: V2TimerState;
  displaySeconds: number;
  transitions: string[];
  countsAsWork: boolean;
}
/** A synchronous timer engine. The host owns the clock, task links, and time entries. */
export interface V2TimerMode extends V2ContributionBase {
  readonly label: Record<PluginContextV2["language"], string>;
  readonly description?: Record<PluginContextV2["language"], string>;
  normalizePreferences(value: Partial<V2TimerPreferences>): V2TimerPreferences;
  createRuntime(now: number, preferences: V2TimerPreferences, deadlineAt?: number): V2TimerState;
  normalizeRuntime(value: Partial<V2TimerState> | null | undefined, preferences: V2TimerPreferences, now: number): V2TimerState;
  advance(runtime: V2TimerState, preferences: V2TimerPreferences, now: number): V2TimerTick;
  workMilliseconds(runtime: V2TimerState, preferences: V2TimerPreferences, from: number, now: number): number;
  createDeadlineRuntime?(startAt: number, endAt: number, preferences: V2TimerPreferences): V2TimerState;
  notification?(transition: string, language: PluginContextV2["language"]): { title: string; body: string } | undefined;
  readonly launcher?: false;
  launcherStatus?(display: V2TimerDisplay, language: PluginContextV2["language"]): { label: string; active?: boolean };
}
/** Optional advice shown alongside the Core stopwatch. A preset does not own a clock. */
export interface V2FocusTimerPreset extends V2ContributionBase {
  readonly label: Record<PluginContextV2["language"], string>;
  note(elapsedSeconds: number, language: PluginContextV2["language"]): string;
}
export interface V2ContributionMap {
  "timer.mode": V2TimerMode;
  "timer.focusPreset": V2FocusTimerPreset;
  "ui.command": V2Command;
  "ui.taskList": V2TaskListView;
  "ui.taskBoard": V2TaskBoardView;
  "ui.timelinePresets": V2TimelinePresets;
  "recurrence.rule": V2RecurrenceRules;
  "ui.tasksGroup": V2TaskGroup;
  "ui.workspace": V2Page;
  "ui.planning": V2Page;
  "ui.settings": V2Page;
  "metrics.provider": V2MetricsProvider;
}
export type V2ContributionKind = keyof V2ContributionMap;
export type V2WeReadRequest =
  | { readonly kind: "status" | "disconnect" }
  | { readonly kind: "connect"; readonly version: string; readonly credential: string }
  | { readonly kind: "shelf" | "test"; readonly version: string }
  | { readonly kind: "progress"; readonly version: string; readonly bookId: string }
  | { readonly kind: "statistics"; readonly version: string;
      readonly mode: "weekly" | "monthly" | "annually" | "overall"; readonly baseTime: number };
export type V2WeReadReply =
  | { readonly ok: true; readonly connected: boolean; readonly connectionId?: string;
      readonly accountId?: string; readonly checkedAt?: string; readonly payload?: V2Json }
  | { readonly ok: false; readonly code: string };

export type V2WeatherGlyph = "sun" | "cloud" | "fog" | "rain" | "snow" | "storm" | "unknown";
export interface V2LauncherStatus {
  readonly label: string;
  readonly weather?: V2WeatherGlyph;
  readonly active?: boolean;
}
export interface V2CalendarBackgroundEvent {
  readonly fixedCourse?: boolean;
  readonly timetableHidden?: boolean;
  readonly timetableId?: string;
}
export interface V2CourseRecurrence {
  readonly mode: "scheduled";
  readonly frequency: "weekly" | "biweekly";
  readonly startDate: string;
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly endDate?: string;
  readonly count?: number;
  readonly interval?: number;
  readonly weekdays?: readonly number[];
}
export interface V2CourseEvent {
  readonly id: string;
  readonly title: string;
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly details?: string;
  readonly recurrence?: V2CourseRecurrence;
  readonly timetableId?: string;
  readonly timetableName?: string;
  readonly timetableColor?: string;
  readonly timetableHidden?: boolean;
  readonly excludedDates?: readonly string[];
  readonly rescheduledFrom?: { readonly eventId: string; readonly date: string };
}
export interface V2CoursePatch {
  readonly title?: string;
  readonly date?: string;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly details?: string;
  readonly repeat?: "none" | "weekly" | "biweekly";
  readonly endDate?: string | null;
  readonly timetableId?: string;
  readonly timetableName?: string;
  readonly timetableColor?: string;
}
export interface V2CourseRescheduleInput {
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly details?: string;
  readonly scope: "single" | "series";
}
export interface V2TimetableHolidayEntry {
  readonly date: string;
  readonly timetableIds?: readonly string[];
  readonly label?: string;
}
export interface V2TimetableDaySwapEntry {
  readonly date: string;
  readonly sourceWeekday: number;
  readonly timetableIds?: readonly string[];
  readonly label?: string;
}
export interface V2TimetableOverrides {
  readonly holidays: readonly V2TimetableHolidayEntry[];
  readonly daySwaps: readonly V2TimetableDaySwapEntry[];
  readonly updatedAt?: string;
}
export interface V2TimetableScopeOptions {
  readonly timetableIds?: readonly string[];
  readonly label?: string;
}
export interface V2CourseGroupMeta {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly hidden?: boolean;
}
export interface V2CourseGroupPatch {
  readonly name?: string;
  readonly color?: string;
  readonly hidden?: boolean;
}
export interface V2CourseMergeResult {
  readonly added: number;
  readonly total: number;
}
export interface PluginContextV2 {
  readonly apiVersion: 2;
  readonly id: string;
  readonly language: "zh" | "en";
  readonly platform: "desktop" | "web" | "mobile";
  readonly capabilities: readonly V2Capability[];
  readonly signal: AbortSignal;
  register(dispose: V2Dispose): V2Dispose;
  readonly tasks: {
    list(query?: V2TaskQuery): Promise<readonly V2Task[]>;
    /** Resolve supplied task IDs, including those retained in historical facts after deletion. */
    resolveEntityLinks(taskIds: readonly string[], entityIds: readonly string[]): Promise<readonly V2EntityTaskLink[]>;
    execute(command: V2TaskCommand): Promise<V2TaskResult>;
  };
  readonly dailyOverview: {
    /** Today's unfinished and overdue tasks plus saved calendar entries, without workspace details. */
    read(): Promise<V2DailyOverviewSnapshot>;
    subscribe(listener: () => void): V2Dispose;
  };
  readonly projects: {
    listActive(): Promise<readonly V2ProjectOption[]>;
    subscribe(listener: () => void): V2Dispose;
  };
  /** Account-scoped settings shared with the same plugin's earlier packages. */
  readonly settings: {
    read(key: string): Promise<V2Json>;
    write(key: string, value: V2Json): Promise<void>;
    update(patch: Record<string, V2Json>): Promise<void>;
  };
  readonly activity: {
    query(query: V2ActivityQuery): Promise<V2ActivityFacts>;
    /** Only the current workspace's clock owner may run background recording. */
    ownsBackground(): boolean;
    recordCounter(command: V2CounterActivity): Promise<V2CounterActivityResult>;
  };
  readonly storage: {
    read(key: string): Promise<V2StorageRead>;
    /** Read-only snapshot of this plugin's legacy namespace. No cached offline fallback. */
    readLegacy(key: string): Promise<V2Json>;
    /** Private to this device, account and plugin. Use the credential service for secrets. */
    readDevice(key: string): Promise<V2Json>;
    writeDevice(key: string, value: V2Json): Promise<void>;
    write(key: string, command: V2StorageWrite): Promise<V2StorageResult>;
    subscribe(key: string, listener: () => void): V2Dispose;
  };
  readonly timers: { registerMode(mode: V2TimerMode): V2Dispose; registerFocusPreset(preset: V2FocusTimerPreset): V2Dispose };
  readonly ui: {
    registerTaskGroup(group: V2TaskGroup): V2Dispose;
    registerCommand(command: V2Command): V2Dispose;
    registerTaskList(view: V2TaskListView): V2Dispose;
    registerTaskBoard(view: V2TaskBoardView): V2Dispose;
    registerTimelinePresets(presets: V2TimelinePresets): V2Dispose;
    registerWorkspacePage(page: V2Page): V2Dispose;
    registerPlanningView(page: V2Page): V2Dispose;
    registerSettingsPage(page: V2Page): V2Dispose;
    setLauncherStatus(status: V2LauncherStatus | null): void;
    toast(message: string): void;
  };
  readonly network: {
    fetchWeatherJson(url: string, options?: { readonly timeoutMs?: number }): Promise<V2Json>;
  };
  readonly calendar: {
    registerBackground(predicate: (event: V2CalendarBackgroundEvent) => boolean): V2Dispose;
    readonly courses: {
      list(): Promise<readonly V2CourseEvent[]>;
      merge(events: readonly V2CourseEvent[], group?: V2CourseGroupMeta): Promise<V2CourseMergeResult>;
      updateGroup(id: string, patch: V2CourseGroupPatch): Promise<boolean>;
      removeGroup(id: string): Promise<boolean>;
      removeCourse(id: string): Promise<boolean>;
      updateCourse(id: string, patch: V2CoursePatch): Promise<boolean>;
      skipOccurrence(id: string, date: string): Promise<boolean>;
      restoreOccurrence(id: string, date: string): Promise<boolean>;
      rescheduleOccurrence(id: string, occurrenceDate: string, target: V2CourseRescheduleInput): Promise<boolean>;
      getOverrides(): Promise<V2TimetableOverrides>;
      setHolidays(dates: readonly string[], enabled: boolean, options?: V2TimetableScopeOptions): Promise<V2TimetableOverrides>;
      setDaySwap(date: string, sourceWeekday: number | null, options?: V2TimetableScopeOptions): Promise<V2TimetableOverrides>;
      subscribe(listener: () => void): V2Dispose;
    };
  };
  readonly connections: {
    readonly weread: {
      /** Availability varies with the host platform. Credentials are device-local. */
      readonly available: boolean;
      request(command: V2WeReadRequest): Promise<V2WeReadReply>;
    };
  };
  readonly recurrence: { registerRules(rules: V2RecurrenceRules): V2Dispose };
  readonly metrics: { registerProvider(provider: V2MetricsProvider): V2Dispose };
}
export interface PluginModuleV2 {
  onload(context: PluginContextV2): void | V2Dispose | Promise<void | V2Dispose>;
  onunload?(): void | Promise<void>;
}
