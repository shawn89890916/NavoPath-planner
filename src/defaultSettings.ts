import { normalizeSavedTaskFilters } from "./utils/taskFilters";
import { normalizeThemeCorners, THEME_CORNER_DEFAULT, THEME_CORNER_DEFAULTS_VERSION, themeCorners } from "./themeCorners";
import { WORKSPACE_GUIDE_STEPS } from "./onboarding";
import { isSafePluginConfigKey, normalizePluginMcpAccess } from "../shared/pluginMcp";
import type { Settings } from "./types";
import { DEFAULT_WIDGET_APPEARANCE, normalizeWidgetAppearance } from "./widget/widgetPreferences";
import { DEFAULT_WIDGET_TIMER_PREFERENCES, normalizeWidgetTimerPreferences } from "./widget/widgetTimer";
import { normalizeExtensionPreferences } from "./extensions/packages";

/**
 * Canonical NavoPath default settings.
 *
 * Used as the merge base by both the local preview store and the Supabase
 * profile store, and as the reset target by the Settings > Advanced
 * "Reset all settings" action. Keep this in sync with the merge logic in
 * `browserFallback.ts` and `supabasePlannerApi.ts` — both files retain their
 * own internal copies for now to avoid a larger refactor, but any new field
 * added to {@link Settings} should land here first.
 */
export const WORKSPACE_CORNER_RADIUS = { min: 0, max: 64, defaultValue: THEME_CORNER_DEFAULT } as const;

export const defaultSettings: Settings & { themeCornerDefaultsVersion: number } = {
  activeMode: "execute",
  defaultTimelineView: "daily",
  continuousCrossDayScroll: true,
  acceptBetaUpdates: false,
  autoLocalBackupEnabled: true,
  language: "en",
  showIntentFilterBar: false,
  savedTaskFilters: [],
  planningView: "tree",
  planningSidebarCollapsed: false,
  planningSidebarWidth: 216,
  metricsRangePreset: "today",
  metricsGroupBy: "project",
  metricsDisplayMetric: "percentage",
  metricsIncludeHabits: "include",
  metricsCompletionFilter: "all",
  aiDockOpen: false,
  appTitle: "NavoPath",
  model: "deepseek-v4.1-flash",
  reasoningMode: "instant",
  aiSafetyLevel: "approve",
  baseUrl: "https://api.deepseek.com",
  hasApiKey: false,
  apiKeyPreview: "",
  displayName: "NavoPath",
  avatarDataUrl: "",
  workspaceGuideStep: "done",
  workspaceGuideTaskId: "",
  dailyFocusTime: "20:00",
  weekStartsOn: 0,
  theme: "light",
  surfaceStyle: "flat",
  taskPaneSide: "left",
  typographyStyle: "editorial",
  workspaceCornerRadius: WORKSPACE_CORNER_RADIUS.defaultValue,
  themeCornerRadii: {},
  themeCornerDefaultsVersion: THEME_CORNER_DEFAULTS_VERSION,
  accentColor: "",
  executeAccentColor: "",
  planningAccentColor: "",
  aiTone: "direct",
  hideCompleted: false,
  reminderLeadDays: 7,
  taskNoteDisplay: "summary",
  glassEnabled: false,
  backgroundImagePath: "",
  glassBlur: 18,
  glassOpacity: 88,
  backgroundDim: 12,
  collapsedPanels: [],
  collapsedSections: [],
  panelWidths: { left: 360, right: 390 },
  chatMessageMaxHeight: 220,
  aiMemoryEnabled: true,
  aiAdaptivePersonalization: true,
  hideAi: false,
  aiBriefsEnabled: true,
  aiStartBriefTime: "08:00",
  aiEndBriefTime: "21:30",
  taskStartRemindersEnabled: true,
  taskReminderLeadMinutes: 5,
  proactiveAssistantEnabled: true,
  showInAppNotificationBadge: true,
  proactiveAssistantIntroSeen: false,
  proactiveAssistantAutoAdjust: true,
  proactiveAssistantGapChecks: true,
  proactiveAssistantGapThresholdMinutes: 60,
  addAdvancedOpen: false,
  uiStyle: "gradient",
  dayStartTime: "00:00",
  scheduleDayStartTime: "08:00",
  dayEndTime: "22:00",
  scheduleBufferMinutes: 5,
  autoEstimateTaskDuration: true,
  autoAssignTaskProject: true,
  syncIntervalMinutes: 60,
  lastSyncedAt: undefined,
  idleThresholdMinutes: 5,
  focusModeDefault: "stopwatch",
  featureKanbanViewEnabled: false,
  featureQuadrantViewEnabled: false,
  featureListViewEnabled: false,
  featureHabitsEnabled: true,
  featureHabitCandidatesEnabled: true,
  featureTemplatesEnabled: false,
  featureMetricsEnabled: true,
  featureEngagementEnabled: false,
  featureWidgetEnabled: true,
  widgetAlwaysOnTop: true,
  widgetOpenOnLaunch: false,
  compactWindowAlwaysOnTop: true,
  widgetAppearance: { ...DEFAULT_WIDGET_APPEARANCE },
  widgetTimerPreferences: { ...DEFAULT_WIDGET_TIMER_PREFERENCES },
  widgetAppearanceMigrated: false,
};

/**
 * Returns a fresh copy of the default settings. Use this when resetting user
 * settings back to factory defaults — never mutate the shared constant.
 */
export function getDefaultSettings(): Settings {
  return {
    ...defaultSettings,
    panelWidths: { ...defaultSettings.panelWidths },
    widgetAppearance: {
      ...DEFAULT_WIDGET_APPEARANCE,
      light: { ...DEFAULT_WIDGET_APPEARANCE.light },
      dark: { ...DEFAULT_WIDGET_APPEARANCE.dark },
    },
    widgetTimerPreferences: { ...DEFAULT_WIDGET_TIMER_PREFERENCES },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function allowedValue<T extends string | number>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

const MAX_ENABLED_PLUGINS = 100;
const MAX_PLUGIN_ID_SCAN = 1_000;
const MAX_PLUGIN_CONFIGS = 100;
const MAX_PLUGIN_CONFIG_SCAN = 500;
const MAX_PLUGIN_CONFIG_DEPTH = 8;
const MAX_PLUGIN_CONFIG_NODES = 50_000;
const MAX_PLUGIN_CONFIG_OBJECT_KEYS = 5_000;
const MAX_PLUGIN_CONFIG_ARRAY_ITEMS = 5_000;
const MAX_PLUGIN_CONFIG_STRING_LENGTH = 10_000;
const MAX_COLLAPSED_SETTING_ITEMS = 100;
const MAX_COLLAPSED_SETTING_SCAN = 1_000;
const MAX_COLLAPSED_SETTING_ID_LENGTH = 100;
const MAX_AVATAR_DATA_URL_LENGTH = 512 * 1024;
const OMIT_PLUGIN_CONFIG_VALUE = Symbol("omit-plugin-config-value");
const unsafeStorageKeys = new Set(["__proto__", "prototype", ...Object.getOwnPropertyNames(Object.prototype)]);

function isSafePluginId(value: string): boolean {
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(value) && !unsafeStorageKeys.has(value);
}

function normalizeEnabledPlugins(value: unknown[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const limit = Math.min(value.length, MAX_PLUGIN_ID_SCAN);
  for (let index = 0; index < limit && result.length < MAX_ENABLED_PLUGINS; index += 1) {
    const id = value[index];
    if (typeof id !== "string" || !isSafePluginId(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function sanitizePluginConfigValue(
  value: unknown,
  depth: number,
  budget: { nodes: number },
  ancestors: WeakSet<object>,
): unknown {
  if (budget.nodes >= MAX_PLUGIN_CONFIG_NODES) return OMIT_PLUGIN_CONFIG_VALUE;
  budget.nodes += 1;
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return typeof value === "string" ? value.slice(0, MAX_PLUGIN_CONFIG_STRING_LENGTH) : value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : OMIT_PLUGIN_CONFIG_VALUE;
  if (depth >= MAX_PLUGIN_CONFIG_DEPTH || !value || typeof value !== "object" || ancestors.has(value)) {
    return OMIT_PLUGIN_CONFIG_VALUE;
  }

  ancestors.add(value);
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    const limit = Math.min(value.length, MAX_PLUGIN_CONFIG_ARRAY_ITEMS);
    for (let index = 0; index < limit; index += 1) {
      const sanitized = sanitizePluginConfigValue(value[index], depth + 1, budget, ancestors);
      if (sanitized !== OMIT_PLUGIN_CONFIG_VALUE) result.push(sanitized);
    }
    ancestors.delete(value);
    return result;
  }
  if (!isRecord(value)) {
    ancestors.delete(value);
    return OMIT_PLUGIN_CONFIG_VALUE;
  }

  const result: Record<string, unknown> = {};
  let inspected = 0;
  for (const key in value) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    inspected += 1;
    if (inspected > MAX_PLUGIN_CONFIG_OBJECT_KEYS) break;
    if (!isSafePluginConfigKey(key)) continue;
    const sanitized = sanitizePluginConfigValue(value[key], depth + 1, budget, ancestors);
    if (sanitized !== OMIT_PLUGIN_CONFIG_VALUE) result[key] = sanitized;
  }
  ancestors.delete(value);
  return result;
}

function normalizePluginConfigs(value: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const result: Record<string, Record<string, unknown>> = {};
  const budget = { nodes: 0 };
  let inspected = 0;
  let accepted = 0;
  for (const pluginId in value) {
    if (!Object.prototype.hasOwnProperty.call(value, pluginId)) continue;
    inspected += 1;
    if (inspected > MAX_PLUGIN_CONFIG_SCAN || accepted >= MAX_PLUGIN_CONFIGS) break;
    if (!isSafePluginId(pluginId) || !isRecord(value[pluginId])) continue;
    const sanitized = sanitizePluginConfigValue(value[pluginId], 0, budget, new WeakSet<object>());
    if (!isRecord(sanitized)) continue;
    result[pluginId] = sanitized;
    accepted += 1;
  }
  return result;
}

function boundedString(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, maxLength) || fallback;
}

function normalizeAvatarDataUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_AVATAR_DATA_URL_LENGTH) return "";
  return /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/i.test(value) ? value : "";
}

function normalizeCollapsedSettingIds(value: unknown[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const limit = Math.min(value.length, MAX_COLLAPSED_SETTING_SCAN);
  for (let index = 0; index < limit && result.length < MAX_COLLAPSED_SETTING_ITEMS; index += 1) {
    const item = value[index];
    if (typeof item !== "string") continue;
    const id = item.trim().slice(0, MAX_COLLAPSED_SETTING_ID_LENGTH);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/**
 * Migrates and validates persisted or imported settings against the canonical
 * defaults. Unknown keys are preserved for forward compatibility.
 */
export function normalizeSettings(value: unknown): Settings {
  const defaults = getDefaultSettings();
  const stored = isRecord(value) ? { ...value } : {};
  stored.savedTaskFilters = normalizeSavedTaskFilters(stored.savedTaskFilters);
  stored.showIntentFilterBar = stored.showIntentFilterBar === true;
  // Discard retired tutorial fields when loading or saving preferences.
  delete stored.onboardingVersion;
  delete stored.onboardingStep;
  delete stored.setupChecklistDismissed;
  delete stored.setupChecklistDone;
  delete stored.onboardingTaskId;

  if (stored.executeAccentColor === "#C69CF9") stored.executeAccentColor = "";
  if (stored.planningAccentColor === "#CAFF72") stored.planningAccentColor = "";
  if (
    stored.model === "deepseek-v4-flash"
    || stored.model === "deepseek-ai/DeepSeek-V4-Flash"
    || stored.model === "deepseek-ai/DeepSeek-V4-Pro"
    || stored.model === "deepseek-chat"
    || (typeof stored.model === "string" && /^(?:deepseek-ai\/DeepSeek-(?:V3\.2|R1)|Qwen\/Qwen3\.5-|zai-org\/GLM-4\.6|moonshotai\/Kimi-K2\.7$|MiniMaxAI\/MiniMax-M3)/i.test(stored.model))
  ) {
    stored.model = defaults.model;
  }
  if (!stored.baseUrl || stored.baseUrl === "https://api.deepseek.com/chat/completions") {
    stored.baseUrl = defaults.baseUrl;
  }

  const normalized = { ...defaults, ...stored } as Record<string, unknown>;
  normalized.extensions = normalizeExtensionPreferences(stored.extensions);
  if (typeof stored.coreEngagementEnabled !== "boolean") delete normalized.coreEngagementEnabled;
  normalized.baseMode = allowedValue(stored.baseMode, ["light", "dark", "system"], allowedValue(stored.theme, ["light", "dark"], "light"));
  const configs: Record<string, Record<string, unknown>> = {};
  if (isRecord(stored.extensionConfigs)) {
    for (const [key, value] of Object.entries(stored.extensionConfigs).slice(0, 100)) {
      if (!/^[a-z0-9][a-z0-9._-]{0,79}:[a-z0-9][a-z0-9._-]{0,79}$/.test(key) || !isRecord(value)) continue;
      const sanitized = sanitizePluginConfigValue(value, 0, { nodes: 0 }, new WeakSet());
      if (isRecord(sanitized) && JSON.stringify(sanitized).length <= 65536) configs[key] = sanitized;
    }
  }
  normalized.extensionConfigs = configs;
  normalized.extensionMcpAccess = normalizePluginMcpAccess(stored.extensionMcpAccess);
  for (const [key, fallback] of Object.entries(defaults)) {
    if (typeof fallback === "boolean" && typeof normalized[key] !== "boolean") normalized[key] = fallback;
    if (typeof fallback === "number" && (typeof normalized[key] !== "number" || !Number.isFinite(normalized[key]))) {
      normalized[key] = fallback;
    }
    if (typeof fallback === "string" && typeof normalized[key] !== "string") normalized[key] = fallback;
  }

  normalized.activeMode = allowedValue(normalized.activeMode, ["execute", "planning"], defaults.activeMode);
  normalized.defaultTimelineView = allowedValue(normalized.defaultTimelineView, ["daily", "3day", "weekly", "month"], defaults.defaultTimelineView!);
  normalized.language = allowedValue(normalized.language, ["en", "zh"], defaults.language);
  normalized.planningView = allowedValue(normalized.planningView, ["tree", "matrix", "split"], defaults.planningView);
  normalized.metricsRangePreset = allowedValue(normalized.metricsRangePreset, ["all", "today", "yesterday", "thisWeek", "lastWeek", "thisMonth", "custom"], defaults.metricsRangePreset!);
  normalized.metricsGroupBy = allowedValue(normalized.metricsGroupBy, ["project", "customCategory", "tag", "importance", "urgency", "completion", "taskType"], defaults.metricsGroupBy!);
  normalized.metricsDisplayMetric = allowedValue(normalized.metricsDisplayMetric, ["percentage", "duration", "taskCount", "completionRate"], defaults.metricsDisplayMetric!);
  normalized.metricsIncludeHabits = allowedValue(normalized.metricsIncludeHabits, ["include", "exclude", "only"], defaults.metricsIncludeHabits!);
  normalized.metricsCompletionFilter = allowedValue(normalized.metricsCompletionFilter, ["all", "completed", "incomplete"], defaults.metricsCompletionFilter!);
  normalized.reasoningMode = allowedValue(normalized.reasoningMode, ["instant", "low", "medium", "high", "xhigh"], defaults.reasoningMode);
  const legacySafetyLevel = normalized.aiSafetyLevel === "strict" ? "ask" : normalized.aiSafetyLevel === "standard" || normalized.aiSafetyLevel === "readonly" ? "approve" : normalized.aiSafetyLevel;
  normalized.aiSafetyLevel = allowedValue(legacySafetyLevel, ["ask", "approve", "full"], defaults.aiSafetyLevel);
  normalized.workspaceGuideStep = allowedValue(normalized.workspaceGuideStep, WORKSPACE_GUIDE_STEPS, defaults.workspaceGuideStep!);
  normalized.weekStartsOn = allowedValue(normalized.weekStartsOn, [0, 1], defaults.weekStartsOn);
  normalized.theme = allowedValue(normalized.theme, ["light", "dark"], defaults.theme);
  // Keep absent values absent for per-field local/cloud reconciliation.
  for (const key of ["taskPaneLayout", "timelineLayout"]) {
    const config = stored[key];
    if (!isRecord(config) || config.version !== 1) delete normalized[key];
  }
  normalized.taskPaneSide = allowedValue(stored.taskPaneSide, ["left", "right"], "left");
  if (isRecord(stored.toolbarLayout) && stored.toolbarLayout.version === 1 && Array.isArray(stored.toolbarLayout.items)) {
    const pick = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 80) : [];
    const hidden = pick(stored.toolbarLayout.hidden);
    normalized.toolbarLayout = hidden.length ? { version: 1, items: pick(stored.toolbarLayout.items), hidden } : { version: 1, items: pick(stored.toolbarLayout.items) };
  } else delete normalized.toolbarLayout;
  normalized.surfaceStyle = allowedValue(normalized.surfaceStyle, ["flat", "liquid-glass"], defaults.surfaceStyle!);
  normalized.typographyStyle = allowedValue(normalized.typographyStyle, ["editorial", "balanced", "sans"], defaults.typographyStyle);
  normalized.aiTone = allowedValue(normalized.aiTone, ["direct", "gentle", "strict"], defaults.aiTone);
  normalized.taskNoteDisplay = allowedValue(normalized.taskNoteDisplay, ["summary", "collapsed", "full"], defaults.taskNoteDisplay);
  normalized.uiStyle = allowedValue(normalized.uiStyle, ["gradient", "neumorphic"], defaults.uiStyle);
  normalized.focusModeDefault = allowedValue(normalized.focusModeDefault, ["stopwatch", "pomodoro", "flowtime"], defaults.focusModeDefault!);
  normalized.appTitle = boundedString(stored.appTitle, defaults.appTitle, 120);
  normalized.displayName = boundedString(stored.displayName, defaults.displayName, 64);
  normalized.avatarDataUrl = normalizeAvatarDataUrl(stored.avatarDataUrl);
  normalized.model = stored.model === "deepseek-v4-pro" ? "deepseek-v4-pro" : defaults.model;
  normalized.baseUrl = boundedString(stored.baseUrl, defaults.baseUrl, 2_048);
  normalized.backgroundImagePath = boundedString(stored.backgroundImagePath, defaults.backgroundImagePath, 4_096);
  normalized.accentColor = boundedString(stored.accentColor, defaults.accentColor, 64);
  normalized.executeAccentColor = boundedString(stored.executeAccentColor, defaults.executeAccentColor, 64);
  normalized.planningAccentColor = boundedString(stored.planningAccentColor, defaults.planningAccentColor, 64);
  normalized.hasApiKey = false;
  normalized.apiKeyPreview = "";
  normalized.aiStartBriefTime = typeof stored.aiStartBriefTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(stored.aiStartBriefTime)
    ? stored.aiStartBriefTime
    : defaults.aiStartBriefTime;
  const lead = stored.taskReminderLeadMinutes;
  normalized.taskReminderLeadMinutes = typeof lead === "number" && Number.isInteger(lead) && lead >= 0 && lead <= 1440
    ? lead : defaultSettings.taskReminderLeadMinutes;
  normalized.taskStartRemindersEnabled = typeof stored.taskStartRemindersEnabled === "boolean"
    ? stored.taskStartRemindersEnabled : stored.proactiveAssistantEnabled !== false;
  normalized.aiEndBriefTime = typeof stored.aiEndBriefTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(stored.aiEndBriefTime)
    ? stored.aiEndBriefTime
    : defaults.aiEndBriefTime;
  normalized.proactiveAssistantGapThresholdMinutes = typeof stored.proactiveAssistantGapThresholdMinutes === "number" && Number.isFinite(stored.proactiveAssistantGapThresholdMinutes)
    ? Math.max(15, Math.min(180, Math.round(stored.proactiveAssistantGapThresholdMinutes / 15) * 15))
    : defaults.proactiveAssistantGapThresholdMinutes;
  const location = isRecord(stored.proactiveAssistantLocation) ? stored.proactiveAssistantLocation : null;
  normalized.proactiveAssistantLocation = location
    && typeof location.latitude === "number" && Number.isFinite(location.latitude) && Math.abs(location.latitude) <= 90
    && typeof location.longitude === "number" && Number.isFinite(location.longitude) && Math.abs(location.longitude) <= 180
    && typeof location.capturedAt === "string"
    ? { latitude: location.latitude, longitude: location.longitude, capturedAt: location.capturedAt }
    : undefined;
  if (typeof normalized.syncIntervalMinutes !== "number" || normalized.syncIntervalMinutes < 0) {
    normalized.syncIntervalMinutes = defaults.syncIntervalMinutes;
  }

  normalized.collapsedPanels = Array.isArray(stored.collapsedPanels)
    ? normalizeCollapsedSettingIds(stored.collapsedPanels)
    : defaults.collapsedPanels;
  normalized.collapsedSections = Array.isArray(stored.collapsedSections)
    ? normalizeCollapsedSettingIds(stored.collapsedSections)
    : defaults.collapsedSections;
  normalized.enabledPlugins = Array.isArray(stored.enabledPlugins)
    ? normalizeEnabledPlugins(stored.enabledPlugins)
    : defaults.enabledPlugins;
  normalized.pluginConfigs = isRecord(stored.pluginConfigs)
    ? normalizePluginConfigs(stored.pluginConfigs)
    : defaults.pluginConfigs;

  const widths = isRecord(stored.panelWidths) ? stored.panelWidths : {};
  normalized.panelWidths = {
    left: typeof widths.left === "number" && Number.isFinite(widths.left) && widths.left > 0
      ? widths.left
      : defaults.panelWidths.left,
    right: typeof widths.right === "number" && Number.isFinite(widths.right) && widths.right > 0
      ? widths.right
      : defaults.panelWidths.right,
  };
  normalized.widgetAppearance = normalizeWidgetAppearance(
    isRecord(stored.widgetAppearance) ? stored.widgetAppearance : undefined,
  );
  normalized.widgetTimerPreferences = normalizeWidgetTimerPreferences(
    isRecord(stored.widgetTimerPreferences) ? stored.widgetTimerPreferences : undefined,
  );
  // Installation is restored after bootstrap. Preserve extension-owned settings
  // here; the runtime chooses a usable mode once providers have registered.
  if (isRecord(stored.widgetTimerPreferences) && typeof stored.widgetTimerPreferences.mode === "string" && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(stored.widgetTimerPreferences.mode)) {
    normalized.widgetTimerPreferences = { ...stored.widgetTimerPreferences, ...(normalized.widgetTimerPreferences as object), mode: stored.widgetTimerPreferences.mode };
  }

  if (typeof stored.lastSyncedAt !== "string") normalized.lastSyncedAt = undefined;
  if (typeof stored.aiLastStartBriefDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(stored.aiLastStartBriefDate)) normalized.aiLastStartBriefDate = undefined;
  if (typeof stored.aiLastEndReviewDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(stored.aiLastEndReviewDate)) normalized.aiLastEndReviewDate = undefined;
  const cornerRadius = stored.workspaceCornerRadius;
  normalized.workspaceCornerRadius = typeof cornerRadius === "number" && Number.isFinite(cornerRadius)
    ? Math.min(WORKSPACE_CORNER_RADIUS.max, Math.max(WORKSPACE_CORNER_RADIUS.min, Math.round(cornerRadius)))
    : defaults.workspaceCornerRadius;
  const themeCornerRadii = normalizeThemeCorners(stored.themeCornerRadii);
  // Retire old 64 px values once; intentionally choosing 64 again still works.
  if (stored.themeCornerDefaultsVersion !== THEME_CORNER_DEFAULTS_VERSION) {
    if (normalized.workspaceCornerRadius === 64) normalized.workspaceCornerRadius = THEME_CORNER_DEFAULT;
    for (const key of Object.keys(themeCornerRadii)) {
      if (themeCornerRadii[key] === 64) themeCornerRadii[key] = THEME_CORNER_DEFAULT;
    }
  }
  normalized.themeCornerDefaultsVersion = THEME_CORNER_DEFAULTS_VERSION;
  // Carry over an explicit old value once, scoped only to the theme used at migration.
  if (!isRecord(stored.themeCornerRadii) && normalized.workspaceCornerRadius !== WORKSPACE_CORNER_RADIUS.defaultValue) {
    themeCornerRadii[themeCorners(normalized as unknown as Settings).id] = Number(normalized.workspaceCornerRadius);
  }
  normalized.themeCornerRadii = themeCornerRadii;
  delete normalized.themePressEffects;
  if (stored.timelineFontScale !== undefined) {
    normalized.timelineFontScale = typeof stored.timelineFontScale === "number" && Number.isFinite(stored.timelineFontScale)
      ? Math.min(1.3, Math.max(0.85, stored.timelineFontScale))
      : undefined;
  }
  if (stored.metricsCustomStart !== undefined && typeof stored.metricsCustomStart !== "string") normalized.metricsCustomStart = undefined;
  if (stored.metricsCustomEnd !== undefined && typeof stored.metricsCustomEnd !== "string") normalized.metricsCustomEnd = undefined;

  return normalized as unknown as Settings;
}
