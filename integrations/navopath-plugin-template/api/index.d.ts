import type { CalendarEvent, Language, PlannerData, Project, Settings, Task } from "./models";
import type { V2TaskCommand, V2TaskGroup, V2TaskResult, V2MetricsProvider, V2CounterActivity, V2CounterActivityResult, V2TaskListView, V2TaskBoardView, V2TimelinePresets, V2RecurrenceRules } from "./v2";
import type { TimerModeProvider } from "./timer";

import type { ExtensionManifest, ExtensionPlatform, ExtensionPreferences, CatalogEntry, ExtensionKind } from "./extensions";
export type * from "./extensions";

export type Dispose = () => void | Promise<void>;
export type Mount = (container: HTMLElement) => void | Dispose | Promise<void | Dispose>;
export type NativePlanningViewMode = "tree" | "list" | "kanban" | "eisenhower" | "metrics";
export type NativeShelfViewMode = NativePlanningViewMode | "activity-history";
export type NativeToolPage = "pomodoro" | "schedule-templates";
export interface PluginLauncherStatus { label: string; weather?: "sun" | "cloud" | "fog" | "rain" | "snow" | "storm" | "unknown"; active?: boolean }
export interface ExtensionContribution { id: string; owner: string; name: string; mount: Mount; iconUrl?: string; planningView?: boolean; taskList?: V2TaskListView; taskBoard?: V2TaskBoardView; timelinePresets?: V2TimelinePresets; nativeMode?: NativeShelfViewMode; timerMode?: string }
export interface ExtensionTaskGroup extends V2TaskGroup { owner: string }
export interface ExtensionUpdateBatch {
  kind: ExtensionKind; total: number; processed: number; updated: number; skipped: number;
  current?: string; running: boolean; failures: { key: string; name: string; error: string }[];
}
export type ExtensionCatalogStatus = "idle" | "loading" | "fresh" | "partial" | "offline" | "error";

export interface ExtensionSnapshot {
  preferences: ExtensionPreferences; catalog: CatalogEntry[]; updates: Record<string, CatalogEntry>;
  status: Record<string, string>; busy: boolean; error: string; safeMode: boolean;
  runtimeV2Preview?: boolean;
  nativeFeatures?: string[];
  habitRecurrence?: V2RecurrenceRules;
  taskGroups?: ExtensionTaskGroup[];
  metricsProviders?: (V2MetricsProvider & { owner: string })[];
  catalogLoading?: boolean; checkingUpdates?: boolean; updateBatch?: ExtensionUpdateBatch;
  catalogStatus?: ExtensionCatalogStatus; catalogLastAttemptAt?: string; catalogLastSuccessAt?: string;
  settingsPages: ExtensionContribution[]; views: ExtensionContribution[]; launcherStatus: Record<string, PluginLauncherStatus>;
}
export interface ExtensionHost {
  getData(): PlannerData; saveData(data: PlannerData): void | Promise<void>;
  /** Host-only protocol 2 command adapter; never copied into the v2 plugin context. */
  executePluginTask?(owner: string, command: V2TaskCommand, isCurrent: () => boolean): Promise<V2TaskResult>;
  counterActivity?: {
    ownsBackground(): boolean;
    record(command: V2CounterActivity, isCurrent: () => boolean): Promise<V2CounterActivityResult>;
  };
  getSettings(): Settings; saveSettings(patch: Partial<Settings>): void | Promise<void>;
  toast(message: string): void; getAccountId(): string | null;
  superProductivity?: { createPairingCode(): Promise<{ code: string; expiresAt: string }>; request(path: string, method?: "GET" | "POST" | "DELETE", body?: unknown): Promise<any>; commitBatch?(pairId: string, before: Pick<PlannerData, "tasks" | "projects">, after: Pick<PlannerData, "tasks" | "projects">): Promise<void> };
  internal: Record<string, any>;
}
export interface PluginContext {
  apiVersion: 1; id: string; manifest: ExtensionManifest; platform: ExtensionPlatform;
  window: "main" | "compact" | "widget" | "popover"; language: Language; app: ExtensionHost;
  tasks: CollectionApi<Task>; projects: CollectionApi<Project>; calendar: CollectionApi<CalendarEvent> & { registerBackground(predicate: (event: CalendarEvent) => boolean): Dispose };
  register(dispose: Dispose): Dispose;
  on(target: EventTarget, event: string, listener: EventListener): Dispose;
  interval(callback: () => void, ms: number): Dispose;
  events: { on(event: string, listener: (payload: unknown) => void): Dispose; emit(event: string, payload?: unknown): void };
  settings: { get<T extends Record<string, unknown> = Record<string, unknown>>(): T; save(patch: Record<string, unknown>): Promise<void>; registerPage(name: string, mount: Mount): Dispose };
  storage: { get<T>(key: string): Promise<T | null>; set(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void> };
  localStorage: { get<T>(key: string): T | null; set(key: string, value: unknown): void };
  ui: { registerPage(name: string, mount: Mount): Dispose; setLauncherStatus(status: PluginLauncherStatus): void; registerPlanningView(name: string, mount: Mount): Dispose; toast(message: string): void };
  commands: { register(id: string, name: string, run: () => void | Promise<void>, shortcut?: string, options?: { launcherMenu?: boolean }): Dispose; execute(id: string): Promise<void> };
  timers: { registerMode(provider: TimerModeProvider): Dispose };
  patch(target: Record<string, any>, key: string, wrapper: (original: any) => any): Dispose;
  resourceUrl(path: string): string;
  desktop: { invoke(method: string, payload?: unknown): Promise<unknown> } | null;
  integrations: { superProductivity: NonNullable<ExtensionHost["superProductivity"]> };
}
export interface PluginModule { onload(context: PluginContext): void | Dispose | Promise<void | Dispose>; onunload?(): void | Promise<void>; onSettingsChange?(settings: Record<string, unknown>): void | Promise<void> }
export interface CollectionApi<T extends { id: string }> { list(): T[]; get(id: string): T | undefined; create(value: Omit<T, "id">): Promise<T>; update(id: string, patch: Partial<T>): Promise<void>; remove(id: string): Promise<void> }

export type * from "./models";
export type * from "./timer";
export type * from "./v2";
