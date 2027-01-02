import { workspaceScope, selectedSpace, subscribeSpace } from "./workspaceScope";
import { settingsValuesEqual } from "./accountSettingsScope";
import type { OccurrenceOutcomeBuilder } from "./utils/recurringOccurrenceOutcome";
import type { ProjectProgressMutation } from "./utils/projectProgressActions";
import { cleanProjectNextTasks } from "./utils/projectPrototype";
import { expandProjectProgressBlocks, projectProgressDisplayTask, PROJECT_PROGRESS_MINUTES } from "./utils/projectProgress";

import { getExecutionLane,validIsoDate,validTime } from "./utils/taskEditorFields";
import { type CandidateActions, copyMenuText, MenuLayer, WorkspaceMenus, useCompactMenu, useWorkspaceMenus } from "./components/WorkspaceMenus";
import type { Scope } from "./utils/taskSelection";
import type { Command } from "./utils/contextMenuBuilders";
import { anchorPlacement, observeAnchor, viewportBounds } from "./motion/anchor";
import { isCalendarBackgroundVisible } from "./extensions/calendarBackgrounds";
import { blockingCalendarEvents, computeCourseConflictLayout, computeCourseOverlapTrack, courseBusyEvents, expandCourseBackgrounds, hasCourseOverlap, type TimelineBackgroundSlice } from "./utils/courseBackground";
import { installWorkspaceWheelRouting } from "./utils/workspaceWheel";
import { uid } from "./utils/ids";
import { toggleTaskCompletion, setTaskCompletion, habitScheduleForTask } from "./utils/taskCompletion";
import { createRetryableLoader } from "./utils/retryableImport";
type TaskUndoModule = typeof import("./utils/taskUndo");
const taskUndoLoader = createRetryableLoader(() => import("./utils/taskUndo"));
const loadTaskUndo = taskUndoLoader.load;
import { taskFormChanges } from "./utils/taskFormChanges";
import { latestUndoableTaskOperation, recentTaskOperations, TASK_OPERATION_RETENTION_MS, updateSavedTaskOperations } from "./utils/taskOperationHistory";
import type { TaskOperation, TaskOperationKind } from "./components/TaskOperationHistory";
import { MobileQuickAddButton } from "./components/MobileQuickAddButton";
import { getWorkspaceDemoRuntime, getWorkspaceStorage, workspaceNow } from "./workspaceEnvironment";
import { useProjectFoldPreferences } from "./utils/projectFoldPreferences";
import { normalizeEngagement } from "./utils/engagement";
import { resolveEngagementPreference } from "./metrics/engagementPreference";
import { DEFAULT_TASK_PRIORITY, normalizeTaskPriority } from "./utils/taskDefaults";
import { recordLocalAnalyticsChange, recordTimerTransition, recoverAnalytics, captureDailyPlan } from "./metrics/activityBridge";
import type { AnalyticsOperationLink, AnalyticsSource, TimerTransition } from "./metrics/activityEvents";

import { ExtensionMount } from "./extensions/ExtensionMount";
import { MetricsPanelShell } from "./metrics/MetricsPanelShell";
import { RightUtilityPanel } from "./components/RightUtilityPanel";
import { normalizePomodoroClockFont, POMODORO_EXTENSION_KEY } from "./widget/pomodoroAppearance";
import type { ExtensionContribution } from "./extensions/types";
import { DailyTimelineGrid, TimelineDayBoundaries } from "./components/ExecutionSharedLayout";
import { applyDocumentTheme, getThemePreference, resolveEffectiveTheme, resolveInitialBootTheme, subscribeSystemTheme, systemIsDark } from "./utils/theme";
import { themeVars } from "./WorkspacePresentation";
import { COMPACT_LAYOUT_MEDIA_QUERY, SLOT_MINUTES, DURATION_OPTIONS, DEFAULT_PROJECT_COLOR, PROJECT_COLOR_PRESETS, taskBlockPriorityFor, categories, isEventDisplayTask, isExternalCalendarDisplayTask, hexToRgb, minutesToTime, timeToMinutes, addMinutes, taskDuration, sortAiConversations, ProductIcon, recurrenceOptions, recurrenceLabel, TaskRecurrenceIndicator, TaskCard, formatMinutes, formatDuration, ReturnedToPlanIcon, TaskMoreButton, TimeBlock, CourseBackgroundBlock, PreviewBlock, ProjectChoice, ProjectCreateRow, AiPanel, type AutoScheduleState, type TimelineFocusTarget, type PlacementPreview, type PlacementChoice, type ResizePreview, type AiAttachmentSnapshot, type AiSessionMessage } from "./WorkspacePresentation";
export { ProductIcon } from "./WorkspacePresentation";
import React, { Activity, type CSSProperties, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { useCallback } from "react";
import { createRoot } from "react-dom/client";
import { Suspense, lazy } from "react";
const WorkspaceOverlay = lazy(() => import("./components/WorkspaceOverlay").then(m => ({ default: m.WorkspaceOverlay })));
import type { AgentAuditEntry, AgentRunState, AiConversation, CalendarEvent, Category, ExecutionLane, ExternalCalendarOccurrence, ExternalCalendarSource, Habit, Language, NullablePriority, PlannerApi, PlannerData, Priority, Project, Settings, Subtask, Task, TaskLevel, TaskRecurrence, TimelineRecord, WidgetAction, WidgetSnapshot, WidgetTimerRuntime } from "./types";
import { callAiAssistant, decideAgentRun, listAgentAuditRuns, type AiAction } from "./aiAssistantApi";


import type { ParsedAttachment } from "./fileParser";
import type { PlanningViewSession } from "./PlanningView";

import { AI_PROVIDER_MODELS, selectAiAccount, writeLocalAiProviderConfig, readLocalAiProviderConfig } from "./aiProviderConfig";
import { removeEmptyAiConversations } from "./aiConversationHistory";
import type { UnscheduledTask } from "./autoSchedule";
const autoScheduleLoader = createRetryableLoader(() => import("./autoSchedule"));
const loadAutoSchedule = autoScheduleLoader.load;
import { AI_INFERENCE_MODEL_VERSION, buildAiProfile, learnedTaskDurationMinutes, predictTaskIntelligence } from "./aiPersonalization";
import { TaskDragLayer, UnifiedDragOverlay, type UnifiedDragSnapshot } from "./unifiedDrag";
import { createDragProjection } from "./motion/dragProjection";
import { installBrowserFallback, createLocalWorkspaceApi, getCloudAuthenticationApi, forceLocalPreviewMode, usesLocalPreview, STORAGE_WRITE_ERROR_EVENT, reportStorageWriteError, persistedCategory as validCategory, normalizeTaskRecurrence } from "./browserFallback";
import { isWorkspaceOutage } from "./legacyWorkspace";
import { isPasswordRecoveryCallback } from "./passwordRecovery";
import { getVisibleDays, pointerToDateTime, timeBlockTop, timeBlockHeight, HOUR_HEIGHT, timelineColumnBounds, timelineHourSlots } from "./timelineGeometry";
import { t, detectSystemLanguage, viewLabel, weekdayName } from "./i18n";
import { term } from "./terminology";
import { migrateLegacyHabitTracker, scheduleHabitRecord, toggleHabitCompletion, unscheduleHabitRecord, updateHabit, archiveHabit, removeHabit, habitRules, habitDragTaskId } from "./utils/habits";
import { shouldShowHabitCandidates } from "./utils/habitCandidateVisibility";
import { aiLauncherPending, courseBackgroundsPending, nativeFeatureActive, metricsPluginActive } from "./extensions/nativeFeatures";
import type { ReadingRuntimeSnapshot } from "./reading/ReadingRuntime";
import type { ReadingSession } from "./reading/wereadActivity";
import { candidateScheduleSummary, type CandidateScheduleSummary } from "./utils/candidateSchedule";
import { localIsoDate } from "./utils/localDate";
import { mobilePlacementVersion } from "./utils/mobilePlacement";
import { buildWeekWindow } from "./utils/monthWindow";
import type { CommandSearchResult } from "./utils/commandSearch";
import { buildDailyContinuousDates, dailyContinuousBlockTop, dailyContinuousCanvasHeight, dailyContinuousSlotCount, dailyContinuousTargetFromContentY, getContinuousTimelineDateForOffset } from "./utils/continuousTimeline";
import { normalizeTaskCheckTone, normalizeTaskState, taskMetaPatch, validateProjectCompletion, workflowStatusForPatch } from "./utils/productivityModel";
import { buildTaskMetaBadges } from "./utils/taskMetaBadges";
import { computeConflictLayout, computeConflictStyle, scheduleOverlap, scheduledDateTimesOverlap, scheduledTaskIntervalsOnDate } from "./utils/conflictLayout";
import { expandTaskAllDayRecords, expandTaskTimelineSlices } from "./utils/taskTimelineSlices";
import { addDays, addMonths, buildRecurrenceOccurrenceId, canMoveRecurringOccurrence, enumerateRecurrenceDates, hasRecurrenceOccurrenceOnDate, hasRecurringRule, isRecurringScheduledTask, matchesOccurrence, parseRecurrenceOccurrenceId, startOfWeekIso } from "./utils/recurrence";
import { loadOwnedAiAudit, ownsAiRequest } from "./utils/aiRequestOwnership";
import { autoScrollAtDragEdge } from "./utils/dragAutoScroll";
import { addSubtaskToTree, findSubtaskInTree, removeSubtaskFromTree, toggleSubtaskInTree, type TreeDragNode, type TreeDropTarget } from "./utils/treeOrder";
import { matchesSavedTaskFilter, defaultsForSavedTaskFilter } from "./utils/taskFilters";
import type { SavedTaskFilter } from "./types";
const ShelfOptions = lazy(() => import("./components/ShelfOptions"));
const QuickProjectPicker = lazy(() => import("./components/QuickProjectOptions"));
const OverlapMenu = lazy(() => import("./components/OverlapMenu"));
const FilterChoices = lazy(() => import("./components/FilterChoices"));
const DailyIntentTabs = lazy(() => import("./components/DailyIntentTabs").then(m => ({ default: m.DailyIntentTabs })));
const TaskFilterModal = lazy(() => import("./components/TaskFilterModal"));
const VoiceQuickHud = lazy(() => import("./components/VoiceQuickHud"));
const CourseQuickPopover = lazy(() => import("./components/CourseQuickPopover"));
import { intentDate, intentLabel, intents, intentTarget, setIntentDate, taskIntent, watchLocalClock, type Intent } from "./utils/dailyIntent";
import { hasPendingReservation } from "./utils/overdueTasks";
import { reorderTodayCandidates, returnScheduledTaskToToday } from "./utils/todayCandidates";
import { archivedProjectIds, isArchivedProjectTask } from "./utils/projectVisibility";
import { useInAppDialog } from "./InAppDialog";
import { TaskActions, TaskBlock, TaskBlockContent, TaskBlockDuration, TaskBlockRow, TaskCheckbox } from "./components/TaskBlock";
import { projectColorInk } from "./utils/presentationColor";
import { ExecutionSplitLayout, CandidatePanelShell, CandidatePanelHeader, TimelineCanvas } from "./components/ExecutionSharedLayout";

import { EmptyState } from "./components/EmptyState";
import { FullscreenErrorBoundary } from "./components/FullscreenErrorBoundary";
import { ModuleErrorBoundary } from "./components/ModuleErrorBoundary";
import { useTaskExample } from "./components/useTaskExample";
import { isOnboardingTask, onboardingBlock, onboardingStage, onboardingTarget, pendingCloudSetup, ONBOARDING_ADD, ONBOARDING_DONE, ONBOARDING_SCHEDULE, ONBOARDING_START } from "./onboarding";
import { ActionDisclosure, Button, CloseButton, IconButton, UndoButton } from "./components/UiPrimitives";

import type { TaskScheduleRange } from "./components/TaskDetailSchedule";


import { UiCheckIcon, UiChatIcon, UiChevronDownIcon, UiCloseIcon, UiCalendarCheckIcon, UiCopyIcon, UiCursorIcon, UiFolderIcon, UiFolderInputIcon, UiListChecksIcon, UiMoreIcon, UiPencilIcon, UiPlusIcon, UiPointingHandIcon, UiSearchIcon, UiSparklesIcon, UiTimerIcon, UiTrashIcon } from "./components/UiIcons";
import { normalizeSettingsTarget, type SettingsTargetInput } from "./settingsNavigationCore";
import { normalizeSettings } from "./defaultSettings";
import { themeCorners } from "./themeCorners";
import { DAILY_REVIEW_CONVERSATION_ID } from "./proactiveAssistantClient";
import type { ProactiveNotification } from "./proactiveAssistant";
const proactiveAssistantLoader = createRetryableLoader(() => import("./proactiveAssistant"));
const loadProactiveAssistant = proactiveAssistantLoader.load;
import type { TemplatePeriod } from "./utils/scheduleTemplates";

import { canAcknowledgeBootstrapSave, parseBootstrapCache, recoverAccountSettings, resolveBootstrap, type BootstrapCache } from "./syncBootstrap";

// Preload the optional first-login permission flow without adding it to the
// initial workspace bundle; the promise is already warm when auth completes.
const webNotificationOnboardingPromise = getWorkspaceDemoRuntime() ? Promise.resolve({ rememberNewUserNotificationRequest: () => undefined, watchForNewUserNotification: () => () => undefined }) : import("./webNotificationOnboarding");
import { withDeletionTombstones } from "./syncMerge";
import { SyncScheduler, isCurrentWorkspaceLoad, readSyncInterval, shouldApplyWorkspaceRevision, shouldReconcileRemoteRevision, shouldRequeueFailedSave } from "./sync";
import { extensionService } from "./extensions/service";
const WorkspaceToolbar = lazy(() => import("./components/WorkspaceToolbar").then(module => ({ default: module.WorkspaceToolbar })));
const CompactPluginDock = lazy(() => import("./extensions/ExtensionSurfaces").then(module => ({ default: module.CompactPluginDock })));
import { emitPluginEvent, subscribePluginEvent } from "./extensions/pluginEvents";
import { SegmentedControl } from "./components/SegmentedControl";
import { ShortcutKeys } from "./components/ShortcutKeys";
import type { ExtensionHost } from "./extensions/types";
import { normalizeWidgetAppearance } from "./widget/widgetPreferences";
import { DEFAULT_WIDGET_RUNTIME, DEFAULT_WIDGET_TIMER_PREFERENCES, accumulateWidgetWorkTime, advanceTaskElapsedSeconds, advanceWidgetTimer, createWidgetTimerModeTransition, createDeadlineAlignedTimerRuntime, createWidgetTimerRuntime, getWidgetTimerNotificationDescriptor, getStopwatchTaskTimerAction, getWidgetTimerModeChangeTaskAction, getWidgetTimerSnapshotDisplaySeconds, normalizeStoredTaskTimer, normalizeWidgetTimerPreferences, normalizeWidgetTimerRuntime, preparePomodoroRuntime, resolvePomodoroSessionTaskId, resolveCountdownOverrun, resolveWidgetCountdownTarget, scheduleWidgetCountdown } from "./widget/widgetTimer";
import { getFocusTimerPreset, getFocusTimerPresets, getTimerMode, getTimerModes, getTimerModeRevision, subscribeTimerModes, onTimerModeRemoving, onTimerModeOpening, openTimerMode } from "./extensions/timers";
import { createTimerOwner, type TimerOwner } from "./extensions/timerOwner";
import { extendActiveTimelineRecord, nextOverrunExtensionEnd, resolvePomodoroTask, resolveWidgetTimelineSelection, timelineRecordBounds } from "./widget/widgetSchedule";
import { hasActiveTaskSchedule, applyScheduledTimelineRecord, calculateTimelineRecordEnd, calendarDateTimeSpanMinutes, clockTimeSpanMinutes, findScheduledTimelineRecord, normalizeTimelineRecord, rescheduleTimelineRecord, timelineRecordDurationMinutes } from "./utils/timelineRecords";
import { anchoredTimelineScrollTop, timelineZoomFromPinch } from "./utils/timelineZoom";
import { expandTimedCalendarEvent } from "./utils/calendarEventSlices";
import type { TimelineView } from "./motion/timelineViewTransition";
import { MOTION, prefersReducedMotion, runMotionTransition, scheduleMotionCommit } from "./motion";
import { useFeedbackPresence, useMotionPresence } from "./useMotionPresence";
import { useMotionSelection } from "./useMotionSelection";
import { applyMotionPreference, readMotionPreference } from "./motion";
import { useTaskLayoutMotion } from "./motion/useTaskLayoutMotion";
import { EXECUTION_MOTION_SELECTOR, rememberDragLanding } from "./motion/layout";
import { aggregateSavePhase, IDLE_SAVE_FEEDBACK, saveFeedbackLabel, type SaveFeedback, type SavePhase } from "./motion/feedback";
import "./app.css";
import "./mobile-execution.css";
import "./ui-primitives.css";
import "./workspace-menus.css";
import type { MobileShortSheetKind } from "./MobileTaskSummary";

// The desktop branch ships an app bundle; the marketing runtime is built separately.
const productDemo = import.meta.env.DEV || import.meta.env.BASE_URL === "/beta/runtime/"
  ? getWorkspaceDemoRuntime() : undefined;
const analyticsMutations = new WeakMap<PlannerData, { source: AnalyticsSource; operationId?: string; link?: AnalyticsOperationLink }>();
const demoTreeView: ExtensionContribution = { id: "demo:tree", owner: "demo", name: "Tree", planningView: true, nativeMode: "tree", mount: () => {} };
const coreTreeView: ExtensionContribution = { ...demoTreeView, id: "core:tree", owner: "core" };
const coreHistoryView: ExtensionContribution = { id: "core:activity-history", owner: "core", name: "Activity history", nativeMode: "activity-history", mount: () => {} };
const productPresentation = Boolean(productDemo?.navigation);
const productAiPresentation = productPresentation && productDemo?.feature === "ai";
const ProductStorySlot = lazy(() => import("./ProductStorySlot").then(({ ProductStorySlot }) => ({ default: ProductStorySlot })));
const TimelineDateTag = productPresentation ? "div" : "button";
const localStorage = getWorkspaceStorage();
const sessionStorage = productDemo?.storage ?? window.sessionStorage;
installBrowserFallback();

const OnboardingCue = lazy(() => import("./components/OnboardingGuide").then(({ OnboardingCue }) => ({ default: OnboardingCue })));
const AuthGate = lazy(() => import("./AuthGate"));
const loadDesktopControls = () => import("./components/DesktopDockControls");
const DesktopDockControls = lazy(loadDesktopControls);
const PlatformAnnouncement = lazy(() => import("./PlatformAnnouncement").then(m => ({ default: m.PlatformAnnouncement })));
const PostUpdateNotice = lazy(() => loadDesktopControls().then(({ PostUpdateNotice }) => ({ default: PostUpdateNotice })));
const PluginGuidePageLazy = lazy(() => import("./PluginGuidePage"));
const loadSettingsPanel = () => import("./SettingsPanel");
const UtilityPanel = lazy(() => loadSettingsPanel().then((module) => ({ default: module.UtilityPanel })));
const FocusTimerPanel = lazy(() => import("./components/FocusTimerPanel").then(({ FocusTimerPanel }) => ({ default: FocusTimerPanel })));
const CommandPalette = lazy(() => import("./components/CommandPalette"));
const ShortcutAssistLayer = lazy(() => import("./components/ShortcutAssistLayer"));
const TaskOperationHistory = lazy(() => import("./components/TaskOperationHistory"));
const MobileExecutionControls = lazy(() => import("./components/MobileExecutionControls"));
const WorkspaceSetup = lazy(() => import("./components/WorkspaceSetup").then((module) => ({ default: module.WorkspaceSetup })));

const MobileQuickAddSheet = lazy(() => import("./MobileTaskSummary").then((module) => ({ default: module.MobileQuickAddSheet })));
const loadTimelineQuickEditors = () => import("./components/TimelineQuickEditors");
const LazyAllDayQuickAdd = lazy(() => loadTimelineQuickEditors().then(module => ({ default: module.AllDayQuickAddPopover })));
const LazyTimelineDragQuickAdd = lazy(() => loadTimelineQuickEditors().then(module => ({ default: module.DragCreateQuickAdd })));
function AllDayQuickAddPopover(props: React.ComponentProps<typeof LazyAllDayQuickAdd>) {
  return <Suspense fallback={null}><LazyAllDayQuickAdd {...props} /></Suspense>;
}
function DragCreateQuickAdd(props: React.ComponentProps<typeof LazyTimelineDragQuickAdd>) {
  return <Suspense fallback={null}><LazyTimelineDragQuickAdd {...props} /></Suspense>;
}
const EditDrawer = lazy(()=>import("./EditDrawer"));
const DateQuickPicker = lazy(() => import("./components/DateQuickPicker").then(({ DateQuickPicker }) => ({ default: DateQuickPicker })));
let viewMotion: typeof import("./motion/timelineViewTransition") | undefined;
function loadViewMotion() {
  return import("./motion/timelineViewTransition").then(module => viewMotion = module).catch(() => undefined);
}
let monthModule: Promise<typeof import("./MonthView")> | undefined;
let resolvedMonthView: typeof import("./MonthView").default | undefined;
function loadMonthView() {
  return monthModule ??= import("./MonthView").then(module => {
    resolvedMonthView = module.default;
    return module;
  }).catch(error => {
    monthModule = undefined;
    throw error;
  });
}
function preloadMonthView() { void loadMonthView().catch(() => undefined); }
const LazyMonthView = lazy(loadMonthView);
const ScheduleTemplatePanel = lazy(() => import("./components/ScheduleTemplatePanel"));

const ProactiveNotificationCenter = lazy(() => import("./components/ProactiveNotificationCenter").then((module) => ({ default: module.ProactiveNotificationCenter })));
const UnfinishedTasksDialog = lazy(() => import("./components/UnfinishedTasksDialog").then((module) => ({ default: module.UnfinishedTasksDialog })));
const AccountWorkspaceSwitcher = lazy(() => import("./components/AccountWorkspaceSwitcher"));
const loadMultiAccountActions = () => import("./multiAccountActions");
import type { StoredAccountSummary, WorkspaceInfo } from "./types";

const todayIso = () => productDemo?.date ?? localIsoDate();
const TIMELINE_START = 0;
const TIMELINE_END = 24;

const SLOT_HEIGHT = 20;


const PLANNING_THEME_PRESETS_LIGHT = ["#7EA172", "#584D3D", "#D7816A", "#0F0326", "#BE185D", "#D97706", "#2563EB"];
const PLANNING_THEME_PRESETS_DARK  = ["#7EA172", "#FBF9FF", "#D7816A", "#584D3D", "#EC4899", "#F59E0B", "#3B82F6"];
const SAVE_DEBOUNCE_MS = 750;
const REMOTE_REVISION_POLL_MS = 120_000;
const SYNC_RETRY_DELAYS = [1000, 3000, 8000, 20000, 30000];
const SYNC_FAILURE_NOTICE_AFTER = 3;
const isJevModelVersion = (modelVersion: string | undefined) =>
  /^(?:typesafe-ai\/jev|~?typesafe\/jev|jev-)/i.test(modelVersion?.trim() || "");

/** Map a task priority to the shared TaskBlock priority vocabulary. */

const TIME_OPTIONS = Array.from({ length: ((TIMELINE_END - TIMELINE_START) * 60) / SLOT_MINUTES }, (_, index) => {
  return minutesToTime(TIMELINE_START * 60 + index * SLOT_MINUTES);
});

const categoryOrder: Category[] = ["exam", "project", "essay", "materials", "uk", "us", "personal"];

const candidateViewNames = {
  tree: ["项目树", "Tree"],
  list: ["列表", "List"],
  eisenhower: ["四象限", "Matrix"],
  kanban: ["看板", "Kanban"],
} as const;

function candidateViewName(view: ExtensionContribution, lang: Language) {
  if (view.owner === "official:reading") return lang === "zh" ? "阅读" : "Reading";
  const mode = view.nativeMode;
  if (mode && mode !== "metrics" && mode !== "activity-history") return candidateViewNames[mode][lang === "zh" ? 0 : 1];
  return view.name;
}
const WIDGET_TIMER_RUNTIME_KEY = "navopath-widget-timer-runtime";
const WIDGET_TIMER_ADVANCED_AT_KEY = "navopath-widget-timer-advanced-at";
const WIDGET_TIMER_REMAINDER_KEY = "navopath-widget-timer-remainder-ms";
const AI_DOCKED_STORAGE_KEY = "navopath-ai-docked";

function loadAiDockedPreference() {
  if (productDemo) return false;
  try { return localStorage.getItem(AI_DOCKED_STORAGE_KEY) === "true"; } catch { return false; }
}

function loadWidgetTimerRuntime(): WidgetTimerRuntime {
  try {
    const parsed = JSON.parse(localStorage.getItem(WIDGET_TIMER_RUNTIME_KEY) || "null") as Partial<WidgetTimerRuntime> | null;
    if (parsed && typeof parsed.mode === "string" && Number.isFinite(parsed.phaseStartedAt)) return parsed as WidgetTimerRuntime;
  } catch { /* Ignore malformed or unavailable local storage. */ }
  const now = Date.now();
  return { ...DEFAULT_WIDGET_RUNTIME, phaseStartedAt: now, pausedAt: now };
}
export type AddType = "task" | "project" | "habit";
type CompactExecuteView = "tasks" | "schedule";
type WorkspacePanelKind = "ai" | "settings" | "about" | "search" | "notifications" | "metrics" | "extension" | "templates" | "timer" | "habit";
type UtilityPanelKind = "settings" | "about" | "metrics" | "extension";
type WorkspacePanel = { kind: WorkspacePanelKind; owner?: string; id?: string };
function utilityPanelKind(panel: WorkspacePanel | null): UtilityPanelKind | null {
  const kind = panel?.kind;
  return kind === "settings" || kind === "about" || kind === "metrics" || kind === "extension" ? kind : null;
}

const CANDIDATE_WIDTH_KEY = "navopath-candidate-panel-width";
const MIN_RESIZABLE_CANDIDATE_WIDTH = 360;
const MAX_RESIZABLE_CANDIDATE_WIDTH = 560;
const OVERLAY_FILLS_WORKSPACE = "(width < 760px)";
const OVERLAY_FOLDS_CANDIDATES = "(760px <= width < 1100px) and (orientation: landscape)";

function loadCandidatePanelWidth() {
  try {
    const width = Number(localStorage.getItem(CANDIDATE_WIDTH_KEY));
    if (width >= MIN_RESIZABLE_CANDIDATE_WIDTH && width <= MAX_RESIZABLE_CANDIDATE_WIDTH) return width;
  } catch { /* Fall back to the responsive default. */ }
  return null;
}


type AiPlanPrefs = import("./components/TaskPaneActions").AiPlanPrefs;
type SettingsPatch = Partial<Settings>;
type QueuedDataSave = { payload: PlannerData; version: number; pendingSavedAt: string };
type QueuedSettingsSave = { payload: SettingsPatch; version: number; pendingSavedAt: string };

/**
 * SchedulePreview — single source of truth for a preview block.
 * One preview = one real task block. Split suggestions share a source task and
 * expose segment metadata so the user can review each part before accepting.
 * with `clonedTaskId` is appended to `data.tasks`. The source task stays in
 * 任务 until then.
 */
type SchedulePreview = {
  id: string;
  sourceTaskId: string;
  clonedTaskId: string;
  title: string;
  projectId?: string;
  scheduledDate: string;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  priority: Priority;
  reason: string;
  segmentIndex?: number;
  segmentCount?: number;
};

/** Auto-schedule state machine. */

function timelineFocusViewportOffset(container: HTMLElement): number {
  if (!window.matchMedia?.("(orientation: portrait)").matches) return container.clientHeight / 3;
  const containerTop = container.getBoundingClientRect().top;
  return Math.max(0, Math.min(container.clientHeight, window.innerHeight / 3 - containerTop));
}

export type EditingOccurrence = {
  taskId: string;
  scheduledDate: string;
  scheduledStart: string;
} | null;

type DragState = {
  shelfTask?: Task;
  taskId: string;
  kind: "candidate" | "block";
  source?: "candidate" | "allDay" | "timeline";
  duration: number;
  offsetMinutes?: number;
  pointer?: { x: number; y: number };
  sourceRect?: { width: number; height: number };
  offset?: { x: number; y: number };
  outsideTimeline?: boolean;
  portraitReturn?: boolean;
  overReturn?: boolean;
  overCandidatePanel?: boolean;
} | null;

type DragSource = "candidate" | "tree" | "kanban" | "matrix" | "list" | "timeline";
type DropIntent =
  | "reorder-before"
  | "reorder-after"
  | "drop-into-container"
  | "schedule-at-time"
  | "invalid";
type ActiveDragItem = {
  dragId: string;
  taskId: string;
  source: DragSource;
  sourceContainerId: string;
  sourceIndex: number;
  sourceVariant: "candidate" | "allDay" | "scheduled";
  taskSnapshot: Task;
};
type CandidateDropTarget = {
  kind: "task";
  taskId: string;
  position: "before" | "after";
  intent: Extract<DropIntent, "reorder-before" | "reorder-after">;
} | {
  kind: "project";
  projectId: string | null;
} | null;
type ShelfSubtask = { id: string; draftTaskId: string };

type CandidateDragOptions = {
  project?: Project;
  dragElement?: HTMLElement;
  allowCandidateReorder?: boolean;
  onSchedule?: (date: string, startTime: string) => void;
};

const DRAG_START_THRESHOLD_PX = 5;
const CANDIDATE_TOUCH_HOLD_MS = 360;
const TOUCH_SCROLL_CANCEL_DISTANCE_PX = 8;
const SUPPRESS_CLICK_AFTER_DRAG_MS = 220;

function mixHex(a: string, b: string, amount: number) {
  const c1 = hexToRgb(a);
  const c2 = hexToRgb(b);
  const mix = (x: number, y: number) => Math.round(x * (1 - amount) + y * amount).toString(16).padStart(2, "0");
  return `#${mix(c1.r, c2.r)}${mix(c1.g, c2.g)}${mix(c1.b, c2.b)}`;
}

type ScheduleSuggestion = SchedulePreview; // legacy alias kept for compatibility; replaced by SchedulePreview
type QuickSchedule = { startTime: string; title: string; projectId: string; isAllDay?: boolean } | null;
/** Floating popup for all‑day bar quick‑add */
export type AllDayQuickAdd = { date: string; left: number; top: number; width: number; dayIndex: number } | null;
/** Drag‑create state for timeline area (day / 3‑day / week views) */
export type DragCreateState = {
  date: string;
  dayIndex: number;
  startMinutes: number;
  endMinutes: number;
  top: number;
  height: number;
  left: number;
  width: number;
  committed: boolean;
} | null;

type AuthState = { mode: "local" | "cloud"; user: { id: string; email?: string } | null; configured: boolean };
type AuthNotice = { type: "confirm-email"; email: string } | null;

export type FormState = {
  title: string;
  projectId: string;
  projectColor: string;
  scheduledDate?: string;
  dueDate: string;
  dueTime: string;
  endDate: string;
  endTime: string;
  category: Category;
  priority: NullablePriority;
  importance: NullablePriority;
  urgency: NullablePriority;
  estimatedHours: number;
  durationTouched?: boolean;
  details: string;
  recurrence?: TaskRecurrence;
};

let planningViewPromise: Promise<typeof import("./PlanningView")> | undefined;
function loadPlanningView() {
  return planningViewPromise ??= import("./PlanningView").catch((error) => {
    planningViewPromise = undefined;
    throw error;
  });
}
function preloadPlanningView() { void loadPlanningView().catch(() => undefined); }
const PlanningViewLazy = lazy(loadPlanningView);
const ReadingRuntimeLazy = lazy(() => import("./reading/ReadingRuntime"));
const ReadingActivityLayerLazy = lazy(() => import("./reading/ReadingActivityLayer"));
const ReadingShelfLazy = lazy(() => import("./reading/ReadingShelf"));
const TaskPaneActions = lazy(() => import("./components/TaskPaneActions"));
const PluginTaskGroupsLazy = lazy(() => import("./extensions/PluginTaskGroups"));
const ReadingTaskGroupLazy = lazy(() => import("./reading/ReadingShelf").then(module => ({ default: module.ReadingTaskGroup })));
const LandingPageLazy = lazy(() => import("./LandingPage"));
const OAuthConsentPageLazy = lazy(() => import("./OAuthConsentPage"));

const HabitCandidateCard = lazy(() => import("./components/HabitCandidateCard"));
const HabitPanelLazy = lazy(() => import("./components/HabitPanel"));
const LOCAL_BOOTSTRAP_PREFIX = "navopath-bootstrap";





function normalizeTaskStartTime(value: unknown, fallback = "09:00") {
  const source = typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
  return minutesToTime(Math.min(24 * 60 - SLOT_MINUTES, Math.max(0, Math.round(timeToMinutes(source) / SLOT_MINUTES) * SLOT_MINUTES)));
}

function normalizeTaskDuration(value: unknown, fallback = 60) {
  const minutes = Number(value);
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : fallback;
  return Math.max(SLOT_MINUTES, Math.min(1440, Math.round(safe / SLOT_MINUTES) * SLOT_MINUTES));
}

function hourLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  if (h === 24) return "";
  return `${h}:00`;
}

function clampSlot(minutes: number) {
  const min = TIMELINE_START * 60;
  const max = TIMELINE_END * 60 - SLOT_MINUTES;
  const clamped = Math.min(Math.max(minutes, min), max);
  return Math.round(clamped / SLOT_MINUTES) * SLOT_MINUTES;
}

function shortDate(date: string) {
  if (!date) return "未定";
  const [, month, day] = date.split("-");
  return `${Number(month)}.${Number(day)}`;
}

function continuousTimelineDayCount(columnCount: number) {
  return columnCount === 1 ? 7 : columnCount * 6;
}

/** Returns the stored or estimated duration for a task. */

function isAllDayTask(task: Task): boolean {
  return !!task.scheduledDate && !task.scheduledStart && !task.scheduledEnd;
}

function getDropTargetFromPointer({
  clientX, clientY,
  gridElement,
  scrollElement,
  visibleDays,
  hourHeight = HOUR_HEIGHT,
  startHour = TIMELINE_START,
  snapMinutes = SLOT_MINUTES,
  debugLabel,
}: {
  clientX: number;
  clientY: number;
  gridElement: HTMLElement;
  scrollElement: HTMLElement;
  visibleDays: string[];
  hourHeight?: number;
  startHour?: number;
  snapMinutes?: number;
  debugLabel?: string;
}): { date: string; startTime: string; endTime: string; dayIndex: number; minutes: number } {
  return pointerToDateTime({
    clientX, clientY, gridElement, scrollElement, visibleDays,
    hourHeight, startHour, snapMinutes, debugLabel,
  });
}

function waitForPlannerApi() {
  return new Promise<PlannerApi>((resolve, reject) => {
    if (window.plannerApi) {
      resolve(window.plannerApi);
      return;
    }
    const startTime = Date.now();
    const timeoutMs = 10000; // 10 second timeout
    const timer = window.setInterval(() => {
      if (window.plannerApi) {
        window.clearInterval(timer);
        resolve(window.plannerApi);
      } else if (Date.now() - startTime > timeoutMs) {
        window.clearInterval(timer);
        reject(new Error("Timed out waiting for planner API. Please refresh the page."));
      }
    }, 20);
  });
}

async function requireCloudAuthenticationApi() {
  const api = await getCloudAuthenticationApi();
  if (!api) throw new Error("Cloud service unavailable");
  return api;
}

async function checkCloudAvailability() {
  const api = await getCloudAuthenticationApi();
  return await api?.checkCloudAvailability?.() ?? false;
}

function cloudAuthFeedback(error: unknown, lang: Language) {
  const message = error instanceof Error ? error.message : String(error);
  return isWorkspaceOutage(error)
    ? (lang === "zh" ? "云服务暂不可用，目前只能在本机使用。你的本地数据不会受影响。" : "Cloud service is temporarily unavailable. You can continue locally; this device’s data is unaffected.")
    : message;
}

async function sendPasswordResetEmail(email: string) {
  const api = await requireCloudAuthenticationApi();
  if (!api.sendPasswordResetEmail) throw new Error("Password reset unavailable");
  await api.sendPasswordResetEmail(email);
}

function bootstrapCacheKey(userId?: string) {
  return `${LOCAL_BOOTSTRAP_PREFIX}:${userId ? workspaceScope(userId) : "local"}`;
}

function readBootstrapCache(userId?: string) {
  if (!userId && !usesLocalPreview()) return null;
  try {
    return parseBootstrapCache(localStorage.getItem(bootstrapCacheKey(userId)));
  } catch {
    return null;
  }
}

function writeBootstrapCache(
  data: PlannerData,
  settings: Settings,
  userId?: string,
  sync: Partial<Pick<BootstrapCache, "dataDirty" | "settingsDirty" | "remoteRevision">> & {
    dataPendingSavedAt?: string | null;
    settingsPendingSavedAt?: string | null;
  } = {},
) {
  if (!userId && !usesLocalPreview()) return;
  try {
    const current = readBootstrapCache(userId);
    localStorage.setItem(bootstrapCacheKey(userId), JSON.stringify({
      data,
      settings,
      savedAt: workspaceNow().toISOString(),
      dataDirty: sync.dataDirty ?? current?.dataDirty ?? false,
      settingsDirty: sync.settingsDirty ?? current?.settingsDirty ?? false,
      dataPendingSavedAt: sync.dataPendingSavedAt === null
        ? undefined
        : sync.dataPendingSavedAt ?? current?.dataPendingSavedAt,
      settingsPendingSavedAt: sync.settingsPendingSavedAt === null
        ? undefined
        : sync.settingsPendingSavedAt ?? current?.settingsPendingSavedAt,
      remoteRevision: sync.remoteRevision ?? current?.remoteRevision,
    } satisfies BootstrapCache));
  } catch (error) {
    if (!userId || usesLocalPreview()) reportStorageWriteError(bootstrapCacheKey(userId), error);
  }
}

function defaultForm(type: AddType = "task"): FormState {
  return {
    title: "",
    projectId: "",
    projectColor: DEFAULT_PROJECT_COLOR,
    scheduledDate: "",
    dueDate: "",
    dueTime: "",
    endDate: todayIso(),
    endTime: "",
    category: type === "project" ? "project" : "personal",
    priority: DEFAULT_TASK_PRIORITY,
    importance: null,
    urgency: null,
    estimatedHours: 0.5,
    durationTouched: false,
    details: "",
    recurrence: undefined,
  };
}

function makeTask(form: FormState, intelligence?: { data: PlannerData; projects: Project[]; settings: Settings }): Task {
  const now = workspaceNow().toISOString();
  const prediction = intelligence
    ? predictTaskIntelligence({ title: form.title, projectId: form.projectId || undefined, data: intelligence.data, projects: intelligence.projects })
    : undefined;
  const userSetDuration = Boolean(form.durationTouched) || Math.abs((form.estimatedHours || 0.5) - 0.5) >= 0.001;
  const inferDuration = Boolean(
    prediction && intelligence?.settings.autoEstimateTaskDuration !== false && !userSetDuration,
  );
  const inferredProject = !form.projectId && intelligence?.settings.autoAssignTaskProject !== false ? prediction?.project : undefined;
  const autoProjectId = inferredProject && inferredProject.confidence >= 0.78 ? inferredProject.projectId : undefined;
  const estimatedMinutes = inferDuration ? prediction!.duration.minutes : Math.round(Math.max(form.estimatedHours || 0.25, 0.25) * 60);
  const durationInference = inferDuration
    ? { minutes: prediction!.duration.minutes, confidence: prediction!.duration.confidence, source: prediction!.duration.source, inferredAt: now, modelVersion: AI_INFERENCE_MODEL_VERSION }
    : userSetDuration
      ? { minutes: estimatedMinutes, confidence: 1, source: "user" as const, inferredAt: now, modelVersion: "user", userOverridden: true }
      : undefined;
  const projectInference = form.projectId
    ? { projectId: form.projectId, confidence: 1, source: "user" as const, inferredAt: now, modelVersion: "user", userOverridden: true }
    : inferredProject
      ? { projectId: inferredProject.projectId, confidence: inferredProject.confidence, source: inferredProject.source, inferredAt: now, modelVersion: AI_INFERENCE_MODEL_VERSION }
      : undefined;
  return {
    id: uid("task"),
    title: form.title.trim(),
    dueDate: form.dueDate,
    dueDateSource: form.dueDate ? "manual" : undefined,
    category: form.category,
    priority: form.priority,
    notes: form.details,
    goalId: "goal_admission",
    completed: false,
    projectId: form.projectId || autoProjectId,
    importance: form.importance,
    urgency: form.urgency,
    estimatedHours: Math.max(estimatedMinutes / 60, 0.25),
    aiInference: durationInference || projectInference ? { duration: durationInference, project: projectInference } : undefined,
    order: Date.now(),
    subtasks: [],
    createdAt: now,
    updatedAt: now
  };
}

function profileWithFeedback(data: PlannerData, key: keyof NonNullable<PlannerData["aiProfile"]>["feedback"], amount = 1) {
  const profile = data.aiProfile || buildAiProfile(data);
  return { ...profile, feedback: { ...profile.feedback, [key]: profile.feedback[key] + amount } };
}

function makeProject(form: FormState): Project {
  const now = workspaceNow().toISOString();
  return {
    id: uid("project"),
    title: form.title.trim(),
    category: form.category,
    notes: form.details,
    completed: false,
    color: form.projectColor || categories[form.category].color,
    dueDate: form.dueDate || undefined,
    importance: form.importance,
    createdAt: now,
    updatedAt: now
  };
}

const MAX_RENDERED_AI_MESSAGES = 80;
const MAX_RENDERED_AI_MESSAGE_LENGTH = 30_000;

function chatToSessionMessages(chat: PlannerData["chat"] = []): AiSessionMessage[] {
  return chat.slice(-MAX_RENDERED_AI_MESSAGES).map((message) => ({
    id: message.id || uid(`ai_${message.role}`),
    role: message.role,
    content: message.content.slice(0, MAX_RENDERED_AI_MESSAGE_LENGTH),
    createdAt: message.createdAt,
    saved: Boolean(message.saved),
    status: message.status || "done",
    steps: message.steps,
    actions: (message.actions || []).map((action) => (action as AiAction).type === "import_schedule_item" ? { ...(action as AiAction), kind: "task" as const } : action) as AiAction[],
    selectedActions: message.selectedActions,
    actionState: message.actionState,
    agent: message.agent,
    clarifications: message.clarifications,
    intent: message.intent,
    plan: message.plan,
    format: message.format,
  }));
}

function makeAiConversation(title = "新对话"): AiConversation {
  const now = workspaceNow().toISOString();
  return { id: uid("conversation"), title, messages: [], createdAt: now, updatedAt: now };
}

function SettingsLoading({ lang, onClose }: { lang: Language; onClose: () => void }) {
  return (
    <aside className="df-utility-panel" role="dialog" aria-busy="true" aria-label={lang === "zh" ? "正在打开设置" : "Opening Settings"}>
      <div className="df-utility-head"><h2>{lang === "zh" ? "设置" : "Settings"}</h2><CloseButton label={t(lang, "settings.close")} onClick={onClose} /></div>
      <div className="df-utility-body df-settings-shell" aria-hidden="true"><section>{Array.from({ length: 5 }, (_, index) => <div className="df-skeleton-task" key={index}><i /><span /><small /></div>)}</section></div>
    </aside>
  );
}

function useSystemTheme(settings: Settings | null, active: boolean) {
  const [systemPrefersDark, setSystemPrefersDark] = useState(systemIsDark);
  const themePreference = getThemePreference(settings ?? {
    baseMode: document.documentElement.dataset.themePreference,
    theme: resolveInitialBootTheme(systemPrefersDark),
  });
  const effectiveTheme = resolveEffectiveTheme({ baseMode: themePreference }, systemPrefersDark);

  useLayoutEffect(() => {
    if (!active) return;
    const unsubscribe = subscribeSystemTheme(setSystemPrefersDark);
    setSystemPrefersDark(systemIsDark());
    return unsubscribe;
  }, [active]);

  const settingsReady = Boolean(settings);
  useLayoutEffect(() => {
    if (active) applyDocumentTheme(effectiveTheme, themePreference, { persist: settingsReady });
  }, [active, effectiveTheme, themePreference, settingsReady]);

  return { effectiveTheme, themePreference, settingsReady, setSystemPrefersDark };
}

function ExecuteSkeleton() {
  const bootTheme = resolveInitialBootTheme();
  return <div className={`df-app df-execute-skeleton theme-${bootTheme}`} aria-label="正在加载工作区" aria-busy="true">
    <header className="df-skeleton-header">
      <ProductIcon compact />
      <span className="df-skeleton-brand" />
      <span className="df-skeleton-tab" />
      <span className="df-skeleton-avatar" />
    </header>
    <main className="df-skeleton-workbench">
      <section className="df-skeleton-candidates">
        <span className="df-skeleton-title" />
        {Array.from({ length: 7 }, (_, index) => <div className="df-skeleton-task" key={index}><i /><span /><small /></div>)}
        <div className="df-skeleton-add" />
      </section>
      <section className="df-skeleton-timeline">
        <div className="df-skeleton-timeline-head"><span /><span /><span /></div>
        <div className="df-skeleton-grid">
          {Array.from({ length: 10 }, (_, index) => <i key={index} />)}
          <b className="block-one" /><b className="block-two" /><b className="block-three" />
        </div>
      </section>
    </main>
  </div>;
}

const CloudWorkspaceError = lazy(() => import("./CloudWorkspaceError"));

function App() {
  const isOAuthConsentRoute = window.location.pathname === "/oauth/consent";
  const isWorkspaceRoute = Boolean(productDemo) || isOAuthConsentRoute || window.location.pathname === "/app" || window.location.pathname.startsWith("/app/") || Boolean(window.desktopApi);
  const [data, setData] = useState<PlannerData | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedback>(IDLE_SAVE_FEEDBACK);
  const [storageWriteError, setStorageWriteError] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  useEffect(() => {
    const onWriteError = () => setStorageWriteError(true);
    window.addEventListener(STORAGE_WRITE_ERROR_EVENT, onWriteError);
    return () => window.removeEventListener(STORAGE_WRITE_ERROR_EVENT, onWriteError);
  }, []);
  const savePhase = aggregateSavePhase(saveFeedback);
  function markSaveFeedback(kind: keyof SaveFeedback, phase: SavePhase) {
    setSaveFeedback(current => current[kind] === phase ? current : { ...current, [kind]: phase });
  }
  useEffect(() => {
    if (saveFeedback.data !== "confirmed") return;
    const timer = window.setTimeout(() => setSaveFeedback(current => current.data === "confirmed" ? { ...current, data: "idle" } : current), 1800);
    return () => window.clearTimeout(timer);
  }, [saveFeedback.data]);
  useEffect(() => {
    if (saveFeedback.settings !== "confirmed") return;
    const timer = window.setTimeout(() => setSaveFeedback(current => current.settings === "confirmed" ? { ...current, settings: "idle" } : current), 1800);
    return () => window.clearTimeout(timer);
  }, [saveFeedback.settings]);
  const workspaceLoaded = Boolean(data && settings);
  const [layoutReady, setLayoutReady] = useState(false);
  const [dataReloadEpoch, setDataReloadEpoch] = useState(0);
  useEffect(() => {
    if (!workspaceLoaded) { setLayoutReady(false); return; }
    let raf2: number | undefined;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setLayoutReady(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2 !== undefined) window.cancelAnimationFrame(raf2);
    };
  }, [workspaceLoaded]);
  const [trayIdle, setTrayIdle] = useState(false);
  const [workspaceParked, setWorkspaceParked] = useState(false);
  const workspaceSuspended = trayIdle && workspaceParked;
  useEffect(() => window.desktopApi?.onWorkspaceIdle?.(setTrayIdle), []);
  const [lang, setLang] = useState<Language>(productDemo?.language ?? detectSystemLanguage());
  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const desktopConfirmationBusy = useRef(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState<AuthNotice>(null);
  const [accountRegistry, setAccountRegistry] = useState<{ activeAccountId: string | null; accounts: StoredAccountSummary[] }>({ activeAccountId: null, accounts: [] });
  const [accountBusy, setAccountBusy] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [, setSpaceTick] = useState(0);
  useEffect(() => subscribeSpace(() => setSpaceTick((n) => n + 1)), []);
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void loadMultiAccountActions().then((mod) => {
      if (!active) return;
      setAccountRegistry(mod.readAccountRegistry());
      unsubscribe = mod.subscribeAccountRegistry(() => setAccountRegistry(mod.readAccountRegistry()));
    });
    return () => { active = false; unsubscribe?.(); };
  }, []);
  const activeCloudUserId = authState?.mode === "cloud" && authState.user ? authState.user.id : null;
  const activeWorkspaceId = activeCloudUserId ? selectedSpace(activeCloudUserId) : "";
  const refreshWorkspaces = useCallback(async () => {
    if (!activeCloudUserId || !window.plannerApi?.listWorkspaces) {
      setWorkspaces([]);
      return;
    }
    const rows = await window.plannerApi.listWorkspaces();
    setWorkspaces(rows);
  }, [activeCloudUserId]);
  useEffect(() => {
    if (!activeCloudUserId) {
      setWorkspaces([]);
      return;
    }
    void refreshWorkspaces().catch(() => undefined);
  }, [activeCloudUserId, refreshWorkspaces]);
  const [shelfViewId, setShelfViewId] = useState(productDemo?.feature === "planning" ? demoTreeView.id : "");
  const [taskOperations, setTaskOperations] = useState<TaskOperation[]>([]);
  const taskOperationsRef = useRef(taskOperations);
  const pendingUndoRecordRef = useRef<Promise<void>>(Promise.resolve());
  const lastOperationAtRef = useRef(0);
  const syncUndoLockRef = useRef(false);
  const intentRedo = useRef<NonNullable<ReturnType<typeof import("./utils/taskUndoRestore").intentReplay>>[]>([]);
  const shortcutUndoLockRef = useRef(false);
  const pausedSyncPairsRef = useRef(new Set<string>());
  taskOperationsRef.current = taskOperations;
  useEffect(() => { if (workspaceLoaded) void loadTaskUndo().catch(() => undefined); }, [workspaceLoaded]);
  const [shelfMenuOpen, setShelfMenuOpen] = useState(false);
  const [shelfMoreOpen, setShelfMoreOpen] = useState(false);
  const shelfMoreRef = useRef<HTMLButtonElement>(null);
  const planningSessionRef = useRef<PlanningViewSession | null>(null);
  const [projectFilterAnchor, setProjectFilterAnchor] = useState<HTMLSpanElement | null>(null);
  const [intent, setIntent] = useState<Intent | "all">("all");
  const [filterId, setFilterId] = useState("");
  const [editor, setEditor] = useState<SavedTaskFilter | null>();
  const [intentDrop, setIntentDrop] = useState<Intent>();
  const [shelfNow, setShelfNow] = useState(Date.now);
  useEffect(() => productDemo ? undefined : watchLocalClock(setShelfNow), []);
  const [showScheduledCandidates, setShowScheduledCandidates] = useState(false);
  const shelfTitleRef = useRef<HTMLButtonElement>(null);
  const [compactLayout, setCompactLayout] = useState(() => !!window.matchMedia?.(COMPACT_LAYOUT_MEDIA_QUERY).matches);
  const [overlayFillsWorkspace, setOverlayFillsWorkspace] = useState(() => !!window.matchMedia?.(OVERLAY_FILLS_WORKSPACE).matches);
  const [overlayFoldsCandidates, setOverlayFoldsCandidates] = useState(() => !!window.matchMedia?.(OVERLAY_FOLDS_CANDIDATES).matches);
  const [portraitLayout, setPortraitLayout] = useState(() => !!window.matchMedia?.("(orientation: portrait)").matches);
  const [desktopDockSide, setDesktopDockSide] = useState<"left" | "right" | null>(null);
  const dockMouseLayout = Boolean(desktopDockSide) && compactLayout;
  useEffect(() => {
    let cancelled = false;
    const dockWindow = window.desktopApi?.dockWindow;
    if (!dockWindow) return () => { cancelled = true; };
    void dockWindow.getSide().then((side) => {
      if (!cancelled) setDesktopDockSide(side);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const [compactExecuteView, setCompactExecuteView] = useState<CompactExecuteView>("schedule");
  const workspaceLayout = productPresentation ? "wide" : desktopDockSide ? "dock-" + desktopDockSide : portraitLayout ? "portrait" : compactLayout ? "split" : "wide";
  const mobileExecution = (portraitLayout || dockMouseLayout) && !productPresentation;
  const inlineTimelineDraft = !mobileExecution;
  const narrowSplitLayout = compactLayout && !portraitLayout && !productPresentation;
  const compactTasksActive = !mobileExecution && compactExecuteView === "tasks";
  const compactTimelineActive = productAiPresentation || narrowSplitLayout || !compactTasksActive;
  const mobileExecutionRef = useRef(mobileExecution);
  mobileExecutionRef.current = mobileExecution;
  const [candidateDrawerOpen, setCandidateDrawerOpen] = useState(false);
  const candidatePanelRef = useRef<HTMLElement>(null);
  const candidateListAtEnd = useRef(false);
  useEffect(() => {
    setShelfMoreOpen(false);
  }, [candidateDrawerOpen, compactLayout, shelfViewId]);
  useEffect(() => () => {
    document.documentElement.removeAttribute("data-side-workspace-drag-expanded");
    document.documentElement.removeAttribute("data-side-workspace-drag-active");
  }, [mobileExecution, candidateDrawerOpen]);
  function updateSideWorkspaceDragExposure(point: { x: number; y: number } | null) {
    const html = document.documentElement;
    const panel = candidatePanelRef.current;
    if (!point || !mobileExecution || !candidateDrawerOpen || !panel) {
      html.removeAttribute("data-side-workspace-drag-expanded");
      html.removeAttribute("data-side-workspace-drag-active");
      return;
    }
    html.setAttribute("data-side-workspace-drag-active", "");
    const timeline = document.querySelector<HTMLElement>(".df-app[data-phone-execution] .df-execute > .df-timeline-panel");
    const timelineLeft = timeline ? timeline.getBoundingClientRect().left : panel.getBoundingClientRect().right;
    const expanded = html.hasAttribute("data-side-workspace-drag-expanded");
    if (expanded) {
      if (point.x < Math.max(24, timelineLeft - 14)) html.removeAttribute("data-side-workspace-drag-expanded");
    } else if (point.x >= timelineLeft - 6 || document.elementFromPoint(point.x, point.y)?.closest(".df-timeline-panel, .df-compact-execute-controls")) {
      html.setAttribute("data-side-workspace-drag-expanded", "");
    }
  }
  const candidateTriggerRef = useRef<HTMLButtonElement>(null);
  const candidateScrollRef = useRef(0);
  const mobileTapRef = useRef({ x: 0, y: 0, moved: false });
  type MobilePlacementSession = { guided: boolean; taskId: string; subtask?: ShelfSubtask; recordId?: string; durationMinutes: number; version: string; view: TimelineView; date: string; visibleDate: string; scrollTop: number; drawerOpen: boolean; noSuggestedSlotDate?: string };
  const [mobilePlacement, setMobilePlacement] = useState<MobilePlacementSession | null>(null);
  const mobilePlacementRef = useRef<MobilePlacementSession | null>(null);
  const mobileCommitRef = useRef(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const quickAddPresence = useMotionPresence(quickAddOpen, MOTION.layout);
  const [mobileQuickAddKind, setMobileQuickAddKind] = useState<MobileShortSheetKind>("task");
  const [mobileQuickAddDate, setMobileQuickAddDate] = useState<string | null>(null);
  const [mobileQuickAddFromProjectTree, setMobileQuickAddFromProjectTree] = useState(false);
  const [mobileQuickHabitMinutes, setMobileQuickHabitMinutes] = useState(20);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [visibleTimelineDate, setVisibleTimelineDate] = useState(todayIso());
  const [mobileDatePickerOpen, setMobileDatePickerOpen] = useState(false);
  const [mobileDatePickerMonth, setMobileDatePickerMonth] = useState(() => todayIso().slice(0, 7));
  useEffect(() => {
    const clearHover = () => setHoveredBlock("");
    const onVisibility = () => { if (document.hidden) setHoveredBlock(""); };
    window.addEventListener("blur", clearHover);
    document.documentElement.addEventListener("mouseleave", clearHover);
    document.documentElement.addEventListener("pointerleave", clearHover);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", clearHover);
      document.documentElement.removeEventListener("mouseleave", clearHover);
      document.documentElement.removeEventListener("pointerleave", clearHover);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!mobileDatePickerOpen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setMobileDatePickerOpen(false);
      document.querySelectorAll<HTMLElement>(".df-compact-date-picker-trigger, .df-date-title-button").forEach((trigger) => {
        if (trigger.getClientRects().length) trigger.focus();
      });
    };
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest(".df-mobile-date-picker, .df-compact-date-picker-trigger, .df-date-title-button")) return;
      setMobileDatePickerOpen(false);
    };
    document.addEventListener("keydown", keydown);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("pointerdown", outside);
    };
  }, [mobileDatePickerOpen]);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const timelineSlotHeight = SLOT_HEIGHT * timelineZoom;
  const timelineHourHeight = timelineSlotHeight * (60 / SLOT_MINUTES);
  const [drag, setDrag] = useState<DragState>(null);
  const [dragOverlay, setDragOverlay] = useState<UnifiedDragSnapshot | null>(null);
  const [dragOverlayTask, setDragOverlayTask] = useState<{ task: Task; variant: "candidate" | "allDay" | "scheduled" } | null>(null);
  const [dragOverlayPointer, setDragOverlayPointer] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [activeDragItem, setActiveDragItem] = useState<ActiveDragItem | null>(null);
  const [resizePreview, setResizePreview] = useState<ResizePreview>(null);
  const [hoverSlot, setHoverSlot] = useState<string>("");
  const [hoveredBlock, setHoveredBlock] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawerOpen;
  const [mobileTaskSummary, setMobileTaskSummary] = useState(false);
  const [addType, setAddType] = useState<AddType>("task");
  const [editingId, setEditingId] = useState("");
  const editingIdRef = useRef("");
  editingIdRef.current = editingId;
  const [editingProjectProgressId, setEditingProjectProgressId] = useState("");
  const [editingRecordId, setEditingRecordId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<FormState>(defaultForm());
  const [workspacePanel, setWorkspacePanel] = useState<WorkspacePanel | null>(() =>
    productDemo?.feature === "ai" && !productAiPresentation ? { kind: "ai" } : null);
  const workspacePanelRef = useRef(workspacePanel);
  workspacePanelRef.current = workspacePanel;
  function showWorkspacePanel(next: WorkspacePanel, toggle = false) {
    setWorkspacePanel((current) => toggle && current?.kind === next.kind && current.owner === next.owner && current.id === next.id ? null : next);
  }
  function setWorkspacePanelOpen(kind: WorkspacePanelKind, next: boolean | ((open: boolean) => boolean)) {
    setWorkspacePanel((current) => {
      const open = current?.kind === kind;
      const shouldOpen = typeof next === "function" ? next(open) : next;
      if (shouldOpen === open) return current;
      return shouldOpen ? { kind } : null;
    });
  }
  const dismissWorkspacePanel = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || drag || drawerOpen || quickAddOpen ||
      (event.target instanceof Element && event.target.closest(".df-dialog, .ui-modal-overlay"))) return;
    if (isOverlayPanelOpen) {
      event.preventDefault();
      if (habitPanel && habitPanelRef.current) habitPanelRef.current.close();
      else closeUtilityPanel();
    } else {
      setWorkspacePanel(null);
    }
  });
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => dismissWorkspacePanel(event);
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);
  const aiOpen = workspacePanel?.kind === "ai";
  const [aiSignInOpen, setAiSignInOpen] = useState(false);
  useEffect(() => { if (!aiOpen) setAiSignInOpen(false); }, [aiOpen]);
  const setAiOpen = (next: boolean | ((open: boolean) => boolean)) => setWorkspacePanelOpen("ai", next);
  const aiPresence = useMotionPresence(aiOpen, MOTION.layout);
  const [aiDocked, setAiDocked] = useState(loadAiDockedPreference);
  const freshAiConversationRef = useRef(true);
  const [referencedTaskId, setReferencedTaskId] = useState("");
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [, providerChanged] = useState(0);
  useEffect(() => {
    const refresh = () => providerChanged(n => n + 1);
    window.addEventListener("navopath:provider", refresh);
    return () => window.removeEventListener("navopath:provider", refresh);
  }, []);
  const [chatgptStatus, setChatgptStatus] = useState<{ connected: boolean; models: Array<{ id: string; label: string }> }>({ connected: false, models: [] });
  useEffect(() => {
    const sync = (s: { connected?: boolean; models?: Array<{ id: string; label: string }> } | undefined) => {
      if (s) setChatgptStatus({ connected: !!s.connected, models: s.models || [] });
    };
    const onChanged = (e: Event) => sync((e as CustomEvent).detail);
    window.addEventListener("navopath:chatgpt-auth-changed", onChanged);
    let active = true;
    if (authState && readLocalAiProviderConfig().provider === "chatgpt") {
      void import("./chatgptAuth").then((m) => m.refreshChatGptAuthStatus()).then((s) => { if (active) sync(s); });
    }
    return () => {
      active = false;
      window.removeEventListener("navopath:chatgpt-auth-changed", onChanged);
    };
  }, [authState?.mode, authState?.user?.id]);
  const aiBusyRef = useRef(false);
  const aiInputRef = useRef("");
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiMessages, setAiMessages] = useState<AiSessionMessage[]>([]);
  const aiMessagesRef = useRef<AiSessionMessage[]>([]);
  aiMessagesRef.current = aiMessages;
  const deferredAiTurnRef = useRef<{ conversation: AiConversation; chat: PlannerData["chat"]; memories: PlannerData["aiMemories"] } | null>(null);
  const [demoReschedulesOpen, setDemoReschedulesOpen] = useState(false);
  const [demoPresetBusy, setDemoPresetBusy] = useState(false);
  const [demoGuideDismissed, setDemoGuideDismissed] = useState(false);
  const demoPresetBusyRef = useRef(false);
  const [demoRevealing, setDemoRevealing] = useState(false);
  const [activeAiConversationId, setActiveAiConversationId] = useState("");
  const [aiConversationListOpen, setAiConversationListOpen] = useState(false);
  const [aiAuditOpen, setAiAuditOpen] = useState(false);
  const [aiAuditRuns, setAiAuditRuns] = useState<AgentAuditEntry[]>([]);
  const [aiAuditLoading, setAiAuditLoading] = useState(false);
  const [aiAuditError, setAiAuditError] = useState("");
  const aiAuditRequestRef = useRef<AbortController | null>(null);
  const aiAuditOpenRef = useRef(false);
  const [aiMemoryNotice, setAiMemoryNotice] = useState("");
  const [aiActionPatches, setAiActionPatches] = useState<Record<string, Record<number, Record<string, unknown>>>>({});
  const [aiAttachment, setAiAttachment] = useState<ParsedAttachment | null>(null);
  const [aiAttachmentStatus, setAiAttachmentStatus] = useState("");
  const attachmentParseRef = useRef<AbortController | null>(null);
  useEffect(() => () => attachmentParseRef.current?.abort(), []);
  const proactiveIntroShownRef = useRef(false);
  const [externalCalendarSources, setExternalCalendarSources] = useState<ExternalCalendarSource[]>([]);
  const [externalCalendarOccurrences, setExternalCalendarOccurrences] = useState<ExternalCalendarOccurrence[]>([]);
  const externalCalendarSyncRef = useRef<Promise<void> | null>(null);
  // ── Auto-schedule: single source of truth ──
  const [schedulePreviews, setSchedulePreviews] = useState<SchedulePreview[]>([]);
  const [scheduleUnscheduled, setScheduleUnscheduled] = useState<UnscheduledTask[]>([]);
  const [autoScheduleState, setAutoScheduleState] = useState<AutoScheduleState>("idle");
  const [aiPlanMenuOpen, setAiPlanMenuOpen] = useState(false);
  const [aiPlanPrefs, setAiPlanPrefs] = useState<AiPlanPrefs>({ scope: "day", strategy: "longShort" });
  const [timelineView, setTimelineView] = useState<TimelineView>("daily");
  const timelineViewFocusRef = useRef<TimelineFocusTarget | null>(null);
  // A resolved import can still suspend on React.lazy's first render.
  const MonthView = resolvedMonthView ?? LazyMonthView;
  useEffect(() => {
    if (!prefersReducedMotion()) void loadViewMotion();
  }, []);
  const viewRequest = useRef(0);
  const pendingTargetViewRef = useRef<TimelineView | null>(null);
  async function changeTimelineView(nextView: TimelineView, clicked?: TimelineFocusTarget) {
    if (!clicked && nextView === timelineView) {
      if (pendingTargetViewRef.current && pendingTargetViewRef.current !== nextView) {
        ++viewRequest.current;
        pendingTargetViewRef.current = null;
      }
      return;
    }
    const request = ++viewRequest.current;
    pendingTargetViewRef.current = nextView;
    try {
      if (!viewMotion && !prefersReducedMotion()) {
        await loadViewMotion();
        if (request !== viewRequest.current) return;
      }
      if (nextView === "month" && !resolvedMonthView) {
        try { await loadMonthView(); }
        catch {
          if (request === viewRequest.current) showNotice({ message: lang === "zh" ? "月历加载失败，请重试" : "Could not load the month. Please retry." });
          return;
        }
        if (request !== viewRequest.current) return;
      }
      const monthFocus = timelineView === "month" ? timelineViewFocusRef.current : null;
      const viewportFocus = clicked ?? (monthFocus
        ? { ...monthFocus, date: selectedDate }
        : { ...currentTimelineViewportFocus(), source: "schedule" as const });
      await runMotionTransition(() => {
        if (request !== viewRequest.current) return;
        flushSync(() => {
          timelineViewFocusRef.current = viewportFocus;
          setSelectedDate(viewportFocus.date);
          setVisibleTimelineDate(viewportFocus.date);
          setTimelineView(nextView);
          if (clicked) {
            setMonthQuickAdd(null);
            setCompactExecuteView("schedule");
            requestTimelineFocus(viewportFocus);
          } else if (nextView !== "month") setPendingTimelineFocus(viewportFocus);
          setDragCreate(null);
        });
      }, {
        scope: "timeline-view", key: viewRequest,
        beforeCapture: () => viewMotion?.captureTimelineView(timelineView, nextView, viewportFocus.date),
      });
    } finally {
      if (request === viewRequest.current) pendingTargetViewRef.current = null;
    }
  }
  const monthScrollRef = useRef<HTMLDivElement>(null);
  const [monthDropDate, setMonthDropDate] = useState("");
  // Continuous-timeline infinite scroll: records the pre-shift scrollTop and the
  // number of bands shifted so a useLayoutEffect can restore the viewport after
  // the centered date window recomputes. `continuousPrependLockRef` prevents the
  // scroll listener from re-triggering a shift while one is already in flight.
  const continuousScrollRestoreRef = useRef<{ oldScrollTop: number; shiftBands: number } | null>(null);
  const continuousPrependLockRef = useRef(false);

  useEffect(() => {
    try { localStorage.setItem(AI_DOCKED_STORAGE_KEY, String(aiDocked)); } catch { /* Ignore unavailable local storage. */ }
  }, [aiDocked]);

  // Continuous-timeline infinite scroll: after the centered date window shifts
  // (prepend/append), restore the viewport so the user does not perceive a jump.
  // The centered window keeps a constant band count, so scrollHeight is unchanged;
  // we only translate scrollTop by the shifted band count × day height.
  useLayoutEffect(() => {
    const restore = continuousScrollRestoreRef.current;
    if (!restore) return;
    const container = timelineRef.current;
    if (!container) return;
    continuousScrollRestoreRef.current = null;
    const dayHeight = (24 * 60 / SLOT_MINUTES) * timelineSlotHeight;
    const next = restore.oldScrollTop + restore.shiftBands * dayHeight;
    container.scrollTop = Math.max(0, Math.min(container.scrollHeight - container.clientHeight, next));
    // Release the lock on the next frame so the scroll event triggered by this
    // scrollTop assignment does not re-enter the prepend/append branch.
    const frame = window.requestAnimationFrame(() => { continuousPrependLockRef.current = false; });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedDate, timelineView, timelineSlotHeight]);
  const [pendingTimelineFocus, setPendingTimelineFocus] = useState<TimelineFocusTarget | null>(null);
  const [planningFocusTaskId, setPlanningFocusTaskId] = useState<string | null>(null);
  const drawerInitialFormRef = useRef<FormState | null>(null);
  const drawerSaveConfirmRef = useRef(false);
  const [placementPreview, setPlacementPreview] = useState<PlacementPreview>(null);
  const [placementChoices, setPlacementChoices] = useState<PlacementChoice[]>([]);
  const [locatedPlacementTaskId, setLocatedPlacementTaskId] = useState<string | null>(null);
  const placementReturnScrollTopRef = useRef<number | null>(null);
  const placementPreviewRef = useRef<PlacementPreview>(placementPreview);
  placementPreviewRef.current = placementPreview;
  const taskEnrichmentInFlightRef = useRef(new Map<string, Promise<Task | undefined>>());
  const [editingOccurrence, setEditingOccurrence] = useState<EditingOccurrence>(null);
  const [quickSchedule, setQuickSchedule] = useState<QuickSchedule>(null);
  const scheduleTemplateOpen = workspacePanel?.kind === "templates";
  const setScheduleTemplateOpen = (open: boolean) => setWorkspacePanelOpen("templates", open);
  const [allDayQuickAdd, setAllDayQuickAdd] = useState<AllDayQuickAdd>(null);
  const [monthQuickAdd, setMonthQuickAdd] = useState<AllDayQuickAdd>(null);
  const [allDayDragOver, setAllDayDragOver] = useState(false);
  const [allDayDragDate, setAllDayDragDate] = useState("");
  const [candidateDropActive, setCandidateDropActive] = useState(false);
  const [candidateDropTarget, setCandidateDropTarget] = useState<CandidateDropTarget>(null);
  const [dragCreate, setDragCreate] = useState<DragCreateState>(null);
  const dragCreateSuppressClickRef = useRef(false);
  const timelineZoomRef = useRef(1);
  const timelinePinchActiveRef = useRef(false);
  const timelinePinchRef = useRef<{ distance: number; startZoom: number; anchorBaseY: number; anchorViewportY: number } | null>(null);
  const timelinePinchFrameRef = useRef<number | null>(null);
  const timelinePinchPendingZoomRef = useRef<number | null>(null);
  const [resizeHintTaskId, setResizeHintTaskId] = useState("");
  const utilityPanel = utilityPanelKind(workspacePanel);
  const habitPanel = workspacePanel?.kind === "habit"
    ? (workspacePanel.id === "detail" ? "detail" : "overview")
    : null;
  const isOverlayPanelOpen = Boolean(utilityPanel || scheduleTemplateOpen || workspacePanel?.kind === "timer" || habitPanel || (aiOpen && !productPresentation));
  const candidatesFoldedForOverlay = isOverlayPanelOpen && overlayFoldsCandidates && !mobileExecution;
  const [planningDragging, setPlanningDragging] = useState(false);
  const [resizingDragCreate, setResizingDragCreate] = useState(false);
  const overlayAvoidingInteraction = Boolean(
    activeDragItem ||
    drag ||
    planningDragging ||
    resizePreview ||
    resizingDragCreate ||
    (dragCreate && !dragCreate.committed),
  );
  const setUtilityPanel = (kind: UtilityPanelKind | null) => setWorkspacePanel((current) =>
    kind ? { kind } : utilityPanelKind(current) ? null : current);
  const activeExtensionPanelId = workspacePanel?.kind === "extension" ? workspacePanel.id : undefined;
  const layerExitHandlesRef = useRef(new Map<string, ReturnType<typeof scheduleMotionCommit> | null>());
  const layerTriggerRef = useRef(new Map<string, HTMLElement>());
  const habitPanelRef = useRef<{ close: () => void }>(null);
  function setHabitPanel(mode: "overview" | "detail" | null) {
    if (mode) {
      if (workspacePanelRef.current?.kind !== "habit") rememberLayerTrigger("utility");
      showWorkspacePanel({ kind: "habit", id: mode });
    } else setWorkspacePanelOpen("habit", false);
  }
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [newHabitDraft, setNewHabitDraft] = useState<Habit | null>(null);
  const [settingsSectionTarget, setSettingsSectionTarget] = useState<SettingsTargetInput>();
  const commandOpen = workspacePanel?.kind === "search";
  const commandPresence = useMotionPresence(commandOpen, MOTION.base);
  const setCommandOpen = (open: boolean) => setWorkspacePanelOpen("search", open);
  const [commandQuery, setCommandQuery] = useState("");
  const commandKeyHandlerRef = useRef<((event: React.KeyboardEvent<HTMLInputElement>) => void) | null>(null);
  const [activeToast, setToast] = useState<{
    id: string;
    message: string; deletionId?: string; candidateFeedback?: boolean;
    action?: { label: string; onClick: () => void; undo?: boolean };
    shift?: { label: string; onClick: () => void };
  } | null>(null);
  const { content: toast, closing: toastClosing } = useFeedbackPresence(activeToast);
  const [proactiveNotifications, setProactiveNotifications] = useState<ProactiveNotification[]>([]);
  const notificationCenterOpen = workspacePanel?.kind === "notifications";
  const setNotificationCenterOpen = (open: boolean) => setWorkspacePanelOpen("notifications", open);
  const [unfinishedNotification, setUnfinishedNotification] = useState<ProactiveNotification | null>(null);
  const seenProactiveNotificationIdsRef = useRef(new Set<string>());
  const dismissedProactiveNotificationIdsRef = useRef(new Set<string>());
  const toastTimerRef = useRef<number | null>(null);
  const [showCompletedCandidates, setShowCompletedCandidates] = useState(false);
  const [completingTaskIds, setCompletingTaskIds] = useState<Set<string>>(() => new Set());
  const completionHandlesRef = useRef(new Map<string, ReturnType<typeof scheduleMotionCommit> | null>());
  const [groupByProject, setGroupByProject] = useState(true);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickProjectId, setQuickProjectId] = useState("");
  const [quickProjectOpen, setQuickProjectOpen] = useState(false);
  const [quickProjectTitle, setQuickProjectTitle] = useState("");
  const [quickProjectColor, setQuickProjectColor] = useState(PROJECT_COLOR_PRESETS[0]);
  const quickCandidateInputRef = useRef<HTMLInputElement>(null);
  const quickExampleRef = useTaskExample(!productDemo && onboardingStage(settings) === "add", settings?.language || "en", quickCandidateInputRef);
  const quickComposerRef = useRef<HTMLFormElement>(null);
  const onboardingTaskRowRef = useRef<HTMLDivElement>(null);
  const candidateExpandRef = useRef<HTMLButtonElement>(null);
  const quickAddButtonRef = useRef<HTMLButtonElement>(null);
  const compactQuickInputRef = useRef<HTMLInputElement>(null);
  const [candidatePanelCollapsed, setCandidatePanelCollapsed] = useState(false);
  const [toolbarEditing, setToolbarEditing] = useState<false | "toolbar" | "tasks" | "timeline">(false);
  const layoutAccountScope = activeCloudUserId ?? accountRegistry.activeAccountId ?? "local";
  const [layoutSource, setLayoutSource] = useState<{ resolve: typeof import("./toolbar/layoutScope").resolveWorkspaceLayout }>();
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let active = true;
    void import("./toolbar/layoutScope").then(module => {
      if (!active) return;
      const refresh = () => setLayoutSource({ resolve: module.resolveWorkspaceLayout });
      refresh();
      dispose = module.subscribeLocalLayout(refresh);
    });
    return () => { active = false; dispose?.(); };
  }, []);
  const layout = useMemo(() => layoutSource?.resolve(settings ?? {}, layoutAccountScope), [layoutSource, settings, layoutAccountScope]);
  const updateWorkspaceLayoutLazy = (patch: import("./toolbar/layoutScope").WorkspaceLayout) => {
    void import("./toolbar/layoutScope").then((m) => m.updateWorkspaceLayout(patch, { accountScope: layoutAccountScope, saveSettings }));
  };
  const isRightTaskPane = (layout ?? settings)?.taskPaneSide === "right";
  const hiddenControls = layout?.timelineLayout?.hiddenControls;
  const effectiveTaskPaneSide = isRightTaskPane ? "right" : "left";
  const { collapsed: collapsedCandidateProjects, setCollapsed: setCollapsedCandidateProjects, setManualFold: setManualCandidateFold }
    = useProjectFoldPreferences(localStorage, "navopath-candidate-project-folds");
  const [savedSidebarWidth, setSavedSidebarWidth] = useState(loadCandidatePanelWidth);
  const [overlaySidebarWidth, setOverlaySidebarWidth] = useState<number | null>(null);
  const [resizingCandidatePanel, setResizingCandidatePanel] = useState(false);
  const [simpleView, setSimpleView] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [subtaskAiBusyId, setSubtaskAiBusyId] = useState("");
  const [subtaskAiRevealIds, setSubtaskAiRevealIds] = useState<string[]>([]);
  const subtaskAiRevealTimeoutRef = useRef<number | null>(null);
  const { collapsed: collapsedBranches, setCollapsed:setCollapsedBranches, setManualFold: setManualBranchFold, reveal: revealPlanningBranch }
    = useProjectFoldPreferences(localStorage, "navopath-tree-project-folds", productPresentation && productDemo?.feature === "planning" ? ["life"] : undefined);

  const [timerTaskId, setTimerTaskId] = useState<string | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerElapsed, setTimerElapsed] = useState(0);
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  const focusOverlayMode = workspacePanel?.kind === "timer" ? workspacePanel.id : undefined;
  const setFocusOverlayMode = (mode: string | null) => setWorkspacePanel((current) =>
    mode ? { kind: "timer", id: mode, owner: current?.kind === "timer" ? current.owner : undefined } : current?.kind === "timer" ? null : current);
  const [focusTaskChoice, setFocusTaskChoice] = useState<string>();
  const timerIntervalRef = useRef<number | null>(null);
  const timerTaskRef = useRef<string | null>(null);
  const timerRecordRef = useRef<string|undefined>(undefined);
  const timerElapsedRef = useRef(0);
  const timerElapsedBaseRef = useRef(0);
  const timerStartedAtRef = useRef<number | null>(null);
  const timerLastActivityAtRef = useRef<number | null>(null);
  const widgetManagesTaskTimerRef = useRef(false);
  const timerOwnerRef = useRef<TimerOwner | null>(null);
  const [ownsTimerClock, setOwnsTimerClock] = useState(false);
  const mirroredTimerRef = useRef<WidgetSnapshot | null>(null);
  timerElapsedRef.current = timerElapsed;

  useEffect(() => () => {
    layerExitHandlesRef.current.forEach((handle) => handle?.cancel());
    completionHandlesRef.current.forEach((handle) => handle?.cancel());
    layerExitHandlesRef.current.clear();
    completionHandlesRef.current.clear();
    if (subtaskAiRevealTimeoutRef.current !== null) window.clearTimeout(subtaskAiRevealTimeoutRef.current);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("navopath-active-timer");
      if (saved) {
        const restored = normalizeStoredTaskTimer(JSON.parse(saved) as unknown);
        if (restored) {
          setTimerTaskId(restored.taskId);
          setTimerElapsed(restored.elapsedSeconds);
          timerElapsedBaseRef.current = restored.elapsedSeconds;
          setTimerRunning(false);
          timerTaskRef.current = restored.taskId;
          timerRecordRef.current = restored.recordId;
        }
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!timerOwnerRef.current?.isOwner()) return;
    if (timerTaskId) {
      timerTaskRef.current = timerTaskId;
      try { localStorage.setItem("navopath-active-timer", JSON.stringify({ taskId: timerTaskId, recordId: timerRecordRef.current, elapsed: timerElapsed, running: timerRunning })); } catch { /* ignore */ }
    } else {
      timerTaskRef.current = null;
      timerRecordRef.current=undefined;
      try { localStorage.removeItem("navopath-active-timer"); } catch { /* ignore */ }
    }
  }, [timerTaskId, timerElapsed, timerRunning]);

  function logTimerTransition(transition:TimerTransition,taskId:string|undefined|null,at:number,elapsed:number) {
    if(productDemo||!dataRef.current)return;
    const task=dataRef.current.tasks.find(t=>t.id===taskId);
    const recordId=task?.timelineRecords?.find(r=>r.id===timerRecordRef.current)?.id;
    if (!metricsPluginActive(extensionService.getSnapshot())) return;
    recordTimerTransition(authStateRef.current?.user?.id || "preview",taskId||undefined,transition,new Date(at).toISOString(),elapsed,task?.projectId,recordId,widgetTimerRuntimeRef.current.mode);
  }
  const startTimer = useCallback((taskId: string,recordId?:string|null) => {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction({ type: "timerStart", taskId, recordId: recordId ?? undefined }); return; }
    const same=timerTaskRef.current===taskId;
    const baseElapsed = same ? timerElapsedRef.current : 0;
    if(!same||baseElapsed===0)timerRecordRef.current=recordId||undefined;
    else if(recordId&&timerRecordRef.current!==recordId)timerRecordRef.current=undefined;
    const now = Date.now();
    if(timerTaskRef.current!==taskId || timerStartedAtRef.current===null)logTimerTransition(baseElapsed>0?"resume":"start",taskId,now,baseElapsed);
    timerElapsedRef.current = baseElapsed;
    timerElapsedBaseRef.current = baseElapsed;
    timerStartedAtRef.current = now;
    timerLastActivityAtRef.current = now;
    timerTaskRef.current = taskId;
    setTimerElapsed(baseElapsed);
    setTimerTaskId(taskId);
    setTimerRunning(true);
    setTimerStartedAt(now);
  }, []);

  const pauseTimerAt = useCallback((now: number, reason: "pause" | "idle-pause" = "pause") => {
    if (timerStartedAtRef.current !== null) {
      const elapsed = advanceTaskElapsedSeconds(timerElapsedBaseRef.current, timerStartedAtRef.current, now);
      timerElapsedRef.current = elapsed;
      timerElapsedBaseRef.current = elapsed;
      setTimerElapsed(elapsed);
      logTimerTransition(reason,timerTaskRef.current,now,elapsed);
    }
    timerStartedAtRef.current = null;
    timerLastActivityAtRef.current = null;
    setTimerRunning(false);
    setTimerStartedAt(null);
  }, []);

  const pauseTimer = useCallback(() => {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction({ type: "timerPause" }); return; }
    pauseTimerAt(Date.now());
  }, [pauseTimerAt]);

  useEffect(() => {
    if (!ownsTimerClock || !timerRunning || timerStartedAt === null) {
      if (timerIntervalRef.current) { window.clearInterval(timerIntervalRef.current); timerIntervalRef.current = null; }
      return;
    }
    const markTimerActivity = () => { timerLastActivityAtRef.current = Date.now(); };
    markTimerActivity();
    window.addEventListener("pointerdown", markTimerActivity, { passive: true });
    window.addEventListener("keydown", markTimerActivity);
    window.addEventListener("touchstart", markTimerActivity, { passive: true });
    window.addEventListener("scroll", markTimerActivity, { passive: true });
    timerIntervalRef.current = window.setInterval(() => {
      if (widgetManagesTaskTimerRef.current) return;
      const now = Date.now();
      const thresholdMinutes = Math.max(0, Number(settings?.idleThresholdMinutes ?? 5));
      const lastActivityAt = timerLastActivityAtRef.current ?? now;
      if (thresholdMinutes > 0 && now - lastActivityAt >= thresholdMinutes * 60_000) {
        pauseTimerAt(now,"idle-pause");
        showToast(lang === "zh" ? `已因 ${thresholdMinutes} 分钟无操作自动暂停计时` : `Timer paused after ${thresholdMinutes} minutes of inactivity`);
        return;
      }
      setTimerElapsed(advanceTaskElapsedSeconds(timerElapsedBaseRef.current, timerStartedAt, now));
    }, 1000);
    return () => {
      window.removeEventListener("pointerdown", markTimerActivity);
      window.removeEventListener("keydown", markTimerActivity);
      window.removeEventListener("touchstart", markTimerActivity);
      window.removeEventListener("scroll", markTimerActivity);
      if (timerIntervalRef.current) { window.clearInterval(timerIntervalRef.current); timerIntervalRef.current = null; }
    };
  }, [lang, pauseTimerAt, settings?.idleThresholdMinutes, timerRunning, timerStartedAt, ownsTimerClock]);

  const resumeTimer = useCallback(() => {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction({ type: "timerResume" }); return; }
    const now = Date.now();
    if(timerStartedAtRef.current===null&&timerTaskRef.current)logTimerTransition("resume",timerTaskRef.current,now,timerElapsedRef.current);
    timerElapsedBaseRef.current = timerElapsedRef.current;
    timerStartedAtRef.current = now;
    timerLastActivityAtRef.current = now;
    setTimerRunning(true);
    setTimerStartedAt(now);
  }, []);

  const discardTimer = useCallback(() => {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction({ type: "discardTimer" }); return; }
    const now=Date.now();
    if(timerTaskRef.current)logTimerTransition("discard",timerTaskRef.current,now,timerStartedAtRef.current===null?timerElapsedRef.current:advanceTaskElapsedSeconds(timerElapsedBaseRef.current,timerStartedAtRef.current,now));
    timerTaskRef.current = null;
    timerRecordRef.current=undefined;
    timerElapsedRef.current = 0; timerElapsedBaseRef.current = 0; timerStartedAtRef.current = null;
    setTimerTaskId(null); setTimerRunning(false); setTimerElapsed(0); setTimerStartedAt(null);
  }, []);

  const formatTimerDisplay = useCallback((seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }, []);

  const [timerModeRevision, setTimerModeRevision] = useState(getTimerModeRevision);
  const [timerExtensionsReady, setTimerExtensionsReady] = useState(false);
  useEffect(() => {
    const unsubscribe = subscribeTimerModes(() => setTimerModeRevision(getTimerModeRevision()));
    const ready = () => setTimerExtensionsReady(true);
    window.addEventListener("navopath:extensions-ready", ready);
    return () => { unsubscribe(); window.removeEventListener("navopath:extensions-ready", ready); };
  }, []);
  const widgetTimerPreferences = useMemo(
    () => normalizeWidgetTimerPreferences(settings?.widgetTimerPreferences),
    [settings?.widgetTimerPreferences, timerModeRevision],
  );
  const [widgetTimerRuntime, setWidgetTimerRuntime] = useState<WidgetTimerRuntime>(loadWidgetTimerRuntime);
  const widgetTimerRuntimeRef = useRef(widgetTimerRuntime);
  widgetTimerRuntimeRef.current = widgetTimerRuntime;
  const focusSessionTaskId = resolvePomodoroSessionTaskId(widgetTimerRuntime, timerTaskId);
  useEffect(() => {
    if (focusSessionTaskId !== undefined) setFocusTaskChoice(undefined);
  }, [focusSessionTaskId]);
  const widgetTimerAdvancedAtRef = useRef<number>((() => {
    try {
      const stored = Number(localStorage.getItem(WIDGET_TIMER_ADVANCED_AT_KEY));
      return Number.isFinite(stored) && stored >= 0 ? stored : Date.now();
    } catch { return Date.now(); }
  })());
  const widgetTimerRemainderMsRef = useRef<number>((() => {
    try {
      const stored = Number(localStorage.getItem(WIDGET_TIMER_REMAINDER_KEY));
      return Number.isFinite(stored) && stored >= 0 && stored < 1_000 ? stored : 0;
    } catch { return 0; }
  })());
  const [widgetPopoverOpen] = useState(false);

  useEffect(() => {
    if (!settings || !timerExtensionsReady) return;
    const now = Date.now();
    const normalized = normalizeWidgetTimerRuntime(widgetTimerRuntime, widgetTimerPreferences, now);
    if (JSON.stringify(normalized) !== JSON.stringify(widgetTimerRuntime)) {
      widgetTimerRuntimeRef.current = normalized;
      setWidgetTimerRuntime(normalized);
    }
  }, [settings, widgetTimerPreferences, widgetTimerRuntime, timerExtensionsReady]);

  useEffect(() => {
    if (!timerOwnerRef.current?.isOwner()) return;
    try {
      localStorage.setItem(WIDGET_TIMER_RUNTIME_KEY, JSON.stringify(widgetTimerRuntime));
      localStorage.setItem(WIDGET_TIMER_ADVANCED_AT_KEY, String(widgetTimerAdvancedAtRef.current));
      localStorage.setItem(WIDGET_TIMER_REMAINDER_KEY, String(widgetTimerRemainderMsRef.current));
    } catch { /* Ignore unavailable storage. */ }
  }, [widgetTimerRuntime]);

  const advanceWidgetTimerNow = useCallback((now = Date.now()) => {
    if (!timerOwnerRef.current?.isOwner()) return;
    const current = widgetTimerRuntimeRef.current;
    const from = Math.min(now, Math.max(current.phaseStartedAt, widgetTimerAdvancedAtRef.current));
    const work = accumulateWidgetWorkTime(
      current,
      widgetTimerPreferences,
      from,
      now,
      widgetTimerRemainderMsRef.current,
    );
    widgetTimerRemainderMsRef.current = work.remainderMs;
    const tick = advanceWidgetTimer(current, widgetTimerPreferences, now);
    widgetTimerAdvancedAtRef.current = now;
    widgetTimerRuntimeRef.current = tick.runtime;
    setWidgetTimerRuntime(tick.runtime);
    if (current.mode !== "stopwatch" && !current.unlinked && timerTaskRef.current) {
      if (work.wholeSeconds > 0) {
        const elapsed = timerElapsedRef.current + work.wholeSeconds;
        timerElapsedRef.current = elapsed;
        timerElapsedBaseRef.current = elapsed;
        setTimerElapsed(elapsed);
      }
      widgetManagesTaskTimerRef.current = true;
      timerStartedAtRef.current = tick.runtime.running && tick.countsAsWork ? now : null;
      setTimerStartedAt(tick.runtime.running && tick.countsAsWork ? now : null);
      setTimerRunning(tick.runtime.running && tick.countsAsWork);
    }
    for (const transition of tick.transitions) {
      const descriptor = getWidgetTimerNotificationDescriptor(transition, lang);
      if (!descriptor) continue;
      void loadProactiveAssistant().then((pa) => pa.showWorkspaceSystemNotification(descriptor)).catch(() => undefined);
    }
  }, [lang, widgetTimerPreferences]);

  useEffect(() => {
    if (!timerExtensionsReady || !widgetTimerRuntime.running) return;
    advanceWidgetTimerNow();
    const interval = window.setInterval(advanceWidgetTimerNow, 1_000);
    return () => window.clearInterval(interval);
  }, [advanceWidgetTimerNow, widgetTimerRuntime.running, timerExtensionsReady]);


  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia(COMPACT_LAYOUT_MEDIA_QUERY);
    const portrait = window.matchMedia("(orientation: portrait)");
    const fullOverlay = window.matchMedia(OVERLAY_FILLS_WORKSPACE);
    const foldCandidates = window.matchMedia(OVERLAY_FOLDS_CANDIDATES);
    const sync = () => {
      setCompactLayout(media.matches);
      setOverlayFillsWorkspace(fullOverlay.matches);
      setOverlayFoldsCandidates(foldCandidates.matches);
      setPortraitLayout(portrait.matches);
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  useEffect(() => {
    if (!isOverlayPanelOpen) setOverlaySidebarWidth(null);
  }, [isOverlayPanelOpen]);

  useEffect(() => {
    if (quickAddOpen && !compactLayout) compactQuickInputRef.current?.focus();
  }, [quickAddOpen]);

  useEffect(() => {
    if (compactLayout && !quickAddPresence.present) setQuickTitle("");
  }, [compactLayout, quickAddPresence.present]);

  useEffect(() => {
    if (!quickAddOpen) return;
    const closeCompactLayer = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.target instanceof Element && event.target.closest(".df-dialog")) return;
      void closeMobileQuickAdd();
    };
    document.addEventListener("keydown", closeCompactLayer);
    return () => document.removeEventListener("keydown", closeCompactLayer);
  }, [quickAddOpen, quickTitle, mobileQuickAddKind]);

  const extensionSnapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const previewHabitRules = extensionSnapshot.runtimeV2Preview && !extensionSnapshot.safeMode && extensionSnapshot.preferences.installed["official:habits"]?.enabled
    ? extensionSnapshot.habitRecurrence : undefined;
  const habitsEnabled = productDemo ? settings?.featureHabitsEnabled !== false : !!previewHabitRules || nativeFeatureActive(extensionSnapshot, "habits");
  const recurrence = (!productDemo && previewHabitRules) || habitRules;
  const readingEnabled = !productDemo && nativeFeatureActive(extensionSnapshot, "reading");
  const readingAccount = authState?.user?.id || "preview";
  const [readingSnapshot, setReadingSnapshot] = useState<ReadingRuntimeSnapshot | null>(null);
  const reading = readingEnabled && readingSnapshot?.account === readingAccount ? readingSnapshot : { library: null, error: "", busy: true, mutate: async () => { throw new Error("Reading unavailable"); } };
  const engagementEnabled = resolveEngagementPreference(settings);
  const aiEnabled = productDemo ? !settings?.hideAi : nativeFeatureActive(extensionSnapshot, "navo-ai");
  const showAiLauncher = !settings?.hideAi && (aiEnabled || aiLauncherPending(extensionSnapshot, extensionService.isReady(), settings?.extensions));
  const widgetEnabled = nativeFeatureActive(extensionSnapshot, "desktop-widget");
  const countdownEnabled = Boolean(getTimerMode("countdown"));
  const metricsEnabled = metricsPluginActive(extensionSnapshot);
  useEffect(() => {
    if (extensionService.isReady() && !productDemo && focusOverlayMode !== "stopwatch" && focusOverlayMode &&
      !getFocusTimerPreset(focusOverlayMode) && !getTimerMode(focusOverlayMode)) {
      setFocusOverlayMode(workspacePanel?.owner === "official:" + focusOverlayMode ? null : "stopwatch");
    }
    if (countdownEnabled || !timerExtensionsReady || !ownsTimerClock || !extensionService.isReady()) return;
    if (widgetTimerRuntimeRef.current.mode === "countdown" || settingsRef.current?.widgetTimerPreferences?.mode === "countdown") {
      // Switch to the core clock after settling accepted elapsed time; keep the task and history.
      widgetActionHandlerRef.current({ type: "setTimerMode", mode: "stopwatch" });
    }
  }, [countdownEnabled, timerModeRevision, focusOverlayMode, workspacePanel?.owner, timerExtensionsReady, ownsTimerClock, settings?.extensions]);
  const isAiActive = () => Boolean(productDemo) || nativeFeatureActive(extensionService.getSnapshot(), "navo-ai");
  useEffect(() => {
    if (!aiEnabled && !productDemo && extensionService.isReady()) {
      aiAbortRef.current?.abort();
      if (aiOpen) setAiOpen(false);
      setProactiveNotifications([]);
      setUnfinishedNotification(null);
    }
  }, [aiEnabled, aiOpen, timerExtensionsReady]);
  useEffect(() => {
    if (!habitsEnabled && habitPanel && extensionService.isReady()) {
      setHabitPanel(null);
      setEditingHabitId(null);
    }
  }, [habitsEnabled, habitPanel, timerExtensionsReady]);
  const lastUserSummarySigRef = useRef("");
  useEffect(() => {
    if (productDemo || !data || settings?.aiAdaptivePersonalization === false) return;
    const installedKey = Object.entries(extensionSnapshot.preferences.installed || {})
      .filter(([, value]) => value?.enabled)
      .map(([key]) => key)
      .sort()
      .join(",");
    const sig = [
      lang,
      tasks.length,
      projects.length,
      (data.habits || []).length,
      (data.notes || []).length,
      (data.aiMemories || []).length,
      (data.aiConversations || []).length,
      (data.events || []).filter((event) => event.fixedCourse).length,
      tasks.slice(-5).map((task) => `${task.id}:${task.title}:${task.fixedCourse ? 1 : 0}`).join("|"),
      installedKey,
    ].join("::");
    if (sig === lastUserSummarySigRef.current) return;
    lastUserSummarySigRef.current = sig;
    let cancelled = false;
    const run = async () => {
      const { summarizeUserHabits } = await import("./aiAdaptiveSuggestions");
      if (cancelled) return;
      const latest = dataRef.current;
      if (!latest || settingsRef.current?.aiAdaptivePersonalization === false) return;
      const nextSummary = summarizeUserHabits(latest, extensionService.getSnapshot().preferences.installed, lang);
      if (latest.aiProfile?.userSummary?.persona === nextSummary.persona
        && latest.aiProfile?.userSummary?.summaryText === nextSummary.summaryText
        && latest.aiProfile?.userSummary?.recommendedPluginId === nextSummary.recommendedPluginId) return;
      if (aiMessagesRef.current.some((message) => message.agent?.decisionState === "pending" && message.agent.pending.length > 0)) return;
      const baseProfile = latest.aiProfile || buildAiProfile(latest);
      void persistData({ ...latest, aiProfile: { ...baseProfile, userSummary: nextSummary } });
    };
    const idleWindow = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof idleWindow.requestIdleCallback === "function") {
      const idleId = idleWindow.requestIdleCallback(() => { void run(); }, { timeout: 2500 });
      return () => { cancelled = true; idleWindow.cancelIdleCallback?.(idleId); };
    }
    const timerId = window.setTimeout(() => { void run(); }, 1200);
    return () => { cancelled = true; window.clearTimeout(timerId); };
  }, [data, settings?.aiAdaptivePersonalization, extensionSnapshot.preferences.installed, lang]);

  const dialog = useInAppDialog(lang);
  useEffect(() => productPresentation ? undefined : installWorkspaceWheelRouting(document), []);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const timelineCanvasRef = useRef<HTMLDivElement | null>(null);
  const timelineMutationScrollRef = useRef<{ top: number; left: number } | null>(null);
  const lastTimelineScrollRef = useRef<{ top: number; left: number; context?: string }>({ top: 0, left: 0 });
  const timelineViewportContext = `${selectedDate}:${timelineView}:${settings?.continuousCrossDayScroll !== false}:${settings?.dayStartTime}:${timelineZoom}`;
  const attachTimelineScroll = useCallback((element: HTMLDivElement | null) => {
    const previous = timelineRef.current;
    if (previous) {
      lastTimelineScrollRef.current = { top: previous.scrollTop, left: previous.scrollLeft, context: timelineViewportContext };
    }
    timelineRef.current = element;
  }, [timelineViewportContext]);
  useLayoutEffect(() => {
    const viewport = lastTimelineScrollRef.current;
    const element = timelineRef.current;
    if (!element || viewport.context !== timelineViewportContext || pendingTimelineFocus) return;
    delete viewport.context;
    element.scrollTop = viewport.top;
    element.scrollLeft = viewport.left;
  }, [timelineViewportContext, pendingTimelineFocus, workspaceSuspended]);
  const previousTimelineDataRef = useRef(data);
  const [nowInTimelineViewport, setNowInTimelineViewport] = useState(true);
  const [nowLineReturnPulse, setNowLineReturnPulse] = useState(false);
  const nowLineReturnPulseTimerRef = useRef<number | null>(null);
  const nowReturnNavigationRef = useRef(false);
  const nowReturnOriginRef = useRef<ReturnType<typeof currentTimelineViewportFocus> | null>(null);
  const nowReturnSettleTimerRef = useRef<number | null>(null);
  const nowReturnScrollEndCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    if (nowLineReturnPulseTimerRef.current !== null) window.clearTimeout(nowLineReturnPulseTimerRef.current);
    if (nowReturnSettleTimerRef.current !== null) window.clearTimeout(nowReturnSettleTimerRef.current);
    nowReturnScrollEndCleanupRef.current?.();
  }, []);
  useEffect(() => {
    const element = timelineRef.current;
    if (!element) return;
    const rememberTimelineScroll = () => {
      lastTimelineScrollRef.current = { top: element.scrollTop, left: element.scrollLeft };
    };
    rememberTimelineScroll();
    element.addEventListener("scroll", rememberTimelineScroll, { passive: true });
    return () => element.removeEventListener("scroll", rememberTimelineScroll);
  }, [data, timelineView]);
  useLayoutEffect(() => {
    const previousData = previousTimelineDataRef.current;
    previousTimelineDataRef.current = data;
    if (!previousData || !data || previousData === data || timelineView === "month" || pendingTimelineFocus || continuousPrependLockRef.current) return;
    const element = timelineRef.current;
    if (!element) return;
    const scroll = lastTimelineScrollRef.current;
    element.scrollTop = scroll.top;
    element.scrollLeft = scroll.left;
  }, [data, timelineView, pendingTimelineFocus]);
  const preserveTimelineViewportOnNextDataChange = useCallback(() => {
    const element = timelineRef.current;
    if (!element) return;
    const scroll = { top: element.scrollTop, left: element.scrollLeft };
    timelineMutationScrollRef.current = scroll;
    lastTimelineScrollRef.current = scroll;
  }, []);
  useLayoutEffect(() => {
    const anchor = timelineMutationScrollRef.current;
    const element = timelineRef.current;
    if (!anchor) return;
    if (!element || timelineView === "month") {
      timelineMutationScrollRef.current = null;
      return;
    }
    continuousPrependLockRef.current = true;
    element.scrollTop = anchor.top;
    element.scrollLeft = anchor.left;
    const frame = window.requestAnimationFrame(() => {
      element.scrollTop = anchor.top;
      element.scrollLeft = anchor.left;
      if (timelineMutationScrollRef.current === anchor) timelineMutationScrollRef.current = null;
      continuousPrependLockRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [data, timelineView]);
  const suppressBlockClickRef = useRef(false);
  const suppressBlockClickTimerRef = useRef<number | null>(null);
  const suppressClickAfterDrag = useCallback(() => {
    suppressBlockClickRef.current = true;
    if (suppressBlockClickTimerRef.current !== null) {
      window.clearTimeout(suppressBlockClickTimerRef.current);
    }
    suppressBlockClickTimerRef.current = window.setTimeout(() => {
      suppressBlockClickRef.current = false;
      suppressBlockClickTimerRef.current = null;
    }, SUPPRESS_CLICK_AFTER_DRAG_MS);
  }, []);
  useEffect(() => {
    const scrollElement = timelineRef.current;
    if (!allDayDragDate || !scrollElement) return;
    const lockedScrollTop = scrollElement.scrollTop;
    const keepTimelineStill = () => {
      if (scrollElement.scrollTop !== lockedScrollTop) scrollElement.scrollTop = lockedScrollTop;
    };
    scrollElement.addEventListener("scroll", keepTimelineStill, { passive: true });
    return () => scrollElement.removeEventListener("scroll", keepTimelineStill);
  }, [allDayDragDate, timelineView]);
  const dragTargetDateRef = useRef<string>("");
  const timelineInitialFocusCompleteRef = useRef(false);
  const dataRef = useRef<PlannerData | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const authStateRef = useRef<AuthState | null>(authState);
  authStateRef.current = authState;
  const loadedWorkspaceKeyRef = useRef("");
  const workspaceLoadVersionRef = useRef(0);
  const localFallbackAppliedRef = useRef(false);
  const pendingDataSaveRef = useRef<QueuedDataSave | null>(null);
  const dataSaveTimerRef = useRef<number | null>(null);
  const dataSaveRetryTimerRef = useRef<number | null>(null);
  const dataSaveInFlightRef = useRef(false);
  const dataSaveWaitersRef = useRef<Array<() => void>>([]);
  const dataSaveVersionRef = useRef(0);
  const dataSaveRetryCountRef = useRef(0);
  const dataSaveNoticeShownRef = useRef(false);
  const pendingSettingsSaveRef = useRef<QueuedSettingsSave | null>(null);
  const settingsSaveTimerRef = useRef<number | null>(null);
  const settingsSaveRetryTimerRef = useRef<number | null>(null);
  const settingsSaveInFlightRef = useRef(false);
  const settingsSaveWaitersRef = useRef<Array<() => void>>([]);
  const settingsSaveVersionRef = useRef(0);
  const settingsSaveRetryCountRef = useRef(0);
  const settingsSaveNoticeShownRef = useRef(false);
  const queuedRemoteRefreshRef = useRef(false);
  const remoteRevisionRef = useRef(0);
  const pendingSetup = useRef<import("./components/WorkspaceSetup").WorkspaceSetupCompletion | null>(null);
  const cloudBaselineReadyRef = useRef(false);
  const remoteRevisionPollInFlightRef = useRef(false);
  const syncSchedulerRef = useRef<SyncScheduler | null>(null);
  const replayingBackupData = useRef(new WeakSet<PlannerData>());
  const replayingBackupSettings = useRef(new WeakSet<SettingsPatch>());
  const localBackupQueue = useMemo(() => import("./localAutoBackup").then(({ createWorkspaceBackupQueue }) => createWorkspaceBackupQueue()), []);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const extensionHostRef = useRef<ExtensionHost | null>(null);
  const activeExtensionPanel = activeExtensionPanelId === coreHistoryView.id ? coreHistoryView : extensionSnapshot.views.find((view) => view.id === activeExtensionPanelId && !view.planningView);
  function openTaskHistory() {
    rememberLayerTrigger("utility");
    showWorkspacePanel({ kind: "extension", id: coreHistoryView.id }, true);
  }
  const templateEditorView = scheduleTemplateOpen
    ? extensionSnapshot.views.find(view => view.id === workspacePanel.id && view.timelinePresets)
    : undefined;
  function openExtensionPage(page: ExtensionContribution) {
    rememberLayerTrigger("utility");
    if (page.nativeMode === "metrics") { openMetrics(); return; }
    if (page.timerMode) { openTimerMode(page.timerMode, page.owner); return; }
    if (page.timelinePresets) {
      showWorkspacePanel({ kind: "templates", owner: page.owner, id: page.id }, true);
      return;
    }
    showWorkspacePanel({ kind: "extension", id: page.id, owner: page.owner }, true);
  }
  const shelfViews = useMemo(() => productDemo?.feature === "planning" ? [demoTreeView] : [coreTreeView, ...extensionSnapshot.views.filter((view) =>
    view.planningView && view.nativeMode !== "tree" && view.nativeMode !== "metrics" && view.nativeMode !== "activity-history"
  )].sort((first, second) => {
    const order = Object.keys(candidateViewNames);
    const rank = (view: ExtensionContribution) => view.nativeMode ? order.indexOf(view.nativeMode) : order.length;
    return rank(first) - rank(second);
  }), [extensionSnapshot.views]);
  const shelfView = shelfViews.find((view) => view.id === shelfViewId);
  const shelfTreeOpen = shelfView?.nativeMode === "tree";
  const candidateFeedback = mobileExecution && toast?.candidateFeedback;
  const dockFeedback = mobileExecution && candidateDrawerOpen && !shelfView && Boolean(candidateFeedback || toast?.action);
  useLayoutEffect(() => {
    if (!dockFeedback || !candidateListAtEnd.current) return;
    const list = candidatePanelRef.current?.querySelector(".df-candidate-list");
    if (list) list.scrollTop = list.scrollHeight;
  }, [dockFeedback]);
  const treeView = shelfViews.find((view) => view.nativeMode === "tree");
  const metricsAvailable = extensionSnapshot.views.some((view) => view.nativeMode === "metrics");
  useEffect(() => {
    if (shelfViewId && !shelfView) setShelfViewId(productDemo?.feature === "planning" ? demoTreeView.id : coreTreeView.id);
  }, [shelfViewId, shelfView]);
  const oldestTaskOperationAt = taskOperations.at(-1)?.at;
  useEffect(() => {
    if (productDemo || !oldestTaskOperationAt) return;
    const workspaceKey = loadedWorkspaceKeyRef.current;
    const delay = Date.parse(oldestTaskOperationAt) + TASK_OPERATION_RETENTION_MS - workspaceNow().getTime();
    const timer = window.setTimeout(() => changeTaskOperations(workspaceKey, (entries) => entries), Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [oldestTaskOperationAt, productDemo]);
  useEffect(() => {
    if (activeExtensionPanelId && !activeExtensionPanel) setWorkspacePanelOpen("extension", false);
  }, [activeExtensionPanelId, activeExtensionPanel]);
  useEffect(() => {
    if (scheduleTemplateOpen && !templateEditorView) setScheduleTemplateOpen(false);
  }, [scheduleTemplateOpen, templateEditorView]);
  const activePlugin = workspacePanel?.owner ? extensionSnapshot.preferences.installed[workspacePanel.owner] : undefined;
  useEffect(() => {
    if (workspacePanel?.owner && !activePlugin?.enabled) {
      setWorkspacePanel((current) => current === workspacePanel ? null : current);
    }
  }, [workspacePanel, activePlugin]);
  useEffect(() => {
    if (utilityPanel === "metrics" && !metricsAvailable) closeUtilityPanel();
  }, [utilityPanel, metricsAvailable]);
  const colsContainerRef = useRef<HTMLDivElement | null>(null);
  const timeGridRef = useRef<HTMLDivElement | null>(null);
  const [multiColWidth, setMultiColWidth] = useState(0);
  const [dailyCanvasWidth, setDailyCanvasWidth] = useState(0);
  timelineZoomRef.current = timelineZoom;

  const refreshExternalCalendarLayer = useCallback(async (refreshMode: "none" | "due" | "force" = "none") => {
    const api = window.plannerApi;
    const listExternalCalendars = api.listExternalCalendars;
    if (!authStateRef.current?.user || !listExternalCalendars) {
      if (!authStateRef.current?.user) {
        setExternalCalendarSources([]);
        setExternalCalendarOccurrences([]);
      }
      return;
    }
    if (externalCalendarSyncRef.current) {
      await externalCalendarSyncRef.current;
      if (refreshMode !== "force") return;
    }
    const sync = (async () => {
    try {
      let layer = await listExternalCalendars({ from: addDays(todayIso(), -30), to: addDays(todayIso(), 365) });
      if (refreshMode !== "none" && api.refreshExternalCalendar) {
        const now = Date.now();
        const due = layer.sources.filter((source) => source.enabled && (refreshMode === "force" || !source.nextSyncAt || Date.parse(source.nextSyncAt) <= now));
        if (due.length) {
          await Promise.allSettled(due.map((source) => api.refreshExternalCalendar!(source.id, refreshMode === "force")));
          layer = await listExternalCalendars({ from: addDays(todayIso(), -30), to: addDays(todayIso(), 365) });
        }
      }
      setExternalCalendarSources(layer.sources);
      setExternalCalendarOccurrences(layer.occurrences);
    } catch (error) {
      console.warn("External calendar refresh failed", error);
    }
    })();
    externalCalendarSyncRef.current = sync;
    try { await sync; }
    finally { if (externalCalendarSyncRef.current === sync) externalCalendarSyncRef.current = null; }
  }, []);

  useEffect(() => {
    if (!authState?.user) {
      setExternalCalendarSources([]);
      setExternalCalendarOccurrences([]);
      return;
    }
    void refreshExternalCalendarLayer("force");
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshExternalCalendarLayer("due");
    }, 15 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshExternalCalendarLayer("due");
    };
    const onCalendarChanged = () => void refreshExternalCalendarLayer("none");
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("navopath:external-calendar-changed", onCalendarChanged);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("navopath:external-calendar-changed", onCalendarChanged);
    };
  }, [authState?.user?.id, refreshExternalCalendarLayer]);

  useLayoutEffect(() => {
    const pinch = timelinePinchRef.current;
    const scrollElement = timelineRef.current;
    if (!pinch || !scrollElement || !timelinePinchActiveRef.current) return;
    scrollElement.scrollTop = anchoredTimelineScrollTop(pinch.anchorBaseY, timelineZoom, pinch.anchorViewportY);
  }, [timelineZoom]);

  useEffect(() => {
    const scrollElement = timelineRef.current;
    if (productPresentation || !scrollElement || !compactLayout || timelineView === "month") return;

    const verticalDistance = (touches: TouchList) => Math.abs(touches[0].clientY - touches[1].clientY);
    const verticalCentre = (touches: TouchList) => (touches[0].clientY + touches[1].clientY) / 2;
    const beginPinch = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const rect = scrollElement.getBoundingClientRect();
      const anchorViewportY = verticalCentre(event.touches) - rect.top;
      const startZoom = timelineZoomRef.current;
      timelinePinchActiveRef.current = true;
      scrollElement.classList.add("is-pinching");
      dragCreateSuppressClickRef.current = true;
      setDragCreate(null);
      timelinePinchRef.current = {
        distance: Math.max(1, verticalDistance(event.touches)),
        startZoom,
        anchorBaseY: (scrollElement.scrollTop + anchorViewportY) / startZoom,
        anchorViewportY,
      };
      event.preventDefault();
    };
    const movePinch = (event: TouchEvent) => {
      const pinch = timelinePinchRef.current;
      if (!pinch || event.touches.length !== 2) return;
      const nextZoom = timelineZoomFromPinch(pinch.startZoom, pinch.distance, verticalDistance(event.touches));
      timelinePinchPendingZoomRef.current = nextZoom;
      if (timelinePinchFrameRef.current === null) {
        timelinePinchFrameRef.current = window.requestAnimationFrame(() => {
          timelinePinchFrameRef.current = null;
          const pendingZoom = timelinePinchPendingZoomRef.current;
          if (pendingZoom === null) return;
          timelinePinchPendingZoomRef.current = null;
          if (Math.abs(pendingZoom - timelineZoomRef.current) < 0.002) return;
          timelineZoomRef.current = pendingZoom;
          setTimelineZoom(pendingZoom);
        });
      }
      event.preventDefault();
    };
    const endPinch = (event: TouchEvent) => {
      if (!timelinePinchRef.current || event.touches.length >= 2) return;
      const pendingZoom = timelinePinchPendingZoomRef.current;
      if (timelinePinchFrameRef.current !== null) {
        window.cancelAnimationFrame(timelinePinchFrameRef.current);
        timelinePinchFrameRef.current = null;
      }
      timelinePinchPendingZoomRef.current = null;
      if (pendingZoom !== null && Math.abs(pendingZoom - timelineZoomRef.current) >= 0.002) {
        timelineZoomRef.current = pendingZoom;
        setTimelineZoom(pendingZoom);
      }
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        timelinePinchRef.current = null;
        timelinePinchActiveRef.current = false;
        scrollElement.classList.remove("is-pinching");
        window.setTimeout(() => { dragCreateSuppressClickRef.current = false; }, 80);
      }));
    };

    scrollElement.addEventListener("touchstart", beginPinch, { passive: false });
    scrollElement.addEventListener("touchmove", movePinch, { passive: false });
    scrollElement.addEventListener("touchend", endPinch, { passive: true });
    scrollElement.addEventListener("touchcancel", endPinch, { passive: true });
    return () => {
      if (timelinePinchFrameRef.current !== null) window.cancelAnimationFrame(timelinePinchFrameRef.current);
      timelinePinchFrameRef.current = null;
      timelinePinchPendingZoomRef.current = null;
      timelinePinchRef.current = null;
      timelinePinchActiveRef.current = false;
      scrollElement.classList.remove("is-pinching");
      scrollElement.removeEventListener("touchstart", beginPinch);
      scrollElement.removeEventListener("touchmove", movePinch);
      scrollElement.removeEventListener("touchend", endPinch);
      scrollElement.removeEventListener("touchcancel", endPinch);
    };
  }, [compactLayout, timelineView, data, workspaceSuspended]);

  useEffect(() => {
    const container = timelineRef.current;
    if (!productPresentation || !container || !settings) return;
    // Fit the example day using the same geometry as native task dragging.
    const minutes = timeToMinutes(settings.dayEndTime || "18:00") - timeToMinutes(settings.dayStartTime || "08:00");
    const fit = () => {
      if (container.clientHeight > 0 && minutes > 0) setTimelineZoom(Math.min(1, (container.clientHeight - 24) / (minutes / SLOT_MINUTES * SLOT_HEIGHT)));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(container); fit();
    return () => observer.disconnect();
  }, [data, settings?.dayStartTime, settings?.dayEndTime]);

  // Keep column width updated for multi-day overlay positioning
  useEffect(() => {
    const el = timeGridRef.current;
    if (!el || (timelineView !== "3day" && timelineView !== "weekly")) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) {
        const visDays = getVisibleDays(timelineView, selectedDate);
        if (visDays.length > 0) {
          const cw = w / visDays.length;
          setMultiColWidth(cw);
        }
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [timelineView, selectedDate, workspaceSuspended]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    aiBusyRef.current = aiBusy;
    aiInputRef.current = aiInput;
  }, [aiBusy, aiInput]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!authState?.user || !window.plannerApi.subscribeToRemoteChanges) return;
    const userId = authState.user.id;
    const workspaceKey = `cloud:${workspaceScope(userId)}`;
    return window.plannerApi.subscribeToRemoteChanges((remote) => {
      const incomingRevision = Number(remote.revision || 0);
      const cached = readBootstrapCache(userId);
      const hasDirtyLocal = Boolean(cached?.dataDirty || cached?.settingsDirty);
      if (workspaceKey !== loadedWorkspaceKeyRef.current) return;
      if (cloudBaselineReadyRef.current && !hasDirtyLocal && !shouldApplyWorkspaceRevision(workspaceKey, loadedWorkspaceKeyRef.current, remoteRevisionRef.current, incomingRevision)) return;
      if (pendingDataSaveRef.current || pendingSettingsSaveRef.current || dataSaveInFlightRef.current || settingsSaveInFlightRef.current) {
        queuedRemoteRefreshRef.current = true;
        return;
      }
      const resolved = resolveBootstrap(cached, remote.data, remote.settings);
      if (!resolved.data || !resolved.settings) return;
      const migratedData = migrateLegacyHabitTracker(resolved.data, resolved.settings.pluginConfigs);
      remoteRevisionRef.current = Math.max(remoteRevisionRef.current, incomingRevision);
      if (cloudBaselineReadyRef.current && !hasDirtyLocal && !resolved.replayData && dataRef.current && !productDemo && metricsPluginActive(extensionService.getSnapshot())) recordLocalAnalyticsChange(userId,dataRef.current,migratedData,workspaceNow().toISOString(),"remote-observed",incomingRevision>0?`remote:${incomingRevision}`:undefined);
      cloudBaselineReadyRef.current = true;
      dataRef.current = migratedData;
      settingsRef.current = resolved.settings;
      setData(migratedData);
      setDataReloadEpoch((epoch) => epoch + 1);
      setSettings(resolved.settings);
      setLang(resolved.settings.language || lang);
      writeBootstrapCache(migratedData, resolved.settings, userId, {
        dataDirty: resolved.replayData,
        settingsDirty: resolved.replaySettings,
        remoteRevision: remote.revision,
      });
      if (resolved.replayData || migratedData !== resolved.data) {
        replayingBackupData.current.add(migratedData);
        void saveData(migratedData);
      }
      if (resolved.replaySettings) {
        replayingBackupSettings.current.add(resolved.settings);
        void saveSettings(resolved.settings);
      }
    });
  }, [authState?.user?.id, authState?.user && selectedSpace(authState.user.id)]);

  // Supabase Realtime uses a direct WebSocket that can be delayed or blocked on
  // some mobile networks. A tiny foreground-only revision check keeps devices
  // converged without repeatedly downloading the full workspace.
  useEffect(() => {
    if (!authState?.user || !window.plannerApi.getRemoteRevision) return;
    const userId = authState.user.id;
    let disposed = false;
    let lastCheckAt = 0;
    const reconcileIfNeeded = async (minGapMs = 0) => {
      const now = Date.now();
      if (disposed
        || document.visibilityState !== "visible"
        || (typeof navigator !== "undefined" && navigator.onLine === false)
        || remoteRevisionPollInFlightRef.current
        || (minGapMs > 0 && now - lastCheckAt < minGapMs)) return;
      lastCheckAt = now;
      remoteRevisionPollInFlightRef.current = true;
      try {
        const incomingRevision = Number(await window.plannerApi.getRemoteRevision?.() || 0);
        if (disposed || authStateRef.current?.user?.id !== userId) return;
        const cached = readBootstrapCache(authStateRef.current?.user?.id);
        if (shouldReconcileRemoteRevision(
          remoteRevisionRef.current,
          incomingRevision,
          Boolean(cached?.dataDirty || cached?.settingsDirty),
        )) {
          queuedRemoteRefreshRef.current = true;
          await refreshQueuedRemote();
        }
      } catch {
        // Realtime and the next foreground poll remain available after a transient failure.
      } finally {
        remoteRevisionPollInFlightRef.current = false;
      }
    };
    const onForeground = () => {
      if (document.visibilityState === "visible") void reconcileIfNeeded(10_000);
    };
    if (!cloudBaselineReadyRef.current) void reconcileIfNeeded();
    else lastCheckAt = Date.now();
    const interval = window.setInterval(() => void reconcileIfNeeded(), REMOTE_REVISION_POLL_MS);
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    window.addEventListener("pageshow", onForeground);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
      window.removeEventListener("pageshow", onForeground);
    };
  }, [authState?.user?.id, authState?.user && selectedSpace(authState.user.id)]);

  useEffect(() => {
    if (!data || aiMessages.length > 0) return;
    const conversations = data.aiConversations || [];
    const active = conversations.find((conversation) => conversation.id === (data.activeAiConversationId || activeAiConversationId)) || conversations[0];
    if (active) {
      setActiveAiConversationId(active.id);
      setAiMessages(chatToSessionMessages(active.messages || []));
    } else {
      const restored = chatToSessionMessages(data.chat || []);
      if (restored.length > 0) setAiMessages(restored);
    }
  }, [data?.generatedAt]);

  useEffect(() => {
    if (productDemo || !aiOpen || !freshAiConversationRef.current || !data) return;
    freshAiConversationRef.current = false;
    void startNewAiConversation();
  }, [aiOpen, data]);

  // Range views become the compact reading mode when the candidate shelf is
  // collapsed. Keep this derived here so every collapse/expand entry point is
  // consistent, including the week-view fullscreen control.
  useEffect(() => {
    const supportsCompactRange = timelineView === "3day" || timelineView === "weekly" || timelineView === "month";
    setSimpleView((candidatePanelCollapsed || fullscreen) && supportsCompactRange);
  }, [candidatePanelCollapsed, fullscreen, timelineView]);

  function resetWorkspaceUi() {
    stopAiRequest();
    resetAiAuditHistory();
    timerRecordRef.current=undefined;
    workspaceLoadVersionRef.current += 1;
    pendingDataSaveRef.current = null;
    pendingSettingsSaveRef.current = null;
    dataSaveVersionRef.current += 1;
    settingsSaveVersionRef.current += 1;
    setSaveFeedback(IDLE_SAVE_FEEDBACK);
    dataSaveRetryCountRef.current = 0;
    settingsSaveRetryCountRef.current = 0;
    dataSaveNoticeShownRef.current = false;
    settingsSaveNoticeShownRef.current = false;
    if (dataSaveTimerRef.current) window.clearTimeout(dataSaveTimerRef.current);
    if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
    if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
    if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
    dataSaveTimerRef.current = null;
    dataSaveRetryTimerRef.current = null;
    settingsSaveTimerRef.current = null;
    settingsSaveRetryTimerRef.current = null;
    queuedRemoteRefreshRef.current = false;
    remoteRevisionRef.current = 0;
    cloudBaselineReadyRef.current = false;
    void localBackupQueue.then((queue) => queue.clear()).catch(() => undefined);
    setShelfViewId(productDemo?.feature === "planning" ? demoTreeView.id : "");
    intentRedo.current = [];
    setIntent("all");
    setFilterId("");
    setEditor(undefined);
    setTaskOperations([]);
    taskOperationsRef.current = [];
    lastOperationAtRef.current = 0;
    dismissToast();
    planningSessionRef.current = null;
    setShelfMenuOpen(false);
    setShowScheduledCandidates(false);
    setCompactExecuteView("schedule");
    setQuickAddOpen(false);
    setSelectedDate(todayIso());
    setTimelineView("daily");
    setDrag(null);
    setResizePreview(null);
    setHoverSlot("");
    setHoveredBlock("");
    setDrawerOpen(false);
    setEditingId("");
    setEditingRecordId(undefined);
    setEditingOccurrence(null);
    setForm(defaultForm());
    setWorkspacePanel(null);
    setAiMessages([]);
    setActiveAiConversationId("");
    setAiConversationListOpen(false);
    setAiMemoryNotice("");
    setAiActionPatches({});
    clearAiAttachment();
    setSchedulePreviews([]);
    setAutoScheduleState("idle");
    setQuickTitle("");
    setQuickProjectId("");
    setQuickProjectOpen(false);
    setUtilityPanel(null);
    setCandidatePanelCollapsed(false);
    setFullscreen(false);
    setSimpleView(false);
    setShowCompletedCandidates(false);
    setGroupByProject(true);
    dismissToast();
  }

  function queueLocalBackup(nextData: PlannerData | null, nextSettings: Settings | null) {
    if (isCompactWindowRoute || productDemo || !nextData || !nextSettings || nextSettings.autoLocalBackupEnabled === false) return;
    const offlineAccount = window.plannerApi?.offlineWorkspaceAccount;
    const snapshot = {
      data: nextData, settings: nextSettings, authUser: authStateRef.current?.user ? { ...authStateRef.current.user, id: workspaceScope(authStateRef.current.user.id) } : null,
      workspaceScope: offlineAccount || loadedWorkspaceKeyRef.current === "local:device" ? "device" as const : undefined,
    };
    // Freeze the account and start reading plugin state at capture time, not
    // when a delayed batch is finally written after a workspace switch.
    const account = authStateRef.current?.user?.id || "preview";
    const capturePluginData = Object.keys(nextSettings.extensions?.installed ?? {}).length
      ? import("./extensions/backup").then(({ capturePortablePluginData }) => capturePortablePluginData(account, nextSettings)).catch(() => undefined)
      : undefined;
    void localBackupQueue.then((queue) => queue.capture({ ...snapshot, capturePluginData })).catch(() => undefined);
  }

  async function openOfflineAccountCopy(loadVersion: number, expectedAccount?: string) {
    if (isOAuthConsentRoute || isCompactWindowRoute || productDemo || usesLocalPreview()) return false;
    const { resolveOfflineWorkspace } = await import("./openOfflineWorkspace");
    const current = () => isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current);
    const offline = await resolveOfflineWorkspace({ expectedAccount, readCache: readBootstrapCache, current });
    if (!offline || !current()) return false;
    window.plannerApi = offline;
    await loadInitial();
    showToast(lang === "zh" ? "已打开原工作区的离线副本。" : "Opened your previous workspace offline.");
    return true;
  }

  async function loadInitial(verifiedBootstrap?: NonNullable<Awaited<ReturnType<NonNullable<PlannerApi["getBootstrap"]>>>>) {
    let loadVersion = workspaceLoadVersionRef.current + 1;
    workspaceLoadVersionRef.current = loadVersion;
    let attemptedCloudUser = false;
    let attemptedAccount: string | undefined;
    try {
    let api = await waitForPlannerApi();
    let auth = (await api.getAuthState?.()) || { mode: "local" as const, user: null, configured: false };
    if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)) return;
    if (!isOAuthConsentRoute && auth.mode === "cloud" && !auth.user) {
      if (await openOfflineAccountCopy(loadVersion)) return;
      if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)) return;
      api = createLocalWorkspaceApi(auth.configured);
      window.plannerApi = api;
      auth = (await api.getAuthState!());
      if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)) return;
    }
    attemptedCloudUser = auth.mode === "cloud" && Boolean(auth.user);
    attemptedAccount = auth.user?.id;
    const workspaceKey = auth.mode === "cloud" ? `cloud:${auth.user ? workspaceScope(auth.user.id) : "signed-out"}`
      : api.offlineWorkspaceAccount ? `local:offline:${api.offlineWorkspaceAccount}` : usesLocalPreview() ? "local" : "local:device";
    if (loadedWorkspaceKeyRef.current && loadedWorkspaceKeyRef.current !== workspaceKey) {
      resetWorkspaceUi();
      dataRef.current = null;
      settingsRef.current = null;
      setData(null);
      setSettings(null);
      loadVersion = workspaceLoadVersionRef.current + 1;
      workspaceLoadVersionRef.current = loadVersion;
    }
    loadedWorkspaceKeyRef.current = workspaceKey;
    cloudBaselineReadyRef.current = auth.mode !== "cloud";
    selectAiAccount(auth.user?.id || api.offlineWorkspaceAccount?.split(":")[0] || "local");
    setAuthState(auth);
    if (!productDemo && (auth.mode !== "cloud" || auth.user)) recoverAnalytics(auth.user?.id || "preview");
    if (auth.mode === "cloud" && !auth.user) {
      setData(null);
      setSettings(null);
      return;
    }
    if (!productDemo) {
      const time = workspaceNow().getTime();
      void updateSavedTaskOperations(workspaceKey, (entries) => entries, time).then((stored) => {
        if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)
          || workspaceKey !== loadedWorkspaceKeyRef.current) return;
        setTaskOperations((current) => {
          const byId = new Map(stored.map((entry) => [entry.id, entry]));
          for (const entry of current) {
            if (!byId.get(entry.id)?.undone) byId.set(entry.id, entry);
          }
          const next = recentTaskOperations([...byId.values()], workspaceNow().getTime());
          taskOperationsRef.current = next;
          return next;
        });
      }).catch((error) => console.warn("Activity history could not be loaded:", error));
    }
    const cached = readBootstrapCache(auth.user?.id);
if (cached?.data && cached?.settings) {
      dataRef.current = cached.data;
      settingsRef.current = cached.settings;
      setData(cached.data);
      setDataReloadEpoch((epoch) => epoch + 1);
      setSettings(cached.settings);
      if (cached.settings.language) setLang(cached.settings.language);
      if (cached.settings.defaultTimelineView) setTimelineView(cached.settings.defaultTimelineView);
    }
    if (cached?.remoteRevision) remoteRevisionRef.current = Math.max(remoteRevisionRef.current, cached.remoteRevision);
    const cachedProfile = auth.mode === "cloud" && auth.user?.id && cached?.data && cached?.settings && Number(cached.remoteRevision || 0) > 0
      ? { userId: auth.user.id, data: cached.data, settings: cached.settings, revision: Number(cached.remoteRevision) }
      : undefined;
    let bootstrap = verifiedBootstrap ?? (api.getBootstrap
      ? await api.getBootstrap({ force: auth.mode === "cloud", ...(cachedProfile ? { cachedProfile } : {}) })
      : {
        auth,
        data: await api.getData(),
        settings: await api.getSettings()
      });
    if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)
      || loadedWorkspaceKeyRef.current !== workspaceKey) return;
    if (auth.mode === "cloud" && Number(bootstrap.revision || 0) < remoteRevisionRef.current && api.getBootstrap) {
      bootstrap = await api.getBootstrap({ force: true });
      if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)
        || loadedWorkspaceKeyRef.current !== workspaceKey) return;
    }
    setAuthError("");
    // Edits made while the network request was in flight must remain dirty.
    const latestCache = readBootstrapCache(auth.user?.id) || cached;
    const resolved = resolveBootstrap(latestCache, bootstrap.data, bootstrap.settings);
    let nextData = resolved.data;
    let nextSettings = resolved.settings;
    const shouldPushCachedData = resolved.replayData;
    let shouldPushCachedSettings = resolved.replaySettings;
    if (!nextData || !nextSettings) return;
    const cachedAccountRecovery = recoverAccountSettings(nextSettings, latestCache?.settings, auth.user?.id, auth.user?.id);
    nextSettings = cachedAccountRecovery.settings;
    shouldPushCachedSettings ||= cachedAccountRecovery.recovered;
    if (auth.user && !selectedSpace(auth.user.id) && window.desktopApi?.readLatestSnapshot) {
      try {
        const recovery = await window.desktopApi.readLatestSnapshot();
        if (recovery.ok && recovery.payload?.settings) {
          const accountRecovery = recoverAccountSettings(
            nextSettings,
            recovery.payload.settings,
            auth.user.id,
            recovery.payload.authUser?.id,
          );
          nextSettings = accountRecovery.settings;
          shouldPushCachedSettings ||= accountRecovery.recovered;
        }
      } catch (snapshotErr) {
        console.warn("[loadInitial] account recovery snapshot read failed:", snapshotErr);
      }
    }
    const migratedHabitData = migrateLegacyHabitTracker(nextData, nextSettings.pluginConfigs);
    const shouldPersistHabitMigration = migratedHabitData !== nextData;
    nextData = migratedHabitData;
    // Migrate legacy task scheduling fields into timelineRecords
    if (nextData.tasks) {
      nextData.tasks = nextData.tasks.map((task) => {
        if (task.timelineRecords && task.timelineRecords.length > 0) return task;
        if (!task.scheduledDate || !task.scheduledStart) return task;
        const record: TimelineRecord = {
          id: task.id + "_rec_0",
          taskId: task.id,
          scheduledDate: task.scheduledDate,
          scheduledStart: task.scheduledStart,
          ...calculateTimelineRecordEnd(task.scheduledDate, task.scheduledStart, taskDuration(task)),
          executionStatus: task.executionStatus || "scheduled",
          createdAt: task.updatedAt || workspaceNow().toISOString(),
        };
        return { ...task, timelineRecords: [record], scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: undefined };
      });
    }
    remoteRevisionRef.current = Math.max(Number(bootstrap.revision || 0), remoteRevisionRef.current);
    writeBootstrapCache(nextData, nextSettings, auth.user?.id, {
      dataDirty: shouldPushCachedData,
      settingsDirty: shouldPushCachedSettings,
      remoteRevision: bootstrap.revision,
    });
    if (pendingSetup.current && auth.mode === "cloud" && auth.user) {
      pendingSetup.current = pendingCloudSetup(nextSettings, pendingSetup.current);
    }
    dataRef.current = nextData;
    settingsRef.current = nextSettings;
    cloudBaselineReadyRef.current = true;
    setData(nextData);
    setDataReloadEpoch((epoch) => epoch + 1);
    setSettings(nextSettings);
    if (auth.mode === "cloud" && auth.user && !productDemo) {
      const account = auth.user;
      void loadMultiAccountActions().then((m) => m.upsertStoredAccount(
        {
          id: account.id,
          email: account.email || "",
          displayName: nextSettings.displayName,
          avatarDataUrl: nextSettings.avatarDataUrl,
        },
        { setActive: true },
      ));
    }
    if (productDemo?.feature === "ai") setAiMessages([]);
    productDemo?.ready();
    if (nextSettings.language) setLang(nextSettings.language);
    if (nextSettings.defaultTimelineView) setTimelineView(nextSettings.defaultTimelineView);
    if ((shouldPushCachedData || shouldPersistHabitMigration) && nextData) {
      replayingBackupData.current.add(nextData);
      void saveData(nextData);
    }
    if (shouldPushCachedSettings) {
      replayingBackupSettings.current.add(nextSettings);
      void saveSettings(nextSettings);
    }
    } catch (err) {
      if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)) return;
      console.error("Failed to load initial data:", err);
      if (attemptedCloudUser) {
        if (isWorkspaceOutage(err) && await openOfflineAccountCopy(loadVersion, attemptedAccount)) return;
        if (!isCurrentWorkspaceLoad(loadVersion, workspaceLoadVersionRef.current)) return;
        const message = err instanceof Error ? err.message : String(err);
        if (dataRef.current && settingsRef.current) {
          showToast(lang === "zh" ? "云端数据暂时无法加载，已保留本机缓存。" : "Cloud data could not load. Keeping this device's cache.");
        } else {
          setAuthError(cloudAuthFeedback(message, lang) || (lang === "zh" ? "云端数据暂时无法加载，请稍后重试。" : "Cloud data could not load. Please try again later."));
        }
        return;
      }
      if (!localFallbackAppliedRef.current) {
        localFallbackAppliedRef.current = true;
        forceLocalPreviewMode();
        void loadInitial();
      }
    }
  }

  useEffect(() => {
    const url = new URL(window.location.href);
    const hasConfirmationCallback = url.searchParams.has("auth_callback")
      || url.searchParams.has("code")
      || url.searchParams.has("token_hash")
      || /access_token|error_description|type=signup/i.test(url.hash);
    const initialize = async () => {
      if (!isWorkspaceRoute && !hasConfirmationCallback) return;
      if (hasConfirmationCallback) {
        setAuthBusy(true);
        try {
          const api = await requireCloudAuthenticationApi();
          const result = await api.completeEmailConfirmation?.();
          if (result?.message) setAuthError(result.message);
          if (result?.confirmed) {
            const fromLocalDevice = !window.plannerApi?.offlineWorkspaceAccount && !usesLocalPreview() && !productDemo && !isOAuthConsentRoute;
            await enterCloudWorkspace(api, fromLocalDevice);
            return;
          }
        } catch (error) {
          setAuthError(error instanceof Error ? error.message : String(error));
        } finally {
          setAuthBusy(false);
        }
      }
      await loadInitial();
    };
    void initialize().catch((error) => {
      setAuthBusy(false);
      setAuthError(error instanceof Error ? error.message : String(error));
    });
  }, []);

  const receiveNativeConfirmation = useEffectEvent(async () => {
    if (!isWorkspaceRoute || productDemo || desktopConfirmationBusy.current) return;
    desktopConfirmationBusy.current = true;
    try {
      const code = await window.desktopApi?.takeDesktopAuthCode?.();
      if (code) await (await import("./desktopConfirmationUi")).runDesktopEmailConfirmation(code, {
        lang, cloud: requireCloudAuthenticationApi, enter: enterCloudWorkspace,
        flush: () => flushPendingSave({ urgent: true }), onBusy: setAuthBusy, onError: setAuthError,
        onConfirmed: () => { setAuthNotice(null); setAiSignInOpen(false); },
        notify: showToast,
      });
    } finally { desktopConfirmationBusy.current = false; }
  });

  useEffect(() => {
    const unsubscribe = window.desktopApi?.onDesktopAuthReady?.(() => void receiveNativeConfirmation());
    if (unsubscribe) void receiveNativeConfirmation();
    return unsubscribe;
  }, []);

  async function enterCloudWorkspace(api: PlannerApi, fromLocalDevice = false) {
    let baseline: Awaited<ReturnType<NonNullable<PlannerApi["getBootstrap"]>>> | undefined;
    let reconciled: import("./CloudWorkspaceError").SignInReconciliationResult | undefined;
    let cloudUi: typeof import("./CloudWorkspaceError") | undefined;
    if (!isOAuthConsentRoute) {
      // Do not hide the local workspace until the account baseline is readable.
      baseline = await api.getBootstrap?.({ force: true });
      if (!baseline?.auth.user || !baseline.data || !baseline.settings) throw new Error("Cloud service unavailable");
      await flushPendingSave({ urgent: true });
      await flushPendingSettings({ urgent: true });
      await localBackupQueue.then((queue) => queue.flush()).catch(() => undefined);
      if (fromLocalDevice && !usesLocalPreview() && !productDemo) {
        cloudUi = await import("./CloudWorkspaceError");
        reconciled = await cloudUi.runSignInReconciliation({
          lang, api, baseline, choose: dialog.choose,
          onBeforePrompt: () => setAuthBusy(false),
          onAfterPrompt: () => setAuthBusy(true),
        });
        baseline = reconciled.baseline;
      }
    }
    window.plannerApi = api;
    await loadInitial(baseline);
    if (reconciled?.portablePluginData && baseline?.auth.user?.id) {
      cloudUi?.scheduleReadingRestore(reconciled.portablePluginData, baseline.auth.user.id, Boolean(reconciled.overwritePluginData), () => authStateRef.current?.user?.id);
    }
    if (reconciled?.notice) showToast(reconciled.notice);
  }

  async function leaveOfflineAccountCopy() {
    try {
      await flushPendingSave({ urgent: true });
      await flushPendingSettings({ urgent: true });
      await useLocalWorkspace();
    } catch {
      showToast(lang === "zh" ? "切换失败，请先导出 JSON。" : "Switch failed. Export JSON first.");
    }
  }

  async function useLocalWorkspace() {
    const api = await getCloudAuthenticationApi();
    window.plannerApi = createLocalWorkspaceApi(Boolean(api));
    await loadInitial();
    openSettingsSection({ category: "account-data", anchor: "sync" });
  }

  async function handleAuthSubmit(email: string, password: string) {
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice(null);
    try {
      const api = await requireCloudAuthenticationApi();
      if (!api.submitPassword) throw new Error("Cloud service unavailable");
      const fromLocalDevice = authStateRef.current?.mode !== "cloud" && !window.plannerApi?.offlineWorkspaceAccount
        && !isOAuthConsentRoute && !usesLocalPreview() && !productDemo;
      const response = await api.submitPassword(email, password);
      if (response.needsEmailCheck) {
        setAuthNotice({ type: "confirm-email", email });
        return;
      }
      await enterCloudWorkspace(api, fromLocalDevice);
      setAiSignInOpen(false);
    } catch (error) {
      setAuthError(cloudAuthFeedback(error, lang));
    } finally {
      setAuthBusy(false);
    }
  }

  async function resendConfirmation(email: string) {
    setAuthBusy(true);
    setAuthError("");
    try {
      const api = await requireCloudAuthenticationApi();
      const response = await api.resendConfirmation?.(email);
      if (response?.message) setAuthError(response.message);
    } catch (error) {
      setAuthError(cloudAuthFeedback(error, lang));
    } finally {
      setAuthBusy(false);
    }
  }

  async function continueAfterConfirm(email: string) {
    await (await import("./CloudWorkspaceError")).runContinueAfterConfirm({
      email, lang, getApi: requireCloudAuthenticationApi,
      fromLocalDevice: () => authStateRef.current?.mode !== "cloud" && !window.plannerApi?.offlineWorkspaceAccount && !isOAuthConsentRoute && !usesLocalPreview() && !productDemo,
      enter: enterCloudWorkspace, setBusy: setAuthBusy, setError: setAuthError, setNotice: setAuthNotice, formatError: cloudAuthFeedback,
    });
  }

  async function handleSignOut() {
    const activeUserId = authStateRef.current?.user?.id;
    if (authStateRef.current?.mode === "cloud" && activeUserId) {
      await handleSignOutAccount(activeUserId);
      return;
    }
    try {
      try {
        await flushPendingSave({ urgent: true });
        await flushPendingSettings({ urgent: true });
      } catch {
        // A stale or expired session must not prevent the user from signing out.
        pendingDataSaveRef.current = null;
        pendingSettingsSaveRef.current = null;
      }
      await localBackupQueue.then((queue) => queue.flush()).catch(() => undefined);
      const api = await requireCloudAuthenticationApi();
      await api.signOut?.();
      resetWorkspaceUi();
      loadedWorkspaceKeyRef.current = "cloud:signed-out";
      dataRef.current = null;
      settingsRef.current = null;
      setUtilityPanel(null);
      setData(null);
      setSettings(null);
      window.plannerApi = createLocalWorkspaceApi(true);
      await loadInitial();
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  }

  const multiAccountContext = () => ({
    lang,
    accountBusy,
    setAccountBusy,
    getAuthState: () => authStateRef.current,
    getCurrentSettings: () => settingsRef.current,
    flushPendingSave: () => flushPendingSave({ urgent: true }),
    flushPendingSettings: () => flushPendingSettings({ urgent: true }),
    clearPendingSaves: () => {
      pendingDataSaveRef.current = null;
      pendingSettingsSaveRef.current = null;
    },
    flushLocalBackup: () => localBackupQueue.then((queue) => queue.flush()).catch(() => undefined),
    requireCloudApi: requireCloudAuthenticationApi,
    getCloudApi: getCloudAuthenticationApi,
    createLocalApi: createLocalWorkspaceApi,
    setPlannerApi: (api: PlannerApi) => { window.plannerApi = api; },
    resetRemoteRevision: () => { remoteRevisionRef.current = 0; },
    resetWorkspaceForSignOut: () => {
      resetWorkspaceUi();
      loadedWorkspaceKeyRef.current = "cloud:signed-out";
      dataRef.current = null;
      settingsRef.current = null;
      setUtilityPanel(null);
      setData(null);
      setSettings(null);
      setWorkspaces([]);
    },
    loadInitial: () => loadInitial(),
    applyAccountSettingsPatch: async (patch: Partial<Settings>) => {
      const current = settingsRef.current;
      if (!current) return;
      const diff: Partial<Settings> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (!settingsValuesEqual((current as unknown as Record<string, unknown>)[k], v)) {
          (diff as unknown as Record<string, unknown>)[k] = v;
        }
      }
      if (Object.keys(diff).length > 0) {
        await saveSettings(diff);
      }
    },
    showToast,
    formatAuthError: cloudAuthFeedback,
  });

  const runAccount = async <T,>(fn: (m: typeof import("./multiAccountActions"), ctx: ReturnType<typeof multiAccountContext>) => Promise<T>): Promise<T> =>
    fn(await loadMultiAccountActions(), multiAccountContext());
  const handleAddAccount = (email: string, password: string, options: { switchImmediately?: boolean } = {}) => runAccount((m, c) => m.runAddAccount(c, email, password, options));
  const handleSwitchAccount = (id: string) => runAccount((m, c) => m.runSwitchAccount(c, id));
  const handleSwitchWorkspace = (spaceId: string, label?: string) => runAccount((m, c) => m.runSwitchWorkspace(c, spaceId, label));
  const handleCreateWorkspace = async (info: { id: string; title: string; icon: string }) => {
    const owner = authStateRef.current?.user?.id;
    if (!owner || !window.plannerApi?.createWorkspace) throw new Error(lang === "zh" ? "当前无法创建工作空间。" : "Cannot create workspace right now.");
    await window.plannerApi.createWorkspace(info, undefined, owner);
    await refreshWorkspaces();
  };
  const handleEditWorkspace = async (info: WorkspaceInfo) => {
    if (!window.plannerApi?.editWorkspace) throw new Error(lang === "zh" ? "当前无法编辑工作空间。" : "Cannot edit workspace right now.");
    await window.plannerApi.editWorkspace(info);
    await refreshWorkspaces();
  };
  const handleDeleteWorkspace = async (spaceId: string) => {
    const owner = authStateRef.current?.user?.id;
    if (!owner || !window.plannerApi?.deleteWorkspace) throw new Error(lang === "zh" ? "当前无法删除工作空间。" : "Cannot delete workspace right now.");
    if (accountBusy) return;
    setAccountBusy(true);
    try {
      const wasActive = selectedSpace(owner) === spaceId;
      if (wasActive) {
        if (dataSaveTimerRef.current) window.clearTimeout(dataSaveTimerRef.current);
        if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
        if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
        if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
        dataSaveTimerRef.current = null;
        dataSaveRetryTimerRef.current = null;
        settingsSaveTimerRef.current = null;
        settingsSaveRetryTimerRef.current = null;
        pendingDataSaveRef.current = null;
        pendingSettingsSaveRef.current = null;
        dataSaveVersionRef.current += 1;
        settingsSaveVersionRef.current += 1;
        remoteRevisionRef.current = 0;
      }
      const res = await window.plannerApi.deleteWorkspace(spaceId, owner);
      await refreshWorkspaces();
      if (wasActive) {
        await loadInitial();
      }
      return res;
    } finally {
      setAccountBusy(false);
    }
  };
  const handleSwitchToLocalWorkspace = () => runAccount((m, c) => m.runSwitchToLocalWorkspace(c));
  const handleSignOutAccount = (id: string) => runAccount((m, c) => m.runSignOutAccount(c, id));
  const handleUpdateAccountMeta = (id: string, patch: { label?: string; color?: string }) => { void loadMultiAccountActions().then((m) => m.updateStoredAccountMeta(id, patch)); };

  async function handleDeleteAccount() {
    await (await import("./CloudWorkspaceError")).runDeleteAccount({
      lang, confirm: dialog.confirm,
      flush: () => flushPendingSave({ urgent: true }),
      flushSettings: () => flushPendingSettings({ urgent: true }),
      getApi: waitForPlannerApi,
      clearHistory: () => updateSavedTaskOperations(loadedWorkspaceKeyRef.current, () => [], workspaceNow().getTime()),
      onDeleted: async () => { resetWorkspaceUi(); setUtilityPanel(null); setData(null); setSettings(null); await loadInitial(); },
      notify: showToast,
    });
  }

  function requestTimelineFocus(target: TimelineFocusTarget) {
    setPendingTimelineFocus(target);
  }

  function resolveVisibleAnchorForDate(date: string) {
    return timelineView === "weekly" ? startOfWeekIso(date) : date;
  }

  useEffect(() => {
    const flushForLifecycle = () => {
      void localBackupQueue.then((queue) => queue.flush()).catch(() => undefined);
      void flushPendingSave({ urgent: true }).catch(() => undefined);
      void flushPendingSettings({ urgent: true }).catch(() => undefined);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushForLifecycle();
    };
    const handleOnline = () => {
      void flushPendingSave();
      void flushPendingSettings();
      const cached = readBootstrapCache(authStateRef.current?.user?.id);
      if (cached?.dataDirty || cached?.settingsDirty) {
        queuedRemoteRefreshRef.current = true;
        void refreshQueuedRemote();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", flushForLifecycle);
    window.addEventListener("beforeunload", flushForLifecycle);
    window.addEventListener("online", handleOnline);
    return () => {
      workspaceLoadVersionRef.current += 1;
      if (dataSaveTimerRef.current) window.clearTimeout(dataSaveTimerRef.current);
      if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
      if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
      if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
      void localBackupQueue.then((queue) => queue.clear()).catch(() => undefined);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", flushForLifecycle);
      window.removeEventListener("beforeunload", flushForLifecycle);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const dayStartHour = useMemo(() => {
    const ds = settings?.dayStartTime;
    if (!ds) return 0;
    const parts = ds.split(":").map(Number);
    const h = parts[0];
    const m = parts[1] || 0;
    if (!Number.isFinite(h) || h < 0 || h > 23) return 0;
    if (!Number.isFinite(m) || m < 0 || m >= 60) return h;
    // Return float hours so dayStartHour * 60 yields correct minutes
    // (e.g. "09:30" → 9.5 → 570 minutes). All downstream math uses
    // startHour * 60, so a float works transparently.
    return h + m / 60;
  }, [settings?.dayStartTime]);

  useLayoutEffect(() => {
    if (timelineInitialFocusCompleteRef.current) return;
    if (pendingTimelineFocus) return;
    if (!data || timelineView === "month") return;
    const nowDate = todayIso();
    if (selectedDate !== nowDate) {
      setSelectedDate(nowDate);
      setVisibleTimelineDate(nowDate);
      return;
    }
    let observer: ResizeObserver | null = null;
    let settled = false;
    let stableAlignTimer: number | null = null;
    const alignTimeline = () => {
      const container = timelineRef.current;
      if (!container || container.clientHeight <= 0 || container.scrollHeight <= container.clientHeight) return false;
      const now = workspaceNow();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const targetMinutes = currentMinutes;
      const effectColumnCount = timelineView === "weekly" ? 7 : timelineView === "3day" ? 3 : 1;
      const effectEnabled = settings?.continuousCrossDayScroll !== false;
      const effectAnchorDate = timelineView === "weekly" ? getVisibleDays("weekly", selectedDate)[0] : selectedDate;
      const effectStartDate = buildDailyContinuousDates(effectAnchorDate, effectEnabled, continuousTimelineDayCount(effectColumnCount))[0] || selectedDate;
      let offset = Math.round((new Date(`${selectedDate}T00:00:00`).getTime() - new Date(`${effectStartDate}T00:00:00`).getTime()) / 86400000);
      let minutesFromDayStart = targetMinutes - dayStartHour * 60;
      if (minutesFromDayStart < 0) {
        minutesFromDayStart += 24 * 60;
        if (effectColumnCount === 1) offset -= 1;
      }
      const bandIndex = Math.floor(offset / effectColumnCount);
      const targetTop = effectEnabled
        ? bandIndex * ((24 * 60 / SLOT_MINUTES) * timelineSlotHeight) + (minutesFromDayStart / SLOT_MINUTES) * timelineSlotHeight
        : (minutesFromDayStart / SLOT_MINUTES) * timelineSlotHeight;
      container.scrollTop = Math.max(0, targetTop - timelineFocusViewportOffset(container));
      lastTimelineScrollRef.current = { top: container.scrollTop, left: container.scrollLeft };
      timelineInitialFocusCompleteRef.current = true;
      settled = true;
      observer?.disconnect();
      return true;
    };
    const alignAfterLayoutSettles = () => {
      const container = timelineRef.current;
      if (!container || !alignTimeline()) return false;
      const alignedScrollTop = container.scrollTop;
      stableAlignTimer = window.setTimeout(() => {
        const currentContainer = timelineRef.current;
        if (!currentContainer || Math.abs(currentContainer.scrollTop - alignedScrollTop) > 3) return;
        alignTimeline();
      }, 260);
      return true;
    };
    const frame = window.requestAnimationFrame(() => {
      if (alignAfterLayoutSettles()) return;
      const container = timelineRef.current;
      if (!container) return;
      observer = new ResizeObserver(() => { if (!settled) alignAfterLayoutSettles(); });
      observer.observe(container);
      if (timelineCanvasRef.current) observer.observe(timelineCanvasRef.current);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (stableAlignTimer !== null) window.clearTimeout(stableAlignTimer);
      observer?.disconnect();
    };
  }, [data, selectedDate, timelineView, pendingTimelineFocus, dayStartHour, settings?.continuousCrossDayScroll, timelineSlotHeight]);

  // Scroll timeline to day start time when the setting changes
  const prevDayStartRef = useRef<string>("");
  useEffect(() => {
    const dayStart = settings?.dayStartTime || "00:00";
    const isInitial = !prevDayStartRef.current;
    if (!productDemo && !isInitial && prevDayStartRef.current !== dayStart) {
      const [h, m] = dayStart.split(":").map(Number);
      const startMinutes = (h || 0) * 60 + (m || 0);
      if (timelineRef.current) {
        const targetTop = ((startMinutes - dayStartHour * 60) / SLOT_MINUTES) * timelineSlotHeight;
        timelineRef.current.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      }
      showToast(lang === "zh" ? `一天开始时间已设为 ${dayStart}` : `Day start time set to ${dayStart}`);
    }
    prevDayStartRef.current = dayStart;
  }, [settings?.dayStartTime, lang, dayStartHour, timelineSlotHeight]);

  useLayoutEffect(() => {
    if (!pendingTimelineFocus) return;
    const targetDate = pendingTimelineFocus.date;
    const visibleDays = getVisibleDays(timelineView === "weekly" ? "weekly" : (timelineView === "3day" ? "3day" : "daily"), selectedDate);
    if (!visibleDays.includes(targetDate)) {
      const anchorDate = resolveVisibleAnchorForDate(targetDate);
      setSelectedDate(anchorDate);
      return;
    }
    const container = timelineRef.current;
    if (!container) return;
    const targetMinutes = pendingTimelineFocus.startTime
      ? timeToMinutes(pendingTimelineFocus.startTime)
      : Math.max(TIMELINE_START * 60, 9 * 60);
    const effectColumnCount = timelineView === "weekly" ? 7 : timelineView === "3day" ? 3 : 1;
    const effectEnabled = settings?.continuousCrossDayScroll !== false && timelineView !== "month";
    const effectAnchorDate = timelineView === "weekly" ? getVisibleDays("weekly", selectedDate)[0] : selectedDate;
    const effectStartDate = buildDailyContinuousDates(effectAnchorDate, effectEnabled, continuousTimelineDayCount(effectColumnCount))[0] || selectedDate;
    const effectTop = (date: string, time: string) => {
      let offset = Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${effectStartDate}T00:00:00`).getTime()) / 86400000);
      let minutesFromDayStart = timeToMinutes(time) - dayStartHour * 60;
      if (minutesFromDayStart < 0) {
        minutesFromDayStart += 24 * 60;
        if (effectColumnCount === 1) offset -= 1;
      }
      const resolvedBandIndex = Math.floor(offset / effectColumnCount);
      return resolvedBandIndex * ((24 * 60 / SLOT_MINUTES) * timelineSlotHeight) + (minutesFromDayStart / SLOT_MINUTES) * timelineSlotHeight;
    };
    const targetTop = effectEnabled
      ? effectTop(targetDate, minutesToTime(targetMinutes))
      : (((targetMinutes - dayStartHour * 60 + 24 * 60) % (24 * 60)) / SLOT_MINUTES) * timelineSlotHeight;
    if (pendingTimelineFocus.source === "now" && nowReturnOriginRef.current) {
      const origin = nowReturnOriginRef.current;
      nowReturnOriginRef.current = null;
      // Only rebase for same-day smooth scrolling; cross-date returns jump cleanly without sweeping past afternoon hours.
      if (effectEnabled && origin.date === targetDate) {
        const originOffset = origin.viewportY === undefined
          ? timelineFocusViewportOffset(container)
          : origin.viewportY - container.getBoundingClientRect().top;
        container.scrollTo({ top: Math.max(0, effectTop(origin.date, origin.startTime) - originOffset), behavior: "instant" });
      }
    }
    const align = () => {
      const viewportOffset = pendingTimelineFocus.viewportY === undefined
        ? timelineFocusViewportOffset(container)
        : pendingTimelineFocus.viewportY - container.getBoundingClientRect().top;
      // The header follows the topmost day. Centering an early appointment
      // must not put yesterday back at the top after opening a date.
      const minTop = effectEnabled && timelineView === "daily" && pendingTimelineFocus === timelineViewFocusRef.current
        ? effectTop(targetDate, minutesToTime(dayStartHour * 60)) : 0;
      const nextScrollTop = Math.max(minTop, targetTop - viewportOffset);
      if (pendingTimelineFocus.behavior === "smooth" && (!pendingTimelineFocus.source || pendingTimelineFocus.source !== "now" || Math.abs(container.scrollTop - nextScrollTop) <= container.clientHeight)) {
        container.scrollTo({ top: nextScrollTop, behavior: "smooth" });
      } else {
        container.scrollTop = nextScrollTop;
      }
      setVisibleTimelineDate(targetDate);
      timelineInitialFocusCompleteRef.current = true;
      lastTimelineScrollRef.current = { top: container.scrollTop, left: container.scrollLeft };
      if (pendingTimelineFocus.highlight) {
        const focus = pendingTimelineFocus;
        void import("./utils/highlightTaskLocation").then(({ locateAndHighlightTaskNode }) => {
          locateAndHighlightTaskNode({
            container,
            targetDate,
            taskId: focus.taskId,
            recordId: focus.recordId,
            placement: focus.placement,
            flight: focus.flight,
          });
        });
      }
      if (pendingTimelineFocus.source === "now") {
        if (nowReturnSettleTimerRef.current !== null) window.clearTimeout(nowReturnSettleTimerRef.current);
        nowReturnScrollEndCleanupRef.current?.();
        const alignToNowLine = () => {
          const currentContainer = timelineRef.current;
          const nowLine = timelineCanvasRef.current?.querySelector<HTMLElement>(".df-now-line");
          if (currentContainer !== container || !nowLine) return null;
          const desiredY = currentContainer.getBoundingClientRect().top + timelineFocusViewportOffset(currentContainer);
          currentContainer.scrollTop += nowLine.getBoundingClientRect().top - desiredY;
          lastTimelineScrollRef.current = { top: currentContainer.scrollTop, left: currentContainer.scrollLeft };
          return currentContainer.scrollTop;
        };
        let finished = false;
        const finishReturn = () => {
          if (finished) return;
          finished = true;
          nowReturnScrollEndCleanupRef.current?.();
          nowReturnScrollEndCleanupRef.current = null;
          if (nowReturnSettleTimerRef.current !== null) window.clearTimeout(nowReturnSettleTimerRef.current);
          const alignedTop = alignToNowLine();
          nowReturnSettleTimerRef.current = window.setTimeout(() => {
            if (alignedTop !== null && Math.abs(container.scrollTop - alignedTop) < 3) alignToNowLine();
            nowReturnSettleTimerRef.current = null;
            window.requestAnimationFrame(() => {
              setVisibleTimelineDate(targetDate);
              nowReturnNavigationRef.current = false;
            });
          }, 240);
        };
        container.addEventListener("scrollend", finishReturn, { once: true });
        nowReturnScrollEndCleanupRef.current = () => container.removeEventListener("scrollend", finishReturn);
        nowReturnSettleTimerRef.current = window.setTimeout(finishReturn, 1400);
      }
      setPendingTimelineFocus(null);
    };
    if (pendingTimelineFocus.behavior !== "smooth" || pendingTimelineFocus.source === "now") return align();
    const frame = window.requestAnimationFrame(align);
    return () => window.cancelAnimationFrame(frame);
  }, [pendingTimelineFocus, selectedDate, timelineView, dayStartHour, settings?.continuousCrossDayScroll, timelineSlotHeight]);

  useEffect(() => {
    const effectColumnCount = timelineView === "weekly" ? 7 : timelineView === "3day" ? 3 : 1;
    const effectEnabled = settings?.continuousCrossDayScroll !== false && timelineView !== "month";
    if (pendingTimelineFocus) return;
    if (!effectEnabled) {
      setVisibleTimelineDate(selectedDate);
      return;
    }
    const scrollElement = timelineRef.current;
    if (!scrollElement) return;
    const effectAnchorDate = timelineView === "weekly" ? getVisibleDays("weekly", selectedDate)[0] : selectedDate;
    const effectDates = buildDailyContinuousDates(effectAnchorDate, true, continuousTimelineDayCount(effectColumnCount));
    const effectStartDate = effectDates[0] || selectedDate;
    const effectBandCount = Math.max(1, Math.ceil(effectDates.length / effectColumnCount));
    const dayHeight = (24 * 60 / SLOT_MINUTES) * timelineSlotHeight;
    const bufferBands = Math.max(1, Math.floor(effectBandCount / 4));
    // Label-only update: safe to call on init (no state shift, no loop risk).
    const updateVisibleLabel = () => {
      // Keep the dates above the grid aligned with the band at its visible top.
      const bandIndex = Math.max(0, Math.min(effectBandCount - 1, Math.floor(scrollElement.scrollTop / dayHeight)));
      const nextDate = getContinuousTimelineDateForOffset(effectStartDate, bandIndex, effectColumnCount);
      setVisibleTimelineDate((current) => current === nextDate ? current : nextDate);
    };
    // Full scroll handler: label + infinite-scroll prepend/append. Only invoked
    // on real scroll events, never on effect init, so mount-time scrollTop=0
    // cannot trigger a setSelectedDate feedback loop.
    const handleTimelineScroll = () => {
      if (nowReturnNavigationRef.current) return;
      updateVisibleLabel();
      if (continuousPrependLockRef.current || timelinePinchActiveRef.current) return;
      // Guard: if the container isn't scrollable (not laid out yet or content
      // fits), skip prepend/append entirely to avoid a compensation clamp loop.
      if (scrollElement.scrollHeight <= scrollElement.clientHeight) return;
      const distanceFromBottom = scrollElement.scrollHeight - scrollElement.clientHeight - scrollElement.scrollTop;
      if (scrollElement.scrollTop < dayHeight && effectBandCount > 1) {
        // Near top — prepend earlier bands.
        continuousPrependLockRef.current = true;
        continuousScrollRestoreRef.current = { oldScrollTop: scrollElement.scrollTop, shiftBands: bufferBands };
        setSelectedDate(addDays(selectedDate, -bufferBands * effectColumnCount));
      } else if (distanceFromBottom < dayHeight && effectBandCount > 1) {
        // Near bottom — append later bands.
        continuousPrependLockRef.current = true;
        continuousScrollRestoreRef.current = { oldScrollTop: scrollElement.scrollTop, shiftBands: -bufferBands };
        setSelectedDate(addDays(selectedDate, bufferBands * effectColumnCount));
      }
    };
    updateVisibleLabel();
    scrollElement.addEventListener("scroll", handleTimelineScroll, { passive: true });
    return () => scrollElement.removeEventListener("scroll", handleTimelineScroll);
  }, [settings?.continuousCrossDayScroll, timelineView, selectedDate, pendingTimelineFocus, timelineSlotHeight, workspaceLoaded, workspaceSuspended]);

  function closeCandidateDrawer() {
    setShelfMenuOpen(false);
    if (!shelfView) {
      candidateScrollRef.current = candidatePanelRef.current?.querySelector(".df-candidate-list")?.scrollTop || 0;
    }
    setCandidateDrawerOpen(false);
    candidateTriggerRef.current?.focus();
  }

  function openQuickTaskAdd(projectId?: string, fromProjectTree = false) {
    setQuickTitle("");
    setMobileQuickAddKind("task");
    setMobileQuickAddDate(null);
    setMobileQuickAddFromProjectTree(fromProjectTree);
    setQuickProjectOpen(false);
    if (projectId !== undefined) setQuickProjectId(projectId === "__unassigned__" ? "" : projectId);
    setQuickAddOpen(true);
  }

  useEffect(() => {
    if (mobileExecution) setCompactExecuteView("schedule");
    const detailDrawerOpen = drawerOpen && (!compactLayout || !mobileTaskSummary);
    if ((!mobileExecution && !mobilePlacementRef.current?.guided) || detailDrawerOpen || aiOpen || utilityPanel || commandOpen || notificationCenterOpen || scheduleTemplateOpen) {
      if (mobilePlacementRef.current) cancelMobilePlacement(false);
      if (candidateDrawerOpen) setCandidateDrawerOpen(false);
    }
  }, [mobileExecution, compactLayout, drawerOpen, mobileTaskSummary, aiOpen, utilityPanel, commandOpen, notificationCenterOpen, scheduleTemplateOpen]);

  useEffect(() => {
    if (!mobilePlacement) return;
    document.querySelector<HTMLButtonElement>(".df-mobile-placement-actions button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); cancelMobilePlacement(true); }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [mobilePlacement]);

  useEffect(() => {
    if (!placementPreview || mobilePlacementRef.current) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(`[data-placement-card="${placementPreview.taskId}"]`)) return;
      if (target?.closest(`[data-placement-preview-task="${placementPreview.taskId}"]`)) return;
      if (locatedPlacementTaskId === placementPreview.taskId) return;
      placementReturnScrollTopRef.current = null;
      setLocatedPlacementTaskId(null);
      setPlacementPreview(null);
      setPlacementChoices([]);
      setPendingTimelineFocus(null);
    };
    const timer = window.setTimeout(() => document.addEventListener("mousedown", handlePointerDown), 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [placementPreview, locatedPlacementTaskId]);

  useEffect(() => {
    if (!placementPreview || mobilePlacementRef.current) return;
    placementReturnScrollTopRef.current = null;
    setLocatedPlacementTaskId(null);
    setPendingTimelineFocus(null);
  }, [timelineView, drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(".df-dialog")) return;
      if (drawerSaveConfirmRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (editingId && addType === "task") {
        closeTaskDrawer({ autoSave: true });
        return;
      }
      closeTaskDrawer();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, editingId, addType, data, form]);

  useEffect(() => {
    if (!quickSchedule) return;
    const cancelQuickSchedule = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest(".df-quick-schedule") || target.closest(".df-timeline-canvas") || target.closest(".df-all-day-quick")) return;
      setQuickSchedule(null);
    };
    document.addEventListener("mousedown", cancelQuickSchedule);
    return () => document.removeEventListener("mousedown", cancelQuickSchedule);
  }, [quickSchedule]);

  useEffect(() => {
    if (!compactLayout || !resizeHintTaskId) return;
    const clearSelectedTimelineTask = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".df-time-block, .df-mobile-task-summary")) return;
      setResizeHintTaskId("");
      if (drawerOpen && mobileTaskSummary) closeTaskDrawer({ autoSave: true });
    };
    document.addEventListener("pointerdown", clearSelectedTimelineTask);
    return () => document.removeEventListener("pointerdown", clearSelectedTimelineTask);
  }, [compactLayout, resizeHintTaskId, drawerOpen, mobileTaskSummary]);

  // Dismiss timeline quick-add when its coordinate system changes.
  useEffect(() => {
    setDragCreate(null);
  }, [timelineView, drag, drawerOpen]);

  function revealResizeHandles(taskId: string) {
    setResizeHintTaskId(taskId);
  }

  function syncFailureMessage() {
    return lang === "zh" ? "同步稍后自动重试" : "Sync will retry automatically";
  }

  function manualSyncFailureMessage(error: unknown) {
    const message = String((error as Error)?.message || error);
    if (/PGRST30[12]|JWT|401/i.test(message)) {
      return lang === "zh"
        ? "云端令牌无效（401），请重新登录。"
        : "Cloud token rejected (401). Sign in again.";
    }
    return t(lang, "sync.failure");
  }

  function maybeShowSyncFailureNotice(kind: "data" | "settings") {
    const retryCount = kind === "data" ? dataSaveRetryCountRef.current : settingsSaveRetryCountRef.current;
    const shown = kind === "data" ? dataSaveNoticeShownRef.current : settingsSaveNoticeShownRef.current;
    if (retryCount < SYNC_FAILURE_NOTICE_AFTER || shown) return;
    if (kind === "data") dataSaveNoticeShownRef.current = true;
    else settingsSaveNoticeShownRef.current = true;
    showToast(syncFailureMessage());
  }

  function scheduleDataFlush(delay = SAVE_DEBOUNCE_MS) {
    if (dataSaveTimerRef.current) window.clearTimeout(dataSaveTimerRef.current);
    if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
    dataSaveTimerRef.current = window.setTimeout(() => {
      void flushPendingSave();
    }, delay);
  }

  function scheduleSettingsFlush(delay = SAVE_DEBOUNCE_MS) {
    if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
    if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
    settingsSaveTimerRef.current = window.setTimeout(() => {
      void flushPendingSettings();
    }, delay);
  }

  function scheduleDataRetry() {
    const delay = SYNC_RETRY_DELAYS[Math.min(dataSaveRetryCountRef.current - 1, SYNC_RETRY_DELAYS.length - 1)];
    if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
    dataSaveRetryTimerRef.current = window.setTimeout(() => {
      void flushPendingSave();
    }, delay);
  }

  function scheduleSettingsRetry() {
    const delay = SYNC_RETRY_DELAYS[Math.min(settingsSaveRetryCountRef.current - 1, SYNC_RETRY_DELAYS.length - 1)];
    if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
    settingsSaveRetryTimerRef.current = window.setTimeout(() => {
      void flushPendingSettings();
    }, delay);
  }

  async function flushPendingSave(options: { urgent?: boolean } = {}): Promise<void> {
    if (dataSaveTimerRef.current) window.clearTimeout(dataSaveTimerRef.current);
    if (dataSaveRetryTimerRef.current) window.clearTimeout(dataSaveRetryTimerRef.current);
    dataSaveTimerRef.current = null;
    dataSaveRetryTimerRef.current = null;
    if (dataSaveInFlightRef.current) {
      await new Promise<void>((resolve) => dataSaveWaitersRef.current.push(resolve));
      return flushPendingSave(options);
    }
    dataSaveInFlightRef.current = true;
    try {
      while (pendingDataSaveRef.current) {
        const job = pendingDataSaveRef.current;
        pendingDataSaveRef.current = null;
        try {
          const saved = await window.plannerApi.saveData(job.payload);
          const acknowledgedRevision = Number(window.plannerApi.getKnownRemoteRevision?.() || 0);
          if (acknowledgedRevision > 0) remoteRevisionRef.current = Math.max(remoteRevisionRef.current, acknowledgedRevision);
          dataSaveRetryCountRef.current = 0;
          dataSaveNoticeShownRef.current = false;
          if (job.version === dataSaveVersionRef.current && !pendingDataSaveRef.current) {
            setStorageWriteError(false);
            markSaveFeedback("data", "confirmed");
            dataRef.current = saved;
            setData(saved);
            const userId = authStateRef.current?.user?.id;
            const cached = readBootstrapCache(userId);
            if (settingsRef.current && canAcknowledgeBootstrapSave(cached, "data", job.pendingSavedAt)) {
              writeBootstrapCache(saved, settingsRef.current, userId, {
                dataDirty: false,
                dataPendingSavedAt: null,
                remoteRevision: remoteRevisionRef.current,
              });
            }
          }
        } catch (caught) {
          const latestPending = pendingDataSaveRef.current as QueuedDataSave | null;
          if (authStateRef.current?.mode !== "cloud" || (caught instanceof Error && /quota|storage/i.test(caught.name + caught.message))) {
            setStorageWriteError(true);
          }
          const shouldRetry = shouldRequeueFailedSave(job.version, dataSaveVersionRef.current, latestPending?.version);
          if (shouldRetry) {
            pendingDataSaveRef.current = job;
            dataSaveRetryCountRef.current += 1;
            markSaveFeedback("data", "retrying");
            maybeShowSyncFailureNotice("data");
            scheduleDataRetry();
          }
          if (options.urgent) throw caught;
          break;
        }
      }
    } finally {
      dataSaveInFlightRef.current = false;
      const waiters = dataSaveWaitersRef.current.splice(0);
      waiters.forEach((resolve) => resolve());
      if (pendingDataSaveRef.current && !dataSaveRetryTimerRef.current && !options.urgent) scheduleDataFlush(0);
      else void refreshQueuedRemote();
    }
  }

  async function flushPendingSettings(options: { urgent?: boolean } = {}): Promise<void> {
    if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current);
    if (settingsSaveRetryTimerRef.current) window.clearTimeout(settingsSaveRetryTimerRef.current);
    settingsSaveTimerRef.current = null;
    settingsSaveRetryTimerRef.current = null;
    if (settingsSaveInFlightRef.current) {
      await new Promise<void>((resolve) => settingsSaveWaitersRef.current.push(resolve));
      return flushPendingSettings(options);
    }
    settingsSaveInFlightRef.current = true;
    try {
      while (pendingSettingsSaveRef.current) {
        const job = pendingSettingsSaveRef.current;
        pendingSettingsSaveRef.current = null;
        try {
          const saved = await window.plannerApi.saveSettings(job.payload);
          const acknowledgedRevision = Number(window.plannerApi.getKnownRemoteRevision?.() || 0);
          if (acknowledgedRevision > 0) remoteRevisionRef.current = Math.max(remoteRevisionRef.current, acknowledgedRevision);
          settingsSaveRetryCountRef.current = 0;
          settingsSaveNoticeShownRef.current = false;
          if (job.version === settingsSaveVersionRef.current && !pendingSettingsSaveRef.current) {
            markSaveFeedback("settings", "confirmed");
            settingsRef.current = saved;
            setSettings(saved);
            if (saved.language) setLang(saved.language);
            const userId = authStateRef.current?.user?.id;
            const cached = readBootstrapCache(userId);
            if (dataRef.current && canAcknowledgeBootstrapSave(cached, "settings", job.pendingSavedAt)) {
              writeBootstrapCache(dataRef.current, saved, userId, {
                settingsDirty: false,
                settingsPendingSavedAt: null,
                remoteRevision: remoteRevisionRef.current,
              });
            }
          }
        } catch (caught) {
          const latestPending = pendingSettingsSaveRef.current as QueuedSettingsSave | null;
          if (latestPending && latestPending.version > job.version) {
            pendingSettingsSaveRef.current = { ...latestPending, payload: {
              ...job.payload, ...latestPending.payload,
              ...((job.payload.extensionMcpAccess || latestPending.payload.extensionMcpAccess) && {
                extensionMcpAccess: { ...job.payload.extensionMcpAccess, ...latestPending.payload.extensionMcpAccess },
              }),
            } };
          }
          const shouldRetry = shouldRequeueFailedSave(job.version, settingsSaveVersionRef.current, latestPending?.version);
          if (shouldRetry) {
            pendingSettingsSaveRef.current = job;
            settingsSaveRetryCountRef.current += 1;
            markSaveFeedback("settings", "retrying");
            maybeShowSyncFailureNotice("settings");
            scheduleSettingsRetry();
          }
          if (options.urgent) throw caught;
          break;
        }
      }
    } finally {
      settingsSaveInFlightRef.current = false;
      const waiters = settingsSaveWaitersRef.current.splice(0);
      waiters.forEach((resolve) => resolve());
      if (pendingSettingsSaveRef.current && !settingsSaveRetryTimerRef.current && !options.urgent) scheduleSettingsFlush(0);
      else void refreshQueuedRemote();
    }
  }

  function saveData(next: PlannerData, source: AnalyticsSource = "client", operationId?: string, link?: AnalyticsOperationLink): Promise<void> {
    if (source !== "client" || operationId || link) analyticsMutations.set(next, { source, operationId, link });
    return extensionHostRef.current?.internal.services.saveData(next) ?? persistData(next);
  }

  function nextOperationAt(): string {
    const latestMs = Date.parse(taskOperationsRef.current[0]?.workspaceKey === loadedWorkspaceKeyRef.current
      ? taskOperationsRef.current[0]?.at || ""
      : "") || 0;
    const nextMs = Math.max(workspaceNow().getTime(), lastOperationAtRef.current + 1, latestMs + 1);
    lastOperationAtRef.current = nextMs;
    return new Date(nextMs).toISOString();
  }

  function changeTaskOperations(workspaceKey: string, update: (entries: TaskOperation[]) => TaskOperation[]) {
    if (workspaceKey !== loadedWorkspaceKeyRef.current) return;
    const now = workspaceNow().getTime();
    const next = recentTaskOperations(update(taskOperationsRef.current), now);
    taskOperationsRef.current = next;
    setTaskOperations(next);
    if (!productDemo) {
      void updateSavedTaskOperations(workspaceKey, update, now)
        .catch((error) => console.warn("Activity history could not be saved:", error));
    }
  }

  function movePlanningTreeNode(source: TreeDragNode, target: TreeDropTarget) {
    void import("./utils/treeMove").then(({ moveTreeNode }) => {
      const current = dataRef.current;
      if (!current) return;
      const next = moveTreeNode(current, source, target, workspaceNow().toISOString());
      if (next === current) return;
      const sourceTitle = source.kind === "project"
        ? current.projects.find(item => item.id === source.id)?.title
        : current.tasks.find(item => item.id === source.id)?.title;
      void saveTaskOperation(next, "reorder", {
        ...(sourceTitle ? { title: sourceTitle } : {}),
        toast: lang === "zh" ? "任务层级与顺序已更新" : "Task hierarchy and order updated",
      });
    });
  }

  function saveTaskOperation(next: PlannerData, kind?: TaskOperationKind, options?: { redo?: boolean; title?: string; titles?: string[]; toast?: string; slot?: { id: string; date: string; start: string; minutes: number }; source?: AnalyticsSource; onRecorded?: (operation: TaskOperation) => void }) {
    const previous = dataRef.current;
    if (next === previous) return Promise.resolve();
    if (!options?.redo) intentRedo.current = [];
    const workspaceKey = loadedWorkspaceKeyRef.current;
    const operationId = uid("operation");
    const at = nextOperationAt();
    const commit = (mod: TaskUndoModule, precomputed?: ReturnType<TaskUndoModule["captureTaskUndo"]> | null) => {
      const operation = mod.createTaskOperation(previous, next, {
        id: operationId, workspaceKey, at, kind, title: options?.title, titles: options?.titles, precomputed,
      });
      if (!operation) return null;
      changeTaskOperations(operation.workspaceKey, (current) => [operation, ...current]);
      options?.onRecorded?.(operation);
      if (operation.kind === "delete" && !options?.toast && operation.undo.removed.length) showToast(t(lang, "candidate.deletedTask"), "delete");
      else if (options?.toast) {
        const slot = options.slot;
        const clash = slot && scheduleOverlap(scheduledTasks.filter(item => resolveTimelineRecordId(item.id) !== slot.id),
          slot.date, slot.start, slot.minutes, slot.id);
        const time = clash && slot && clash.next + slot.minutes <= 1440 ? minutesToTime(clash.next) : "";
        const shift = time && slot ? {
          label: (lang === "zh" ? "移至 " : "Move to ") + time,
          onClick: () => {
            if (loadedWorkspaceKeyRef.current !== operation.workspaceKey || dataRef.current?.tasks !== next.tasks) {
              showToast(lang === "zh" ? "日程已更新，请重新选择时间" : "Schedule changed. Choose a time again.");
              return;
            }
            moveTimelineRecord(slot.id, time, slot.date, slot.minutes);
          },
        } : undefined;
        showNotice({ message: clash ? (lang === "zh" ? "时间重叠" : "Overlap") : options.toast,
          candidateFeedback: operation.kind === "schedule", shift,
          action: { label: t(lang, "toast.undo"), undo: true, onClick: () => void undoTaskOperation(operation) } });
      }
      return operation;
    };
    const loadedUndoMod = taskUndoLoader.current();
    if (loadedUndoMod) {
      const mod = loadedUndoMod;
      const undo = previous && mod.captureTaskUndo(previous, next);
      if (!undo || !mod.hasTaskUndo(undo)) return saveData(next, options?.source);
      const saving = saveData(next, options?.source, operationId);
      commit(mod, undo);
      return saving;
    }
    const saving = saveData(next, options?.source, operationId);
    pendingUndoRecordRef.current = pendingUndoRecordRef.current
      .then(() => loadTaskUndo().then((mod) => { commit(mod); }))
      .catch(() => undefined);
    return Promise.all([saving, pendingUndoRecordRef.current]).then(() => undefined);
  }

  function syncBatchHost(): import("./utils/syncBatchUndo").SyncBatchHost {
    const api = window.plannerApi?.requestSuperProductivitySync;
    return {
      getData: () => dataRef.current, getWorkspaceKey: () => loadedWorkspaceKeyRef.current, now: workspaceNow,
      nextOperationAt, lang, productDemo: Boolean(productDemo),
      isLocked: () => syncUndoLockRef.current, setLocked: v => { syncUndoLockRef.current = v; },
      pausedPairs: pausedSyncPairsRef.current,
      getOperations: () => taskOperationsRef.current,
      setOperations: entries => { taskOperationsRef.current = entries; setTaskOperations(entries); },
      changeOperations: changeTaskOperations, saveData,
      preserveViewport: preserveTimelineViewportOnNextDataChange, confirm: dialog.confirm,
      showToast, showUndoToast, undoOperation: op => void undoTaskOperation(op),
      pauseRemote: api ? pairId => api("/pause", "POST", { pairId }) : undefined,
    };
  }
  const commitSyncBatch = (pairId: string, before: Pick<PlannerData, "tasks" | "projects">, after: Pick<PlannerData, "tasks" | "projects">) =>
    import("./utils/syncBatchUndo").then(({ runCommitSyncBatch }) => runCommitSyncBatch(syncBatchHost(), pairId, before, after));
  const undoSyncOperation = (operation: TaskOperation, isStillTarget: () => boolean) =>
    import("./utils/syncBatchUndo").then(({ runUndoSyncOperation }) => runUndoSyncOperation(syncBatchHost(), operation, isStillTarget));

  function undoTaskOperation(operation: TaskOperation, requireLatest = false): Promise<boolean> {
    return import("./utils/taskUndoRestore").then(({ dispatchUndoTaskOperation }) => dispatchUndoTaskOperation(operation, requireLatest, {
      ...taskBatchHost(),
      undoSync: undoSyncOperation,
      onIntentReplay: (replay) => { intentRedo.current.push(replay); showToastWithAction(t(lang, "toast.undone"), lang === "zh" ? "重做" : "Redo", () => redoIntent(replay)); },
      toastUndone: (kind) => showToast(t(lang, "toast.undone"), kind === "schedule" ? "candidate" : undefined),
    }));
  }
  const taskBatchHost = () => {
    const s = syncBatchHost(), now = workspaceNow(), k = s.getWorkspaceKey();
    return {
      ...s, workspaceKey: k, nowMs: now.getTime(), nowIso: now.toISOString(), retentionMs: TASK_OPERATION_RETENTION_MS,
      save: (n: PlannerData, id?: string) => saveData(n, "undo", undefined, id ? { reversesOperationId: id } : undefined),
      updateOps: (u: (e: TaskOperation[]) => TaskOperation[]) => changeTaskOperations(k, u),
      markAiUndone: (ids: ReadonlySet<string>) => setAiMessages((ms) => ms.map((m) => m.importCommit?.operationId && ids.has(m.importCommit.operationId) ? { ...m, actionState: "undone", importCommit: undefined } : m)),
      clearIntentRedo: () => { intentRedo.current = []; },
      undoSingleSpecial: undoTaskOperation,
    };
  };
  async function persistData(next: PlannerData) {
    const skipBackup = replayingBackupData.current.delete(next) || next === dataRef.current;
    const mutation = analyticsMutations.get(next);
    analyticsMutations.delete(next);
    const savedAt = workspaceNow().toISOString();
    const previous = dataRef.current;
    const previousEvents = new Map(previous?.events.map(event => [event.id, event]));
    const events = next.events.map(event => event.calendarKind === "appointment" && previousEvents.get(event.id) !== event
      ? { ...event, updatedAt: savedAt }
      : event);
    const tracked = withDeletionTombstones(previous, cleanProjectNextTasks({ ...next, events }, savedAt), savedAt);
    const optimistic = { ...tracked, aiProfile: buildAiProfile(tracked), savedAt };
    const version = dataSaveVersionRef.current + 1;
    dataSaveVersionRef.current = version;
    markSaveFeedback("data", "pending");
    pendingDataSaveRef.current = { payload: optimistic, version, pendingSavedAt: savedAt };
    dataRef.current = optimistic;
    setData(optimistic);
    if(previous&&!productDemo&&metricsPluginActive(extensionService.getSnapshot()))recordLocalAnalyticsChange(authStateRef.current?.user?.id||"preview",previous,optimistic,savedAt,mutation?.source,mutation?.operationId,mutation?.link);
    if (settingsRef.current) writeBootstrapCache(optimistic, settingsRef.current, authStateRef.current?.user?.id, {
      dataDirty: true,
      dataPendingSavedAt: savedAt,
      remoteRevision: remoteRevisionRef.current,
    });
    if (!skipBackup) queueLocalBackup(optimistic, settingsRef.current);
    if (authStateRef.current?.mode === "local" && !usesLocalPreview()) void flushPendingSave();
    else scheduleDataFlush();
    advanceOnboarding(previous, optimistic);
  }

  function completeScheduleOnboarding(block?: Pick<TimelineRecord, "id" | "scheduledDate" | "scheduledStart">) {
    if (onboardingStage(settingsRef.current) === "done") return;
    void saveSettings(ONBOARDING_DONE);
    if (block) {
      setSelectedDate(block.scheduledDate);
      setCompactExecuteView("schedule");
      if (timelineView === "month") setTimelineView("daily");
      setCandidateDrawerOpen(false);
      requestTimelineFocus({ date: block.scheduledDate, startTime: block.scheduledStart, taskId: block.id, source: "schedule" });
    }
    showToast(lang === "zh" ? "已安排第一条时间块，可以开始今天的工作了！" : "First time block scheduled — you're ready to go!");
  }

  function advanceOnboarding(previous: PlannerData | null, next: PlannerData) {
    const current = settingsRef.current;
    if (productDemo || !previous || !current || !cloudBaselineReadyRef.current) return;
    const stage = onboardingStage(current);
    if (stage !== "add" && stage !== "schedule") return;
    const target = stage === "schedule" ? onboardingTarget(current, next.tasks) : undefined;
    const newTasks = stage === "add" ? next.tasks.filter((task) => isOnboardingTask(task)
      && !previous.tasks.some(({ id }) => id === task.id)) : [];
    const task = target ?? (newTasks.length === 1 ? newTasks[0] : undefined);
    if (!task) return;
    const block = onboardingBlock(task);
    if (block) {
      completeScheduleOnboarding(block);
    } else if (stage === "add") {
      if (timelineView === "month") setTimelineView("daily");
      void saveSettings(ONBOARDING_SCHEDULE(task.id));
    }
  }

  useEffect(() => {
    if (productDemo || !data || !settings || !cloudBaselineReadyRef.current) return;
    if (onboardingStage(settings) !== "schedule") return;
    const task = onboardingTarget(settings, data.tasks);
    const block = onboardingBlock(task);
    if (block) {
      completeScheduleOnboarding(block);
      return;
    }
    if (!task || !isOnboardingTask(task)) {
      const nextCandidate = data.tasks.find((item) => isOnboardingTask(item) && !onboardingBlock(item));
      if (nextCandidate) void saveSettings(ONBOARDING_SCHEDULE(nextCandidate.id));
      else void saveSettings(ONBOARDING_ADD);
    }
  }, [data, settings]);


  function makeSmartTask(nextForm: FormState) {
    const current = dataRef.current;
    const currentSettings = settingsRef.current;
    return makeTask(nextForm, current && currentSettings ? { data: current, projects: current.projects, settings: isAiActive() ? currentSettings : { ...currentSettings, autoEstimateTaskDuration: false, autoAssignTaskProject: false } } : undefined);
  }

  function enrichTaskInBackground(task: Task): Promise<Task | undefined> {
    if (productDemo || !isAiActive()) return Promise.resolve(task);
    const currentSettings = settingsRef.current;
    const hasJevDurationPrediction = task.aiInference?.duration?.source === "ai"
      && isJevModelVersion(task.aiInference.duration.modelVersion);
    const hasJevProjectPrediction = task.aiInference?.project?.source === "ai"
      && isJevModelVersion(task.aiInference.project.modelVersion);
    const requestDuration = currentSettings?.autoEstimateTaskDuration !== false
      && !task.aiInference?.duration?.userOverridden
      && !hasJevDurationPrediction;
    const requestProject = currentSettings?.autoAssignTaskProject !== false
      && !task.projectId
      && !task.aiInference?.project?.userOverridden
      && !hasJevProjectPrediction;
    if (!requestDuration && !requestProject) return Promise.resolve(task);

    const requestKey = `${task.id}|${task.title}|${task.estimatedHours || 0}|${task.projectId || ""}|${requestDuration ? 1 : 0}${requestProject ? 1 : 0}`;
    const inFlight = taskEnrichmentInFlightRef.current.get(requestKey);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const snapshot = dataRef.current;
      if (!snapshot) return undefined;
      const result = await callAiAssistant({
        mode: "enrich_task",
        message: task.title,
        context: {
          task: { id: task.id, title: task.title, estimatedMinutes: Math.round((task.estimatedHours || 0.5) * 60), projectId: task.projectId },
          projects: snapshot.projects
            .filter((project) => !project.completed)
            .map((project) => ({ id: project.id, title: project.title, notes: project.notes })),
          preferences: snapshot.aiProfile ? {
            durationByProject: snapshot.aiProfile.durationByProject,
            feedback: snapshot.aiProfile.feedback,
          } : undefined,
          requestDuration,
          requestProject,
        },
      });
      if (!isAiActive() || !result.ok || !result.enrichment) return undefined;
      const latest = dataRef.current;
      const currentTask = latest?.tasks.find((item) => item.id === task.id);
      if (!latest || !currentTask || currentTask.title !== task.title) return undefined;

      const commonConfidence = Math.max(0, Math.min(1, Number(result.enrichment.confidence) || 0));
      const rawDurationConfidence = Number(result.enrichment.durationConfidence);
      const rawProjectConfidence = Number(result.enrichment.projectConfidence);
      const durationConfidence = Number.isFinite(rawDurationConfidence)
        ? Math.max(0, Math.min(1, rawDurationConfidence))
        : commonConfidence;
      const projectConfidence = Number.isFinite(rawProjectConfidence)
        ? Math.max(0, Math.min(1, rawProjectConfidence))
        : commonConfidence;
      const durationMinutes = Math.max(15, Math.min(240, Math.round(Number(result.enrichment.durationMinutes) / 15) * 15));
      const modelVersion = result.enrichment.modelVersion || (result.enrichment.provider === "jev" ? "typesafe-ai/jev" : "gateway-enrich-v1");
      const isJevPrediction = result.enrichment.provider === "jev" || isJevModelVersion(modelVersion);
      const hasActiveSchedule = Boolean(currentTask.scheduledDate)
        || (currentTask.timelineRecords || []).some((record) => record.executionStatus === "scheduled");
      const editingThisTask = drawerOpenRef.current && editingIdRef.current === task.id;
      const canApplyDuration = requestDuration
        && durationConfidence >= 0.55
        && !hasActiveSchedule
        && !editingThisTask
        && !currentTask.aiInference?.duration?.userOverridden
        && currentTask.estimatedHours === task.estimatedHours
        && Number.isFinite(durationMinutes);

      const projectId = result.enrichment.projectId;
      const canSuggestProject = requestProject
        && projectConfidence >= 0.45
        && !currentTask.projectId
        && !currentTask.aiInference?.project?.userOverridden
        && typeof projectId === "string"
        && latest.projects.some((project) => project.id === projectId && !project.completed);
      const canApplyProject = canSuggestProject && projectConfidence >= 0.78;
      const shouldCacheJevDuration = isJevPrediction
        && requestDuration
        && Number.isFinite(durationMinutes)
        && !currentTask.aiInference?.duration?.userOverridden
        && currentTask.estimatedHours === task.estimatedHours;
      const shouldCacheJevProject = isJevPrediction
        && requestProject
        && !currentTask.projectId
        && !currentTask.aiInference?.project?.userOverridden;
      if (!canApplyDuration && !canSuggestProject && !shouldCacheJevDuration && !shouldCacheJevProject) return currentTask;

      const inferredAt = workspaceNow().toISOString();
      const validProjectId = typeof projectId === "string"
        && latest.projects.some((project) => project.id === projectId && !project.completed)
        ? projectId
        : "";
      const updatedTask: Task = {
        ...currentTask,
        ...(canApplyDuration ? { estimatedHours: durationMinutes / 60 } : {}),
        ...(canApplyProject ? { projectId } : {}),
        aiInference: {
          ...currentTask.aiInference,
          ...(canApplyDuration || shouldCacheJevDuration ? { duration: { minutes: durationMinutes, confidence: durationConfidence, source: "ai" as const, inferredAt, modelVersion } } : {}),
          ...(canSuggestProject || shouldCacheJevProject ? { project: { projectId: validProjectId, confidence: projectConfidence, source: "ai" as const, inferredAt, modelVersion } } : {}),
        },
        updatedAt: inferredAt,
      };
      const next = {
        ...latest,
        tasks: latest.tasks.map((item) => item.id === task.id ? updatedTask : item),
      };
      const workspaceKey = loadedWorkspaceKeyRef.current;
      await saveData(next);
      try {
        const { refreshTaskCreationUndo } = await loadTaskUndo();
        changeTaskOperations(workspaceKey, (entries) => entries.map((entry) => {
          if (entry.undone) return entry;
          const undo = refreshTaskCreationUndo(entry.undo, currentTask, updatedTask, next);
          return undo === entry.undo ? entry : { ...entry, undo };
        }));
      } catch {
        // Undo refresh is optional when the dynamic chunk cannot be loaded.
      }
      return updatedTask;
    })();

    taskEnrichmentInFlightRef.current.set(requestKey, promise);
    const clearInFlight = () => {
      if (taskEnrichmentInFlightRef.current.get(requestKey) === promise) taskEnrichmentInFlightRef.current.delete(requestKey);
    };
    void promise.then(clearInFlight, clearInFlight);
    return promise;
  }

  function saveSettings(patch: SettingsPatch): Promise<void> {
    return extensionHostRef.current?.internal.services.saveSettings(patch) ?? persistSettings(patch);
  }
  async function persistSettings(patch: SettingsPatch) {
    const skipBackup = replayingBackupSettings.current.delete(patch);
    const current = settingsRef.current || settings;
    if (!current) return;
    const optimistic = normalizeSettings({
      ...current, ...patch,
      extensionMcpAccess: { ...current.extensionMcpAccess, ...patch.extensionMcpAccess },
    });
    if (!pendingSettingsSaveRef.current && JSON.stringify(optimistic) === JSON.stringify(current)) return;
    const pendingSavedAt = workspaceNow().toISOString();
    const version = settingsSaveVersionRef.current + 1;
    settingsSaveVersionRef.current = version;
    markSaveFeedback("settings", "pending");
    const pending = pendingSettingsSaveRef.current?.payload;
    pendingSettingsSaveRef.current = { payload: {
      ...pending, ...patch,
      ...(patch.extensionMcpAccess && { extensionMcpAccess: { ...pending?.extensionMcpAccess, ...patch.extensionMcpAccess } }),
    }, version, pendingSavedAt };
    settingsRef.current = optimistic;
    setSettings(optimistic);
    if (optimistic.language) setLang(optimistic.language);
    if (dataRef.current) writeBootstrapCache(dataRef.current, optimistic, authStateRef.current?.user?.id, {
      settingsDirty: true,
      settingsPendingSavedAt: pendingSavedAt,
      remoteRevision: remoteRevisionRef.current,
    });

    if (patch.autoLocalBackupEnabled === false) void localBackupQueue.then((queue) => queue.clear()).catch(() => undefined);
    else if (!skipBackup && Object.keys(patch).some((key) => key !== "lastSyncedAt" && !Object.is(current[key as keyof Settings], optimistic[key as keyof Settings]))) {
      queueLocalBackup(dataRef.current, optimistic);
    }
    if (authStateRef.current?.mode === "local" && !usesLocalPreview()) void flushPendingSettings();
    else scheduleSettingsFlush();
  }

  function mergeDeviceWorkspace() {
    if (!authStateRef.current?.user || usesLocalPreview()) return;
    void import("./CloudWorkspaceError").then(({ runMergeDeviceWorkspace }) => runMergeDeviceWorkspace({
      lang, getAccount: () => authStateRef.current?.user?.id, getData: () => dataRef.current,
      getSettings: () => settingsRef.current, confirm: dialog.confirm,
      flush: () => flushPendingSave({ urgent: true }),
      flushSettings: () => flushPendingSettings({ urgent: true }),
      save: saveData, saveSettings, notify: showToast,
    })).catch(error => showToast(cloudAuthFeedback(error, lang)));
  }

  /**
   * Manual sync: push any pending local changes, pull the latest remote baseline,
   * then persist lastSyncedAt. Called by the Account → "Sync now" button and by
   * the auto-sync scheduler itself. Concurrent invocations share a single
   * in-flight run via the SyncScheduler.
   */
  async function handleSyncNow({ silent = false, direction = "both" }: { silent?: boolean; direction?: "push" | "pull" | "both" } = {}): Promise<boolean> {
    if (authState?.mode !== "cloud" || !authState.user) {
      if (!silent) showToast(lang === "zh" ? "登录后即可同步。" : "Sign in to sync.");
      return false;
    }
    const scheduler = syncSchedulerRef.current;
    if (!scheduler) {
      if (!silent) showToast(lang === "zh" ? "同步功能初始化中，请稍后再试。" : "Sync is initializing, please try again later.");
      return false;
    }
    if (!silent) {
      setIsManualSyncing(true);
      showToast(t(lang, "sync.syncing"));
    }
    try {
      if (direction === "push" || direction === "both") {
        await flushPendingSave({ urgent: true });
        await flushPendingSettings({ urgent: true });
      } else if (direction === "pull") {
        // Pull is intentionally non-destructive: acknowledge local work first,
        // then let scheduler.runPullOnly() reconcile the cloud baseline once.
        await Promise.all([
          flushPendingSave({ urgent: true }),
          flushPendingSettings({ urgent: true }),
        ]);
      }
      const result = direction === "push"
        ? await scheduler.runPushOnly()
        : direction === "pull"
          ? await scheduler.runPullOnly()
          : await scheduler.runNow();
      if (!silent) {
        if (!result.ok) {
          showToast(manualSyncFailureMessage(result.error));
        } else if (direction === "push") {
          showToast(result.pushedLocal
            ? (lang === "zh" ? "已推送本地数据到云端。" : "Pushed local data to cloud.")
            : (lang === "zh" ? "没有待推送的本地改动。" : "No local changes to push."));
        } else if (direction === "pull") {
          showToast(result.pulledRemote
            ? (lang === "zh" ? "已从云端拉取最新数据。" : "Pulled latest data from cloud.")
            : (lang === "zh" ? "云端无新数据。" : "No new data from cloud."));
        } else if (result.pushedLocal || result.pulledRemote) {
          showToast(lang === "zh" ? "同步完成。" : "Sync complete.");
        } else {
          showToast(lang === "zh" ? "已是最新数据。" : "Already up to date.");
        }
      }
      return result.ok;
    } catch (error) {
      if (!silent) showToast(manualSyncFailureMessage(error));
      console.warn("Manual sync failed", error);
      return false;
    } finally {
      if (!silent) setIsManualSyncing(false);
    }
  }

  function persistSyncTimestamp(syncedAt: string) {
    const current = settingsRef.current;
    if (!current) return;
    if (current.lastSyncedAt === syncedAt) return;
    // Avoid triggering the scheduler to re-arm during its own writeback.
    void saveSettings({ lastSyncedAt: syncedAt });
  }

  useEffect(() => {
    const scheduler = new SyncScheduler({
      isBusy: () =>
        Boolean(
          pendingDataSaveRef.current ||
            pendingSettingsSaveRef.current ||
            dataSaveInFlightRef.current ||
            settingsSaveInFlightRef.current,
        ),
      isPaused: () => (typeof document === "undefined" ? false : document.visibilityState !== "visible"),
      pushLocal: async () => {
        if (pendingDataSaveRef.current) await flushPendingSave({ urgent: true });
        if (pendingSettingsSaveRef.current) await flushPendingSettings({ urgent: true });
      },
      pullRemote: async () => {
        queuedRemoteRefreshRef.current = true;
        await refreshQueuedRemote();
      },
      onTick: (result) => {
        if (!result.ok) return;
        if (result.pushedLocal || result.pulledRemote) persistSyncTimestamp(result.syncedAt);
      },
    });
    syncSchedulerRef.current = scheduler;
    return () => {
      scheduler.stop();
      if (syncSchedulerRef.current === scheduler) syncSchedulerRef.current = null;
    };
  }, []);

  // Re-arm the scheduler whenever the user changes the sync interval.
  useEffect(() => {
    const scheduler = syncSchedulerRef.current;
    if (!scheduler) return;
    scheduler.setIntervalMinutes(readSyncInterval(settings));
  }, [settings?.syncIntervalMinutes, authState?.user?.id]);

  useEffect(() => {
    if(productDemo||!data||!settings||!metricsEnabled)return;
    const scope=authState?.user?.id||"preview";
    const capture=()=>{if(!metricsPluginActive(extensionService.getSnapshot()))return;if(loadedWorkspaceKeyRef.current.startsWith("cloud:")&&!cloudBaselineReadyRef.current)return;if(dataRef.current&&settingsRef.current&&(authStateRef.current?.user?.id||"preview")===scope)captureDailyPlan(scope,dataRef.current,workspaceNow().toISOString(),settingsRef.current.dayStartTime);};
    capture();const interval=window.setInterval(capture,60_000);return()=>window.clearInterval(interval);
  },[Boolean(data),Boolean(settings),authState?.user?.id,settings?.dayStartTime,metricsEnabled]);

  // The same live services power the application and trusted community plugins.
  useEffect(() => {
    if (productDemo || !dataRef.current || !settingsRef.current) {
      void extensionService.configure(null); return;
    }
    if (!extensionHostRef.current) extensionHostRef.current = {
      getData: () => dataRef.current!, saveData: next => saveTaskOperation(next, undefined, { source: "plugin" }),
      executePluginTask: async (owner, command, active) => {
        const scope = loadedWorkspaceKeyRef.current;
        const { executePluginTask } = await import("./extensions/pluginTaskCommands");
        return executePluginTask(owner, command, {
          current: () => dataRef.current,
          active: () => active() && scope === loadedWorkspaceKeyRef.current,
          now: () => workspaceNow().toISOString(), today: todayIso,
          save: (next, kind) => saveTaskOperation(next, kind, { source: "plugin" }),
        });
      },
      counterActivity: {
        ownsBackground: () => timerOwnerRef.current?.isOwner() === true,
        record: async (command, active) => {
          const { commitExternalCounter } = await import("./utils/externalActivityHistory");
          return commitExternalCounter({ ...command, estimated: true }, undefined, activityHistoryHost(active));
        },
      },
      getSettings: () => settingsRef.current!, saveSettings: patch => saveSettings(patch),
      getAccountId: () => authStateRef.current?.user?.id || null,
      toast: message => showToast(message),
      superProductivity: {
        commitBatch: (pairId, before, after) => commitSyncBatch(pairId, before, after),
        createPairingCode: () => window.plannerApi?.createSuperProductivityPairingCode?.() ?? Promise.reject(new Error("Cloud account required")),
        request: (path, method, body) => window.plannerApi?.requestSuperProductivitySync?.(path, method, body) ?? Promise.reject(new Error("Cloud account required")),
      },
      internal: { apiVersion: "1.5", services: { saveData: persistData, saveSettings: persistSettings }, plannerApi: window.plannerApi, window, document },
    };
    void extensionService.configure(extensionHostRef.current).catch(error => console.warn("[extensions] startup failed", error));
  }, [Boolean(data), Boolean(settings), settings?.extensions, settings?.extensionConfigs, authState?.user?.id]);

  useEffect(() => {
    if (isCompactWindowRoute || productDemo) return;
    const captureReading = () => {
      if (settingsRef.current?.extensions?.installed["official:reading"]) queueLocalBackup(dataRef.current, settingsRef.current);
    };
    const stopV1 = subscribePluginEvent("storage:official:reading", event => {
      if ((event as { key?: string } | undefined)?.key === "library-v1") captureReading();
    });
    const account = authState?.user?.id || "preview";
    const stopV2 = subscribePluginEvent("v2-storage:" + JSON.stringify([account, "official:reading", "library-v2"]), captureReading);
    return () => { void stopV1(); void stopV2(); };
  }, [authState?.user?.id, isCompactWindowRoute, productDemo]);

  useEffect(() => { if (data) emitPluginEvent("data:changed", data); }, [data]);
  useEffect(() => {
    const tick = advanceWidgetTimer(widgetTimerRuntime, widgetTimerPreferences, Date.now());
    emitPluginEvent("timer:changed", {
      mode: tick.runtime.mode,
      phase: tick.runtime.phase,
      running: tick.runtime.running,
      displaySeconds: tick.displaySeconds,
    });
  }, [widgetTimerRuntime, widgetTimerPreferences]);
  const surfaceActiveRef = useRef(false);
  useEffect(() => {
    const active = settings?.surfaceStyle === "liquid-glass";
    if (!active && !surfaceActiveRef.current) return;
    surfaceActiveRef.current = active;
    let cancelled = false;
    void import("./extensions/themeSurface").then((surface) => {
      if (!cancelled) surface.setPreferenceSurfaceEngine(active ? "liquid-glass" : null);
    });
    return () => { cancelled = true; };
  }, [settings?.surfaceStyle]);
  const { effectiveTheme, themePreference, settingsReady, setSystemPrefersDark } = useSystemTheme(settings, isWorkspaceRoute && !productDemo);

  useEffect(() => {
    if (!settingsReady || productDemo) return;
    let active = true;
    void window.desktopApi?.setThemeSource?.(themePreference).then((state) => {
      if (active && themePreference === "system") setSystemPrefersDark(state.effectiveTheme === "dark");
    }).catch((error) => console.warn("Could not sync desktop theme", error));
    return () => { active = false; };
  }, [settingsReady, themePreference]);

  useEffect(() => {
    if (settings) emitPluginEvent("settings:changed", settings);
  }, [settings?.theme, settings?.baseMode, settings?.language]);

  // Body portals need the same explicit overrides as the workspace. Leave
  // defaults unset so the active community stylesheet can supply them.
  const workspaceVars = useMemo(() => settings ? themeVars(settings, "execute", effectiveTheme) : {}, [settings, effectiveTheme]);
  useLayoutEffect(() => {
    if (!isWorkspaceRoute || productDemo) return;
    const style = document.body.style;
    const previous = Object.keys(workspaceVars).map(key => [key, style.getPropertyValue(key)] as const);
    for (const [key, value] of Object.entries(workspaceVars)) style.setProperty(key, String(value));
    return () => {
      for (const [key, value] of previous) {
        if (value) style.setProperty(key, value);
        else style.removeProperty(key);
      }
    };
  }, [isWorkspaceRoute, workspaceVars]);

  useLayoutEffect(() => { applyMotionPreference(readMotionPreference()); }, []);
  useTaskLayoutMotion({
    root: () => document.querySelector<HTMLElement>(".df-app.mode-execute"),
    selector: EXECUTION_MOTION_SELECTOR,
    scope: `${timelineView}:${selectedDate}:${compactExecuteView}:${shelfViewId}:${isOverlayPanelOpen ? 1 : 0}:${candidateDrawerOpen ? 1 : 0}:${dataReloadEpoch}`,
    revision: [data, settings?.hideCompleted, showScheduledCandidates],
    blocked: !workspaceLoaded || !layoutReady || workspaceSuspended || isOverlayPanelOpen || (timelineView === "daily" && dailyCanvasWidth <= 0) || ((timelineView === "3day" || timelineView === "weekly") && multiColWidth <= 0) || completingTaskIds.size > 0 || Boolean(drag || resizePreview || mobilePlacement),
  });
  const { value: workspaceCornerRadius } = themeCorners(settings ?? undefined);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--workspace-corner-radius", `${workspaceCornerRadius}px`);
    return () => { root.style.removeProperty("--workspace-corner-radius"); };
  }, [workspaceCornerRadius]);

  const today = todayIso();
  const timelineDate = selectedDate;
  const continuousTimelineEnabled = settings?.continuousCrossDayScroll !== false && timelineView !== "month";
  const timelineColumnCount = timelineView === "weekly" ? 7 : timelineView === "3day" ? 3 : 1;
  const timelineWindowAnchorDate = continuousTimelineEnabled ? visibleTimelineDate : timelineDate;
  const changeTimelineDate = useMotionSelection(timelineWindowAnchorDate, (date: string) => {
    setSelectedDate(date);
    setVisibleTimelineDate(date);
    setDragCreate(null);
  }, "timeline", (previous, next) => next < previous ? "backward" : "forward",
    date => viewMotion?.captureTimelineView(timelineView, timelineView, date));
  const isViewingToday = timelineWindowAnchorDate === today;
  const projects = data?.projects || [];
  const tasks = data?.tasks || [];
  const archivedIds = useMemo(() => archivedProjectIds(projects), [projects]);
  const [backgroundRevision, refreshBackgrounds] = useState(0);
  useEffect(()=>{ const off=subscribePluginEvent("calendar:backgrounds-changed",()=>refreshBackgrounds(v=>v+1)); return ()=>{void off();}; },[]);
  // The timeline only renders fixed timetable backgrounds from the event store.
  // Ordinary appointments are tasks now and must not reappear as Event blocks.
  const events = useMemo(()=>(data?.events || []).filter(event => event.fixedCourse && event.calendarKind !== "appointment" && isCalendarBackgroundVisible(event)),[data?.events,backgroundRevision]);

  const timerTask = useMemo(() => tasks.find((task) => task.id === timerTaskId) || null, [tasks, timerTaskId]);
  const timerProject = useMemo(() => timerTask?.projectId ? projects.find((p) => p.id === timerTask.projectId) || null : null, [timerTask, projects]);

  const stopAndSaveTimer = useCallback(() => {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction({ type: "timerStop" }); return; }
    const taskId = timerTaskRef.current;
    const currentData = dataRef.current;
    const elapsed = timerStartedAtRef.current !== null
      ? advanceTaskElapsedSeconds(timerElapsedBaseRef.current, timerStartedAtRef.current, Date.now())
      : timerElapsedRef.current;
    if(taskId)logTimerTransition("stop",taskId,Date.now(),elapsed);
    if (taskId && currentData && elapsed >= 1) {
      const now = workspaceNow().toISOString();
      const task=currentData.tasks.find(t=>t.id===taskId),link=timerRecordRef.current;
      const entry = {
        id: `te-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        taskId,
        projectId: task?.projectId,
        timelineRecordId: task?.timelineRecords?.some(r=>r.id===link)?link:undefined,
        startAt: new Date(Date.now() - elapsed * 1000).toISOString(),
        endAt: now,
        durationMinutes: Math.max(1, Math.round(elapsed / 60)),
        source: "timer" as const,
        createdAt: now,
        updatedAt: now,
      };
      void saveTaskOperation({ ...currentData, timeEntries: [...(currentData.timeEntries || []), entry] }, "edit", { title: task?.title || (lang === "zh" ? "专注计时" : "Focus timer") });
    }
    timerTaskRef.current = null;
    discardTimer();
  }, [discardTimer, saveData]);

  useEffect(() => onTimerModeRemoving((mode, canSettle) => {
    setWorkspacePanel((current) => current?.kind === "timer" && current.id === mode ? null : current);
    if (!timerOwnerRef.current?.isOwner()) return;
    if (!canSettle || widgetTimerRuntimeRef.current.mode !== mode) return;
    if (mode === "pomodoro") finishPomodoro(true);
    else {
      advanceWidgetTimerNow();
      timerStartedAtRef.current = null;
      stopAndSaveTimer();
    }
    const now = Date.now();
    const runtime = { ...DEFAULT_WIDGET_RUNTIME, phaseStartedAt: now, pausedAt: now };
    widgetTimerRuntimeRef.current = runtime;
    widgetTimerAdvancedAtRef.current = now;
    widgetManagesTaskTimerRef.current = false;
    timerStartedAtRef.current = null;
    timerElapsedBaseRef.current = timerElapsedRef.current;
    setTimerStartedAt(null); setTimerRunning(false); setWidgetTimerRuntime(runtime);
    void saveSettings({ widgetTimerPreferences: { ...widgetTimerPreferences, mode: "stopwatch" } });
  }), [advanceWidgetTimerNow, stopAndSaveTimer, widgetTimerPreferences]);


  /**
   * Build "virtual" Task objects for each active preview block. These are
   * rendered alongside real `scheduledTasks` so the timeline shows previews
   * using the same `TimeBlock` component and `computeConflictLayout` as real
   * events. The source task is NEVER modified.
   *
   * IMPORTANT: The virtual task uses the SAME `clonedTaskId` that will be
   * committed as a real task. So on accept, the block visually does NOT
   * change — only the `data-preview` attribute is removed. After accept,
   * the same id appears in `data.tasks` and edit/drag/resize work normally.
   */
  const previewTasks = useMemo<Task[]>(() => {
    if (schedulePreviews.length === 0) return [];
    return schedulePreviews.map((p) => {
      const source = tasks.find((t) => t.id === p.sourceTaskId);
      return {
        id: p.clonedTaskId,
        title: source?.title || p.title,
        dueDate: p.scheduledDate,
        category: source?.category || "personal",
        priority: p.priority,
        importance: p.priority,
        urgency: p.priority,
        notes: source?.notes || "",
        goalId: source?.goalId || "",
        completed: false,
        projectId: source?.projectId || p.projectId,
        parentTaskId: p.sourceTaskId,
        estimatedHours: p.durationMinutes / 60,
        scheduledDate: p.scheduledDate,
        scheduledStart: p.scheduledStart,
        scheduledEnd: p.scheduledEnd,
        plannedForDate: p.scheduledDate,
        subtasks: source?.subtasks || [],
        order: Date.now(),
        createdAt: p.id,
        updatedAt: p.id,
      } as Task;
    });
  }, [schedulePreviews, tasks]);

  // Map of clonedTaskId → previewId, used by TimeBlock to know which blocks
  // are previews (and thus should show pending badges and accept/cancel buttons).
  // A clonedTaskId is a preview ONLY if it is NOT yet in data.tasks.
  const previewIdByClonedId = useMemo(() => {
    const realTaskIds = new Set(tasks.map((t) => t.id));
    const m = new Map<string, string>();
    for (const p of schedulePreviews) {
      if (!realTaskIds.has(p.clonedTaskId)) m.set(p.clonedTaskId, p.id);
    }
    return m;
  }, [schedulePreviews, tasks]);

  const continuousAnchorDate = useMemo(() => {
    if (timelineView === "weekly") return getVisibleDays("weekly", timelineDate)[0];
    return timelineDate;
  }, [timelineDate, timelineView]);
  const continuousTimelineDates = useMemo(() => {
    if (!continuousTimelineEnabled) {
      if (timelineView === "daily") return [timelineDate];
      if (timelineView === "3day" || timelineView === "weekly") return getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineDate);
      return [];
    }
    return buildDailyContinuousDates(continuousAnchorDate, true, continuousTimelineDayCount(timelineColumnCount));
  }, [continuousAnchorDate, continuousTimelineEnabled, timelineColumnCount, timelineDate, timelineView]);
  const continuousTimelineStartDate = continuousTimelineDates[0] || timelineDate;
  const continuousTimelineBandCount = Math.max(1, Math.ceil(continuousTimelineDates.length / timelineColumnCount));
  const monthWeeks = useMemo(() => timelineView === "month"
    ? buildWeekWindow(timelineDate, 20, 30, settings?.weekStartsOn)
    : [], [timelineView, timelineDate, settings?.weekStartsOn]);
  const visibleTimelineDates = useMemo(() => new Set(timelineView === "month" ? monthWeeks.flat() : continuousTimelineDates), [timelineView, monthWeeks, continuousTimelineDates]);
  const dailyTimelineDates = continuousTimelineDates;
  const dailyTimelineCanvasHeight = dailyContinuousCanvasHeight(continuousTimelineBandCount, timelineSlotHeight);
  const dailyTimelineSlotCount = dailyContinuousSlotCount(continuousTimelineBandCount);

  useEffect(() => {
    if (timelineView === "month") {
      setNowInTimelineViewport(timelineWindowAnchorDate.slice(0, 7) === today.slice(0, 7));
      return;
    }
    const scrollElement = timelineRef.current;
    if (!scrollElement) return;

    const updateNowVisibility = () => {
      const now = workspaceNow();
      const nowDate = todayIso();
      if (!continuousTimelineDates.includes(nowDate) || scrollElement.clientHeight <= 0) {
        setNowInTimelineViewport(false);
        return;
      }
      let minutesFromDayStart = now.getHours() * 60 + now.getMinutes() - dayStartHour * 60;
      if (minutesFromDayStart < 0) minutesFromDayStart += 24 * 60;
      const nowTop = continuousTimelineEnabled
        ? continuousTimedTop(nowDate, `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`)
        : (minutesFromDayStart / SLOT_MINUTES) * timelineSlotHeight;
      const viewportTop = scrollElement.scrollTop;
      const viewportBottom = viewportTop + scrollElement.clientHeight;
      const visible = nowTop >= viewportTop + 2 && nowTop <= viewportBottom - 2;
      setNowInTimelineViewport((current) => current === visible ? current : visible);
    };

    const frame = window.requestAnimationFrame(updateNowVisibility);
    const interval = window.setInterval(updateNowVisibility, 60_000);
    const resizeObserver = new ResizeObserver(updateNowVisibility);
    resizeObserver.observe(scrollElement);
    scrollElement.addEventListener("scroll", updateNowVisibility, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(interval);
      resizeObserver.disconnect();
      scrollElement.removeEventListener("scroll", updateNowVisibility);
    };
  }, [compactExecuteView, continuousTimelineDates, continuousTimelineEnabled, continuousTimelineStartDate, dayStartHour, timelineColumnCount, timelineSlotHeight, timelineView, timelineWindowAnchorDate, today, workspaceLoaded, workspaceSuspended]);

  const showBackToNow = !productPresentation && !nowInTimelineViewport;

  function getTimelineRangeFor(view: TimelineView, anchorDate: string) {
    if (view === "daily") return [anchorDate];
    if (view === "3day") return getVisibleDays("3day", anchorDate);
    if (view === "weekly") return getVisibleDays("weekly", anchorDate);
    return [anchorDate];
  }

  // Expand modern timeline records into per-day display tasks while retaining
  // deprecated direct schedules until their migration is complete.
  function expandTimelineRecords(dates: Set<string>) {
    const expansion = expandTaskTimelineSlices(tasks, [...dates]);
    const result = [...expansion.tasks];
    for (const task of tasks) {
      if ((!task.timelineRecords || task.timelineRecords.length === 0) && task.scheduledDate && task.scheduledStart && dates.has(task.scheduledDate)) {
        let { scheduledStart, scheduledEnd } = task;
        const durationMinutes = taskDuration(task);
        if (!scheduledEnd || timeToMinutes(scheduledEnd) <= timeToMinutes(scheduledStart)) {
          scheduledEnd = addMinutes(scheduledStart, durationMinutes);
        }
        const computedEndMinutes = timeToMinutes(scheduledEnd);
        const computedStartMinutes = timeToMinutes(scheduledStart);
        const actualDuration = computedEndMinutes - computedStartMinutes;
        if (durationMinutes > 0 && actualDuration > durationMinutes * 3) {
          if (import.meta.env.DEV) console.warn("[timeline] short task rendered too tall", {
            taskId: task.id, title: task.title, durationMinutes, actualDuration, scheduledStart, scheduledEnd,
          });
          scheduledEnd = addMinutes(scheduledStart, durationMinutes);
        }
        result.push({
          ...task,
          scheduledDate: task.scheduledDate,
          scheduledStart,
          scheduledEnd,
          executionStatus: task.executionStatus || "scheduled",
        } as Task);
      }
    }
    return {
      ...expansion,
      tasks: result.sort((a, b) =>
        (a.scheduledDate || "").localeCompare(b.scheduledDate || "")
        || timeToMinutes(a.scheduledStart) - timeToMinutes(b.scheduledStart)
      ),
    };
  }

  function expandRecurrenceOccurrences(dates: Set<string>, sourceTasks = tasks) {
    const ownerMap = new Map<string, Task>();
    const expanded: Task[] = [];
    if (dates.size === 0) return { tasks: expanded, ownerMap };
    for (const task of sourceTasks) {
      if (!isRecurringScheduledTask(task) || !task.recurrence?.startTime) continue;
      const blockedDates = new Set(
        (task.timelineRecords || [])
          .filter((record) =>
            dates.has(record.scheduledDate) &&
            (record.executionStatus === "scheduled" ||
              record.executionStatus === "completed" ||
              record.executionStatus === "returned_unfinished" ||
              record.executionStatus === "skipped" ||
              record.executionStatus === "cancelled")
          )
          .map((record) => record.scheduledDate)
      );
      if (task.scheduledDate && task.scheduledStart && dates.has(task.scheduledDate)) {
        blockedDates.add(task.scheduledDate);
      }
      for (const date of enumerateRecurrenceDates(task.recurrence, dates)) {
        if (blockedDates.has(date)) continue;
        const occurrenceId = buildRecurrenceOccurrenceId(task.id, date, task.recurrence.startTime);
        expanded.push({
          ...task,
          id: occurrenceId,
          scheduledDate: date,
          scheduledStart: task.recurrence.startTime,
          scheduledEnd: addMinutes(task.recurrence.startTime, task.recurrence.durationMinutes || taskDuration(task)),
          executionStatus: "scheduled",
        } as Task);
        ownerMap.set(occurrenceId, task);
      }
    }
    expanded.sort((a, b) => timeToMinutes(a.scheduledStart) - timeToMinutes(b.scheduledStart));
    return { tasks: expanded, ownerMap };
  }

  function expandExternalCalendarOccurrences(dates: Set<string>) {
    const resizeEdges = new Map<string, { start: boolean; end: boolean }>();
    const expanded: Task[] = [];
    const enabledSources = new Set(externalCalendarSources.filter((source) => source.enabled).map((source) => source.id));
    for (const occurrence of externalCalendarOccurrences) {
      if (!enabledSources.has(occurrence.source_id) || occurrence.status === "cancelled") continue;
      const createdAt = occurrence.start_at || workspaceNow().toISOString();
      if (occurrence.all_day) {
        for (const date of dates) {
          if (date < occurrence.start_date || date > occurrence.end_date) continue;
          const id = `event_occ_external_${occurrence.id}_${date}_all`;
          expanded.push({
            id, title: occurrence.title, dueDate: date, category: "personal", priority: "medium",
            notes: [occurrence.location, occurrence.description].filter(Boolean).join(" · "), goalId: "", completed: false,
            estimatedHours: 0.5, scheduledDate: date, createdAt, updatedAt: createdAt,
          });
          resizeEdges.set(id, { start: false, end: false });
        }
        continue;
      }
      const start = new Date(occurrence.start_at);
      const end = new Date(occurrence.end_at);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) continue;
      const startDate = localIsoDate(start);
      const endDate = localIsoDate(end);
      const time = (value: Date) => `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
      const event: CalendarEvent = {
        id: `external_${occurrence.id}`,
        title: occurrence.title,
        date: startDate,
        startDate,
        endDate,
        startTime: time(start),
        endTime: time(end),
        category: "personal",
        details: [occurrence.location, occurrence.description].filter(Boolean).join(" · "),
        createdAt,
      };
      for (const slice of expandTimedCalendarEvent(event, [...dates])) {
        const id = `event_occ_external_${occurrence.id}_${slice.date}_${slice.startTime.replace(":", "")}`;
        expanded.push({
          id, title: occurrence.title, dueDate: slice.date, category: "personal", priority: "medium",
          notes: event.details, goalId: "", completed: false, estimatedHours: slice.durationMinutes / 60,
          scheduledDate: slice.date, scheduledStart: slice.startTime, scheduledEnd: slice.endTime,
          createdAt, updatedAt: createdAt,
        });
        resizeEdges.set(id, { start: false, end: false });
      }
    }
    return { tasks: expanded, resizeEdges };
  }

  const projectProgressBlocks = data?.projectProgressBlocks;
  const findProgressBlock = (id?: string) => id ? (dataRef.current?.projectProgressBlocks || projectProgressBlocks)?.find((b) => b.id === id) : undefined;
  const progressBlockSpan = (b: { scheduledDate: string; scheduledStart: string; scheduledEndDate?: string; scheduledEnd: string }) =>
    calendarDateTimeSpanMinutes(b.scheduledDate, b.scheduledStart, b.scheduledEndDate || b.scheduledDate, b.scheduledEnd);
  const projectProgressTimeline = useMemo(() => expandProjectProgressBlocks(projectProgressBlocks || [], projects, visibleTimelineDates),
    [projectProgressBlocks, projects, visibleTimelineDates]);

  const explicitVisibleTimeline = useMemo(
    () => expandTimelineRecords(visibleTimelineDates),
    [tasks, visibleTimelineDates],
  );

  const allDayTimelineTasks = useMemo(
    () => expandTaskAllDayRecords(tasks, [...visibleTimelineDates]),
    [tasks, visibleTimelineDates],
  );

  const recurrenceVisibleTimeline = useMemo(() => {
    return expandRecurrenceOccurrences(visibleTimelineDates);
  }, [tasks, visibleTimelineDates]);

  const courseBackgrounds = useMemo(
    () => expandCourseBackgrounds(events, visibleTimelineDates, data?.timetableOverrides),
    [events, visibleTimelineDates, data?.timetableOverrides],
  );

  const courseConflictLayout = useMemo(() => computeCourseConflictLayout(courseBackgrounds), [courseBackgrounds]);

  const eventVisibleTimeline = useMemo(
    () => expandExternalCalendarOccurrences(visibleTimelineDates),
    [externalCalendarOccurrences, externalCalendarSources, visibleTimelineDates],
  );

  const conflictTimelineDates = useMemo(() => {
    const dates = new Set<string>();
    for (const date of visibleTimelineDates) {
      dates.add(addDays(date, -1));
      dates.add(date);
      dates.add(addDays(date, 1));
    }
    return dates;
  }, [visibleTimelineDates]);

  function expandConflictTimelineTasks(dates: Set<string>) {
    return [
      ...expandTimelineRecords(dates).tasks,
      ...expandRecurrenceOccurrences(dates).tasks,
      ...expandExternalCalendarOccurrences(dates).tasks.filter((task) => task.scheduledStart),
      ...expandProjectProgressBlocks(projectProgressBlocks || [], projects, dates),
      ...previewTasks.filter((task) => dates.has(task.scheduledDate || "")),
    ];
  }

  const conflictTimelineTasks = useMemo(
    () => expandConflictTimelineTasks(conflictTimelineDates),
    [tasks, projects, projectProgressBlocks, externalCalendarOccurrences, externalCalendarSources, conflictTimelineDates, previewTasks],
  );

  const expandedVisibleTimelineTasks = useMemo(
    () => [...explicitVisibleTimeline.tasks, ...recurrenceVisibleTimeline.tasks, ...eventVisibleTimeline.tasks.filter((item) => item.scheduledStart), ...projectProgressTimeline].sort((a, b) => timeToMinutes(a.scheduledStart) - timeToMinutes(b.scheduledStart)),
    [explicitVisibleTimeline.tasks, recurrenceVisibleTimeline.tasks, eventVisibleTimeline.tasks, projectProgressTimeline],
  );

  // Record ID → real task resolution map (for operations like project change, note save)
  const recordToTaskMap = useMemo(() => {
    const map = new Map<string, Task>();
    for (const task of tasks) {
      for (const record of (task.timelineRecords || [])) {
        map.set(record.id, task);
      }
    }
    explicitVisibleTimeline.ownerByDisplayId.forEach((task, id) => map.set(id, task));
    return map;
  }, [tasks, explicitVisibleTimeline.ownerByDisplayId]);

  // Record ID → record data map (for operations like uncomplete, toggleDone)
  const recordByIdMap = useMemo(() => {
    const map = new Map<string, TimelineRecord>();
    for (const task of tasks) {
      for (const record of (task.timelineRecords || [])) {
        map.set(record.id, record);
      }
    }
    explicitVisibleTimeline.recordByDisplayId.forEach((record, id) => map.set(id, record));
    return map;
  }, [tasks, explicitVisibleTimeline.recordByDisplayId]);

  const occurrenceToTaskMap = recurrenceVisibleTimeline.ownerMap;

  function resolveOwningTask(taskOrId: Task | string) {
    const id = typeof taskOrId === "string" ? taskOrId : taskOrId.id;
    return occurrenceToTaskMap.get(id) || recordToTaskMap.get(id);
  }

  function isResolvedUnfinished(task: Task) {
    return task.executionStatus === "returned_unfinished" && resolveOwningTask(task)?.completed === true;
  }

  function resolveTimelineRecordId(displayId: string) {
    return explicitVisibleTimeline.sourceIdByDisplayId.get(displayId) || displayId;
  }

  const placementPreviewTask = useMemo(
    () => mobilePlacement && data ? shelfTask(data, mobilePlacement.taskId, mobilePlacement.subtask)
      : placementPreview ? tasks.find((task) => task.id === placementPreview.taskId) : undefined,
    [data, mobilePlacement, placementPreview, tasks],
  );

  // Real scheduled tasks for current timeline date, expanded from timelineRecords.
  // Each timeline record becomes a virtual Task with id = record.id.
  // Previews are appended but not in data.tasks yet.
  const scheduledTasks = useMemo(
    () => {
      const expanded = expandedVisibleTimelineTasks.filter((task) => dailyTimelineDates.includes(task.scheduledDate || ""));
      const virtual = previewTasks.filter((task) => dailyTimelineDates.includes(task.scheduledDate || ""));
      return [...expanded, ...virtual].sort((a, b) => timeToMinutes(a.scheduledStart) - timeToMinutes(b.scheduledStart));
    },
    [expandedVisibleTimelineTasks, dailyTimelineDates, previewTasks],
  );
  // Measure daily canvas width for conflict layout.
  // Must be placed AFTER scheduledTasks declaration (above) so it can
  // safely reference scheduledTasks in its dependency array.
  useLayoutEffect(() => {
    const el = timelineCanvasRef.current;
    if (!el || timelineView !== "daily") return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setDailyCanvasWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [timelineView, selectedDate, scheduledTasks, workspaceSuspended]);

  const todayCandidates = useMemo(
    () => tasks.filter((task) => {
      if (isArchivedProjectTask(task, archivedIds)) return false;
      if (task.completed) return false;
      const lane = getExecutionLane(task);
      if (lane === "queued") return false;
      const hasActiveSchedule = (task.timelineRecords || []).some((r) => r.executionStatus === "scheduled") || Boolean(task.scheduledDate);
      if (hasActiveSchedule) return false;
      if (hasRecurrenceOccurrenceOnDate(task, today)) return false;
      return task.plannedForDate === today;
    }).sort((a, b) => (a.order || 0) - (b.order || 0)),
    [tasks, today, archivedIds]
  );
  const dailyCapacityRisk = useMemo(() => {
    const start = timeToMinutes(settings?.scheduleDayStartTime || "08:00");
    const end = timeToMinutes(settings?.dayEndTime || "22:00");
    const scheduledMinutes = scheduledTasks
      .filter((task) => !task.fixedCourse && task.scheduledDate === today && !task.id.startsWith("preview_"))
      .reduce((total, task) => total + taskDuration(task), 0);
    const availableMinutes = Math.max(end - start - scheduledMinutes, 0);
    const demandMinutes = todayCandidates.reduce((total, task) => total + taskDuration(task), 0);
    const ratio = availableMinutes > 0 ? demandMinutes / availableMinutes : demandMinutes > 0 ? 2 : 0;
    return {
      availableMinutes,
      demandMinutes,
      level: ratio > 1 ? "high" as const : ratio >= 0.8 ? "medium" as const : "comfortable" as const,
    };
  }, [settings?.scheduleDayStartTime, settings?.dayEndTime, scheduledTasks, todayCandidates, today]);
  const completedCandidates = useMemo(
    () => tasks.filter((task) => task.completed && (
      Boolean(task.plannedForDate && task.plannedForDate <= today)
      || task.scheduledDate === today
      || (task.timelineRecords || []).some((record) => record.scheduledDate === today && record.executionStatus === "completed")
    )).sort((a, b) => (a.order || 0) - (b.order || 0)),
    [tasks, today]
  );
  // Memoize by snapped slot, independently of pointer motion inside it.
  const movingId = resizePreview?.taskId || (drag?.kind === "block" ? drag.taskId : "");
  const slotTime = resizePreview?.start || (drag && !drag.outsideTimeline && !allDayDragDate ? hoverSlot : "");
  const slotDate = resizePreview?.startDate || dragTargetDateRef.current || timelineWindowAnchorDate;
  const slotDuration = resizePreview ? clockTimeSpanMinutes(resizePreview.start, resizePreview.end) : drag?.duration || 0;
  const slotPreview = useMemo(() => {
    if (!slotTime || !slotDuration) return null;
    const overlap = scheduleOverlap(scheduledTasks, slotDate, slotTime, slotDuration, movingId);
    return { overlap, task: { id: resizePreview ? movingId : "__moving__", scheduledDate: slotDate,
      scheduledStart: slotTime, scheduledEnd: addMinutes(slotTime, slotDuration) } as Task };
  }, [slotTime, slotDate, slotDuration, movingId, Boolean(resizePreview), scheduledTasks]);
  const conflictDraftDate = dragCreate?.committed ? dragCreate.date : undefined;
  const conflictDraftStart = dragCreate?.committed ? dragCreate.startMinutes : undefined;
  const conflictDraftEnd = dragCreate?.committed ? dragCreate.endMinutes : undefined;
  // Conflict layout: maps taskId → { index, count } for overlapping tasks
  const { conflictLayout, conflictGroups } = useMemo(() => {
    const groups = new Map<string, string[]>();
    const map = new Map<string, { index: number; count: number }>();
    if (timelineView !== "month") {
      const byDate = new Map<string, Task[]>();
      for (const task of slotPreview ? [...scheduledTasks, slotPreview.task] : scheduledTasks) {
        if (task.fixedCourse || (slotPreview && task !== slotPreview.task && task.id === movingId)) continue;
        const date = task.scheduledDate || "";
        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date)!.push(task);
      }
      if (conflictDraftDate !== undefined && conflictDraftStart !== undefined && conflictDraftEnd !== undefined) {
        const draftTask = { id: "__timeline_draft__", scheduledDate: conflictDraftDate, scheduledStart: minutesToTime(conflictDraftStart), scheduledEnd: minutesToTime(conflictDraftEnd) } as Task;
        const group = byDate.get(conflictDraftDate) || [];
        byDate.set(conflictDraftDate, [...group, draftTask]);
      }
      for (const [, group] of byDate) computeConflictLayout(group, Infinity, groups).forEach((v, k) => map.set(k, v));
    }
    return { conflictLayout: map, conflictGroups: groups };
  }, [timelineView, scheduledTasks, slotPreview, movingId, conflictDraftDate, conflictDraftStart, conflictDraftEnd]);
  const draftConflictStyle = (state: NonNullable<DragCreateState>, view: TimelineView) => {
    const style = computeConflictStyle("__timeline_draft__", conflictLayout, state.width, state.left, view === "weekly" ? 3 : 4, view);
    return style ? { left: style.left, width: style.width } : { left: state.left, width: state.width };
  };

  const unscheduledShelfTasks = useMemo(() => tasks.filter((task) =>
    !isArchivedProjectTask(task, archivedIds) && !task.completed && !hasActiveTaskSchedule(task) && !hasRecurrenceOccurrenceOnDate(task, today)
  ), [tasks, today, archivedIds]);
  const filters = settings?.savedTaskFilters ?? [];
  const activeFilter = !productDemo && !shelfView ? filters.find(f => f.id === filterId) : undefined;
  const activeIntent = !productDemo && !shelfView && !activeFilter && intent !== "all" ? intent : undefined;
  const visibleCandidates = useMemo(() => {
    const tomorrow = addDays(today, 1);
    const candidateTasks = productDemo ? (showCompletedCandidates ? [...todayCandidates, ...completedCandidates] : todayCandidates) :
      tasks.filter(task => {
        if (!showCompletedCandidates && task.completed) return false;
        if (activeFilter) return matchesSavedTaskFilter(task, activeFilter, today, tomorrow, shelfNow);
        if (activeIntent && taskIntent(task, today, tomorrow) !== activeIntent) return false;
        if (showScheduledCandidates && (activeIntent || intent === "all" || shelfView)) return true;
        const scheduled = shelfView ? hasActiveTaskSchedule(task) : hasPendingReservation(task, today, shelfNow);
        return !scheduled && !hasRecurrenceOccurrenceOnDate(task, today);
      });
    return candidateTasks.filter(task => !isArchivedProjectTask(task, archivedIds))
      .sort((first, second) => (first.order || 0) - (second.order || 0));
  }, [tasks, today, todayCandidates, completedCandidates, showScheduledCandidates, showCompletedCandidates, archivedIds, activeFilter, shelfView, activeIntent, intent, shelfNow]);
  function focusCandidateSchedule(schedule: CandidateScheduleSummary) {
    setCompactExecuteView("schedule");
    setTimelineView("daily");
    setSelectedDate(schedule.date);
    requestTimelineFocus({ date: schedule.date, startTime: schedule.startTime, source: "schedule" });
  }
  const headerTask = useMemo(
    () => timerTask || todayCandidates.find((task) => task.workflowStatus === "doing") || todayCandidates[0] || null,
    [timerTask, todayCandidates],
  );
  const headerProject = useMemo(
    () => headerTask?.projectId ? projects.find((project) => String(project.id) === String(headerTask.projectId)) || null : null,
    [headerTask, projects],
  );
  const executeStats = useMemo(() => {
    const planned = tasks.filter((task) => !task.completed && task.plannedForDate === today);
    const scheduled = planned.filter((task) =>
      (task.timelineRecords || []).some((r) => r.scheduledDate === today && r.executionStatus === "scheduled") ||
      Boolean(task.scheduledDate === today && task.scheduledStart) ||
      hasRecurrenceOccurrenceOnDate(task, today)
    );
    const scheduledHours = scheduled.reduce((sum, task) => {
      const active = (task.timelineRecords || []).find((r) => r.scheduledDate === today && r.executionStatus === "scheduled");
      if (active) return sum + clockTimeSpanMinutes(active.scheduledStart, active.scheduledEnd) / 60;
      if (task.scheduledDate === today && task.scheduledStart) {
        return sum + clockTimeSpanMinutes(task.scheduledStart, task.scheduledEnd || addMinutes(task.scheduledStart, taskDuration(task))) / 60;
      }
      if (isRecurringScheduledTask(task) && task.recurrence?.startTime && task.recurrence.durationMinutes && hasRecurrenceOccurrenceOnDate(task, today)) {
        return sum + task.recurrence.durationMinutes / 60;
      }
      return sum;
    }, 0);
    const totalHours = planned.reduce((sum, task) => sum + (task.estimatedHours || 0.5), 0);
    return { planned, scheduled, scheduledHours, totalHours };
  }, [tasks, today]);

  function projectName(task: Task) {
    const realTask = resolveOwningTask(task) || task;
    return projects.find((project) => String(project.id) === String(realTask.projectId || ""))?.title || "未归属";
  }

  function projectSnapshot(list: Project[], title: string, color = PROJECT_COLOR_PRESETS[0]) {
    const cleanTitle = title.trim();
    const existing = list.find((project) => project.title.toLowerCase() === cleanTitle.toLowerCase());
    if (existing) return { projectId: existing.id, projects: list, created: false };
    const project = makeProject({ ...defaultForm("project"), title: cleanTitle, projectColor: color });
    return { projectId: project.id, projects: [...list, project], created: true };
  }

  function updateTask(taskId: string, patch: Partial<Task>) {
    const current = dataRef.current;
    if (!current) return;
    const existing = current.tasks.find((task) => task.id === taskId);
    const durationChanged = existing && patch.estimatedHours !== undefined && patch.estimatedHours !== existing.estimatedHours;
    const projectChanged = existing && Object.prototype.hasOwnProperty.call(patch, "projectId") && patch.projectId !== existing.projectId;
    const titleChanged = existing && typeof patch.title === "string" && patch.title !== existing.title;
    const inferredAt = workspaceNow().toISOString();
    const nextProfile = current.aiProfile || buildAiProfile(current);
    let updatedTask: Task | undefined;
    const next = {
      ...current,
      aiProfile: {
        ...nextProfile,
        feedback: {
          ...nextProfile.feedback,
          durationCorrections: nextProfile.feedback.durationCorrections + (durationChanged ? 1 : 0),
          projectCorrections: nextProfile.feedback.projectCorrections + (projectChanged ? 1 : 0),
          assignmentUndos: nextProfile.feedback.assignmentUndos + (projectChanged && existing?.aiInference?.project && !patch.projectId ? 1 : 0),
        },
      },
      tasks: current.tasks.map((task) => {
        if (task.id !== taskId) return task;
        const durationInference = durationChanged
          ? { minutes: Math.max(15, Math.round(Number(patch.estimatedHours) * 60)), confidence: 1, source: "user" as const, inferredAt, modelVersion: "user", userOverridden: true }
          : titleChanged && !task.aiInference?.duration?.userOverridden ? undefined : task.aiInference?.duration;
        const projectInference = projectChanged
          ? { projectId: patch.projectId || "", confidence: 1, source: "user" as const, inferredAt, modelVersion: "user", userOverridden: true }
          : titleChanged && !task.aiInference?.project?.userOverridden ? undefined : task.aiInference?.project;
        updatedTask = {
          ...task,
          ...patch,
          aiInference: durationInference || projectInference
            ? { duration: durationInference, project: projectInference }
            : undefined,
          updatedAt: inferredAt,
        };
        return updatedTask;
      })
    };
    const updated = typeof patch.completed === "boolean" ? setTaskCompletion(next, taskId, patch.completed, inferredAt) : next;
    const saving = saveTaskOperation(updated, typeof patch.completed === "boolean" && patch.completed !== existing?.completed
      ? (patch.completed ? "complete" : "reopen") : "edit");
    if (titleChanged && updatedTask) void enrichTaskInBackground(updatedTask);
    return saving;
  }

  /** Delete a subtask by ID — uses dataRef.current to avoid stale-closure races. */
  function markSubtaskPlanned(subtasks: Subtask[] | undefined, subtaskId: string, plannedTaskId: string): Subtask[] {
    return (subtasks || []).map((subtask) => {
      const nested = subtask.subtasks ? markSubtaskPlanned(subtask.subtasks, subtaskId, plannedTaskId) : subtask.subtasks;
      if (subtask.id === subtaskId) return { ...subtask, plannedTaskId, subtasks: nested };
      return nested === subtask.subtasks ? subtask : { ...subtask, subtasks: nested };
    });
  }

  function hasLinkedSubtask(subtasks: Subtask[] | undefined, plannedTaskId: string): boolean {
    return Boolean(subtasks?.some((node) => node.plannedTaskId === plannedTaskId || hasLinkedSubtask(node.subtasks, plannedTaskId)));
  }

  function shelfTask(snapshot: PlannerData, taskId: string, subtask?: ShelfSubtask): Task | undefined {
    const task = snapshot.tasks.find((item) => item.id === taskId);
    if (!task || !subtask) return task;
    const node = findSubtaskInTree(task.subtasks || [], subtask.id);
    if (!node || node.completed || node.done) return;
    const linked = snapshot.tasks.find((item) => item.id === node.plannedTaskId && item.parentTaskId === task.id);
    if (linked) return linked;
    if (!node.plannedTaskId) {
      const legacy = snapshot.tasks.filter((item) => item.parentTaskId === task.id && item.title === node.title
        && !item.completed && !hasLinkedSubtask(task.subtasks, item.id));
      if (legacy.length === 1) return legacy[0];
    }
    const now = workspaceNow().toISOString();
    return {
      ...task, id: subtask.draftTaskId, title: node.title, dueDate: node.dueDate || task.dueDate, parentTaskId: task.id, subtasks: [],
      completed: false, completedAt: undefined, workflowStatus: "backlog", order: Date.now(),
      recurrence: undefined, timelineRecords: [], plannedForDate: undefined, executionLane: undefined,
      scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: undefined,
      createdAt: now, updatedAt: now,
    };
  }

  function canScheduleShelfTask(task: Task, date: string, replaceLegacyAllDay = false) {
    return !task.completed && !isEventDisplayTask(task)
      && (replaceLegacyAllDay || !hasActiveTaskSchedule(task)) && !hasRecurrenceOccurrenceOnDate(task, date);
  }

  function commitShelfSchedule(taskId: string, date: string, startTime: string, options: { subtask?: ShelfSubtask; moveLegacyAllDay?: boolean; durationMinutes?: number } = {}): TimelineRecord | undefined {
    const current = dataRef.current;
    if (!current) return;
    const { subtask, moveLegacyAllDay, durationMinutes: explicitDuration } = options;
    const task = shelfTask(current, taskId, subtask);
    if (!task || task.completed) return;
    const replaceLegacyAllDay = moveLegacyAllDay && isAllDayTask(task)
      && (!task.executionStatus || task.executionStatus === "scheduled");
    if (!canScheduleShelfTask(task, date, replaceLegacyAllDay)) return;
    const durationMinutes = explicitDuration ? Math.max(SLOT_MINUTES, Math.min(1440, explicitDuration)) : taskDuration(task);
    const record = startTime ? createScheduledRecord(task, date, startTime, durationMinutes) : {
      id: uid("record"), taskId: task.id, scheduledDate: date, scheduledStart: "", scheduledEnd: "",
      executionStatus: "scheduled" as const, createdAt: workspaceNow().toISOString(),
    };
    const nextTask: Task = {
      ...task, plannedForDate: date, executionLane: undefined,
      ...(replaceLegacyAllDay ? { scheduledDate: undefined, executionStatus: undefined } : {}),
      timelineRecords: [...(task.timelineRecords || []), record],
      updatedAt: record.createdAt,
    };
    const nextTasks = current.tasks.map((item) => {
      if (item.id === task.id) return nextTask;
      if (subtask && item.id === taskId) {
        return { ...item, subtasks: markSubtaskPlanned(item.subtasks, subtask.id, task.id), updatedAt: record.createdAt };
      }
      return item;
    });
    if (subtask && task.id === subtask.draftTaskId) nextTasks.push(nextTask);
    const next = { ...current, tasks: nextTasks };
    preserveTimelineViewportOnNextDataChange();
    void saveTaskOperation(next, "schedule", { title: task.title, slot: startTime ? { id: record.id, date, start: startTime, minutes: durationMinutes } : undefined, toast: lang === "zh" ? "已安排" : "Scheduled" });
    return record;
  }

  function beginCandidateSubtaskDrag(event: React.PointerEvent, parentTask: Task, subtaskId: string) {
    event.stopPropagation();
    const current = dataRef.current;
    if (!current) return;
    const subtask = { id: subtaskId, draftTaskId: uid("task") };
    const task = shelfTask(current, parentTask.id, subtask);
    if (task) beginShelfDrag(event, task, "candidate", {
      allowCandidateReorder: false,
      onSchedule: (date, startTime) => { commitShelfSchedule(parentTask.id, date, startTime, { subtask }); },
    });
  }

  function beginViewTouchScheduleDrag(event: React.PointerEvent, task: Task, subtaskId?: string) {
    if (subtaskId) beginCandidateSubtaskDrag(event, task, subtaskId);
    else beginShelfDrag(event, task, "candidate", {
      allowCandidateReorder: false,
      dragElement: (event.target as HTMLElement).closest<HTMLElement>(".df-task-block") || undefined,
    });
  }

  function openShelfTaskPlacement(task: Task) {
    const schedule = candidateScheduleSummary(task, today);
    if (schedule) {
      if (mobileExecution) closeCandidateDrawer();
      focusCandidateSchedule(schedule);
      return;
    }
    if (mobileExecution) void startMobilePlacement(task.id);
    else openTaskEdit(task);
  }

  async function openShelfSubtaskPlacement(task: Task, subtaskId: string) {
    const subtask = { id: subtaskId, draftTaskId: uid("task") };
    if (mobileExecution) { await startMobilePlacement(task.id, subtask); return; }
    const startTime = await dialog.prompt(lang === "zh" ? `安排到 ${timelineDate} 的几点？（HH:MM）` : `Schedule on ${timelineDate} at what time? (HH:MM)`, "09:00");
    if (startTime && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(startTime.trim())) {
      commitShelfSchedule(task.id, timelineDate, startTime.trim(), { subtask });
    }
  }

  function redoIntent(replay = intentRedo.current.at(-1)) {
    const current = dataRef.current;
    if (!current || !replay || replay !== intentRedo.current.at(-1)) return;
    intentRedo.current.pop();
    const next = replay(current, taskOperationsRef.current, workspaceNow().toISOString());
    if (next === current) {
      intentRedo.current = [];
      return showToast(lang === "zh" ? "任务已变化，无法重做" : "Task changed. Cannot redo.");
    }
    void saveTaskOperation(next, "edit", { redo: true, toast: lang === "zh" ? "已重做" : "Redone" });
  }

  function moveIntent(id: string, target: Intent) {
    const current = dataRef.current;
    if (!current) return;
    const next = setIntentDate(current, id, intentDate(target, todayIso()), workspaceNow().toISOString());
    void saveTaskOperation(next, "edit", {
      toast: (lang === "zh" ? "计划日期 · " : "Planned date · ") + intentLabel(target, lang),
    });
  }

  function reorderTodayCandidate(dragId: string, targetId: string, position: "before" | "after") {
    if (!dragId || !targetId || dragId === targetId) return;
    const current = dataRef.current;
    if (!current) return;
    const sourceId = resolveOwningTask(dragId)?.id || dragId;
    const destinationId = resolveOwningTask(targetId)?.id || targetId;
    const visibleIds = visibleCandidates
      .filter((task) => !isEventDisplayTask(task))
      .map((task) => resolveOwningTask(task)?.id || task.id);
    const next = reorderTodayCandidates(current, visibleIds, sourceId, destinationId, position, groupByProject);
    if (next !== current) void saveTaskOperation(next, "reorder", { title: resolveOwningTask(sourceId)?.title });
  }

  function moveTodayCandidateToProjectGroup(taskId: string, projectId: string | undefined) {
    const sourceId = resolveOwningTask(taskId)?.id || taskId;
    updateTask(sourceId, { projectId });
  }

  function deleteSubtaskById(subtaskId: string) {
    const current = dataRef.current;
    if (!current) return;
    let found = false;
    const nextTasks = current.tasks.map((task) => {
      if (!findSubtaskInTree(task.subtasks || [], subtaskId)) return task;
      found = true;
      return { ...task, subtasks: removeSubtaskFromTree(task.subtasks || [], subtaskId), updatedAt: workspaceNow().toISOString() };
    });
    if (!found) return;
    void saveTaskOperation({ ...current, tasks: nextTasks }, "edit");
  }

  /** Update a specific TimelineRecord by recordId. Finds the owning task. */
  function updateTimelineRecord(recordId: string, patch: Partial<TimelineRecord>) {
    const current = dataRef.current;
    if (!current) return;
    const sourceRecordId = resolveTimelineRecordId(recordId);
    void saveTaskOperation({
      ...current,
      tasks: current.tasks.map((task) => {
        const records = task.timelineRecords;
        if (!records) return task;
        const idx = records.findIndex((r) => r.id === sourceRecordId);
        if (idx === -1) return task;
        const updated = [...records];
        updated[idx] = { ...updated[idx], ...patch };
        return { ...task, timelineRecords: updated, updatedAt: workspaceNow().toISOString() };
      }),
    }, "reschedule");
  }

  function toggleTaskDone(taskId: string) {
    const current = dataRef.current;
    if (!current) return;
    const occurrenceMeta = parseRecurrenceOccurrenceId(taskId);
    if (occurrenceMeta) {
      const realTask = current.tasks.find((task) => task.id === occurrenceMeta.taskId);
      if (!realTask) return;
      const recurrence = realTask.recurrence;
      if (!recurrence?.startTime) return;
      const existing = realTask.timelineRecords?.find(record => matchesOccurrence(record, occurrenceMeta.scheduledDate, occurrenceMeta.scheduledStart));
      if (existing) { toggleTaskDone(existing.id); return; }
      const duration = recurrence.durationMinutes || taskDuration(realTask);
      const completedRecord: TimelineRecord = {
        id: `${realTask.id}_rec_done_${occurrenceMeta.scheduledDate}_${occurrenceMeta.scheduledStart}`.replace(/[^a-zA-Z0-9_:-]/g, "_"),
        taskId: realTask.id,
        scheduledDate: occurrenceMeta.scheduledDate,
        scheduledStart: occurrenceMeta.scheduledStart,
        ...calculateTimelineRecordEnd(occurrenceMeta.scheduledDate, occurrenceMeta.scheduledStart, duration),
        executionStatus: "completed",
        createdAt: workspaceNow().toISOString(),
      };
      void saveTaskOperation({
        ...current,
        tasks: current.tasks.map((task) => task.id === realTask.id
          ? { ...task, timelineRecords: [...(task.timelineRecords || []), completedRecord], updatedAt: completedRecord.createdAt }
          : task),
      }, "complete");
      if (drawerOpen && editingOccurrence?.taskId === realTask.id && editingOccurrence.scheduledDate === occurrenceMeta.scheduledDate) {
        setEditingRecordId(completedRecord.id);
        setEditingOccurrence(null);
      }
      return;
    }

    const sourceRecordId = resolveTimelineRecordId(taskId);
    const owner = current.tasks.find((task) => task.id === sourceRecordId || task.timelineRecords?.some((record) => record.id === sourceRecordId));
    if (!owner) return;
    const record = owner.timelineRecords?.find((item) => item.id === sourceRecordId);
    const next = toggleTaskCompletion(current, sourceRecordId, workspaceNow().toISOString());
    if (next === current) return;
    void saveTaskOperation(next, (record ? record.executionStatus === "completed" : owner.completed) ? "reopen" : "complete");
  }

  useEffect(() => {
    if (!completingTaskIds.size) return;
    const visibleIds = new Set(visibleCandidates.map((task) => task.id));
    setCompletingTaskIds((current) => {
      const next = new Set([...current].filter((id) => !showCompletedCandidates && visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [completingTaskIds, visibleCandidates, showCompletedCandidates]);

  function toggleCandidateTaskDone(task: Task) {
    if (task.completed || showCompletedCandidates || isEventDisplayTask(task)) {
      toggleTaskDone(task.id);
      return;
    }
    if (completionHandlesRef.current.has(task.id)) return;

    setCompletingTaskIds((current) => new Set(current).add(task.id));
    completionHandlesRef.current.set(task.id, null);
    const handle = scheduleMotionCommit(() => {
      completionHandlesRef.current.delete(task.id);
      setCompletingTaskIds((current) => {
        if (!current.has(task.id)) return current;
        const next = new Set(current);
        next.delete(task.id);
        return next;
      });
      toggleTaskDone(task.id);
    }, MOTION.complete + 80);
    if (completionHandlesRef.current.has(task.id)) completionHandlesRef.current.set(task.id, handle);
  }

  function deleteTaskById(taskId: string) {
    const current = dataRef.current;
    if (!current) return;
    // Check if this is a recurrence occurrence
    const occurrenceMeta = parseRecurrenceOccurrenceId(taskId);
    if (occurrenceMeta) {
      const realTask = occurrenceToTaskMap.get(taskId);
      if (!realTask) return;
      // Cancel this occurrence instead of deleting the whole task
      const now = workspaceNow().toISOString();
      void saveTaskOperation({
        ...current,
        tasks: current.tasks.map((task) => {
          if (task.id !== realTask.id) return task;
          const records = task.timelineRecords || [];
          const hasExisting = records.some((record) => matchesOccurrence(record, occurrenceMeta.scheduledDate, occurrenceMeta.scheduledStart));
          return {
            ...task,
            timelineRecords: hasExisting
              ? records.map((record) =>
                  matchesOccurrence(record, occurrenceMeta.scheduledDate, occurrenceMeta.scheduledStart)
                    ? { ...record, executionStatus: "cancelled" as const }
                    : record
                )
              : [...records, createOccurrenceExceptionRecord(task, occurrenceMeta.scheduledDate, occurrenceMeta.scheduledStart, "cancelled")],
            updatedAt: now,
          };
        }),
      }, "unschedule");
      showToast(t(lang, "toast.cancelledPlan"));
      return;
    }
    // Check if this is a timeline record
    const sourceRecordId = resolveTimelineRecordId(taskId);
    const realTask = current.tasks.find((task) => task.timelineRecords?.some((record) => record.id === sourceRecordId));
    if (realTask) {
      const remainingRecords = (realTask.timelineRecords || []).filter((r) => r.id !== sourceRecordId);
      // A missing intent (Later) does not imply a disposable task.
      const nextTasks = current.tasks.map(task => task === realTask
        ? { ...task, timelineRecords: remainingRecords, updatedAt: workspaceNow().toISOString() }
        : task);
      void saveTaskOperation({ ...current, tasks: nextTasks }, "unschedule");
      showToast(t(lang, "toast.cancelledPlan"));
      return;
    }
    // Regular task deletion
    const deletedTask = current.tasks.find((task) => task.id === taskId);
    if (!deletedTask) return;
    void saveTaskOperation({ ...current, tasks: current.tasks.filter((task) => task.id !== taskId) }, "delete", { title: deletedTask.title });
  }

  function getTemplateIntervals(day: string, currentTasks = tasks) {
    const dateRange = new Set([addDays(day, -1), day]);
    const recurrence = expandRecurrenceOccurrences(dateRange, currentTasks).tasks.map((task) => ({ ...task, timelineRecords: undefined }));
    const external = expandExternalCalendarOccurrences(new Set([day])).tasks.map((task) =>
      task.scheduledStart ? task : { ...task, scheduledStart: "00:00", scheduledEnd: "00:00" });
    const toInterval = (items: Task[], kind: "task" | "event") => items.flatMap((task) =>
      scheduledTaskIntervalsOnDate([task], day).map((interval) => ({
        ...interval,
        title: task.title,
        kind,
        startTime: minutesToTime(interval.start),
        endTime: interval.end === 24 * 60 ? "24:00" : minutesToTime(interval.end),
      })),
    );
    const courseIntervals = expandCourseBackgrounds(events, [day], dataRef.current?.timetableOverrides).flatMap((course) => {
      if (!course.scheduledStart || !course.scheduledEnd) return [];
      const start = timeToMinutes(course.scheduledStart);
      const rawEnd = course.scheduledEnd === "00:00" ? 24 * 60 : timeToMinutes(course.scheduledEnd);
      const end = rawEnd > start ? rawEnd : 24 * 60;
      return [{ start, end, title: course.title, kind: "course" as const, startTime: course.scheduledStart, endTime: course.scheduledEnd }];
    });
    return [...toInterval([...currentTasks, ...recurrence], "task"), ...toInterval(external, "event"), ...courseIntervals];
  }

  async function applyTemplateToDate(date: string, periods: TemplatePeriod[]) {
    const panel = workspacePanelRef.current;
    const workspace = loadedWorkspaceKeyRef.current;
    const { prepareTemplateSchedule } = await import("./utils/scheduleTemplates");
    const snapshot = dataRef.current;
    if (!snapshot || date < todayIso() || workspacePanelRef.current !== panel || loadedWorkspaceKeyRef.current !== workspace) return;
    const { tasks: createdTasks, notice } = prepareTemplateSchedule(date, periods, day => getTemplateIntervals(day, snapshot.tasks), lang,
      (title, dueDate, duration) => makeTask({ ...defaultForm("task"), title, dueDate, estimatedHours: duration / 60 }),
      createScheduledRecord);
    if (!createdTasks.length) return;
    await saveTaskOperation({ ...snapshot, tasks: [...snapshot.tasks, ...createdTasks] }, "schedule");
    if (workspace !== loadedWorkspaceKeyRef.current || workspacePanelRef.current !== panel) return;
    setScheduleTemplateOpen(false);
    const firstRecord = createdTasks[0].timelineRecords[0];
    locateTaskOnTimeline(date, firstRecord.scheduledStart, firstRecord.id);
    showToast(notice);
  }

  function batchUpdateTasks(updates: { taskId: string; patch: Partial<Task> }[]) {
    if (!data || updates.length === 0) return;
    const map = new Map(updates.map((u) => [u.taskId, u.patch]));
    void saveTaskOperation({
      ...data,
      tasks: data.tasks.map((task) => {
        const p = map.get(task.id);
        return p ? { ...task, ...p, updatedAt: workspaceNow().toISOString() } : task;
      }),
    });
  }

  function updateProject(projectId: string, patch: Partial<Project>) {
    const current = dataRef.current;
    if (!current) return;
    void saveTaskOperation({
      ...current,
      projects: current.projects.map((project) => project.id === projectId ? { ...project, ...patch, updatedAt: workspaceNow().toISOString() } : project)
    }, "edit", { toast: lang === "zh" ? "已更新项目" : "Project updated" });
  }

  function completeProject(projectId: string) {
    if (!data) return;
    const result = validateProjectCompletion(projectId, data.tasks);
    if (!result.ok) {
      showToast(lang === "zh" ? "请先完成项目下所有任务" : "Complete every task in this project first");
      return;
    }
    updateProject(projectId, { completed: true });
  }

  function showNotice(notice: Omit<NonNullable<typeof toast>, "id">) {
    setToast({ ...notice, id: uid("toast") });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(dismissToast, notice.action ? 5000 : 2600);
  }

  function showToast(message: string, kind?: "delete" | "candidate") {
    showNotice({ message, deletionId: kind === "delete" ? uid("deleted") : undefined, candidateFeedback: kind === "candidate" });
  }

  function showUndoToast(message: string, label: string, onUndo: () => void, candidateFeedback = false) {
    showNotice({ message, candidateFeedback, action: { label, undo: true, onClick: onUndo } });
  }

  function showToastWithAction(message: string, label: string, onAction: () => void) {
    showNotice({ message, action: { label, onClick: onAction } });
  }

  function dismissToast() {
    setToast(null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
  }

  function focusQuickAddForProject(projectId: string) {
    if (compactLayout) return openQuickTaskAdd(projectId);
    setQuickProjectId(projectId === "__unassigned__" ? "" : projectId);
    setQuickProjectOpen(false);
    window.requestAnimationFrame(() => quickCandidateInputRef.current?.focus());
  }

  function quickAddTask(sample = quickCandidateInputRef.current?.dataset.taskExampleValue, addToToday = true) {
    let title = quickTitle.trim() || sample || "";
    if (!data || !title) return;
    const defaults = activeFilter && defaultsForSavedTaskFilter(activeFilter, todayIso());
    let targetDate = defaults ? defaults.plannedForDate : activeIntent ? intentDate(activeIntent, todayIso()) : undefined;
    const yearMatch = addToToday ? title.match(/^\/(\d{4})\s+/) : null;
    if (yearMatch) {
      const year = parseInt(yearMatch[1], 10);
      if (year >= 2000 && year <= 2100) {
        title = title.replace(yearMatch[0], "").trim();
        const currentDateObj = new Date(`${selectedDate}T00:00:00`);
        const month = currentDateObj.getMonth();
        const day = Math.min(currentDateObj.getDate(), daysInMonth(year, month));
        targetDate = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        setSelectedDate(targetDate);
      }
    }
    if (!title.trim()) return;
    const task = makeSmartTask({
      ...defaultForm("task"),
      title,
      projectId: quickProjectId || (projects.find(p => p.id === defaults?.projectId)?.id ?? ""),
      ...(defaults?.priority && { priority: defaults.priority }),
    });
    const createdTask: Task = addToToday ? { ...task, plannedForDate: targetDate, executionLane: "candidate", order: Date.now() } : task;
    void saveTaskOperation({ ...data, tasks: [...data.tasks, createdTask] }, "create");
    void enrichTaskInBackground(createdTask);
    if (!compactLayout) setQuickTitle("");
    setQuickAddOpen(false);
    const inferredProject = !quickProjectId && !defaults?.projectId && task.projectId ? projects.find((project) => project.id === task.projectId) : undefined;
    if (inferredProject) {
      window.setTimeout(() => showUndoToast(
        lang === "zh" ? `已估时 ${Math.round((task.estimatedHours || 0.5) * 60)} 分钟，并归入「${inferredProject.title}」` : `Estimated ${Math.round((task.estimatedHours || 0.5) * 60)} min and assigned to “${inferredProject.title}”`,
        lang === "zh" ? "撤销归属" : "Undo assignment",
        () => updateTask(task.id, { projectId: undefined }),
        addToToday,
      ), 0);
    } else {
      showToast(lang === "zh" ? `已添加任务 · 预计 ${Math.round((task.estimatedHours || 0.5) * 60)} 分钟` : `Task added · ${Math.round((task.estimatedHours || 0.5) * 60)} min`, addToToday ? "candidate" : undefined);
    }
  }

  function finishMobileQuickAdd(more = false, sample?: string) {
    const title = quickTitle.trim() || (!more && mobileQuickAddKind === "task" ? sample || "" : "");
    if (!data || (mobileQuickAddKind === "habit" && !habitsEnabled) || (!title && (!more || mobileQuickAddKind === "habit"))) return;
    if (!more && mobileQuickAddKind === "task") {
      if (mobileQuickAddDate) {
        createAllDayTask(title, mobileQuickAddDate, quickProjectId);
        setQuickAddOpen(false);
        return;
      }
      quickAddTask(title, !mobileQuickAddFromProjectTree);
      return;
    }
    setQuickAddOpen(false);
    if (more && mobileQuickAddKind !== "habit") {
      openAdd(mobileQuickAddKind === "project" ? "project" : "task");
      if (mobileQuickAddKind === "task") setMobileQuickAddDate(mobileQuickAddDate);
      setForm((current) => ({ ...current, title, ...(mobileQuickAddKind === "project" ? { projectColor: quickProjectColor } : { projectId: quickProjectId, ...(mobileQuickAddDate ? { dueDate: mobileQuickAddDate } : {}) }) }));
    } else if (mobileQuickAddKind === "project") {
      const project = makeProject({ ...defaultForm("project"), title, projectColor: quickProjectColor });
      void saveTaskOperation({ ...data, projects: [...data.projects, project] }, "create");
      showToast(lang === "zh" ? "项目已创建" : "Project created");
    } else if (mobileQuickAddKind === "habit") {
      const now = workspaceNow().toISOString();
      const habit: Habit = { id: uid("habit"), title, projectId: quickProjectId || undefined, defaultDurationMinutes: mobileQuickHabitMinutes, frequencyRule: "daily", activeWeekdays: [1, 2, 3, 4, 5], order: Date.now(), createdAt: now, updatedAt: now };
      if (more) {
        setNewHabitDraft(habit);
        setEditingHabitId(habit.id);
        setHabitPanel("detail");
      } else {
        void saveTaskOperation({ ...data, habits: [...(data.habits || []), habit] }, "create", {
          title, toast: lang === "zh" ? "习惯已创建" : "Habit created",
        });
      }
    }
  }

  /** Quick-add entry point used by the desktop widget (title comes from IPC). */
  function widgetQuickAdd(title: string) {
    const currentData = dataRef.current;
    if (!currentData || !title.trim()) return;
    const task = makeSmartTask({ ...defaultForm("task"), title: title.trim(), projectId: "" });
    const candidate: Task = { ...task, plannedForDate: todayIso(), executionLane: "candidate", order: Date.now() };
    void saveTaskOperation({ ...currentData, tasks: [...currentData.tasks, candidate] }, "create");
    void enrichTaskInBackground(candidate);
    showToast(t(lang, "toast.addedToCandidates"));
    return candidate.id;
  }

  /** Build a WidgetSnapshot from the current live React state. */
  function buildWidgetSnapshot(): WidgetSnapshot {
    const snapshotNow = Date.now();
    const snapshotTasks = dataRef.current?.tasks || tasks;
    const pomodoroTaskId = resolvePomodoroSessionTaskId(widgetTimerRuntime, timerTaskId);
    const pomodoroTask = snapshotTasks.find(task => task.id === pomodoroTaskId);
    let selection = resolveWidgetTimelineSelection(snapshotTasks, snapshotNow);
    if (pomodoroTaskId !== undefined) {
      const linked = pomodoroTask && resolveWidgetTimelineSelection([pomodoroTask], snapshotNow);
      selection = linked?.state === "active" ? linked : undefined;
    } else if (widgetTimerRuntime.unlinked) selection = undefined;
    selection = resolveCountdownOverrun(snapshotTasks, widgetTimerRuntime, timerTaskId, snapshotNow) ?? selection;
    const task = pomodoroTaskId !== undefined ? pomodoroTask : selection?.task;
    const project = task?.projectId ? projects.find((p) => String(p.id) === String(task.projectId)) || null : null;
    const widgetTimerTick = advanceWidgetTimer(widgetTimerRuntime, widgetTimerPreferences, snapshotNow);
    const taskTimerMatches = Boolean(task && timerTaskId === task.id);
    let timerDisplaySeconds = getWidgetTimerSnapshotDisplaySeconds(
      widgetTimerPreferences.mode,
      widgetTimerTick.displaySeconds,
      taskTimerMatches ? timerElapsedBaseRef.current : 0,
      taskTimerMatches && timerRunning,
      taskTimerMatches ? timerStartedAtRef.current : null,
      snapshotNow,
    );
    let timerPhase = widgetTimerTick.runtime.phase;
    if (selection?.state === "upcoming") {
      timerDisplaySeconds = Math.max(0, Math.ceil((selection.startAt - snapshotNow) / 1_000));
      timerPhase = "countdown";
    } else if (selection?.state === "active" && widgetTimerPreferences.mode === "countdown") {
      const sameCountdown = widgetTimerRuntime.countdownTaskId === task?.id
        && (!widgetTimerRuntime.countdownRecordId || widgetTimerRuntime.countdownRecordId === selection.recordId);
      const targetAt = sameCountdown && widgetTimerRuntime.countdownTargetAt
        ? widgetTimerRuntime.countdownTargetAt
        : selection.endAt;
      const display = sameCountdown && widgetTimerRuntime.running ? widgetTimerTick : advanceWidgetTimer(
        createWidgetTimerRuntime("countdown", snapshotNow, widgetTimerPreferences, targetAt), widgetTimerPreferences, snapshotNow,
      );
      timerDisplaySeconds = display.displaySeconds;
      timerPhase = display.phase;
    } else if (!selection && !widgetTimerRuntime.unlinked && pomodoroTaskId === undefined) {
      timerDisplaySeconds = 0;
    }
    return {
      taskId: pomodoroTaskId ?? task?.id,
      taskTitle: task?.title || (pomodoroTaskId !== undefined || widgetTimerRuntime.unlinked ? (lang === "zh" ? "未关联任务" : "No linked task") : ""),
      taskDueDate: task?.dueDate,
      taskScheduleRecordId: selection?.recordId,
      taskScheduleStartAt: selection?.startAt,
      taskScheduleEndAt: selection?.endAt,
      timelineState: pomodoroTaskId !== undefined ? "active" : selection?.state || "empty",
      taskProjectColor: project?.color,
      elapsedSeconds: timerElapsed,
      timerRunning: taskTimerMatches && timerRunning,
      candidateCount: todayCandidates.length,
      lang,
      alwaysOnTop: settings?.widgetAlwaysOnTop !== false,
      appearance: normalizeWidgetAppearance(settings?.widgetAppearance),
      appearanceConfigured: settings?.widgetAppearanceMigrated === true,
      theme: effectiveTheme,
      surfaceStyle: settings?.surfaceStyle || "flat",
      timerModes: getTimerModes(),
      extensionTheme: extensionService.getActiveThemeDescriptor(),
      workspaceCornerRadius,
      timerCountsAsWork: widgetTimerTick.countsAsWork,
      timerSnapshotAt: snapshotNow,
      timerSession: timerTaskId ? { taskId: timerTaskId, recordId: timerRecordRef.current, running: timerRunning } : undefined,
      timerPreferences: widgetTimerPreferences,
      timerRuntime: pomodoroTaskId === undefined ? widgetTimerTick.runtime : { ...widgetTimerTick.runtime, pomodoroTaskId },
      timerDisplaySeconds,
      timerPhase,
      popoverOpen: widgetPopoverOpen,
    };
  }

  function syncActiveTaskScheduleFromTimer(actualEnd: number) {
    const currentData = dataRef.current;
    const runtime = widgetTimerRuntimeRef.current;
    if (!currentData || runtime.mode !== "countdown" || runtime.phase !== "overrun" || !runtime.countdownTaskId || !runtime.countdownTargetAt) return;
    const task = currentData.tasks.find((item) => item.id === runtime.countdownTaskId);
    const bounds = timelineRecordBounds(task, runtime.countdownRecordId, runtime.countdownTargetAt - 1);
    if (!task || !bounds) return;
    const extendedEnd = nextOverrunExtensionEnd(bounds.endAt, actualEnd);
    if (!extendedEnd) return;
    const updatedTask = extendActiveTimelineRecord(task, bounds.recordId, extendedEnd);
    if (updatedTask === task) return;
    void saveTaskOperation({ ...currentData, tasks: currentData.tasks.map((item) => item.id === task.id ? updatedTask : item) }, "reschedule", { title: task.title });
  }

  function setPomodoroRuntime(runtime: WidgetTimerRuntime, now: number) {
    widgetTimerRuntimeRef.current = runtime;
    widgetTimerAdvancedAtRef.current = now;
    setWidgetTimerRuntime(runtime);
  }

  function finishPomodoro(save: boolean) {
    if (resolvePomodoroSessionTaskId(widgetTimerRuntimeRef.current, timerTaskRef.current) === undefined) return;
    if (save) {
      if (widgetTimerRuntimeRef.current.running) advanceWidgetTimerNow();
      stopAndSaveTimer();
    } else {
      discardTimer();
    }
    widgetManagesTaskTimerRef.current = false;
    widgetTimerRemainderMsRef.current = 0;
    const now = Date.now();
    setPomodoroRuntime(preparePomodoroRuntime(now, widgetTimerPreferences), now);
  }

  function togglePomodoro(requestedTaskId?: string, startOnly = false, requestedRecordId?: string) {
    const now = Date.now();
    const current = widgetTimerRuntimeRef.current;
    let taskId = resolvePomodoroSessionTaskId(current, timerTaskRef.current);
    if (taskId !== undefined && startOnly) return;

    if (current.running) {
      advanceWidgetTimerNow(now);
      const advanced = widgetTimerRuntimeRef.current;
      if (taskId) logTimerTransition("pause", taskId, now, timerElapsedRef.current);
      setPomodoroRuntime({ ...advanced, pomodoroTaskId: taskId, running: false, pausedAt: advanced.pausedAt ?? now }, now);
      timerStartedAtRef.current = null;
      setTimerRunning(false);
      setTimerStartedAt(null);
      return;
    }

    let prepared = current;
    let recordId = requestedRecordId;
    if (taskId === undefined) {
      const target = resolvePomodoroTask(dataRef.current?.tasks || [], now, requestedTaskId);
      if (requestedTaskId && !target.task) {
        showToast(lang === "zh" ? "任务暂不可用，请重新选择" : "Task unavailable. Choose a task again.");
        return;
      }
      taskId = target.task?.id ?? null;
      if (timerTaskRef.current && timerTaskRef.current !== taskId) stopAndSaveTimer();
      prepared = { ...preparePomodoroRuntime(now, widgetTimerPreferences, target.scheduleEndAt), pomodoroStartedAt: now };
      widgetTimerRemainderMsRef.current = 0;
      recordId ??= target.recordId;
    }
    if (taskId) {
      if (timerTaskRef.current !== taskId) startTimer(taskId, recordId);
      else logTimerTransition("resume", taskId, now, timerElapsedRef.current);
    }

    const tick = advanceWidgetTimer({ ...prepared, pomodoroTaskId: taskId, unlinked: taskId === null, running: true }, widgetTimerPreferences, now);
    const runtime = tick.runtime;
    setPomodoroRuntime(runtime, now);
    widgetManagesTaskTimerRef.current = Boolean(taskId);
    const counting = Boolean(taskId && runtime.running && tick.countsAsWork);
    timerElapsedBaseRef.current = timerElapsedRef.current;
    timerStartedAtRef.current = counting ? now : null;
    setTimerRunning(counting);
    setTimerStartedAt(counting ? now : null);
  }

  /**
   * Process an action request relayed from the desktop widget. Reads the
   * latest state via refs so the handler stays correct even though the
   * IPC listener is registered once.
   */
  function handleWidgetAction(action: WidgetAction) {
    if (!timerOwnerRef.current?.isOwner()) { timerOwnerRef.current?.sendAction(action); return; }
    switch (action.type) {
      case "requestSnapshot":
        if (nativeFeatureActive(extensionService.getSnapshot(), "desktop-widget")) window.desktopApi?.widget?.pushSnapshot(buildWidgetSnapshot());
        break;
      case "quickAdd":
        widgetQuickAdd(action.title);
        break;
      case "timerStart":
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") togglePomodoro(action.taskId, true, action.recordId);
        else if (action.taskId) startTimer(action.taskId, action.recordId);
        else {
          const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], Date.now());
          if (selection?.state === "active") startTimer(selection.task.id,selection.recordId);
        }
        break;
      case "timerPause":
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          if (widgetTimerRuntimeRef.current.running) togglePomodoro();
        } else {
          syncActiveTaskScheduleFromTimer(Date.now());
          pauseTimer();
        }
        break;
      case "timerResume":
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          if (!widgetTimerRuntimeRef.current.running) togglePomodoro();
        } else resumeTimer();
        break;
      case "timerStop":
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") finishPomodoro(true);
        else {
          syncActiveTaskScheduleFromTimer(Date.now());
          stopAndSaveTimer();
        }
        break;
      case "startPomodoro":
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") togglePomodoro(action.taskId, true);
        break;
      case "finishPomodoro":
        if (widgetTimerRuntimeRef.current.pomodoroStartedAt === action.startedAt) finishPomodoro(action.save);
        break;
      case "discardTimer":
        discardTimer();
        break;
      case "complete":
        if (action.taskId) toggleTaskDone(action.taskId);
        else {
          const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], Date.now());
          if (selection?.state === "active") toggleTaskDone(selection.task.id);
        }
        break;
      case "setAlwaysOnTop":
        if (nativeFeatureActive(extensionService.getSnapshot(), "desktop-widget")) void window.desktopApi?.widget?.setAlwaysOnTop(action.enabled);
        void saveSettings({ widgetAlwaysOnTop: action.enabled });
        break;
      case "updateAppearance":
      case "updateWidgetAppearance":
        void saveSettings({
          widgetAppearance: normalizeWidgetAppearance({ ...settings?.widgetAppearance, ...action.patch }),
          widgetAppearanceMigrated: true,
        });
        break;
      case "setTimerMode": {
        if (action.mode === "countdown" && !getTimerMode("countdown")) break;
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          if (action.mode === "pomodoro") break;
          finishPomodoro(true);
        }
        const now = Date.now();
        const taskAction = getWidgetTimerModeChangeTaskAction(
          widgetTimerPreferences.mode,
          timerTaskRef.current,
          timerElapsedBaseRef.current,
          timerStartedAtRef.current,
          now,
        );
        if (taskAction?.type === "pause") pauseTimerAt(now);
        else if (widgetTimerRuntimeRef.current.running && widgetTimerRuntimeRef.current.mode !== "stopwatch") advanceWidgetTimerNow();
        widgetManagesTaskTimerRef.current = false;
        timerStartedAtRef.current = null;
        setTimerRunning(false);
        setTimerStartedAt(null);
        const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], now);
        const activeTask = selection?.task;
        const countdownTargetAt = action.mode === "countdown" ? selection?.endAt : undefined;
        const { preferences, runtime: transitionedRuntime } = createWidgetTimerModeTransition(
          action.mode,
          widgetTimerPreferences,
          now,
          countdownTargetAt,
        );
        let runtime: WidgetTimerRuntime = action.mode === "countdown" && activeTask && selection
          ? { ...transitionedRuntime, countdownTaskId: activeTask.id, countdownRecordId: selection.recordId }
          : transitionedRuntime;
        const scheduleEnd = selection?.endAt;
        if (scheduleEnd && scheduleEnd > now) runtime = createDeadlineAlignedTimerRuntime(action.mode, now, scheduleEnd, preferences) || runtime;
        widgetTimerAdvancedAtRef.current = now;
        widgetTimerRemainderMsRef.current = 0;
        widgetTimerRuntimeRef.current = runtime;
        setWidgetTimerRuntime(runtime);
        void saveSettings({ widgetTimerPreferences: preferences });
        break;
      }
      case "updateTimerPreferences": {
        if (action.patch.mode === "countdown" && !getTimerMode("countdown")) break;
        const preferences = normalizeWidgetTimerPreferences({ ...widgetTimerPreferences, ...action.patch });
        void saveSettings({ widgetTimerPreferences: preferences });
        break;
      }
      case "saveTimerSettings": {
        if (action.draft.mode === "countdown" && !getTimerMode("countdown")) break;
        const now = Date.now();
        const preferences = normalizeWidgetTimerPreferences(action.draft);
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          if (preferences.mode === "pomodoro" && resolvePomodoroSessionTaskId(widgetTimerRuntimeRef.current, timerTaskRef.current) !== undefined) {
            void saveSettings({ widgetTimerPreferences: preferences });
            break;
          }
          finishPomodoro(true);
        }
        if (preferences.mode !== widgetTimerRuntimeRef.current.mode && widgetTimerRuntimeRef.current.running) {
          syncActiveTaskScheduleFromTimer(now);
          if (widgetTimerRuntimeRef.current.mode === "stopwatch") pauseTimerAt(now);
          else advanceWidgetTimerNow();
          widgetManagesTaskTimerRef.current = false;
          timerStartedAtRef.current = null;
          setTimerRunning(false);
          setTimerStartedAt(null);
        }
        const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], now);
        const activeTask = selection?.task;
        const target = preferences.mode === "countdown"
          ? resolveWidgetCountdownTarget(activeTask?.dueDate, activeTask?.id, widgetTimerRuntimeRef.current, selection?.endAt)
          : undefined;
        let runtime: WidgetTimerRuntime = createWidgetTimerModeTransition(preferences.mode, preferences, now, target).runtime;
        const scheduleEnd = selection?.endAt;
        if (scheduleEnd && scheduleEnd > now) runtime = createDeadlineAlignedTimerRuntime(preferences.mode, now, scheduleEnd, preferences) || runtime;
        if (preferences.mode === "countdown" && activeTask && selection) {
          runtime.countdownTaskId = activeTask.id;
          runtime.countdownRecordId = selection.recordId;
        }
        widgetTimerRuntimeRef.current = runtime;
        widgetTimerAdvancedAtRef.current = now;
        widgetTimerRemainderMsRef.current = 0;
        setWidgetTimerRuntime(runtime);
        void saveSettings({ widgetTimerPreferences: preferences });
        break;
      }
      case "resetWidgetTimer": {
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          finishPomodoro(false);
          break;
        }
        const now = Date.now();
        const preferences = normalizeWidgetTimerPreferences(action.draft);
        const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], now);
        const activeTask = selection?.task;
        const target = preferences.mode === "countdown"
          ? resolveWidgetCountdownTarget(activeTask?.dueDate, activeTask?.id, widgetTimerRuntimeRef.current, selection?.endAt)
          : undefined;
        let runtime: WidgetTimerRuntime = createWidgetTimerModeTransition(preferences.mode, preferences, now, target).runtime;
        const scheduleEnd = selection?.endAt;
        if (scheduleEnd && scheduleEnd > now) runtime = createDeadlineAlignedTimerRuntime(preferences.mode, now, scheduleEnd, preferences) || runtime;
        if (preferences.mode === "countdown" && activeTask && selection) {
          runtime.countdownTaskId = activeTask.id;
          runtime.countdownRecordId = selection.recordId;
        }
        widgetTimerRuntimeRef.current = runtime;
        widgetTimerAdvancedAtRef.current = now;
        widgetTimerRemainderMsRef.current = 0;
        setWidgetTimerRuntime(runtime);
        break;
      }
      case "scheduleWidgetCountdown": {
        if (!getTimerMode("countdown")) break;
        const duration = Math.round(action.durationMinutes);
        const selection = resolveWidgetTimelineSelection(dataRef.current?.tasks || [], Date.now());
        const activeTask = selection?.task;
        const currentData = dataRef.current;
        if (!activeTask || !currentData || !Number.isInteger(duration) || duration < 1 || duration > 1_440) break;
        const now = Date.now();
        const scheduled = scheduleWidgetCountdown(activeTask, new Date(now), duration);
        const record = createScheduledRecord(activeTask, scheduled.record.scheduledDate, scheduled.record.scheduledStart, duration);
        void saveTaskOperation({ ...currentData, tasks: currentData.tasks.map((task) => task.id === activeTask.id ? { ...task, timelineRecords: [...(task.timelineRecords || []), record] } : task) }, "schedule", { title: activeTask.title });
        const runtime = { ...createWidgetTimerRuntime("countdown", now, { ...widgetTimerPreferences, mode: "countdown" }, scheduled.countdownTargetAt), running: false, pausedAt: now, countdownTaskId: activeTask.id, countdownRecordId: record.id };
        widgetTimerRuntimeRef.current = runtime;
        widgetTimerAdvancedAtRef.current = now;
        widgetTimerRemainderMsRef.current = 0;
        setWidgetTimerRuntime(runtime);
        break;
      }
      case "toggleWidgetTimer": {
        if (widgetTimerRuntimeRef.current.mode === "pomodoro") {
          togglePomodoro();
          break;
        }
        const now = Date.now();
        let current = widgetTimerRuntimeRef.current;
        const tasks = dataRef.current?.tasks || [];
        const selection = resolveCountdownOverrun(tasks, current, timerTaskRef.current, now) ?? resolveWidgetTimelineSelection(tasks, now);
        // Unlinked focus uses the same clock but never attaches its elapsed time
        // to a task that becomes active later. Reset starts a fresh linked session.
        if (current.mode !== "countdown" && getTimerMode(current.mode) && (current.unlinked || selection?.state !== "active")) {
          const running = !current.running;
          if (!current.unlinked && timerTaskRef.current) { advanceWidgetTimerNow(); stopAndSaveTimer(); }
          if (current.running) advanceWidgetTimerNow();
          current = widgetTimerRuntimeRef.current;
          const runtime: WidgetTimerRuntime = { ...current, unlinked: true, running };
          if (running) {
            const shift = Math.max(0, now - (current.pausedAt ?? now));
            runtime.phaseStartedAt += shift;
            if (!runtime.plan && runtime.phaseEndsAt !== undefined) runtime.phaseEndsAt += shift;
            delete runtime.pausedAt;
          } else runtime.pausedAt = now;
          timerRecordRef.current=undefined;
          timerTaskRef.current = null; timerElapsedRef.current = 0; timerElapsedBaseRef.current = 0; timerStartedAtRef.current = null;
          setTimerTaskId(null); setTimerElapsed(0); setTimerRunning(false); setTimerStartedAt(null);
          widgetManagesTaskTimerRef.current = false;
          widgetTimerRemainderMsRef.current = 0; widgetTimerAdvancedAtRef.current = now;
          widgetTimerRuntimeRef.current = runtime; setWidgetTimerRuntime(runtime);
          break;
        }
        if (selection?.state !== "active") break;
        if (current.mode === "stopwatch") {
          if (timerTaskRef.current && timerTaskRef.current !== selection.task.id) stopAndSaveTimer();
          const taskAction = getStopwatchTaskTimerAction(
            timerTaskRef.current === selection.task.id ? timerTaskRef.current : null,
            timerElapsedBaseRef.current,
            timerStartedAtRef.current,
            now,
          );
          if (taskAction.type === "pause") { syncActiveTaskScheduleFromTimer(now); pauseTimerAt(now); }
          else if (taskAction.type === "resume") resumeTimer();
          else startTimer(selection.task.id,selection.recordId);
          const running = taskAction.type !== "pause";
          const runtime = { ...current, running, ...(running ? {} : { pausedAt: now }) };
          if (running) delete runtime.pausedAt;
          widgetManagesTaskTimerRef.current = false;
          widgetTimerAdvancedAtRef.current = now;
          widgetTimerRuntimeRef.current = runtime;
          setWidgetTimerRuntime(runtime);
          break;
        }
        if (current.mode === "countdown" && (current.countdownTaskId !== selection.task.id || current.countdownRecordId !== selection.recordId)) {
          current = {
            ...createWidgetTimerRuntime("countdown", now, widgetTimerPreferences, selection.endAt),
            running: false,
            pausedAt: now,
            countdownTaskId: selection.task.id,
            countdownRecordId: selection.recordId,
          };
        }
        if (current.running) {
          syncActiveTaskScheduleFromTimer(now);
          advanceWidgetTimerNow();
          const advanced = widgetTimerRuntimeRef.current;
          if (timerTaskRef.current === selection.task.id) logTimerTransition("pause", selection.task.id, now, timerElapsedRef.current);
          const runtime = { ...advanced, running: false, pausedAt: now };
          widgetManagesTaskTimerRef.current = false;
          timerStartedAtRef.current = null;
          setTimerRunning(false);
          setTimerStartedAt(null);
          widgetTimerAdvancedAtRef.current = now;
          widgetTimerRuntimeRef.current = runtime;
          setWidgetTimerRuntime(runtime);
        } else {
          if (current.mode === "countdown" && current.countdownTargetAt === undefined) break;
          const scheduleEnd = selection.endAt;
          const prepared = scheduleEnd && scheduleEnd > now && current.pausedAt === current.phaseStartedAt
            ? createDeadlineAlignedTimerRuntime(current.mode, now, scheduleEnd, widgetTimerPreferences) || current
            : current;
          const runtime = { ...prepared, running: true };
          delete runtime.pausedAt;
          widgetTimerAdvancedAtRef.current = now;
          widgetTimerRuntimeRef.current = runtime;
          setWidgetTimerRuntime(runtime);
          widgetManagesTaskTimerRef.current = true;
          if (timerTaskRef.current !== selection.task.id) startTimer(selection.task.id,selection.recordId);
          else logTimerTransition("resume", selection.task.id, now, timerElapsedRef.current);
          const countsAsWork = advanceWidgetTimer(runtime, widgetTimerPreferences, now).countsAsWork;
          timerElapsedBaseRef.current = timerElapsedRef.current;
          timerStartedAtRef.current = countsAsWork ? now : null;
          setTimerRunning(Boolean(timerTaskRef.current) && countsAsWork);
          setTimerStartedAt(Boolean(timerTaskRef.current) && countsAsWork ? now : null);
        }
        break;
      }
      case "resetPosition":
        if (nativeFeatureActive(extensionService.getSnapshot(), "desktop-widget")) void window.desktopApi?.widget?.setBounds({ x: 80, y: 80, width: 400, height: 80 });
        break;
    }
  }

  // Keep a ref to the latest action handler so the IPC listener (registered
  // once) always calls the current closure with up-to-date state.
  const widgetActionHandlerRef = useRef(handleWidgetAction);
  widgetActionHandlerRef.current = handleWidgetAction;
  useEffect(() => onTimerModeOpening((mode, owner) => {
    const current = workspacePanelRef.current;
    if (current?.kind === "timer" && (owner ? current.owner === owner : current.id === mode)) {
      setWorkspacePanel(null);
      return;
    }
    const clock = getFocusTimerPreset(mode) ? "stopwatch" : mode;
    if (widgetTimerRuntimeRef.current.mode !== clock) widgetActionHandlerRef.current({ type: "setTimerMode", mode: clock });
    setWorkspacePanel({ kind: "timer", id: mode, owner });
  }), []);
  const widgetSnapshotBuilderRef = useRef(buildWidgetSnapshot);
  widgetSnapshotBuilderRef.current = buildWidgetSnapshot;

  useEffect(() => {
    if (!data || !settings || productDemo) return;
    const accountId = authState?.user?.id || "preview";
    const owner = createTimerOwner({ accountId,
      onOwnershipChange(owns) {
        setOwnsTimerClock(owns);
        if (owns && mirroredTimerRef.current) {
          const next = mirroredTimerRef.current;
          timerElapsedBaseRef.current = next.elapsedSeconds;
          const started = (next.timerSession?.running ?? next.timerRunning) && next.timerRuntime.mode === "stopwatch" ? next.timerSnapshotAt || Date.now() : null;
          timerStartedAtRef.current = started; timerLastActivityAtRef.current = Date.now(); setTimerStartedAt(started);
        }
      },
      onAction: action => widgetActionHandlerRef.current(action),
      onSnapshot(next) {
        if (!settingsRef.current || !dataRef.current || (authStateRef.current?.user?.id || "preview") !== accountId) return;
        mirroredTimerRef.current = next;
        const taskId = next.timerRuntime.mode === "pomodoro"
          ? next.timerRuntime.pomodoroTaskId ?? null
          : next.timerRuntime.unlinked ? null : next.timerSession?.taskId || next.taskId || null;
        timerRecordRef.current = next.timerSession?.taskId === taskId ? next.timerSession?.recordId : undefined;
        timerTaskRef.current = taskId; timerElapsedRef.current = next.elapsedSeconds; timerElapsedBaseRef.current = next.elapsedSeconds;
        timerStartedAtRef.current = null; setTimerStartedAt(null);
        setTimerTaskId(taskId); setTimerElapsed(next.elapsedSeconds); setTimerRunning(next.timerSession?.running ?? next.timerRunning);
        widgetTimerRuntimeRef.current = next.timerRuntime; widgetTimerAdvancedAtRef.current = next.timerSnapshotAt || Date.now(); setWidgetTimerRuntime(next.timerRuntime);
        if (JSON.stringify(settingsRef.current.widgetTimerPreferences) !== JSON.stringify(next.timerPreferences)) {
          const mirrored = { ...settingsRef.current, widgetTimerPreferences: next.timerPreferences };
          settingsRef.current = mirrored; setSettings(mirrored);
        }
      },
    });
    timerOwnerRef.current = owner;
    return () => { owner.dispose(); timerOwnerRef.current = null; mirroredTimerRef.current = null; setOwnsTimerClock(false); };
  }, [Boolean(data), Boolean(settings), authState?.user?.id]);

  // Register the widget action listener once. Desktop-only.
  useEffect(() => {
    if (!widgetEnabled || !window.desktopApi?.widget) return;
    const unsubscribe = window.desktopApi.widget.onAction((action) => {
      widgetActionHandlerRef.current(action);
    });
    return unsubscribe;
  }, [widgetEnabled]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!timerOwnerRef.current?.isOwner()) return;
      const snapshot = widgetSnapshotBuilderRef.current(); timerOwnerRef.current.publish(snapshot); if (nativeFeatureActive(extensionService.getSnapshot(), "desktop-widget")) window.desktopApi?.widget?.pushSnapshot(snapshot);
    }, 1_000);
    return () => window.clearInterval(interval);
  }, []);

  // Push a fresh snapshot to the widget whenever relevant state changes so
  // the widget stays in sync without polling (timer ticks, task complete,
  // quick add, candidate changes). Throttled to avoid flooding on rapid
  // timer ticks (every second).
  useEffect(() => {
    if (!timerOwnerRef.current?.isOwner()) return;
    const snapshot = buildWidgetSnapshot(); timerOwnerRef.current.publish(snapshot); if (widgetEnabled) window.desktopApi?.widget?.pushSnapshot(snapshot);
  }, [timerElapsed, timerRunning, timerTaskId, data, settings?.widgetAlwaysOnTop, settings?.widgetAppearance, settings?.widgetAppearanceMigrated, effectiveTheme, settings?.surfaceStyle, widgetTimerPreferences, widgetTimerRuntime, widgetPopoverOpen, lang, extensionSnapshot, ownsTimerClock]);

  useEffect(() => {
    const running = widgetTimerPreferences.mode === "stopwatch" ? timerRunning : widgetTimerRuntime.running;
    if (running && timerOwnerRef.current?.isOwner()) syncActiveTaskScheduleFromTimer(Date.now());
  }, [timerElapsed, timerRunning, widgetTimerRuntime, widgetTimerPreferences.mode]);

  // Auto-open the widget on launch if the user opted in. Runs once.
  const widgetAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (widgetAutoOpenedRef.current) return;
    if (!window.desktopApi?.widget) return;
    if (settings?.widgetOpenOnLaunch !== true) return;
    if (!widgetEnabled) return;
    widgetAutoOpenedRef.current = true;
    void window.desktopApi.widget.open();
  }, [settings?.widgetOpenOnLaunch, widgetEnabled]);
  useEffect(() => {
    if (!isCompactWindowRoute && !widgetEnabled && extensionService.isReady()) {
      widgetAutoOpenedRef.current = false;
      void window.desktopApi?.widget?.close();
    }
  }, [widgetEnabled, extensionSnapshot.busy, settings?.extensions]);

  // Apply always-on-top setting to an existing widget window when it changes.
  useEffect(() => {
    if (!widgetEnabled || !window.desktopApi?.widget) return;
    if (settings?.widgetAlwaysOnTop === undefined) return;
    void window.desktopApi.widget.setAlwaysOnTop(settings.widgetAlwaysOnTop !== false);
  }, [settings?.widgetAlwaysOnTop, widgetEnabled]);

  useEffect(() => {
    if (!window.desktopApi?.compactWindow) return;
    if (settings?.compactWindowAlwaysOnTop === undefined) return;
    void window.desktopApi.compactWindow.setAlwaysOnTop(settings.compactWindowAlwaysOnTop !== false);
  }, [settings?.compactWindowAlwaysOnTop]);

  function createQuickProject() {
    if (!data || !quickProjectTitle.trim()) return;
    const snapshot = projectSnapshot(data.projects, quickProjectTitle, quickProjectColor);
    if (snapshot.created) void saveTaskOperation({ ...data, projects: snapshot.projects }, "create");
    setQuickProjectId(snapshot.projectId);
    setQuickProjectTitle("");
    setQuickProjectOpen(false);
  }

  function quickCreateProject(title: string) {
    if (!data || !title.trim()) return "";
    const snapshot = projectSnapshot(data.projects, title);
    if (snapshot.created) void saveTaskOperation({ ...data, projects: snapshot.projects }, "create");
    setForm((current) => ({ ...current, projectId: snapshot.projectId }));
    showToast(snapshot.created ? t(lang, "toast.projectCreated") : t(lang, "toast.projectSelected"));
    return snapshot.projectId;
  }

  function createProjectForTask(taskId: string, title: string) {
    if (!data || !title.trim()) return "";
    const realTaskId = resolveOwningTask(taskId)?.id || taskId;
    const snapshot = projectSnapshot(data.projects, title);
    void saveTaskOperation({
      ...data,
      projects: snapshot.projects,
      tasks: data.tasks.map((task) => task.id === realTaskId ? { ...task, projectId: snapshot.projectId, updatedAt: workspaceNow().toISOString() } : task)
    });
    showToast(snapshot.created ? t(lang, "toast.createdAndAssigned") : t(lang, "toast.assignedToProject"));
    return snapshot.projectId;
  }

  function createTaskInProject(projectId: string) {
    if (compactLayout) return openQuickTaskAdd(projectId, true);
    rememberLayerTrigger("drawer");
    setAddType("task");
    setEditingId("");
    setEditingRecordId(undefined);
    setEditingOccurrence(null);
    const initialForm = { ...defaultForm("task"), projectId };
    drawerInitialFormRef.current = initialForm;
    setForm(initialForm);
    setDrawerOpen(true);
  }

  function saveQuickSchedule() {
    if (!data || !quickSchedule?.title.trim()) return;
    if (quickSchedule.isAllDay) {
      const hashProjectTitle = quickSchedule.title.match(/#([^\s#]+)\s*$/)?.[1]?.trim() || "";
      let projectId = quickSchedule.projectId;
      let nextProjects = data.projects;
      if (hashProjectTitle && hashProjectTitle.toLowerCase() !== "inbox") {
        const projectExists = projectId && nextProjects.some((project) => String(project.id) === String(projectId));
        if (!projectExists) {
          const snapshot = projectSnapshot(nextProjects, hashProjectTitle);
          projectId = snapshot.projectId;
          nextProjects = snapshot.projects;
        }
      }
      const cleanTitle = quickSchedule.title.replace(/#[^\s#]+/g, "").trim() || quickSchedule.title.trim();
      const durationMinutes = learnedTaskDurationMinutes(cleanTitle, data.tasks, projectId);
      const task = makeSmartTask({
        ...defaultForm("task"),
        title: cleanTitle,
        projectId,
        dueDate: "",
        estimatedHours: durationMinutes / 60
      });
      void saveTaskOperation({
        ...data,
        projects: nextProjects,
        tasks: [...data.tasks, {
          ...task,
          plannedForDate: timelineDate,
          executionLane: undefined,
          scheduledDate: timelineDate,
          scheduledStart: undefined,
          scheduledEnd: undefined
        }]
      }, "create");
      setQuickSchedule(null);
      showToast(t(lang, "toast.addedToAllDay"));
      return;
    }
    const hashProjectTitle = quickSchedule.title.match(/#([^\s#]+)\s*$/)?.[1]?.trim() || "";
    let projectId = quickSchedule.projectId;
    let nextProjects = data.projects;
    if (hashProjectTitle && hashProjectTitle.toLowerCase() !== "inbox") {
      const projectExists = projectId && nextProjects.some((project) => String(project.id) === String(projectId));
      if (!projectExists) {
        const snapshot = projectSnapshot(nextProjects, hashProjectTitle);
        projectId = snapshot.projectId;
        nextProjects = snapshot.projects;
      }
    }
    const cleanTitle = quickSchedule.title.replace(/#[^\s#]+/g, "").trim() || quickSchedule.title.trim();
    const durationMinutes = learnedTaskDurationMinutes(cleanTitle, data.tasks, projectId);
    const endTime = addMinutes(quickSchedule.startTime, durationMinutes);
    const task = makeSmartTask({
      ...defaultForm("task"),
      title: cleanTitle,
      projectId,
      dueDate: "",
      estimatedHours: durationMinutes / 60
    });
    const scheduledRecord = createScheduledRecord(task, timelineDate, quickSchedule.startTime, durationMinutes);
    void saveTaskOperation({
      ...data,
      projects: nextProjects,
      tasks: [...data.tasks, {
        ...task,
        plannedForDate: timelineDate,
        executionLane: undefined,
        timelineRecords: [scheduledRecord],
      }]
    }, "create");
    requestTimelineFocus({ date: timelineDate, startTime: quickSchedule.startTime, taskId: scheduledRecord.id, source: "schedule" });
    setQuickSchedule(null);
    showToast(t(lang, "toast.addedToTimeline"));
  }

  function createAllDayTask(title: string, targetDate: string, projectId: string | null) {
    if (!data || !title.trim()) return;
    let nextProjects = data.projects;
    let pid = projectId || "";
    if (!pid) {
      // Check for #project in title (already stripped, but handle projectId)
    }
    const cleanTitle = title.trim();
    const estimatedMinutes = learnedTaskDurationMinutes(cleanTitle, data.tasks, pid || undefined);
    const task = makeSmartTask({ ...defaultForm("task"), title: cleanTitle, projectId: pid, dueDate: "", estimatedHours: estimatedMinutes / 60 });
    void saveTaskOperation({
      ...data,
      projects: nextProjects,
      tasks: [...data.tasks, { ...task, plannedForDate: targetDate, executionLane: undefined, scheduledDate: targetDate, scheduledStart: undefined, scheduledEnd: undefined }]
    }, "create");
    setAllDayQuickAdd(null);
    showToast(t(lang, "toast.allDayTaskAdded"));
  }

  function makeAllDay(taskId: string, targetDate: string) {
    // If taskId is a record ID (from expanded timeline), convert the record to all-day
    const realTask = recordToTaskMap.get(taskId);
    if (realTask && data) {
      const sourceRecordId = resolveTimelineRecordId(taskId);
      // Update the record: remove start/end times (mark as all-day)
      void saveTaskOperation({
        ...data,
        tasks: data.tasks.map((t) =>
          t.id === realTask.id
            ? {
                ...t,
                dueDate: t.dueDate || addDays(targetDate, 1),
                plannedForDate: targetDate,
                executionLane: undefined,
                timelineRecords: (t.timelineRecords || []).map((r) =>
                  r.id === sourceRecordId
                    ? { ...r, scheduledDate: targetDate, scheduledStart: "", scheduledEndDate: undefined, scheduledEnd: "" }
                    : r
                ),
                updatedAt: workspaceNow().toISOString(),
              }
            : t
        ),
      }, "reschedule");
    } else {
      // Legacy: direct task ID
      const task = data?.tasks.find((item) => item.id === taskId);
      updateTask(taskId, { dueDate: task?.dueDate || addDays(targetDate, 1), plannedForDate: targetDate, executionLane: undefined, scheduledDate: targetDate, scheduledStart: undefined, scheduledEnd: undefined });
    }
    showToast(t(lang, "toast.setToAllDay"));
    setDrag(null);
  }

  function findScheduleConflict(date: string, startTime: string, endTime: string, ignoreTaskId?: string, timelineTasks = conflictTimelineTasks): Task | undefined {
    const ignoredRecordId = ignoreTaskId ? recordByIdMap.get(ignoreTaskId)?.id : undefined;
    return timelineTasks.find((task) => {
      if (task.fixedCourse) return false;
      const sameRecord = ignoredRecordId
        && (task.id === ignoredRecordId || task.id.startsWith(`${ignoredRecordId}__day__`));
      if (task.id === ignoreTaskId || sameRecord || !task.scheduledDate || !task.scheduledStart || !task.scheduledEnd) return false;
      return scheduledDateTimesOverlap(date, startTime, endTime, task.scheduledDate, task.scheduledStart, task.scheduledEnd);
    });
  }

  function hasScheduleConflict(date: string, startTime: string, endTime: string, ignoreTaskId?: string, timelineTasks = conflictTimelineTasks) {
    return Boolean(findScheduleConflict(date, startTime, endTime, ignoreTaskId, timelineTasks));
  }

  function findNextFreeSlot(duration: number) {
    const now = workspaceNow();
    const earliest = clampSlot(Math.max(now.getHours() * 60 + now.getMinutes(), TIMELINE_START * 60));
    const latestStart = TIMELINE_END * 60 - duration;
    for (let cursor = earliest; cursor <= latestStart; cursor += SLOT_MINUTES) {
      const start = minutesToTime(cursor);
      const end = minutesToTime(cursor + duration);
      if (!hasScheduleConflict(today, start, end)) return start;
    }
    return minutesToTime(Math.max(TIMELINE_START * 60, latestStart));
  }

  function formatCourseOverlapSuffix(date: string, startTime: string, durationMinutes: number) {
    if (!durationMinutes) return "";
    const endInfo = calculateTimelineRecordEnd(date, startTime, durationMinutes);
    const affectedDates = [date];
    if (endInfo.scheduledEndDate && endInfo.scheduledEndDate !== date) affectedDates.push(endInfo.scheduledEndDate);
    const courseSlices = expandCourseBackgrounds(events, affectedDates, dataRef.current?.timetableOverrides);
    const overlappingCourse = courseSlices.find((course) => {
      if (!course.scheduledStart || !course.scheduledEnd) return false;
      return scheduledDateTimesOverlap(date, startTime, endInfo.scheduledEnd, course.scheduledDate, course.scheduledStart, course.scheduledEnd);
    });
    if (!overlappingCourse) return "";
    return lang === "zh"
      ? ` · 与课程「${overlappingCourse.title}」(${overlappingCourse.scheduledStart}–${overlappingCourse.scheduledEnd}) 重叠`
      : ` · overlaps class “${overlappingCourse.title}” (${overlappingCourse.scheduledStart}–${overlappingCourse.scheduledEnd})`;
  }

  function quickRescheduleTask(taskId: string, date: string, recordId?: string, occurrence?: EditingOccurrence, moveRecurring?: (duration: number, record?: TimelineRecord) => string | undefined, explicitStartTime?: string): { error?: string; suggestedDate?: string; suggestedStartTime?: string } | void {
    const current = dataRef.current;
    const task = current?.tasks.find((item) => item.id === taskId);
    if (!current || !task) return;
    const record = (task.timelineRecords || []).find((item) => item.id === recordId)
      || (!occurrence ? (task.timelineRecords || []).find((item) => item.executionStatus === "scheduled") : undefined);
    const duration = record ? timelineRecordDurationMinutes(record) : occurrence ? task.recurrence?.durationMinutes || taskDuration(task) : taskDuration(task);
    let startTime = explicitStartTime || occurrence?.scheduledStart || record?.scheduledStart || task.scheduledStart || task.recurrence?.startTime;
    if (!startTime) {
      const candidateChoice = findCandidatePlacement(task, date);
      startTime = candidateChoice?.scheduledStart || "09:00";
    }
    const dates = new Set<string>([addDays(date, -1)]);
    const endDate = calculateTimelineRecordEnd(date, startTime, duration).scheduledEndDate || date;
    for (let cursor = date; cursor <= endDate; cursor = addDays(cursor, 1)) dates.add(cursor);
    const targetTimelineTasks = expandConflictTimelineTasks(dates);
    const conflict = findScheduleConflict(date, startTime, addMinutes(startTime, duration), record?.id || taskId, targetTimelineTasks);
    if (conflict) {
      const error = lang === "zh"
        ? `与「${conflict.title}」(${conflict.scheduledStart || ""}–${conflict.scheduledEnd || ""}) 冲突，请调整时间`
        : `Conflicts with “${conflict.title}” (${conflict.scheduledStart || ""}–${conflict.scheduledEnd || ""}). Adjust the time.`;
      showToast(error);
      return { error, suggestedDate: date, suggestedStartTime: startTime };
    }

    if (hasRecurringRule(task) && (occurrence || record)) {
      const error = moveRecurring?.(duration, record);
      if (error) { showToast(error); return { error, suggestedDate: date, suggestedStartTime: startTime }; }
      return;
    }

    const now = workspaceNow().toISOString();
    const nextTasks = current.tasks.map((item) => {
      if (item.id !== task.id) return item;
      const records = item.timelineRecords || [];
      const target = records.find((entry) => entry.id === record?.id);
      return {
        ...item,
        completed: false,
        plannedForDate: date,
        executionLane: undefined,
        scheduledDate: undefined,
        scheduledStart: undefined,
        scheduledEnd: undefined,
        executionStatus: undefined,
        timelineRecords: target
          ? records.map((entry) => entry.id === target.id
              ? { ...rescheduleTimelineRecord(entry, date, startTime, duration), executionStatus: "scheduled" as const }
              : entry)
          : [...records.filter((entry) => entry.executionStatus !== "scheduled"), createScheduledRecord(item, date, startTime, duration)],
        updatedAt: now,
      };
    });
    void saveTaskOperation({ ...current, tasks: nextTasks }, "reschedule");
    const dateLabel = date === today ? (lang === "zh" ? "今天" : "today") : date === addDays(today, 1) ? (lang === "zh" ? "明天" : "tomorrow") : shortDate(date);
    const courseWarning = formatCourseOverlapSuffix(date, startTime, duration);
    showToastWithAction(
      lang === "zh" ? `已安排到${dateLabel} ${startTime}${courseWarning}` : `Scheduled for ${dateLabel} at ${startTime}${courseWarning}`,
      lang === "zh" ? "查看日程" : "View schedule",
      () => {
        locateTaskOnTimeline(date, startTime, record?.id || taskId);
      },
    );
  }

  // Show scrollbar only when actually scrolling
  useEffect(() => {
    const timers = new WeakMap<HTMLElement, number>();
    const onScroll = (e: Event) => {
      const target = e.target as HTMLElement;
      if (!(target instanceof HTMLElement)) return;
      target.classList.add("is-scrolling");
      clearTimeout(timers.get(target)!);
      timers.set(target, window.setTimeout(() => {
        target.classList.remove("is-scrolling");
      }, 500));
    };
    document.addEventListener("scroll", onScroll, { capture: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

  function dailyTargetFromPointer(clientY: number) {
    const gridEl = timelineCanvasRef.current;
    if (!gridEl) return { date: timelineDate, startTime: "09:00", endTime: "09:15", dayIndex: 0, minutes: 9 * 60 };
    return dailyContinuousTargetFromContentY({
      contentY: clientY - gridEl.getBoundingClientRect().top,
      anchorDate: continuousTimelineStartDate,
      dayStartHour,
      dayCount: continuousTimelineBandCount,
      hourHeight: timelineHourHeight,
    });
  }

  function continuousDateOffset(date: string) {
    return Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${continuousTimelineStartDate}T00:00:00`).getTime()) / 86400000);
  }

  function continuousTimedTop(date: string, startTime: string) {
    if (timelineColumnCount === 1) {
      return dailyContinuousBlockTop(date, startTime, continuousTimelineStartDate, dayStartHour, timelineHourHeight);
    }
    const offset = continuousDateOffset(date);
    const bandIndex = Math.floor(offset / timelineColumnCount);
    let minutesFromDayStart = timeToMinutes(startTime) - dayStartHour * 60;
    if (minutesFromDayStart < 0) minutesFromDayStart += 24 * 60;
    return bandIndex * ((24 * 60 / SLOT_MINUTES) * timelineSlotHeight) + (minutesFromDayStart / SLOT_MINUTES) * timelineSlotHeight;
  }

  function continuousPointerTarget(clientX: number, clientY: number, gridElement: HTMLElement) {
    // A daily band can span two civil dates when it starts after midnight.
    // Keep the shared daily date/time, but preserve this API's column index.
    if (timelineColumnCount === 1) return { ...dailyTargetFromPointer(clientY), dayIndex: 0 };
    const rect = gridElement.getBoundingClientRect();
    const columnWidth = rect.width / timelineColumnCount;
    const columnIndex = Math.min(Math.max(Math.floor((clientX - rect.left) / columnWidth), 0), timelineColumnCount - 1);
    const pxPerMinute = timelineSlotHeight / SLOT_MINUTES;
    const snappedFromTop = Math.min(
      continuousTimelineBandCount * 24 * 60 - SLOT_MINUTES,
      Math.max(0, Math.round(((clientY - rect.top) / pxPerMinute) / SLOT_MINUTES) * SLOT_MINUTES),
    );
    const bandIndex = Math.floor(snappedFromTop / (24 * 60));
    const minutesFromDayStart = snappedFromTop % (24 * 60);
    const minutes = (dayStartHour * 60 + minutesFromDayStart) % (24 * 60);
    const startTime = minutesToTime(minutes);
    return {
      date: addDays(continuousTimelineStartDate, bandIndex * timelineColumnCount + columnIndex),
      startTime,
      endTime: addMinutes(startTime, SLOT_MINUTES),
      dayIndex: columnIndex,
      minutes,
    };
  }

  function slotFromPointer(clientY: number, offsetMinutes = 0, clientX?: number) {
    const { gridEl, scrollEl, visDays } = getDropGridAndDays();
    if (!gridEl || !scrollEl) return "09:00";
    if (timelineView === "daily" && settings?.continuousCrossDayScroll !== false) {
      return minutesToTime(clampSlot(dailyTargetFromPointer(clientY).minutes - offsetMinutes));
    }
    const rect = gridEl.getBoundingClientRect();
    const target = pointerToDateTime({
      clientX: clientX ?? rect.left + rect.width / 2,
      clientY,
      gridElement: gridEl,
      scrollElement: scrollEl,
      visibleDays: visDays,
      startHour: dayStartHour,
      hourHeight: timelineHourHeight,
    });
    return minutesToTime(clampSlot(target.minutes - offsetMinutes));
  }

  /**
   * Unified pointer → {date, startTime} resolver for timeline drag/drop/resize.
   *
   * In continuous cross-day mode the date MUST come from the Y band index
   * (via `continuousPointerTarget`), never from `currentDate`/`timelineDate`.
   * In non-continuous mode the date comes from the X column via
   * `getDropTargetFromPointer`. Both paths return the snapped slot time.
   */
  function resolveDropTarget(clientX: number, clientY: number): { date: string; startTime: string; minutes: number } | null {
    const { gridEl, scrollEl, visDays } = getDropGridAndDays();
    if (!gridEl) return null;
    if (continuousTimelineEnabled) {
      const target = continuousPointerTarget(clientX, clientY, gridEl);
      return { date: target.date, startTime: target.startTime, minutes: target.minutes };
    }
    if (!scrollEl) return null;
    const target = getDropTargetFromPointer({
      clientX,
      clientY,
      gridElement: gridEl,
      scrollElement: scrollEl,
      visibleDays: visDays,
      startHour: dayStartHour,
      hourHeight: timelineHourHeight,
    });
    return { date: target.date, startTime: target.startTime, minutes: target.minutes };
  }

  /**
   * Subtract a pointer offset (in minutes) from a {date, time} pair, rolling
   * the date backwards when the subtraction crosses midnight. Used by drag to
   * keep the grabbed point under the cursor when the pointer sits near 00:00.
   */
  function subtractOffsetFromDateTime(date: string, time: string, offsetMinutes: number): { date: string; startTime: string } {
    let total = timeToMinutes(time) - offsetMinutes;
    let dayShift = 0;
    while (total < 0) {
      total += 24 * 60;
      dayShift -= 1;
    }
    const snapped = clampSlot(total);
    return { date: addDays(date, dayShift), startTime: minutesToTime(snapped) };
  }

  /**
   * Continuous absolute minutes (from `continuousTimelineStartDate`) for a
   * `{date, time}` point. Used by resize to compute durations across midnight
   * without the `end - start` negative-wrap bug.
   */
  function dateTimeToContinuousAbs(date: string, time: string): number {
    const offset = continuousDateOffset(date);
    return offset * 24 * 60 + timeToMinutes(time);
  }

  function pointerOutsideTimeline(clientX: number, clientY: number) {
    const rect = (timelineView === "3day" || timelineView === "weekly")
      ? timelineRef.current?.getBoundingClientRect()
      : timelineCanvasRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const scrollRect = timelineRef.current?.getBoundingClientRect();
    const compactLeftReturn = Boolean(compactLayout
      && scrollRect
      && clientX >= 0
      && clientX < rect.left
      && clientY >= scrollRect.top
      && clientY <= scrollRect.bottom);
    if (compactLeftReturn) return true;
    return clientX < rect.left - 80 || clientX > rect.right + 80 || clientY < rect.top - 40 || clientY > rect.bottom + 40;
  }

  function getScheduledEventsForRange(dateRange: string[]) {
    const visibleSet = new Set(dateRange);
    const explicitExpansion = expandTimelineRecords(visibleSet);
    const explicit = explicitExpansion.tasks.map((task) => ({
      id: task.id,
      taskId: explicitExpansion.ownerByDisplayId.get(task.id)?.id || task.id,
      title: task.title,
      scheduledDate: task.scheduledDate,
      scheduledStart: task.scheduledStart,
      scheduledEnd: task.scheduledEnd,
    }));
    const recurrence = expandRecurrenceOccurrences(visibleSet).tasks.map((task) => ({
      id: task.id,
      taskId: resolveOwningTask(task.id)?.id || task.id,
      title: task.title,
      scheduledDate: task.scheduledDate,
      scheduledStart: task.scheduledStart,
      scheduledEnd: task.scheduledEnd,
    }));
    const fixedEvents = blockingCalendarEvents(events)
      .filter((event) => dateRange.includes(event.startDate || event.date) && event.startTime && event.endTime)
      .map((event) => ({
        id: event.id,
        title: event.title,
        scheduledDate: event.startDate || event.date,
        scheduledStart: event.startTime,
        scheduledEnd: event.endTime,
      }));
    const externalEvents = expandExternalCalendarOccurrences(visibleSet).tasks
      .map((task) => ({
        id: task.id,
        title: task.title,
        scheduledDate: task.scheduledDate,
        scheduledStart: task.scheduledStart || "00:00",
        scheduledEnd: task.scheduledEnd || "23:59",
      }));
    return [...explicit, ...recurrence, ...fixedEvents, ...externalEvents, ...expandProjectProgressBlocks(projectProgressBlocks || [], projects, visibleSet)];
  }

  type CandidatePlacementSnapshot = {
    visibleRange: string[];
    visibleEvents: ReturnType<typeof getScheduledEventsForRange>;
  };

  function schedulePreferences(allowTaskSplitting: boolean) {
    return {
      dayStart: settings?.scheduleDayStartTime || "08:00",
      dayEnd: settings?.dayEndTime || "22:00",
      bufferMinutes: settings?.scheduleBufferMinutes ?? 5,
      preferredStartHourByProject: data?.aiProfile?.preferredStartHourByProject || {},
      allowTaskSplitting,
    };
  }

  function findCandidatePlacement(task: Task, date: string, scheduledEvents?: ReturnType<typeof getScheduledEventsForRange>, scheduler = autoScheduleLoader.current()) {
    if (!scheduler) {
      void loadAutoSchedule().catch(() => undefined);
      return;
    }
    const now = workspaceNow();
    if (date < localIsoDate(now)) return;
    const baseEvents = scheduledEvents ?? getScheduledEventsForRange([date]);
    const courses = courseBusyEvents(events, [date], dataRef.current?.timetableOverrides);
    const taskInput = [{
      id: task.id,
      title: task.title,
      priority: (task.priority || "medium") as "high" | "medium" | "low",
      estimatedMinutes: taskDuration(task),
      dueDate: task.dueDate,
      projectId: task.projectId,
      completed: task.completed,
    }];
    const courseAware = courses.length > 0
      ? scheduler.autoScheduleTasks({ now, tasks: taskInput, scheduledEvents: [...baseEvents, ...courses], dateRange: [date], settings: schedulePreferences(false) }).proposedEvents[0]
      : undefined;
    if (courseAware) return courseAware;
    return scheduler.autoScheduleTasks({
      now,
      tasks: taskInput,
      scheduledEvents: baseEvents,
      dateRange: [date],
      settings: schedulePreferences(false),
    }).proposedEvents[0];
  }

  function findCourseConflictTitle(date: string, startTime: string, durationMinutes: number): string | undefined {
    const endInfo = calculateTimelineRecordEnd(date, startTime, durationMinutes);
    const affectedDates = [date];
    if (endInfo.scheduledEndDate && endInfo.scheduledEndDate !== date) affectedDates.push(endInfo.scheduledEndDate);
    return expandCourseBackgrounds(events, affectedDates, dataRef.current?.timetableOverrides).find((course) =>
      course.scheduledStart && course.scheduledEnd
      && scheduledDateTimesOverlap(date, startTime, endInfo.scheduledEnd, course.scheduledDate, course.scheduledStart, course.scheduledEnd),
    )?.title;
  }

  function makePlacementChoice(taskId: string, date: string, startTime: string, durationMinutes: number, endTime = addMinutes(startTime, durationMinutes)): PlacementChoice {
    return { taskId, date, startTime, endTime, durationMinutes, source: "candidate-calendar" };
  }

  function placementChoiceFromProposal(proposed: ReturnType<typeof findCandidatePlacement>): PlacementChoice | null {
    return proposed ? makePlacementChoice(proposed.taskId, proposed.scheduledDate, proposed.scheduledStart, proposed.durationMinutes, proposed.scheduledEnd) : null;
  }

  function findCandidatePlacementChoices(task: Task, { visibleRange, visibleEvents }: CandidatePlacementSnapshot, scheduler = autoScheduleLoader.current()) {
    return visibleRange.slice(0, 7).flatMap(date => {
      const choice = placementChoiceFromProposal(findCandidatePlacement(task, date,
        visibleEvents.filter(event => event.scheduledDate === date), scheduler));
      return choice ? [choice] : [];
    });
  }

  function writePlacementChoices(choices: PlacementChoice[]) {
    placementPreviewRef.current = choices[0] ?? null;
    setPlacementPreview(placementPreviewRef.current);
    setPlacementChoices(choices);
  }

  function cancelPlacementPreview() {
    writePlacementChoices([]);
    placementReturnScrollTopRef.current = null;
    setLocatedPlacementTaskId(null);
    setPendingTimelineFocus(null);
  }

  function startMobilePlacement(taskId: string, subtask?: ShelfSubtask, guided = false, recordId?: string) {
    if ((!mobileExecutionRef.current && !guided) || !dataRef.current || mobilePlacementRef.current) return;
    if (!autoScheduleLoader.current()) {
      void loadAutoSchedule().then(() => {
        if (!mobilePlacementRef.current) startMobilePlacement(taskId, subtask, guided, recordId);
      }).catch(() => {
        showToast(lang === "zh" ? "自动排程模块暂未就绪，请检查网络后重试" : "Auto-scheduler could not be loaded. Check your connection and retry.");
      });
      return;
    }
    const task = shelfTask(dataRef.current, taskId, subtask);
    if (!task || task.completed) return;
    const savedBlock = recordId ? onboardingBlock(task, false) : undefined;
    if (recordId ? savedBlock?.id !== recordId : hasActiveTaskSchedule(task)) return;
    const existingRecord = task.timelineRecords?.find((item) => item.id === recordId);
    if (existingRecord && existingRecord.executionStatus !== "scheduled") return;
    const durationMinutes = existingRecord ? timelineRecordDurationMinutes(existingRecord)
      : savedBlock ? clockTimeSpanMinutes(savedBlock.scheduledStart, task.scheduledEnd || addMinutes(savedBlock.scheduledStart, taskDuration(task)))
      : taskDuration(task);
    const date = savedBlock?.scheduledDate ?? (timelineWindowAnchorDate < today ? today : timelineWindowAnchorDate);
    const choice = savedBlock ? makePlacementChoice(task.id, date, savedBlock.scheduledStart, durationMinutes)
      : placementChoiceFromProposal(findCandidatePlacement(task, date));
    const session = { guided, taskId, subtask, recordId, durationMinutes, version: mobilePlacementVersion(task), view: timelineView, date: selectedDate, visibleDate: visibleTimelineDate,
      scrollTop: timelineRef.current?.scrollTop || 0, drawerOpen: candidateDrawerOpen, noSuggestedSlotDate: choice ? undefined : date };
    if (!shelfView) {
      candidateScrollRef.current = candidatePanelRef.current?.querySelector(".df-candidate-list")?.scrollTop || 0;
    }
    mobileCommitRef.current = false;
    mobilePlacementRef.current = session;
    setMobilePlacement(session);
    setCandidateDrawerOpen(false);
    if (guided) showTimelineWorkspace();
    setMobileDatePickerOpen(false);
    setResizeHintTaskId("");
    setDragCreate(null);
    setSelectedDate(date);
    setVisibleTimelineDate(date);
    setTimelineView("daily");
    writePlacementChoices(choice ? [choice] : []);
    if (choice) requestTimelineFocus({ date: choice.date, startTime: choice.startTime, source: "placement" });
  }

  function cancelMobilePlacement(reopen: boolean) {
    const session = mobilePlacementRef.current;
    if (!session) return;
    mobilePlacementRef.current = null;
    setMobilePlacement(null);
    cancelPlacementPreview();
    setTimelineView(session.view);
    setSelectedDate(session.date);
    setVisibleTimelineDate(session.visibleDate);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (timelineRef.current) timelineRef.current.scrollTop = session.scrollTop;
      if (reopen && session.drawerOpen) setCandidateDrawerOpen(true);
      else candidateTriggerRef.current?.focus();
    }));
  }

  function confirmMobilePlacement() {
    if (mobileCommitRef.current) return;
    mobileCommitRef.current = true;
    const session = mobilePlacementRef.current;
    const choice = placementPreviewRef.current;
    const current = dataRef.current;
    if (!session || !choice || !current) { mobileCommitRef.current = false; return; }
    const task = shelfTask(current, session.taskId, session.subtask);
    if (!task || task.completed || mobilePlacementVersion(task) !== session.version) {
      cancelMobilePlacement(true);
      showToast(lang === "zh" ? "任务已变更，请重新安排" : "Task changed. Please schedule it again.");
      return;
    }
    let recordId = session.recordId;
    if (recordId) {
      const block = onboardingBlock(task, false);
      if (block?.id !== recordId) { cancelMobilePlacement(true); return; }
      const existingRecord = task.timelineRecords?.find((item) => item.id === recordId);
      const originalDuration = existingRecord ? timelineRecordDurationMinutes(existingRecord)
        : clockTimeSpanMinutes(block.scheduledStart, task.scheduledEnd || addMinutes(block.scheduledStart, taskDuration(task)));
      if (block.scheduledDate !== choice.date || block.scheduledStart !== choice.startTime || originalDuration !== choice.durationMinutes) {
        moveTimelineRecord(recordId, choice.startTime, choice.date, choice.durationMinutes);
      }
    } else {
      recordId = commitShelfSchedule(session.taskId, choice.date, choice.startTime, { subtask: session.subtask, durationMinutes: choice.durationMinutes })?.id;
      if (!recordId) { cancelMobilePlacement(true); return; }
    }
    mobilePlacementRef.current = null;
    setMobilePlacement(null);
    cancelPlacementPreview();
    requestTimelineFocus({ date: choice.date, startTime: choice.startTime, taskId: recordId, source: "schedule" });
  }

  function nudgeMobilePlacement(patch: { deltaMinutes?: number; deltaDays?: number; deltaDuration?: number; jumpToday?: boolean }) {
    const session = mobilePlacementRef.current;
    const current = dataRef.current;
    if (!session || !current) return;
    const task = shelfTask(current, session.taskId, session.subtask);
    if (!task) return;
    const existing = placementPreviewRef.current;
    const baseDate = existing?.date || session.noSuggestedSlotDate || timelineWindowAnchorDate || today;
    const baseStart = existing?.startTime || "09:00";
    let nextDate = baseDate;
    let nextStart = baseStart;
    let nextDuration = existing?.durationMinutes || session.durationMinutes;
    if (patch.jumpToday) {
      const proposal = placementChoiceFromProposal(findCandidatePlacement(task, today));
      if (proposal) {
        nextDate = proposal.date;
        nextStart = proposal.startTime;
      } else {
        nextDate = today;
        nextStart = "09:00";
      }
    } else {
      if (patch.deltaDays) {
        nextDate = addDays(baseDate, patch.deltaDays);
      }
      if (patch.deltaMinutes) {
        const clamped = Math.max(0, Math.min(23 * 60 + 45, timeToMinutes(baseStart) + patch.deltaMinutes));
        nextStart = minutesToTime(clamped);
      }
      if (patch.deltaDuration) {
        nextDuration = Math.max(SLOT_MINUTES, Math.min(1440, nextDuration + patch.deltaDuration));
      }
    }
    const nextSession = { ...session, durationMinutes: nextDuration, noSuggestedSlotDate: undefined };
    mobilePlacementRef.current = nextSession;
    setMobilePlacement(nextSession);
    if (nextDate !== selectedDate || nextDate !== visibleTimelineDate) {
      setSelectedDate(nextDate);
      setVisibleTimelineDate(nextDate);
    }
    const nextChoice = makePlacementChoice(task.id, nextDate, nextStart, nextDuration);
    writePlacementChoices([nextChoice]);
    requestTimelineFocus({ date: nextChoice.date, startTime: nextChoice.startTime, source: "placement" });
  }

  function selectMobilePlacement(event: React.MouseEvent) {
    const session = mobilePlacementRef.current;
    if (!session) return false;
    if (mobileExecution && mobileTapRef.current.moved) return true;
    const target = resolveDropTarget(event.clientX, event.clientY);
    const task = dataRef.current && shelfTask(dataRef.current, session.taskId, session.subtask);
    if (target && task) {
      writePlacementChoices([makePlacementChoice(task.id, target.date, target.startTime, session.durationMinutes)]);
    }
    return true;
  }

  async function startPlacementPreview(taskId: string) {
    if (mobileExecution) { startMobilePlacement(taskId); return; }
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    if (placementPreview?.taskId === taskId) {
      cancelPlacementPreview();
      return;
    }
    let scheduler;
    try {
      scheduler = await loadAutoSchedule();
    } catch {
      showToast(lang === "zh" ? "自动排程模块暂未就绪，请检查网络后重试" : "Auto-scheduler could not be loaded. Check your connection and retry.");
      return;
    }
    placementReturnScrollTopRef.current = null;
    setLocatedPlacementTaskId(null);
    const visibleRange = getTimelineRangeFor(timelineView, timelineWindowAnchorDate);
    const placementSnapshot = {
      visibleRange,
      visibleEvents: getScheduledEventsForRange(visibleRange),
    };
    const choices = findCandidatePlacementChoices(task, placementSnapshot, scheduler);
    const preview = choices[0];
    if (!preview) {
      const noSlotMessage = visibleRange.length === 1
        ? visibleRange[0] === today ? "toast.noSlotToday" : "toast.noSlotOnDate"
        : "toast.noSlotFound";
      showToast(t(lang, noSlotMessage));
      return;
    }
    writePlacementChoices(choices);
    void enrichTaskInBackground(task).then((updatedTask) => {
      if (!updatedTask || taskDuration(updatedTask) === taskDuration(task) || placementPreviewRef.current?.taskId !== taskId) return;
      const calibratedChoices = findCandidatePlacementChoices(updatedTask, placementSnapshot, scheduler);
      const calibratedPreview = calibratedChoices[0];
      if (!calibratedPreview || placementPreviewRef.current?.taskId !== taskId) return;
      writePlacementChoices(calibratedChoices);
    });
  }

  function locateCandidatePlacement(taskId: string, schedule: CandidateScheduleSummary) {
    if (!timelineRef.current) return;
    placementReturnScrollTopRef.current = timelineRef.current.scrollTop;
    setLocatedPlacementTaskId(taskId);
    requestTimelineFocus({ date: schedule.date, startTime: schedule.startTime, source: "placement", behavior: "smooth" });
  }

  function returnFromCandidatePlacement(taskId: string) {
    const scrollTop = placementReturnScrollTopRef.current;
    if (scrollTop !== null && timelineRef.current) timelineRef.current.scrollTo({ top: scrollTop, behavior: "smooth" });
    placementReturnScrollTopRef.current = null;
    setLocatedPlacementTaskId(null);
    if (placementPreviewRef.current?.taskId === taskId) cancelPlacementPreview();
  }

  function confirmPlacementPreview(taskId: string) {
    if (!placementPreview || placementPreview.taskId !== taskId) return;
    confirmPlacementChoice(placementPreview);
  }

  function confirmPlacementChoice(choice: PlacementChoice) {
    preserveTimelineViewportOnNextDataChange();
    applyCandidateTimeSettings(choice.taskId, {
      date: choice.date,
      startTime: choice.startTime,
      durationMinutes: choice.durationMinutes,
      allDay: false,
    }, { focusTimeline: false });
    writePlacementChoices([]);
    placementReturnScrollTopRef.current = null;
    setLocatedPlacementTaskId(null);
  }

  async function scheduleCandidateOnDate(taskId: string, date: string) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    let scheduler;
    try {
      scheduler = await loadAutoSchedule();
    } catch {
      showToast(lang === "zh" ? "自动排程模块暂未就绪，请检查网络后重试" : "Auto-scheduler could not be loaded. Check your connection and retry.");
      return;
    }
    const proposed = findCandidatePlacement(task, date, undefined, scheduler);
    const choice = placementChoiceFromProposal(proposed);
    if (!choice) {
      showToast(t(lang, date === today ? "toast.noSlotToday" : "toast.noSlotOnDate"));
      return;
    }
    confirmPlacementChoice(choice);
  }

  function saveTaskRecurrence(taskId: string, recurrence?: TaskRecurrence) {
    updateTask(taskId, {
      recurrence,
      ...(recurrence?.mode === "scheduled"
        ? { plannedForDate: recurrence.startDate || today, executionLane: undefined }
        : {}),
    });
    if (recurrence?.mode === "scheduled" && recurrence.startDate && recurrence.startTime) {
      requestTimelineFocus({
        date: recurrence.startDate,
        startTime: recurrence.startTime,
        taskId,
        source: "recurrence",
      });
    }
  }

  function createScheduledRecord(task: Task, scheduledDate: string, scheduledStart: string, durationMinutes: number, { preserveTime = false } = {}): TimelineRecord {
    const now = workspaceNow().toISOString();
    const startTime = preserveTime ? scheduledStart : normalizeTaskStartTime(scheduledStart);
    const duration = preserveTime ? durationMinutes : normalizeTaskDuration(durationMinutes);
    return {
      id: uid(`${task.id}_rec`),
      taskId: task.id,
      scheduledDate,
      scheduledStart: startTime,
      ...calculateTimelineRecordEnd(scheduledDate, startTime, duration),
      executionStatus: "scheduled",
      createdAt: now,
    };
  }

  function commitDragCreatedTask(state: NonNullable<DragCreateState>, title: string, projectId: string | null, subtasks: Subtask[] = [], openDetails = false, completed = false) {
    const current = dataRef.current;
    if (!current) return;
    const { date, startMinutes, endMinutes } = state;
    const startTime = minutesToTime(startMinutes);
    const durationMinutes = endMinutes - startMinutes;
    const task = makeSmartTask({ ...defaultForm("task"), title, projectId: projectId || "", dueDate: "", estimatedHours: durationMinutes / 60 });
    const scheduledRecord = createScheduledRecord(task, date, startTime, durationMinutes);
    const created = { ...current, tasks: [...current.tasks, { ...task, subtasks, plannedForDate: date, executionLane: undefined, timelineRecords: [scheduledRecord] }] };
    void saveTaskOperation(completed ? toggleTaskCompletion(created, scheduledRecord.id, workspaceNow().toISOString()) : created, "create");
    requestTimelineFocus({ date, startTime, taskId: scheduledRecord.id, source: "schedule" });
    revealResizeHandles(scheduledRecord.id);
    setDragCreate(null);
    if (openDetails) {
      rememberLayerTrigger("drawer");
      setAddType("task");
      setEditingId(task.id);
      setEditingRecordId(scheduledRecord.id);
      setEditingOccurrence(null);
      setMobileTaskSummary(false);
      setForm({
        ...defaultForm("task"),
        title: task.title,
        projectId: task.projectId || "",
        scheduledDate: date,
        dueDate: "",
        dueTime: startTime,
        endDate: scheduledRecord.scheduledEndDate || date,
        endTime: scheduledRecord.scheduledEnd,
        category: task.category,
        priority: task.priority,
        importance: task.importance ?? null,
        urgency: task.urgency ?? null,
        estimatedHours: durationMinutes / 60,
        durationTouched: true,
      });
      setDrawerOpen(true);
    }
    showToast(t(lang, "timeline.addedToTimeline"));
  }

  function updateDragCreateRange(edge: "start" | "end", minutes: number) {
    setDragCreate((current) => {
      if (!current) return current;
      const snapped = Math.round(minutes / SLOT_MINUTES) * SLOT_MINUTES;
      let startMinutes = current.startMinutes;
      let endMinutes = current.endMinutes;
      if (edge === "start") startMinutes = Math.min(Math.max(snapped, TIMELINE_START * 60), endMinutes - SLOT_MINUTES);
      else endMinutes = Math.max(Math.min(snapped, TIMELINE_END * 60), startMinutes + SLOT_MINUTES);
      return {
        ...current,
        startMinutes,
        endMinutes,
        top: current.top + ((startMinutes - current.startMinutes) / SLOT_MINUTES) * timelineSlotHeight,
        height: ((endMinutes - startMinutes) / SLOT_MINUTES) * timelineSlotHeight,
      };
    });
  }

  function beginDragCreateResize(event: React.PointerEvent, edge: "start" | "end") {
    event.preventDefault();
    event.stopPropagation();
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const initial = dragCreate;
    if (!initial) return;
    const captureTarget = event.currentTarget;
    try { captureTarget.setPointerCapture(event.pointerId); } catch { /* Pointer may already be captured. */ }
    dragCreateSuppressClickRef.current = true;
    setResizingDragCreate(true);
    const nativeEvent = event.nativeEvent;
    void import("./MobileTaskSummary").then(({ beginVerticalResize }) => beginVerticalResize(
      nativeEvent,
      timelineSlotHeight,
      (steps) => updateDragCreateRange(edge, (edge === "start" ? initial.startMinutes : initial.endMinutes) + steps * SLOT_MINUTES),
      () => {
        setResizingDragCreate(false);
        window.setTimeout(() => { dragCreateSuppressClickRef.current = false; }, 80);
      },
      captureTarget,
    )).catch(() => {
      setResizingDragCreate(false);
      dragCreateSuppressClickRef.current = false;
    });
  }

  function handleDragCreateHandleKeyDown(event: React.KeyboardEvent, edge: "start" | "end") {
    if (!dragCreate) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === "ArrowDown" ? SLOT_MINUTES : -SLOT_MINUTES;
      const baseMinutes = edge === "start" ? dragCreate.startMinutes : dragCreate.endMinutes;
      updateDragCreateRange(edge, baseMinutes + delta);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      const draftForm = event.currentTarget.closest(".drag-create-preview")?.querySelector<HTMLFormElement>("form.drag-create-quick-add");
      if (draftForm) draftForm.requestSubmit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDragCreate(null);
    }
  }

  function createOccurrenceExceptionRecord(task: Task, scheduledDate: string, scheduledStart: string, executionStatus: TimelineRecord["executionStatus"]) {
    const end = calculateTimelineRecordEnd(
      scheduledDate,
      scheduledStart,
      task.recurrence?.durationMinutes || taskDuration(task),
    );
    return {
      id: `${task.id}_occ_${executionStatus}_${Date.now().toString(36)}`,
      taskId: task.id,
      scheduledDate,
      scheduledStart,
      ...end,
      executionStatus,
      createdAt: workspaceNow().toISOString(),
    } as TimelineRecord;
  }

  function setRecurringOccurrenceOutcome(build: OccurrenceOutcomeBuilder, cancelled = false) {
    const current = dataRef.current;
    const result = current && build(current);
    if (!result) return;
    void saveTaskOperation(result.data, "edit");
    setEditingRecordId(result.recordId);
    setEditingOccurrence(null);
  }

  function editTaskSchedule(taskId: string, source: TaskScheduleRange, next: TaskScheduleRange, duration: number, recordId?: string, occurrence?: EditingOccurrence, fromTimeline = false) {
    const current = dataRef.current;
    const task = current?.tasks.find((item) => item.id === taskId);
    if (!current || !task) return lang === "zh" ? "找不到此任务。" : "This task is no longer available.";
    const records = task.timelineRecords || [];
    const record = records.find((item) => item.id === recordId);
    const previousDate = record?.scheduledDate || occurrence?.scheduledDate || task.scheduledDate;
    const previousStart = record?.scheduledStart || occurrence?.scheduledStart || task.scheduledStart;
    if ((recordId && !record) || previousDate !== source.date || previousStart !== source.start
      || (record && (record.scheduledEnd !== source.end || normalizeTimelineRecord(record).scheduledEndDate !== source.endDate))
      || (occurrence && (!hasRecurrenceOccurrenceOnDate(task, occurrence.scheduledDate) || records.some((item) => item.scheduledDate === occurrence.scheduledDate)))) {
      return lang === "zh" ? "日程已更新，请关闭弹窗后重试。" : "This schedule changed. Close the editor and try again.";
    }
    if (next.date !== source.date && hasRecurringRule(task) && !canMoveRecurringOccurrence(task, next.date, recordId)) {
      return lang === "zh" ? "这天已有此任务的日程，请选另一天。" : "This task already has a schedule on that date. Choose another date.";
    }
    const moved = record
      ? rescheduleTimelineRecord(record, next.date, next.start, duration)
      : createScheduledRecord(task, next.date, next.start, duration, { preserveTime: true });
    const nextRecords = record ? records.map((item) => item.id === record.id ? moved : item) : [...records, moved];
    if (next.date !== source.date && hasRecurrenceOccurrenceOnDate(task, source.date)
      && !nextRecords.some((item) => item.scheduledDate === source.date)) {
      nextRecords.push(createOccurrenceExceptionRecord(task, source.date, task.recurrence!.startTime!, "cancelled"));
    }
    const legacy = !record && !occurrence;
    if (legacy) moved.executionStatus = task.executionStatus || (task.completed ? "completed" : "scheduled");
    const updated: Task = {
      ...task,
      ...(legacy ? { scheduledDate: undefined, scheduledStart: undefined, scheduledEnd: undefined, executionStatus: undefined } : {}),
      timelineRecords: nextRecords,
      updatedAt: workspaceNow().toISOString(),
    };
    void saveTaskOperation({ ...current, tasks: current.tasks.map((item) => item.id === taskId ? updated : item) }, "reschedule", { slot: { id: moved.id, date: next.date, start: next.start, minutes: duration }, toast: lang === "zh" ? "已改期" : "Rescheduled" });
    if (!fromTimeline) {
      setEditingRecordId(moved.id);
      setEditingOccurrence(null);
    }
    return undefined;
  }

  function cancelAllRecurringFuture(taskId: string, cutoffDate: string) {
    if (!data) return;
    const now = workspaceNow().toISOString();
    void saveTaskOperation({
      ...data,
      tasks: data.tasks.map((task) => {
        if (task.id !== taskId) return task;
        return {
          ...task,
          recurrence: undefined,
          scheduledDate: task.scheduledDate && task.scheduledDate >= cutoffDate ? undefined : task.scheduledDate,
          scheduledStart: task.scheduledDate && task.scheduledDate >= cutoffDate ? undefined : task.scheduledStart,
          scheduledEnd: task.scheduledDate && task.scheduledDate >= cutoffDate ? undefined : task.scheduledEnd,
          timelineRecords: (task.timelineRecords || []).filter((record) =>
            record.executionStatus === "completed" || record.scheduledDate < cutoffDate
          ),
          updatedAt: now,
        };
      }),
    });
    showToast(t(lang, "toast.futureRecurringCleared"));
  }

  function applyCandidateTimeSettings(taskId: string, settings: CandidateTimeSettings, options: { focusTimeline?: boolean } = {}) {
    const task = data?.tasks.find((item) => item.id === taskId);
    if (!task || !data) return;
    const now = workspaceNow().toISOString();
    const filteredRecords = (task.timelineRecords || []).filter((record) => record.executionStatus !== "scheduled");
    const updatedTask: Task = settings.clearSchedule || settings.allDay
      ? {
          ...task,
          dueDate: task.dueDate || addDays(settings.date, 1),
          dueDateSource: task.dueDate ? task.dueDateSource : "automatic",
          plannedForDate: settings.date,
          executionLane: settings.clearSchedule ? "candidate" : undefined,
          scheduledDate: settings.allDay ? settings.date : undefined,
          scheduledStart: undefined,
          scheduledEnd: undefined,
          executionStatus: undefined,
          timelineRecords: filteredRecords,
          updatedAt: now,
        }
      : {
          ...task,
          dueDate: task.dueDate || addDays(settings.date, 1),
          dueDateSource: task.dueDate ? task.dueDateSource : "automatic",
          plannedForDate: settings.date,
          executionLane: undefined,
          scheduledDate: undefined,
          scheduledStart: undefined,
          scheduledEnd: undefined,
          executionStatus: undefined,
          timelineRecords: [
            ...(mobileExecution ? task.timelineRecords || [] : filteredRecords),
            createScheduledRecord(task, settings.date, settings.startTime, settings.durationMinutes),
          ],
          updatedAt: now,
        };
    void saveTaskOperation({
      ...data,
      tasks: data.tasks.map((item) => item.id === taskId ? updatedTask : item),
    }, settings.clearSchedule ? "unschedule" : "schedule");
    if (!settings.clearSchedule && !settings.allDay && options.focusTimeline !== false) {
      requestTimelineFocus({
        date: settings.date,
        startTime: settings.startTime,
        taskId,
        source: "schedule",
      });
    }
    showToast(settings.clearSchedule ? t(lang, "toast.clearedSchedule") : settings.allDay ? t(lang, "toast.setToAllDay") : t(lang, "drawer.scheduledOnTimeline"));
  }

  function scheduleTask(taskId: string, startTime: string, moveLegacyAllDay = false) {
    preserveTimelineViewportOnNextDataChange();
    const targetDate = dragTargetDateRef.current || timelineDate;
    if (taskId.startsWith("habit:")) {
      scheduleHabitAt(taskId.slice("habit:".length), targetDate, startTime, false);
      setHoverSlot("");
      setDrag(null);
      dragTargetDateRef.current = "";
      return;
    }
    if (isEventDisplayTask(taskId)) {
      setHoverSlot("");
      setDrag(null);
      dragTargetDateRef.current = "";
      return;
    }
    const allDayRecord = recordByIdMap.get(taskId);
    const allDayOwner = recordToTaskMap.get(taskId);
    if (allDayRecord && allDayOwner && !allDayRecord.scheduledStart && !allDayRecord.scheduledEnd) {
      moveTimelineRecord(taskId, startTime, targetDate, taskDuration(allDayOwner));
      setHoverSlot("");
      setDrag(null);
      dragTargetDateRef.current = "";
      return;
    }
    commitShelfSchedule(taskId, targetDate, startTime, { moveLegacyAllDay });
    setHoverSlot("");
    setDrag(null);
    dragTargetDateRef.current = "";
  }

  function toggleHabitDaily(habitId: string, completed: boolean) {
    toggleHabitForDate(habitId, today, completed);
  }

  function toggleHabitForDate(habitId: string, date: string, completed: boolean) {
    const current = dataRef.current;
    const habit = current?.habits?.find(item => item.id === habitId);
    if (!current || !habit || !habitsEnabled) return;
    void saveTaskOperation(toggleHabitCompletion(current, habitId, date, completed), completed ? "complete" : "reopen", {
      title: habit.title,
    });
  }

  function scheduleHabitAt(habitId: string, date: string, startTime: string, focusTimeline = true) {
    const current = dataRef.current;
    const habit = current?.habits?.find(item => item.id === habitId);
    if (!current || !habit || !habitsEnabled) return;
    if (!focusTimeline) preserveTimelineViewportOnNextDataChange();
    const result = scheduleHabitRecord(current, habitId, date, startTime);
    void saveTaskOperation(result.data, "schedule", { title: habit.title, toast: lang === "zh" ? "习惯已安排" : "Habit scheduled" });
    if (focusTimeline) requestTimelineFocus({ date, startTime, taskId: result.recordId, source: "schedule" });
  }

  function focusHabitSchedule(recordId: string) {
    const current = dataRef.current;
    if (!current) return;
    const owner = current.tasks.find((item) => (item.timelineRecords || []).some((record) => record.id === recordId));
    const record = owner?.timelineRecords?.find((item) => item.id === recordId);
    if (!owner || !record) return;
    setSelectedDate(record.scheduledDate);
    setTimelineView("daily");
    requestTimelineFocus({ date: record.scheduledDate, startTime: record.scheduledStart, taskId: record.id, source: "schedule" });
  }

  function openHabitDetail(habitId: string) {
    if (!settings || !habitsEnabled) return;
    setNewHabitDraft(null);
    setEditingHabitId(habitId);
    setHabitPanel("detail");
  }

  function openHabitOverview() {
    if (!settings || !habitsEnabled) return;
    setNewHabitDraft(null);
    setEditingHabitId(null);
    setHabitPanel("overview");
  }

  function createHabit() {
    if (!data || !habitsEnabled) return;
    const now = workspaceNow().toISOString();
    const habit: Habit = {
      id: uid("habit"),
      title: "",
      defaultDurationMinutes: 15,
      startDate: today,
      frequencyRule: "daily",
      activeWeekdays: [1, 2, 3, 4, 5],
      order: Date.now(),
      createdAt: now,
      updatedAt: now,
    };
    setNewHabitDraft(habit);
    setEditingHabitId(habit.id);
    setHabitPanel("detail");
  }

  function saveHabitEdit(habitId: string, patch: Partial<Habit>) {
    const current = dataRef.current;
    if (!current || !habitsEnabled) return;
    const source = newHabitDraft?.id === habitId && !current.habits?.some((habit) => habit.id === habitId)
      ? { ...current, habits: [...(current.habits || []), newHabitDraft] }
      : current;
    const next = updateHabit(source, habitId, patch);
    void saveTaskOperation(next, source === current ? "edit" : "create", { title: next.habits?.find(item => item.id === habitId)?.title });
  }

  function toggleHabitArchive(habitId: string, archived: boolean) {
    const current = dataRef.current;
    const habit = current?.habits?.find(item => item.id === habitId);
    if (!current || !habit) return;
    const message = archived ? (lang === "zh" ? "习惯已归档" : "Habit archived") : (lang === "zh" ? "习惯已恢复" : "Habit restored");
    void saveTaskOperation(archiveHabit(current, habitId, archived), "edit", { title: habit.title, toast: message });
  }

  function deleteHabitPermanently(habitId: string) {
    const current = dataRef.current;
    const habit = current?.habits?.find(item => item.id === habitId);
    if (!current) return;
    setNewHabitDraft(null);
    if (habit) void saveTaskOperation(removeHabit(current, habitId), "delete", {
      title: habit.title, toast: lang === "zh" ? "习惯已删除" : "Habit deleted",
    });
    setEditingHabitId(null);
    setHabitPanel("overview");
  }

  function unscheduleHabit(habitId: string, date: string) {
    const current = dataRef.current;
    const habit = current?.habits?.find(item => item.id === habitId);
    if (!current || !habit) return;
    void saveTaskOperation(unscheduleHabitRecord(current, habitId, date), "unschedule", {
      title: habit.title, toast: lang === "zh" ? "习惯已移回候选区" : "Habit moved back to candidates",
    });
    setDrag(null);
    setHoverSlot("");
  }

  function habitScheduleFromTimelineTask(taskId: string) {
    const current = dataRef.current;
    return current ? habitScheduleForTask(current, resolveTimelineRecordId(taskId)) : null;
  }

  function shelfTimelineDropTarget(point: { x: number; y: number }) {
    const element = document.elementFromPoint(point.x, point.y);
    const monthDate = element?.closest<HTMLElement>(".df-month-cell[data-date]")?.dataset.date;
    const allDayDate = element?.closest<HTMLElement>("[data-all-day-date]")?.dataset.allDayDate;
    if (monthDate || allDayDate) return { date: (monthDate || allDayDate)!, startTime: "" };
    if (!element || !timelineRef.current?.contains(element)) return;
    return resolveDropTarget(point.x, point.y);
  }

  function previewShelfTimelineDrop(owner: Task, point: { x: number; y: number } | null, subtaskId?: string) {
    setPlanningDragging(Boolean(point));
    updateSideWorkspaceDragExposure(point);
    const snapshot = dataRef.current;
    const task = point && snapshot ? shelfTask(snapshot, owner.id,
      subtaskId ? { id: subtaskId, draftTaskId: `shelf-preview:${subtaskId}` } : undefined) : undefined;
    const hit = point && task ? shelfTimelineDropTarget(point) : undefined;
    const target = hit && task && canScheduleShelfTask(task, hit.date) ? hit : undefined;
    setHoverSlot(target?.startTime || "");
    dragTargetDateRef.current = target?.date || "";
    setMonthDropDate(timelineView === "month" ? target?.date || "" : "");
    setAllDayDragDate(timelineView !== "month" && target && !target.startTime ? target.date : "");
    setDrag(target && task ? { taskId: task.id, shelfTask: task, kind: "candidate", source: "candidate", duration: taskDuration(task) } : null);
  }

  function projectProgressDropTarget(point: { x: number; y: number }) {
    const hit = document.elementFromPoint(point.x, point.y);
    const grid = getDropGridAndDays().gridEl;
    if (timelineView === "month" || !hit || !grid?.contains(hit) || !timelineRef.current?.contains(hit)) return;
    const target = resolveDropTarget(point.x, point.y);
    return target?.startTime ? target : undefined;
  }

  function previewProjectProgressDrop(project: Project, point: { x: number; y: number } | null) {
    setPlanningDragging(Boolean(point));
    updateSideWorkspaceDragExposure(point);
    const target = point ? projectProgressDropTarget(point) : undefined;
    setHoverSlot(target?.startTime || "");
    dragTargetDateRef.current = target?.date || "";
    const task = projectProgressDisplayTask(project);
    setDrag(target ? { taskId: task.id, shelfTask: task, kind: "candidate", source: "candidate", duration: PROJECT_PROGRESS_MINUTES } : null);
    return Boolean(target);
  }

  function runProjectProgressMutation(mutation: ProjectProgressMutation) {
    const workspaceKey = loadedWorkspaceKeyRef.current;
    void import("./utils/projectProgressActions").then(({ mutateProjectProgress }) => mutateProjectProgress({
      current: () => workspaceKey === loadedWorkspaceKeyRef.current ? dataRef.current : null,
      now: workspaceNow,
      lang,
      save: (next, meta) => { preserveTimelineViewportOnNextDataChange(); void saveTaskOperation(next, meta?.kind || "edit", meta ? { title: meta.title, toast: meta.toast } : undefined); },
      notify: () => {},
      undo: () => {},
    }, mutation)).catch(() => {
      if (workspaceKey === loadedWorkspaceKeyRef.current) showToast(lang === "zh" ? "无法修改项目时间块，请重试" : "Could not change the project block. Try again.");
    });
  }

  function commitProjectProgressDrop(project: Project, point: { x: number; y: number }) {
    setPlanningDragging(false);
    const target = projectProgressDropTarget(point);
    if (!target) return false;
    runProjectProgressMutation({ kind: "schedule", projectId: project.id, date: target.date, start: target.startTime });
    return true;
  }

  function beginProjectHeaderDrag(event: React.PointerEvent<HTMLElement>, project: Project) {
    beginShelfDrag(event, projectProgressDisplayTask(project), "candidate", { allowCandidateReorder: false, project });
  }

  function deleteProjectProgress(id: string) {
    runProjectProgressMutation({ kind: "delete", id });
    setEditingProjectProgressId("");
    void closeTaskDrawer();
  }

  function setProjectArchived(projectId: string, archived: boolean) {
    const latest = dataRef.current;
    const project = latest?.projects.find(item => item.id === projectId);
    if (!latest || !project || Boolean(project.archivedAt) === archived) return;
    updateProject(projectId, { archivedAt: archived ? workspaceNow().toISOString() : undefined });
    void closeTaskDrawer();
    showToast(archived ? (lang === "zh" ? "项目已归档" : "Project archived") : (lang === "zh" ? "项目已恢复" : "Project restored"));
  }

  function addProjectDrawerTask(projectId: string, title: string) {
    const latest = dataRef.current;
    const project = latest?.projects.find(item => item.id === projectId && !item.archivedAt);
    if (!latest || !project || !title.trim()) return;
    const task = makeTask({ ...defaultForm("task"), title: title.trim(), projectId: project.id });
    void saveTaskOperation({ ...latest, tasks: [...latest.tasks, task] }, "create");
  }

  function commitShelfTimelineDrop(task: Task, point: { x: number; y: number }, subtaskId?: string) {
    setPlanningDragging(false);
    const target = shelfTimelineDropTarget(point);
    if (!target) return false;
    const subtask = subtaskId ? { id: subtaskId, draftTaskId: uid("task") } : undefined;
    return Boolean(commitShelfSchedule(task.id, target.date, target.startTime, { subtask }));
  }

  function returnTimelineTaskToCandidates(taskId: string, date = today) {
    const habitSchedule = habitScheduleFromTimelineTask(taskId);
    if (habitSchedule) {
      unscheduleHabit(habitSchedule.habitId, habitSchedule.date);
      return;
    }
    const current = dataRef.current;
    if (!current) return;
    let next = returnScheduledTaskToToday(current, resolveTimelineRecordId(taskId), date).data;
    const recurringOwner = next === current ? occurrenceToTaskMap.get(taskId) : undefined;
    const occurrence = recurringOwner && scheduledTasks.find((task) => task.id === taskId);
    if (recurringOwner && occurrence?.scheduledDate && occurrence.scheduledStart) {
      const exception = createOccurrenceExceptionRecord(recurringOwner, occurrence.scheduledDate, occurrence.scheduledStart, "cancelled");
      next = { ...current, tasks: current.tasks.map((task) => task.id === recurringOwner.id
        ? { ...task, timelineRecords: [...(task.timelineRecords || []), exception], updatedAt: exception.createdAt }
        : task) };
    }
    if (next === current) return;
    preserveTimelineViewportOnNextDataChange();
    void saveTaskOperation(next, "unschedule", { toast: lang === "zh" ? "已取消这个时间块" : "Time block removed" });
    setDrag(null);
    setHoverSlot("");
  }

  function beginHabitDrag(event: React.PointerEvent, habit: Habit) {
    if (!settings || !habitsEnabled) return;
    beginShelfDrag(event, habitDragTask(habit, timelineDate), "candidate", {
      allowCandidateReorder: false,
      onSchedule: (date, startTime) => scheduleHabitAt(habit.id, date, startTime, false),
    });
  }

  function unscheduleTask(taskId: string) {
    if (!data) return;
    preserveTimelineViewportOnNextDataChange();
    void saveTaskOperation({
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              plannedForDate: today,
              executionLane: "candidate",
              scheduledDate: undefined,
              scheduledStart: undefined,
              scheduledEnd: undefined,
              executionStatus: undefined,
              timelineRecords: (t.timelineRecords || []).filter((r) => r.executionStatus === "completed"),
              updatedAt: workspaceNow().toISOString(),
            }
          : t
      ),
    }, "unschedule");
    showToast(t(lang, "toast.movedBackToCandidates"));
    setDrag(null);
    setHoverSlot("");
  }

  function markCandidateUnfinished(taskId: string) {
    const current = dataRef.current;
    if (!current) return;
    preserveTimelineViewportOnNextDataChange();
    const now = workspaceNow().toISOString();
    void saveTaskOperation({
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId ? {
        ...task,
        completed: false,
        plannedForDate: today,
        executionLane: "candidate",
        executionStatus: "returned_unfinished",
        timelineRecords: (task.timelineRecords || []).map((record) => record.executionStatus === "scheduled"
          ? { ...record, executionStatus: "returned_unfinished" as const }
          : record),
        updatedAt: now,
      } : task),
    });
    showToast(lang === "zh" ? "已保留为未完成任务" : "Kept as incomplete");
  }

  function returnToPlanning(taskId: string) {
    updateTask(taskId, {
      plannedForDate: undefined,
      executionLane: undefined,
      scheduledDate: undefined,
      scheduledStart: undefined,
      scheduledEnd: undefined
    });
    showToast(t(lang, "toast.putBackToPlanning"));
  }

  function getDropGridAndDays(): { gridEl: HTMLElement | null; scrollEl: HTMLElement | null; visDays: string[] } {
    const visDays = timelineView === "daily"
      ? dailyTimelineDates
      : getVisibleDays(timelineView === "weekly" ? "weekly" : timelineView === "3day" ? "3day" : "daily", timelineDate);
    if (timelineView === "3day" || timelineView === "weekly") {
      const gridEl = timeGridRef.current || document.querySelector('.df-time-grid');
      const scrollEl = timelineRef.current;
      return { gridEl: gridEl as HTMLElement | null, scrollEl, visDays };
    }
    return { gridEl: timelineCanvasRef.current, scrollEl: timelineRef.current, visDays };
  }

  /** Apply a timeline gesture to one occurrence using the same rules as the schedule editor. */
  function rescheduleRecurringTimelineBlock(displayId: string, date: string | undefined, start: string, duration?: number): boolean {
    const current = dataRef.current;
    if (!current) return false;
    const occurrence = parseRecurrenceOccurrenceId(displayId);
    const recordId = resolveTimelineRecordId(displayId);
    const owner = occurrence ? current.tasks.find(task => task.id === occurrence.taskId)
      : current.tasks.find(task => task.timelineRecords?.some(record => record.id === recordId));
    if (!owner || !hasRecurringRule(owner)) return false;
    const record = occurrence ? undefined : owner.timelineRecords?.find(item => item.id === recordId);
    const sourceDate = record?.scheduledDate || occurrence?.scheduledDate;
    const sourceStart = record?.scheduledStart || occurrence?.scheduledStart;
    if (!sourceDate || !sourceStart) return true;
    const sourceEnd = record ? normalizeTimelineRecord(record)
      : calculateTimelineRecordEnd(sourceDate, sourceStart, owner.recurrence?.durationMinutes || taskDuration(owner));
    date ||= sourceDate;
    duration ||= record ? timelineRecordDurationMinutes(record) : owner.recurrence?.durationMinutes || taskDuration(owner);
    const nextEnd = calculateTimelineRecordEnd(date, start, duration);
    const error = editTaskSchedule(owner.id,
      { date: sourceDate, start: sourceStart, endDate: sourceEnd.scheduledEndDate || sourceDate, end: sourceEnd.scheduledEnd },
      { date, start, endDate: nextEnd.scheduledEndDate || date, end: nextEnd.scheduledEnd },
      duration, record?.id, occurrence, true);
    if (error) showToast(error);
    return true;
  }

  /** Move a TimelineRecord to a new start time, preserving duration. */
  function moveTimelineRecord(recordId: string, newStart: string, newDate?: string, durationMinutes?: number) {
    if (rescheduleRecurringTimelineBlock(recordId, newDate, newStart, durationMinutes)) return;
    const current = dataRef.current;
    if (!current) return;
    const sourceRecordId = resolveTimelineRecordId(recordId);
    const now = workspaceNow().toISOString();
    void saveTaskOperation({
      ...current,
      tasks: current.tasks.map((task) => {
        const records = task.timelineRecords;
        if ((!records || records.length === 0) && task.id === sourceRecordId && task.scheduledStart) {
          // Cross-midnight spans (e.g. 23:30→00:30) must keep their 60m duration
          // instead of collapsing to a negative / wrap-broken value.
          const duration = durationMinutes ?? clockTimeSpanMinutes(task.scheduledStart, task.scheduledEnd || addMinutes(task.scheduledStart, taskDuration(task)));
          return {
            ...task,
            scheduledDate: newDate || task.scheduledDate,
            scheduledStart: newStart,
            scheduledEnd: addMinutes(newStart, duration),
            updatedAt: now,
          };
        }
        if (!records) return task;
        const idx = records.findIndex((r) => r.id === sourceRecordId);
        if (idx === -1) return task;
        const updated = [...records];
        updated[idx] = rescheduleTimelineRecord(
          updated[idx],
          newDate || updated[idx].scheduledDate,
          newStart,
          durationMinutes,
        );
        return { ...task, timelineRecords: updated, updatedAt: now };
      }),
    }, "reschedule", {
      slot: newDate && durationMinutes ? { id: sourceRecordId, date: newDate, start: newStart, minutes: durationMinutes } : undefined,
      toast: (lang === "zh" ? "已改期" : "Rescheduled") + (newDate && durationMinutes ? formatCourseOverlapSuffix(newDate, newStart, durationMinutes) : ""),
    });
  }

  function beginBlockDrag(event: React.PointerEvent, task: Task) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button,input,textarea,select")) return;
    if (isExternalCalendarDisplayTask(task)) {
      showToast(lang === "zh" ? "外部日历事项为只读" : "External calendar events are read-only");
      return;
    }
    if (isEventDisplayTask(task)) return;
    const target = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const portraitReturn = mobileExecution && !candidateDrawerOpen
      && !isEventDisplayTask(task) && !task.completed
      && (!task.executionStatus || task.executionStatus === "scheduled");
    const overReturn = (x: number, y: number) => portraitReturn && Boolean(
      document.elementFromPoint(x, y)?.closest("[data-portrait-return-target]"),
    );
    const overCandidates = (x: number, y: number) => Boolean(
      document.elementFromPoint(x, y)?.closest(".df-candidate-panel, .df-mobile-candidates-trigger"),
    );
    const owningRecord = recordByIdMap.get(task.id);
    const progressBlock = findProgressBlock(task.projectProgressBlockId);
    const duration = owningRecord ? timelineRecordDurationMinutes(owningRecord) : progressBlock
      ? progressBlockSpan(progressBlock) : taskDuration(task);
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetPx = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
    const sourceDate = owningRecord?.scheduledDate || progressBlock?.scheduledDate;
    const sourceStart = owningRecord?.scheduledStart || progressBlock?.scheduledStart;
    const sliceOffset = sourceDate && sourceStart && task.scheduledDate && task.scheduledStart
      ? calendarDateTimeSpanMinutes(sourceDate, sourceStart, task.scheduledDate, task.scheduledStart) : 0;
    const offsetMinutes = sliceOffset + Math.max(Math.round((offsetPx / timelineSlotHeight) * SLOT_MINUTES), 0);
    let active = false;
    let holdCancelled = false;
    let holdReady = !compactLayout || event.pointerType !== "touch";
    let latestPointer = event.nativeEvent;
    let autoScrollFrame = 0;
    const holdTimer = holdReady ? undefined : window.setTimeout(() => {
      holdReady = true;
      revealResizeHandles(resolveTimelineRecordId(task.id));
      target.dataset.touchDragArmed = "true";
      window.navigator.vibrate?.(8);
    }, 320);
    // Keep native scrolling until the hold is armed. Changing touch-action
    // mid-gesture cannot prevent the browser from cancelling pointer events.
    const holdTouch = (touchEvent: TouchEvent) => {
      if (holdReady && !holdCancelled && touchEvent.touches.length === 1) touchEvent.preventDefault();
    };
    target.addEventListener("touchmove", holdTouch, { passive: false });
    const clearHold = () => {
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      window.cancelAnimationFrame(autoScrollFrame);
      setAllDayDragOver(false);
      setAllDayDragDate("");
      delete target.dataset.touchDragArmed;
      target.removeEventListener("touchmove", holdTouch);
    };
    const jumpDate = (tap: PointerEvent) => {
      if (!active || tap.pointerId === pointerId) return;
      const control = document.elementFromPoint(tap.clientX, tap.clientY)?.closest<HTMLElement>("[data-date],.df-compact-date-picker-trigger");
      const date = control?.dataset.date;
      if (date) {
        setSelectedDate(date);
        dragTargetDateRef.current = date;
        window.navigator.vibrate?.(6);
      } else if (control?.classList.contains("df-compact-date-picker-trigger")) setMobileDatePickerOpen(true);
    };
    suppressBlockClickRef.current = false;
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      latestPointer = moveEvent;
      const distance = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (!holdReady) {
        if (distance >= 8) {
          holdCancelled = true;
          clearHold();
        }
        return;
      }
      if (holdCancelled) return;
      if (!active && distance < 5) return;
      if (!active) {
        moveEvent.preventDefault();
        active = true;
        autoScrollFrame = window.requestAnimationFrame(scrollAtEdge);
        if (holdTimer !== undefined) window.clearTimeout(holdTimer);
        delete target.dataset.touchDragArmed;
        target.classList.add("is-dragging");
        target.classList.add("is-dragging-source");
        document.body.classList.add("df-timeline-pointer-drag");
        suppressBlockClickRef.current = true;
        setDragCreate(null);
        const blockRect = rect;
        const offX = Math.min(Math.max(event.clientX - blockRect.left, 0), blockRect.width);
        const offY = Math.min(Math.max(event.clientY - blockRect.top, 0), blockRect.height);
        setDrag({
          taskId: task.id,
          shelfTask: task.projectProgressBlockId ? task : undefined,
          kind: "block",
          source: "timeline",
          portraitReturn,
          duration,
          offsetMinutes,
          pointer: { x: moveEvent.clientX, y: moveEvent.clientY },
          sourceRect: { width: blockRect.width, height: blockRect.height },
          offset: { x: offX, y: offY },
          outsideTimeline: pointerOutsideTimeline(moveEvent.clientX, moveEvent.clientY),
        });
      }
      setDragOverlayPointer({ x: moveEvent.clientX, y: moveEvent.clientY });
      const overRail = overReturn(moveEvent.clientX, moveEvent.clientY);
      const overCandidatePanel = overCandidates(moveEvent.clientX, moveEvent.clientY);
      const outsideTimeline = overRail || pointerOutsideTimeline(moveEvent.clientX, moveEvent.clientY);
      setDrag((current) => current && current.taskId === task.id ? { ...current, pointer: { x: moveEvent.clientX, y: moveEvent.clientY }, outsideTimeline, overReturn: overRail, overCandidatePanel } : current);
      const allDayCell = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest<HTMLElement>("[data-all-day-date]");
      const allDayDate = allDayCell?.dataset.allDayDate || "";
      setAllDayDragOver(Boolean(allDayDate));
      setAllDayDragDate(allDayDate);
      if (allDayDate) {
        setHoverSlot("");
        dragTargetDateRef.current = allDayDate;
        return;
      }
      if (!outsideTimeline) {
        // Continuous cross-day mode MUST derive the date from the Y band index
        // (continuousPointerTarget), not from currentDate/X column. The offset
        // is subtracted in absolute time so dragging across midnight keeps the
        // grabbed point under the cursor instead of snapping back to day 0.
        const pointerTarget = resolveDropTarget(moveEvent.clientX, moveEvent.clientY);
        if (pointerTarget) {
          const adjusted = subtractOffsetFromDateTime(pointerTarget.date, pointerTarget.startTime, offsetMinutes);
          dragTargetDateRef.current = adjusted.date;
          setHoverSlot(adjusted.startTime);
        }
      } else {
        setHoverSlot("");
        dragTargetDateRef.current = "";
      }
    };
    // Keep scrolling while the held pointer stays near an edge, even when
    // no new pointermove arrives. Recompute the preview against the moved grid.
    const scrollAtEdge = () => {
      if (!overReturn(latestPointer.clientX, latestPointer.clientY) && autoScrollAtDragEdge(latestPointer.clientX, latestPointer.clientY, [timelineRef.current])) {
        move(latestPointer);
      }
      autoScrollFrame = window.requestAnimationFrame(scrollAtEdge);
    };
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      if (active) {
        preserveTimelineViewportOnNextDataChange();
        // Check if dropped on all-day bar first
        const alldayEl = document.querySelector<HTMLElement>(".df-timeline-allday, .df-timeline-3day-allday");
        const onReturnRail = overReturn(upEvent.clientX, upEvent.clientY);
        if (alldayEl && !onReturnRail && !task.projectProgressBlockId) {
          const alldayRect = alldayEl.getBoundingClientRect();
          const pad = 6;
          if (upEvent.clientX >= alldayRect.left - pad && upEvent.clientX <= alldayRect.right + pad && upEvent.clientY >= alldayRect.top - pad && upEvent.clientY <= alldayRect.bottom + pad) {
            let targetDate = alldayEl.dataset.allDayDate || timelineDate;
            if (timelineView === "3day" || timelineView === "weekly") {
              const threeDates = getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineDate);
              const datesEl = alldayEl.querySelector(".df-timeline-3day-dates");
              if (datesEl) {
                const datesRect = datesEl.getBoundingClientRect();
                const x = upEvent.clientX - datesRect.left;
                const colW = datesRect.width / threeDates.length;
                const di = Math.min(Math.max(Math.floor(x / colW), 0), threeDates.length - 1);
                targetDate = threeDates[di];
              }
            }
            const allDayCell = document.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest<HTMLElement>("[data-all-day-date]");
            targetDate = allDayCell?.dataset.allDayDate || targetDate;
            makeAllDay(task.id, targetDate);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
            window.removeEventListener("keydown", keydown);
            window.removeEventListener("pointerdown", jumpDate);
            setDrag(null);
            setDragOverlay(null);
            setHoverSlot("");
            dragTargetDateRef.current = "";
            clearHold();
            target.classList.remove("is-dragging");
            target.classList.remove("is-dragging-source");
            document.body.classList.remove("df-timeline-pointer-drag");
            suppressClickAfterDrag();
            return;
          }
        }
        const droppedOnCandidatePanel = overCandidates(upEvent.clientX, upEvent.clientY);
        const droppedOutsideTimeline = pointerOutsideTimeline(upEvent.clientX, upEvent.clientY);
        if ((onReturnRail || droppedOnCandidatePanel) && task.projectProgressBlockId) {
          runProjectProgressMutation({ kind: "delete", id: task.projectProgressBlockId });
        } else if (onReturnRail || droppedOnCandidatePanel) {
          returnTimelineTaskToCandidates(task.id, today);
        } else if (droppedOutsideTimeline) {
          // Outside either drop target, retain the existing time block.
        } else {
          // Same continuous-aware resolution as the move handler: date comes
          // from Y band in cross-day mode, offset subtracted in absolute time.
          const pointerTarget = resolveDropTarget(upEvent.clientX, upEvent.clientY);
          if (pointerTarget) {
            const adjusted = subtractOffsetFromDateTime(pointerTarget.date, pointerTarget.startTime, offsetMinutes);
            dragTargetDateRef.current = adjusted.date;
            if (task.projectProgressBlockId) runProjectProgressMutation({ kind: "move", id: task.projectProgressBlockId, date: adjusted.date, start: adjusted.startTime });
            else moveTimelineRecord(task.id, adjusted.startTime, adjusted.date, duration);
          } else {
            const nextStart = slotFromPointer(upEvent.clientY, offsetMinutes, upEvent.clientX);
            if (!task.projectProgressBlockId) moveTimelineRecord(task.id, nextStart);
          }
        }
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("pointerdown", jumpDate);
      setDrag(null);
      setDragOverlay(null);
      setDragOverlayTask(null);
      setHoverSlot("");
      dragTargetDateRef.current = "";
      clearHold();
      target.classList.remove("is-dragging");
      target.classList.remove("is-dragging-source");
      document.body.classList.remove("df-timeline-pointer-drag");
      if (active || (holdTimer !== undefined && holdReady && !holdCancelled)) suppressClickAfterDrag();
    };
    const cancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("pointerdown", jumpDate);
      target.classList.remove("is-dragging");
      target.classList.remove("is-dragging-source");
      document.body.classList.remove("df-timeline-pointer-drag");
      setDrag(null);
      setDragOverlay(null);
      setDragOverlayTask(null);
      setHoverSlot("");
      dragTargetDateRef.current = "";
      clearHold();
      suppressBlockClickRef.current = false;
    };
    const keydown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === "Escape") cancel(new PointerEvent("pointercancel", { pointerId }));
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("pointerdown", jumpDate);
  }

  function beginBlockResize(event: React.PointerEvent, task: Task, edge: "start" | "end") {
    if (isExternalCalendarDisplayTask(task)) {
      showToast(lang === "zh" ? "外部日历事项为只读" : "External calendar events are read-only");
      return;
    }
    if (isEventDisplayTask(task) || (event.pointerType !== "mouse" && resizeHintTaskId !== resolveTimelineRecordId(task.id) && hoveredBlock !== task.id)) return;
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    const { pointerId, clientX: originX, clientY: originY } = event;
    const activationDistance = event.pointerType === "touch" ? 8 : 5;
    let active = false;
    const owningRecord = recordByIdMap.get(task.id);
    const progressBlock = findProgressBlock(task.projectProgressBlockId);
    const taskAnchorDate = progressBlock?.scheduledDate || owningRecord?.scheduledDate || task.scheduledDate || timelineWindowAnchorDate;
    const origStart = progressBlock?.scheduledStart || owningRecord?.scheduledStart || task.scheduledStart || "09:00";
    const origDuration = progressBlock
      ? Math.max(progressBlockSpan(progressBlock), SLOT_MINUTES)
      : owningRecord ? Math.max(timelineRecordDurationMinutes(owningRecord), SLOT_MINUTES) : taskDuration(task);
    // Resize works in continuous absolute minutes (relative to
    // `continuousTimelineStartDate`) so that dragging the bottom handle past
    // midnight yields a 60m duration instead of clamping to the end of day.
    // The same math also works in non-continuous mode because the absolute
    // coordinate reduces to within-day minutes when the anchor == visible date.
    const startAbs = dateTimeToContinuousAbs(taskAnchorDate, origStart);
    const endAbs = startAbs + origDuration;

    const pointerAbsoluteMinutes = (clientX: number, clientY: number) => {
      const target = resolveDropTarget(clientX, clientY);
      return target ? dateTimeToContinuousAbs(target.date, target.startTime)
        : startAbs + timeToMinutes(slotFromPointer(clientY, 0, clientX)) - timeToMinutes(origStart);
    };
    // Keep the grabbed point on the edge; the hit target can sit inside or
    // outside the card, and very short cards can be taller than their time range.
    const grabbedAt = pointerAbsoluteMinutes(originX, originY);
    const computeResize = (clientX: number, clientY: number): { nextStart: string; nextEnd: string; nextDuration: number; nextStartDate: string } => {
      const pointerAbs = (edge === "start" ? startAbs : endAbs) + pointerAbsoluteMinutes(clientX, clientY) - grabbedAt;
      if (edge === "start") {
        let newStartAbs = Math.min(pointerAbs, endAbs - SLOT_MINUTES);
        if (progressBlock) newStartAbs = Math.max(newStartAbs, endAbs - 1_440);
        const newDuration = Math.max(SLOT_MINUTES, endAbs - newStartAbs);
        // addMinutes wraps mod 24h; if start moved backwards across midnight,
        // roll the scheduled date back by the number of crossed days.
        const dayShift = Math.floor((timeToMinutes(origStart) + (newStartAbs - startAbs)) / (24 * 60));
        const nextStart = addMinutes(origStart, newStartAbs - startAbs);
        const nextEnd = addMinutes(nextStart, newDuration);
        return { nextStart, nextEnd, nextDuration: newDuration, nextStartDate: addDays(taskAnchorDate, dayShift) };
      }
      let newEndAbs = Math.max(pointerAbs, startAbs + SLOT_MINUTES);
      if (progressBlock) newEndAbs = Math.min(newEndAbs, startAbs + 1_440);
      const newDuration = Math.max(SLOT_MINUTES, newEndAbs - startAbs);
      const nextEnd = addMinutes(origStart, newDuration);
      return { nextStart: origStart, nextEnd, nextDuration: newDuration, nextStartDate: taskAnchorDate };
    };

    const cleanup = () => {
      document.body.classList.remove("df-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("blur", abort);
      if (!active) return;
      window.setTimeout(() => {
        suppressBlockClickRef.current = false;
      }, 0);
    };
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      if (!active) {
        if (Math.abs(moveEvent.clientY - originY) < activationDistance) return;
        active = true;
        suppressBlockClickRef.current = true;
        setDragCreate(null);
        document.body.classList.add("df-resizing");
      }
      moveEvent.preventDefault();
      const { nextStart, nextEnd, nextStartDate } = computeResize(moveEvent.clientX, moveEvent.clientY);
      setResizePreview({ taskId: task.id, start: nextStart, end: nextEnd, startDate: nextStartDate });
    };
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      if (!active || !data) { abort(); return; }
      const { nextStart, nextEnd, nextDuration, nextStartDate } = computeResize(upEvent.clientX, upEvent.clientY);
      if (nextStart === origStart && nextDuration === origDuration && nextStartDate === taskAnchorDate) {
        abort();
        return;
      }
      if (task.projectProgressBlockId) {
        runProjectProgressMutation({ kind: "resize", id: task.projectProgressBlockId, date: nextStartDate, start: nextStart, duration: nextDuration });
        setResizePreview(null);
        cleanup();
        return;
      }
      if (rescheduleRecurringTimelineBlock(task.id, nextStartDate, nextStart, nextDuration)) {
        setResizePreview(null);
        cleanup();
        return;
      }
      const durationHours = nextDuration / 60;
      const now = workspaceNow().toISOString();
      // Start-edge resize may shift the scheduled date when the new start
      // crosses midnight backwards; end-edge resize keeps the start (and
      // therefore the date) fixed.
      const moveStartDate = edge === "start";
      const sourceRecordId = resolveTimelineRecordId(task.id);
      const nextData = {
        ...data,
        tasks: data.tasks.map((t) => {
          const records = t.timelineRecords;
          if ((!records || records.length === 0) && t.id === task.id) {
            return {
              ...t,
              scheduledStart: nextStart,
              scheduledEnd: nextEnd,
              scheduledDate: moveStartDate ? nextStartDate : t.scheduledDate,
              estimatedHours: durationHours,
              updatedAt: now,
            };
          }
          if (!records) return t;
          const idx = records.findIndex((r) => r.id === sourceRecordId);
          if (idx === -1) return t;
          const updated = [...records];
          updated[idx] = rescheduleTimelineRecord(
            updated[idx],
            moveStartDate ? nextStartDate : updated[idx].scheduledDate,
            nextStart,
            nextDuration,
          );
          return { ...t, timelineRecords: updated, estimatedHours: durationHours, updatedAt: now };
        }),
      };
      const courseWarning = formatCourseOverlapSuffix(nextStartDate, nextStart, nextDuration);
      void saveTaskOperation(nextData, "reschedule", { slot: { id: sourceRecordId, date: nextStartDate, start: nextStart, minutes: nextDuration }, toast: t(lang, "toast.durationAdjusted") + courseWarning });
      setResizePreview(null);
      cleanup();
    };
    const abort = () => {
      if (active) setResizePreview(null);
      cleanup();
    };
    const cancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) abort();
    };
    const keydown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === "Escape") abort();
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("blur", abort);
  }

  function rememberLayerTrigger(key: string) {
    layerExitHandlesRef.current.get(key)?.cancel();
    layerExitHandlesRef.current.delete(key);
    if (key === "drawer") {
      document.querySelectorAll<HTMLElement>(".df-drawer-backdrop, .df-drawer").forEach((element) => element.classList.remove("is-closing"));
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement) layerTriggerRef.current.set(key, active);
  }

  function requestLayerClose(key: string, selectors: string, commit: () => void) {
    if (layerExitHandlesRef.current.has(key)) return;
    document.querySelectorAll<HTMLElement>(selectors).forEach((element) => element.classList.add("is-closing"));
    layerExitHandlesRef.current.set(key, null);
    const handle = scheduleMotionCommit(() => {
      layerExitHandlesRef.current.delete(key);
      commit();
      const trigger = layerTriggerRef.current.get(key);
      layerTriggerRef.current.delete(key);
      window.requestAnimationFrame(() => {
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      });
    }, MOTION.fade);
    if (layerExitHandlesRef.current.has(key)) layerExitHandlesRef.current.set(key, handle);
  }

  useEffect(() => {
    if (!drawerOpen || !editingId || addType !== "task") return;
    const liveTask = dataRef.current?.tasks.find((item) => item.id === editingId);
    const initial = drawerInitialFormRef.current;
    if (!liveTask || !initial) return;
    const liveHours = liveTask.estimatedHours || 0.5;
    const liveProjectId = liveTask.projectId || "";
    const hoursUntouched = form.estimatedHours === initial.estimatedHours;
    const projectUntouched = form.projectId === initial.projectId;
    const nextHours = hoursUntouched && liveHours !== initial.estimatedHours ? liveHours : null;
    const nextProjectId = projectUntouched && liveProjectId !== initial.projectId ? liveProjectId : null;
    if (nextHours === null && nextProjectId === null) return;
    drawerInitialFormRef.current = {
      ...initial,
      ...(nextHours !== null ? { estimatedHours: nextHours } : {}),
      ...(nextProjectId !== null ? { projectId: nextProjectId } : {}),
    };
    setForm((current) => ({
      ...current,
      ...(nextHours !== null && current.estimatedHours === initial.estimatedHours ? { estimatedHours: nextHours } : {}),
      ...(nextProjectId !== null && current.projectId === initial.projectId ? { projectId: nextProjectId } : {}),
    }));
  }, [data?.tasks, drawerOpen, editingId, addType]);

  function openAdd(type: AddType = "task") {
    if (type === "habit" && !habitsEnabled) return;
    setMobileQuickAddDate(null);
    rememberLayerTrigger("drawer");
    setAddType(type);
    setEditingId("");
    setEditingRecordId(undefined);
    setEditingOccurrence(null);
    setMobileTaskSummary(false);
    drawerInitialFormRef.current = {
      ...defaultForm(type),
      scheduledDate: type === "task" ? (timelineWindowAnchorDate || selectedDate || today) : "",
    };
    setForm(drawerInitialFormRef.current);
    setDrawerOpen(true);
  }

  function openTaskEdit(task: Task) {
    if (task.projectProgressBlockId) { openProjectProgress(task); return; }
    setMobileQuickAddDate(null);
    if (isExternalCalendarDisplayTask(task)) {
      showToast(lang === "zh" ? "外部日历事项为只读；请在来源日历中修改" : "External calendar events are read-only; edit them in the source calendar");
      return;
    }
    if (suppressBlockClickRef.current || isEventDisplayTask(task)) return;
    rememberLayerTrigger("drawer");
    const realTask = resolveOwningTask(task) || task;
    const recordId = recordByIdMap.get(task.id)?.id;
    if (recordId) revealResizeHandles(resolveTimelineRecordId(task.id));
    const occurrence = parseRecurrenceOccurrenceId(task.id);
    setAddType("task");
    setEditingId(realTask.id);
    setEditingRecordId(recordId);
    setEditingOccurrence(occurrence ? {
      taskId: occurrence.taskId,
      scheduledDate: occurrence.scheduledDate,
      scheduledStart: occurrence.scheduledStart,
    } : null);
    setMobileTaskSummary(compactLayout);
    const initialForm: FormState = {
      title: realTask.title,
      projectId: realTask.projectId || "",
      projectColor: DEFAULT_PROJECT_COLOR,
      dueDate: realTask.dueDate || "",
      dueTime: task.scheduledStart || "",
      endDate: task.scheduledDate || realTask.dueDate || today,
      endTime: task.scheduledEnd || "",
      category: realTask.category,
      priority: realTask.priority,
      importance: realTask.importance ?? null,
      urgency: realTask.urgency !== undefined ? realTask.urgency : null,
      estimatedHours: realTask.estimatedHours || 0.5,
      details: realTask.notes || ""
    };
    drawerInitialFormRef.current = initialForm;
    setForm(initialForm);
    setDrawerOpen(true);
  }

  function clearTimelineSelection() {
    if (!resizeHintTaskId && !drawerOpen) return false;
    setResizeHintTaskId("");
    if (drawerOpen && mobileTaskSummary) closeTaskDrawer({ autoSave: true });
    return true;
  }

  function selectTimelineTask(task: Task, event: React.MouseEvent) {
    if (suppressBlockClickRef.current) return;
    const finePointerClick = event.detail === 0 || ("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "mouse");
    const open = () => {
      if (task.projectProgressBlockId) { revealResizeHandles(task.id); openProjectProgress(task); }
      else openTaskEdit(task);
    };
    if (!compactLayout || finePointerClick) { open(); return; }
    const taskId = resolveTimelineRecordId(task.id);
    if (resizeHintTaskId === taskId) { open(); return; }
    revealResizeHandles(taskId);
  }

  function openProjectProgress(task: Task) {
    const current = dataRef.current;
    const block = findProgressBlock(task.projectProgressBlockId);
    if (!block) return;
    const project = current?.projects.find(item => item.id === block.projectId);
    if (!project) {
      // A manually deleted project must not discard its historical placements.
      rememberLayerTrigger("drawer");
      setAddType("project");
      setEditingId(block.projectId);
      setForm({ ...defaultForm("project"), title: block.projectTitle });
      setEditingProjectProgressId(block.id);
      setDrawerOpen(true);
      return;
    }
    openProjectEdit(project, block.id);
  }

  function openProjectEdit(project: Project, blockId = "") {
    setEditingProjectProgressId(blockId);
    rememberLayerTrigger("drawer");
    setAddType("project");
    setEditingId(project.id);
    setEditingRecordId(undefined);
    setEditingOccurrence(null);
    setMobileTaskSummary(false);
    setForm({ ...defaultForm("project"), title: project.title, dueDate: project.dueDate || "", category: project.category, projectColor: project.color || categories[project.category].color, details: project.notes, importance: project.importance !== undefined ? project.importance : null });
    setDrawerOpen(true);
  }

  function openHabitConvert(habit: Habit, targetType: "task" | "project") {
    habit = dataRef.current?.habits?.find((item) => item.id === habit.id) || habit;
    setNewHabitDraft(null);
    setHabitPanel(null);
    setEditingHabitId(null);
    rememberLayerTrigger("drawer");
    setAddType(targetType);
    setEditingId(habit.id);
    setEditingRecordId(undefined);
    setEditingOccurrence(null);
    setMobileTaskSummary(false);
    setForm({
      ...defaultForm(targetType),
      title: habit.title,
      category: "personal",
      projectId: habit.projectId || "",
      details: habit.notes || "",
      estimatedHours: Math.max((habit.defaultDurationMinutes || 30) / 60, 0.25),
    });
    setDrawerOpen(true);
  }

  function saveDrawerTaskChanges(taskId: string) {
    const initial = drawerInitialFormRef.current;
    const task = dataRef.current?.tasks.find(item => item.id === taskId);
    if (!initial || !task) return;
    const patch = taskFormChanges(initial, form, task);
    if (patch) void updateTask(taskId, patch);
  }

  function saveForm(convert?: typeof import("./utils/entityConversion").convertEditingEntity) {
    const current = dataRef.current || data;
    if (!current || !form.title.trim() || (addType === "habit" && !habitsEnabled)) return;
    const now = workspaceNow().toISOString();
    if (editingId) {
      const edited = convert?.(current, editingId, addType, form, now, lang, (category) => categories[category].color, SLOT_MINUTES);
      if (edited) void saveTaskOperation(edited.next, "edit", edited.toast ? { title: edited.title, toast: edited.toast } : undefined);
      else if (addType === "task") saveDrawerTaskChanges(editingId);
    } else if (addType === "task") {
      const task = makeSmartTask({ ...form, durationTouched: true });
      const durationMinutes = form.dueTime
        ? Math.max(
            form.endTime ? clockTimeSpanMinutes(form.dueTime, form.endTime) : Math.round((form.estimatedHours || 0.5) * 60),
            SLOT_MINUTES,
          )
        : 0;
      const targetDate = form.scheduledDate || timelineWindowAnchorDate || selectedDate || today;
      if (form.dueTime) {
        const endDate = calculateTimelineRecordEnd(targetDate, form.dueTime, durationMinutes).scheduledEndDate || targetDate;
        const dates = new Set<string>([addDays(targetDate, -1)]);
        for (let cursor = targetDate; cursor <= endDate; cursor = addDays(cursor, 1)) dates.add(cursor);
        const conflict = findScheduleConflict(targetDate, form.dueTime, addMinutes(form.dueTime, durationMinutes), undefined, expandConflictTimelineTasks(dates));
        if (conflict) {
          showToast(lang === "zh"
            ? `与「${conflict.title}」(${conflict.scheduledStart || ""}–${conflict.scheduledEnd || ""}) 冲突，请调整时间`
            : `Conflicts with “${conflict.title}” (${conflict.scheduledStart || ""}–${conflict.scheduledEnd || ""}). Adjust the time.`);
          return;
        }
      }
      const createdRecord = form.dueTime ? createScheduledRecord(task, targetDate, form.dueTime, durationMinutes) : undefined;
      const createdTask = createdRecord
          ? { ...task, plannedForDate: targetDate, executionLane: undefined, timelineRecords: [createdRecord] }
          : mobileQuickAddDate
            ? { ...task, plannedForDate: form.dueDate || mobileQuickAddDate, scheduledDate: form.dueDate || mobileQuickAddDate, executionLane: undefined }
            : activeIntent ? { ...task, plannedForDate: intentDate(activeIntent, todayIso()) } : task;
      void saveTaskOperation({ ...current, tasks: [...current.tasks, createdTask] }, "create");
      if (createdRecord) {
        requestTimelineFocus({ date: targetDate, startTime: form.dueTime, taskId: createdRecord.id, source: "schedule" });
        const courseWarning = formatCourseOverlapSuffix(targetDate, form.dueTime, durationMinutes);
        if (courseWarning) showToast((lang === "zh" ? "已添加到时间轴" : "Added to timeline") + courseWarning);
      }
      void enrichTaskInBackground(createdTask);
    } else if (addType === "project") {
      void saveTaskOperation({ ...current, projects: [...current.projects, makeProject(form)] }, "create");
    } else if (addType === "habit") {
      const now = workspaceNow().toISOString();
      const habit: Habit = {
        id: uid("habit"),
        title: form.title.trim(),
        projectId: form.projectId || undefined,
        notes: form.details,
        defaultDurationMinutes: Math.max(Math.round((form.estimatedHours || 0.5) * 60), SLOT_MINUTES),
        frequencyRule: "daily",
        activeWeekdays: [1, 2, 3, 4, 5],
        order: Date.now(),
        createdAt: now,
        updatedAt: now,
      };
      void saveTaskOperation({ ...current, habits: [...(current.habits || []), habit] }, "create", { title: habit.title });
    }
    requestLayerClose("drawer", ".df-drawer-backdrop, .df-drawer", () => {
      setEditingId("");
      setEditingRecordId(undefined);
      setEditingOccurrence(null);
      setForm(defaultForm("task"));
      setAddType("task");
      setMobileTaskSummary(false);
      setDrawerOpen(false);
    });
  }

  function confirmNewItemSave(type: AddType) {
    const name = lang === "zh"
      ? { task: "任务", project: "项目", habit: "习惯" }[type]
      : { task: "task", project: "project", habit: "habit" }[type];
    return dialog.choose(lang === "zh" ? `保存新建${name}？` : `Save this new ${name}?`, {
      message: lang === "zh" ? "保存后退出、放弃本次新增，或继续编辑。" : "Save and close, discard this new item, or continue editing.",
      choices: [
        { value: "save", label: lang === "zh" ? "保存" : "Save", variant: "primary" },
        { value: "discard", label: lang === "zh" ? "放弃" : "Discard", variant: "secondary" },
      ],
      cancelLabel: lang === "zh" ? "继续编辑" : "Continue editing",
    }).then((choice) => choice === "save" ? true : choice === "discard" ? false : null);
  }

  async function closeMobileQuickAdd() {
    if (drawerSaveConfirmRef.current) return;
    if (quickTitle.trim()) {
      drawerSaveConfirmRef.current = true;
      const save = await confirmNewItemSave(mobileQuickAddKind);
      drawerSaveConfirmRef.current = false;
      if (save === true) { finishMobileQuickAdd(); return; }
      if (save !== false) return;
    }
    setQuickAddOpen(false);
    window.requestAnimationFrame(() => quickAddButtonRef.current?.focus({ preventScroll: true }));
  }

  async function closeTaskDrawer(options?: { autoSave?: boolean }) {
    if (layerExitHandlesRef.current.has("drawer")) return;
    if (!editingId
      && (form.title.trim() || form.details.trim())
      && JSON.stringify(form) !== JSON.stringify(drawerInitialFormRef.current || defaultForm(addType))) {
      if (drawerSaveConfirmRef.current) return;
      drawerSaveConfirmRef.current = true;
      const save = await confirmNewItemSave(addType);
      drawerSaveConfirmRef.current = false;
      if (save === true) {
        if (!form.title.trim()) {
          showToast(lang === "zh" ? "请先填写名称" : "Enter a name first");
          return;
        }
        saveForm();
        return;
      }
      if (save !== false) return;
    }
    if (options?.autoSave && editingId && addType === "task") saveDrawerTaskChanges(editingId);
    dismissTaskDrawer();
  }

  function dismissTaskDrawer(afterClose?: () => void) {
    const blurTaskFocus = () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest(".df-task-block, [data-candidate-task-id], .df-time-block")) {
        active.blur();
      }
    };
    layerTriggerRef.current.delete("drawer");
    syncKbdSelection(null);
    setHoveredBlock("");
    blurTaskFocus();
    requestLayerClose("drawer", ".df-drawer-backdrop, .df-drawer", () => {
      setResizeHintTaskId("");
      setDrawerOpen(false);
      setEditingRecordId(undefined);
      setEditingOccurrence(null);
      setEditingId("");
      setForm(defaultForm("task"));
      setAddType("task");
      setMobileTaskSummary(false);
      syncKbdSelection(null);
      setHoveredBlock("");
      blurTaskFocus();
      afterClose?.();
    });
  }

  function openTimelineDay(date: string, dayTasks?: Task[]) {
    if (drawerOpen || drag || suppressBlockClickRef.current) return;
    const focus = dayTasks
      ? { startTime: dayTasks.find((task) => task.scheduledStart)?.scheduledStart || minutesToTime(dayStartHour * 60) }
      : currentTimelineViewportFocus();
    if (timelineView !== "daily") {
      void changeTimelineView("daily", { ...focus, date, source: "schedule" });
      return;
    }
    setMonthQuickAdd(null);
    setSelectedDate(date);
    setVisibleTimelineDate(date);
    setTimelineView("daily");
    setCompactExecuteView("schedule");
    requestTimelineFocus({ ...focus, date, source: "schedule" });
  }

  async function moveTaskToMonthDate(display: Task, date: string) {
    const { moveMonthTask } = await import("./utils/monthTasks");
    const current = dataRef.current;
    if (!current || isEventDisplayTask(display)) return;
    if (display.id.startsWith("habit:")) {
      scheduleHabitAt(display.id.slice("habit:".length), date, minutesToTime(dayStartHour * 60), false);
      return;
    }
    const ownerId = resolveOwningTask(display)?.id || display.id;
    const owner = current.tasks.find((task) => task.id === ownerId);
    if (!owner) return;
    const moved = moveMonthTask(owner, display, date, resolveTimelineRecordId(display.id), workspaceNow().toISOString());
    if (moved === owner) return;
    void saveTaskOperation({ ...current, tasks: current.tasks.map((task) => task.id === ownerId ? moved : task) }, "reschedule");
  }

  function monthDateAtPointer(pointer: { x: number; y: number }) {
    return document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>(".df-month-cell[data-date]")?.dataset.date || "";
  }

  function locateTaskOnTimeline(date: string, startTime: string, taskId: string) {
    setCompactExecuteView("schedule");
    if (timelineView === "month") setTimelineView("daily");
    setSelectedDate(date);
    setVisibleTimelineDate(date);
    if (drawerOpen) void closeTaskDrawer({ autoSave: true });
    requestTimelineFocus({ date, startTime, taskId, source: "schedule", behavior: "auto", highlight: true });
  }

  function locateTaskInTree(task: Task) {
    if (!treeView) return;
    void closeTaskDrawer({ autoSave: true });
    setPlanningFocusTaskId(task.id);
    openTreeView();
  }

  function deleteEditingItem() {
    if (!editingId) return;
    const workspaceKey = loadedWorkspaceKeyRef.current;
    dismissTaskDrawer(() => {
      const current = dataRef.current;
      if (!current || workspaceKey !== loadedWorkspaceKeyRef.current) return;
      if (addType === "task") deleteTaskById(editingId);
      if (addType === "project") {
        const project = current.projects.find((item) => item.id === editingId);
        if (project) void import("./utils/contextMenuBuilders").then(({ removeProject }) => {
          const latest = dataRef.current;
          if (!latest || workspaceKey !== loadedWorkspaceKeyRef.current) return;
          void saveTaskOperation(removeProject(latest, editingId, workspaceNow().toISOString()), "delete", {
            title: project.title, toast: lang === "zh" ? "项目已删除" : "Project deleted",
          });
        });
      }
      if (addType === "habit") void saveTaskOperation(removeHabit(current, editingId), "delete", {
        title: current.habits?.find(habit => habit.id === editingId)?.title,
        toast: lang === "zh" ? "习惯已删除" : "Habit deleted",
      });
    });
  }

  function copyEditingTask() {
    if (!data || !editingId) return;
    const task = data.tasks.find((item) => item.id === editingId);
    if (!task) return;
    const now = workspaceNow().toISOString();
    const title = form.title.trim() || task.title;
    void saveTaskOperation({
      ...data,
      tasks: [...data.tasks, {
        ...task,
        id: uid("task"),
        title,
        completed: false,
        recurrence: undefined,
        timelineRecords: [],
        executionStatus: undefined,
        plannedForDate: today,
        executionLane: "candidate",
        scheduledDate: undefined,
        scheduledStart: undefined,
        scheduledEnd: undefined,
        dueDate: "",
        projectId: form.projectId || undefined,
        category: form.category,
        priority: form.priority,
        importance: form.importance,
        urgency: form.urgency,
        estimatedHours: Math.max(form.estimatedHours || 0.25, 0.25),
        notes: form.details,
        createdAt: now,
        updatedAt: now
      }]
    }, "create");
    showToast(t(lang, "toast.taskDuplicated"));
  }

  function askAi(taskId: string) {
    if (!isAiActive()) return;
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    setReferencedTaskId(task.id);
    setAiInput(`请帮我明确「${task.title}」的下一步行动。`);
    setAiOpen(true);
  }

  function applyAgentClientActions(agent?: AgentRunState) {
    if (!isAiActive() || !voiceHostRef.current?.localOps) return;
    void import("./voiceHudBridge").then(({ applyVoiceAgentClientActions }) => {
      applyVoiceAgentClientActions(agent, dataRef.current, voiceHostRef.current!.localOps!);
    });
  }

  function explicitAgentDecision(message: string): "approve" | "reject" | null {
    const compact = message.trim().toLowerCase().replace(/[\s。.!！,，、]+$/g, "");
    if (!compact || compact.length > 24) return null;
    if (/^(确认|确定|批准|执行|继续|好|好的|可以|同意|确认执行|确认并执行|yes|y|approve|confirm|do it|go ahead)$/.test(compact)) return "approve";
    if (/^(取消|拒绝|否决|不要|别执行|停止|no|n|reject|cancel|stop)$/.test(compact)) return "reject";
    return null;
  }

  async function enableRecommendedPlugin(pluginId: string) {
    if (productDemo) return;
    const { enableWorkspacePlugin } = await import("./aiAdaptiveSuggestions");
    await enableWorkspacePlugin({
      pluginId,
      extensionService,
      lang,
      showToast,
      openPluginMarket: () => openSettingsSection({ category: "plugins", anchor: "plugin-market" }),
    });
  }

  async function sendAi(messageOverride?: string, trigger: "manual" | "start_brief" | "end_review" = "manual", mentions: import("./aiAdaptiveSuggestions").AiMention[] = []) {
    if (productDemo) { if (dataRef.current) setAiMessages((items) => [...items, productDemo.suggest(dataRef.current!)]); return; }
    if (!isAiActive() || aiBusy) return false;
    if (!(messageOverride ?? aiInput).trim() && !aiAttachment) return false;
    if (!data) return false;
    const cloud = authStateRef.current?.mode === "cloud" && !!authStateRef.current.user;
    const localCfg = readLocalAiProviderConfig();
    if (!cloud && !localCfg.apiKey && !(localCfg.provider === "chatgpt" && chatgptStatus.connected)) {
      showToast(lang === "zh" ? "请先登录 NavoPath 账户以使用 Navo AI。" : "Sign in to your NavoPath account to use Navo AI.");
      return false;
    }
    const submittedInput = messageOverride === undefined ? aiInput : null;
    const msg = (messageOverride ?? aiInput).trim() || "把附件中的安排整理成任务";
    const latestAssistantMessage = [...aiMessages].reverse().find((message) => message.role === "assistant");
    const pendingAgentMessage = latestAssistantMessage?.agent?.decisionState === "pending" && latestAssistantMessage.agent.pending.length > 0
      ? latestAssistantMessage
      : undefined;
    const requestedDecision = trigger === "manual" ? explicitAgentDecision(msg) : null;
    if (pendingAgentMessage && requestedDecision) {
      const handled = await handleAgentDecision(pendingAgentMessage.id, requestedDecision === "approve" ? "approve" : "reject");
      if (handled && submittedInput !== null) setAiInput((current) => current === submittedInput ? "" : current);
      return handled;
    }
    const attachmentSnapshot: AiAttachmentSnapshot | undefined = aiAttachment ? {
      name: aiAttachment.name,
      size: aiAttachment.size,
      pageCount: aiAttachment.pageCount,
      truncated: aiAttachment.truncated,
      status: "ready",
      statusText: aiAttachmentStatus,
      summary: aiAttachment.text.slice(0, 180).replace(/\s+/g, " ").trim(),
    } : undefined;
    const userMessage: AiSessionMessage = { id: uid("ai_user"), role: "user", content: msg, attachment: attachmentSnapshot, createdAt: workspaceNow().toISOString() };
    const assistantId = uid("ai_assistant");
    const assistantMessage: AiSessionMessage = {
      id: assistantId, role: "assistant", content: "", createdAt: workspaceNow().toISOString(), status: "thinking",
      steps: [{ label: aiAttachment ? (lang === "zh" ? "正在读取附件" : "Reading attachment") : (lang === "zh" ? "正在处理" : "Working"), status: "running" }],
    };
    setAiMessages((current) => [...current, userMessage, assistantMessage]);
    setAiInput("");
    setAiBusy(true);
    setAiMemoryNotice("");
    clearAiAttachment();

    const dataForHistory = dataRef.current || data;
    const conversationsBefore = dataForHistory.aiConversations || [];
    const conversationId = activeAiConversationId || dataForHistory.activeAiConversationId || conversationsBefore[0]?.id || uid("conversation");
    if (!activeAiConversationId) setActiveAiConversationId(conversationId);

    const { controller: requestController, owns: ownsRequest, check: checkRequest } = beginAiRequest();
    const progressPhases = lang === "zh"
      ? [aiAttachment ? "正在读取附件" : "正在连接 AI", "正在读取工作区", "正在分析请求", "正在准备执行", "正在整理答案"]
      : [aiAttachment ? "Reading attachment" : "Connecting to AI", "Reading workspace", "Analyzing request", "Preparing actions", "Organizing answer"];
    let progressIndex = 0;
    const progressTimer = window.setInterval(() => {
      progressIndex = Math.min(progressIndex + 1, progressPhases.length - 1);
      setAiMessages((current) => current.map((message) => message.id === assistantId && message.status === "thinking" && !message.streaming
        ? { ...message, steps: [{ label: progressPhases[progressIndex], status: "running" }] }
        : message));
    }, 1600);
    try {
      if (cloud) {
        await flushPendingSettings({ urgent: true }).catch(() => undefined);
        checkRequest();
        await flushPendingSave({ urgent: true }).catch(() => undefined);
      } else {
        await flushPendingSave({ urgent: true });
        checkRequest();
        await flushPendingSettings({ urgent: true });
      }
      checkRequest();
      if (trigger !== "manual") await refreshExternalCalendarLayer("force");
      checkRequest();
      const { prepareSendAiRequest, normalizeAiResponse, normalizeAiReply, streamingAiMessage, streamAiReply } = await import("./aiAdaptiveSuggestions");
      checkRequest();
      const { requestMessage, context: richContext } = await prepareSendAiRequest({
        msg,
        mentions,
        cloud,
        data: dataRef.current || data,
        date: selectedDate || today,
        mode: shelfTreeOpen ? "planning" : "execute",
        lang,
        settingLanguage: settings?.language || lang,
        timerStatus: { taskId: timerTaskId || "", running: timerRunning, elapsedSeconds: timerElapsed },
        installed: extensionSnapshot.preferences.installed || {},
        adaptiveEnabled: settings?.aiAdaptivePersonalization !== false,
      });
      checkRequest();
      const result = await callAiAssistant({
        mode: cloud ? "agent" : "chat",
        model: localCfg.model,
        reasoningMode: settings?.reasoningMode || "instant",
        message: requestMessage,
        attachmentText: aiAttachment?.text,
        attachmentName: aiAttachment?.name,
        context: richContext,
        lang,
        conversationId,
        trigger,
        signal: requestController.signal,
      });
      checkRequest();
      if (!result.ok) {
        const failureMessage = result.error.requestId
          ? `${result.error.message}\n\n${lang === "zh" ? "请求编号" : "Request ID"}: ${result.error.requestId}`
          : result.error.message;
        setAiInput((current) => current || msg);
        setAiMessages((current) => current.map((message) => message.id === assistantId ? {
          ...message,
          status: "error",
          content: failureMessage,
          steps: [{ label: result.error.message, status: "error" }],
        } : message));
        return false;
      }
      const normalized = normalizeAiResponse(result);
      const { actions: validActions, agent } = normalized;
      if ((agent?.applied.length || 0) > 0) {
        queuedRemoteRefreshRef.current = true;
        await refreshQueuedRemote();
        checkRequest();
      }
      applyAgentClientActions(agent);
      const displayReply = normalizeAiReply(result.reply);
      const messagePatch = streamingAiMessage(result, lang, normalized);
      setAiMessages((current) => current.map((message) => message.id === assistantId ? { ...message, ...messagePatch } : message));
      await streamAiReply(assistantId, displayReply, setAiMessages, requestController.signal);
      checkRequest();
      const { completeAiConversationTurn, completeAiMemoryUpdate } = await import("./aiContext");
      checkRequest();
      const currentData = dataRef.current;
      if (currentData) {
        const nextConversations = completeAiConversationTurn({
          conversations: currentData.aiConversations, conversationId, assistantId, userId: userMessage.id,
          message: msg, userCreatedAt: userMessage.createdAt, createdAt: workspaceNow().toISOString(),
          result, actions: validActions, agent, lang, createConversation: makeAiConversation,
        });
        const activeConversation = nextConversations.find((conversation) => conversation.id === conversationId);
        const nextChat = (activeConversation?.messages || []).slice(-40);
        const { memories: nextMemories, notice } = completeAiMemoryUpdate(currentData, msg, result, settingsRef.current?.aiMemoryEnabled !== false, lang);
        if (notice) setAiMemoryNotice(notice);
        const nextData: PlannerData = { ...currentData, chat: nextChat, aiConversations: nextConversations, activeAiConversationId: conversationId, aiMemories: nextMemories };
        if (cloud && agent?.pending.length) {
          const deferredConversation = nextConversations.find((conversation) => conversation.id === conversationId);
          deferredAiTurnRef.current = deferredConversation
            ? { conversation: deferredConversation, chat: nextChat, memories: nextMemories }
            : null;
          dataRef.current = nextData;
          setData(nextData);
          if (settingsRef.current) {
            writeBootstrapCache(nextData, settingsRef.current, authStateRef.current?.user?.id, {
              dataDirty: false,
              remoteRevision: remoteRevisionRef.current,
            });
          }
        } else {
          deferredAiTurnRef.current = null;
          await saveData(nextData);
          checkRequest();
        }
        if (agent?.pending.length) showToast(lang === "zh" ? `有 ${agent.pending.length} 项操作等待确认` : `${agent.pending.length} action(s) need confirmation`);
        else if (agent?.applied.length) showToast(lang === "zh" ? `AI 已执行 ${agent.applied.length} 项操作，可随时从消息下方撤回` : `AI applied ${agent.applied.length} action(s); use the undo button below the message anytime`);
      }
      return true;
    } catch (error) {
      if (!ownsRequest()) return false;
      setAiInput((current) => current || msg);
      setAiMessages((current) => current.map((message) => message.id === assistantId ? {
        ...message,
        status: "error",
        streaming: false,
        content: requestController.signal.aborted ? (lang === "zh" ? "请求已取消。" : "Request cancelled.")
          : error instanceof Error ? error.message : "网络异常，请稍后重试。",
        steps: [{ label: requestController.signal.aborted ? (lang === "zh" ? "已取消" : "Cancelled") : (lang === "zh" ? "请求失败" : "Request failed"), status: "error" }],
      } : message));
      return false;
    } finally {
      window.clearInterval(progressTimer);
      if (ownsRequest()) {
        aiAbortRef.current = null;
        setAiBusy(false);
      }
    }
  }

  useEffect(() => {
    const user = authState?.mode === "cloud" ? authState.user : null;
    if (!user) return;
    let active = true;
    let cleanup: () => void = () => undefined;
    void webNotificationOnboardingPromise.then(({ watchForNewUserNotification }) => {
      if (active) cleanup = watchForNewUserNotification(user);
    });
    return () => { active = false; cleanup(); };
  }, [authState?.mode, authState?.user?.id, authState?.user?.email]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadAutoSchedule().catch(() => undefined); }, 1500);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!data || !settings || !(settings.taskStartRemindersEnabled ?? (settings.proactiveAssistantEnabled !== false))) return;
    let active = true;
    let stop = () => {};
    void import("./taskStartReminders").then(({ watchTaskStarts }) => {
      if (!active) return;
      stop = watchTaskStarts(data.tasks, (task, time, early) => {
        const title = early
          ? (lang === "zh" ? "任务即将开始" : "Task starting soon")
          : (lang === "zh" ? "任务开始" : "Task starting");
        const body = time + " · " + task;
        void loadProactiveAssistant().then((pa) => {
          if (!pa.showWorkspaceSystemNotification({ title, body })) showToast(body);
        }).catch(() => showToast(body));
      }, settings.taskReminderLeadMinutes ?? 5);
    });
    return () => { active = false; stop(); };
  }, [data?.tasks, settings?.taskReminderLeadMinutes, settings?.taskStartRemindersEnabled, settings?.proactiveAssistantEnabled, lang]);

  useEffect(() => {
    const cloudUserId = authState?.mode === "cloud" ? authState.user?.id : undefined;
    if (!aiEnabled || !cloudUserId) {
      setProactiveNotifications([]);
      seenProactiveNotificationIdsRef.current.clear();
      dismissedProactiveNotificationIdsRef.current.clear();
      return;
    }
    let active = true;
    let unsubscribe = () => {};
    let removeListeners = () => {};
    void loadProactiveAssistant().then((pa) => {
      if (!active) return;
      dismissedProactiveNotificationIdsRef.current = new Set(pa.readPendingReadNotificationIds(cloudUserId));
      const flushPendingReads = async () => {
        const pending = pa.readPendingReadNotificationIds(cloudUserId);
        if (!pending.length) return;
        try {
          await pa.markProactiveNotificationsRead(pending);
          if (!active) return;
          pa.clearPendingReadNotificationIds(cloudUserId, pending);
          pending.forEach((id) => dismissedProactiveNotificationIdsRef.current.delete(id));
        } catch {
          // Keep pending IDs locally suppressed until the server update succeeds.
        }
      };
      const hydrateReview = async (notification: ProactiveNotification, autoOpen: boolean) => {
        const current = dataRef.current;
        if (!active || !isAiActive() || !current || notification.kind !== "daily_review") return;
        const shouldOpen = autoOpen && document.visibilityState !== "hidden" && !aiBusyRef.current && !aiInputRef.current.trim();
        const result = pa.ensureDailyReviewConversation(current, notification, lang === "zh" ? "zh" : "en");
        if (result.added) {
          dataRef.current = result.data;
          if (shouldOpen) {
            setAiMessages(chatToSessionMessages(result.data.chat || []));
            setActiveAiConversationId(result.conversationId);
          }
          await saveData(result.data);
        }
        if (shouldOpen) {
          setAiOpen(true);
          dismissProactiveNotifications([notification]);
        }
      };
      let lastRefreshAt = 0;
      const refresh = async (includeReviews = false) => {
        lastRefreshAt = Date.now();
        await flushPendingReads();
        const [items, reviews] = await Promise.all([
          pa.listProactiveNotifications().catch(() => [] as ProactiveNotification[]),
          includeReviews ? pa.listDailyReviewNotifications().catch(() => [] as ProactiveNotification[]) : Promise.resolve([] as ProactiveNotification[]),
        ]);
        if (!active || !isAiActive()) return;
        const suppressed = new Set([
          ...dismissedProactiveNotificationIdsRef.current,
          ...pa.readPendingReadNotificationIds(cloudUserId),
        ]);
        const visibleItems = items.filter((item) => !suppressed.has(item.id));
        visibleItems.forEach((item) => seenProactiveNotificationIdsRef.current.add(item.id));
        setProactiveNotifications(visibleItems);
        for (const review of reviews) await hydrateReview(review, false);
        for (const item of visibleItems) if (item.kind === "daily_review") await hydrateReview(item, false);
      };
      const receive = (notification: ProactiveNotification) => {
        if (!active || !isAiActive() || seenProactiveNotificationIdsRef.current.has(notification.id)) return;
        if (dismissedProactiveNotificationIdsRef.current.has(notification.id)) return;
        seenProactiveNotificationIdsRef.current.add(notification.id);
        setProactiveNotifications((items) => [notification, ...items.filter((item) => item.id !== notification.id)].slice(0, 50));
        showToast(lang === "zh" ? `Navo AI：${notification.title}` : `Navo AI: ${notification.title}`);
        pa.showWorkspaceSystemNotification(notification);
        if (notification.kind === "daily_review") void hydrateReview(notification, false);
        if (notification.kind === "unfinished_tasks" && !aiBusyRef.current && !aiInputRef.current.trim()) setUnfinishedNotification(notification);
      };
      void refresh(true);
      unsubscribe = pa.subscribeToProactiveNotifications(receive);
      const onVisible = () => {
        if (document.visibilityState === "visible" && Date.now() - lastRefreshAt >= 60_000) void refresh(false);
      };
      const onOnline = () => {
        void flushPendingReads();
      };
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("online", onOnline);
      const interval = window.setInterval(() => {
        if (document.visibilityState === "visible") void refresh(false);
      }, 10 * 60_000);
      removeListeners = () => {
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("online", onOnline);
        window.clearInterval(interval);
      };
    }).catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
      removeListeners();
    };
  }, [authState?.mode, authState?.user?.id, lang, aiEnabled]);

  useEffect(() => {
    if (proactiveIntroShownRef.current || authState?.mode !== "cloud" || !authState.user || !settings || settings.proactiveAssistantIntroSeen) return;
    proactiveIntroShownRef.current = true;
    showToast(lang === "zh"
      ? "Navo AI 主动助理已开启：会安排普通任务、提示补记，并保留撤销和确认边界。"
      : "Navo AI Proactive Assistant is on: it can arrange ordinary tasks, prompt gap logging, and keeps undo and confirmation safeguards.");
    void saveSettings({ proactiveAssistantIntroSeen: true });
  }, [authState?.mode, authState?.user?.id, lang, settings?.proactiveAssistantIntroSeen]);

  function openDailyAiPrompt(kind: "start" | "review") {
    if (!isAiActive()) return;
    setAiInput(kind === "start"
      ? (lang === "zh" ? "请结合今日容量、截止日期和我的常用执行时段，给我一份简短的开工简报：三项重点、首个行动和一项风险。" : "Give me a short start-of-day brief using today's capacity, deadlines, and my preferred work hours: three priorities, the first action, and one risk.")
      : (lang === "zh" ? "请结合今天的计划、完成情况和计时记录做收工复盘：总结进展、识别偏差，并给出明天的一个调整建议。" : "Review my day using the plan, completions, and timer history: summarize progress, identify variance, and suggest one adjustment for tomorrow."));
    setAiOpen(true);
  }

  function selectDailyReviewConversation() {
    const current = dataRef.current || data;
    if (!current) return;
    const existing = (current.aiConversations || []).find((conversation) => conversation.id === DAILY_REVIEW_CONVERSATION_ID);
    if (existing) {
      setActiveAiConversationId(existing.id);
      setAiMessages(chatToSessionMessages(existing.messages || []));
      return;
    }
    const now = workspaceNow().toISOString();
    const conversation: AiConversation = { id: DAILY_REVIEW_CONVERSATION_ID, title: lang === "zh" ? "每日复盘" : "Daily review", messages: [], createdAt: now, updatedAt: now, pinned: true };
    const nextData = { ...current, aiConversations: [conversation, ...(current.aiConversations || [])], activeAiConversationId: conversation.id, chat: [] };
    dataRef.current = nextData;
    setActiveAiConversationId(conversation.id);
    setAiMessages([]);
    void saveData(nextData);
  }

  async function openDailyReviewNotification(notification?: ProactiveNotification) {
    if (notification?.kind === "daily_review") {
      const current = dataRef.current || data;
      if (!current) return;
      try {
        const { ensureDailyReviewConversation } = await loadProactiveAssistant();
        const result = ensureDailyReviewConversation(current, notification, lang === "zh" ? "zh" : "en");
        if (result.added) {
          dataRef.current = result.data;
          await saveData(result.data);
        }
        setActiveAiConversationId(result.conversationId);
        setAiMessages(chatToSessionMessages(result.data.aiConversations?.find((conversation) => conversation.id === result.conversationId)?.messages || []));
        dismissProactiveNotifications([notification]);
      } catch {
        selectDailyReviewConversation();
      }
    } else {
      selectDailyReviewConversation();
    }
    setNotificationCenterOpen(false);
    setAiOpen(true);
  }

  function openUnfinishedAi(taskIds: string[]) {
    if (!isAiActive()) return;
    selectDailyReviewConversation();
    const current = dataRef.current || data;
    const titles = current ? taskIds.map((id) => current.tasks.find((task) => task.id === id)?.title).filter(Boolean) : [];
    setAiInput(lang === "zh"
      ? `请帮我安排以下未完成任务：${titles.join("、") || "今天的未完成任务"}。先给出明日候选时间和安排理由，涉及锁定日程或硬截止请先请求确认。`
      : `Please arrange these unfinished tasks: ${titles.join(", ") || "today's unfinished tasks"}. First propose candidate times for tomorrow and explain why; ask for confirmation before touching locked schedules or hard deadlines.`);
    setNotificationCenterOpen(false);
    setAiOpen(true);
  }

  function dismissProactiveNotifications(notifications: ProactiveNotification[]) {
    const ids = [...new Set(notifications.map((item) => item.id).filter(Boolean))];
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const cloudUserId = authStateRef.current?.mode === "cloud" ? authStateRef.current.user?.id : undefined;
    ids.forEach((id) => dismissedProactiveNotificationIdsRef.current.add(id));
    setProactiveNotifications((items) => items.filter((item) => !idSet.has(item.id)));
    void loadProactiveAssistant().then((pa) => {
      pa.recordPendingReadNotificationIds(cloudUserId, ids);
      return pa.markProactiveNotificationsRead(ids).then(() => {
        pa.clearPendingReadNotificationIds(cloudUserId, ids);
        ids.forEach((id) => dismissedProactiveNotificationIdsRef.current.delete(id));
      });
    }).catch(() => {
      // Keep IDs in pending storage so refresh/reload never resurrects cleared notices.
    });
  }

  function dismissProactiveNotification(notification: ProactiveNotification) {
    dismissProactiveNotifications([notification]);
  }

  function cancelAi() {
    aiAbortRef.current?.abort();
  }

  function beginAiRequest() {
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    const workspace = loadedWorkspaceKeyRef.current;
    aiAbortRef.current = controller;
    const owns = () => ownsAiRequest(controller, workspace, aiAbortRef.current, loadedWorkspaceKeyRef.current);
    const active = () => owns() && !controller.signal.aborted;
    const check = () => { if (!active()) throw new Error(); };
    return { controller, owns, active, check };
  }

  function stopAiRequest() {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    deferredAiTurnRef.current = null;
    setAiBusy(false);
  }

  function resetAiAuditHistory() {
    aiAuditRequestRef.current?.abort();
    aiAuditRequestRef.current = null;
    aiAuditOpenRef.current = false;
    setAiAuditOpen(false);
    setAiAuditRuns([]);
    setAiAuditError("");
    setAiAuditLoading(false);
  }

  function refreshAiAuditHistory() {
    setAiAuditError("");
    return loadOwnedAiAudit(aiAuditRequestRef, () => loadedWorkspaceKeyRef.current, listAgentAuditRuns, {
      loading: setAiAuditLoading,
      result: setAiAuditRuns,
      error: error => setAiAuditError(error instanceof Error ? error.message : (lang === "zh" ? "暂时无法读取审计记录" : "Could not load audit history")),
    });
  }

  function toggleAiAuditHistory() {
    if (aiAuditOpenRef.current) return resetAiAuditHistory();
    setAiConversationListOpen(false);
    aiAuditOpenRef.current = true;
    setAiAuditOpen(true);
    void refreshAiAuditHistory();
  }

  async function handleAiAttachment(file: File) {
    clearAiAttachment();
    const controller = new AbortController();
    attachmentParseRef.current = controller;
    setAiAttachmentStatus("正在本地解析文件...");
    try {
      const { parseAttachment } = await import("./fileParser");
      const parsed = await parseAttachment(file, controller.signal);
      if (attachmentParseRef.current !== controller || controller.signal.aborted) return;
      setAiAttachment(parsed);
      setAiAttachmentStatus(parsed.truncated ? "文本已提取，超过 60,000 字符的部分已截断" : "文本已提取，仅文本会发送给 AI");
    } catch (error) {
      if (attachmentParseRef.current === controller && !controller.signal.aborted) {
        setAiAttachmentStatus(error instanceof Error ? error.message : "文件解析失败");
      }
    } finally {
      if (attachmentParseRef.current === controller) attachmentParseRef.current = null;
    }
  }

  function clearAiAttachment() {
    attachmentParseRef.current?.abort();
    attachmentParseRef.current = null;
    setAiAttachment(null);
    setAiAttachmentStatus("");
  }

  async function startNewAiConversation() {
    const current = dataRef.current || data;
    if (!current) return;
    stopAiRequest();
    clearAiAttachment();
    const conversation = makeAiConversation();
    const nextConversations = [conversation, ...removeEmptyAiConversations(current.aiConversations || [])];
    setActiveAiConversationId(conversation.id);
    setAiMessages([]);
    setAiConversationListOpen(false);
    setAiMemoryNotice("");
    setAiActionPatches({});
    await saveData({ ...current, aiConversations: nextConversations, activeAiConversationId: conversation.id, chat: [] });
  }

  function selectAiConversation(conversationId: string) {
    const current = dataRef.current || data;
    if (!current) return;
    const conversation = (current.aiConversations || []).find((item) => item.id === conversationId);
    if (!conversation) return;
    if (conversationId !== (activeAiConversationId || current.activeAiConversationId)) stopAiRequest();
    clearAiAttachment();
    setActiveAiConversationId(conversation.id);
    setAiMessages(chatToSessionMessages(conversation.messages || []));
    setAiConversationListOpen(false);
    setAiMemoryNotice("");
    setAiActionPatches({});
    void saveData({ ...current, aiConversations: removeEmptyAiConversations(current.aiConversations || []), activeAiConversationId: conversation.id, chat: (conversation.messages || []).slice(-40) });
  }

  async function renameAiConversation(conversationId: string, title: string) {
    const current = dataRef.current || data;
    const nextTitle = title.trim();
    if (!current || !nextTitle) return;
    const conversations = current.aiConversations || [];
    if (!conversations.some((conversation) => conversation.id === conversationId)) return;
    await saveData({
      ...current,
      aiConversations: conversations.map((conversation) => conversation.id === conversationId
        ? { ...conversation, title: nextTitle }
        : conversation),
    });
  }

  async function toggleAiConversationPinned(conversationId: string) {
    const current = dataRef.current || data;
    if (!current) return;
    const conversations = current.aiConversations || [];
    if (!conversations.some((conversation) => conversation.id === conversationId)) return;
    await saveData({
      ...current,
      aiConversations: conversations.map((conversation) => conversation.id === conversationId
        ? { ...conversation, pinned: !conversation.pinned }
        : conversation),
    });
  }

  async function deleteAiConversation(conversationId: string) {
    const workspace = loadedWorkspaceKeyRef.current;
    const beforeConfirm = dataRef.current || data;
    const target = beforeConfirm?.aiConversations?.find((conversation) => conversation.id === conversationId);
    if (!beforeConfirm || !target) return;
    const confirmed = await dialog.confirm(lang === "zh"
      ? `删除“${target.title || "未命名对话"}”？此操作无法撤销。`
      : `Delete “${target.title || "Untitled"}”? This cannot be undone.`);
    if (!confirmed || workspace !== loadedWorkspaceKeyRef.current) return;

    const current = dataRef.current || beforeConfirm;
    const remaining = (current.aiConversations || []).filter((conversation) => conversation.id !== conversationId);
    const currentActiveId = activeAiConversationId || current.activeAiConversationId || "";
    const deletingActive = currentActiveId === conversationId;
    if (deletingActive) stopAiRequest();
    const nextActive = deletingActive
      ? sortAiConversations(remaining)[0]
      : remaining.find((conversation) => conversation.id === currentActiveId) || sortAiConversations(remaining)[0];
    const nextActiveId = nextActive?.id || "";
    const nextChat = (nextActive?.messages || []).slice(-40);

    if (deletingActive || !nextActiveId) {
      setActiveAiConversationId(nextActiveId);
      setAiMessages(chatToSessionMessages(nextChat));
      setAiMemoryNotice("");
      setAiActionPatches({});
    }
    await saveData({
      ...current,
      aiConversations: remaining,
      activeAiConversationId: nextActiveId || undefined,
      chat: nextChat,
    });
  }

  const aiActionApplyContext = () => ({
    lang, today, projects, aiMessages, aiActionPatches,
    getData: () => dataRef.current,
    isAiActive,
    nowIso: () => workspaceNow().toISOString(),
    defaultTaskForm: () => defaultForm("task"),
    makeSmartTask,
    normalizeTaskDuration,
    normalizeTaskStartTime,
    createScheduledRecord,
    saveTaskOperation,
    setAiMessages,
    persistAiMessage,
    setAiActionPatches,
    removeAiMessageAction,
    showToast,
  });

  async function adoptSelectedAiActions(messageId: string, demoMessage?: AiSessionMessage) {
    await (await import("./aiActionApply")).runAdoptSelectedAiActions(aiActionApplyContext(), messageId, demoMessage);
  }

  function rejectSelectedAiActions(messageId: string) {
    setAiMessages((current) => current.map((item) => item.id === messageId ? { ...item, actionState: "rejected", actions: [] } : item));
    persistAiMessage(messageId, { actionState: "rejected", actions: [] });
  }

  function handleTimelinePanelWheel(event: React.WheelEvent<HTMLElement>) {
    if (productPresentation) return;
    if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const target = event.target as HTMLElement;
    if (target.closest("input,textarea,select,[contenteditable=true],.df-drawer,.df-utility-panel,.df-project-popover-portal,.df-mobile-date-picker")) return;
    const scrollElement = timelineView === "month" ? monthScrollRef.current : timelineRef.current;
    if (!scrollElement) return;
    const insideScroll = scrollElement.contains(target);

    if (insideScroll) return;

    const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
    if (maxScroll <= 0) return;
    scrollElement.scrollTop = Math.min(maxScroll, Math.max(0, scrollElement.scrollTop + event.deltaY));
  }

  function beginShelfDrag(event: React.PointerEvent, task: Task, source: "candidate" | "allDay", options: CandidateDragOptions = {}) {
    if (event.button !== 0) return;
    if (isExternalCalendarDisplayTask(task)) {
      showToast(lang === "zh" ? "外部日历事项为只读" : "External calendar events are read-only");
      return;
    }
    const target = event.target as HTMLElement;
    const interactiveTarget = target.closest("button,input,textarea,select,a");
    if (event.button !== 0 || (interactiveTarget && !target.closest(options.project ? "[data-project-title]" : ".icon-schedule"))) return;
    // Candidate ordering and scheduling are valid for unassigned and recurring
    // tasks as well. Their project/recurrence metadata stays attached to the
    // same task; dragging only changes its position or scheduled record.
    if (isEventDisplayTask(task)) return;
    const pointerId = event.pointerId;
    const dragElement = options.dragElement || event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startY = event.clientY;
    const duration = taskDuration(task);
    let dragSourceRect: { width: number; height: number } | null = null;
    let dragSourceOffset: { x: number; y: number } | null = null;
    let active = false;
    let holdCancelled = false;
    // Candidate rows live inside a scroll container on every touch layout.
    // Require a hold before dragging so an ordinary vertical swipe remains a
    // native list scroll in both portrait and landscape orientations.
    let holdReady = !(source === "candidate" && event.pointerType === "touch");
    const holdTimer = holdReady ? undefined : window.setTimeout(() => {
      holdReady = true;
      dragElement.classList.add("is-drag-armed");
      window.navigator.vibrate?.(8);
    }, CANDIDATE_TOUCH_HOLD_MS);
    // Preserve native swipes until the hold is ready, then prevent the browser
    // from taking over scrolling and cancelling the scheduling pointer stream.
    const holdTouch = (touchEvent: TouchEvent) => {
      if (holdReady && !holdCancelled && touchEvent.touches.length === 1) touchEvent.preventDefault();
    };
    dragElement.addEventListener("touchmove", holdTouch, { passive: false });
    const clearHold = () => {
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      dragElement.classList.remove("is-drag-armed");
    };
    let dropTime = "";
    let candidateTarget: CandidateDropTarget = null;
    let projection: ReturnType<typeof createDragProjection> | undefined;
    let hoveredCollapsedProjectId = "";
    let expandTimer: number | undefined;
    const tempExpandedProjects = new Set<string>();
    let committedProjectDrop = false;
    const clearProjectExpandTimer = () => {
      if (expandTimer !== undefined) { window.clearTimeout(expandTimer); expandTimer = undefined; }
      hoveredCollapsedProjectId = "";
    };
    const setCandidateReorderTarget = (nextTarget: CandidateDropTarget) => {
      const previousTarget = candidateTarget;
      const sameTaskTarget = previousTarget?.kind === "task" && nextTarget?.kind === "task"
        ? previousTarget.taskId === nextTarget.taskId
          && previousTarget.position === nextTarget.position
          && previousTarget.intent === nextTarget.intent
        : false;
      const sameProjectTarget = previousTarget?.kind === "project" && nextTarget?.kind === "project"
        ? previousTarget.projectId === nextTarget.projectId
        : false;
      const unchanged = (previousTarget === null && nextTarget === null) || sameTaskTarget || sameProjectTarget;
      candidateTarget = nextTarget;
      if (nextTarget?.kind !== "task") projection?.update();
      if (!unchanged) setCandidateDropTarget(nextTarget);
    };
    const jumpDate = (tap: PointerEvent) => {
      if (!active || tap.pointerId === pointerId) return;
      const control = document.elementFromPoint(tap.clientX, tap.clientY)?.closest<HTMLElement>("[data-date],.df-compact-date-picker-trigger");
      const date = control?.dataset.date;
      if (date) { setSelectedDate(date); dragTargetDateRef.current = date; window.navigator.vibrate?.(6); }
      else if (control?.classList.contains("df-compact-date-picker-trigger")) setMobileDatePickerOpen(true);
    };
    const cleanup = () => {
      setIntentDrop(undefined);
      clearProjectExpandTimer();
      if (!committedProjectDrop && tempExpandedProjects.size > 0) {
        setCollapsedCandidateProjects((previous) => {
          const next = new Set(previous);
          tempExpandedProjects.forEach((id) => next.add(id));
          return next;
        });
      }
      updateSideWorkspaceDragExposure(null);
      projection?.close();
      window.removeEventListener("blur", cleanup);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("pointerdown", jumpDate);
      dragElement.removeEventListener("touchmove", holdTouch);
      document.body.classList.remove("df-timeline-pointer-drag");
      dragElement.classList.remove("is-dragging-source");
      setDrag(null);
      setDragOverlay(null);
      setDragOverlayTask(null);
      setActiveDragItem(null);
      setHoverSlot("");
      setAllDayDragOver(false);
      setAllDayDragDate("");
      setCandidateDropActive(false);
      setCandidateDropTarget(null);
      dragTargetDateRef.current = "";
      setMonthDropDate("");
      clearHold();
      if (dragElement.hasPointerCapture(pointerId)) dragElement.releasePointerCapture(pointerId);
      if (active) suppressClickAfterDrag();
    };
    const readTarget = (pointerEvent: PointerEvent) => {
      const point = { x: pointerEvent.clientX, y: pointerEvent.clientY };
      if (options.project) {
        const projectTarget = projectProgressDropTarget(point);
        dropTime = projectTarget?.startTime || "";
        dragTargetDateRef.current = projectTarget?.date || "";
        setHoverSlot(dropTime);
        return;
      }
      const pointedElement = document.elementFromPoint(pointerEvent.clientX, pointerEvent.clientY);
      const monthDate = monthDateAtPointer({ x: pointerEvent.clientX, y: pointerEvent.clientY });
      setMonthDropDate(monthDate);
      if (source === "candidate" && options.allowCandidateReorder !== false && !task.completed)
        setIntentDrop(intentTarget(pointedElement));
      const candidateRow = source === "candidate" && options.allowCandidateReorder !== false ? pointedElement?.closest<HTMLElement>("[data-candidate-task-id]") : null;
      if (candidateRow) {
        clearProjectExpandTimer();
        const targetTaskId = candidateRow.dataset.candidateTaskId || "";
        const targetTask = dataRef.current?.tasks.find((item) => item.id === targetTaskId);
        if (targetTask && targetTaskId !== task.id && targetTask.completed === task.completed
          && (!groupByProject || targetTask.projectId === task.projectId)) {
          // Stable logical rectangles determine the drop; visual copies make space.
          const rect = (candidateRow.querySelector<HTMLElement>(".df-task-card") || candidateRow).getBoundingClientRect();
          const position = (pointerEvent.clientY - rect.top) < rect.height / 2 ? "before" : "after";
          projection?.update(candidateRow, position);
          setCandidateReorderTarget({
            kind: "task",
            taskId: targetTaskId,
            position,
            intent: position === "before" ? "reorder-before" : "reorder-after",
          });
        } else if (targetTask && targetTaskId !== task.id && groupByProject && targetTask.projectId !== task.projectId) {
          setCandidateReorderTarget({ kind: "project", projectId: targetTask.projectId || null });
        } else {
          setCandidateReorderTarget(null);
        }
        setCandidateDropActive(false);
        setAllDayDragOver(false);
        setAllDayDragDate("");
        dropTime = "";
        setHoverSlot("");
        dragTargetDateRef.current = "";
        return;
      }
      const candidateProjectGroup = source === "candidate" && groupByProject
        ? pointedElement?.closest<HTMLElement>("[data-candidate-project-id]")
        : null;
      if (candidateProjectGroup) {
        const rawProjectId = candidateProjectGroup.dataset.candidateProjectId || "";
        const projectId = rawProjectId || null;
        const gid = rawProjectId || "__unassigned__";
        if (collapsedCandidateProjects.has(gid)) {
          if (hoveredCollapsedProjectId !== gid) {
            clearProjectExpandTimer();
            hoveredCollapsedProjectId = gid;
            expandTimer = window.setTimeout(() => {
              expandTimer = undefined;
              tempExpandedProjects.add(gid);
              setCollapsedCandidateProjects((previous) => {
                if (!previous.has(gid)) return previous;
                const next = new Set(previous);
                next.delete(gid);
                return next;
              });
            }, 450);
          }
        } else {
          clearProjectExpandTimer();
        }
        if (projectId === (task.projectId || null)) {
          setCandidateReorderTarget(null);
        } else {
          setCandidateReorderTarget({ kind: "project", projectId });
        }
        setCandidateDropActive(false);
        setAllDayDragOver(false);
        setAllDayDragDate("");
        dropTime = "";
        setHoverSlot("");
        dragTargetDateRef.current = "";
        return;
      }
      clearProjectExpandTimer();
      setCandidateReorderTarget(null);
      const candidatePanel = source === "allDay" ? pointedElement?.closest<HTMLElement>(".df-candidate-panel, .df-mobile-candidates-trigger") : null;
      setCandidateDropActive(Boolean(candidatePanel));
      if (candidatePanel) {
        setAllDayDragOver(false);
        setAllDayDragDate("");
        dropTime = "";
        setHoverSlot("");
        dragTargetDateRef.current = "";
        return;
      }
      if (monthDate) {
        dropTime = "";
        setHoverSlot("");
        setAllDayDragOver(false);
        setAllDayDragDate("");
        dragTargetDateRef.current = monthDate;
        return;
      }
      const alldayEl = document.querySelector<HTMLElement>(".df-timeline-allday, .df-timeline-3day-allday");
      let allDayTargetDate = pointedElement?.closest<HTMLElement>("[data-all-day-date]")?.dataset.allDayDate || "";
      if (!allDayTargetDate && alldayEl) {
        const r = alldayEl.getBoundingClientRect();
        if (pointerEvent.clientX >= r.left - 6 && pointerEvent.clientX <= r.right + 6 && pointerEvent.clientY >= r.top - 6 && pointerEvent.clientY <= r.bottom + 6) {
          allDayTargetDate = alldayEl.dataset.allDayDate || timelineDate;
          if (timelineView === "3day" || timelineView === "weekly") {
            const cols = getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineDate);
            const dEl = alldayEl.querySelector(".df-timeline-3day-dates");
            if (dEl) {
              const dr = dEl.getBoundingClientRect();
              allDayTargetDate = cols[Math.min(Math.max(Math.floor((pointerEvent.clientX - dr.left) / (dr.width / cols.length)), 0), cols.length - 1)] || allDayTargetDate;
            }
          }
        }
      }
      setAllDayDragOver(Boolean(allDayTargetDate));
      if (allDayTargetDate) {
        setAllDayDragDate(allDayTargetDate);
        dropTime = "";
        setHoverSlot("");
        dragTargetDateRef.current = allDayTargetDate;
        return;
      }
      setAllDayDragDate("");
      // Candidate -> timeline drag must NOT mutate timeline scroll position or
      // change the current date. The continuous cross-day canvas spans 7 days
      // of vertical space already; `resolveDropTarget` re-reads the grid rect
      // on every move so manual wheel-scroll during a drag still maps correctly.
      // Use the continuous-aware resolver (date-from-Y band) instead of the
      // single-day `getDropTargetFromPointer`, matching `beginBlockDrag`.
      const scrollEl = timelineRef.current;
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        const inside = pointerEvent.clientX >= rect.left && pointerEvent.clientX <= rect.right && pointerEvent.clientY >= rect.top && pointerEvent.clientY <= rect.bottom;
        if (!inside) { dropTime = ""; setHoverSlot(""); dragTargetDateRef.current = ""; return; }
      }
      const target = resolveDropTarget(pointerEvent.clientX, pointerEvent.clientY);
      if (!target) { dropTime = ""; setHoverSlot(""); dragTargetDateRef.current = ""; return; }
      dragTargetDateRef.current = target.date;
      dropTime = target.startTime;
      setHoverSlot(target.startTime);
    };
    const updateTarget = (pointerEvent: PointerEvent) => projection ? projection.logical(() => readTarget(pointerEvent)) : readTarget(pointerEvent);
    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const distance = Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY);
      if (!holdReady) {
        if (distance >= TOUCH_SCROLL_CANCEL_DISTANCE_PX) {
          holdCancelled = true;
          clearHold();
        }
        return;
      }
      if (holdCancelled || (!active && distance < DRAG_START_THRESHOLD_PX)) return;
      if (!active) {
        active = true;
        clearHold();
        dragElement.setPointerCapture(pointerId);
        document.body.classList.add("df-timeline-pointer-drag");
        dragElement.classList.add("is-dragging-source");
        if (source === "candidate" && options.allowCandidateReorder !== false) projection = createDragProjection(dragElement);
        suppressBlockClickRef.current = true;
        setDragCreate(null);
        const rect = dragElement.getBoundingClientRect();
        const offX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
        const offY = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
        dragSourceRect = { width: rect.width, height: rect.height };
        dragSourceOffset = { x: offX, y: offY };
        setDragOverlay({ taskId: task.id, sourceElement: dragElement, sourceRect: rect, pointer: { x: pointerEvent.clientX, y: pointerEvent.clientY }, offset: { x: offX, y: offY }, data: { kind: "candidate", source } });
        setDragOverlayTask({ task, variant: source === "candidate" ? "candidate" : "allDay" });
        setActiveDragItem({
          dragId: `${source}:${task.id}`,
          taskId: task.id,
          source: source === "candidate" ? "candidate" : "timeline",
          sourceContainerId: source,
          sourceIndex: visibleCandidates.findIndex((item) => item.id === task.id),
          sourceVariant: source === "candidate" ? "candidate" : "allDay",
          taskSnapshot: task,
        });
        if (compactLayout && source === "candidate") {
          setCompactExecuteView("schedule");
          window.requestAnimationFrame(() => updateTarget(pointerEvent));
        }
      }
      pointerEvent.preventDefault();
      if (source === "candidate") updateSideWorkspaceDragExposure({ x: pointerEvent.clientX, y: pointerEvent.clientY });
      setDragOverlayPointer({ x: pointerEvent.clientX, y: pointerEvent.clientY });
      autoScrollAtDragEdge(pointerEvent.clientX, pointerEvent.clientY, [
        document.elementFromPoint(pointerEvent.clientX, pointerEvent.clientY)?.closest<HTMLElement>(".df-candidate-list"),
        document.querySelector<HTMLElement>(".df-candidate-panel"),
        timelineRef.current,
        monthScrollRef.current,
      ]);
      const currentRect = dragElement.getBoundingClientRect();
      const sourceRect = dragSourceRect || { width: currentRect.width, height: currentRect.height };
      const sourceOffset = dragSourceOffset || {
        x: Math.min(Math.max(startX - currentRect.left, 0), currentRect.width),
        y: Math.min(Math.max(startY - currentRect.top, 0), currentRect.height),
      };
      setDrag({
        taskId: task.id,
        shelfTask: options.project ? task : undefined,
        kind: "candidate",
        source,
        duration,
        pointer: { x: pointerEvent.clientX, y: pointerEvent.clientY },
        sourceRect,
        offset: sourceOffset,
      });
      updateTarget(pointerEvent);
    };
    const up = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      if (active) {
        if (options.project) {
          commitProjectProgressDrop(options.project, { x: pointerEvent.clientX, y: pointerEvent.clientY });
          cleanup();
          return;
        }
        // Re-resolve at release so a stale hover cannot reorder after the
        // pointer has left the candidate list or moved onto the timeline.
        updateTarget(pointerEvent);
        const pointedElement = document.elementFromPoint(pointerEvent.clientX, pointerEvent.clientY);
        const targetIntent = source === "candidate" && options.allowCandidateReorder !== false && intentTarget(pointedElement);
        if (targetIntent) {
          if (targetIntent !== activeIntent) moveIntent(task.id, targetIntent);
          cleanup();
          return;
        }
        if (candidateTarget?.kind === "task") {
          committedProjectDrop = true;
          rememberDragLanding(task.id, "candidate");
          reorderTodayCandidate(task.id, candidateTarget.taskId, candidateTarget.position);
          cleanup();
          return;
        }
        if (candidateTarget?.kind === "project") {
          committedProjectDrop = true;
          rememberDragLanding(task.id, "candidate");
          moveTodayCandidateToProjectGroup(task.id, candidateTarget.projectId || undefined);
          cleanup();
          return;
        }
        const candidatePanel = source === "allDay" ? pointedElement?.closest<HTMLElement>(".df-candidate-panel, .df-mobile-candidates-trigger") : null;
        const allDayCell = pointedElement?.closest<HTMLElement>("[data-all-day-date]");
        const alldayEl = document.querySelector<HTMLElement>(".df-timeline-allday, .df-timeline-3day-allday");
        let fallbackAllDayDate = "";
        if (!allDayCell && alldayEl) {
          const r = alldayEl.getBoundingClientRect();
          if (pointerEvent.clientX >= r.left - 6 && pointerEvent.clientX <= r.right + 6 && pointerEvent.clientY >= r.top - 6 && pointerEvent.clientY <= r.bottom + 6) {
            fallbackAllDayDate = alldayEl.dataset.allDayDate || timelineDate;
            if (timelineView === "3day" || timelineView === "weekly") {
              const cols = getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineDate);
              const dEl = alldayEl.querySelector(".df-timeline-3day-dates");
              if (dEl) {
                const dr = dEl.getBoundingClientRect();
                fallbackAllDayDate = cols[Math.min(Math.max(Math.floor((pointerEvent.clientX - dr.left) / (dr.width / cols.length)), 0), cols.length - 1)] || fallbackAllDayDate;
              }
            }
          }
        }
        const monthDate = monthDateAtPointer({ x: pointerEvent.clientX, y: pointerEvent.clientY });
        if (monthDate || allDayCell || fallbackAllDayDate) {
          const date = monthDate || allDayCell?.dataset.allDayDate || fallbackAllDayDate || timelineDate;
          if (source === "allDay") {
            if (monthDate) void moveTaskToMonthDate(task, date);
            else makeAllDay(task.id, date);
          } else if (task.id.startsWith("habit:")) {
            scheduleHabitAt(task.id.slice("habit:".length), date, minutesToTime(dayStartHour * 60), false);
          } else if (hasActiveTaskSchedule(task)) {
            makeAllDay(task.id, date);
          } else if (options.onSchedule) options.onSchedule(date, "");
          else commitShelfSchedule(task.id, date, "");
        } else if (candidatePanel) {
          returnTimelineTaskToCandidates(task.id, today);
        } else if (dropTime && dragTargetDateRef.current) {
          rememberDragLanding(task.id, "schedule");
          if (options.onSchedule) options.onSchedule(dragTargetDateRef.current, dropTime);
          else scheduleTask(task.id, dropTime, source === "allDay");
        }
      }
      cleanup();
    };
    const cancel = (pointerEvent: PointerEvent) => { if (pointerEvent.pointerId === pointerId) cleanup(); };
    const keydown = (keyboardEvent: KeyboardEvent) => { if (keyboardEvent.key === "Escape") cleanup(); };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keydown);
    window.addEventListener("pointerdown", jumpDate);
    window.addEventListener("blur", cleanup);
  }

  async function refreshQueuedRemote() {
    if (!queuedRemoteRefreshRef.current
      || pendingDataSaveRef.current
      || pendingSettingsSaveRef.current
      || dataSaveInFlightRef.current
      || settingsSaveInFlightRef.current) return;
    queuedRemoteRefreshRef.current = false;
    const workspaceKey = loadedWorkspaceKeyRef.current;
    const bootstrap = await window.plannerApi.getBootstrap?.({ force: true });
    if (!bootstrap?.data || !bootstrap.settings) return;
    const incomingRevision = Number(bootstrap.revision || 0);
    const cached = readBootstrapCache(authStateRef.current?.user?.id);
    const hasDirtyLocal = Boolean(cached?.dataDirty || cached?.settingsDirty);
    if (workspaceKey !== loadedWorkspaceKeyRef.current) return;
    if (cloudBaselineReadyRef.current && !hasDirtyLocal && !shouldApplyWorkspaceRevision(workspaceKey, loadedWorkspaceKeyRef.current, remoteRevisionRef.current, incomingRevision)) return;
    // Edits made while the network request was in flight must remain dirty.
    const latestCache = readBootstrapCache(authStateRef.current?.user?.id) || cached;
    const resolved = resolveBootstrap(latestCache, bootstrap.data, bootstrap.settings);
    if (!resolved.data || !resolved.settings) return;
    remoteRevisionRef.current = Math.max(remoteRevisionRef.current, incomingRevision);
    if (cloudBaselineReadyRef.current && !hasDirtyLocal && !resolved.replayData && dataRef.current && !productDemo && metricsPluginActive(extensionService.getSnapshot())) recordLocalAnalyticsChange(authStateRef.current?.user?.id || "preview",dataRef.current,resolved.data,workspaceNow().toISOString(),"remote-observed",incomingRevision>0?`remote:${incomingRevision}`:undefined);
    cloudBaselineReadyRef.current = true;
    dataRef.current = resolved.data;
    settingsRef.current = resolved.settings;
    setData(resolved.data);
    setDataReloadEpoch((epoch) => epoch + 1);
    setSettings(resolved.settings);
    if (resolved.settings.language) setLang(resolved.settings.language);
    writeBootstrapCache(resolved.data, resolved.settings, authStateRef.current?.user?.id, {
      dataDirty: resolved.replayData,
      settingsDirty: resolved.replaySettings,
      remoteRevision: bootstrap.revision,
    });
    if (resolved.replayData) {
      replayingBackupData.current.add(resolved.data);
      await saveData(resolved.data);
      await flushPendingSave({ urgent: true });
    }
    if (resolved.replaySettings) {
      replayingBackupSettings.current.add(resolved.settings);
      await saveSettings(resolved.settings);
      await flushPendingSettings({ urgent: true });
    }
  }

  function viewAiImport(messageId: string) {
    const commit = aiMessages.find((message) => message.id === messageId)?.importCommit;
    if (!commit?.focus) return;

    setTimelineView("daily");
    requestTimelineFocus(commit.focus);
    if (!productAiPresentation) setAiOpen(false);
  }

  async function runProductDemoPreset(request?: "undo" | { taskId: string; days: 1 | 2 }) {
    if (!productDemo || !dataRef.current || demoPresetBusyRef.current) return;
    demoPresetBusyRef.current = true;
    setDemoGuideDismissed(true);
    setDemoPresetBusy(true);
    try {
      if (request === "undo") {
        const latest = [...aiMessages].reverse().find(message => message.actionState === "adopted");
        if (!latest) return;
        const previous = latest.importCommit?.previousTasks?.[0];
        await undoAiImport(latest.id);
        if (aiMessages.filter(message => message.actionState === "adopted").length === 1) setAiMessages([]);
        const date = previous?.timelineRecords?.find(record => record.executionStatus === "scheduled")?.scheduledDate || productDemo.date;
        setSelectedDate(date);
        setVisibleTimelineDate(date);
      } else {
        const message = productDemo.suggest(dataRef.current, request);
        if (!message.actions?.length) {
          setAiMessages(items => [...items, { ...message, content: lang === "zh" ? "当天没有足够的空闲时段。" : "There is not enough free time on that day." }]);
          return;
        }
        const task = request && dataRef.current.tasks.find(item => item.id === request.taskId);
        const prompt = request ? (lang === "zh" ? `把「${task?.title}」改到${request.days === 1 ? "明天" : "后天"}` : `Move ${task?.title} to ${request.days === 1 ? "tomorrow" : "the day after tomorrow"}`) : (lang === "zh" ? "帮我安排今天" : "Plan my day");
        setAiMessages(items => [...items, { id: `request-${message.id}`, role: "user", content: prompt, createdAt: workspaceNow().toISOString() }, { ...message, status: "thinking", actions: undefined, actionState: undefined, content: lang === "zh" ? (request ? "正在寻找合适的新时段…" : "正在为工作、学习和运动留出时间…") : (request ? "Finding a new time…" : "Making room for work, learning and exercise…") }]);
        await new Promise(resolve => window.setTimeout(resolve, request ? 650 : 3000));
        setAiMessages(items => items.map(item => item.id === message.id ? message : item));
        if (productAiPresentation && !request) setDemoRevealing(true);
        await adoptSelectedAiActions(message.id, message);
        const date = message.actions[0].type === "schedule_task" ? message.actions[0].date || productDemo.date : productDemo.date;
        setSelectedDate(date);
        setVisibleTimelineDate(date);
        if (productAiPresentation && !request) await productDemo.revealSchedule?.();
      }
      setDemoReschedulesOpen(false);
    } finally {
      setDemoRevealing(false);
      demoPresetBusyRef.current = false;
      setDemoPresetBusy(false);
    }
  }

  async function undoAiImport(messageId: string) {
    const commit = aiMessages.find((m) => m.id === messageId)?.importCommit;
    const workspaceKey = loadedWorkspaceKeyRef.current;
    if (!commit || !dataRef.current) return;
    const markUndone = () => {
      setAiMessages((cur) => cur.map((m) => m.id === messageId ? { ...m, actionState: "undone", importCommit: undefined } : m));
      persistAiMessage(messageId, { actionState: "undone" });
    };
    const recorded = commit.operationId ? taskOperationsRef.current.find((e) => e.id === commit.operationId) : undefined;
    if (recorded) {
      if (recorded.undone || await undoTaskOperation(recorded)) markUndone();
      return;
    }
    const { undoAiImportData } = await import("./utils/aiImportUndo");
    const currentData = dataRef.current;
    if (!currentData || workspaceKey !== loadedWorkspaceKeyRef.current) return;
    await saveData(undoAiImportData(currentData, commit, workspaceNow().toISOString()), "undo");
    markUndone();
  }

  function persistAiMessage(messageId: string, patch: Partial<AiSessionMessage>) {
    const current = dataRef.current;
    if (!current) return;
    const update = (message: PlannerData["chat"][number]) => message.id === messageId ? { ...message, ...patch } : message;
    const deferred = deferredAiTurnRef.current;
    deferredAiTurnRef.current = null;
    let baseConversations = current.aiConversations || [];
    let baseChat = current.chat || [];
    let nextMemories = current.aiMemories;
    let nextActiveId = current.activeAiConversationId;
    if (deferred) {
      const exists = baseConversations.some((conversation) => conversation.id === deferred.conversation.id);
      baseConversations = exists
        ? baseConversations.map((conversation) => conversation.id === deferred.conversation.id ? deferred.conversation : conversation)
        : [deferred.conversation, ...baseConversations];
      baseChat = deferred.chat;
      if (deferred.memories) nextMemories = deferred.memories;
      nextActiveId = deferred.conversation.id;
    }
    void saveData({
      ...current,
      ...(nextActiveId ? { activeAiConversationId: nextActiveId } : {}),
      ...(nextMemories ? { aiMemories: nextMemories } : {}),
      chat: baseChat.map(update),
      aiConversations: baseConversations.map((conversation) => ({ ...conversation, messages: (conversation.messages || []).map(update), updatedAt: workspaceNow().toISOString() })),
    });
  }

  async function handleAgentDecision(messageId: string, decision: "approve" | "reject" | "undo"): Promise<boolean> {
    const messageIndex = aiMessages.findIndex((message) => message.id === messageId);
    const existing = messageIndex >= 0 ? aiMessages[messageIndex]?.agent : undefined;
    if ((!isAiActive() && decision === "approve") || !existing?.runId || aiBusy) return false;
    const { controller: request, owns, active } = beginAiRequest();
    setAiBusy(true);
    try {
      const mode = decision === "approve" ? "agent_confirm" : decision === "reject" ? "agent_reject" : "agent_undo";
      const result = await decideAgentRun(mode, existing.runId, request.signal);
      if (!active()) return false;
      if (!result.ok) {
        if (result.error.code === "AI_PLAN_EXPIRED" && decision === "approve") {
          const prevUserMessage = aiMessages.slice(0, Math.max(0, messageIndex)).reverse().find((message) => message.role === "user" && message.content.trim());
          if (prevUserMessage) {
            showToastWithAction(result.error.message, lang === "zh" ? "重新生成" : "Regenerate", () => void sendAi(prevUserMessage.content, "manual"));
          } else {
            showToast(result.error.message);
          }
        } else {
          showToast(result.error.message);
        }
        return false;
      }
      if (decision !== "reject") {
        queuedRemoteRefreshRef.current = true;
        await refreshQueuedRemote();
        if (!active()) return false;
      }
      if (result.agent?.applied.some((action) => action.entity === "integration")) await refreshExternalCalendarLayer("none");
      if (!active()) return false;
      applyAgentClientActions(result.agent);
      const nextAgent: AgentRunState = {
        ...(result.agent || existing),
        trace: existing.trace,
        applied: decision === "undo" ? [] : [...existing.applied, ...(result.agent?.applied || [])],
        pending: [],
        forbidden: existing.forbidden,
        decisionState: decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "undone",
      };
      setAiMessages((current) => current.map((message) => message.id === messageId ? { ...message, agent: nextAgent } : message));
      persistAiMessage(messageId, { agent: nextAgent });
      if (aiAuditOpenRef.current) void refreshAiAuditHistory();
      showToast(result.reply);
      return true;
    } finally {
      if (owns()) {
        aiAbortRef.current = null;
        setAiBusy(false);
      }
    }
  }

  async function confirmAiAction(action: AiAction, messageId?: string, actionIndex?: number) {
    await (await import("./aiActionApply")).runConfirmAiAction(aiActionApplyContext(), action, messageId, actionIndex);
  }

  function removeAiMessageAction(messageId: string, action: AiAction, actionIndex?: number) {
    setAiMessages((current) => current.map((message) => message.id === messageId
      ? { ...message, actions: (message.actions || []).filter((item, index) => actionIndex === undefined ? item !== action : index !== actionIndex) }
      : message));
    if (actionIndex !== undefined) {
      setAiActionPatches((current) => {
        const messagePatches = { ...(current[messageId] || {}) };
        delete messagePatches[actionIndex];
        return { ...current, [messageId]: messagePatches };
      });
    }
    const current = aiMessages.find((message) => message.id === messageId);
    if (current) persistAiMessage(messageId, { actions: (current.actions || []).filter((item, index) => actionIndex === undefined ? item !== action : index !== actionIndex) });
  }

  function dismissAiAction(action: AiAction, messageId: string, actionIndex?: number) {
    removeAiMessageAction(messageId, action, actionIndex);
  }

  async function planMyDay(overrides?: Partial<AiPlanPrefs>, sourceTasksOverride?: Task[], planDate = today) {
    if (productDemo) { if (dataRef.current) { setAiMessages((items) => [...items, productDemo.suggest(dataRef.current!, undefined, sourceTasksOverride?.map(task => task.id))]); setAiOpen(true); } return; }
    if (autoScheduleState === "generating" || autoScheduleState === "committing") return;

    const planPrefs = { ...aiPlanPrefs, ...overrides };
    if (overrides) setAiPlanPrefs(planPrefs);
    const sourceIds = sourceTasksOverride && new Set(sourceTasksOverride.map((task) => task.id));
    const sourceTasks = sourceIds ? unscheduledShelfTasks.filter((task) => sourceIds.has(task.id)) : unscheduledShelfTasks;
    if (sourceTasks.length === 0) {
      void dialog.alert(t(lang, "toast.noTaskToSchedule"));
      return;
    }
    setSchedulePreviews([]);
    setAutoScheduleState("generating");
    setSelectedDate(planDate);

    const dateRange = planPrefs.scope === "week"
      ? Array.from({ length: 7 }, (_, index) => addDays(planDate, index))
      : planPrefs.scope === "3day"
        ? [planDate, addDays(planDate, 1), addDays(planDate, 2)]
        : [planDate];

    const existingEvents = getScheduledEventsForRange(dateRange);

    const tasksForSchedule = sourceTasks.map((t) => ({
      id: t.id, title: t.title,
      priority: (t.priority || "medium") as "high" | "medium" | "low",
      estimatedMinutes: t.estimatedHours ? Math.round(t.estimatedHours * 60) : undefined,
      dueDate: t.dueDate, projectId: t.projectId, completed: t.completed,
      scheduledDate: t.scheduledDate, scheduledStart: t.scheduledStart, scheduledEnd: t.scheduledEnd,
    }));

    let autoScheduleTasks;
    try {
      ({ autoScheduleTasks } = await loadAutoSchedule());
    } catch {
      setAutoScheduleState("idle");
      showToast(lang === "zh" ? "自动排程模块暂未就绪，请检查网络后重试" : "Auto-scheduler could not be loaded. Check your connection and retry.");
      return;
    }
    const result = autoScheduleTasks({
      tasks: tasksForSchedule,
      scheduledEvents: existingEvents,
      dateRange,
      settings: { ...schedulePreferences(true), strategy: planPrefs.strategy },
    });

    // Each proposed block remains a reviewable preview; split segments retain
    // their shared source id and segment metadata until the user adopts them.
    const previews: SchedulePreview[] = result.proposedEvents.map((ev) => {
      const source = tasks.find((t) => t.id === ev.taskId);
      return {
        id: ev.id,
        sourceTaskId: ev.taskId,
        clonedTaskId: ev.clonedTaskId,
        title: source?.title || ev.title,
        projectId: ev.projectId,
        scheduledDate: ev.scheduledDate,
        scheduledStart: ev.scheduledStart,
        scheduledEnd: ev.scheduledEnd,
        durationMinutes: ev.durationMinutes,
        priority: ev.priority,
        reason: ev.reason,
        segmentIndex: ev.segmentIndex,
        segmentCount: ev.segmentCount,
      };
    });

    setSchedulePreviews(previews);
    setScheduleUnscheduled(result.unscheduledTasks);
    setAutoScheduleState(previews.length > 0 ? "preview" : "idle");
    if (previews.length === 0 && result.unscheduledTasks.length > 0) {
      showToast(`${t(lang, "toast.noContinuousSlot").replace("%COUNT%", String(result.unscheduledTasks.length))}`);
    }
  }

  async function generateTaskSubtasks(taskId: string) {
    if (productDemo || !isAiActive()) return;
    const snapshot = dataRef.current;
    const task = snapshot?.tasks.find((item) => item.id === taskId);
    if (!snapshot || !task || subtaskAiBusyId) return;
    setSubtaskAiBusyId(taskId);
    try {
      const result = await callAiAssistant({
        mode: "suggest_subtasks",
        model: readLocalAiProviderConfig().model,
        reasoningMode: settings?.reasoningMode || "instant",
        message: lang === "zh" ? "请将当前任务拆解为 3–8 个可执行子任务，只返回子任务拆解结果。" : "Break down the focused task into 3–8 actionable subtasks and return only the breakdown.",
        context: {
          language: lang,
          focusTask: {
            id: task.id,
            title: task.title,
            notes: task.notes,
            subtasks: (task.subtasks || []).map((subtask) => subtask.title),
          },
        },
      });
      if (!isAiActive()) return;
      if (!result.ok) throw new Error(result.error.message);
      const { appendAiSubtasks, getAiSubtaskSuggestions } = await import("./utils/aiSubtasks");
      const suggestions = getAiSubtaskSuggestions(result.actions, taskId);
      if (!suggestions.length) throw new Error(lang === "zh" ? "AI 没有返回当前任务的有效子任务，请重试" : "AI returned no valid subtasks for this task. Please try again.");
      const latestData = dataRef.current;
      const latestTask = latestData?.tasks.find((item) => item.id === taskId);
      if (!latestData || !latestTask) throw new Error(lang === "zh" ? "任务已不存在，未添加子任务" : "This task no longer exists; no subtasks were added.");
      const now = workspaceNow().toISOString();
      const subtasks = appendAiSubtasks(latestTask.subtasks, suggestions, () => uid("subtask"), now);
      const addedCount = subtasks.length - (latestTask.subtasks || []).length;
      if (!addedCount) {
        showToast(lang === "zh" ? "没有新的子任务可添加" : "No new subtasks to add");
        return;
      }
      const existingIds = new Set((latestTask.subtasks || []).map((subtask) => subtask.id));
      const addedIds = subtasks.filter((subtask) => !existingIds.has(subtask.id)).map((subtask) => subtask.id);
      setSubtaskAiRevealIds(addedIds);
      if (subtaskAiRevealTimeoutRef.current !== null) window.clearTimeout(subtaskAiRevealTimeoutRef.current);
      subtaskAiRevealTimeoutRef.current = window.setTimeout(() => {
        setSubtaskAiRevealIds([]);
        subtaskAiRevealTimeoutRef.current = null;
      }, 1500);
      updateTask(taskId, { subtasks });
      showToast(lang === "zh" ? `AI 已添加 ${addedCount} 个子任务` : `AI added ${addedCount} subtasks`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : (lang === "zh" ? "AI 拆解失败，请重试" : "AI breakdown failed. Please retry."));
    } finally {
      setSubtaskAiBusyId("");
    }
  }

  function handleUnscheduledAction(item: UnscheduledTask, action: NonNullable<UnscheduledTask["actions"]>[number]) {
    if (action === "shorten") {
      const task = tasks.find((candidate) => candidate.id === item.taskId);
      if (task) openTaskEdit(task);
      return;
    }
    setAiPlanMenuOpen(false);
    void planMyDay({ scope: action === "split" ? "week" : "3day" });
  }

  /**
   * Cancel all auto-schedule previews. Does NOT touch real data.
   */
  function cancelAutoSchedule() {
    const current = dataRef.current;
    if (current && schedulePreviews.length > 0) void saveData({ ...current, aiProfile: profileWithFeedback(current, "scheduleRejects", schedulePreviews.length) });
    setSchedulePreviews([]);
    setScheduleUnscheduled([]);
    setAutoScheduleState("idle");
    dismissToast();
  }

  /**
   * Cancel a single preview by id. Does NOT touch real data.
   * If the cancelled preview is the last one, return to idle.
   */
  function cancelOnePreview(previewId: string) {
    const currentData = dataRef.current;
    if (currentData) void saveData({ ...currentData, aiProfile: profileWithFeedback(currentData, "scheduleRejects") });
    setSchedulePreviews((current) => {
      const next = current.filter((p) => p.id !== previewId);
      if (next.length === 0) setAutoScheduleState("idle");
      return next;
    });
  }

  /**
   * Pure helper used by both per-preview accept and accept-all. Builds a
   * fully-formed real Task instance — the SAME shape that manual drag-to-timeline
   * produces (it is a NEW task with the source as parentTaskId, NOT a mutation
   * of the source task).
   *
   * Returns: the new task, ready to be appended to data.tasks.
   */
  function buildCommittedTask(p: SchedulePreview, source: Task | undefined, nowIso: string): Task {
    return {
      id: p.clonedTaskId,
      title: source?.title || p.title,
      dueDate: source?.dueDate || p.scheduledDate,
      category: source?.category || "personal",
      priority: p.priority,
      importance: p.priority,
      urgency: p.priority,
      notes: source?.notes || "",
      goalId: source?.goalId || "",
      completed: false,
      projectId: source?.projectId || p.projectId,
      parentTaskId: p.sourceTaskId,
      estimatedHours: p.durationMinutes / 60,
      scheduledDate: p.scheduledDate,
      scheduledStart: p.scheduledStart,
      scheduledEnd: p.scheduledEnd,
      plannedForDate: p.scheduledDate,
      executionLane: undefined,
      order: Date.now(),
      subtasks: source?.subtasks || [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  /**
   * Accept a single preview. Identical to manual-drag behavior:
   * 1. Build a real Task instance (clone of source) with same id as preview
   *    `clonedTaskId`.
   * 2. Append to `tasks`.
   * 3. Remove the source task from 任务 (clear plannedForDate).
   * 4. Remove this preview from previews.
   * 5. Show 5-second undo toast.
   */
  function acceptOnePreview(previewId: string) {
    if (!data) return;
    const preview = schedulePreviews.find((p) => p.id === previewId);
    if (!preview) return;
    const source = data.tasks.find((t) => t.id === preview.sourceTaskId);
    const now = workspaceNow().toISOString();

    // If the clonedTaskId already exists (very rare), don't duplicate
    if (data.tasks.some((t) => t.id === preview.clonedTaskId)) {
      setSchedulePreviews((current) => current.filter((p) => p.id !== previewId));
      showToast(t(lang, "toast.adoptedOne"));
      return;
    }

    const newTask = buildCommittedTask(preview, source, now);
    const tasksAfter = data.tasks.map((t) => {
      if (t.id === preview.sourceTaskId && t.plannedForDate) {
        return { ...t, plannedForDate: undefined, executionLane: undefined, updatedAt: now };
      }
      return t;
    });
    tasksAfter.push(newTask);

    void saveTaskOperation({ ...data, tasks: tasksAfter, aiProfile: profileWithFeedback(data, "scheduleAccepts") }, "schedule", {source:"ai",
      title: newTask.title,
      toast: t(lang, "toast.adoptedOne"),
    });
    setSchedulePreviews((current) => {
      const next = current.filter((p) => p.id !== previewId);
      if (next.length === 0) setAutoScheduleState("idle");
      return next;
    });
    requestTimelineFocus({
      date: preview.scheduledDate,
      startTime: preview.scheduledStart,
      taskId: preview.clonedTaskId,
      source: "autoschedule",
    });
  }

  /**
   * Accept ALL previews. Same per-preview logic but batched:
   * 1. Build all N real task instances in one pass.
   * 2. Append to `tasks` atomically.
   * 3. Remove all source tasks from 任务.
   * 4. Clear all previews.
   * 5. Show 5-second undo toast.
   */
  function acceptAllPreviews() {
    if (!data || autoScheduleState === "committing") return;
    const active = schedulePreviews;
    if (active.length === 0) return;
    setAutoScheduleState("committing");

    const now = workspaceNow().toISOString();
    const existingIds = new Set(data.tasks.map((t) => t.id));
    const toAdd: Task[] = [];
    const sourceIdsToClear: string[] = [];
    for (const p of active) {
      if (existingIds.has(p.clonedTaskId)) continue;
      const source = data.tasks.find((t) => t.id === p.sourceTaskId);
      toAdd.push(buildCommittedTask(p, source, now));
      sourceIdsToClear.push(p.sourceTaskId);
    }

    const tasksAfter = data.tasks.map((t) => {
      if (sourceIdsToClear.includes(t.id) && t.plannedForDate) {
        return { ...t, plannedForDate: undefined, executionLane: undefined, updatedAt: now };
      }
      return t;
    });
    tasksAfter.push(...toAdd);

    // DEV invariant check
    if (import.meta.env.DEV) {
      const expectedAdd = toAdd.length;
      const actualAdd = tasksAfter.length - data.tasks.length;
      // eslint-disable-next-line no-console
      console.assert(expectedAdd === actualAdd, `[autoSchedule] commit invariant violated: expected +${expectedAdd}, got +${actualAdd}`);
      // eslint-disable-next-line no-console
      console.log("[autoSchedule] commit-all", {
        committedCount: toAdd.length,
        tasksBefore: data.tasks.length,
        tasksAfter: tasksAfter.length,
        committedIds: toAdd.map((t) => t.id),
        clearedSourceTaskIds: sourceIdsToClear,
      });
    }

    void saveTaskOperation({ ...data, tasks: tasksAfter, aiProfile: profileWithFeedback(data, "scheduleAccepts", toAdd.length) }, "schedule", {source:"ai",
      titles: toAdd.map(({ title }) => title),
      toast: t(lang, "toast.adoptedMany").replace("%COUNT%", String(toAdd.length)),
    });
    setSchedulePreviews([]);
    setAutoScheduleState("idle");
    if (toAdd[0]?.scheduledDate) {
      requestTimelineFocus({
        date: toAdd[0].scheduledDate,
        startTime: toAdd[0].scheduledStart,
        taskId: toAdd[0].id,
        source: "autoschedule",
      });
    }
  }

  function previewConflict(preview: SchedulePreview) {
    const start = timeToMinutes(preview.scheduledStart);
    const end = timeToMinutes(preview.scheduledEnd);
    return scheduledTasks.some((task) => {
      if (task.fixedCourse) return false;
      const a = timeToMinutes(task.scheduledStart);
      const b = timeToMinutes(task.scheduledEnd);
      return start < b && end > a;
    });
  }

  function shiftTimeline(direction: -1 | 1) {
    const shift = (date: string) => timelineView === "month" ? addMonths(date, direction)
      : addDays(date, direction * timelineColumnCount);
    void runMotionTransition(() => flushSync(() => setSelectedDate(shift)), {
      direction: direction < 0 ? "backward" : "forward", scope: "timeline", updates: "all",
      inPlace: isOverlayPanelOpen,
      beforeCapture: isOverlayPanelOpen ? undefined : () => viewMotion?.captureTimelineView(timelineView, timelineView, shift(selectedDate)),
    });
  }

  function selectShelfView(id: string) {
    setShelfViewId(id);
    setShelfMenuOpen(false);
    shelfTitleRef.current?.focus({ preventScroll: true });
  }

  function openTreeView() {
    if (!treeView) return;
    preloadPlanningView();
    selectShelfView(treeView.id);
    setCandidatePanelCollapsed(false);
    setFullscreen(false);
    if (mobileExecution) setCandidateDrawerOpen(true);
    else setCompactExecuteView("tasks");
  }

  function showTimelineWorkspace() {
    setCompactExecuteView("schedule");
    if (mobileExecution && candidateDrawerOpen) closeCandidateDrawer();
    window.requestAnimationFrame(() => {
      const timeline = document.getElementById("df-execute-timeline");
      if (!timeline) return;
      if (!timeline.hasAttribute("tabindex")) timeline.setAttribute("tabindex", "-1");
      timeline.focus({ preventScroll: true });
    });
  }

  function openMetrics() {
    rememberLayerTrigger("utility");
    showWorkspacePanel({ kind: "metrics", owner: extensionSnapshot.views.find((view) => view.nativeMode === "metrics")?.owner }, true);
  }

  function openProjectMetrics(projectId: string) {
    const metricsView = extensionSnapshot.views.find((view) => view.nativeMode === "metrics");
    if (!metricsView || !dataRef.current?.projects.some((project) => project.id === projectId)) return;
    const workspaceKey = loadedWorkspaceKeyRef.current;
    const open = () => {
      if (workspaceKey !== loadedWorkspaceKeyRef.current || !dataRef.current?.projects.some((project) => project.id === projectId)) return;
      rememberLayerTrigger("utility");
      showWorkspacePanel({ kind: "metrics", owner: metricsView.owner, id: projectId });
    };
    if (drawerOpen) dismissTaskDrawer(open);
    else open();
  }

  function currentTimelineViewportFocus() {
    const scrollElement = timelineRef.current;
    if (!scrollElement || timelineView === "month") return { date: timelineWindowAnchorDate, startTime: "09:00" };
    const dayHeight = (24 * 60 / SLOT_MINUTES) * timelineSlotHeight;
    const centerY = scrollElement.scrollTop + scrollElement.clientHeight / 2;
    const minutesIntoBand = ((centerY % dayHeight) + dayHeight) % dayHeight / timelineSlotHeight * SLOT_MINUTES;
    const exactMinutes = dayStartHour * 60 + minutesIntoBand;
    const minutes = Math.floor(exactMinutes);
    const viewportY = scrollElement.getBoundingClientRect().top + scrollElement.clientHeight / 2
      - (exactMinutes - minutes) / SLOT_MINUTES * timelineSlotHeight;
    let date = continuousTimelineEnabled
      ? getContinuousTimelineDateForOffset(continuousTimelineStartDate, Math.floor(centerY / dayHeight), timelineColumnCount)
      : timelineWindowAnchorDate;
    // The first column locates the week, not the day the user was editing.
    if (timelineView === "weekly") {
      const week = getVisibleDays("weekly", selectedDate);
      date = continuousTimelineEnabled ? addDays(date, Math.max(0, week.indexOf(selectedDate))) : selectedDate;
    }
    if (continuousTimelineEnabled && timelineColumnCount === 1 && exactMinutes >= 24 * 60) date = addDays(date, 1);
    return { date, startTime: minutesToTime(minutes), viewportY };
  }

  function goToNow() {
    const now = workspaceNow();
    const nowDate = todayIso();
    const nowTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    nowReturnOriginRef.current = timelineView === "month" ? null : currentTimelineViewportFocus();
    nowReturnNavigationRef.current = true;
    continuousPrependLockRef.current = false;
    continuousScrollRestoreRef.current = null;
    if (nowReturnSettleTimerRef.current !== null) window.clearTimeout(nowReturnSettleTimerRef.current);
    nowReturnScrollEndCleanupRef.current?.();
    nowReturnScrollEndCleanupRef.current = null;
    setSelectedDate(nowDate);
    setVisibleTimelineDate(nowDate);
    setCompactExecuteView("schedule");
    setMobileDatePickerOpen(false);
    setTimelineView("daily");
    setPendingTimelineFocus({ date: nowDate, startTime: nowTime, source: "now", behavior: "smooth" });
    if (nowLineReturnPulseTimerRef.current !== null) window.clearTimeout(nowLineReturnPulseTimerRef.current);
    setNowLineReturnPulse(true);
    nowLineReturnPulseTimerRef.current = window.setTimeout(() => {
      setNowLineReturnPulse(false);
      nowLineReturnPulseTimerRef.current = null;
    }, 1400);
  }

  function openSettingsHome(toggle = false) {
    rememberLayerTrigger("utility");
    setSettingsSectionTarget(undefined);
    showWorkspacePanel({ kind: "settings" }, toggle);
  }

  function openSettingsSection(section: SettingsTargetInput, toggle = false) {
    if (productDemo) return;
    rememberLayerTrigger("utility");
    const target = normalizeSettingsTarget(section);
    setSettingsSectionTarget(target);
    const owner = extensionSnapshot.settingsPages.find((page) => page.id === target.pluginPage)?.owner;
    showWorkspacePanel({ kind: "settings", owner }, toggle);
  }

  function openPluginSettings(owner: string) {
    openSettingsSection({ category: "plugins", pluginOwner: owner });
  }

  function closeUtilityPanel(afterClose?: () => void) {
    const trigger = layerTriggerRef.current.get("utility");
    layerTriggerRef.current.delete("utility");
    setWorkspacePanel(null);
    afterClose?.();
    window.requestAnimationFrame(() => {
      if (!workspacePanelRef.current && trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }

  function toggleTimerShortcut() {
    if (widgetTimerRuntime.mode === "pomodoro") {
      handleWidgetAction({ type: "toggleWidgetTimer" });
      return;
    }
    if (timerTaskId) {
      if (timerRunning) pauseTimer();
      else resumeTimer();
      return;
    }
    if (headerTask) {
      startTimer(headerTask.id);
      return;
    }
    showToast(lang === "zh" ? "没有可计时的任务" : "No task is ready to track");
  }

  function chooseCommand(result: CommandSearchResult) {
    setCommandOpen(false);
    setCommandQuery("");
    if (drawerOpen) {
      if (!editingId || addType !== "task") {
        showToast(lang === "zh" ? "请先保存或关闭当前编辑器。" : "Save or close the current editor first.");
        return;
      }
      saveDrawerTaskChanges(editingId);
      dismissTaskDrawer(() => window.setTimeout(() => openCommandResult(result), 0));
      return;
    }
    openCommandResult(result);
  }

  function openCommandResult(result: CommandSearchResult) {
    if (result.focusTarget) {
      showTimelineWorkspace();
      setSelectedDate(result.focusTarget.date);
      setTimelineView("daily");
      requestTimelineFocus({
        date: result.focusTarget.date,
        startTime: result.focusTarget.time,
        ...(result.kind === "course" ? {} : { taskId: result.focusTarget.recordId || result.focusTarget.taskId }),
        source: "schedule",
      });
      return;
    }
    if (result.kind === "action") {
      if (result.settingsTarget) openSettingsSection(result.settingsTarget);
      else if (result.id === "action:new-task") openAdd("task");
      else if (result.id === "action:quick-add") {
        setCandidatePanelCollapsed(false);
        setFullscreen(false);
        if (compactLayout) openAdd("task");
        else window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".df-quick-add input")?.focus());
      }
      else if (result.id === "action:auto-plan") { if (aiEnabled) void planMyDay(); }
      else if (result.id === "action:toggle-ai") { if (aiEnabled) setAiOpen((open) => !open); }
      else if (result.id === "action:history") openTaskHistory();
      else if (result.id === "action:today") goToNow();
      else if (result.id === "action:customize-toolbar" && !compactLayout) setToolbarEditing("toolbar");
      return;
    }
    if (result.kind === "setting") {
      openSettingsSection(result.settingsTarget || "general");
      return;
    }
    const id = result.id.slice(result.kind.length + 1);
    if (result.kind === "task") {
      const task = tasks.find((item) => item.id === id);
      if (task) openTaskEdit(task);
      return;
    }
    if (result.kind === "project") {
      const project = projects.find((item) => item.id === id);
      if (project) openProjectEdit(project);
      return;
    }
    if (result.kind === "habit") {
      const habit = (dataRef.current?.habits || []).find((item) => item.id === id);
      if (habit?.archived) {
        openHabitDetail(id);
        return;
      }
      const scheduled = (dataRef.current?.habitDailyStates || []).find((item) => item.habitId === id && item.date === today && item.timelineRecordId);
      if (scheduled?.timelineRecordId) {
        focusHabitSchedule(scheduled.timelineRecordId);
        return;
      }
      const now = workspaceNow();
      const rounded = Math.floor((now.getHours() * 60 + now.getMinutes()) / SLOT_MINUTES) * SLOT_MINUTES;
      scheduleHabitAt(id, today, minutesToTime(rounded));
      return;
    }
    if (result.kind === "book") {
      const readingView = extensionSnapshot.views.find((v) => v.owner === "official:reading");
      if (readingView) {
        selectShelfView(readingView.id);
        setCandidatePanelCollapsed(false);
        setFullscreen(false);
        if (mobileExecution) setCandidateDrawerOpen(true);
        else setCompactExecuteView("tasks");
      }
      return;
    }
  }

  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [voiceHudSession, setVoiceHudSession] = useState<{ id: number; pressedAt: number; released: boolean; retriggerSeq?: number; retriggerAt?: number; retriggerReleased?: boolean } | null>(null);
  const voiceHudSessionRef = useRef<{ id: number; pressedAt: number; released: boolean; retriggerSeq?: number; retriggerAt?: number; retriggerReleased?: boolean } | null>(null);
  voiceHudSessionRef.current = voiceHudSession;
  const electronVoiceHudActiveRef = useRef(false);
  const voiceShortcutGuardUntilRef = useRef(0);
  const guardVoice = (t = Date.now()) => { voiceShortcutGuardUntilRef.current = t + 450; };
  const [electronVoiceRegistered, setElectronVoiceRegistered] = useState(true);
  const [coursePopover, setCoursePopover] = useState<{ background: TimelineBackgroundSlice; anchor: { x: number; y: number }; mode: "actions" | "reschedule" } | null>(null);
  const voiceContextLabel = `${shelfTreeOpen ? (lang === "zh" ? "规划页" : "Planning") : (lang === "zh" ? "执行页" : "Execute")} · ${selectedDate}`;
  const voiceHostRef = useRef<import("./voiceHudBridge").VoiceHudHost | null>(null);
  voiceHostRef.current = {
    lang,
    isCloud: () => authStateRef.current?.mode === "cloud" && Boolean(authStateRef.current?.user),
    getData: () => dataRef.current,
    getSettings: () => settingsRef.current,
    getUiState: () => ({ treeView: Boolean(shelfTreeOpen), timelineView, selectedDate, focusedId: kbdSelectionRef.current?.taskId || (editingId && addType === "task" ? editingId : ""), timerTaskId, timerRunning, timerElapsed }),
    localOps: {
      openPlanning: openTreeView, openExecute: showTimelineWorkspace, setTimelineView, setSelectedDate, goToNow, saveSettings, saveData,
      normalizeDuration: normalizeTaskDuration, normalizeStart: normalizeTaskStartTime, createScheduledRecord,
      openSettings: (category, anchor) => openSettingsSection({ category: category as import("./settingsNavigation").SettingsCategory, ...(anchor ? { anchor } : {}) }),
      openPanel: (p) => p === "ai" ? aiEnabled && setAiOpen(true) : p === "history" ? openTaskHistory() : p === "shortcuts" ? setShortcutsModalOpen(true) : setCommandOpen(true),
      pauseTimer: () => handleWidgetAction({ type: "timerPause" }),
      startTimer: (taskId) => handleWidgetAction({ type: "timerStart", taskId }),
      autoPlanToday: () => void planMyDay(),
      saveTaskOp: (next, kind) => saveTaskOperation(next, kind, { source: "ai" }),
      makeTask: (title, dueDate, extra) => {
        const f = defaultForm("task");
        return makeSmartTask({ ...f, title, dueDate, projectId: extra?.projectId || f.projectId, estimatedHours: extra?.durationMinutes ? extra.durationMinutes / 60 : f.estimatedHours });
      },
      focusTimeline: (date, startTime, taskId, flight, options) => {
        const placement = options?.placement;
        if (placement === "candidate") {
          setCandidatePanelCollapsed(false);
          setFullscreen(false);
          setCompactExecuteView("tasks");
        } else {
          setCompactExecuteView("schedule");
          if (timelineView === "month") setTimelineView("daily");
          setSelectedDate(date);
          setVisibleTimelineDate(date);
        }
        if (drawerOpen) void closeTaskDrawer({ autoSave: true });
        requestTimelineFocus({
          date,
          startTime,
          taskId,
          recordId: options?.recordId,
          placement,
          source: "schedule",
          behavior: flight ? "instant" : "smooth",
          highlight: true,
          ...(flight ? { flight } : {}),
        });
      },
      todayIso: () => selectedDate || todayIso(),
      nowIso: () => workspaceNow().toISOString(),
    },
    flushPendingSync: () => flushPendingSave({ urgent: true }),
    refreshRemote: async () => { await flushPendingSave({ urgent: true }).catch(() => {}); queuedRemoteRefreshRef.current = true; await refreshQueuedRemote(); },
    applyClientActions: applyAgentClientActions,
    openAiPanel: (conversationId) => { setAiOpen(true); if (conversationId) selectAiConversation(conversationId); },
    saveData,
    syncConversationIfActive: (conversationId, messages) => {
      if ((activeAiConversationId || dataRef.current?.activeAiConversationId) === conversationId) setAiMessages(chatToSessionMessages(messages));
    },
    sendFallbackText: async (text) => { await sendAi(text, "manual"); },
  };
  useEffect(() => {
    const api = window.desktopApi?.voiceHud;
    if (productDemo || !api) return;
    let dispose = () => {};
    let active = true;
    void api.getConfig().then((cfg) => active && setElectronVoiceRegistered(Boolean(cfg?.registered))).catch(() => {});
    const offState = api.onState?.((s) => { if (active) { electronVoiceHudActiveRef.current = Boolean(s?.active); guardVoice(); } });
    void import("./voiceHudBridge").then(({ attachElectronVoiceHud }) => { if (active) dispose = attachElectronVoiceHud(() => voiceHostRef.current); });
    return () => { active = false; offState?.(); dispose(); };
  }, [productDemo]);
  useEffect(() => {
    if (productDemo || !window.desktopApi?.voiceHud?.syncTheme) return;
    void import("./voiceHudBridge").then(({ syncElectronVoiceHudTheme }) => syncElectronVoiceHudTheme({ dark: effectiveTheme === "dark", lang, contextLabel: voiceContextLabel, safetyLevel: settings?.aiSafetyLevel || "approve" }));
  }, [productDemo, effectiveTheme, lang, settings?.accentColor, settings?.workspaceCornerRadius, settings?.theme, settings?.baseMode, settings?.executeAccentColor, settings?.planningAccentColor, settings?.aiSafetyLevel, voiceContextLabel]);
  useEffect(() => {
    if (productDemo || (window.desktopApi?.voiceHud && electronVoiceRegistered) || settings?.voiceHudEnabled === false) return;
    let dispose = () => {};
    let active = true;
    void import("./voiceHudBridge").then(({ attachWebVoiceShortcut }) => {
      if (!active) return;
      dispose = attachWebVoiceShortcut(
        settings?.voiceHudShortcut || "Alt+N",
        () => Boolean(voiceHudSessionRef.current),
        (now) => {
          guardVoice(now);
          setVoiceHudSession((prev) => prev
            ? { ...prev, retriggerSeq: (prev.retriggerSeq || 0) + 1, retriggerAt: now, retriggerReleased: false }
            : { id: now, pressedAt: now, released: false });
        },
        () => {
          guardVoice();
          setVoiceHudSession((prev) => !prev ? prev
            : (prev.retriggerSeq ? { ...prev, retriggerReleased: true } : (!prev.released ? { ...prev, released: true } : prev)));
        },
      );
    });
    return () => { active = false; dispose(); };
  }, [productDemo, settings?.voiceHudEnabled, settings?.voiceHudShortcut, electronVoiceRegistered]);
  const [activeChord, setActiveChord] = useState<"G" | null>(null);
  const activeChordRef = useRef<"G" | null>(null);
  const chordTimerRef = useRef<number | null>(null);
  const [kbdSelection, setKbdSelection] = useState<import("./utils/keyboardWorkspace").KbdSelectionInfo | null>(null);
  const kbdSelectionRef = useRef<import("./utils/keyboardWorkspace").KbdSelectionInfo | null>(null);
  activeChordRef.current = activeChord;
  kbdSelectionRef.current = kbdSelection;
  const clearChord = () => {
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    activeChordRef.current = null;
    setActiveChord(null);
  };
  const syncKbdSelection = (target: import("./utils/keyboardWorkspace").KbdTaskTarget | null) => {
    if (!target || !dataRef.current) {
      kbdSelectionRef.current = null;
      setKbdSelection(null);
      return;
    }
    const resolved = target.scope === "timeline"
      ? resolveOwningTask(tasks.find((item) => item.id === target.taskId) || { id: resolveTimelineRecordId(target.taskId) } as Task) || tasks.find((item) => item.timelineRecords?.some((r) => r.id === resolveTimelineRecordId(target.taskId)))
      : tasks.find((item) => item.id === target.taskId);
    if (!resolved) {
      kbdSelectionRef.current = null;
      setKbdSelection(null);
      return;
    }
    const next = {
      scope: target.scope,
      taskId: target.taskId,
      title: resolved.title,
      scheduled: target.scope === "timeline" || hasActiveTaskSchedule(resolved),
    };
    kbdSelectionRef.current = next;
    setKbdSelection(next);
  };
  // Load the keyboard registry, workspace helpers, and habit recorder once alongside workspace initialization.
  const shortcutsModRef = useRef<typeof import("./utils/shortcuts") | null>(null);
  const kbdNavModRef = useRef<typeof import("./utils/keyboardWorkspace") | null>(null);
  const shortcutUsedRecorder = useRef<((id: string) => void) | null>(null);
  useEffect(() => {
    void import("./utils/shortcuts").then((module) => { shortcutsModRef.current = module; }).catch(console.error);
    void import("./utils/keyboardWorkspace").then((module) => { kbdNavModRef.current = module; }).catch(console.error);
    void import("./utils/shortcutHabits").then((module) => { shortcutUsedRecorder.current = module.recordShortcutKeyUsed; }).catch(console.error);
  }, []);
  useEffect(() => {
    const onAltSelect = (event: Event) => {
      const detail = (event as CustomEvent<{ scope: "candidate" | "timeline"; element: HTMLElement }>).detail;
      const target = kbdNavModRef.current?.resolveFocusedTaskTarget(detail?.element ?? null);
      if (target) syncKbdSelection(target);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (document.documentElement?.dataset?.inputModality !== "keyboard") return;
      const target = kbdNavModRef.current?.resolveFocusedTaskTarget(event.target as Element | null);
      if (target) syncKbdSelection(target);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".ui-kbd-action-bar, .ui-context-root")) return;
      if (kbdSelectionRef.current) syncKbdSelection(null);
    };
    window.addEventListener("navopath:kbd-select", onAltSelect);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("navopath:kbd-select", onAltSelect);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      if (chordTimerRef.current !== null) window.clearTimeout(chordTimerRef.current);
    };
  }, [tasks]);
  useEffect(() => {
    const resolveTaskActionTarget = () => {
      const nav = kbdNavModRef.current;
      const fromFocus = nav?.resolveFocusedTaskTarget(document.activeElement);
      if (fromFocus) return fromFocus;
      const sel = kbdSelectionRef.current;
      if (sel && nav) {
        const items = nav.listVisiblePaneItems(sel.scope);
        const match = items.find((item) => item.taskId === sel.taskId);
        if (match) return match;
      }
      return null;
    };
    const resolveOwnerForTarget = (target: import("./utils/keyboardWorkspace").KbdTaskTarget | null) => {
      if (!target || !dataRef.current) return null;
      if (target.scope === "timeline") {
        const recordId = resolveTimelineRecordId(target.taskId);
        const byRecord = dataRef.current.tasks.find((item) => item.timelineRecords?.some((r) => r.id === recordId));
        if (byRecord) return { owner: byRecord, recordId, taskId: target.taskId };
        const direct = dataRef.current.tasks.find((item) => item.id === target.taskId || item.id === recordId);
        if (direct) return { owner: direct, recordId: direct.timelineRecords?.find((r) => r.executionStatus === "scheduled")?.id, taskId: target.taskId };
        return null;
      }
      const owner = dataRef.current.tasks.find((item) => item.id === target.taskId);
      return owner ? { owner, recordId: owner.timelineRecords?.find((r) => r.executionStatus === "scheduled")?.id, taskId: owner.id } : null;
    };
    const deleteFocusedTask = async (info: NonNullable<ReturnType<typeof resolveOwnerForTarget>>) => {
      const { owner, recordId, taskId } = info;
      if (parseRecurrenceOccurrenceId(taskId) || (recordId && hasRecurringRule(owner))) {
        deleteTaskById(taskId);
        syncKbdSelection(null);
        return;
      }
      const scheduled = hasActiveTaskSchedule(owner) || Boolean(recordId);
      if (scheduled && !(await dialog.confirm(
        lang === "zh" ? "删除此任务及其全部排程？可一步撤销。" : "Delete this task and all its schedules? You can undo this in one step.",
      ))) return;
      deleteTaskById(owner.id);
      syncKbdSelection(null);
    };
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.isComposing || (event.target as Element)?.closest?.(".ui-context-root")) return;
      if (voiceHudSessionRef.current || electronVoiceHudActiveRef.current) {
        if (!shortcutsModRef.current?.isTypingContext(event.target) && shortcutsModRef.current?.isVoiceTriggerKey(event, settingsRef.current?.voiceHudShortcut)) event.preventDefault();
        return;
      }
      const mod = shortcutsModRef.current;
      const nav = kbdNavModRef.current;
      if (!mod) return;
      if (Date.now() < voiceShortcutGuardUntilRef.current && settingsRef.current?.voiceHudEnabled !== false && mod.isVoiceTriggerKey(event, settingsRef.current?.voiceHudShortcut)) {
        event.preventDefault();
        return;
      }

      // 1. Keyboard Timeline Placement Mode ("键盘拖到时间轴") takes highest priority when active.
      if (mobilePlacementRef.current && !mod.isTypingContext(event.target)) {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const step = (event.shiftKey ? 60 : SLOT_MINUTES) * (event.key === "ArrowUp" ? -1 : 1);
          nudgeMobilePlacement({ deltaMinutes: step });
          shortcutUsedRecorder.current?.(event.shiftKey ? "placement-hour" : "placement-time");
          return;
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          nudgeMobilePlacement({ deltaDays: event.key === "ArrowLeft" ? -1 : 1 });
          shortcutUsedRecorder.current?.("placement-day");
          return;
        }
        const placementKey = mod.normalizeShortcutKey(event);
        if (placementKey === "[" || placementKey === "]") {
          event.preventDefault();
          nudgeMobilePlacement({ deltaDuration: placementKey === "[" ? -SLOT_MINUTES : SLOT_MINUTES });
          shortcutUsedRecorder.current?.("placement-duration");
          return;
        }
        if (!event.ctrlKey && !event.metaKey && !event.altKey && placementKey.toLowerCase() === "t") {
          event.preventDefault();
          nudgeMobilePlacement({ jumpToday: true });
          shortcutUsedRecorder.current?.("placement-today");
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          confirmMobilePlacement();
          shortcutUsedRecorder.current?.("placement-confirm");
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          cancelMobilePlacement(true);
          shortcutUsedRecorder.current?.("placement-cancel");
          return;
        }
        return;
      }

      const modalOpen = Boolean(dialog.host || unfinishedNotification || notificationCenterOpen || commandOpen || quickAddOpen || allDayQuickAdd || monthQuickAdd || scheduleTemplateOpen || document.querySelector('[aria-modal="true"]'));

      // 2. Linear-style G then <key> two-key chord handling.
      if (activeChordRef.current === "G") {
        if (event.key === "Escape") {
          event.preventDefault();
          clearChord();
          return;
        }
        if (event.key === "Shift" || event.key === "Control" || event.key === "Meta" || event.key === "Alt") return;
        const chord = mod.matchChordShortcut("G", event);
        clearChord();
        if (chord) {
          event.preventDefault();
          shortcutUsedRecorder.current?.(chord.id);
          switch (chord.id) {
            case "chord-today": goToNow(); break;
            case "chord-tasks":
              setCandidatePanelCollapsed(false);
              setFullscreen(false);
              if (mobileExecution) setCandidateDrawerOpen(true);
              else setCompactExecuteView("tasks");
              window.requestAnimationFrame(() => syncKbdSelection(nav?.switchPaneFocus(null, "candidate") ?? null));
              break;
            case "chord-timeline":
              showTimelineWorkspace();
              window.requestAnimationFrame(() => syncKbdSelection(nav?.switchPaneFocus(null, "timeline") ?? null));
              break;
            case "chord-day": changeTimelineView("daily"); break;
            case "chord-three-day": changeTimelineView("3day"); break;
            case "chord-week": changeTimelineView("weekly"); break;
            case "chord-month": changeTimelineView("month"); break;
            case "chord-ai": if (aiEnabled) setAiOpen(true); break;
            case "chord-history": openTaskHistory(); break;
            case "chord-notifications": setWorkspacePanelOpen("notifications", true); break;
            case "chord-settings": openSettingsHome(false); break;
            case "chord-plugins": openSettingsSection({ category: "plugins", anchor: "plugin-market" }); break;
          }
          return;
        }
      }

      // 3. Contextual non-typing navigation & Delete/Escape keys.
      if (!mod.isTypingContext(event.target) && !modalOpen && !drawerOpen && !aiOpen && !utilityPanel && !habitPanel) {
        const navKey = mod.normalizeShortcutKey(event);
        if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && navKey.toLowerCase() === "g" && !event.repeat) {
          event.preventDefault();
          clearChord();
          activeChordRef.current = "G";
          setActiveChord("G");
          chordTimerRef.current = window.setTimeout(clearChord, 1200);
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const current = resolveTaskActionTarget();
          const next = nav?.stepPaneFocus(current, event.key === "ArrowDown" ? 1 : -1) ?? null;
          if (next) {
            syncKbdSelection(next);
            shortcutUsedRecorder.current?.(event.key === "ArrowDown" ? "nav-next" : "nav-prev");
          }
          return;
        }
        if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const goRight = event.key === "ArrowRight";
          const targetScope: "candidate" | "timeline" = isRightTaskPane ? (goRight ? "candidate" : "timeline") : (goRight ? "timeline" : "candidate");
          const current = resolveTaskActionTarget();
          const next = nav?.switchPaneFocus(current, targetScope) ?? null;
          if (next) {
            event.preventDefault();
            syncKbdSelection(next);
            shortcutUsedRecorder.current?.("nav-switch-pane");
            return;
          }
        }
        if (event.key === "Escape") {
          if (kbdSelectionRef.current) {
            event.preventDefault();
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            syncKbdSelection(null);
            return;
          }
          if (fullscreen) {
            event.preventDefault();
            setFullscreen(false);
            return;
          }
        }
        if ((event.key === "Delete" || event.key === "Backspace") && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const focused = resolveOwnerForTarget(resolveTaskActionTarget());
          if (focused) {
            event.preventDefault();
            shortcutUsedRecorder.current?.("task-delete");
            void deleteFocusedTask(focused);
            return;
          }
        }
      }

      const shortcut = mod.matchShortcut(event);
      if (!shortcut) return;
      if (shortcut.id === "help" && !dialog.host && !commandOpen && !unfinishedNotification) {
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        setShortcutsModalOpen((open) => !open);
        return;
      }
      if (shortcut.id === "command-search" && (event.ctrlKey || event.metaKey) && !dialog.host && !unfinishedNotification) {
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        if (commandOpen) {
          document.querySelector<HTMLInputElement>(".df-toolbar-search-input, .df-command-palette input")?.focus();
        } else {
          setCommandOpen(true);
          setCommandQuery("");
        }
        return;
      }
      if (commandOpen && shortcut.id === "command-search") {
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        document.querySelector<HTMLInputElement>(".df-toolbar-search-input, .df-command-palette input")?.focus();
        return;
      }
      if (shortcut.id === "undo-task-operation" || shortcut.id === "redo-intent") {
        if (drawerOpen || quickAddOpen || allDayQuickAdd || monthQuickAdd || aiOpen || habitPanel || drag || dragCreate
          || dragOverlay || mobilePlacement || commandOpen || scheduleTemplateOpen || dialog.host || unfinishedNotification || notificationCenterOpen || document.querySelector('[aria-modal="true"]')
          || (utilityPanel && activeExtensionPanel?.nativeMode !== "activity-history")) return;
        if (!dataRef.current) return;
        if (shortcut.id === "redo-intent") {
          if (!shortcutUndoLockRef.current && intentRedo.current.length) {
            event.preventDefault();
            shortcutUsedRecorder.current?.(shortcut.id);
            redoIntent();
          }
          return;
        }
        if (taskUndoLoader.current() && !latestUndoableTaskOperation(taskOperationsRef.current, loadedWorkspaceKeyRef.current, workspaceNow().getTime())) return;
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        if (shortcutUndoLockRef.current) return;
        shortcutUndoLockRef.current = true;
        const run = async () => {
          if (!taskUndoLoader.current()) await pendingUndoRecordRef.current;
          const operation = latestUndoableTaskOperation(taskOperationsRef.current, loadedWorkspaceKeyRef.current, workspaceNow().getTime());
          if (operation && dataRef.current) await undoTaskOperation(operation, true);
        };
        void run().finally(() => { shortcutUndoLockRef.current = false; });
        return;
      }
      if (shortcut.id === "open-settings" && !dialog.host && !document.querySelector('[aria-modal="true"]')) {
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        openSettingsHome(true);
        return;
      }
      if (shortcut.id === "toggle-ai" && aiEnabled && !modalOpen && !drawerOpen && !utilityPanel && !habitPanel) {
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        setAiOpen((open) => !open);
        return;
      }
      if (modalOpen) return;
      if ((drawerOpen || aiOpen || utilityPanel || habitPanel) && shortcut.id !== "command-search" && shortcut.id !== "help") return;

      // Direct task shortcuts (require a focused/selected task, except S / Shift+S which can pick first unscheduled candidate).
      if (shortcut.scope === "task") {
        let target = resolveTaskActionTarget();
        if (!target && (shortcut.id === "task-schedule" || shortcut.id === "task-quick-schedule") && nav) {
          const candidates = nav.listVisiblePaneItems("candidate");
          target = candidates.find((item) => {
            const t = dataRef.current?.tasks.find((row) => row.id === item.taskId);
            return t && !t.completed && !hasActiveTaskSchedule(t);
          }) || candidates[0] || null;
        }
        const info = resolveOwnerForTarget(target);
        if (!info) return;
        const { owner, recordId, taskId } = info;
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        switch (shortcut.id) {
          case "task-complete":
            toggleTaskDone(taskId);
            break;
          case "task-schedule": {
            const activeRecord = recordId || owner.timelineRecords?.find((r) => r.executionStatus === "scheduled")?.id;
            startMobilePlacement(owner.id, undefined, true, activeRecord);
            break;
          }
          case "task-quick-schedule": {
            if (hasActiveTaskSchedule(owner)) {
              startMobilePlacement(owner.id, undefined, true, recordId);
            } else {
              void loadAutoSchedule().then((scheduler) => {
                const proposal = placementChoiceFromProposal(findCandidatePlacement(owner, today, undefined, scheduler));
                if (proposal) confirmPlacementChoice(proposal);
                else startMobilePlacement(owner.id, undefined, true);
              }).catch(() => startMobilePlacement(owner.id, undefined, true));
            }
            break;
          }
          case "task-unschedule":
            if (target?.scope === "timeline") returnTimelineTaskToCandidates(taskId);
            else if (hasActiveTaskSchedule(owner)) unscheduleTask(owner.id);
            syncKbdSelection(null);
            break;
          case "task-priority": {
            if (!nav) break;
            const next = nav.cyclePriority(owner.priority);
            updateTask(owner.id, { priority: next });
            const label = next === "high" ? (lang === "zh" ? "高" : "High") : next === "medium" ? (lang === "zh" ? "中" : "Medium") : next === "low" ? (lang === "zh" ? "低" : "Low") : (lang === "zh" ? "无" : "None");
            showToast(lang === "zh" ? `优先级：${label}` : `Priority: ${label}`);
            break;
          }
          case "task-duration-dec":
          case "task-duration-inc": {
            const delta = shortcut.id === "task-duration-inc" ? SLOT_MINUTES : -SLOT_MINUTES;
            const record = owner.timelineRecords?.find((r) => r.id === recordId);
            if (record?.scheduledStart) {
              const nextMinutes = Math.max(SLOT_MINUTES, Math.min(1440, timelineRecordDurationMinutes(record) + delta));
              moveTimelineRecord(record.id, record.scheduledStart, record.scheduledDate, nextMinutes);
            } else {
              const nextMinutes = Math.max(SLOT_MINUTES, Math.min(1440, Math.round((owner.estimatedHours || 0.5) * 60) + delta));
              updateTask(owner.id, { estimatedHours: nextMinutes / 60 });
              showToast(lang === "zh" ? `时长：${formatMinutes(nextMinutes)}` : `Duration: ${formatMinutes(nextMinutes)}`);
            }
            break;
          }
          case "task-intent-cycle": {
            if (!nav) break;
            const next = nav.cyclePlannedIntent(taskIntent(owner, today));
            moveIntent(owner.id, next);
            showToast(lang === "zh" ? `计划日期：${intentLabel(next, lang)}` : `Planned: ${intentLabel(next, lang)}`);
            break;
          }
          case "task-focus-timer":
            if (timerTaskId === owner.id && timerRunning) pauseTimer();
            else startTimer(owner.id, recordId);
            break;
          case "task-duplicate": {
            const snapshot = dataRef.current;
            if (!snapshot) break;
            void import("./utils/contextMenuBuilders").then((b) => {
              if (snapshot !== dataRef.current) return;
              const { next, titles } = b.prepareTaskChange(snapshot, new Set([owner.id]), {
                command: "copy",
                value: "",
                recordId,
                today,
                now: workspaceNow().toISOString(),
              });
              if (titles.length) void saveTaskOperation(next, b.operationKind("copy"), { titles, toast: lang === "zh" ? "已复制任务" : "Task duplicated" });
            });
            break;
          }
        }
        return;
      }

      if (shortcut.id === "open-context-menu") {
        const target = resolveTaskActionTarget();
        if (!target) return;
        event.preventDefault();
        shortcutUsedRecorder.current?.(shortcut.id);
        target.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true }));
        return;
      }

      event.preventDefault();
      shortcutUsedRecorder.current?.(shortcut.id);
      switch (shortcut.id) {
        case "command-search":
          setCommandOpen(true);
          setCommandQuery("");
          break;
        case "help":
          setShortcutsModalOpen((open) => !open);
          break;
        case "new-task":
          openAdd("task");
          break;
        case "quick-add":
          setCandidatePanelCollapsed(false);
          setFullscreen(false);
          if (compactLayout) openAdd("task");
          else window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".df-quick-add input")?.focus());
          break;
        case "toggle-sidebar":
          if (!compactLayout) {
            setCandidatePanelCollapsed((value) => !value);
            setFullscreen(false);
          }
          break;
        case "toggle-fullscreen":
          if (!compactLayout) setFullscreen((value) => !value);
          break;
        case "auto-plan":
          if (aiEnabled && autoScheduleState !== "generating" && autoScheduleState !== "committing") void planMyDay();
          break;
        case "today":
          goToNow();
          break;
        case "previous-date":
          shiftTimeline(-1);
          break;
        case "next-date":
          shiftTimeline(1);
          break;
        case "execute":
          showTimelineWorkspace();
          break;
        case "day-view":
          changeTimelineView("daily");
          break;
        case "three-day-view":
          changeTimelineView("3day");
          break;
        case "week-view":
          changeTimelineView("weekly");
          break;
        case "month-view":
          changeTimelineView("month");
          break;
        case "timer-toggle":
          toggleTimerShortcut();
          break;
      }
    };
    const handleAltKeyUp = (e: KeyboardEvent) => { if (/^Alt/.test(e.key) || /^Alt/.test(e.code)) guardVoice(); };
    document.addEventListener("keydown", handleShortcut);
    window.addEventListener("keyup", handleAltKeyUp, true);
    return () => {
      document.removeEventListener("keydown", handleShortcut);
      window.removeEventListener("keyup", handleAltKeyUp, true);
    };
  }, [drawerOpen, quickAddOpen, allDayQuickAdd, monthQuickAdd, aiOpen, utilityPanel, activeExtensionPanel, habitPanel, drag, dragCreate, dragOverlay, mobilePlacement, commandOpen, shortcutsModalOpen, scheduleTemplateOpen, dialog.host, unfinishedNotification, notificationCenterOpen, timelineView, selectedDate, timerTaskId, timerRunning, headerTask, lang, today, fullscreen, isRightTaskPane, aiEnabled, compactLayout, autoScheduleState, mobileExecution]);

  const hasOpenEditor = Boolean(drawerOpen || quickAddOpen || allDayQuickAdd || monthQuickAdd || aiOpen || workspacePanel
    || habitPanel || dialog.host || drag || dragCreate || dragOverlay || mobilePlacement || scheduleTemplateOpen);
  const parkedScrollRef = useRef<{ month?: { date: string; top: number }; shelf?: number } | null>(null);
  useLayoutEffect(() => {
    const saved = parkedScrollRef.current;
    if (!saved || workspaceSuspended) return;
    parkedScrollRef.current = null;
    if (saved.month?.date === selectedDate && monthScrollRef.current) monthScrollRef.current.scrollTop = saved.month.top;
    const shelf = candidatePanelRef.current?.querySelector<HTMLElement>(".df-candidate-list");
    if (saved.shelf !== undefined && shelf) shelf.scrollTop = saved.shelf;
  }, [selectedDate, workspaceSuspended]);
  useLayoutEffect(() => {
    const timelinePanel = document.getElementById("df-execute-timeline");
    const clear = () => {
      timelinePanel?.removeAttribute("data-overlay-exposed");
      timelinePanel?.style.removeProperty("--overlay-exposed-grid-width");
    };
    if (!timelinePanel || !isOverlayPanelOpen || overlayFillsWorkspace || timelineView === "month") {
      clear();
      return;
    }
    const updateExposedWidth = () => {
      const gridEl = getDropGridAndDays().gridEl;
      const overlayEl = document.querySelector<HTMLElement>(".df-workspace-overlay");
      const overlayCard = overlayEl?.querySelector<HTMLElement>(".df-workspace-overlay-card");
      if (!gridEl || !overlayEl || !overlayCard || overlayCard.offsetWidth <= 0) {
        clear();
        return;
      }
      const overlayLeft = overlayEl.getBoundingClientRect().right - overlayCard.offsetWidth;
      const exposed = Math.floor(overlayLeft - gridEl.getBoundingClientRect().left);
      if (exposed > 0 && exposed < gridEl.clientWidth - 4) {
        timelinePanel.setAttribute("data-overlay-exposed", "true");
        timelinePanel.style.setProperty("--overlay-exposed-grid-width", `${exposed}px`);
      } else {
        clear();
      }
    };
    updateExposedWidth();
    const frame = window.requestAnimationFrame(updateExposedWidth);
    const shell = document.querySelector<HTMLElement>(".df-execute:not(.df-template-shell)");
    const overlayCard = document.querySelector<HTMLElement>(".df-workspace-overlay-card");
    const gridEl = getDropGridAndDays().gridEl;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateExposedWidth);
    for (const target of [shell, candidatePanelRef.current, overlayCard, gridEl]) {
      if (target) observer?.observe(target);
    }
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === shell || event.target === timelinePanel) updateExposedWidth();
    };
    shell?.addEventListener("transitionend", onTransitionEnd);
    window.addEventListener("resize", updateExposedWidth);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      shell?.removeEventListener("transitionend", onTransitionEnd);
      window.removeEventListener("resize", updateExposedWidth);
    };
  }, [isOverlayPanelOpen, overlayFillsWorkspace, timelineView, compactLayout, candidatePanelCollapsed, overlaySidebarWidth, savedSidebarWidth]);
  useEffect(() => {
    if (!trayIdle || !workspaceLoaded || hasOpenEditor) {
      setWorkspaceParked(false);
      return;
    }
    let retry: number | undefined;
    const park = () => {
      if (pendingDataSaveRef.current || pendingSettingsSaveRef.current || dataSaveInFlightRef.current
        || settingsSaveInFlightRef.current || document.querySelector('[aria-modal="true"]')) {
        retry = window.setTimeout(park, 5_000);
        return;
      }
      parkedScrollRef.current = {
        month: monthScrollRef.current ? { date: selectedDate, top: monthScrollRef.current.scrollTop } : undefined,
        shelf: candidatePanelRef.current?.querySelector<HTMLElement>(".df-candidate-list")?.scrollTop,
      };
      setWorkspaceParked(true);
    };
    park();
    return () => { if (retry !== undefined) window.clearTimeout(retry); };
  }, [trayIdle, workspaceLoaded, hasOpenEditor, selectedDate]);

  const compactMenu = useCompactMenu(compactLayout);
  const menus = useWorkspaceMenus([lang,intent,filterId,today,groupByProject,showCompletedCandidates,showScheduledCandidates,shelfViewId,timelineView,compactExecuteView,drawerOpen,quickAddOpen,habitPanel,workspacePanel?.kind,selectedDate,!!dragCreate,!!allDayQuickAdd,!!monthQuickAdd,!!dialog.host,commandOpen,aiOpen,notificationCenterOpen].join("|"),Boolean(drag || dragCreate || resizePreview));
  const openTimelineCustomizeMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (productDemo) return;
    menus.open(event, (b) => b.buildTimelineCustomizeItems({ lang, layout, onUpdate: updateWorkspaceLayoutLazy, onCustomize: () => setToolbarEditing("timeline") }));
  };
  const [menuRepeat,setMenuRepeat]=useState(false);
  useEffect(()=>{if(!drawerOpen)setMenuRepeat(false)},[drawerOpen]);
  if (workspaceSuspended) return null;

  function daysInMonth(year: number, month: number): number {
    return new Date(year, month + 1, 0).getDate();
  }

  if (isOAuthConsentRoute && authState?.mode === "cloud" && authState.user) {
    return <Suspense fallback={<ExecuteSkeleton />}><OAuthConsentPageLazy /></Suspense>;
  }
  if (isOAuthConsentRoute && !new URLSearchParams(window.location.search).get("authorization_id")) {
    return <Suspense fallback={<ExecuteSkeleton />}><OAuthConsentPageLazy /></Suspense>;
  }

  const cloudAuthForm = (embedded = false) => <Suspense fallback={<ExecuteSkeleton />}><AuthGate
    embedded={embedded}
    lang={lang}
    busy={authBusy}
    error={authError}
    notice={authNotice}
    onSubmit={handleAuthSubmit}
    onResend={resendConfirmation}
    onContinueAfterConfirm={continueAfterConfirm}
    onForgotPassword={sendPasswordResetEmail}
  /></Suspense>;

  if (!isWorkspaceRoute) return <Suspense fallback={<ExecuteSkeleton />}><LandingPageLazy /></Suspense>;
  if (isOAuthConsentRoute && authState?.mode === "cloud" && !authState.user) return cloudAuthForm();

  const unusableCloudCache = !data || !settings
    || onboardingStage(settings) !== "done";
  if (authState?.mode === "cloud" && authState.user && authError && unusableCloudCache) {
    return <Suspense fallback={<ExecuteSkeleton />}><CloudWorkspaceError
      lang={lang}
      message={authError}
      busy={authBusy}
      onRetry={() => {
        setAuthBusy(true);
        setAuthError("");
        void loadInitial().finally(() => setAuthBusy(false));
      }}
      onUseLocal={() => void useLocalWorkspace()}
    /></Suspense>;
  }

  if (!data || !settings) return <ExecuteSkeleton />;

  const localAiConfig = productDemo ? { provider: "deepseek" as const, model: settings.model, apiKey: "", baseUrl: "" } : readLocalAiProviderConfig();
  const hasLocalAiAuth = Boolean(localAiConfig.apiKey) || (localAiConfig.provider === "chatgpt" && chatgptStatus.connected);
  const aiPanelModels = localAiConfig.provider === "chatgpt" && chatgptStatus.models.length
    ? chatgptStatus.models.map(item => item.id)
    : AI_PROVIDER_MODELS[localAiConfig.provider].map(item => item.id);
  const selectChatModel = (model: string) => {
    if (!hasLocalAiAuth || !aiPanelModels.includes(model)) return;
    try { writeLocalAiProviderConfig({ model }); }
    catch { showToast(lang === "zh" ? "模型未保存，请重试" : "Could not save model"); }
  };
  const onboardingStep = !productDemo && cloudBaselineReadyRef.current ? onboardingStage(settings) : "done";
  if (onboardingStep === "setup") {
    return (
      <Suspense fallback={<ExecuteSkeleton />}>
        <WorkspaceSetup
          key={loadedWorkspaceKeyRef.current}
          settings={settings}
          lang={lang}
          today={today}
          hasExistingTasks={tasks.length > 0}
          isDesktopRuntime={Boolean(window.desktopApi)}
          cloudSignedIn={Boolean(authState?.mode === "cloud" && authState.user)}
          cloudConfigured={Boolean(authState?.configured)}
          email={authState?.user?.email}
          authForm={cloudAuthForm(true)}
          pending={pendingSetup}
          onSkip={() => {
            if (onboardingStage(settingsRef.current) !== "setup") return;
            void saveSettings(ONBOARDING_DONE);
          }}
          onComplete={async (result) => {
            if (onboardingStage(settingsRef.current) !== "setup") return;
            await saveSettings(result.settingsPatch);
            const currentData = dataRef.current;
            const shouldInjectStarter = result.starterTasks.length > 0 && (currentData?.tasks.length ?? 0) === 0;
            const nextGuideStep = shouldInjectStarter
              ? ONBOARDING_SCHEDULE(result.starterTasks[0].id)
              : ONBOARDING_DONE;
            if (shouldInjectStarter && currentData) {
              await saveTaskOperation({ ...currentData, tasks: [...result.starterTasks, ...currentData.tasks] }, "create");
            }
            if (extensionHostRef.current && !extensionService.isReady()) await extensionService.configure(extensionHostRef.current);
            const { failedIds } = await result.applyExtensions();
            await saveSettings(nextGuideStep);
            if (failedIds.length > 0) {
              showToast(
                lang === "zh"
                  ? "部分扩展未能立即启用，可在「设置 → 插件」中重试。"
                  : "Some extensions could not be enabled yet. Retry anytime in Settings → Plugins.",
              );
            }
          }}
        />
      </Suspense>
    );
  }
  const habits = data.habits || [];
  const habitDailyStates = data.habitDailyStates || [];
  const hasActiveHabits = habitsEnabled && habits.some((habit) => !habit.archived);
  const draggedTask = drag
    ? drag.shelfTask || tasks.find((task) => task.id === drag.taskId)
      || explicitVisibleTimeline.tasks.find((task) => task.id === drag.taskId)
      || recordToTaskMap.get(drag.taskId)
      || projectProgressTimeline.find((task) => task.id === drag.taskId)
      || eventVisibleTimeline.tasks.find((task) => task.id === drag.taskId)
      || (drag.taskId.startsWith("habit:")
        ? (() => {
            const habit = habits.find((item) => habitDragTaskId(item.id) === drag.taskId);
            return habit ? habitDragTask(habit, timelineDate) : undefined;
          })()
        : undefined)
    : undefined;
  const timelineSnapActive = Boolean(draggedTask && (allDayDragDate || (hoverSlot && !drag?.outsideTimeline)));
  const showNotificationBadge = settings?.showInAppNotificationBadge !== false;
  const focusProvider = focusOverlayMode ? getTimerMode(focusOverlayMode) : undefined;
  const focusIsPomodoro = focusOverlayMode === "pomodoro" && Boolean(focusProvider);
  const focusNow = Date.now();
  const focusSessionStarted = focusIsPomodoro && focusSessionTaskId !== undefined;
  const focusSelectedTarget = !focusSessionStarted && !timerTaskId
    ? resolvePomodoroTask(tasks, focusNow, focusTaskChoice)
    : undefined;
  const pomodoroTarget = focusIsPomodoro && !focusSessionStarted ? focusSelectedTarget : undefined;
  const focusSelection = focusProvider && !focusIsPomodoro ? resolveWidgetTimelineSelection(tasks, focusNow) : undefined;
  const focusTask = focusIsPomodoro
    ? focusSessionStarted ? tasks.find(task => task.id === focusSessionTaskId) : pomodoroTarget?.task
    : focusProvider
      ? timerTask || focusSelectedTarget?.task || (widgetTimerRuntime.unlinked ? null : (focusSelection?.state === "active" ? focusSelection.task : null))
      : timerTask || focusSelectedTarget?.task || headerTask;
  const focusProject = focusTask?.projectId ? projects.find(project => project.id === focusTask.projectId) : undefined;
  const focusElapsed = timerTask ? timerElapsed : 0;
  const focusRuntime = focusIsPomodoro && !focusSessionStarted
    ? preparePomodoroRuntime(focusNow, widgetTimerPreferences, pomodoroTarget?.scheduleEndAt)
    : widgetTimerRuntime;
  const focusTick = focusProvider ? advanceWidgetTimer(focusRuntime, widgetTimerPreferences, focusNow) : null;
  const focusClockDisplay = formatTimerDisplay(focusTick ? focusTick.displaySeconds : focusElapsed).padStart(5, "0");
  const focusPreset = focusOverlayMode ? getFocusTimerPreset(focusOverlayMode) : undefined;
  const focusModeNote = focusPreset?.note(focusElapsed, lang) ?? focusProvider?.label[lang];
  const chooseFocusMode = (mode: string) => {
    const preset = getFocusTimerPreset(mode);
    const chosen = preset || mode === "stopwatch" || getTimerMode(mode) ? mode : "stopwatch";
    setFocusOverlayMode(chosen);
    const timerMode = preset ? "stopwatch" : chosen;
    if (widgetTimerRuntimeRef.current.mode !== timerMode) {
      const wasRunning = timerRunning || widgetTimerRuntimeRef.current.running;
      handleWidgetAction({ type: "setTimerMode", mode: timerMode });
      if (wasRunning) handleWidgetAction({ type: "toggleWidgetTimer" });
    }
  };
  const startCandidatePanelResize = (event: React.PointerEvent<HTMLElement>) => {
    if (productAiPresentation || compactLayout || candidatePanelCollapsed || candidatesFoldedForOverlay || (isOverlayPanelOpen && overlayFillsWorkspace) || event.button) return;
    event.preventDefault();
    event.stopPropagation();
    const panel = event.currentTarget.closest<HTMLElement>(".df-candidate-panel");
    const shell = document.querySelector<HTMLElement>(".df-execute:not(.df-template-shell)");
    if (!panel || !shell) return;
    const overlayMode = isOverlayPanelOpen;
    const startX = event.clientX;
    const panelRect = panel.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const startWidth = panelRect.width;
    const overlayContainer = overlayMode ? shell.querySelector<HTMLElement>(".df-workspace-overlay") : null;
    const overlayCard = overlayMode ? shell.querySelector<HTMLElement>(".df-workspace-overlay-card") : null;
    const overlayEdge = overlayCard && overlayContainer
      ? (isRightTaskPane
        ? overlayContainer.getBoundingClientRect().left + overlayCard.offsetWidth
        : overlayContainer.getBoundingClientRect().right - overlayCard.offsetWidth)
      : (isRightTaskPane ? shellRect.left : shellRect.right);
    const minWidth = overlayMode ? 220 : MIN_RESIZABLE_CANDIDATE_WIDTH;
    const maxWidth = overlayMode
      ? Math.max(minWidth, Math.min(MAX_RESIZABLE_CANDIDATE_WIDTH, Math.floor((isRightTaskPane ? panelRect.right - overlayEdge : overlayEdge - panelRect.left) - 220)))
      : Math.max(minWidth, Math.min(MAX_RESIZABLE_CANDIDATE_WIDTH, shellRect.width - 390));
    const pointerId = event.pointerId;
    const previousOverlayWidth = overlaySidebarWidth;
    const previousSavedWidth = savedSidebarWidth;
    let width = overlayMode ? overlaySidebarWidth : savedSidebarWidth;
    setResizingCandidatePanel(true);
    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      const delta = isRightTaskPane ? startX - pointerEvent.clientX : pointerEvent.clientX - startX;
      width = Math.round(Math.min(maxWidth, Math.max(minWidth, startWidth + delta)));
      if (overlayMode) setOverlaySidebarWidth(width);
      else setSavedSidebarWidth(width);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", blur);
      setResizingCandidatePanel(false);
    };
    const blur = () => cleanup();
    const end = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      cleanup();
      if (pointerEvent.type === "pointercancel") {
        if (overlayMode) setOverlaySidebarWidth(previousOverlayWidth);
        else setSavedSidebarWidth(previousSavedWidth);
      } else if (!overlayMode && width !== null) {
        try { localStorage.setItem(CANDIDATE_WIDTH_KEY, String(width)); } catch { /* The session width still applies. */ }
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", blur);
  };

  const demoHasSchedule = Boolean(productDemo) && tasks.some(task => task.timelineRecords?.some(record => record.executionStatus === "scheduled"));
  const demoCanUndo = aiMessages.some(message => message.actionState === "adopted");
  const demoTodayTasks = productDemo ? tasks.filter(task => task.plannedForDate === productDemo.date && !task.completed) : [];
  const demoPlanButton = productDemo && <Button variant="ghost" disabled={demoPresetBusy || !demoTodayTasks.some(task => !task.scheduledStart && !task.timelineRecords?.some(record => record.executionStatus === "scheduled"))} onClick={() => void runProductDemoPreset()}>{demoPresetBusy ? (lang === "zh" ? "正在安排…" : "Arranging…") : (lang === "zh" ? "帮我安排今天" : "Plan my day")}</Button>;
  const demoAiControls = productDemo ? <div className="df-product-ai-presets">
    {!productAiPresentation && demoPlanButton}
    {!productAiPresentation && !demoHasSchedule && !demoPresetBusy && <div className="df-product-ai-candidates">{demoTodayTasks.map(task => <TaskBlock key={task.id} variant="candidate" projectColor={projects.find(project => project.id === task.projectId)?.color}><TaskBlockRow><TaskBlockContent title={task.title} /><TaskBlockDuration>{formatMinutes(Math.round((task.estimatedHours || .5) * 60))}</TaskBlockDuration></TaskBlockRow></TaskBlock>)}</div>}
    {demoCanUndo && <div className="df-product-ai-requests">
      <Button variant="ghost" disabled={demoPresetBusy} aria-expanded={demoReschedulesOpen} aria-controls="product-ai-reschedules" onClick={() => setDemoReschedulesOpen(open => !open)}>{lang === "zh" ? "帮我改期" : "Reschedule a task"}</Button>
      <UndoButton disabled={demoPresetBusy} onClick={() => void runProductDemoPreset("undo")}>{t(lang, "toast.undo")}</UndoButton>
    </div>}
    {demoReschedulesOpen && <div id="product-ai-reschedules" className="df-product-ai-reschedules" role="group" aria-label={lang === "zh" ? "选择改期" : "Choose a reschedule"}>
      {([{ taskId: "content", days: 1 }, { taskId: "layout", days: 2 }, { taskId: "walk", days: 1 }] as const).map(choice => <Button key={choice.taskId} variant="ghost" disabled={demoPresetBusy || tasks.find(task => task.id === choice.taskId)?.completed} onClick={() => void runProductDemoPreset(choice)}>{tasks.find(task => task.id === choice.taskId)?.title}<span>{lang === "zh" ? (choice.days === 1 ? "明天" : "后天") : (choice.days === 1 ? "Tomorrow" : "In two days")}</span></Button>)}
    </div>}
  </div> : undefined;
  const workspaceChatPanel = !productPresentation;
  const closeWorkspaceChat = () => { cancelAi(); setAiOpen(false); clearAiAttachment(); };
  const installedPluginEntries = Object.entries(extensionSnapshot.preferences.installed || {}).map(([key, pref]) => ({
    id: key.replace(/^official:/, ""),
    title: pref?.manifest?.name || key.replace(/^official:/, ""),
    enabled: Boolean(pref?.enabled),
  }));
  const aiPanel = aiEnabled && aiPresence.present && (aiOpen || !workspacePanel) && <ModuleErrorBoundary lang={lang} moduleLabel="NavoPath AI" resetKey={activeAiConversationId || "ai"}><AiPanel byok={hasLocalAiAuth} openSettings={openSettingsSection} workspace={workspaceChatPanel} embedded={workspaceChatPanel} closing={!workspaceChatPanel && aiPresence.closing} demoControls={demoAiControls} docked={aiDocked} onDock={setAiDocked} model={localAiConfig.model} models={aiPanelModels} onModelChange={selectChatModel} modelLabels={Object.fromEntries((localAiConfig.provider === "chatgpt" ? chatgptStatus.models : AI_PROVIDER_MODELS[localAiConfig.provider].map(m => ({ id: m.id, label: m[lang] }))).map(m => [m.id, m.label]))} reasoningMode={settings.reasoningMode} onEffort={(reasoningMode) => void saveSettings({ reasoningMode })} safetyLevel={settings.aiSafetyLevel || "approve"} onSafetyLevelChange={(aiSafetyLevel) => void saveSettings({ aiSafetyLevel })} input={aiInput} setInput={setAiInput} busy={aiBusy || demoPresetBusy} onSend={(message?: string, mentions?: import("./aiAdaptiveSuggestions").AiMention[]) => sendAi(message, "manual", mentions)} onCancel={cancelAi} onClose={closeWorkspaceChat} messages={aiMessages} conversations={data.aiConversations || []} activeConversationId={activeAiConversationId || data.activeAiConversationId || ""} conversationListOpen={aiConversationListOpen} onToggleConversationList={() => { resetAiAuditHistory(); setAiConversationListOpen((open) => !open); }} auditOpen={aiAuditOpen} auditRuns={aiAuditRuns} auditLoading={aiAuditLoading} auditError={aiAuditError} onToggleAudit={() => void toggleAiAuditHistory()} onNewConversation={() => void startNewAiConversation()} onSelectConversation={selectAiConversation} onRenameConversation={(conversationId, title) => void renameAiConversation(conversationId, title)} onToggleConversationPinned={(conversationId) => void toggleAiConversationPinned(conversationId)} onDeleteConversation={(conversationId) => void deleteAiConversation(conversationId)} memoryNotice={aiMemoryNotice} onOpenMemorySettings={() => openSettingsSection({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-adaptive-personalization" })} actionPatches={aiActionPatches} onPatchAction={(messageId, index, patch) => setAiActionPatches((current) => ({ ...current, [messageId]: { ...(current[messageId] || {}), [index]: { ...(current[messageId]?.[index] || {}), ...patch } } }))} onConfirmAction={(messageId, action, index) => void confirmAiAction(action, messageId, index)} onDismissAction={(messageId, action, index) => dismissAiAction(action, messageId, index)} onToggleAction={(messageId, index) => setAiMessages((current) => current.map((message) => message.id === messageId ? { ...message, selectedActions: { ...message.selectedActions, [index]: message.selectedActions?.[index] === false } } : message))} onSetAllActions={(messageId, checked) => setAiMessages((current) => current.map((message) => message.id === messageId ? { ...message, selectedActions: Object.fromEntries((message.actions || []).map((_, index) => [index, checked])) } : message))} onAdoptSelected={(messageId) => void adoptSelectedAiActions(messageId)} onRejectSelected={rejectSelectedAiActions} onViewImport={viewAiImport} onUndoImport={(messageId) => void undoAiImport(messageId)} onApproveAgent={(messageId) => void handleAgentDecision(messageId, "approve")} onRejectAgent={(messageId) => void handleAgentDecision(messageId, "reject")} onUndoAgent={(messageId) => void handleAgentDecision(messageId, "undo")} globalAgentAvailable={authState?.mode === "cloud" && Boolean(authState.user)} onOpenSignIn={() => { setAuthError(""); setAuthNotice(null); setAiSignInOpen(true); }} loginForm={aiSignInOpen && !authState?.user ? cloudAuthForm(true) : undefined} onCloseSignIn={() => setAiSignInOpen(false)} onHideAi={() => { void saveSettings({ hideAi: true }); closeWorkspaceChat(); showToastWithAction(lang === "zh" ? "已隐藏 AI，可在插件设置中恢复" : "AI hidden. Restore it in plugin settings.", lang === "zh" ? "恢复" : "Restore", () => void saveSettings({ hideAi: false })); }} projectList={projects.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, title: p.title, color: p.color }))} taskList={tasks.map((task) => ({ id: task.id, title: task.title }))} habitList={(data.habits || []).filter((h) => !h.archived).map((h) => ({ id: h.id, title: h.title }))} noteList={(data.notes || []).slice(-24).map((n) => ({ id: n.id, content: n.content }))} pluginList={installedPluginEntries} adaptivePersonalizationEnabled={settings.aiAdaptivePersonalization !== false} workspaceData={data} onEnablePlugin={enableRecommendedPlugin} lang={lang} attachment={aiAttachment} attachmentStatus={aiAttachmentStatus} onAttachment={(file) => void handleAiAttachment(file)} onClearAttachment={clearAiAttachment} /></ModuleErrorBoundary>;

  const planningViewProps = {
    lang, data, projects, compact: compactLayout, collapsed: collapsedBranches, onSetProjectFold: setManualBranchFold, onRevealProject: revealPlanningBranch,
    onProjectEdit: openProjectEdit, onProjectComplete: completeProject, onTaskEdit: openTaskEdit,
    onProjectCreate: () => openAdd("project"), onOpenTimeline: () => closeUtilityPanel(showTimelineWorkspace),
    onTaskUpdate: updateTask, onTaskCreate: createTaskInProject, onDeleteSubtask: deleteSubtaskById,
    onDataChange: (next: PlannerData) => void saveTaskOperation(next, "reorder"),
    onTreeMove: movePlanningTreeNode,
    engagementEnabled: engagementEnabled,
  };
  const scheduleViewProps = {
    onScheduleTask: openShelfTaskPlacement,
    onScheduleSubtask: openShelfSubtaskPlacement,
    onTouchScheduleDrag: mobileExecution ? beginViewTouchScheduleDrag : undefined,
    onTimelineDrag: previewShelfTimelineDrop,
    onProjectTimelineDrag: previewProjectProgressDrop,
    onProjectTimelineDrop: commitProjectProgressDrop,
    onTimelineDrop: commitShelfTimelineDrop,
  };
  const renderCandidateTask = (task: Task) => { const isCompleting = completingTaskIds.has(task.id); return <div key={task.id}
                  className={`df-candidate-task-row${isCompleting ? " is-completing" : ""}`}
                  data-alt-select="candidate"
                  ref={onboardingTask?.id === task.id ? onboardingTaskRowRef : undefined}
                  data-candidate-task-id={isEventDisplayTask(task) ? undefined : task.id}
                  onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget && event.animationName === "candidate-complete") {
                      completionHandlesRef.current.get(task.id)?.finish();
                    }
                  }}
                  onClickCapture={(event) => {
                    if (!(event.target as HTMLElement).closest(".df-candidate-row .df-block-check")) return;
                    event.stopPropagation();
                    toggleCandidateTaskDone(task);
                  }}
                >
                  {<TaskCard completing={isCompleting} compact={compactLayout} demo={Boolean(productDemo)} task={task} onFocusSchedule={focusCandidateSchedule} projects={projects} focusDate={today} placementPreview={placementPreview} placementChoices={placementChoices.filter((choice) => choice.taskId === task.id)} isPlacementLocated={locatedPlacementTaskId === task.id} onLocatePlacement={(schedule) => locateCandidatePlacement(task.id, schedule)} onReturnFromPlacementLocation={() => returnFromCandidatePlacement(task.id)} onQuickDuration={(minutes) => updateTask(task.id, { estimatedHours: minutes / 60 })} onProjectChange={(projectId) => updateTask(task.id, { projectId: projectId || undefined })} onDelete={() => deleteTaskById(task.id)} onMobileSchedule={mobileExecution ? () => startMobilePlacement(task.id) : undefined} onStartPlacementPreview={() => { if (!mobileExecution) startPlacementPreview(task.id); }} onCancelPlacementPreview={() => { if (!mobilePlacementRef.current) cancelPlacementPreview(); }} onConfirmPlacementPreview={() => confirmPlacementPreview(task.id)} onConfirmPlacementChoice={confirmPlacementChoice} onScheduleDate={(date) => scheduleCandidateOnDate(task.id, date)} onSaveDueDate={(date) => updateTask(task.id, { dueDate: date, dueDateSource: date ? "manual" : undefined })} onSaveRecurrence={(recurrence) => saveTaskRecurrence(task.id, recurrence)} onClick={() => openTaskEdit(task)} onPointerDragStart={(event) => beginShelfDrag(event, task, "candidate")} onToggleDone={() => toggleTaskDone(task.id)} onToggleSubtask={(subtaskId) => updateTask(task.id, { subtasks: toggleSubtaskInTree(task.subtasks || [], subtaskId) })} onSubtaskDragStart={(event, subtaskId) => beginCandidateSubtaskDrag(event, task, subtaskId)} onMarkUnfinished={() => markCandidateUnfinished(task.id)} onUnschedule={() => unscheduleTask(task.id)} onMetaUpdate={(patch) => updateTask(task.id, patch)} dragState={drag?.source === "candidate" && drag.taskId === task.id ? "source-placeholder" : undefined} lang={lang} />}
                </div>; };
  const shelfTitle = activeFilter?.name ?? (intent === "all" ? (lang === "zh" ? "全部任务" : "All tasks") : intentLabel(intent, lang));
  const readingTaskIds = new Set(reading.library?.taskLinks.map(link => link.taskId) ?? []);
  const readingCandidates = readingEnabled ? visibleCandidates.filter(task => readingTaskIds.has(task.id)) : [];
  const ordinaryCandidates = readingEnabled ? visibleCandidates.filter(task => !readingTaskIds.has(task.id)) : visibleCandidates;
  const readingView = shelfViews.find(view => view.owner === "official:reading");
  const openReading = () => { if (readingView) selectShelfView(readingView.id); };
  async function ensureReadingTask(bookId: string, notify: boolean): Promise<Task> {
    const { ensureReadingTask } = await import("./reading/readingActivityHost");
    return ensureReadingTask(bookId, notify, {
      getWorkspaceKey: () => loadedWorkspaceKeyRef.current,
      getData: () => dataRef.current,
      mutateReading: reading.mutate,
      readingEnabled,
      isReadingActive: () => nativeFeatureActive(extensionService.getSnapshot(), "reading"),
      saveNewTask: (next, task, showToastForTask) => saveTaskOperation(next, "create", {
        title: task.title, ...(showToastForTask ? { toast: lang === "zh" ? "已添加阅读任务" : "Reading task added" } : {}),
      }),
      onAlreadyExists: () => showToast(lang === "zh" ? "该书已有未完成的阅读任务" : "This book already has an active reading task"),
      uid, today, workspaceNow, lang,
    });
  }
  async function createReadingTask(bookId: string) { await ensureReadingTask(bookId, true); }

  function activityHistoryHost(isCurrent: () => boolean): import("./utils/externalActivityHistory").ExternalActivityHistoryHost {
    return {
      getWorkspaceKey: () => loadedWorkspaceKeyRef.current, getData: () => dataRef.current,
      isCurrent, workspaceNow, saveData,
      setTaskOperations: entries => { taskOperationsRef.current = entries; setTaskOperations(entries); },
      showUndoToast, undoTaskOperation, lang: settingsRef.current?.language ?? lang,
    };
  }
  async function recordWeReadActivity(session: ReadingSession): Promise<void> {
    const { recordWeReadActivity } = await import("./reading/readingActivityHost");
    const isCurrent = () => timerOwnerRef.current?.isOwner() === true && nativeFeatureActive(extensionService.getSnapshot(), "reading");
    await recordWeReadActivity(session, {
      ...activityHistoryHost(isCurrent), getLibrary: () => reading.mutate(value => value),
      readingEnabled, ownsTimerClock, productDemo: !!productDemo, ensureReadingTask,
    });
  }
  const showDailyGroups = !!productDemo || activeIntent === "today" || (!activeFilter && !shelfView && intent === "all");
  const candidatesEmpty = ordinaryCandidates.length === 0 && !readingCandidates.length
    && (!showDailyGroups || (!hasActiveHabits && !readingEnabled && !extensionSnapshot.taskGroups?.length));
  const groupCandidates = (candidates: readonly Task[]) => {
    const candidatesByProject = new Map<string, Task[]>();
    projects.filter(project => !project.archivedAt).forEach(project => candidatesByProject.set(String(project.id), []));
    candidatesByProject.set("__unassigned__", []);
    candidates.forEach((task) => {
      const gid = task.projectId && candidatesByProject.has(task.projectId) ? task.projectId : "__unassigned__";
      candidatesByProject.get(gid)!.push(task);
    });
    return [...candidatesByProject].filter(([, tasks]) => tasks.length > 0);
  };
  const renderOrdinaryCandidates = (candidates: readonly Task[]) => (candidates.length === 0 && candidatesEmpty ? (
                productDemo ? (
                  <div className="df-empty"><div className="blob-accent" /><strong>{productAiPresentation && demoHasSchedule ? (lang === "zh" ? "今天，已经安排好了。" : "Your day is arranged.") : t(lang, "candidate.demoEmptyTitle")}</strong></div>
                ) : (
                  <EmptyState announce title={intent !== "today" ? (lang === "zh" ? "暂无任务" : "No tasks yet") : todayHasBlocks ? (lang === "zh" ? "待安排的任务已清空" : "You’re caught up on scheduling") : t(lang, "candidate.emptyTitle")}>
                    <Button variant="primary" onClick={openTaskDraft}>
                      {t(lang, "planning.addTask")}
                    </Button>
                  </EmptyState>
                )
              ) : groupByProject ? (
                (() => {
                  const groups = groupCandidates(candidates);
                  return groups.map(([gid, tasks]) => {
                    const project = gid === "__unassigned__" ? null : projects.find(p => String(p.id) === String(gid) && !p.archivedAt);
                    const projectColor = project?.color || "var(--accent-active)";
                    const projectTitle = project?.title || t(lang, "candidate.unassigned");
                    const collapsed = collapsedCandidateProjects.has(gid);
                    return (
                      <div
                        key={gid}
                        className="df-project-group"
                        data-candidate-project-id={gid === "__unassigned__" ? "" : gid}
                      >
                        <div className="df-project-group-header" data-project-progress-source={project?.id} {...projectMenu(project,collapsed=>setCollapsedCandidateProjects(new Set(collapsed?groups.map(([key])=>key):[])))} onPointerDown={project && !productDemo ? event => beginProjectHeaderDrag(event, project) : undefined}>
                          <span className="df-task-group-title">
                            <span className="df-project-group-dot" style={{ background: projectColorInk(projectColor) }} />
                            <span className="df-shelf-project-heading">
                              {project ? <button type="button" data-project-title className="df-shelf-project-title" onClick={() => { if (!suppressBlockClickRef.current) openProjectEdit(project); }}>{projectTitle}</button>
                                : <span className="df-shelf-project-title">{projectTitle}</span>}
                              <IconButton className="df-shelf-project-fold" aria-expanded={!collapsed}
                                label={collapsed ? t(lang, "planning.expandProject") : t(lang, "planning.collapseProject")}
                                icon={<UiChevronDownIcon size={14} style={{ transform: collapsed ? "rotate(-90deg)" : undefined }} />}
                                onClick={() => setManualCandidateFold(gid, !collapsed)} />
                            </span>
                          </span>
                          {!productAiPresentation && <span className="df-project-group-actions">
                            {!compactLayout && <IconButton
                              className="df-project-group-action"
                              icon={<UiCalendarCheckIcon size={16} />}
                              label={lang === "zh" ? `智能安排「${projectTitle}」的全部任务` : `Schedule all tasks in “${projectTitle}”`}
                              disabled={autoScheduleState === "generating" || autoScheduleState === "committing"}
                              onClick={() => void planMyDay(undefined, tasks)}
                            />}
                            <IconButton
                              className="df-project-group-action"
                              icon={<UiPlusIcon size={17} />}
                              label={lang === "zh" ? `为「${projectTitle}」快速添加任务` : `Quick add a task to “${projectTitle}”`}
                              onClick={() => focusQuickAddForProject(gid)}
                            />
                          </span>}
                        </div>
                        {!collapsed && tasks.map(renderCandidateTask)}
                      </div>
                    );
                  });
                })()
              ) : candidates.map(renderCandidateTask));
  const trackedTask = onboardingStep === "schedule" ? onboardingTarget(settings, tasks) : undefined;
  const onboardingTask = trackedTask && isOnboardingTask(trackedTask) ? trackedTask : undefined;
  const shelfPaneVisible = !fullscreen
    && (mobileExecution ? candidateDrawerOpen : !candidatePanelCollapsed && (!compactLayout || narrowSplitLayout || compactExecuteView === "tasks"));
  const taskPaneVisible = shelfPaneVisible && !shelfView;
  const canCollapseCandidatePanel = !compactLayout && !mobileExecution;
  const guideRowVisible = taskPaneVisible && Boolean(onboardingTask && visibleCandidates.some((task) => task.id === onboardingTask.id));
  const tasksGuideAnchor = mobileExecution && !candidateDrawerOpen ? candidateTriggerRef
    : candidatePanelCollapsed ? candidateExpandRef : shelfPaneVisible ? shelfTitleRef : undefined;
  const guideSlot = onboardingStep === "schedule" && drag?.source === "candidate" && drag.taskId === onboardingTask?.id
    ? onboardingDropSlot(drag.duration) : undefined;
  const guideSlotHint = guideSlot && <div className="df-onboarding-drop-slot" style={guideSlot.style} aria-hidden="true">
    <span>{lang === "zh" ? "放在这里" : "Drop here"} · {guideSlot.start}–{guideSlot.end}</span>
  </div>;
  const showGuide = !productDemo && !workspacePanel && !drawerOpen && !quickAddPresence.present
    && !commandOpen && !aiOpen && !notificationCenterOpen && !shelfMenuOpen && !mobileDatePickerOpen
    && !dialog.host && !drag && !dragCreate && !mobilePlacement;

  function onboardingDropSlot(duration: number) {
    if (timelineView === "month") return;
    const { gridEl, scrollEl, visDays } = getDropGridAndDays();
    if (!gridEl || !scrollEl) return;
    const grid = gridEl.getBoundingClientRect();
    const viewport = scrollEl.getBoundingClientRect();
    if (!grid.width || !viewport.height) return;
    const target = hoverSlot && dragTargetDateRef.current
      ? { startTime: hoverSlot, date: dragTargetDateRef.current }
      : resolveDropTarget(grid.left + grid.width / 2, viewport.top + viewport.height * 0.43);
    if (!target) return;
    const columns = timelineView === "daily" ? 1 : timelineColumnCount;
    const offset = continuousTimelineEnabled ? continuousDateOffset(target.date) : visDays.indexOf(target.date);
    if (offset < 0) return;
    const column = offset % columns;
    const width = grid.width / columns;
    const top = continuousTimelineEnabled ? continuousTimedTop(target.date, target.startTime)
      : timeBlockTop(target.startTime, dayStartHour, timelineHourHeight);
    return {
      start: target.startTime,
      end: addMinutes(target.startTime, duration),
      style: { left: column * width + 4, width: Math.max(0, width - 8), top, height: Math.max(20, duration / SLOT_MINUTES * timelineSlotHeight) },
    };
  }

  function revealTasks() {
    setShelfViewId("");
    setFullscreen(false);
    setCandidatePanelCollapsed(false);
    if (mobileExecution) setCandidateDrawerOpen(true);
    else setCompactExecuteView("tasks");
  }
  function openTaskDraft() {
    if (compactLayout) return openQuickTaskAdd();
    revealTasks();
    window.requestAnimationFrame(() => quickCandidateInputRef.current?.focus());
  }
  const displayedBlocks = [...expandedVisibleTimelineTasks, ...allDayTimelineTasks, ...eventVisibleTimeline.tasks,
    ...(timelineView === "month" ? [] : tasks.filter(isAllDayTask))];
  const todayHasBlocks = displayedBlocks.some((task) => task.scheduledDate === today)
    || courseBackgrounds.some((background) => background.scheduledDate === today);
  const timelineRange = getTimelineRangeFor(timelineView, timelineWindowAnchorDate);
  const courseBackgroundsInView = courseBackgrounds.some((background) => timelineView === "month"
    ? background.scheduledDate.startsWith(timelineWindowAnchorDate.slice(0, 7))
    : timelineRange.includes(background.scheduledDate));
  const coursePending = !productDemo && courseBackgroundsPending(extensionSnapshot, extensionService.isReady(), settings?.extensions);
  const timelineEmpty = !productDemo && !mobilePlacement && !courseBackgroundsInView && !coursePending && ![...displayedBlocks, ...previewTasks].some((task) => {
    const date = task.scheduledDate || "";
    return timelineView === "month" ? date.startsWith(timelineWindowAnchorDate.slice(0, 7)) : timelineRange.includes(date);
  });
  const switchViewsLabel = lang === "zh" ? "筛选与视图" : "Filters and views";
  const compactOverlayOpen = Boolean(quickAddOpen || drawerOpen || mobilePlacement);
  const compactToolbarBlocked = compactOverlayOpen || Boolean(workspacePanel);
  const compactFloatingActionsHidden = compactToolbarBlocked || mobileDatePickerOpen || Boolean(dragCreate?.committed);
  const renderBrand = (workspaceLabel?: string, onWorkspace?: () => void, open?: boolean, workspaceCue?: boolean) => window.desktopApi?.dockWindow
    ? <Suspense fallback={<button className="df-brand-ai-button" type="button" disabled aria-label="NavoPath"><ProductIcon compact /></button>}>
      <DesktopDockControls
        lang={lang}
        workspaceLabel={workspaceLabel} workspaceCue={workspaceCue} onWorkspace={onWorkspace}
        side={desktopDockSide}
        trigger={<ProductIcon compact />}
        onSideChange={(side) => { setDesktopDockSide(side); setHoveredBlock(""); setFullscreen(false); }}
        onError={showToast}
      />
    </Suspense>
    : <button className="df-brand-ai-button" type="button" aria-expanded={open} aria-haspopup={onWorkspace ? "dialog" : undefined} onClick={onWorkspace ?? (() => { if (compactLayout && aiEnabled) setAiOpen(true); })} aria-label={compactLayout ? (lang === "zh" ? "打开 Navo AI" : "Open Navo AI") : "NavoPath"} disabled={!onWorkspace && (!compactLayout || !aiEnabled)}>
      <ProductIcon compact />
      {workspaceCue && <span className="df-brand-workspace-dot" aria-hidden="true" />}
    </button>;
  const brandControl = renderBrand();
  function toggleTimelineDatePicker() {
    setMobileDatePickerMonth(timelineWindowAnchorDate.slice(0, 7));
    setMobileDatePickerOpen((open) => !open);
  }
  const timelineDatePicker = !productPresentation && mobileDatePickerOpen && (!compactLayout || !compactToolbarBlocked) && (
    <Suspense fallback={null}><DateQuickPicker
      month={mobileDatePickerMonth}
      selectedDate={timelineWindowAnchorDate}
      today={today}
      weekStartsOn={settings.weekStartsOn}
      lang={lang}
      onMonthChange={setMobileDatePickerMonth}
      onSelect={(date) => {
        changeTimelineDate(date);
        setMobileDatePickerOpen(false);
      }}
    /></Suspense>
  );
  const dailyTimedEndGap = compactLayout ? 0 : 8;
  const multiTimedEndGap = compactLayout ? 1 : timelineView === "weekly" ? 5 : 8;
  const dailyTimedBounds: CSSProperties = dailyCanvasWidth > 0
    ? timelineColumnBounds(dailyCanvasWidth, 0, dailyTimedEndGap)
    : { left: 0, right: dailyTimedEndGap };
  const previewBounds = (bounds: CSSProperties) => {
    const column = computeConflictStyle("__moving__", conflictLayout, Number(bounds.width), Number(bounds.left), timelineView === "weekly" ? 3 : 4, timelineView);
    return column ? { width: column.width, left: column.left } : bounds;
  };
  const inlineRange = timelineView === "daily" && dailyCanvasWidth >= 350 && !slotPreview?.overlap;
  const timelineDraft = dragCreate && (() => {
    const draftStyle = draftConflictStyle(dragCreate, timelineView);
    const draftState = { ...dragCreate, left: draftStyle.left, width: draftStyle.width };
    return (
      <div className="drag-create-preview" onClick={(event) => event.stopPropagation()} style={{
        top: dragCreate.top,
        height: dragCreate.height,
        ...draftStyle,
        "--block-left": typeof draftStyle.left === "number" ? `${draftStyle.left}px` : "0px",
      } as CSSProperties}>
        {dragCreate.committed && inlineTimelineDraft ? (
          <DragCreateQuickAdd state={draftState} projects={projects} lang={lang}
            onSave={(title, projectId, subtasks, completed) => commitDragCreatedTask(dragCreate, title, projectId, subtasks, false, completed)}
            onCancel={() => setDragCreate(null)} />
        ) : (
          <TaskBlock as="div" variant="scheduled" appearance="calm" className="df-time-block" projectColor="var(--accent-active)">
            <span className="df-timeline-draft-time">{minutesToTime(dragCreate.startMinutes)}–{minutesToTime(dragCreate.endMinutes)}</span>
          </TaskBlock>
        )}
        <button type="button" className="df-timeline-draft-handle start"
          aria-label={lang === "zh" ? "调整开始时间（上下方向键调整，Enter 保存）" : "Adjust start time (Arrow keys resize, Enter saves)"}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => beginDragCreateResize(event, "start")}
          onKeyDown={(event) => handleDragCreateHandleKeyDown(event, "start")} />
        <button type="button" className="df-timeline-draft-handle end"
          aria-label={lang === "zh" ? "调整结束时间（上下方向键调整，Enter 保存）" : "Adjust end time (Arrow keys resize, Enter saves)"}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => beginDragCreateResize(event, "end")}
          onKeyDown={(event) => handleDragCreateHandleKeyDown(event, "end")} />
      </div>
    );
  })();
  const copyText = (text: string) => copyMenuText(text, lang, showToast);
  const menuBindings = {
    compact: compactMenu,
    portrait: mobileExecution,
    copyText,
    editSubtasks: (prepare: (data: PlannerData) => ReturnType<typeof import("./utils/menuOperations").prepareSubtasks>) => {
      const current = dataRef.current;
      if (!current) return;
      const { next, kind, titles, toast } = prepare(current);
      if (titles.length) void saveTaskOperation(next, kind, { titles, toast });
    },
    bind: menus.bind,
    selectable: menus.taskProps,
    clear: menus.clear,
    project: (project: Project) =>
      projectMenu(
        project.id === "__unassigned__" ? undefined : project,
        (collapsed) => setCollapsedBranches(new Set(collapsed ? [...projects.map((p) => p.id), "unassigned"] : [])),
        true,
      ),
    projectProgress: (task: Task) =>
      menus.bind((b) =>
        b.buildProjectProgressContextMenu({
          lang,
          onOpen: () => openProjectProgress(task),
          onDelete: () => {
            if (task.projectProgressBlockId) runProjectProgressMutation({ kind: "delete", id: task.projectProgressBlockId });
          },
        }),
      ),
    task: (display: Task, scope: Exclude<Scope, "subtasks">, candidate?: CandidateActions) => {
      const owner = resolveOwningTask(display) || display;
      const readonly =
        isEventDisplayTask(display) ||
        display.fixedCourse ||
        owner.id.startsWith("habit-task-") ||
        owner.id.startsWith("habit:");
      return menus.taskProps(scope, readonly ? "" : owner.id, (ids) => (b) => {
        const task = display;
        const batch = ids.size >= 2;
        const selected = batch ? tasks.filter((item) => ids.has(item.id)) : [owner];
        const timeline = scope === "timeline" || scope === "month";
        const recordId = timeline && !batch && task.scheduledDate ? resolveTimelineRecordId(task.id) : undefined;
        const record = owner.timelineRecords?.find((r) => r.id === recordId);
        const scheduled = selected.some(hasActiveTaskSchedule) || !!recordId;
        const proposal =
          !readonly && !batch && !scheduled
            ? placementChoiceFromProposal(findCandidatePlacement(owner, today))
            : null;
        const running = timerTaskId === owner.id && timerRunning;
        const run = async (command: Command, value = "") => {
          menus.clear();
          if (command === "copyText") return copyText(b.taskText(task));
          if (readonly || command === "cancel") return;
          const id = owner.id;
          if (command === "intent") {
            const target = intents.find(intent => intent === value);
            if (target) moveIntent(id, target);
            return;
          }
          if (command === "details") return openTaskEdit(task);
          if (!batch && scope === "planning" && command === "planningSchedule") return openShelfTaskPlacement(owner);
          if (!batch && candidate && command === "candidateSchedule") return candidate.schedule();
          if (!batch && candidate && command === "duration") return candidate.duration(Number(value));
          if (!batch && (scope === "planning" || candidate) && command === "customDuration") {
            const workspace = loadedWorkspaceKeyRef.current;
            const draft = await dialog.prompt(lang === "zh" ? "预估时长（分钟）" : "Estimated duration (minutes)",
              String(candidate ? Math.round((owner.estimatedHours || 0.5) * 60) : taskDuration(owner)));
            if (!draft?.trim() || workspace !== loadedWorkspaceKeyRef.current || !dataRef.current?.tasks.some(item => item.id === id)) return;
            const minutes = Number(draft);
            if (!Number.isFinite(minutes)) return;
            return run("duration", String(Math.max(SLOT_MINUTES, Math.min(1440, Math.round(minutes / SLOT_MINUTES) * SLOT_MINUTES))));
          }
          if (command === "rename" || command === "addChild") {
            const title = await dialog.prompt(
              t(lang, command === "rename" ? "planning.editName" : "planning.addSubtask"),
              command === "rename" ? owner.title : "",
            );
            const latest = dataRef.current?.tasks.find((t) => t.id === id);
            if (!title?.trim() || !latest) return;
            updateTask(
              id,
              command === "rename"
                ? { title: title.trim() }
                : {
                    subtasks: addSubtaskToTree(latest.subtasks || [], {
                      id: uid("sub"),
                      title: title.trim(),
                      completed: false,
                      createdAt: workspaceNow().toISOString(),
                    }),
                  },
            );
            return;
          }
          if (command === "plan") return planMyDay(undefined, selected);
          if (command === "timer") return running ? pauseTimer() : startTimer(id, record?.id);
          if (command === "ai") return generateTaskSubtasks(id);
          if (command === "tree") return locateTaskInTree(owner);
          if (command === "locate") {
            const slot = candidateScheduleSummary(owner, today);
            if (slot) return focusCandidateSchedule(slot);
            if (task.scheduledDate) openTimelineDay(task.scheduledDate, [task]);
            return;
          }
          if (command === "repeat" || command === "toProject" || command === "toHabit") {
            openTaskEdit(owner);
            setMobileTaskSummary(false);
            if (command === "repeat") setMenuRepeat(true);
            else setAddType(command === "toProject" ? "project" : "habit");
            return;
          }
          if (command === "schedule") return proposal ? confirmPlacementChoice(proposal) : startPlacementPreview(id);
          if (command === "move" && !batch && !scheduled) return scheduleCandidateOnDate(id, value);
          if (!batch && (command === "complete" || command === "reopen")) return toggleTaskDone(task.id);
          if (recordId && command === "unschedule") return returnTimelineTaskToCandidates(task.id);
          if (command === "toggleDay" && !task.scheduledStart) {
            const scheduler = await loadAutoSchedule().catch(() => null);
            value = findCandidatePlacement(owner, task.scheduledDate || today, undefined, scheduler)?.scheduledStart || "09:00";
          }
          // A generated occurrence or a stored repeat record represents one instance, not the series.
          if (!batch && command === "delete" &&
              (parseRecurrenceOccurrenceId(task.id) || (record && hasRecurringRule(owner)))) {
            return deleteTaskById(task.id);
          }
          const snapshot = dataRef.current;
          if (!snapshot) return;
          if (
            command === "delete" &&
            (scheduled || selected.some((t) => t.timelineRecords?.length || t.scheduledDate)) &&
            !(await dialog.confirm(
              batch
                ? lang === "zh"
                  ? "删除所选任务及其排程？可一次撤销。"
                  : "Delete selected tasks and their schedules? You can undo this in one step."
                : lang === "zh"
                  ? "删除此任务及其全部排程？可一步撤销。"
                  : "Delete this task and all its schedules? You can undo this in one step.",
            ))
          )
            return;
          if (snapshot !== dataRef.current)
            return showToast(lang === "zh" ? "数据已更改，请重试" : "Data changed. Try again.");
          const { next, titles } = b.prepareTaskChange(snapshot, new Set(selected.map((t) => t.id)), {
            command,
            value,
            recordId,
            today,
            now: workspaceNow().toISOString(),
          });
          if (!titles.length) return;
          void saveTaskOperation(next, b.operationKind(command), {
            titles,
            toast: b.operationLabel(lang, command, titles.length),
          });
        };
        const common = { lang, projects, scheduled, today, run };
        if (batch) return b.buildBatchTaskContextMenu({ ...common, count: selected.length });
        return b.buildTaskContextMenu({
          ...common,
          task: { ...owner, ...task },
          kind: readonly
            ? "readonly"
            : scope === "timeline"
              ? isAllDayTask(task)
                ? "allDay"
                : "scheduled"
              : scope === "candidates"
                ? "candidate"
                : scope,
          candidate,
          minutes: candidate ? Math.round((owner.estimatedHours || 0.5) * 60) : record?.scheduledStart ? timelineRecordDurationMinutes(record) : taskDuration(task),
          running,
          recommendation: proposal?.startTime,
          fixed: isRecurringScheduledTask(owner),
          tree: !!treeView,
          aiEnabled,
          engagementEnabled,
          habitsEnabled,
        });
      });
    },
  };
  function projectMenu(project: Project | null | undefined, fold: (collapsed: boolean) => void, planning = false) {
    return menus.bind((b) =>
      b.buildProjectContextMenu({
        lang,
        project: project || undefined,
        colors: PROJECT_COLOR_PRESETS,
        habitsEnabled,
        run: async (command, value) => {
          if (command === "new")
            return planning
              ? createTaskInProject(project?.id || "")
              : focusQuickAddForProject(project?.id || "__unassigned__");
          if (command === "plan")
            return planMyDay(
              undefined,
              tasks.filter((t) => !t.completed && (t.projectId || "") === (project?.id || "")),
            );
          if (command === "collapse" || command === "expand") return fold(command === "collapse");
          if (!project) return;
          if (command === "details") return openProjectEdit(project);
          if (command === "toTask" || (command === "toHabit" && habitsEnabled)) {
            openProjectEdit(project);
            setAddType(command === "toTask" ? "task" : "habit");
            return;
          }
          if (command === "color") return updateProject(project.id, { color: value });
          if (command === "complete") return completeProject(project.id);
          if (command === "delete") {
            const current = dataRef.current;
            if (
              !current ||
              !(await dialog.confirm(
                lang === "zh" ? "删除项目并保留其中的任务？" : "Delete project and keep its tasks?",
              )) ||
              current !== dataRef.current
            )
              return;
            void saveTaskOperation(b.removeProject(current, project.id, workspaceNow().toISOString()), "delete", {
              title: project.title,
              toast: lang === "zh" ? "已删除项目" : "Project deleted",
            });
          }
        },
      }),
    );
  }
  function createCourseSlotDraft(background: TimelineBackgroundSlice) {
    const start = background.scheduledStart || "09:00";
    const end = background.scheduledEnd || addMinutes(start, 60);
    const startMinutes = timeToMinutes(start);
    const rawEnd = end === "00:00" ? TIMELINE_END * 60 : timeToMinutes(end);
    const endMinutes = Math.min(Math.max(rawEnd, startMinutes + SLOT_MINUTES), TIMELINE_END * 60);
    const width = timelineView === "daily" ? (timelineCanvasRef.current?.clientWidth || 300) : ((timeGridRef.current?.getBoundingClientRect().width || 300) / timelineColumnCount);
    const dayIndex = timelineView === "daily"
      ? 0
      : continuousTimelineEnabled
        ? ((continuousDateOffset(background.scheduledDate) % timelineColumnCount) + timelineColumnCount) % timelineColumnCount
        : Math.max(0, getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineDate).indexOf(background.scheduledDate));
    const top = continuousTimelineEnabled ? continuousTimedTop(background.scheduledDate, start) : timeBlockTop(start, dayStartHour, timelineHourHeight);
    setDragCreate({
      date: background.scheduledDate,
      dayIndex,
      startMinutes,
      endMinutes,
      top,
      height: Math.max(((endMinutes - startMinutes) / SLOT_MINUTES) * timelineSlotHeight, timelineSlotHeight),
      ...timelineColumnBounds(width, dayIndex, timelineView === "daily" ? dailyTimedEndGap : multiTimedEndGap),
      committed: true,
    });
  }
  function commitCourseChange(next: PlannerData, prev: PlannerData, message: string) {
    void saveData(next);
    showToastWithAction(message, lang === "zh" ? "撤销" : "Undo", () => {
      const current = dataRef.current;
      if (!current) return;
      void saveData({ ...current, events: prev.events, timetableOverrides: prev.timetableOverrides, sync: prev.sync });
    });
  }
  async function skipTimelineCourse(background: TimelineBackgroundSlice) {
    const current = dataRef.current;
    if (!current) return;
    const { skipCourseOccurrence } = await import("./utils/timetableOperations");
    const next = skipCourseOccurrence(current, background.sourceEventId, background.occurrenceDate || background.scheduledDate);
    if (next === current) return;
    setCoursePopover(null);
    commitCourseChange(next, current, lang === "zh" ? `已停「${background.title}」` : `Skipped “${background.title}”`);
  }
  async function markTimelineHoliday(date: string) {
    const current = dataRef.current;
    if (!current) return;
    const { setTimetableHolidays } = await import("./utils/timetableOperations");
    const next = setTimetableHolidays(current, [date], true);
    setCoursePopover(null);
    commitCourseChange(next, current, lang === "zh" ? `已标记 ${date.slice(5)} 放假` : `Marked ${date.slice(5)} off`);
  }
  async function rescheduleTimelineCourse(background: TimelineBackgroundSlice, target: { date: string; startTime: string; endTime: string; details?: string; scope: "single" | "series" }) {
    const current = dataRef.current;
    if (!current) return;
    const { rescheduleCourseOccurrence } = await import("./utils/timetableOperations");
    const next = rescheduleCourseOccurrence(current, background.sourceEventId, background.occurrenceDate || background.scheduledDate, target);
    if (next === current) return;
    setCoursePopover(null);
    commitCourseChange(next, current, lang === "zh" ? `已调整「${background.title}」` : `Rescheduled “${background.title}”`);
  }
  function openCourseQuickPopover(event: React.MouseEvent<HTMLElement>, background: TimelineBackgroundSlice, mode: "actions" | "reschedule" = "actions") {
    const rect = event.currentTarget.getBoundingClientRect();
    setCoursePopover({ background, anchor: { x: rect.left, y: rect.bottom + 6 }, mode });
  }
  function openCourseMenu(event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>, background: TimelineBackgroundSlice) {
    const start = background.scheduledStart || "09:00";
    const end = background.scheduledEnd || addMinutes(start, 60);
    const summary = `${background.title}\n${background.scheduledDate} ${start}–${end}`;
    const rect = event.currentTarget.getBoundingClientRect();
    menus.open(event, (b) => [
      ...b.readOnlyText(lang, summary, copyText),
      {
        type: "action",
        label: lang === "zh" ? "调课" : "Reschedule",
        action: () => setCoursePopover({ background, anchor: { x: rect.left + 8, y: rect.top + 8 }, mode: "reschedule" }),
      },
      {
        type: "action",
        label: lang === "zh" ? "停这节" : "Skip this class",
        action: () => skipTimelineCourse(background),
      },
      {
        type: "action",
        label: lang === "zh" ? "标记这天放假" : "Mark day off",
        action: () => markTimelineHoliday(background.scheduledDate),
      },
      {
        type: "action",
        label: lang === "zh" ? "在此时间新建任务" : "New task in this slot",
        action: () => createCourseSlotDraft(background),
      },
    ]);
  }

  function multiDraft(event: React.MouseEvent<HTMLElement>, threeDates: string[]) {
    const gridEl = timeGridRef.current;
    const scrollEl = timelineRef.current;
    if (!gridEl || !scrollEl) return;
    const target = continuousTimelineEnabled
      ? continuousPointerTarget(event.clientX, event.clientY, gridEl)
      : pointerToDateTime({
          clientX: event.clientX,
          clientY: event.clientY,
          gridElement: gridEl,
          scrollElement: scrollEl,
          visibleDays: threeDates,
          startHour: dayStartHour,
          hourHeight: timelineHourHeight,
        });
    const startMinutes = timeToMinutes(target.startTime);
    const endMinutes = Math.min(startMinutes + 30, TIMELINE_END * 60);
    const gridRect = gridEl.getBoundingClientRect();
    const columnWidth = gridRect.width / threeDates.length;
    const top = continuousTimelineEnabled
      ? continuousTimedTop(target.date, target.startTime)
      : ((startMinutes - TIMELINE_START * 60) / SLOT_MINUTES) * timelineSlotHeight;
    return {
      date: target.date,
      dayIndex: target.dayIndex,
      startMinutes,
      endMinutes,
      top,
      height: ((endMinutes - startMinutes) / SLOT_MINUTES) * timelineSlotHeight,
      ...timelineColumnBounds(columnWidth, target.dayIndex, multiTimedEndGap),
      committed: true as const,
    };
  }
  function dayDraft(event: React.MouseEvent<HTMLElement>) {
    const startTime = slotFromPointer(event.clientY, 0, event.clientX);
    const target =
      settings?.continuousCrossDayScroll !== false ? dailyTargetFromPointer(event.clientY) : { date: timelineDate };
    const startMinutes = timeToMinutes(startTime);
    const endMinutes = Math.min(startMinutes + 30, TIMELINE_END * 60);
    const canvasWidth = timelineCanvasRef.current?.clientWidth || 300;
    return {
      date: target.date,
      dayIndex: 0,
      startMinutes,
      endMinutes,
      top:
        settings?.continuousCrossDayScroll !== false
          ? continuousTimedTop(target.date, startTime)
          : timeBlockTop(startTime, dayStartHour),
      height: ((endMinutes - startMinutes) / SLOT_MINUTES) * timelineSlotHeight,
      ...timelineColumnBounds(canvasWidth, 0, dailyTimedEndGap),
      committed: true as const,
    };
  }
  function openSlot(event: React.MouseEvent<HTMLElement>, draft: NonNullable<DragCreateState>) {
    if (
      (event.target as Element).closest(".df-task-block,.df-suggestion,.df-drop-preview,.df-quick-schedule,button")
    )
      return;
    const { date, dayIndex } = draft,
      startTime = minutesToTime(draft.startMinutes);
    const { clientX: x, clientY: y } = event;
    const course = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".df-course-background")).find(
      (el) => {
        const r = el.getBoundingClientRect();
        return r.left <= x && r.right >= x && r.top <= y && r.bottom >= y;
      },
    );
    menus.open(event, (b) => {
      if (course) return b.readOnlyText(lang, course.innerText, copyText);
      const templates =
        extensionSnapshot.views
          .find((v) => v.timelinePresets)
          ?.timelinePresets?.resolve(data?.scheduleTemplates || [], lang) ||
        data?.scheduleTemplates ||
        [];
      const slotItems = b.buildTimelineSlotContextMenu({
        lang,
        date,
        startTime,
        templates,
        view: timelineView,
        candidates: ordinaryCandidates
          .filter((t) => canScheduleShelfTask(t, date))
          .slice(0, 8)
          .map((t) => ({
            ...t,
            minutes: taskDuration(t),
            color: projects.find((p) => p.id === t.projectId)?.color,
          })),
        run: (cmd, value) => {
          if (cmd === "new") setDragCreate(draft);
          if (cmd === "allDay")
            setAllDayQuickAdd({
              date,
              dayIndex,
              left: Math.max(8, Math.min(x, innerWidth - 308)),
              top: Math.max(8, Math.min(y, innerHeight - 220)),
              width: Math.min(300, innerWidth - 16),
            });
          if (cmd === "place" && value) commitShelfSchedule(value, date, startTime);
          const template = templates.find((t) => t.id === value);
          if (cmd === "template" && template) void applyTemplateToDate(date, b.readTemplatePeriods(template.slots));
          if (cmd === "now") goToNow();
          if (cmd === "view") changeTimelineView(value as TimelineView);
        },
      });
      if (compactLayout || productDemo) return slotItems;
      return [
        ...slotItems,
        { type: "separator" as const },
        ...b.buildTimelineCustomizeItems({ lang, layout, onUpdate: updateWorkspaceLayoutLazy, onCustomize: () => setToolbarEditing("timeline") }),
      ];
    });
  }
  const renderAllDayBlock = (task: Task) => (
    <AllDayBlock compactMenu={compactMenu && !menuBindings.portrait} resolvedUnfinished={isResolvedUnfinished(task)} engagementEnabled={engagementEnabled} key={task.id} task={task} dragging={drag?.source === "allDay" && drag.taskId === task.id} projectName={projectName(task)} projects={projects} onEdit={() => { if (!suppressBlockClickRef.current) openTaskEdit(task); }} onToggleDone={() => toggleTaskDone(task.id)} onProjectChange={(projectId) => updateTask(resolveOwningTask(task.id)?.id || task.id, { projectId: projectId || undefined })} onProjectColorChange={(projectId, color) => updateProject(projectId, { color })} onCreateProject={(title) => createProjectForTask(task.id, title)} onPointerDragStart={(event) => beginShelfDrag(event, task, "allDay")} lang={lang} />
  );
  const renderScheduledBlock = (task: Task, isPreview: boolean, style: CSSProperties, viewMode: "daily" | "3day" | "weekly", squeezedByCourse = false) => {
    const progressBlock = findProgressBlock(task.projectProgressBlockId);
    const progressResizeEdges = progressBlock ? { start: task.scheduledDate === progressBlock.scheduledDate, end: task.scheduledDate === (progressBlock.scheduledEndDate || progressBlock.scheduledDate) } : undefined;
    return (
    <TimeBlock showRange={inlineRange && resizePreview?.taskId === task.id} resolvedUnfinished={isResolvedUnfinished(task)} engagementEnabled={engagementEnabled} key={task.id} task={task} courseOverlap={!squeezedByCourse && !isEventDisplayTask(task) && hasCourseOverlap(task, courseBackgrounds)} preview={resizePreview?.taskId === task.id ? resizePreview : null} projectName={projectName(task)} projects={projects} hovered={hoveredBlock === task.id || resizePreview?.taskId === task.id} showResizeHint={resizeHintTaskId === resolveTimelineRecordId(task.id)} projectInteractive={compactMenu} onHover={setHoveredBlock} mouseOptimized={mobileExecution} onSelect={(event) => selectTimelineTask(task, event)} onEdit={() => {
    if (!suppressBlockClickRef.current) openTaskEdit(task);
    }} onDeleteProjectProgress={task.projectProgressBlockId ? () => runProjectProgressMutation({ kind: "delete", id: task.projectProgressBlockId! }) : undefined} onToggleDone={() => toggleTaskDone(task.id)} onTaskUpdate={(patch) => updateTask(resolveOwningTask(task.id)?.id || task.id, patch)} onProjectChange={(projectId) => updateTask(resolveOwningTask(task.id)?.id || task.id, { projectId: projectId || undefined })} onProjectColorChange={(projectId, color) => updateProject(projectId, { color })} onCreateProject={(title) => {
    createProjectForTask(task.id, title);
    }} onDragStart={(event) => beginBlockDrag(event, task)} onResizeStart={(event, edge) => beginBlockResize(event, task, edge)} resizeEdges={explicitVisibleTimeline.resizeEdges.get(task.id) || eventVisibleTimeline.resizeEdges.get(task.id) || progressResizeEdges}
    extraStyle={style}
    onAcceptPreview={isPreview ? () => acceptOnePreview(previewIdByClonedId.get(task.id)!) : undefined}
    onCancelPreview={isPreview ? () => cancelOnePreview(previewIdByClonedId.get(task.id)!) : undefined}
    viewMode={viewMode}
    lang={lang}
    dayStartHour={dayStartHour}
    hourHeight={timelineHourHeight}
    dragState={drag?.kind === "block" && drag.taskId === task.id ? "source-placeholder" : undefined}
    />
    );
  };
  const compactChat = !productPresentation && showAiLauncher && aiEnabled && <IconButton className="df-mobile-dock-action df-mobile-ai" label={t(lang, "fab.askNavo")} icon={<UiChatIcon />} aria-pressed={aiOpen} onClick={() => aiOpen ? closeWorkspaceChat() : setAiOpen(true)} />;
  const toastAction = toast?.action;
  const toastNotice = toast && !slotPreview && (
    <div key={toast.id} inert={toastClosing} data-motion-closing={toastClosing || undefined}
      className={toastAction ? "df-toast df-toast-undo" : "df-toast"} data-dock-task-feedback={dockFeedback || undefined} data-portrait-task-feedback={mobileExecution && !dockFeedback && (candidateFeedback || toastAction?.undo) || undefined}>
      <span className="df-toast-message" role="status">{toast.deletionId && <UiTrashIcon className="df-toast-delete-icon" size={15} />}{toast.message}</span>
      {toast.shift && <Button variant="text" onClick={() => { dismissToast(); toast.shift?.onClick(); }}>{toast.shift.label}</Button>}
      {toastAction && (toastAction.undo
        ? <span data-shortcut-tip={lang === "zh" ? "撤回上一步" : "Undo last action"} data-shortcut-keys="Ctrl/Cmd+Z" data-shortcut-id="undo-task-operation"><UndoButton onClick={() => { dismissToast(); toastAction.onClick(); }}>{toastAction.label}</UndoButton></span>
        : <Button variant="text" onClick={() => { toastAction.onClick(); dismissToast(); }}>{toastAction.label}</Button>)}
    </div>
  );

  const metricsProjectId = workspacePanel?.kind === "metrics" ? workspacePanel.id : undefined;
  const metricsProject = metricsProjectId ? projects.find((project) => project.id === metricsProjectId) : undefined;
  const metricsTitle = metricsProjectId
    ? (lang === "zh" ? "项目统计" : "Project metrics") + (metricsProject ? " · " + metricsProject.title : "")
    : lang === "zh" ? "指标" : "Metrics";
  const overlayPanelContent = aiOpen && workspaceChatPanel ? { key: "ai", children: aiPanel } : isOverlayPanelOpen && workspacePanel ? {
    key: [workspacePanel.kind, workspacePanel.kind === "timer" ? workspacePanel.owner : workspacePanel.id].join(":"),
    children: <>
      {habitPanel && habitsEnabled && (
        <Suspense fallback={<RightUtilityPanel label={lang === "zh" ? "习惯" : "Habits"} closeLabel={t(lang, "settings.close")} onClose={closeUtilityPanel}>
          <p role="status">{lang === "zh" ? "正在打开…" : "Opening…"}</p>
        </RightUtilityPanel>}>
          <HabitPanelLazy ref={habitPanelRef} recurrence={recurrence} mode={habitPanel} habitId={editingHabitId}
            draft={newHabitDraft} data={data} today={today} weekStartsOn={settings.weekStartsOn} lang={lang}
            onClose={() => { closeUtilityPanel(); setEditingHabitId(null); setNewHabitDraft(null); }}
            onEditHabit={openHabitDetail} onBack={openHabitOverview} onSave={saveHabitEdit}
            onArchive={toggleHabitArchive} onToggleDay={toggleHabitForDate} onDeleteHabit={deleteHabitPermanently}
            onCreateHabit={createHabit} onConvertTo={openHabitConvert} />
        </Suspense>
      )}
      {utilityPanel === "metrics" && metricsAvailable && <MetricsPanelShell label={metricsTitle} closeLabel={t(lang, "settings.close")} className="df-metrics-utility" onClose={() => closeUtilityPanel()}>
        <ModuleErrorBoundary lang={lang} moduleLabel={lang === "zh" ? "指标面板" : "Metrics"} resetKey="metrics">
          <Suspense fallback={<div className="df-shelf-loading" role="status">{lang === "zh" ? "正在打开…" : "Opening…"}</div>}>
            <PlanningViewLazy {...planningViewProps} viewMode="metrics" metricsProjectId={metricsProjectId} readingLibrary={!metricsProjectId && readingEnabled ? reading.library ?? undefined : undefined} tasks={tasks} analyticsScope={productDemo?undefined:authState?.user?.id||"preview"} dayStartTime={settings.dayStartTime} weekStartsOn={settings.weekStartsOn}
              metricsRangePreset={settings.metricsRangePreset} metricsGroupBy={settings.metricsGroupBy}
              metricsDisplayMetric={settings.metricsDisplayMetric} metricsIncludeHabits={settings.metricsIncludeHabits}
              metricsCompletionFilter={settings.metricsCompletionFilter} metricsCustomStart={settings.metricsCustomStart}
              metricsCustomEnd={settings.metricsCustomEnd} onMetricsSettingsChange={(patch) => void saveSettings(patch)} />
          </Suspense>
        </ModuleErrorBoundary>
      </MetricsPanelShell>}
      {utilityPanel && utilityPanel !== "metrics" && utilityPanel !== "extension" && settings && <ModuleErrorBoundary lang={lang} moduleLabel={lang === "zh" ? "设置" : "Settings"} resetKey={utilityPanel}><Suspense fallback={<SettingsLoading lang={lang} onClose={() => closeUtilityPanel()} />}><UtilityPanel gentleScope={productDemo ? undefined : loadedWorkspaceKeyRef.current} kind={utilityPanel} effectiveTheme={effectiveTheme} settings={settings} initialSection={settingsSectionTarget} compactLayout={compactLayout} data={data} isCurrentWorkspace={((key) => () => key === loadedWorkspaceKeyRef.current)(loadedWorkspaceKeyRef.current)} authEmail={authState?.user?.email || ""} readingLibrary={reading.library} readingBusy={reading.busy} onReadingLibraryChange={reading.mutate} onClose={() => closeUtilityPanel()} onRestartOnboarding={() => {
        closeUtilityPanel(() => {
          void saveSettings(ONBOARDING_START);
          setShelfViewId("");
          setFullscreen(false);
          setCandidatePanelCollapsed(false);
          setCandidateDrawerOpen(false);
          setCompactExecuteView(mobileExecution ? "schedule" : "tasks");
        });
      }} onSave={saveSettings} onSaveProfile={async (patch) => { await saveSettings(patch); await flushPendingSettings({ urgent: true }); }} onWidgetAction={handleWidgetAction} accountScope={layoutAccountScope} onCustomizeToolbar={compactLayout ? undefined : () => setToolbarEditing("toolbar")} onSaveData={saveData} onSaveOperation={saveTaskOperation} onClearChatHistory={() => { void saveData({ ...data, chat: [], aiConversations: [], activeAiConversationId: undefined }); setAiMessages([]); setActiveAiConversationId(""); setAiConversationListOpen(false); setAiMemoryNotice(""); }} onShowAbout={() => window.open(`https://navopath.com/changelog?lang=${lang}`, "_blank", "noopener,noreferrer")} onOpenNotifications={() => setNotificationCenterOpen(true)} onSignOut={authState?.mode === "cloud" && authState.user ? (() => void handleSignOut()) : undefined} onDeleteAccount={authState?.mode === "cloud" && authState.user ? (() => void handleDeleteAccount()) : undefined} onSyncNow={(direction) => handleSyncNow({ direction })} isManualSyncing={isManualSyncing} cloudLogin={!productDemo && !usesLocalPreview() ? cloudAuthForm(true) : undefined} checkCloudAvailability={checkCloudAvailability} offlineCopy={Boolean(window.plannerApi?.offlineWorkspaceAccount)} onOpenDeviceWorkspace={window.plannerApi?.offlineWorkspaceAccount ? () => void leaveOfflineAccountCopy() : undefined} onMergeDeviceWorkspace={!productDemo && !usesLocalPreview() && authState?.user ? () => void mergeDeviceWorkspace() : undefined} cloudReady={authState?.mode === "cloud" && Boolean(authState?.user)} accounts={accountRegistry.accounts} activeAccountId={authState?.mode === "cloud" && authState.user ? authState.user.id : accountRegistry.activeAccountId} cloudConfigured={!productDemo && !usesLocalPreview() && Boolean(authState?.configured || authState?.mode === "cloud")} accountSwitchBusy={accountBusy} onAddAccount={handleAddAccount} onSwitchAccount={handleSwitchAccount} onSwitchToLocalWorkspace={handleSwitchToLocalWorkspace} onSignOutAccount={handleSignOutAccount} onUpdateAccountMeta={handleUpdateAccountMeta} workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} onSwitchWorkspace={handleSwitchWorkspace} onCreateWorkspace={handleCreateWorkspace} onEditWorkspace={handleEditWorkspace} onDeleteWorkspace={handleDeleteWorkspace} settingsSavePhase={saveFeedback.settings} lang={lang} /></Suspense></ModuleErrorBoundary>}
      {utilityPanel === "extension" && activeExtensionPanel && <RightUtilityPanel focusOnOpen={activeExtensionPanel.nativeMode === "activity-history"} label={activeExtensionPanel.nativeMode === "activity-history" ? (lang === "zh" ? "活动历史" : "Activity history") : activeExtensionPanel.name} closeLabel={t(lang, "settings.close")} className="df-extension-utility" onClose={() => closeUtilityPanel()}>
        {activeExtensionPanel.nativeMode === "activity-history" ? <Suspense fallback={<div className="df-shelf-loading" role="status">{lang === "zh" ? "正在打开…" : "Opening…"}</div>}>
          <TaskOperationHistory
            operations={taskOperations}
            projects={projects}
            lang={lang}
            now={workspaceNow()}
            label={lang === "zh" ? "活动历史" : "Activity history"}
            onUndo={undoTaskOperation}
            historyHost={taskBatchHost}
          />
        </Suspense> : <div className="df-extension-page-content"><ExtensionMount contribution={activeExtensionPanel} lang={lang} /></div>}
      </RightUtilityPanel>}
      {focusOverlayMode && (
        <RightUtilityPanel label={focusPreset?.label[lang] || focusProvider?.label[lang] || (lang === "zh" ? "专注" : "Focus")} closeLabel={t(lang, "settings.close")} className="df-focus-utility" onClose={closeUtilityPanel}>
          <Suspense fallback={<div className="df-shelf-loading" role="status">{lang === "zh" ? "正在打开…" : "Opening…"}</div>}>
          <FocusTimerPanel
            lang={lang}
            mode={focusOverlayMode}
            modes={[...getTimerModes(), ...getFocusTimerPresets()]}
            onModeChange={chooseFocusMode}
            clock={focusClockDisplay}
            clockFont={normalizePomodoroClockFont(settings.extensionConfigs?.[POMODORO_EXTENSION_KEY]?.clockFont)}
            note={focusModeNote}
            task={focusTask}
            project={focusProject}
            onOpenTasks={() => closeUtilityPanel(revealTasks)}
            running={focusProvider ? Boolean(focusTick?.runtime.running) : timerRunning}
            canStart={Boolean(focusTask || focusProvider || timerTaskId)}
            canSave={focusIsPomodoro ? Boolean(focusSessionTaskId && focusElapsed > 0) : Boolean(timerTaskId)}
            canReset={focusIsPomodoro ? focusSessionStarted || Boolean(focusTaskChoice) : Boolean(timerTaskId || widgetTimerRuntime.unlinked || focusTaskChoice)}
            taskPicker={!focusIsPomodoro ? {
              taskChoice: focusTaskChoice,
              tasks,
              projects,
              onTaskChoice: setFocusTaskChoice,
              onCreateTask: async () => {
                const title = await dialog.prompt(lang === "zh" ? "添加任务" : "Add task", "", {
                  placeholder: lang === "zh" ? "任务名称" : "Task name",
                  confirmLabel: lang === "zh" ? "添加" : "Add",
                });
                if (title?.trim()) {
                  const taskId = widgetQuickAdd(title);
                  if (taskId && !timerTaskRef.current) setFocusTaskChoice(taskId);
                }
              },
            } : undefined}
            pomodoro={focusIsPomodoro && focusTick ? {
              runtime: focusTick.runtime,
              longBreakEvery: widgetTimerPreferences.longBreakEvery,
              started: focusSessionStarted,
              taskChoice: focusTaskChoice,
              tasks,
              projects,
              onTaskChoice: setFocusTaskChoice,
              onCreateTask: async () => {
                const title = await dialog.prompt(lang === "zh" ? "添加任务" : "Add task", "", {
                  placeholder: lang === "zh" ? "任务名称" : "Task name",
                  confirmLabel: lang === "zh" ? "添加" : "Add",
                });
                if (title?.trim()) {
                  const taskId = widgetQuickAdd(title);
                  if (taskId && resolvePomodoroSessionTaskId(widgetTimerRuntimeRef.current, timerTaskRef.current) === undefined) setFocusTaskChoice(taskId);
                }
              },
              onEnd: () => handleWidgetAction({ type: "finishPomodoro", save: false, startedAt: focusRuntime.pomodoroStartedAt }),
            } : undefined}
            onToggle={() => {
              if (focusIsPomodoro && !focusSessionStarted) handleWidgetAction({ type: "startPomodoro", taskId: focusTaskChoice });
              else if (focusProvider && !timerTaskId && focusTask && focusTaskChoice) {
                const now = Date.now();
                const isCountdown = focusOverlayMode === "countdown";
                const runtime = isCountdown
                  ? { ...createWidgetTimerRuntime("countdown", now, widgetTimerPreferences, now + widgetTimerPreferences.countdownSeconds * 1000), running: true, countdownTaskId: focusTask.id }
                  : { ...createWidgetTimerRuntime("stopwatch", now, widgetTimerPreferences), running: true };
                delete runtime.pausedAt;
                widgetManagesTaskTimerRef.current = isCountdown;
                widgetTimerAdvancedAtRef.current = now;
                widgetTimerRuntimeRef.current = runtime;
                setWidgetTimerRuntime(runtime);
                startTimer(focusTask.id);
              }
              else if (focusProvider) handleWidgetAction({ type: "toggleWidgetTimer" });
              else if (timerRunning) pauseTimer();
              else if (timerTaskId) resumeTimer();
              else if (focusTask) startTimer(focusTask.id);
            }}
            resuming={Boolean(timerTaskId || widgetTimerRuntime.unlinked)}
            onSave={() => {
              if (focusIsPomodoro) handleWidgetAction({ type: "finishPomodoro", save: true, startedAt: focusRuntime.pomodoroStartedAt });
              else stopAndSaveTimer();
            }}
            onReset={async () => {
              if (focusIsPomodoro) {
                if (focusSessionTaskId && focusElapsed > 0 && !await dialog.confirm(lang === "zh" ? "重置本轮计时？" : "Reset this session?", {
                  message: lang === "zh" ? "本轮尚未记录的专注用时会被清除。" : "Unsaved focus time from this session will be discarded.",
                  confirmLabel: lang === "zh" ? "重置" : "Reset",
                })) return;
                setFocusTaskChoice(undefined);
                handleWidgetAction({ type: "finishPomodoro", save: false, startedAt: focusRuntime.pomodoroStartedAt });
              } else {
                setFocusTaskChoice(undefined);
                if (focusProvider) handleWidgetAction({ type: "resetWidgetTimer", draft: widgetTimerPreferences });
                discardTimer();
              }
            }}
          />
          </Suspense>
        </RightUtilityPanel>
      )}
      {templateEditorView?.timelinePresets && (
        <RightUtilityPanel label={lang === "zh" ? "日程模板" : templateEditorView.name} closeLabel={t(lang, "settings.close")} className="df-template-utility" onClose={closeUtilityPanel}>
          <Suspense fallback={null}>
            <ScheduleTemplatePanel
              key={templateEditorView.id}
              active={scheduleTemplateOpen}
              lang={lang}
              today={today}
              weekStartsOn={settings.weekStartsOn}
              slotHeight={timelineSlotHeight}
              customTemplates={data.scheduleTemplates || []}
              editor={templateEditorView.timelinePresets}
              onEdit={async (edit) => {
                const current = dataRef.current;
                if (!current || workspacePanelRef.current?.id !== templateEditorView.id) return false;
                const next = templateEditorView.timelinePresets!.edit(current.scheduleTemplates ?? [], edit);
                if (!next) return false;
                await saveTaskOperation({ ...current, scheduleTemplates: next });
                return true;
              }}
              getIntervals={getTemplateIntervals}
              onApply={applyTemplateToDate}
              confirmDelete={(name) => dialog.confirm(lang === "zh" ? "删除「" + name + "」？" : "Delete “" + name + "”?", {
                confirmLabel: lang === "zh" ? "删除" : "Delete",
              })}
            />
          </Suspense>
        </RightUtilityPanel>
      )}
    </>,
  } : null;

  const saveStatusText = storageWriteError && authState?.mode !== "cloud"
    ? (lang === "zh" ? "本机存储写入失败" : "Local storage write failed")
    : isManualSyncing ? t(lang, "sync.syncing") : saveFeedbackLabel(savePhase, lang, authState?.mode === "cloud");
  const isOfflineCopy = Boolean(window.plannerApi?.offlineWorkspaceAccount);
  const activeWorkspaceNotice: "storage" | "safe-mode" | "offline" | null = productDemo
    ? null
    : storageWriteError
      ? "storage"
      : extensionSnapshot.safeMode
        ? "safe-mode"
        : isOfflineCopy && !offlineBannerDismissed
          ? "offline"
          : null;

  const announcementBanner = !productDemo ? (
    <Suspense fallback={null}><PlatformAnnouncement key={authState?.user?.id || "local"} owner={authState?.user?.id || "local"}
      history={settings?.dismissedAnnouncements} save={saveSettings} lang={lang} desktop={window.desktopApi?.isDesktop?.() === true} /></Suspense>
  ) : null;
  const workspaceSwitcherProps = {
    lang,
    isCloudMode: authState?.mode === "cloud" && Boolean(authState.user),
    cloudConfigured: !productDemo && !usesLocalPreview() && Boolean(authState?.configured || authState?.mode === "cloud"),
    accounts: accountRegistry.accounts,
    activeAccountId: activeCloudUserId ?? accountRegistry.activeAccountId,
    activeEmail: authState?.user?.email || "",
    workspaces,
    activeWorkspaceId,
    busy: accountBusy,
    onRefreshWorkspaces: refreshWorkspaces,
    onSwitchWorkspace: handleSwitchWorkspace,
    onCreateWorkspace: handleCreateWorkspace,
    onEditWorkspace: handleEditWorkspace,
    onDeleteWorkspace: handleDeleteWorkspace,
    onSwitchAccount: handleSwitchAccount,
    onSwitchToLocal: handleSwitchToLocalWorkspace,
    onOpenSettings: (anchor?: string) => openSettingsSection({ category: "account-data", anchor }),
  };

  const desktopTitlebar = window.desktopApi?.desktopChrome === "win" || window.desktopApi?.desktopChrome === "mac"
    ? window.desktopApi.desktopChrome
    : undefined;
  return (
    <WorkspaceMenus.Provider value={menuBindings}>
    <div onKeyDownCapture={event => {
      // Escape belongs to an open native picker, not the drawer behind it.
      // Let the browser dismiss the picker; only stop the app's bubbling hotkeys.
      if (event.key === "Escape" && event.target instanceof Element &&
          CSS.supports("selector(select:open)") && event.target.closest("select:open")) {
        event.stopPropagation();
      }
    }} className={`df-app${productDemo ? " product-demo-workspace" : ""} mode-execute theme-${effectiveTheme} type-${settings.typographyStyle || "editorial"}${fullscreen ? " is-timeline-fullscreen" : ""}${drag ? " is-dragging" : ""}${settings.taskBlockFill ? " task-block-fill" : ""}${aiOpen || isOverlayPanelOpen ? " is-mobile-sheet-open" : ""}${aiOpen && aiDocked && !workspaceChatPanel ? " is-ai-docked" : ""}${desktopDockSide ? " is-desktop-docked" : ""}${quickAddOpen ? " is-compact-quick-add-open" : ""}`} data-layout-ready={layoutReady ? "true" : undefined} data-desktop-titlebar={desktopTitlebar} data-workspace-customizing={toolbarEditing && !compactLayout || undefined} data-workspace-layout={workspaceLayout} data-return-peek={drag?.portraitReturn || undefined} data-ai-open={aiOpen || undefined} data-overlay-panel-open={isOverlayPanelOpen || undefined} data-inline-timeline-draft={inlineTimelineDraft ? "true" : undefined} data-phone-execution={mobileExecution ? "true" : undefined} data-side-workspace-open={mobileExecution && candidateDrawerOpen || undefined} data-mobile-placing={mobilePlacement ? "true" : undefined} data-product-feature={productAiPresentation ? "ai" : undefined} data-product-revealing={productAiPresentation && demoRevealing ? "true" : undefined} data-timeline-view={timelineView} data-task-block-fill={settings.taskBlockFill ? "true" : undefined} style={{ ...workspaceVars, "--timeline-slot-height": `${timelineSlotHeight}px`, "--timeline-hour-height": `${timelineHourHeight}px` } as CSSProperties}>
      {readingEnabled && <Suspense fallback={null}><ReadingRuntimeLazy key={readingAccount} account={readingAccount} pollOwner={ownsTimerClock} onChange={setReadingSnapshot} onActivity={recordWeReadActivity} /></Suspense>}
      {productAiPresentation && !demoGuideDismissed && !demoHasSchedule && !demoPresetBusy && <span className="df-product-click-guide" aria-hidden="true"><span className="df-product-click-guide-motion"><UiCursorIcon className="df-product-click-guide-cursor" size={32} /><UiPointingHandIcon className="df-product-click-guide-hand" size={32} /></span></span>}
      {(!compactLayout || productDemo) && <header className="df-header" data-navo-region="toolbar" data-toolbar-editing={toolbarEditing ? "true" : undefined} data-search-open={commandOpen ? "true" : undefined}>

        {productDemo?.navigation?.(<ProductIcon compact />) ?? (productDemo ? <div className="df-header-inner">
          <div className="df-brand">
            {brandControl}
          </div>
        </div> : <Suspense fallback={<div className="df-header-inner"><div className="df-brand">{brandControl}</div></div>}>
          <WorkspaceToolbar
            lang={lang}
            accountScope={layoutAccountScope}
            settings={settings}
            onSaveSettings={saveSettings}
            initialArea={toolbarEditing || "toolbar"}
            readingEnabled={readingEnabled}
            habitsEnabled={habitsEnabled}
            editing={Boolean(toolbarEditing) && !compactLayout}
            brandControl={(separate) => <Suspense fallback={brandControl}><AccountWorkspaceSwitcher {...workspaceSwitcherProps} brand={renderBrand} separate={separate} /></Suspense>}
            workspaceSwitcher={<Suspense fallback={null}><AccountWorkspaceSwitcher {...workspaceSwitcherProps} /></Suspense>}
            announcement={announcementBanner}
            saveStatusText={saveStatusText}
            savePhase={storageWriteError && authState?.mode !== "cloud" ? "retrying" : savePhase}
            notificationCount={proactiveNotifications.length}
            showNotificationBadge={showNotificationBadge}
            activeOwner={workspacePanel?.owner}
            historyActive={activeExtensionPanelId === coreHistoryView.id}
            widget={widgetEnabled ? window.desktopApi?.widget : undefined}
            onHistory={openTaskHistory}
            onOpenPage={openExtensionPage}
            onAddPlugins={() => openSettingsSection({ category: "plugins", anchor: "plugin-market" })}
            onPluginSettings={openPluginSettings}
            onOpenSearch={() => { setWorkspacePanelOpen("search", (open) => !open); setCommandQuery(""); }}
            searchOpen={commandOpen}
            searchQuery={commandQuery}
            onSearchQuery={setCommandQuery}
            onCloseSearch={() => setCommandOpen(false)}
            onSearchKeyDown={(event) => commandKeyHandlerRef.current?.(event)}
            onOpenNotifications={() => setWorkspacePanelOpen("notifications", (open) => !open)}
            onOpenSettings={() => openSettingsHome(true)}
            onEditingChange={setToolbarEditing}
          />
        </Suspense>)}
      </header>}
      <div className="df-header-fade" />
      {activeWorkspaceNotice && (
        <div className="df-workspace-status-strip" role="status" data-notice-kind={activeWorkspaceNotice}>
          {activeWorkspaceNotice === "storage" && (
            <>
              <span>{lang === "zh" ? "本机浏览器存储空间不足或不可用，刷新后修改可能丢失，请立即导出 JSON 备份。" : "Local browser storage is full or unavailable. Changes may not persist after reload — export a JSON backup."}</span>
              <div className="df-workspace-status-actions">
                <Button variant="secondary" onClick={() => openSettingsSection({ category: "account-data", anchor: "data-backup" })}>{lang === "zh" ? "数据与备份" : "Data & backup"}</Button>
              </div>
            </>
          )}
          {activeWorkspaceNotice === "safe-mode" && (
            <>
              <span>{lang === "zh" ? "插件受限模式已开启，已安装插件（如番茄钟、课表、看板等）暂时停用。" : "Restricted mode is on; installed plugins are temporarily paused."}</span>
              <div className="df-workspace-status-actions">
                <Button variant="primary" onClick={() => void extensionService.setSafeMode(false)}>{lang === "zh" ? "恢复插件" : "Resume plugins"}</Button>
                <Button variant="text" onClick={() => openSettingsSection({ category: "plugins", anchor: "plugins" })}>{lang === "zh" ? "管理插件" : "Manage plugins"}</Button>
              </div>
            </>
          )}
          {activeWorkspaceNotice === "offline" && (
            <>
              <span>{lang === "zh" ? "当前正在编辑离线副本，此副本的修改在重新登录时不会自动合并到云端。" : "Editing an offline copy. Changes here will not automatically merge when you sign back in."}</span>
              <div className="df-workspace-status-actions">
                <Button variant="secondary" onClick={() => openSettingsSection({ category: "account-data", anchor: "account" })}>{lang === "zh" ? "账户与同步" : "Account & sync"}</Button>
                <CloseButton label={lang === "zh" ? "收起提示" : "Dismiss notice"} onClick={() => setOfflineBannerDismissed(true)} />
              </div>
            </>
          )}
        </div>
      )}
      {compactLayout && quickAddPresence.present && <div className={`df-drawer-backdrop${quickAddPresence.closing ? " is-closing" : ""}`} onMouseDown={() => void closeMobileQuickAdd()} />}
      {compactLayout && quickAddPresence.present && (
        <Suspense fallback={null}><MobileQuickAddSheet
          closing={quickAddPresence.closing}
          lang={lang}
          showTaskExample={onboardingStep === "add"}
          kind={mobileQuickAddKind}
          kinds={!habitsEnabled ? ["task", "project"] : ["task", "project", "habit"]}
          title={quickTitle}
          projects={projects}
          projectId={quickProjectId}
          projectColor={quickProjectColor}
          habitMinutes={mobileQuickHabitMinutes}
          onTitleChange={setQuickTitle}
          onKindChange={(kind) => { setMobileQuickAddKind(kind); setQuickProjectOpen(false); }}
          onProjectChange={setQuickProjectId}
          onProjectColorChange={setQuickProjectColor}
          onHabitMinutesChange={setMobileQuickHabitMinutes}
          onClose={() => void closeMobileQuickAdd()}
          onMore={() => finishMobileQuickAdd(true)}
          onSubmit={(sample) => finishMobileQuickAdd(false, sample)}
        /></Suspense>
      )}
      <div id="df-portal-target" />
      <Suspense fallback={null}>
        {showGuide && onboardingStep === "add" && <OnboardingCue key="add" anchor={taskPaneVisible ? quickComposerRef : quickAddButtonRef}
          lang={lang} onClose={() => void saveSettings(ONBOARDING_DONE)}>
          {taskPaneVisible ? (lang === "zh" ? "输入第一条任务并添加" : "Type your first task and add it")
            : (lang === "zh" ? "添加第一条任务" : "Add your first task")}
        </OnboardingCue>}
        {showGuide && onboardingStep === "schedule" && onboardingTask && (guideRowVisible || !taskPaneVisible) && <OnboardingCue key={onboardingTask.id}
          anchor={guideRowVisible ? onboardingTaskRowRef : tasksGuideAnchor}
          followRow={guideRowVisible} lang={lang} onClose={() => void saveSettings(ONBOARDING_DONE)}>
          {guideRowVisible ? (lang === "zh"
            ? (mobileExecution
              ? "长按拖到时间轴，或点「安排」按钮选时间"
              : timelineView === "month"
                ? "拖到右侧日历格，或点右侧日历按钮安排时间"
                : "按住拖到右侧时间轴，或点右侧日历按钮安排时间")
            : (mobileExecution
              ? "Press and hold to drag onto the timeline, or tap Plan to schedule it"
              : timelineView === "month"
                ? "Drag this task onto a day, or click the calendar button to schedule it"
                : "Drag this task onto the timeline, or click the calendar button to schedule it"))
            : <Button variant="text" className="df-workspace-guide-action" onClick={revealTasks}>{lang === "zh" ? "打开任务列表" : "Open Tasks"}</Button>}
        </OnboardingCue>}
      </Suspense>
      {dialog.host}
      {!productDemo && (notificationCenterOpen || !workspacePanel) && <Suspense fallback={null}><ProactiveNotificationCenter
        gentle={{
          scope: loadedWorkspaceKeyRef.current,
          timerId: focusSessionTaskId ?? timerTaskId,
          onTask: task => { setNotificationCenterOpen(false); openTaskEdit(task); },
          onProject: project => { setNotificationCenterOpen(false); openProjectEdit(project); },
        }}
        noticeOwner={authState?.user?.id}
        announcements={settings?.dismissedAnnouncements}
        data={data}
        lang={lang}
        notifications={proactiveNotifications}
        open={notificationCenterOpen}
        onClose={() => setNotificationCenterOpen(false)}
        onDismiss={dismissProactiveNotification}
        onDismissAll={dismissProactiveNotifications}
        onOpenReview={(notification) => void openDailyReviewNotification(notification)}
        onOpenUnfinished={(notification) => { setNotificationCenterOpen(false); setUnfinishedNotification(notification); }}
        onSaveData={(next) => void saveTaskOperation(next)}
      /></Suspense>}
      {unfinishedNotification && <Suspense fallback={null}><UnfinishedTasksDialog
        notification={unfinishedNotification}
        data={data}
        lang={lang}
        aiAvailable={Boolean(!settings.hideAi && authState?.mode === "cloud" && authState.user)}
        onClose={() => setUnfinishedNotification(null)}
        onSaveData={(next) => void saveTaskOperation(next)}
        onOpenAi={openUnfinishedAi}
        onDismiss={dismissProactiveNotification}
      /></Suspense>}

        <ExecutionSplitLayout taskPaneSide={effectiveTaskPaneSide} className={`${narrowSplitLayout && !mobileExecution ? "shelf-timeline-split " : ""}${candidatePanelCollapsed ? "candidate-collapsed" : ""}${fullscreen ? " fullscreen" : ""}${simpleView ? " simple-view" : ""}${resizingCandidatePanel ? " is-resizing-candidate" : ""}`} style={candidatePanelCollapsed || savedSidebarWidth || (isOverlayPanelOpen && overlaySidebarWidth !== null) ? {
          ...(candidatePanelCollapsed || savedSidebarWidth ? { "--df-candidate-width": candidatePanelCollapsed ? "44px" : `${savedSidebarWidth}px` } : {}),
          ...(isOverlayPanelOpen && !candidatePanelCollapsed && overlaySidebarWidth !== null ? { "--df-candidate-overlay-width": `${overlaySidebarWidth}px` } : {}),
        } as CSSProperties : undefined}>
          {!productAiPresentation && <div className="df-compact-execute-controls">
            {compactLayout && !productPresentation && <div className="df-compact-brand" inert={compactLayout && compactOverlayOpen}>
              {mobileExecution && brandControl}
              {!productDemo && (
                <Suspense fallback={null}>
                  <AccountWorkspaceSwitcher compact {...workspaceSwitcherProps} />
                </Suspense>
              )}
            </div>}
            {compactLayout && announcementBanner}
            {compactLayout && !productDemo && <span className="df-workspace-save-feedback df-compact-save-feedback" role="status" data-save-phase={storageWriteError && authState?.mode !== "cloud" ? "retrying" : savePhase}>{saveStatusText}</span>}
            {!mobileExecution && !narrowSplitLayout && <nav className="df-compact-execute-tabs" inert={compactLayout && compactToolbarBlocked} aria-label={lang === "zh" ? "执行视图" : "Execute view"}>
              <button
                className={`active ${compactExecuteView === "schedule" ? "schedule-state" : "tasks-state"}`}
                aria-label={compactExecuteView === "tasks" ? (lang === "zh" ? "日程" : "Schedule") : (lang === "zh" ? "任务" : "Tasks")}
                aria-pressed={compactExecuteView === "schedule"}
                onClick={() => setCompactExecuteView((view) => view === "tasks" ? "schedule" : "tasks")}
              >
                <span className="df-compact-mode-label tasks-label" aria-hidden="true">{lang === "zh" ? "任务" : "Tasks"}</span>
                <span className="df-compact-mode-label schedule-label" aria-hidden="true">{lang === "zh" ? "日程" : "Schedule"}</span>
                <span className="df-compact-mode-logo" aria-hidden="true"><ProductIcon compact /></span>
              </button>
            </nav>}
            {(() => {
                const date = new Date(`${timelineWindowAnchorDate}T00:00:00`);
                const dateContents = timelineView === "month" ? (
                  <strong>{date.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { month: "short" })}</strong>
                ) : (
                  <><strong>{date.getDate()}</strong><span>{weekdayName(lang, date.getDay()).replace(/^周/, "")}</span></>
                );
                const dateControl = productPresentation || compactTasksActive ? (
                  <div className="df-compact-date-display is-readonly" inert={compactLayout && compactToolbarBlocked} aria-label={lang === "zh" ? "当前日期" : "Current date"}>{dateContents}</div>
                ) : (
                  <button
                    type="button"
                    className="df-compact-date-display df-compact-date-picker-trigger"
                    inert={compactLayout && compactToolbarBlocked}
                    aria-expanded={mobileDatePickerOpen}
                    aria-label={lang === "zh" ? "打开日期快选" : "Open quick date picker"}
                    onClick={toggleTimelineDatePicker}
                  >
                    {dateContents}
                    <UiChevronDownIcon className={`df-date-title-chevron${mobileDatePickerOpen ? " open" : ""}`} size={14} />
                  </button>
                );
                return narrowSplitLayout && !mobileExecution
                  ? <div className="df-compact-date-position">{dateControl}</div>
                  : dateControl;
              })()}
            {compactExecuteView === "schedule" && !productPresentation && (
              <>
              <nav className="df-compact-calendar-tabs" inert={compactLayout && compactToolbarBlocked} aria-label={t(lang, "timeline.switchView")}>
                <button className="df-compact-date-arrow" aria-label={t(lang, "timeline.prevSegment")} onClick={() => shiftTimeline(-1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m9.5 3-5 5 5 5" /></svg></button>
                <button className="df-compact-date-arrow" aria-label={t(lang, "timeline.nextSegment")} onClick={() => shiftTimeline(1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6.5 3 5 5-5 5" /></svg></button>
                <label className="active df-compact-view-trigger df-ios-native-select">
                  <span>{viewLabel(lang, timelineView)}</span>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
                  <select
                    aria-label={t(lang, "timeline.switchView")}
                    onPointerEnter={preloadMonthView} onFocus={preloadMonthView}
                    value={timelineView}
                    onChange={(event) => changeTimelineView(event.target.value as TimelineView)}
                  >
                    {(["daily", "3day", "weekly", "month"] as TimelineView[]).map((view) => (
                      <option key={view} value={view}>{viewLabel(lang, view)}</option>
                    ))}
                  </select>
                </label>
              </nav>
              </>
            )}
          </div>}
          {compactLayout && compactExecuteView === "schedule" && timelineDatePicker}
          {drag?.portraitReturn && <div data-portrait-return-target="" data-hovered={drag.overReturn || undefined} className="df-portrait-return-rail">
            <span aria-hidden="true">‹</span><span>{lang === "zh" ? "移回任务区" : "Back to tasks"}</span>
          </div>}
          <CandidatePanelShell
            panelRef={candidatePanelRef}
            ariaLabel={mobileExecution ? (lang === "zh" ? "待安排任务" : "Tasks to schedule") : undefined}
            className={`${mobileExecution ? `is-mobile-candidates ${candidateDrawerOpen ? "compact-active" : "compact-inactive"}` : productAiPresentation || narrowSplitLayout || compactExecuteView === "tasks" ? "compact-active" : "compact-inactive"}${!mobileExecution && candidatePanelCollapsed ? " collapsed" : ""}${!mobileExecution && fullscreen ? " hidden" : ""}${candidateDropActive ? " drop-active" : ""}`}
            style={!mobileExecution && candidatePanelCollapsed ? { position: "relative", zIndex: 2, pointerEvents: "auto" } : undefined}
            ariaHidden={mobileExecution ? !candidateDrawerOpen : !productAiPresentation && !narrowSplitLayout && compactLayout && compactExecuteView !== "tasks"}
            inert={candidatesFoldedForOverlay || (isOverlayPanelOpen && overlayFillsWorkspace) || (mobileExecution && !candidateDrawerOpen)}
            onPointerDown={(event) => {
              if (compactLayout || candidatePanelCollapsed || event.button) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const edgeDistance = isRightTaskPane ? event.clientX - rect.left : rect.right - event.clientX;
              if (edgeDistance > 18) return;
              startCandidatePanelResize(event);
            }}
            onContextMenu={(event) => {
              if (compactLayout || productDemo) return;
              const target = event.target as Element;
              if (target.closest('[data-select-scope], .df-project-group-header, input, textarea, select, [contenteditable="true"]')) return;
              menus.open(event, (b) => b.buildTaskPaneRegionMenu({
                lang,
                layout,
                readingEnabled,
                habitsEnabled,
                groups: extensionSnapshot.taskGroups,
                onUpdate: updateWorkspaceLayoutLazy,
                onCustomize: () => setToolbarEditing("tasks"),
              }));
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
            event.preventDefault();
            const taskId = drag?.taskId || event.dataTransfer.getData("taskId");
            if (taskId && !isEventDisplayTask(taskId)) returnTimelineTaskToCandidates(taskId, today);
          }}>
            {!mobileExecution && candidatePanelCollapsed ? (
              <div className="df-candidate-collapsed-strip">
                <button ref={candidateExpandRef} className="df-candidate-expand-btn" data-shortcut-tip={t(lang, "candidate.expand")} data-shortcut-keys={"\\"} data-shortcut-id="toggle-sidebar" aria-label={t(lang, "candidate.expand")} onClick={() => {
                  setCandidatePanelCollapsed(false);
                }}>{isRightTaskPane ? "\u25C0" : "\u25B6"}</button>
                <span className="df-candidate-collapsed-label">{term(lang, "todayCandidates")}</span>
                <div className="df-candidate-collapsed-actions">
                  <button className={`df-candidate-strip-btn${fullscreen ? " active" : ""}`} data-shortcut-tip={t(lang, "candidate.fullscreen")} data-shortcut-keys="Z" data-shortcut-id="toggle-fullscreen" aria-label={t(lang, "candidate.fullscreen")} onClick={() => setFullscreen((value) => !value)}>⛶</button>
                </div>
              </div>
            ) : (
              <>
            <CandidatePanelHeader
              title={
                <button ref={shelfTitleRef} type="button" className="df-shelf-title-button" aria-label={switchViewsLabel} aria-expanded={shelfMenuOpen} onClick={() => setShelfMenuOpen((open) => !open)}>
                  <span>{shelfView ? candidateViewName(shelfView, lang) : shelfTitle}{usesLocalPreview() && !productDemo && !shelfView && <small className="df-preview-label">{lang === "zh" ? "示例" : "Demo"}</small>}</span><UiChevronDownIcon size={15} />
                </button>
              }
              actions={<>
                {activeFilter && <IconButton icon={<UiPencilIcon size={15} />} label={lang === "zh" ? "编辑筛选" : "Edit filter"} onClick={() => setEditor(activeFilter)} />}
                {!compactLayout && shelfTreeOpen ? <>
                  <span ref={setProjectFilterAnchor} className="df-project-filter-anchor" />
                  {!productDemo && <IconButton icon={<UiPlusIcon size={17} />} label={lang === "zh" ? "新建项目" : "New project"} onClick={() => openAdd("project")} />}
                </> : <>
                <Suspense fallback={null}><TaskPaneActions
                  canShowScheduled={!activeFilter && !shelfTreeOpen}
                  {...{ showScheduledCandidates, setShowScheduledCandidates, shelfMoreRef, shelfMoreOpen, setShelfMoreOpen }}
                  layout={layout?.taskPaneLayout} shelfView={shelfView} productDemo={!!productDemo}
                  preview={schedulePreviews.length > 0} right={isRightTaskPane}
                  collapse={canCollapseCandidatePanel ? () => { setCandidatePanelCollapsed(true); setFullscreen(false); } : undefined}
                  {...{ lang, compactLayout, groupByProject, setGroupByProject, showCompletedCandidates, setShowCompletedCandidates, aiEnabled, productAiPresentation, demoHasSchedule, demoPresetBusy, autoScheduleState, drawerOpen, demoTodayTasks, setAiPlanMenuOpen, runProductDemoPreset, planMyDay, acceptAllPreviews, cancelAutoSchedule, aiPlanMenuOpen, dailyCapacityRisk, aiPlanPrefs, setAiPlanPrefs, openDailyAiPrompt }}
                /></Suspense>
                {compactLayout && !productDemo && <IconButton className="df-candidate-header-icon" icon={<UiSearchIcon size={17} />} label={lang === "zh" ? "搜索任务" : "Search tasks"} onClick={() => { setCommandQuery(""); setCommandOpen(true); }} />}
                </>}
              </>
            }
            />
            {shelfMoreOpen && <Suspense fallback={null}><ShelfOptions
              lang={lang} shelfMoreRef={shelfMoreRef} close={() => setShelfMoreOpen(false)} compactLayout={compactLayout}
              customize={() => setToolbarEditing("tasks")} editable={!productDemo} shelfTreeOpen={shelfTreeOpen} shelfView={!!shelfView} openQuickTaskAdd={openQuickTaskAdd}
              setProjectFilterAnchor={setProjectFilterAnchor} addProject={() => openAdd("project")}
              groupByProject={groupByProject} setGroupByProject={setGroupByProject}
              showCompletedCandidates={showCompletedCandidates} setShowCompletedCandidates={setShowCompletedCandidates}
              canShowScheduled={!activeFilter} showScheduledCandidates={showScheduledCandidates} setShowScheduledCandidates={setShowScheduledCandidates}
              readingEnabled={readingEnabled} habitsEnabled={habitsEnabled} pluginGroups={extensionSnapshot.taskGroups}
              resolvedLayout={layout}
              onUpdateLayout={updateWorkspaceLayoutLazy}
              preview={schedulePreviews.length > 0 && autoScheduleState === "preview"} acceptAllPreviews={acceptAllPreviews} cancelAutoSchedule={cancelAutoSchedule}
              groups={compactLayout && groupByProject && !shelfView ? groupCandidates(ordinaryCandidates) : []}
              busy={autoScheduleState === "generating" || autoScheduleState === "committing"} plan={tasks => void planMyDay(undefined, tasks)}
              projects={projects} canCollapseCandidatePanel={canCollapseCandidatePanel} isRightTaskPane={isRightTaskPane}
              collapse={() => { setCandidatePanelCollapsed(true); setFullscreen(false); }}
            /></Suspense>}
            {shelfMenuOpen && <Suspense fallback={null}><FilterChoices lang={lang} filters={filters} intent={shelfView || activeFilter ? undefined : intent} activeFilter={activeFilter}
              anchor={shelfTitleRef} label={switchViewsLabel} views={shelfViews} selected={shelfViewId} name={candidateViewName}
              preload={preloadPlanningView} onView={selectShelfView} onClose={() => setShelfMenuOpen(false)}
              onSelect={(key, id = "") => { setFilterId(id); setIntent(key); selectShelfView(""); }}
              onEdit={filter => { setShelfMenuOpen(false); setEditor(filter); }} /></Suspense>}
            {candidateDropActive && (
              <div className="df-candidate-return-hint" role="status">
                {lang === "zh" ? "松手后移回任务" : "Release to return to Tasks"}
              </div>
            )}
            {(schedulePreviews.length > 0 || scheduleUnscheduled.length > 0) && (
              <div className="df-ai-plan-feedback" role="status">
                {schedulePreviews.length > 0 && <><span className="df-ai-plan-summary">{t(lang, "timeline.previewPlan").replace("X", String(schedulePreviews.length))}</span>{compactLayout && <div className="df-ai-plan-mobile-preview">{schedulePreviews.slice(0, 4).map((preview) => <button key={preview.id} type="button" onClick={() => { if (mobileExecution) closeCandidateDrawer(); setCompactExecuteView("schedule"); setPendingTimelineFocus({ date: preview.scheduledDate, startTime: preview.scheduledStart, source: "autoschedule" }); }}><strong>{preview.title}</strong><small>{preview.scheduledDate} · {preview.scheduledStart}–{preview.scheduledEnd}</small></button>)}</div>}</>}
                {scheduleUnscheduled.length > 0 && <details className="df-ai-plan-unscheduled">
                  <summary>{lang === "zh" ? `${scheduleUnscheduled.length} 项暂未安排` : `${scheduleUnscheduled.length} not scheduled`}</summary>
                  {scheduleUnscheduled.map((item) => <div key={item.taskId} className="df-ai-plan-unscheduled-item">
                    <span><strong>{item.title}</strong><small>{item.reason}</small></span>
                    <span className="df-ai-plan-unscheduled-actions">{(item.actions || []).map((action) => <button key={action} type="button" onClick={() => handleUnscheduledAction(item, action)}>{action === "shorten" ? (lang === "zh" ? "缩短" : "Shorten") : action === "split" ? (lang === "zh" ? "拆分" : "Split") : (lang === "zh" ? "移至下一天" : "Next day")}</button>)}</span>
                  </div>)}
                </details>}
              </div>
            )}
            {editor !== undefined && <Suspense fallback={null}><TaskFilterModal lang={lang} projects={projects} filter={editor ?? undefined}
              filters={filters} activeId={filterId} onClose={() => setEditor(undefined)} onSave={(next, id) => {
                void saveSettings({ savedTaskFilters: next });
                if (id !== undefined) {
                  setFilterId(id);
                  setIntent("all");
                  selectShelfView("");
                }
                setEditor(undefined);
              }} /></Suspense>}
            <Activity mode={shelfView ? "hidden" : "visible"}>
            <div className="df-candidate-list" data-shelf-scroll="candidates" inert={productAiPresentation && demoPresetBusy ? true : undefined}
              onScroll={mobileExecution ? ({ currentTarget: list }) => {
                candidateListAtEnd.current = list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
              } : undefined}>
              <Suspense fallback={layout?.taskPaneLayout?.hiddenSections?.includes("ordinary") ? null : renderOrdinaryCandidates(ordinaryCandidates)}>
                <PluginTaskGroupsLazy groups={productDemo ? undefined : extensionSnapshot.taskGroups}
                  editing={!!toolbarEditing} layout={layout?.taskPaneLayout} candidates={ordinaryCandidates} revision={tasks} lang={lang}
                  dragging={!!drag} renderOrdinary={renderOrdinaryCandidates} renderTask={renderCandidateTask}
                  intent={layout?.showIntentFilterBar === true && !shelfView && !productDemo && <Suspense fallback={null}><DailyIntentTabs lang={lang} active={activeIntent} target={intentDrop} onSelect={key => { setFilterId(""); setIntent(key); }} /></Suspense>}
                  reading={readingEnabled && (showDailyGroups || readingCandidates.length > 0) && (
                <Suspense fallback={null}><ReadingTaskGroupLazy library={reading.library} busy={reading.busy} error={reading.error} lang={lang} count={readingCandidates.length} onOpenLibrary={readingView ? openReading : undefined} onCreateTask={createReadingTask}>
                  {readingCandidates.map(renderCandidateTask)}
                </ReadingTaskGroupLazy></Suspense>
              )}
                  habits={showDailyGroups && habitsEnabled && shouldShowHabitCandidates({ ...settings, featureHabitsEnabled: true }) && (
                <Suspense fallback={null}><HabitCandidateCard onArchive={id=>toggleHabitArchive(id,true)} onConvert={openHabitConvert}
                  recurrence={recurrence}
                  habits={habits}
                  projects={projects}
                  habitDailyStates={habitDailyStates}
                  today={today}
                  lang={lang}
                  onToggle={toggleHabitDaily}
                  onSchedule={scheduleHabitAt}
                  onPointerDragStart={beginHabitDrag}
                  onFocusScheduled={focusHabitSchedule}
                  onEditHabit={openHabitDetail}
                  onOpenOverview={openHabitOverview}
                  onCreateHabit={createHabit}
                  isClickSuppressed={() => suppressBlockClickRef.current}
                  draggedHabitId={drag?.source === "candidate" ? drag.taskId : null}
                /></Suspense>
              )}
                />
              </Suspense>
              {productDemo && !productDemo.story && !productAiPresentation && <aside className="df-product-notes"><p>{lang === "zh" ? "从任务中挑选，再放进时间轴。" : "Pick a candidate and give it time on the timeline."}</p><p>{lang === "zh" ? "一天有变化，安排也可以调整。" : "Adjust the plan as your day changes."}</p></aside>}
            </div>
            {productAiPresentation ? demoAiControls : (compactLayout || !layout?.taskPaneLayout?.hideQuickAdd) && <form ref={quickComposerRef} className="df-quick-add" onSubmit={(event) => {
              event.preventDefault();
              quickAddTask();
            }}>
              <input ref={quickExampleRef} aria-label={lang === "zh" ? "任务名称" : "Task name"} value={quickTitle} onChange={(event) => setQuickTitle(event.target.value)} placeholder={t(lang, "candidate.addPlaceholder")} />
              <Suspense fallback={null}><QuickProjectPicker
                projects={projects}
                value={quickProjectId}
                open={quickProjectOpen}
                newTitle={quickProjectTitle}
                newColor={quickProjectColor}
                onOpenChange={setQuickProjectOpen}
                onChange={setQuickProjectId}
                onTitleChange={setQuickProjectTitle}
                onColorChange={setQuickProjectColor}
                onProjectColorChange={(projectId, color) => updateProject(projectId, { color })}
                onCreate={createQuickProject}
                lang={lang}
              /></Suspense>
              <button className="df-quick-add-submit" type="submit" aria-label={t(lang, "candidate.add")} disabled={!quickTitle.trim() && onboardingStep !== "add"}>
                {t(lang, "candidate.add")}
              </button>
            </form>}
            </Activity>
            {shelfView && !shelfTreeOpen && (
              <div className="df-shelf-scroll" data-shelf-scroll="views">
                <ModuleErrorBoundary lang={lang} moduleLabel={shelfView.name || (lang === "zh" ? "任务视图" : "Task view")} resetKey={shelfView.id}>
                  <Suspense fallback={<div className="df-shelf-loading" role="status">{(lang === "zh" ? "正在打开…" : "Opening…")}</div>}>
                    {shelfView.owner === "official:reading" && readingEnabled
                        ? <ReadingShelfLazy account={readingAccount} library={reading.library} busy={reading.busy} error={reading.error} lang={lang} onCreateTask={createReadingTask} mutate={reading.mutate} tasks={tasks} entries={data.timeEntries || []} engagementEnabled={engagementEnabled} showUndoToast={showUndoToast} showToast={showToast} onOpenSettings={() => openSettingsSection({ category: "plugins", pluginOwner: "official:reading", anchor: "reading-weread" })} />
                        : shelfView.nativeMode && shelfView.nativeMode !== "activity-history"
                        ? <PlanningViewLazy {...planningViewProps} {...scheduleViewProps} viewMode={shelfView.nativeMode} taskList={shelfView.taskList} taskBoard={shelfView.taskBoard} tasks={visibleCandidates} showCompleted={showCompletedCandidates} />
                        : <ExtensionMount contribution={shelfView} lang={lang} />}
                  </Suspense>
                </ModuleErrorBoundary>
              </div>
            )}
            {shelfTreeOpen && (
              <div className="df-shelf-scroll" data-shelf-scroll="projects">
                <ModuleErrorBoundary lang={lang} moduleLabel={lang === "zh" ? "规划视图" : "Planning"} resetKey="tree">
                  <Suspense fallback={<div className="df-shelf-loading" role="status">{(lang === "zh" ? "正在打开…" : "Opening…")}</div>}>
                    <PlanningViewLazy {...planningViewProps} {...scheduleViewProps} viewMode="tree" tasks={tasks}
                      session={planningSessionRef} filterAnchor={projectFilterAnchor} focusTaskId={planningFocusTaskId}
                      onFocusHandled={() => setPlanningFocusTaskId(null)} demo={Boolean(productDemo)}
                      referenceDate={productDemo?.date} presentationNote={productDemo?.story} />
                  </Suspense>
                </ModuleErrorBoundary>
              </div>
            )}
            {!productAiPresentation && <span className="df-candidate-resize-zone" aria-hidden="true" onPointerDown={startCandidatePanelResize} />}
              </>
            )}
            {dockFeedback && toastNotice}
          </CandidatePanelShell>
          {productAiPresentation ? <Suspense fallback={null}><ProductStorySlot feature="ai"><div className="df-product-ai-intro" role="status" aria-live="polite" aria-atomic="true">
            <h1>{demoRevealing ? (lang === "zh" ? "一步一步，\n各就各位。" : "Step by step.\nInto place.") : demoPresetBusy ? (lang === "zh" ? "正在为今天\n留出时间。" : "Making room\nfor your day.") : demoHasSchedule ? (lang === "zh" ? "一天有了\n自己的节奏。" : "A day with\nroom to breathe.") : (lang === "zh" ? "点一下，\n安排一整天。" : "Try one click.\nPlan your day.")}</h1>
            <p id="product-ai-start-guide">{demoRevealing ? (lang === "zh" ? "从上午到傍晚，每项任务都有自己的位置。" : "From morning to evening, each task finds its time.") : demoPresetBusy ? (lang === "zh" ? "让任务、休息和生活，都有自己的时间。" : "Make room for tasks, breaks and everyday life.") : demoHasSchedule ? (lang === "zh" ? "午餐与休息也在计划里。你还可以调整任务，或试试改期与撤回。" : "Lunch and breaks belong here, too. Adjust a task, reschedule it, or undo.") : <>{lang === "zh" ? "点击左侧「任务」右上角的 " : "Click the pulsing "}<UiSparklesIcon /><strong>{lang === "zh" ? "AI 安排按钮" : "AI scheduling icon"}</strong>{lang === "zh" ? "，体验一次示例安排。" : " at the top right of Tasks to try the example."}</>}</p>
            {demoPresetBusy && !demoRevealing && !demoHasSchedule && <div className="df-product-ai-arranging-notes"><p>{lang === "zh" ? "按任务估时留出完整时段，减少来回切换。" : "Give each task enough time, with fewer switches."}</p><p>{lang === "zh" ? "午餐与休息也排进去，计划才跟得上生活。" : "Lunch and breaks belong in the plan, too."}</p><p>{lang === "zh" ? "安排好后，仍可调整时间、改期或撤回。" : "Then adjust the time, move a task, or undo."}</p></div>}
          </div></ProductStorySlot></Suspense> : productDemo?.story}
          <section
            inert={isOverlayPanelOpen && overlayFillsWorkspace}
            onPointerDownCapture={(event) => {
              mobileTapRef.current = { x: event.clientX, y: event.clientY, moved: false };
            }}
            onPointerMoveCapture={(event) => {
              if (Math.hypot(event.clientX - mobileTapRef.current.x, event.clientY - mobileTapRef.current.y) > 8) mobileTapRef.current.moved = true;
            }}
            className={`df-timeline-panel${compactTimelineActive ? " compact-active" : " compact-inactive"}`}
            aria-hidden={compactLayout && !compactTimelineActive}
            id="df-execute-timeline"
            data-navo-region="timeline-pane"
            onContextMenu={(event) => {
              if (!event.defaultPrevented && !compactLayout) openTimelineCustomizeMenu(event);
            }}
            data-cross-day-scroll={settings.continuousCrossDayScroll !== false ? "true" : "false"}
            onWheelCapture={handleTimelinePanelWheel}
          >

            <div className="df-timeline-body">
              {slotPreview && !inlineRange && <div className="df-schedule-feedback" role="status">
                <strong>{slotTime}–{slotPreview.task.scheduledEnd} · {formatMinutes(slotDuration)}</strong>
                {slotPreview.overlap && (() => {
                  const { first, count, overlap, next } = slotPreview.overlap;
                  const nextTime = (next >= 1440 ? addDays(slotDate, Math.floor(next / 1440)).slice(5) + " " : "") + minutesToTime(next % 1440);
                  return <span>{lang === "zh"
                    ? (count === 1 ? "与「" + first + "」重叠 " + overlap + " 分钟" : "与 " + count + " 项安排重叠") + " · 可改至 " + nextTime
                    : (count === 1 ? "Overlaps " + first + " by " + overlap + " min" : "Overlaps " + count + " items") + " · Free at " + nextTime}</span>;
                })()}
              </div>}
              {!productPresentation && !compactLayout && !hiddenControls?.includes("date-arrows") && <>
                <button disabled={isOverlayPanelOpen && overlayFillsWorkspace} className="df-date-arrow left" aria-label={t(lang, "timeline.prevSegment")} data-shortcut-tip={t(lang, "timeline.prevSegment")} data-shortcut-keys="J" data-shortcut-id="previous-date" onClick={() => shiftTimeline(-1)}>‹</button>
                <button disabled={isOverlayPanelOpen} className="df-date-arrow right" aria-label={t(lang, "timeline.nextSegment")} data-shortcut-tip={t(lang, "timeline.nextSegment")} data-shortcut-keys="K" data-shortcut-id="next-date" onClick={() => shiftTimeline(1)}>›</button>
              </>}
              <div className="df-timeline-content">
                {coursePending && !courseBackgroundsInView && !drag && !dragCreate && <p className="df-timeline-empty-note" role="status">
                  {lang === "zh" ? "正在加载课表…" : "Loading timetable…"}
                </p>}
                {timelineEmpty && !drag && !dragCreate && <p className="df-timeline-empty-note">
                  {timelineView !== "daily" ? (lang === "zh" ? "这段时间还没有任务" : "No tasks in this period")
                    : timelineWindowAnchorDate === today ? (lang === "zh" ? "今天还没有任务" : "No tasks today")
                    : (lang === "zh" ? "这一天还没有任务" : "No tasks on this day")}
                  {taskPaneVisible && timelineView !== "month" && onboardingStep !== "schedule" &&
                    (lang === "zh" ? "，拖动任务到这里添加" : ". Drag a task here to add it.")}
                </p>}
                {fullscreen && (
                  <button
                    className="df-exit-fullscreen-btn"
                    type="button"
                    aria-label={lang === "zh" ? "退出全屏" : "Exit Fullscreen"}
                    data-shortcut-tip={lang === "zh" ? "退出全屏" : "Exit Fullscreen"}
                    data-shortcut-keys="Z"
                    data-shortcut-id="toggle-fullscreen"
                    onClick={() => setFullscreen(false)}
                  >
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" />
                    </svg>
                  </button>
                )}
                {(timelineView === "3day" || timelineView === "weekly") ? (() => {
                  const threeDates = getVisibleDays(timelineView === "weekly" ? "weekly" : "3day", timelineWindowAnchorDate);
                  const weekdayShort = lang === "zh" ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
                  const canvasHeight = continuousTimelineEnabled ? dailyTimelineCanvasHeight : ((TIMELINE_END - TIMELINE_START) * 60 / SLOT_MINUTES) * timelineSlotHeight;
                  const slotCount = continuousTimelineEnabled ? dailyTimelineSlotCount : ((TIMELINE_END - TIMELINE_START) * 60 / SLOT_MINUTES) + 1;
                  const multiDayScheduledTasks = scheduledTasks;
                  const taskByDisplayId = new Map(scheduledTasks.map(item => [item.id, item]));
                  return (
                    <div className={`df-timeline-3day ${timelineView === "weekly" ? "df-week-view" : ""}`} style={{ "--df-day-columns": String(threeDates.length) } as CSSProperties}>
                      <div className="df-timeline-3day-top">
                        <div className="df-timeline-3day-ruler-spacer" />
                        <div className="df-timeline-3day-dates">
                          {threeDates.map((colDate) => {
                            const isToday = colDate === today;
                            const dateObj = new Date(`${colDate}T00:00:00`);
                            return (
                              <button type="button" key={colDate} data-date={colDate} className={`df-timeline-3day-date${isToday ? " today" : ""}`}
                                aria-current={isToday ? "date" : undefined}
                                aria-label={dateObj.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { dateStyle: "full" })}
                                onClick={() => openTimelineDay(colDate)}>
                                <span className="df-timeline-3day-date-num">{dateObj.getDate()}</span>
                                <span className="df-timeline-3day-date-sep"></span>
                                <span className="df-timeline-3day-date-wd">{weekdayShort[dateObj.getDay()]}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      {!hiddenControls?.includes("all-day-bar") && <div className="df-timeline-3day-allday"
                        onDragEnter={(e) => { e.preventDefault(); setAllDayDragOver(true); }}
                        onDragOver={(e) => { e.preventDefault(); if (!allDayDragOver) setAllDayDragOver(true); }}
                        onDragLeave={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
                            setAllDayDragOver(false);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setAllDayDragOver(false);
                          setAllDayDragDate("");
                          const taskId = e.dataTransfer.getData("taskId") || drag?.taskId;
                          if (taskId) {
                            // Determine which column by x coordinate
                            const rect = e.currentTarget.getBoundingClientRect();
                            const datesEl = e.currentTarget.querySelector(".df-timeline-3day-dates");
                            if (datesEl) {
                              const datesRect = datesEl.getBoundingClientRect();
                              const x = e.clientX - datesRect.left;
                              const colW = datesRect.width / threeDates.length;
                              const di = Math.min(Math.max(Math.floor(x / colW), 0), threeDates.length - 1);
                              makeAllDay(taskId, threeDates[di]);
                            } else {
                              makeAllDay(taskId, threeDates[0]);
                            }
                          }
                        }}
                      >
                        <div className="df-timeline-3day-ruler-spacer">
                          <span className="df-timeline-3day-allday-label">{t(lang, "timeline.allDay")}</span>
                        </div>
                        <div className="df-timeline-3day-dates">
                          {threeDates.map((colDate, ci) => {
                            const adTasks = [
                              ...tasks.filter((task) => isAllDayTask(task) && task.scheduledDate === colDate),
                              ...allDayTimelineTasks.filter((task) => task.scheduledDate === colDate),
                              ...eventVisibleTimeline.tasks.filter((task) => !task.scheduledStart && task.scheduledDate === colDate),
                            ];
                            return (
                              <div key={colDate} className="df-timeline-3day-allday-cell" data-date={colDate} data-all-day-date={colDate}
                                onClick={(event) => {
                                  if (drawerOpen || drag || resizePreview || autoScheduleState === "generating") return;
                                  if ((event.target as HTMLElement).closest("button,.df-all-day-block,.df-all-day-quick")) return;
                                  const cellRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                                  const parentGrid = (event.currentTarget as HTMLElement).closest(".df-timeline-3day-dates");
                                  const colGrid = parentGrid ? parentGrid.getBoundingClientRect() : cellRect;
                                  const colCount = threeDates.length;
                                  const colW = colGrid.width / colCount;
                                  const gutter = 6;
                                  const popL = colGrid.left + ci * colW + gutter;
                                  setAllDayQuickAdd({ date: colDate, left: popL, top: cellRect.top + 4, width: colW - gutter * 2, dayIndex: ci });
                                }}
                              >
                                {allDayQuickAdd && !drag && allDayQuickAdd.date === colDate && (
                                  <AllDayQuickAddPopover add={allDayQuickAdd} projects={projects} onSave={(title, projectId) => createAllDayTask(title, colDate, projectId)} onCancel={() => setAllDayQuickAdd(null)} />
                                )}
                                {allDayDragDate === colDate && drag && draggedTask && <AllDayDropPreview task={draggedTask} projects={projects} lang={lang} />}
                                {adTasks.map(renderAllDayBlock)}
                              </div>
                            );
                          })}
                        </div>
                      </div>}
                      <div className="df-timeline-3day-scroll" ref={attachTimelineScroll}>
                        <div className="df-timeline-3day-grid">
                          <div className="df-timeline-3day-ruler">
                            <div className="df-timeline-canvas" style={{ height: `${canvasHeight}px`, width: "52px", margin: 0, borderLeft: "none", background: "transparent" }}>
                              {timelineHourSlots(slotCount, dayStartHour).map(({ index, minutes }) => {
                                const isMajor = minutes % (6 * 60) === 0;
                                return (
                                  <div className={`df-slot-ruler hour ${isMajor ? "major" : ""}`} style={{ top: `${index * timelineSlotHeight}px` }} key={index}>
                                    <span className="df-timeline-ruler-label" data-vt-hour={minutes}><b>{hourLabel(minutes)}</b></span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                          <div className="df-timeline-3day-cols" ref={colsContainerRef}
                            onDragOver={(event) => {
                              event.preventDefault();
                              const gridEl = colsContainerRef.current;
                              const scrollEl = timelineRef.current;
                              if (gridEl && scrollEl) {
                                const target = continuousTimelineEnabled ? continuousPointerTarget(event.clientX, event.clientY, gridEl) : getDropTargetFromPointer({
                                  clientX: event.clientX, clientY: event.clientY,
                                  gridElement: gridEl,
                                  scrollElement: scrollEl,
                                  visibleDays: threeDates,
                                  startHour: dayStartHour,
                                  hourHeight: timelineHourHeight,
                                  debugLabel: `drag-${timelineView}`,
                                });
                                dragTargetDateRef.current = target.date;
                                setHoverSlot(target.startTime);
                              }
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              const taskId = event.dataTransfer.getData("taskId") || drag?.taskId;
                              if (taskId) {
                                const gridEl = colsContainerRef.current;
                                const scrollEl = timelineRef.current;
                                if (gridEl && scrollEl) {
                                  const target = continuousTimelineEnabled ? continuousPointerTarget(event.clientX, event.clientY, gridEl) : getDropTargetFromPointer({
                                    clientX: event.clientX, clientY: event.clientY,
                                    gridElement: gridEl,
                                    scrollElement: scrollEl,
                                    visibleDays: threeDates,
                                    startHour: dayStartHour,
                                    hourHeight: timelineHourHeight,
                                  });
                                  dragTargetDateRef.current = target.date;
                                  preserveTimelineViewportOnNextDataChange();
                                  if (drag?.kind === "block" && recordByIdMap.has(taskId)) {
                                    moveTimelineRecord(taskId, target.startTime, target.date);
                                    showToast(t(lang, "timeline.timeAdjusted"));
                                  } else {
                                    const sourceTask = tasks.find((item) => item.id === taskId);
                                    applyCandidateTimeSettings(taskId, {
                                      date: target.date,
                                      startTime: target.startTime,
                                      durationMinutes: drag?.duration || (sourceTask ? taskDuration(sourceTask) : 60),
                                      allDay: false,
                                    }, { focusTimeline: false });
                                  }
                                  setHoverSlot("");
                                  setDrag(null);
                                }
                              }
                            }}
                            onDragLeave={() => { setHoverSlot(""); dragTargetDateRef.current = ""; }}
                          >
                            {/* Single time-grid: coordinate origin for ALL day columns */}
                            <div className="df-time-grid" ref={timeGridRef} style={{ position: "relative", height: `${canvasHeight}px`, width: "100%" }}
                              onMouseDown={(event) => {
                                if (event.button !== 0) return;
                                if (mobilePlacementRef.current || drag || resizePreview || autoScheduleState === "generating") return;
                                if ((event.target as HTMLElement).closest(".df-time-block,.df-suggestion,.df-drop-preview,.df-quick-schedule,.df-all-day-block,.df-month-task")) return;
                                if ((event.target as HTMLElement).closest(".drag-create-preview,.drag-create-quick-add")) return;
                                const gridEl = timeGridRef.current;
                                const scrollEl = timelineRef.current;
                                if (!gridEl || !scrollEl) return;
                                const startTarget = continuousTimelineEnabled ? continuousPointerTarget(event.clientX, event.clientY, gridEl) : pointerToDateTime({
                                  clientX: event.clientX, clientY: event.clientY,
                                  gridElement: gridEl, scrollElement: scrollEl,
                                  visibleDays: threeDates,
                                  startHour: dayStartHour,
                                  hourHeight: timelineHourHeight,
                                });
                                const startMinutes = startTarget.minutes;
                                const startDayIndex = startTarget.dayIndex;
                                let hasMoved = false;
                                const moveHandler = (moveEvent: MouseEvent) => {
                                  if (Math.abs(moveEvent.clientY - event.clientY) < 6) return;
                                  hasMoved = true;
                                  const currentTarget = continuousTimelineEnabled ? continuousPointerTarget(moveEvent.clientX, moveEvent.clientY, gridEl) : pointerToDateTime({
                                    clientX: moveEvent.clientX, clientY: moveEvent.clientY,
                                    gridElement: gridEl, scrollElement: scrollEl,
                                    visibleDays: threeDates,
                                    hourHeight: timelineHourHeight,
                                  });
                                  if (currentTarget.date !== startTarget.date) return;
                                  let s = startMinutes, e = currentTarget.minutes;
                                  if (s > e) { const t = s; s = e; e = t; }
                                  s = Math.max(s, TIMELINE_START * 60);
                                  e = Math.min(e, TIMELINE_END * 60 - SLOT_MINUTES);
                                  if (e - s < SLOT_MINUTES * 2) e = s + SLOT_MINUTES * 2;
                                  const gridRect = gridEl.getBoundingClientRect();
                                  const cw = gridRect.width / threeDates.length;
                                  const startPx = continuousTimelineEnabled ? continuousTimedTop(startTarget.date, minutesToTime(s)) : ((s - TIMELINE_START * 60) / SLOT_MINUTES) * timelineSlotHeight;
                                  const endPx = startPx + ((e - s) / SLOT_MINUTES) * timelineSlotHeight;
                                  setDragCreate({
                                    date: startTarget.date, dayIndex: startDayIndex,
                                    startMinutes: s, endMinutes: e,
                                    top: startPx, height: endPx - startPx,
                                    ...timelineColumnBounds(cw, startDayIndex, multiTimedEndGap),
                                    committed: false,
                                  });
                                };
                                const keyHandler = (keyEvent: KeyboardEvent) => {
                                  if (keyEvent.key === "Escape") {
                                    window.removeEventListener("mousemove", moveHandler);
                                    window.removeEventListener("mouseup", upHandler);
                                    window.removeEventListener("keydown", keyHandler);
                                    setDragCreate(null);
                                  }
                                };
                                const upHandler = () => {
                                  window.removeEventListener("mousemove", moveHandler);
                                  window.removeEventListener("mouseup", upHandler);
                                  window.removeEventListener("keydown", keyHandler);
                                  if (hasMoved) {
                                    dragCreateSuppressClickRef.current = true;
                                    setDragCreate((prev) => prev ? { ...prev, committed: true } : prev);
                                  }
                                };
                                window.addEventListener("mousemove", moveHandler);
                                window.addEventListener("mouseup", upHandler);
                                window.addEventListener("keydown", keyHandler);
                              }}
                              onContextMenu={event=>{const draft=multiDraft(event,threeDates);if(draft)openSlot(event,draft)}}
                              onClick={(event) => {
                                if (dragCreateSuppressClickRef.current) { dragCreateSuppressClickRef.current = false; return; }
                                if (event.detail === 0) return;
                                if (mobilePlacementRef.current || drag || resizePreview || autoScheduleState === "generating") return;
                                if (suppressBlockClickRef.current) return;
                                if ((event.target as HTMLElement).closest(".df-time-block,.df-suggestion,.df-drop-preview,.df-quick-schedule,.df-all-day-block,.df-month-task,.drag-create-preview,.df-timeline-draft-handle")) return;
                                if (clearTimelineSelection()) return;
                                const draft = multiDraft(event,threeDates); if(draft)setDragCreate(draft);
                              }}
                            >
                              {/* Layer 1: Shared hour lines across all columns */}
                              <div className="df-hour-lines-layer" style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1 }}>
                                {timelineHourSlots(slotCount, dayStartHour).map(({ index, minutes }) => {
                                  const isMajor = minutes % (6 * 60) === 0;
                                  return <div className={`df-slot hour ${isMajor ? "major" : ""}`} style={{ top: `${index * timelineSlotHeight}px` }} key={index} />;
                                })}
                              </div>
                              {/* Layer 2: Day column backgrounds and separators */}
                              <div className="df-day-columns-layer" style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 2 }}>
                                {threeDates.map((colDate, ci) => {
                                  const colPct = 100 / threeDates.length;
                                  return (
                                    <div key={colDate} className={`df-day-col-bg${colDate === today ? " is-today" : ""}${allDayQuickAdd?.date === colDate ? " is-quick-add-target" : ""}`}
                                      style={{
                                        position: "absolute",
                                        left: `${ci * colPct}%`,
                                        width: `${colPct}%`,
                                        top: 0, bottom: 0,
                                        borderRight: ci < threeDates.length - 1 ? "1px solid rgba(148,163,184,.08)" : "none",
                                      }}
                                    />
                                  );
                                })}
                              </div>
                              {continuousTimelineEnabled && <TimelineDayBoundaries anchorDate={continuousTimelineStartDate} bandCount={continuousTimelineBandCount} columnCount={timelineColumnCount} dayStartHour={dayStartHour} slotHeight={timelineSlotHeight} lang={lang} />}
                              {/* Layer 3: Event blocks — absolutely positioned on the time-grid */}
                              <div className="df-event-blocks-layer" style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 3 }}>
                                {multiColWidth > 0 && courseBackgrounds.filter(background => background.scheduledStart && background.scheduledEnd).map(background => {
                                  const dayOffset = continuousDateOffset(background.scheduledDate);
                                  const dayIndex = continuousTimelineEnabled ? ((dayOffset % timelineColumnCount) + timelineColumnCount) % timelineColumnCount : threeDates.indexOf(background.scheduledDate);
                                  if (dayIndex === -1) return null;
                                  const bounds = timelineColumnBounds(multiColWidth, dayIndex, multiTimedEndGap);
                                  const track = computeConflictStyle(background.id, courseConflictLayout, bounds.width, bounds.left, timelineView === "weekly" ? 3 : 4, timelineView);
                                  return (
                                    <CourseBackgroundBlock
                                      key={background.id}
                                      background={background}
                                      viewMode={timelineView === "weekly" ? "weekly" : "3day"}
                                      lang={lang}
                                      dayStartHour={dayStartHour}
                                      hourHeight={timelineHourHeight}
                                      dragging={Boolean(drag)}
                                      onCreateTask={createCourseSlotDraft}
                                      onOpenMenu={openCourseMenu}
                                      onQuickEdit={(event, bg) => openCourseQuickPopover(event, bg)}
                                      extraStyle={{ position: "absolute", ...bounds, ...(track ? { left: track.left, width: track.width } : {}), top: continuousTimelineEnabled ? continuousTimedTop(background.scheduledDate, background.scheduledStart!) : undefined }}
                                    />
                                  );
                                })}
                                {multiColWidth > 0 && multiDayScheduledTasks.map((task) => {
                                  const dayOffset = continuousDateOffset(task.scheduledDate || "");
                                  const dayIndex = continuousTimelineEnabled ? ((dayOffset % timelineColumnCount) + timelineColumnCount) % timelineColumnCount : threeDates.indexOf(task.scheduledDate || "");
                                  if (dayIndex === -1) return null;
                                  const gap = timelineView === "weekly" ? 3 : 4;
                                  const bounds = timelineColumnBounds(multiColWidth, dayIndex, multiTimedEndGap);
                                  const cs = computeConflictStyle(task.id, conflictLayout, bounds.width, bounds.left, gap, timelineView);
                                  const group = cs && cs.width < 78 ? conflictGroups.get(task.id) : undefined;
                                  if (group && !group.some(id => id === "__timeline_draft__" || id === slotPreview?.task.id || previewIdByClonedId.has(id))) {
                                    if (group[0] !== task.id) return null;
                                    const items = group.map(id => taskByDisplayId.get(id)!);
                                    const start = task.scheduledStart!;
                                    const top = continuousTimelineEnabled ? continuousTimedTop(task.scheduledDate!, start) : timeBlockTop(start, dayStartHour, timelineHourHeight);
                                    const height = Math.max(timelineSlotHeight, ...items.map(item =>
                                      (timeToMinutes(item.scheduledStart!) - timeToMinutes(start) + clockTimeSpanMinutes(item.scheduledStart!, item.scheduledEnd!)) * timelineHourHeight / 60));
                                    return <Suspense fallback={null}><OverlapMenu items={items} projects={projects} onToggle={toggleTaskDone} lang={lang} style={{ ...bounds, top, height }} onSelect={openTaskEdit} /></Suspense>;
                                  }
                                  const isPreview = previewIdByClonedId.has(task.id);
                                  const baseLane = cs ? { left: cs.left, width: cs.width } : bounds;
                                  const courseLane = timelineView === "3day" ? computeCourseOverlapTrack(task, courseBackgrounds, baseLane, 180) : null;
                                  return (
                                    renderScheduledBlock(task, isPreview, { position: "absolute", ...(courseLane ?? baseLane), top: continuousTimelineEnabled ? continuousTimedTop(task.scheduledDate || timelineDate, task.scheduledStart || "09:00") : undefined, pointerEvents: "auto", ...(isPreview ? { ["--df-preview" as any]: "1" } as CSSProperties : {}) }, timelineView, Boolean(courseLane))
                                  );
                                })}
                                {multiColWidth > 0 && <Suspense fallback={null}><ReadingActivityLayerLazy entries={data.timeEntries ?? []} tasks={tasks} projects={projects} library={reading.library}
                                  visibleDates={continuousTimelineEnabled ? continuousTimelineDates : threeDates}
                                  pixelsPerMinute={timelineSlotHeight / SLOT_MINUTES} lang={lang}
                                  columnForDate={date => continuousTimelineEnabled
                                    ? ((continuousDateOffset(date) % timelineColumnCount) + timelineColumnCount) % timelineColumnCount
                                    : threeDates.indexOf(date)}
                                  columnWidth={multiColWidth} columnEndGap={multiTimedEndGap}
                                  topFor={(date,time) => continuousTimelineEnabled ? continuousTimedTop(date,time) : timeBlockTop(time,dayStartHour)} /></Suspense>}
                                {/* Preview block during drag */}
                                {guideSlotHint}
                                {multiColWidth > 0 && hoverSlot && drag && !drag.outsideTimeline && (() => {
                                  const tgtDate = dragTargetDateRef.current || threeDates[0];
                                  const dayOffset = continuousDateOffset(tgtDate);
                                  const dayIndex = continuousTimelineEnabled ? ((dayOffset % timelineColumnCount) + timelineColumnCount) % timelineColumnCount : threeDates.indexOf(tgtDate);
                                  if (dayIndex === -1) return null;
                                  return (
                                    <SnappedTimelineDragBlock task={draggedTask} startTime={hoverSlot} duration={drag.duration} projectName={draggedTask ? projectName(draggedTask) : ""} projects={projects} viewMode={timelineView} lang={lang}
                                      extraStyle={{ position: "absolute", ...previewBounds(timelineColumnBounds(multiColWidth, dayIndex, multiTimedEndGap)), top: continuousTimelineEnabled ? continuousTimedTop(tgtDate, hoverSlot) : undefined }}
                                      dayStartHour={dayStartHour}
                                      hourHeight={timelineHourHeight}
                                    />
                                  );
                                })()}
                                {multiColWidth > 0 && placementPreviewTask && placementPreview && placementChoices.map((choice) => {
                                  const dayOffset = continuousDateOffset(choice.date);
                                  const dayIndex = continuousTimelineEnabled ? ((dayOffset % timelineColumnCount) + timelineColumnCount) % timelineColumnCount : threeDates.indexOf(choice.date);
                                  if (dayIndex === -1) return null;
                                  return (
                                    <PreviewBlock
                                      key={`${choice.date}-${choice.startTime}`}
                                      task={placementPreviewTask}
                                      date={choice.date}
                                      startTime={choice.startTime}
                                      duration={choice.durationMinutes}
                                      courseConflict={findCourseConflictTitle(choice.date, choice.startTime, choice.durationMinutes)}
                                      onConfirm={mobilePlacement ? undefined : () => confirmPlacementChoice(choice)}
                                      lang={lang}
                                      extraStyle={{
                                        position: "absolute",
                                        ...timelineColumnBounds(multiColWidth, dayIndex, multiTimedEndGap),
                                        top: continuousTimelineEnabled ? continuousTimedTop(choice.date, choice.startTime) : undefined,
                                        ["--df-preview" as any]: "1",
                                      } as CSSProperties}
                                      dayStartHour={dayStartHour}
                                      hourHeight={timelineHourHeight}
                                    />
                                  );
                                })}
                                {/* Now line — only in today's column in multi-day view */}
                                {(() => {
                                  // Render the now-line whenever today is inside the visible
                                  // date range, regardless of whether infinite cross-day
                                  // scrolling is enabled. In continuous mode the range is the
                                  // 7-day vertical canvas; in non-continuous mode it is the
                                  // 3-day/week window derived from `threeDates`.
                                  if (!continuousTimelineDates.includes(today) || multiColWidth <= 0) return null;
                                  const todayOffset = continuousDateOffset(today);
                                  const todayIdx = continuousTimelineEnabled ? ((todayOffset % timelineColumnCount) + timelineColumnCount) % timelineColumnCount : threeDates.indexOf(today);
                                  if (todayIdx === -1) return null;
                                  return <NowLine highlighted={nowLineReturnPulse} lang={lang} inDayColumn
                                    extraStyle={{ left: todayIdx * multiColWidth, width: multiColWidth }}
                                    getTop={continuousTimelineEnabled ? time => continuousTimedTop(today, time) : undefined}
                                    dayStartHour={dayStartHour} hourHeight={timelineHourHeight} />;
                                })()}
                              </div>
                              {timelineDraft}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })() : timelineView === "month" ? (
                  <ModuleErrorBoundary lang={lang} moduleLabel={lang === "zh" ? "月视图" : "Month view"} resetKey="month">
                  <Suspense fallback={null}><MonthView onPlanDate={date=>{openTimelineDay(date,[]);void planMyDay({scope:"day"},undefined,date)}} weeks={monthWeeks} tasks={tasks} backgrounds={courseBackgrounds} projects={projects}
                    schedules={[...explicitVisibleTimeline.tasks, ...recurrenceVisibleTimeline.tasks, ...allDayTimelineTasks, ...eventVisibleTimeline.tasks, ...projectProgressTimeline]
                      .map((task) => isResolvedUnfinished(task) ? { ...task, completed: true } : task)}
                    selectedDate={timelineDate} today={today} lang={lang} weekStartsOn={settings.weekStartsOn}
                    compact={compactLayout} dragging={Boolean(drag)} dropDate={monthDropDate} scrollRef={monthScrollRef}
                    projectColor={(task) => categories[task.category].color} isEvent={task => Boolean(task.projectProgressBlockId) || isEventDisplayTask(task)}
                    onSelectDate={setSelectedDate} onOpenDate={openTimelineDay} onMoveTask={moveTaskToMonthDate}
                    onReturnTask={(task, point) => {
                      if (!isEventDisplayTask(task) &&
                        document.elementFromPoint(point.x, point.y)?.closest(".df-candidate-panel, .df-mobile-candidates-trigger")) returnTimelineTaskToCandidates(task.id);
                    }}
                    onEditTask={(task) => { if (!suppressBlockClickRef.current) openTaskEdit(task); }}
                    onAddTask={(date) => {
                      if (compactLayout) {
                        setMonthQuickAdd(null);
                        setQuickTitle("");
                        setMobileQuickAddKind("task");
                        setMobileQuickAddDate(date);
                        setMobileQuickAddFromProjectTree(false);
                        setQuickAddOpen(true);
                      } else setMonthQuickAdd({ date, left: 0, top: 30, width: 0, dayIndex: 0 });
                    }}
                    onDragActivate={() => { setMonthQuickAdd(null); suppressBlockClickRef.current = true; }}
                    onDragFinish={suppressClickAfterDrag}
                    quickAddDate={monthQuickAdd?.date}
                    renderQuickAdd={(day) => monthQuickAdd?.date === day && <AllDayQuickAddPopover absolute add={monthQuickAdd} projects={projects}
                      onSave={(title, projectId) => {
                        if (!title.trim()) return;
                        createAllDayTask(title, day, projectId);
                        setMonthQuickAdd(null);
                      }} onCancel={() => setMonthQuickAdd(null)} />}
                  /></Suspense>
                  </ModuleErrorBoundary>
                ) : (
                  <div className="df-timeline-daily">
                    <div className="df-timeline-daily-head">
                    <TimelineDateTag
                      type={productPresentation ? undefined : "button"}
                      className={`df-date-title df-date-title-compact${productPresentation ? "" : " df-date-title-button"}${timelineWindowAnchorDate === today ? " today" : ""}`}
                      aria-expanded={productPresentation ? undefined : mobileDatePickerOpen}
                      aria-label={productPresentation ? (lang === "zh" ? "当前日期" : "Current date") : (lang === "zh" ? "打开日期快选" : "Open quick date picker")}
                      onClick={productPresentation || compactLayout ? undefined : toggleTimelineDatePicker}
                    >
                      {(() => {
                        const date = new Date(timelineWindowAnchorDate + "T00:00:00");
                        const day = <span className="df-date-day" data-vt-date-num={timelineWindowAnchorDate}>{date.getDate()}</span>;
                        const month = <span className="df-date-month">{lang === "zh"
                          ? <>{date.getMonth() + 1}<small>月</small></>
                          : date.toLocaleDateString("en-GB", { month: "short" })}</span>;
                        return <>
                          <span className="df-date-num">{lang === "zh"
                            ? <>{month}{day}<small>日</small></>
                            : <>{day} {month}</>}</span>
                          <span className="df-date-wd" data-vt-date-wd={timelineWindowAnchorDate}>{weekdayName(lang, date.getDay())}</span>
                        </>;
                      })()}
                      {!productPresentation && <UiChevronDownIcon className={`df-date-title-chevron${mobileDatePickerOpen ? " open" : ""}`} size={14} />}
                    </TimelineDateTag>
                    {showBackToNow && <button className="df-back-to-now" type="button" onClick={goToNow} aria-label={lang === "zh" ? "回到现在" : "Back to now"} data-shortcut-tip={lang === "zh" ? "回到现在" : "Back to now"} data-shortcut-keys="T" data-shortcut-id="today">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></svg>
                      <span>{timelineWindowAnchorDate !== today ? (lang === "zh" ? "今天" : "Today") : (lang === "zh" ? "此刻" : "Now")}</span>
                    </button>}
                    </div>
                    {!compactLayout && timelineDatePicker}
                    {!hiddenControls?.includes("all-day-bar") && <div
                      className="df-timeline-allday"
                      data-all-day-date={timelineWindowAnchorDate}
                      onDragEnter={(e) => { e.preventDefault(); setAllDayDragOver(true); }}
                      onDragOver={(e) => { e.preventDefault(); if (!allDayDragOver) setAllDayDragOver(true); }}
                      onDragLeave={(e) => {
                        // Only set false if truly leaving the all-day bar (not entering a child)
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
                          setAllDayDragOver(false);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setAllDayDragOver(false);
                        setAllDayDragDate("");
                        const taskId = e.dataTransfer.getData("taskId") || drag?.taskId;
                        if (taskId) makeAllDay(taskId, timelineWindowAnchorDate);
                      }}
                    >
                      <span className="df-timeline-allday-label">{t(lang, "timeline.allDay")}</span>
                      <div className="df-timeline-allday-content"
                        onClick={(event) => {
                          if (drawerOpen || drag || resizePreview || autoScheduleState === "generating") return;
                          if ((event.target as HTMLElement).closest(".df-all-day-block,.df-all-day-quick")) return;
                          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                          const gutter = 6;
                          setAllDayQuickAdd({ date: timelineWindowAnchorDate, left: rect.left + gutter, top: rect.top + 4, width: rect.width - gutter * 2, dayIndex: 0 });
                        }}
                      >
                        {allDayQuickAdd && !drag && (
                          <AllDayQuickAddPopover add={allDayQuickAdd} projects={projects} onSave={(title, projectId) => createAllDayTask(title, allDayQuickAdd.date, projectId)} onCancel={() => setAllDayQuickAdd(null)} />
                        )}
                        {allDayDragDate === timelineWindowAnchorDate && drag && draggedTask && <AllDayDropPreview task={draggedTask} projects={projects} lang={lang} />}
                        {[
                          ...tasks.filter((task) => isAllDayTask(task) && task.scheduledDate === timelineWindowAnchorDate),
                          ...allDayTimelineTasks.filter((task) => task.scheduledDate === timelineWindowAnchorDate),
                          ...eventVisibleTimeline.tasks.filter((task) => !task.scheduledStart && task.scheduledDate === timelineWindowAnchorDate),
                        ].map(renderAllDayBlock)}
                      </div>
                    </div>}
                    <TimelineCanvas
                      scrollRef={attachTimelineScroll}
                      canvasRef={timelineCanvasRef}
                      height={dailyTimelineCanvasHeight}
                      onScrollDragOver={(event) => {
                      event.preventDefault();
                      const gridEl = timelineCanvasRef.current;
                      const scrollEl = timelineRef.current;
                      if (gridEl && scrollEl) {
                        const target = getDropTargetFromPointer({
                          clientX: event.clientX, clientY: event.clientY,
                          gridElement: gridEl,
                          scrollElement: scrollEl,
                          visibleDays: [timelineDate],
                          startHour: dayStartHour,
                          hourHeight: timelineHourHeight,
                          debugLabel: "drag-daily",
                        });
                        const dailyTarget = settings.continuousCrossDayScroll !== false ? dailyTargetFromPointer(event.clientY) : target;
                        dragTargetDateRef.current = dailyTarget.date;
                        setHoverSlot(dailyTarget.startTime);
                      }
                    }} onScrollDrop={(event) => {
                      event.preventDefault();
                      const taskId = event.dataTransfer.getData("taskId") || drag?.taskId;
                      if (taskId) {
                        const gridEl = timelineCanvasRef.current;
                        const scrollEl = timelineRef.current;
                        if (gridEl && scrollEl) {
                          const target = getDropTargetFromPointer({
                            clientX: event.clientX, clientY: event.clientY,
                            gridElement: gridEl,
                            scrollElement: scrollEl,
                            visibleDays: [timelineDate],
                            startHour: dayStartHour,
                            hourHeight: timelineHourHeight,
                          });
                          const dailyTarget = settings.continuousCrossDayScroll !== false ? dailyTargetFromPointer(event.clientY) : target;
                          dragTargetDateRef.current = dailyTarget.date;
                          scheduleTask(taskId, dailyTarget.startTime, drag?.source === "allDay");
                        } else {
                          scheduleTask(taskId, hoverSlot || slotFromPointer(event.clientY, 0, event.clientX), drag?.source === "allDay");
                        }
                      }
                    }} onScrollDragLeave={() => { setHoverSlot(""); dragTargetDateRef.current = ""; }}
                      onCanvasMouseDown={(event) => {
                          if (event.button !== 0) return;
                          if (drag || resizePreview || autoScheduleState === "generating") return;
                          if ((event.target as HTMLElement).closest(".df-time-block,.df-suggestion,.df-drop-preview,.df-quick-schedule")) return;
                          if ((event.target as HTMLElement).closest(".df-all-day-block,.df-all-day-quick")) return;
                          const gridEl = timelineCanvasRef.current;
                          const scrollEl = timelineRef.current;
                          if (!gridEl || !scrollEl) return;
                          const startTarget = getDropTargetFromPointer({
                            clientX: event.clientX, clientY: event.clientY,
                            gridElement: gridEl, scrollElement: scrollEl,
                            visibleDays: [timelineDate],
                            startHour: dayStartHour,
                            hourHeight: timelineHourHeight,
                          });
                          const dailyStartTarget = settings.continuousCrossDayScroll !== false ? dailyTargetFromPointer(event.clientY) : startTarget;
                          const startMinutes = dailyStartTarget.minutes;
                          const startDate = dailyStartTarget.date;
                          const snap = SLOT_MINUTES;
                          let hasMoved = false;
                          const moveHandler = (moveEvent: MouseEvent) => {
                            if (Math.abs(moveEvent.clientY - event.clientY) < 6) return;
                            hasMoved = true;
                            const currentTarget = getDropTargetFromPointer({
                              clientX: moveEvent.clientX, clientY: moveEvent.clientY,
                              gridElement: gridEl, scrollElement: scrollEl,
                              visibleDays: [timelineDate],
                              startHour: dayStartHour,
                              hourHeight: timelineHourHeight,
                            });
                            const dailyCurrentTarget = settings.continuousCrossDayScroll !== false ? dailyTargetFromPointer(moveEvent.clientY) : currentTarget;
                            if (dailyCurrentTarget.date !== startDate) return;
                            let s = startMinutes, e = dailyCurrentTarget.minutes;
                            if (s > e) { const t = s; s = e; e = t; }
                            s = Math.max(s, TIMELINE_START * 60);
                            e = Math.min(e, TIMELINE_END * 60 - SLOT_MINUTES);
                            if (e - s < SLOT_MINUTES * 2) e = s + SLOT_MINUTES * 2;
                            const startPx = continuousTimedTop(startDate, minutesToTime(s));
                            const endPx = startPx + ((e - s) / SLOT_MINUTES) * timelineSlotHeight;
                            setDragCreate({
                              date: startDate, dayIndex: 0,
                              startMinutes: s, endMinutes: e,
                              top: startPx, height: endPx - startPx,
                              ...timelineColumnBounds(gridEl.clientWidth, 0, dailyTimedEndGap),
                              committed: false,
                            });
                          };
                          const keyHandler = (keyEvent: KeyboardEvent) => {
                            if (keyEvent.key === "Escape") {
                              window.removeEventListener("mousemove", moveHandler);
                              window.removeEventListener("mouseup", upHandler);
                              window.removeEventListener("keydown", keyHandler);
                              setDragCreate(null);
                            }
                          };
                          const upHandler = () => {
                            window.removeEventListener("mousemove", moveHandler);
                            window.removeEventListener("mouseup", upHandler);
                            window.removeEventListener("keydown", keyHandler);
                            if (hasMoved) {
                              dragCreateSuppressClickRef.current = true;
                              setDragCreate((prev) => prev ? { ...prev, committed: true } : prev);
                            }
                          };
                          window.addEventListener("mousemove", moveHandler);
                          window.addEventListener("mouseup", upHandler);
                          window.addEventListener("keydown", keyHandler);
                        }}
                        onCanvasContextMenu={event=>{const draft=dayDraft(event);if(draft)openSlot(event,draft)}}
                              onCanvasClick={(event) => {
                          if (dragCreateSuppressClickRef.current) { dragCreateSuppressClickRef.current = false; return; }
                          if (event.detail === 0) return;
                          if (suppressBlockClickRef.current) return;
                          if (drag || resizePreview) return;
                          if ((event.target as HTMLElement).closest(".df-time-block,.df-suggestion,.df-drop-preview,.df-quick-schedule,.drag-create-preview,.df-timeline-draft-handle")) return;
                          if (selectMobilePlacement(event)) return;
                          if (clearTimelineSelection()) return;
                          const draft = dayDraft(event); if(draft)setDragCreate(draft);
                        }}
                    >
                        <DailyTimelineGrid slotCount={dailyTimelineSlotCount} dayStartHour={dayStartHour} slotHeight={timelineSlotHeight} />
                        {continuousTimelineEnabled && <TimelineDayBoundaries anchorDate={continuousTimelineStartDate} bandCount={continuousTimelineBandCount} columnCount={1} today={today} dayStartHour={dayStartHour} slotHeight={timelineSlotHeight} lang={lang} />}
                        {/* Now line — renders whenever today is inside the visible date range.
                            In non-continuous daily mode the range is [timelineDate], so this
                            evaluates to true only when viewing today. In continuous mode the
                            range is the 7-day vertical canvas. Position uses `dayStartHour`
                            in non-continuous mode (via NowLine's internal timeBlockTop) and
                            the continuous absolute coordinate in continuous mode. */}
                        {continuousTimelineDates.includes(today) && <NowLine highlighted={nowLineReturnPulse} lang={lang}
                          getTop={continuousTimelineEnabled ? time => continuousTimedTop(today, time) : undefined}
                          dayStartHour={dayStartHour} hourHeight={timelineHourHeight} />}
                        {guideSlotHint}
                        {courseBackgrounds.filter(background => background.scheduledStart && background.scheduledEnd).map(background => {
                          const width = Number(dailyTimedBounds.width) || 0;
                          const track = width > 0 ? computeConflictStyle(background.id, courseConflictLayout, width, Number(dailyTimedBounds.left) || 0, compactLayout ? 2 : 4) : null;
                          return (
                          <CourseBackgroundBlock
                            key={background.id}
                            background={background}
                            viewMode="daily"
                            lang={lang}
                            dayStartHour={dayStartHour}
                            hourHeight={timelineHourHeight}
                            dragging={Boolean(drag)}
                            onCreateTask={createCourseSlotDraft}
                            onOpenMenu={openCourseMenu}
                            onQuickEdit={(event, bg) => openCourseQuickPopover(event, bg)}
                            extraStyle={{ ...dailyTimedBounds, ...(track ? { left: track.left, width: track.width } : {}), top: continuousTimedTop(background.scheduledDate, background.scheduledStart!) }}
                          />
                          );
                        })}
                        {hoverSlot && drag && !drag.outsideTimeline && <SnappedTimelineDragBlock showRange={inlineRange} task={draggedTask} startTime={hoverSlot} duration={drag.duration} projectName={draggedTask ? projectName(draggedTask) : ""} projects={projects} viewMode="daily" lang={lang} dayStartHour={dayStartHour} hourHeight={timelineHourHeight} extraStyle={{ ...previewBounds(dailyTimedBounds), top: continuousTimelineEnabled ? continuousTimedTop(dragTargetDateRef.current || timelineWindowAnchorDate, hoverSlot) : undefined }} />}
                        {placementPreviewTask && placementPreview && placementChoices.filter((choice) => continuousTimelineDates.includes(choice.date)).map((choice) => (
                          <PreviewBlock
                            key={`${choice.date}-${choice.startTime}`}
                            task={placementPreviewTask}
                            date={choice.date}
                            startTime={choice.startTime}
                            duration={choice.durationMinutes}
                            courseConflict={findCourseConflictTitle(choice.date, choice.startTime, choice.durationMinutes)}
                            onConfirm={mobilePlacement ? undefined : () => confirmPlacementChoice(choice)}
                            lang={lang}
                            extraStyle={{ ...dailyTimedBounds, top: continuousTimelineEnabled ? continuousTimedTop(choice.date, choice.startTime) : undefined, ["--df-preview" as any]: "1" } as CSSProperties}
                            dayStartHour={dayStartHour}
                            hourHeight={timelineHourHeight}
                          />
                        ))}
                        <Suspense fallback={null}><ReadingActivityLayerLazy entries={data.timeEntries ?? []} tasks={tasks} projects={projects} library={reading.library}
                          visibleDates={continuousTimelineEnabled ? continuousTimelineDates : [timelineDate]}
                          pixelsPerMinute={timelineSlotHeight / SLOT_MINUTES} lang={lang}
                          columnEndGap={dailyTimedEndGap}
                          topFor={(date,time) => continuousTimelineEnabled ? continuousTimedTop(date,time) : timeBlockTop(time,dayStartHour)} /></Suspense>
                        {scheduledTasks.map((task) => {
                          const width = Number(dailyTimedBounds.width) || 0;
                          const gap = compactLayout ? 2 : 4;
                          const cs = width > 0 ? computeConflictStyle(task.id, conflictLayout, width, 0, gap, "daily") : null;
                          const baseLane = cs ? { left: cs.left, width: cs.width } : { left: 0, width: width || 0 };
                          const courseLane = width > 0 ? computeCourseOverlapTrack(task, courseBackgrounds, baseLane, 200) : null;
                          const top = continuousTimedTop(task.scheduledDate || timelineDate, task.scheduledStart || "09:00");
                          const isPreview = previewIdByClonedId.has(task.id);
                          return renderScheduledBlock(task, isPreview, {
                            ...(courseLane ?? (cs ? { left: cs.left, width: cs.width } : dailyTimedBounds)),
                            top,
                            ...(isPreview ? { ["--df-preview" as any]: "1" } as CSSProperties : {}),
                            ...(productAiPresentation ? { "--product-arrival-order": scheduledTasks.filter(other => (other.scheduledStart || "") < (task.scheduledStart || "")).length } as CSSProperties : {}),
                          }, "daily", Boolean(courseLane));
                        })}
                        {timelineDraft}
                    </TimelineCanvas>
                  </div>
                )}
              </div>
              {!productPresentation && !compactLayout && !hiddenControls?.includes("view-switch") && <SegmentedControl<TimelineView> className="df-view-switch-vertical"
                vertical inert={isOverlayPanelOpen} label={t(lang, "timeline.switchView")} value={timelineView}
                onContextMenu={openTimelineCustomizeMenu}
                items={(["daily", "3day", "weekly", "month"] as const).map((value, idx) => ({
                  value, label: viewLabel(lang, value),
                  tooltip: viewLabel(lang, value),
                  shortcut: (["D", "2", "W", "M"] as const)[idx],
                  shortcutId: (["day-view", "three-day-view", "week-view", "month-view"] as const)[idx],
                  pointer: value === "month" ? { onPointerEnter: preloadMonthView, onFocus: preloadMonthView } : undefined,
                }))}
                onReselect={() => void changeTimelineView(timelineView)} onChange={changeTimelineView} />}
            </div>
          </section>
          <Suspense fallback={null}><WorkspaceOverlay panel={overlayPanelContent} avoidingDrag={overlayAvoidingInteraction} /></Suspense>
        </ExecutionSplitLayout>
      {!inlineTimelineDraft && dragCreate?.committed && (
        <DragCreateQuickAdd
          sheet
          lang={lang}
          state={dragCreate}
          projects={projects}
          onSave={(title, projectId, subtasks) => commitDragCreatedTask(dragCreate, title, projectId, subtasks)}
          onMore={(title, projectId, subtasks) => commitDragCreatedTask(dragCreate, title, projectId, subtasks, true)}
          onCancel={() => setDragCreate(null)}
          onRangeChange={updateDragCreateRange}
        />
      )}

      {!productAiPresentation && compactLayout && !compactOverlayOpen && (
        createPortal(<nav className={`df-mobile-dock df-mobile-dock--viewport theme-${effectiveTheme}`} style={workspaceVars} data-navo-region="mobile-dock" data-side-workspace={mobileExecution || undefined} data-side-workspace-open={mobileExecution && candidateDrawerOpen || undefined} aria-label={lang === "zh" ? "工作区导航" : "Workspace navigation"}>
          {productDemo ? <div className="df-mobile-dock-slots">{compactChat}</div> : <Suspense fallback={<div className="df-mobile-dock-slots">{compactChat}<IconButton className="df-mobile-dock-action df-mobile-more-wrap" label={lang === "zh" ? "更多" : "More"} icon={<UiMoreIcon />} /></div>}>
            <CompactPluginDock lang={lang} chat={compactChat} activePanel={workspacePanel?.kind} activeOwner={workspacePanel?.owner} notificationCount={showNotificationBadge ? proactiveNotifications.length : 0} onNotifications={() => setNotificationCenterOpen(true)} onSearch={() => { setCommandQuery(""); setCommandOpen(true); }} onSettings={() => openSettingsHome()} onHistory={openTaskHistory} onOpenPage={openExtensionPage} onPluginSettings={openPluginSettings} />
          </Suspense>}
        </nav>, document.body)
      )}

      {!productPresentation && !compactLayout && !aiOpen && !aiPresence.present && (!workspacePanel || isOverlayPanelOpen) && <>
        {!hiddenControls?.includes("add-fab") && <button disabled={isOverlayPanelOpen} ref={quickAddButtonRef} className="df-add-fab df-icon-action i-plus" data-ai-hidden={settings.hideAi || hiddenControls?.includes("ai-fab") || undefined} data-shortcut-tip={t(lang, "fab.add")} data-shortcut-keys="N" data-shortcut-id="new-task" aria-label={t(lang, "fab.add")} onClick={showGuide && onboardingStep === "add" ? openTaskDraft : () => openAdd("task")} onContextMenu={openTimelineCustomizeMenu} />}
        {showAiLauncher && !hiddenControls?.includes("ai-fab") && <button disabled={!aiEnabled || isOverlayPanelOpen} aria-busy={!aiEnabled || undefined} className="df-ai-fab df-icon-action i-ai" data-shortcut-tip={t(lang, "fab.askNavo")} data-shortcut-keys="I" data-shortcut-id="toggle-ai" aria-label={t(lang, "fab.askNavo")} onClick={() => setAiOpen(true)} onContextMenu={openTimelineCustomizeMenu} />}
      </>}
      {createPortal(<div className={`df-mobile-floating-actions theme-${effectiveTheme}`} data-side-workspace={mobileExecution || undefined} data-side-workspace-open={mobileExecution && candidateDrawerOpen || undefined} style={workspaceVars}>
        {(mobileExecution || mobilePlacement?.guided) && <Suspense fallback={null}><MobileExecutionControls
          desktop={!mobileExecution}
          hidden={compactFloatingActionsHidden && !mobilePlacement}
          drawerOpen={candidateDrawerOpen} panelRef={candidatePanelRef} scrollRef={candidateScrollRef} onClose={closeCandidateDrawer}
          lang={lang} count={visibleCandidates.filter((task) => !task.completed).length} triggerRef={candidateTriggerRef}
          title={mobilePlacement ? (placementPreviewTask?.title || (lang === "zh" ? "任务已移除" : "Task removed")) : undefined}
          time={mobilePlacement && placementPreview ? `${placementPreview.date} · ${placementPreview.startTime}–${placementPreview.endTime}` : undefined}
          noSlot={mobilePlacement?.noSuggestedSlotDate === timelineWindowAnchorDate ? (timelineWindowAnchorDate === today ? "today" : "selected") : undefined}
          conflict={Boolean(mobilePlacement && placementPreview && getScheduledEventsForRange([addDays(placementPreview.date, -1), placementPreview.date, addDays(placementPreview.date, 1)]).some((item) => (!mobilePlacement.recordId || resolveTimelineRecordId(item.id) !== mobilePlacement.recordId) && item.scheduledStart && item.scheduledEnd && scheduledDateTimesOverlap(placementPreview.date, placementPreview.startTime, placementPreview.endTime, item.scheduledDate || placementPreview.date, item.scheduledStart, item.scheduledEnd)))}
          onOpen={() => {
            if (onboardingTask) revealTasks();
            else { setCandidatePanelCollapsed(false); setCandidateDrawerOpen(true); }
          }} onCancel={() => cancelMobilePlacement(true)} onConfirm={() => void confirmMobilePlacement()} /></Suspense>}
        <MobileQuickAddButton buttonRef={quickAddButtonRef} compactLayout={compactLayout} productPresentation={productPresentation}
        drawerOpen={compactFloatingActionsHidden || candidateDrawerOpen} notificationCenterOpen={notificationCenterOpen}
        utilityPanelOpen={isOverlayPanelOpen} aiOpen={aiOpen} lang={lang} style={workspaceVars}
        onAdd={() => openQuickTaskAdd()}
      /></div>, document.body)}

      {drawerOpen && (!(compactLayout && mobileTaskSummary) || candidateDrawerOpen) && <div className="df-drawer-backdrop" onMouseDown={() => editingId && addType === "task" ? closeTaskDrawer({ autoSave: true }) : closeTaskDrawer()} />}
      {drawerOpen && <Suspense fallback={null}><EditDrawer onToggleTimer={(taskId) => { if (timerTaskId === taskId && timerRunning) pauseTimer(); else startTimer(taskId, editingRecordId); }} splitReview={activeCloudUserId && window.plannerApi.reviewTaskSplit ? {
        owner: activeCloudUserId, workspaceId: activeWorkspaceId || "default",
        submit: async request => {
          if (pendingDataSaveRef.current || pendingSettingsSaveRef.current || dataSaveInFlightRef.current || settingsSaveInFlightRef.current) throw new Error("SAVE_PENDING");
          const result = await window.plannerApi.reviewTaskSplit!(activeCloudUserId, request);
          queuedRemoteRefreshRef.current = true;
          void refreshQueuedRemote().catch(() => { queuedRemoteRefreshRef.current = true; });
          return result;
        },
      } : undefined} onOpenProjectMetrics={metricsAvailable ? openProjectMetrics : undefined} onProjectUpdate={updateProject} projectProgress={addType === "project" && editingProjectProgressId && findProgressBlock(editingProjectProgressId)?.projectId === editingId ? findProgressBlock(editingProjectProgressId) : undefined} onSaveProjectProgress={block => runProjectProgressMutation({ kind: "edit", block })} onDeleteProjectProgress={deleteProjectProgress} onProjectArchive={setProjectArchived} onAddProjectTask={addProjectDrawerTask} onToggleProjectTask={toggleTaskDone} onOpenProjectTask={openTaskEdit} onOccurrenceOutcome={setRecurringOccurrenceOutcome} menuRepeat={menuRepeat} habitsEnabled={habitsEnabled} engagementEnabled={engagementEnabled} type={addType} setType={(type) => { if (type === "habit" && !habitsEnabled) return; setAddType(type); if (!editingId) { const initial = defaultForm(type); drawerInitialFormRef.current = initial; setForm(initial); } }} form={form} setForm={setForm} projects={projects} editing={Boolean(editingId)} task={tasks.find((task) => task.id === editingId)} project={projects.find((project) => project.id === editingId)} habit={(data.habits || []).find((habit) => habit.id === editingId)} today={today} onClose={() => closeTaskDrawer(editingId && addType === "task" ? { autoSave: true } : undefined)} onSave={saveForm} onDelete={deleteEditingItem} onCopy={copyEditingTask} onTaskUpdate={updateTask} onQuickReschedule={quickRescheduleTask} onEditSchedule={editTaskSchedule} weekStartsOn={settings.weekStartsOn} onLocateTimeline={locateTaskOnTimeline} onLocateTree={treeView ? locateTaskInTree : undefined} onProjectColorChange={(projectId, color) => updateProject(projectId, { color })} onCompleteProject={completeProject} onToggleDone={() => toggleTaskDone(editingOccurrence ? buildRecurrenceOccurrenceId(editingOccurrence.taskId, editingOccurrence.scheduledDate, editingOccurrence.scheduledStart) : editingRecordId || editingId)} onCreateProject={quickCreateProject} editingRecordId={editingRecordId} setEditingRecordId={setEditingRecordId} editingOccurrence={editingOccurrence} data={data} saveData={next=>saveTaskOperation(next,"edit")} onSaveRecurrence={saveTaskRecurrence} onCancelAllRecurrence={cancelAllRecurringFuture} aiEnabled={!productDemo && aiEnabled} subtaskAiLoading={subtaskAiBusyId === editingId} subtaskAiRevealIds={subtaskAiRevealIds} onGenerateSubtasks={(taskId) => void generateTaskSubtasks(taskId)} lang={lang} compactSummary={compactLayout && mobileTaskSummary} onCompactActionSuccess={(message) => { void closeTaskDrawer(); showToast(message); }} onShowMore={() => setMobileTaskSummary(false)} /></Suspense>}
      {!productAiPresentation && !workspaceChatPanel && aiPanel}
      {commandPresence.present && (commandOpen || !workspacePanel) && <Suspense fallback={null}><CommandPalette closing={commandPresence.closing} query={commandQuery} data={data} settings={settings} readingBooks={readingEnabled ? reading.library?.books : undefined} lang={lang} embeddedInput={!compactLayout && !productDemo} aiEnabled={!productDemo && aiEnabled && ((authState?.mode === "cloud" && Boolean(authState.user)) || hasLocalAiAuth)} onQuery={setCommandQuery} onClose={() => setCommandOpen(false)} onChoose={chooseCommand} onToggleTask={toggleTaskDone} registerKeyHandler={(handler) => { commandKeyHandlerRef.current = handler; }} /></Suspense>}
      {!productDemo && <Suspense fallback={null}><ShortcutAssistLayer lang={lang} cheatsheetOpen={shortcutsModalOpen} activeChord={activeChord} kbdSelection={kbdSelection} placing={Boolean(mobilePlacement)} onOpenCheatsheet={() => setShortcutsModalOpen(true)} onCloseCheatsheet={() => setShortcutsModalOpen(false)} onOpenSettingsShortcuts={() => { setShortcutsModalOpen(false); openSettingsSection("shortcuts"); }} /></Suspense>}
      {!productDemo && voiceHudSession && voiceHostRef.current && <Suspense fallback={null}><VoiceQuickHud key={voiceHudSession.id} open pressedAt={voiceHudSession.pressedAt} shortcutReleased={voiceHudSession.released} retriggerSeq={voiceHudSession.retriggerSeq} retriggerAt={voiceHudSession.retriggerAt} retriggerReleased={voiceHudSession.retriggerReleased} lang={lang} dark={effectiveTheme === "dark"} shortcut={settings?.voiceHudShortcut || "Alt+N"} contextLabel={voiceContextLabel} host={voiceHostRef.current} onClose={() => setVoiceHudSession(null)} /></Suspense>}
      {!productDemo && window.desktopApi && <Suspense fallback={null}><PostUpdateNotice lang={lang} compactLayout={compactLayout} onNavigate={openSettingsSection} /></Suspense>}
      {drag?.kind === "block" && drag.pointer && draggedTask && !timelineSnapActive && (
        <TaskDragLayer
          pointer={drag.pointer}
          sourceRect={{ width: drag.sourceRect?.width || 220, height: drag.sourceRect?.height || Math.max(timeBlockHeight(draggedTask.scheduledStart || "09:00", draggedTask.scheduledEnd || addMinutes(draggedTask.scheduledStart || "09:00", drag.duration)), SLOT_HEIGHT) }}
          offset={drag.offset || { x: 24, y: Math.min((drag.sourceRect?.height || SLOT_HEIGHT) / 2, 32) }}
        >
          <TimeBlock
            task={draggedTask}
            preview={null}
            projectName={projectName(draggedTask)}
            projects={projects}
            hovered={false}
            onHover={() => {}}
            onSelect={() => {}}
            onEdit={() => {}}
            onToggleDone={() => {}}
            onTaskUpdate={() => {}}
            onProjectChange={() => {}}
            onProjectColorChange={() => {}}
            onCreateProject={() => {}}
            onDragStart={() => {}}
            onResizeStart={() => {}}
            extraStyle={{ position: "relative", top: 0, left: 0, width: "100%", height: "100%" }}
            viewMode={timelineView === "month" ? "daily" : timelineView}
            lang={lang}
            dayStartHour={dayStartHour}
            dragState="overlay"
          />
          {draggedTask.projectProgressBlockId && (drag.overReturn || (drag.outsideTimeline && drag.overCandidatePanel)) && (
            <span className="df-project-drop-hint" role="status">{lang === "zh" ? "松手后从时间轴移除" : "Release to remove from timeline"}</span>
          )}
        </TaskDragLayer>
      )}
      {drag?.source === "allDay" && drag.pointer && !hoverSlot && !allDayDragDate && !dragOverlay && <FloatingShelfDragPreview task={draggedTask} pointer={drag.pointer} candidateTarget={candidateDropActive} lang={lang} />}
      {drag?.source === "candidate" && drag.pointer && draggedTask && !timelineSnapActive && (
        <TaskDragLayer pointer={drag.pointer} sourceRect={drag.sourceRect || { width: 360, height: 44 }} offset={drag.offset || { x: 24, y: 22 }}>
          <TaskCard
            task={draggedTask}
            projects={projects}
            focusDate={today}
            placementPreview={null}
            placementChoices={[]}
            onQuickDuration={() => {}}
            onProjectChange={() => {}}
            onDelete={() => {}}
            onStartPlacementPreview={() => {}}
            onCancelPlacementPreview={() => {}}
            onConfirmPlacementPreview={() => {}}
            onConfirmPlacementChoice={() => {}}
            onScheduleDate={() => {}}
            onSaveDueDate={() => {}}
            onSaveRecurrence={() => {}}
            onClick={() => {}}
            onPointerDragStart={() => {}}
            onToggleDone={() => {}}
            onToggleSubtask={() => {}}
            onSubtaskDragStart={() => {}}

            onMarkUnfinished={() => {}}
            onUnschedule={() => {}}
            onMetaUpdate={() => {}}
            dragState="overlay"
            lang={lang}
          />
          {candidateDropTarget?.kind === "project" && <span className="df-project-drop-hint" role="status">{lang === "zh" ? "松手后归属此项目" : "Release to assign to this project"}</span>}
          {candidateDropTarget?.kind === "task" && <span className="df-project-drop-hint" role="status">{lang === "zh"
            ? `松手后放到目标${candidateDropTarget.position === "before" ? "上方" : "下方"}`
            : `Release to place ${candidateDropTarget.position === "before" ? "above" : "below"}`}</span>}
        </TaskDragLayer>
      )}
      {dragOverlay && dragOverlayTask && drag?.source !== "candidate" && !timelineSnapActive && (
        <TaskDragLayer pointer={dragOverlayPointer} sourceRect={{ width: dragOverlay.sourceRect.width, height: dragOverlay.sourceRect.height }} offset={dragOverlay.offset}>
          <TaskCard
            task={activeDragItem?.taskSnapshot || dragOverlayTask.task}
            projects={projects}
            focusDate={today}
            placementPreview={null}
            placementChoices={[]}
            onQuickDuration={() => {}}
            onProjectChange={() => {}}
            onDelete={() => {}}
            onStartPlacementPreview={() => {}}
            onCancelPlacementPreview={() => {}}
            onConfirmPlacementPreview={() => {}}
            onConfirmPlacementChoice={() => {}}
            onScheduleDate={() => {}}
            onSaveDueDate={() => {}}
            onSaveRecurrence={() => {}}
            onClick={() => {}}
            onPointerDragStart={() => {}}
            onToggleDone={() => {}}
            onToggleSubtask={() => {}}
            onSubtaskDragStart={() => {}}

            onMarkUnfinished={() => {}}
            onUnschedule={() => {}}
            onMetaUpdate={() => {}}
            dragState="overlay"
            lang={lang}
          />
        </TaskDragLayer>
      )}
      {dragOverlay && !dragOverlayTask && drag?.kind !== "block" && <UnifiedDragOverlay snapshot={dragOverlay} pointer={dragOverlayPointer} />}
      {!dockFeedback && toastNotice}
      {coursePopover && (
        <Suspense fallback={null}>
          <CourseQuickPopover
            background={coursePopover.background}
            anchor={coursePopover.anchor}
            initialMode={coursePopover.mode}
            lang={lang}
            onClose={() => setCoursePopover(null)}
            onSkip={() => skipTimelineCourse(coursePopover.background)}
            onMarkHoliday={() => markTimelineHoliday(coursePopover.background.scheduledDate)}
            onReschedule={(target) => rescheduleTimelineCourse(coursePopover.background, target)}
            onOpenTimetable={() => openSettingsSection({ category: "plugins", pluginOwner: "official:class-timetable" })}
          />
        </Suspense>
      )}
      <MenuLayer menus={menus} lang={lang}/>
    </div>
    </WorkspaceMenus.Provider>
  );
}

function FloatingShelfDragPreview({ task, pointer, candidateTarget, lang }: { task?: Task; pointer: { x: number; y: number }; candidateTarget: boolean; lang: Language }) {
  if (!task) return null;
  const hint = candidateTarget
    ? (lang === "zh" ? "放回任务" : "Return to Tasks")
    : (lang === "zh" ? "拖到时间轴安排" : "Drag to timeline to schedule");
  return <div className={`df-floating-unschedule df-floating-shelf-drag${candidateTarget ? " candidate-target" : ""}`} style={{ left: pointer.x + 14, top: pointer.y + 14 }}><strong>{task.title}</strong><span>{hint}</span></div>;
}


type CandidateTimeSettings = {
  date: string;
  startTime: string;
  durationMinutes: number;
  allDay: boolean;
  clearSchedule?: boolean;
};

function habitDragTask(habit: Habit, dueDate: string): Task {
  const duration = Math.max(habit.defaultDurationMinutes || 15, 5);
  return {
    id: habitDragTaskId(habit.id),
    title: habit.title,
    projectId: habit.projectId,
    dueDate,
    category: "personal",
    priority: null,
    notes: "",
    goalId: "",
    completed: false,
    estimatedHours: duration / 60,
    createdAt: "",
    updatedAt: "",
  };
}

function TaskMetaIconBar({ task, lang, onUpdate }: { task: Task; lang: Language; onUpdate?: (patch: Partial<Task>) => void }) {
  const [open, setOpen] = useState<"status" | "importance" | null>(null);
  const state = normalizeTaskState(task);
  const labels = buildTaskMetaBadges(task, lang).reduce((map, badge) => ({ ...map, [badge.key]: badge.label }), {} as Record<"status" | "importance" | "urgency", string>);
  const zh = lang === "zh";
  const close = () => setOpen(null);
  const chooseStatus = (status: "backlog" | "doing" | "done") => {
    onUpdate?.(workflowStatusForPatch(status));
    close();
  };
  const chooseImportance = (importance: NullablePriority) => {
    onUpdate?.({ importance });
    close();
  };
  return (
    <span className="df-task-meta-icons" onClick={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
      <span className="df-meta-icon-wrap">
        <button type="button" className={`df-meta-icon status-${state.workflow}`} title={labels.status} aria-label={labels.status} onClick={() => setOpen(open === "status" ? null : "status")}>
          <span className="df-meta-symbol status" aria-hidden="true" />
        </button>
        {open === "status" && (
          <span className="df-meta-menu">
            <button className={state.workflow === "backlog" ? "active" : ""} onClick={() => chooseStatus("backlog")}>{zh ? "待办" : "Todo"}</button>
            <button className={state.workflow === "doing" ? "active" : ""} onClick={() => chooseStatus("doing")}>{zh ? "进行中" : "Doing"}</button>
            <button className={state.workflow === "done" ? "active" : ""} onClick={() => chooseStatus("done")}>{zh ? "完成" : "Done"}</button>
          </span>
        )}
      </span>
      <span className="df-meta-icon-wrap">
        <button type="button" className={`df-meta-icon importance-${state.importance || "empty"}`} title={labels.importance} aria-label={labels.importance} onClick={() => setOpen(open === "importance" ? null : "importance")}>
          <span className="df-meta-symbol importance" aria-hidden="true" />
        </button>
        {open === "importance" && (
          <span className="df-meta-menu">
            <button className={!state.importance ? "active" : ""} onClick={() => chooseImportance(null)}>{zh ? "无" : "None"}</button>
            <button className={state.importance === "high" ? "active" : ""} onClick={() => chooseImportance("high")}>{zh ? "重要" : "Important"}</button>
            <button className={state.importance === "medium" ? "active" : ""} onClick={() => chooseImportance("medium")}>{zh ? "一般" : "Normal"}</button>
            <button className={state.importance === "low" ? "active" : ""} onClick={() => chooseImportance("low")}>{zh ? "不重要" : "Low"}</button>
          </span>
        )}
      </span>
    </span>
  );
}

/** Icon for tasks that were returned to planning but still show on timeline.
 *  Three horizontal bars + a checkmark in the bottom-right.
 *  Uses the project color for fill/stroke via currentColor. */

function SnappedTimelineDragBlock({ task, showRange, startTime, duration, projectName, projects, viewMode, lang, extraStyle, dayStartHour = 0, hourHeight = HOUR_HEIGHT }: { task?: Task; showRange?: boolean; startTime: string; duration: number; projectName: string; projects: Project[]; viewMode: "daily" | "3day" | "weekly"; lang: Language; extraStyle?: CSSProperties; dayStartHour?: number; hourHeight?: number }) {
  if (!task) return null;
  const snappedTask = { ...task, scheduledStart: startTime, scheduledEnd: addMinutes(startTime, duration) };
  return (
    <TimeBlock
      task={snappedTask}
      showRange={showRange}
      preview={null}
      projectName={projectName}
      projects={projects}
      hovered={false}
      projectInteractive={false}
      onHover={() => {}}
      onSelect={() => {}}
      onEdit={() => {}}
      onToggleDone={() => {}}
      onTaskUpdate={() => {}}
      onProjectChange={() => {}}
      onProjectColorChange={() => {}}
      onCreateProject={() => {}}
      onDragStart={() => {}}
      onResizeStart={() => {}}
      extraStyle={{ ...extraStyle, position: "absolute", zIndex: 6, pointerEvents: "none", transition: "top var(--motion-instant) var(--motion-ease), left var(--motion-instant) var(--motion-ease)" }}
      viewMode={viewMode}
      lang={lang}
      dayStartHour={dayStartHour}
      hourHeight={hourHeight}
      dragState="overlay"
    />
  );
}

function AllDayDropPreview({ task, projects, lang }: { task: Task; projects: Project[]; lang: Language }) {
  const color = projects.find((project) => String(project.id) === String(task.projectId || ""))?.color || categories[task.category]?.color;
  const isEvent = isEventDisplayTask(task);
  return <TaskBlock as="div" variant="allDay" appearance="calm" priority={taskBlockPriorityFor(task.priority)} checked={!isEvent && task.completed} projectColor={color} dragState="overlay" className="df-all-day-block df-all-day-drop-preview" lang={lang}>
    <TaskBlockRow className="df-all-day-row">
      {!isEvent && <TaskCheckbox lang={lang} checked={task.completed} tone={normalizeTaskCheckTone(task)} priority={task.priority}>{task.completed ? "✓" : ""}</TaskCheckbox>}
      <TaskBlockContent className="df-all-day-main" title={task.title} />
    </TaskBlockRow>
  </TaskBlock>;
}

function AllDayBlock({ compactMenu, task, resolvedUnfinished, engagementEnabled, dragging, projectName, projects, onEdit, onToggleDone, onProjectChange, onProjectColorChange, onCreateProject, onPointerDragStart, lang }: { compactMenu: boolean; task: Task; resolvedUnfinished: boolean; engagementEnabled?: boolean; dragging?: boolean; projectName: string; projects: Project[]; onEdit: () => void; onToggleDone: () => void; onProjectChange: (projectId: string) => void; onProjectColorChange: (projectId: string, color: string) => void; onCreateProject: (title: string) => void; onPointerDragStart: (event: React.PointerEvent) => void; lang: Language }) {
  const [projectOpen, setProjectOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const projectBtnRef = useRef<HTMLButtonElement>(null);
  const stripeColor = projects.find((project) => String(project.id) === String(task.projectId || ""))?.color || categories[task.category].color;
  const isEvent = isEventDisplayTask(task);
  const isExternalEvent = isExternalCalendarDisplayTask(task);
  const isReturnedUnfinished = task.executionStatus === "returned_unfinished";
  const isSkipped = task.executionStatus === "skipped";
  const [badgeWidth, setBadgeWidth] = useState(0);
  useLayoutEffect(() => {
    if (!compactMenu) setProjectOpen(false);
    if (compactMenu && hovered && projectBtnRef.current) {
      setBadgeWidth(projectBtnRef.current.offsetWidth);
    } else {
      setBadgeWidth(0);
    }
  }, [compactMenu, hovered]);
  const allDayTooltip = isExternalEvent
    ? `${task.title} · ${lang === "zh" ? "外部日历（只读）" : "External calendar (read-only)"}`
    : isReturnedUnfinished
      ? `${task.title} · ${lang === "zh" ? "已回到规划，可重新安排" : "Returned to planning"}`
      : task.title;
  return (
    <TaskBlock menuTask={task} menuScope="timeline" lang={lang} engagement={engagementEnabled && !isEvent ? normalizeEngagement(task.engagement) : undefined} as="article" variant="allDay" appearance="calm" priority={taskBlockPriorityFor(task.priority)} checked={!isEvent && task.completed} selected={projectOpen} dragging={dragging} projectColor={stripeColor} className={`df-all-day-block ${!isEvent && task.completed ? "completed" : ""} ${isEvent ? "is-event" : ""} ${isExternalEvent ? "is-external-calendar" : ""} ${isReturnedUnfinished ? "returned-unfinished" : ""} ${isSkipped ? "skipped" : ""} ${projectOpen ? "project-open" : ""}${dragging ? " is-dragging" : ""}`} dataAttrs={{ "task-id": task.id, "vt-date": task.scheduledDate || task.plannedForDate, kind: isEvent ? "event" : "task", "resolved-unfinished": resolvedUnfinished ? "true" : undefined, readonly: isEvent ? "true" : undefined }} style={{ "--badge-width": badgeWidth ? `${badgeWidth}px` : "0px" } as CSSProperties} onPointerDown={isEvent || isSkipped ? undefined : onPointerDragStart} onClick={task.fixedCourse ? undefined : onEdit} onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setProjectOpen(false); setHovered(false); }} title={allDayTooltip}>
      <TaskRecurrenceIndicator recurrence={task.recurrence} lang={lang} />
      <TaskBlockRow className="df-all-day-row">
        {!isEvent && <TaskCheckbox lang={lang} checked={task.completed} tone={normalizeTaskCheckTone(task)} priority={task.priority} returned={isReturnedUnfinished || isSkipped} title={allDayTooltip} onClick={(event) => {
          event.stopPropagation();
          onToggleDone();
        }}>{task.completed ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6l3 3 5-6" /></svg> : isSkipped ? <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l6 6M9 3L3 9" /></svg> : isReturnedUnfinished ? <ReturnedToPlanIcon /> : ""}</TaskCheckbox>}
        <TaskBlockContent className="df-all-day-main" title={task.title}>
          {isExternalEvent && <span className="df-external-calendar-label">{lang === "zh" ? "外部日历" : "External"}</span>}
        </TaskBlockContent>
        {!isEvent && !dragging && <TaskMoreButton task={task} lang={lang} />}
        {compactMenu && !isEvent && hovered && <TaskActions className="df-all-day-actions" onClick={(event) => event.stopPropagation()}>
          <button ref={projectBtnRef} className="df-block-project" title={projectName} onClick={(event) => { event.stopPropagation(); setProjectOpen((open) => !open); }}># {projectName}</button>
        </TaskActions>}
      </TaskBlockRow>
      {compactMenu && projectOpen && projectBtnRef.current && createPortal(
          <div style={{ position: 'fixed', inset: 0, zIndex: 99998 }} onClick={() => setProjectOpen(false)}>
            <div className="df-project-popover-portal ui-divided-list" onClick={(event) => event.stopPropagation()} style={{
              top: projectBtnRef.current.getBoundingClientRect().bottom + 8,
              left: Math.max(8, projectBtnRef.current.getBoundingClientRect().right - 220),
            } as CSSProperties}>
              <button type="button" onClick={() => { onProjectChange(""); setProjectOpen(false); }}>{t(lang, "timeBlock.unassigned")}</button>
              {projects.filter((project) => !project.archivedAt).map((project) => <ProjectChoice key={project.id} project={project} selected={String(project.id) === String(task.projectId)} onChoose={() => { onProjectChange(project.id); setProjectOpen(false); }} onColorChange={(color) => onProjectColorChange(project.id, color)} />)}
              <ProjectCreateRow lang={lang} value={newProjectTitle} onValueChange={setNewProjectTitle} onCreate={() => { onCreateProject(newProjectTitle); setNewProjectTitle(""); setProjectOpen(false); }} />
            </div>
          </div>,
          document.querySelector('.df-app') || document.body
        )}
    </TaskBlock>
  );
}

function NowLine({ extraStyle, getTop, lang, inDayColumn, dayStartHour = 0, hourHeight = HOUR_HEIGHT, highlighted }: {
  extraStyle?: CSSProperties; getTop?: (time: string) => number; lang: Language;
  inDayColumn?: boolean; dayStartHour?: number; hourHeight?: number; highlighted?: boolean;
}) {
  const [now, setNow] = useState(workspaceNow);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      setNow(workspaceNow());
      timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000);
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const top = getTop?.(time) ?? timeBlockTop(time, dayStartHour, hourHeight);
  return <div className={`df-now-line${highlighted ? " is-return-highlighted" : ""}`} data-day-column={inDayColumn || undefined} style={{ ...extraStyle, top }}>
    <time dateTime={time} aria-label={lang === "zh" ? `现在 ${time}` : `Current time ${time}`}>{time}</time>
  </div>;
}

const rootElement = document.getElementById("root")!;
const rootKey = "__plannerRoot";
const rootWindow = window as typeof window & { [rootKey]?: ReturnType<typeof createRoot> };
const root = rootWindow[rootKey] ?? createRoot(rootElement);
rootWindow[rootKey] = root;
const routeSearchParams = new URLSearchParams(window.location.search);
const isCompactWindowRoute = routeSearchParams.get("compactWindow") === "1";
const PasswordRecoveryPage = lazy(() => import("./PasswordRecoveryPage"));
const isRecoveryCallback = window.location.pathname === "/reset-password" || isPasswordRecoveryCallback(new URL(window.location.href));
function RecoveryScreen() {
  useSystemTheme(null, true);
  return <Suspense fallback={<ExecuteSkeleton />}><PasswordRecoveryPage lang={detectSystemLanguage()} getApi={requireCloudAuthenticationApi} onRequest={sendPasswordResetEmail} /></Suspense>;
}
if (!productDemo && (isRecoveryCallback || window.desktopApi || /^\/app(?:\/|$)/.test(window.location.pathname))) {
  document.title = "NavoPath";
}
root.render(
  isRecoveryCallback
    ? <RecoveryScreen />
    : window.location.pathname === "/plugin-guide"
        ? <Suspense fallback={<div className="df-loading-inline">Loading guide...</div>}><PluginGuidePageLazy /></Suspense>
      : window.location.pathname === "/guidelines" || window.location.pathname === "/plugin-guidelines"
        ? <Suspense fallback={<div className="df-loading-inline">Loading API docs...</div>}><PluginGuidePageLazy /></Suspense>
      : <FullscreenErrorBoundary onReport={() => {
          if (productDemo && parent !== window) parent.postMessage({ channel: "navopath-product-demo", type: "error" }, location.origin);
        }}><App /></FullscreenErrorBoundary>,
);
