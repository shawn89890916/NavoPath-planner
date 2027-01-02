import { renderHighlightedTitle } from "./components/searchHighlight";
import { UiSparklesIcon } from "./components/UiIcons";
import { Suspense, lazy, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { UiChevronLeftIcon, UiChevronRightIcon, UiPencilIcon, UiPlusIcon, UiRefreshIcon } from "./components/UiIcons";
import { extensionService } from "./extensions/service";
import { t } from "./i18n";
import {
  pluginPageAnchor,
  pluginSettingsDestinations,
  pluginSettingsOwner,
  searchPluginSettings,
  type PluginSettingsDestination,
} from "./pluginSettingsNavigation";
import type { ReadingLibrary } from "./reading/model";
import type { TaskOperationKind } from "./components/TaskOperationHistory";
import type { ReadingMutate } from "./reading/ReadingShelf";
import { ConnectionAddMenu } from "./components/ConnectionAddMenu";
import { useSettingsAnchor } from "./settings/useSettingsAnchor";
import {
  SETTINGS_SEARCH_ENTRIES,
  normalizeSettingsTarget,
  searchSettings,
  settingsCategoryLabel,
  settingsPrimaryCategory,
  settingsSearchPath,
  visibleSettingsCategories,
  type SettingsTarget,
  type SettingsTargetInput,
} from "./settingsNavigation";
import {
  SETTINGS_REGISTRY,
  canUndoPreference,
  getModifiedPreferences,
  recordPreferenceUndo,
  resetRegisteredPreferences,
  type PreferenceUndo,
} from "./settingsRegistry";
import type { Language, PlannerData, Settings, WidgetAction } from "./types";
import { useModalFocus } from "./useModalFocus";
import { resolveEffectiveTheme, systemIsDark, type EffectiveTheme } from "./utils/theme";

import { nativeFeatureActive } from "./extensions/nativeFeatures";
import "./settings/SettingsPanel.css";

const AiSettings = lazy(() => import("./settings/AiSettings"));
const WidgetSettings = lazy(() => import("./settings/WidgetSettings"));
const MetricsSettings = lazy(() => import("./settings/MetricsSettings"));
const ExtensionSettings = lazy(() => import("./extensions/ExtensionSettings").then((module) => ({ default: module.ExtensionSettings })));

import { flushSync } from "react-dom";
import { SelectionIndicator } from "./components/SelectionIndicator";
import { SettingNotice, SettingRow, SettingSection, SettingToggle, SettingsSearchScope } from "./components/SettingsControls";
import { Button, CloseButton, IconButton, Input, Modal } from "./components/UiPrimitives";
import { runMotionTransition } from "./motion";
import { useFeedbackPresence } from "./useMotionPresence";
import { saveFeedbackLabel, type SavePhase } from "./motion/feedback";
import { MobileSheetDismissHandle } from "./WorkspacePresentation";

import { AboutPanel } from "./settings/AboutPanel";
import { ExternalCalendarManager, calendarFeedErrorMessage } from "./settings/AccountControls";
const AccountDataSettings = lazy(() => import("./settings/AccountDataSettings").then((module) => ({ default: module.AccountDataSettings })));
import { AppearanceSettings } from "./settings/AppearanceSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { uploadAvatar } from "./settings/ProfileAndTransfer";
import { SettingsCategoryIcon, SettingsHome } from "./settings/SettingsHome";
import { useSettingsSearch } from "./settings/SettingsSearch";
import { WorkflowSettings } from "./settings/WorkflowSettings";

const ReadingSettings = lazy(() => import("./reading/ReadingSettings"));

import { SP_PLUGIN_KEY, spPluginConnection } from "./connectionProviders";
const ConnectionProviders = lazy(() => import("./components/ConnectionProviders"));
const CalDavManager = lazy(() => import("./components/CalDavManager"));

const McpTokenManager = lazy(() => import("./components/McpTokenManager"));

const SyncBridgeManager = lazy(() => import("./components/SyncBridgeManager"));

const ACCENT_PRESETS = ["#D7816A", "#584D3D", "#7EA172", "#0F0326", "#BE185D", "#D97706", "#2563EB"];

export type UtilityPanelProps = {
  kind: "settings" | "about";
  settings: Settings;
  effectiveTheme?: EffectiveTheme;
  initialSection?: SettingsTargetInput;
  compactLayout: boolean;
  data: PlannerData;
  authEmail: string;
  readingLibrary: ReadingLibrary | null;
  readingBusy: boolean;
  onReadingLibraryChange: ReadingMutate;
  onClose: () => void;
  onRestartOnboarding: () => void;
  onSave: (patch: Partial<Settings>) => void | Promise<void>;
  onSaveProfile: (patch: Partial<Pick<Settings, "displayName" | "avatarDataUrl">>) => Promise<void>;
  onWidgetAction: (action: WidgetAction) => void;
  accountScope?: string;
  onCustomizeToolbar?: () => void;
  onSaveData: (next: PlannerData) => void | Promise<void>;
  onSaveOperation?: (next: PlannerData, kind?: TaskOperationKind, options?: { title?: string; titles?: string[]; toast?: string }) => void | Promise<void>;
  isCurrentWorkspace?: () => boolean;
  onClearChatHistory: () => void;
  onShowAbout: () => void;
  gentleScope?: string;
  onOpenNotifications?: () => void;
  onSignOut?: () => void;
  onDeleteAccount?: () => void;
  onSyncNow?: (direction?: "push" | "pull" | "both") => Promise<boolean> | void;
  isManualSyncing?: boolean;
  cloudReady?: boolean;
  cloudLogin?: import("react").ReactNode;
  checkCloudAvailability?: () => Promise<boolean>;
  offlineCopy?: boolean;
  onOpenDeviceWorkspace?: () => void;
  onMergeDeviceWorkspace?: () => void;
  accounts?: import("./types").StoredAccountSummary[];
  activeAccountId?: string | null;
  cloudConfigured?: boolean;
  accountSwitchBusy?: boolean;
  workspaces?: import("./types").WorkspaceInfo[];
  activeWorkspaceId?: string;
  onSwitchWorkspace?: (workspaceId: string, label?: string) => Promise<void>;
  onCreateWorkspace?: (info: { id: string; title: string; icon: string }) => Promise<void>;
  onEditWorkspace?: (info: import("./types").WorkspaceInfo) => Promise<void>;
  onDeleteWorkspace?: (workspaceId: string) => Promise<{ deletedId: string; revokedTokenCount: number } | void>;
  onAddAccount?: (email: string, password: string, options?: { switchImmediately?: boolean }) => Promise<{ needsEmailCheck?: boolean }>;
  onSwitchAccount?: (accountId: string) => Promise<void>;
  onSwitchToLocalWorkspace?: () => Promise<void>;
  onSignOutAccount?: (accountId: string) => Promise<void>;
  onUpdateAccountMeta?: (accountId: string, patch: { label?: string; color?: string }) => void;
  settingsSavePhase?: SavePhase;
  lang: Language;
};
export function UtilityPanel(props: UtilityPanelProps) {
  return props.kind === "about" ? <AboutPanel lang={props.lang} onClose={props.onClose} /> : <SettingsShell {...props} />;
}
function SettingsShell({
  settings,
  effectiveTheme = resolveEffectiveTheme(settings, systemIsDark()),
  initialSection,
  compactLayout,
  data,
  authEmail,
  readingLibrary,
  readingBusy,
  onReadingLibraryChange,
  onClose,
  onRestartOnboarding,
  onSave: saveSettingsPatch,
  onSaveProfile,
  onWidgetAction,
  accountScope,
  onCustomizeToolbar,
  onSaveData,
  onSaveOperation,
  isCurrentWorkspace,
  onClearChatHistory,
  onShowAbout,
  gentleScope,
  onOpenNotifications,
  onSignOut,
  onDeleteAccount,
  onSyncNow,
  isManualSyncing,
  cloudReady,
  cloudLogin,
  checkCloudAvailability,
  offlineCopy,
  onOpenDeviceWorkspace,
  onMergeDeviceWorkspace,
  accounts,
  activeAccountId,
  cloudConfigured,
  accountSwitchBusy,
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onCreateWorkspace,
  onEditWorkspace,
  onDeleteWorkspace,
  onAddAccount,
  onSwitchAccount,
  onSwitchToLocalWorkspace,
  onSignOutAccount,
  onUpdateAccountMeta,
  settingsSavePhase = "idle",
  lang,
}: UtilityPanelProps) {
  const resolvedInitial = normalizeSettingsTarget(initialSection);
  const isDesktopRuntime = Boolean(window.desktopApi);
  const resolveRuntimeTarget = (target: SettingsTarget): SettingsTarget =>
    target.category === "plugins" &&
    (target.pluginOwner === SP_PLUGIN_KEY ||
      Boolean(target.pluginPage && target.pluginPage === spPluginConnection(extensionService.getSnapshot()).page?.id))
      ? { category: "integrations", anchor: "connection-super-productivity" }
      : !isDesktopRuntime &&
          (target.pluginOwner === "official:desktop-widget" ||
            ["portrait-window", "desktop-window-settings", "updates", "beta-updates", "auto-launch"].includes(target.anchor ?? ""))
        ? { category: "general" }
        : target;
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget>(resolveRuntimeTarget(resolvedInitial));
  const panelRef = useRef<HTMLElement>(null);
  useModalFocus(true, panelRef);
  const [batch, setBatch] = useState<typeof SETTINGS_REGISTRY>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    setNotice("");
    setError("");
  }, [settingsTarget]);
  const [modifiedOnly, setModifiedOnly] = useState(resolvedInitial.anchor === "modified-settings");
  const categories = visibleSettingsCategories(isDesktopRuntime);
  const [preferenceUndo, setPreferenceUndo] = useState<PreferenceUndo[]>([]);
  function onSave(patch: Partial<Settings>) {
    const at = Date.now();
    setPreferenceUndo((previous) => recordPreferenceUndo(previous, settings, patch, at));
    return saveSettingsPatch(patch);
  }
  const latestUndo = preferenceUndo.at(-1);
  function undoPreference() {
    if (!latestUndo || !canUndoPreference(latestUndo, settings)) return;
    saveSettingsPatch(latestUndo.before);
    setPreferenceUndo((previous) => previous.slice(0, -1));
  }
  const modifiedPreferences = getModifiedPreferences(settings);

  const [settingsHome, setSettingsHome] = useState(!initialSection && compactLayout);

  const extensionSnapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const previousPluginDestinations = useRef<PluginSettingsDestination[]>([]);
  const pluginDestinations = pluginSettingsDestinations(extensionSnapshot, previousPluginDestinations.current, lang);
  useEffect(() => {
    previousPluginDestinations.current = pluginDestinations;
  }, [pluginDestinations]);
  const activePluginOwner = pluginSettingsOwner(settingsTarget, extensionSnapshot);
  const selectedPluginDestination = pluginDestinations.find((destination) => destination.owner === activePluginOwner);
  const marketOpen = settingsTarget.category === "plugins" && settingsTarget.anchor === "plugin-market";
  const [pluginNavExpanded, setPluginNavExpanded] = useState(Boolean(activePluginOwner && activePluginOwner !== "official:navo-ai"));
  const pluginTitle = selectedPluginDestination?.title ?? (marketOpen ? (lang === "zh" ? "插件市场" : "Plugin market") : undefined);
  const pluginUpdateCount = Object.keys(extensionSnapshot.updates).filter(
    (key) => extensionSnapshot.preferences.installed[key]?.manifest.kind === "plugin",
  ).length;
  const selectedPluginPage = extensionSnapshot.settingsPages.find((page) => page.id === settingsTarget.pluginPage);
  const [navigationQuery, setNavigationQuery] = useState("");
  const searchActive = Boolean(navigationQuery.trim()) || modifiedOnly;
  const navigationResults = searchSettings(
    navigationQuery,
    lang,
    isDesktopRuntime,
    modifiedOnly ? new Set(modifiedPreferences.map((pref) => pref.search.id)) : undefined,
  );
  const matchingPluginPages = !modifiedOnly ? searchPluginSettings(pluginDestinations, navigationQuery) : [];
  // A reset can remove both the focused row and the confirmation's return target.
  useLayoutEffect(() => {
    if (!modifiedOnly || batch.length || document.activeElement !== document.body) return;
    panelRef.current?.querySelector<HTMLButtonElement>(".df-settings-modified")?.focus({ preventScroll: true });
  }, [modifiedOnly, batch.length, modifiedPreferences.length]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [widgetColorScheme, setWidgetColorScheme] = useState<"light" | "dark">("light");
  const settingsContentRef = useRef<HTMLDivElement | null>(null);
  const settingsHeadingRef = useRef<HTMLHeadingElement>(null);
  const panelTitleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [profileNameEditing, setProfileNameEditing] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState(settings.displayName || "");
  const [profileNameError, setProfileNameError] = useState("");
  const [profileNameSaving, setProfileNameSaving] = useState(false);
  const profileNameSaveInFlightRef = useRef(false);
  useEffect(() => {
    setSettingsTarget(resolveRuntimeTarget(normalizeSettingsTarget(initialSection)));
    setModifiedOnly(normalizeSettingsTarget(initialSection).anchor === "modified-settings");
    setSettingsHome(!initialSection && compactLayout);
    setProfileNameEditing(false);
  }, [initialSection, compactLayout]);
  useEffect(() => {
    if (!profileNameEditing) setProfileNameDraft(settings.displayName || "");
  }, [settings.displayName, profileNameEditing]);
  useEffect(() => {
    closeButtonRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!extensionService.isReady() || extensionSnapshot.busy || extensionSnapshot.updateBatch?.running) return;
    if ((activePluginOwner && !selectedPluginDestination) || (settingsTarget.pluginPage && !selectedPluginPage && !activePluginOwner))
      setSettingsTarget({ category: "plugins" });
  }, [
    activePluginOwner,
    selectedPluginDestination,
    settingsTarget.pluginPage,
    selectedPluginPage,
    extensionSnapshot.busy,
    extensionSnapshot.updateBatch?.running,
  ]);
  useEffect(() => {
    if (activePluginOwner && activePluginOwner !== "official:navo-ai") setPluginNavExpanded(true);
  }, [activePluginOwner]);
  useEffect(() => {
    if (activePluginOwner && settingsTarget.pluginPage && !settingsTarget.pluginOwner)
      setSettingsTarget((previous) => ({ ...previous, pluginOwner: activePluginOwner }));
  }, [activePluginOwner, settingsTarget.pluginPage, settingsTarget.pluginOwner]);
  useEffect(() => {
    if (settingsTarget.anchor === "shortcuts") setShortcutsOpen(true);
    if (settingsTarget.anchor?.startsWith("widget-light")) setWidgetColorScheme("light");
    if (settingsTarget.anchor?.startsWith("widget-dark")) setWidgetColorScheme("dark");
  }, [settingsTarget.anchor]);
  const save = useFeedbackPresence(settingsSavePhase === "idle" ? null : {
    phase: settingsSavePhase, label: saveFeedbackLabel(settingsSavePhase, lang, Boolean(cloudReady)),
  });
  useSettingsAnchor(settingsContentRef, settingsTarget, settingsHome || searchActive, widgetColorScheme);
  useEffect(() => {
    if (compactLayout && !settingsHome && !settingsTarget.anchor) settingsHeadingRef.current?.focus({ preventScroll: true });
  }, [compactLayout, settingsHome, settingsTarget]);

  const homePosition = useRef({ scroll: 0, query: "", modified: false });
  function navigateSettings(target: SettingsTarget) {
    if (settingsHome) {
      homePosition.current = {
        scroll: panelRef.current?.querySelector(".df-settings-home")?.scrollTop ?? 0,
        query: navigationQuery,
        modified: modifiedOnly,
      };
    }
    if (target.anchor === "modified-settings") {
      setModifiedOnly(true);
      setNavigationQuery("");
      return;
    }
    setModifiedOnly(false);
    if (target.anchor === "shortcuts") setShortcutsOpen(true);
    if (target.anchor?.startsWith("widget-light")) setWidgetColorScheme("light");
    if (target.anchor?.startsWith("widget-dark")) setWidgetColorScheme("dark");

    void runMotionTransition(
      () =>
        flushSync(() => {
          setSettingsTarget(resolveRuntimeTarget(normalizeSettingsTarget(target)));
          setNavigationQuery("");
          setHighlight(-1);
          setSettingsHome(false);
        }),
      { scope: "settings", direction: target.pluginOwner || target.pluginPage ? "forward" : activePluginOwner ? "backward" : "neutral" },
    );
  }
  function backToSettingsHome() {
    void runMotionTransition(
      () =>
        flushSync(() => {
          setSettingsTarget(resolveRuntimeTarget({ category: "general" }));
          setSettingsHome(true);
          setNavigationQuery(homePosition.current.query);
          setModifiedOnly(homePosition.current.modified);
        }),
      { scope: "settings", direction: "neutral" },
    );
  }
  useEffect(() => {
    if (!settingsHome) return;
    const home = panelRef.current?.querySelector(".df-settings-home");
    if (home) home.scrollTop = homePosition.current.scroll;
  }, [settingsHome]);
  const pluginNavId = useId();
  const pluginNavRows = (home: boolean) => (
    <>
      <button
        type="button"
        className="ui-choice-item df-settings-plugin-heading"
        aria-expanded={pluginNavExpanded}
        aria-controls={pluginNavId}
        onClick={() => setPluginNavExpanded((value) => !value)}
      >
        <span>{lang === "zh" ? "插件设置" : "Plugin settings"}</span>
        <UiChevronRightIcon />
      </button>
      <div className="df-settings-plugin-reveal" id={pluginNavId} aria-hidden={!pluginNavExpanded} inert={!pluginNavExpanded}>
        <div className={`df-settings-plugin-links ui-choice-list${home ? "" : " ui-choice-list--motion-selection"}`}>
          {!home && pluginNavExpanded && <SelectionIndicator activeKey={activePluginOwner || ""} />}
          {pluginDestinations.filter(item => item.owner !== "official:navo-ai").map((destination) => {
          const active = !searchActive && activePluginOwner === destination.owner;
          return (
            <button
              type="button"
              title={destination.title}
              className={`ui-choice-item df-settings-plugin-link${active ? " active" : ""}`}
              key={destination.owner}
              aria-current={active ? "page" : undefined}
              onClick={() => navigateSettings({ category: "plugins", pluginOwner: destination.owner })}
            >
              {destination.title}
            </button>
          );
        })}
        </div>
      </div>
      <button
        type="button"
        className={`ui-choice-item df-settings-plugin-add${marketOpen && !searchActive && !home ? " active" : ""}`}
        aria-current={marketOpen && !searchActive && !home ? "page" : undefined}
        onClick={() => navigateSettings({ category: "plugins", anchor: "plugin-market" })}
      >
        <UiPlusIcon size={15} />
        <span>{lang === "zh" ? "添加插件" : "Add plugins"}</span>
      </button>
    </>
  );
  const { modifiedTitle, modifiedLink, searchBar, searchResults: modifiedSearchResults, setHighlight } = useSettingsSearch({
    lang,
    navigationQuery,
    setNavigationQuery,
    modifiedOnly,
    setModifiedOnly,
    navigationResults,
    matchingPluginPages,
    modifiedPreferences,
    categories,
    settings,
    onSave,
    navigateSettings,
    setBatch,
  });

  const renderInlinePluginSettings = (owner: string) => {
    if (owner === "official:reading") {
      return (
        <Suspense fallback={null}>
          <ReadingSettings
            key={authEmail}
            lang={lang}
            active={nativeFeatureActive(extensionSnapshot, "reading")}
            library={readingLibrary}
            libraryBusy={readingBusy}
            onLibraryChange={onReadingLibraryChange}
          />
        </Suspense>
      );
    }
    if (owner === "official:cloud-drive-sync") {
      return (
        <SettingSection anchor="sync-bridge" title={lang === "zh" ? "云盘桥接" : "Cloud folder bridge"}>
          <Suspense fallback={null}>
            <SyncBridgeManager lang={lang} />
          </Suspense>
        </SettingSection>
      );
    }
    if (owner === "official:navo-ai") {
      return (
        <Suspense fallback={null}>
          <AiSettings
            {...{ lang, settings, data, cloudReady, onSave, onSaveData, onSaveOperation, onClearChatHistory, navigateSettings, setError }}
          />
        </Suspense>
      );
    }
    if (owner === "official:desktop-widget") {
      return (
        <Suspense fallback={null}>
          <WidgetSettings {...{ lang, settings, onSave, onWidgetAction, widgetColorScheme, setWidgetColorScheme }} />
        </Suspense>
      );
    }
    if (owner === "official:habits") {
      return (
        <SettingSection variant="grouped" anchor="habits" title={lang === "zh" ? "习惯" : "Habits"}>
          <SettingRow
            anchor="habit-candidates"
            title={lang === "zh" ? "在今日候选中显示习惯区" : "Show habits in today’s candidates"}
            description={
              lang === "zh" ? "隐藏此区不会删除习惯或历史记录。" : "Hiding this area does not remove habits or their history."
            }
            control={
              <SettingToggle
                checked={settings.featureHabitCandidatesEnabled !== false}
                ariaLabel={lang === "zh" ? "在今日候选中显示习惯区" : "Show habits in today’s candidates"}
                onChange={(next) => onSave({ featureHabitCandidatesEnabled: next })}
              />
            }
          />
        </SettingSection>
      );
    }
    if (owner === "official:metrics") {
      return (
        <Suspense fallback={null}>
          <MetricsSettings {...{ lang, settings, onSave }} />
        </Suspense>
      );
    }
    return null;
  };

  const selectedAccent = settings.executeAccentColor || settings.planningAccentColor || "";
  const defaultAccentLabel = lang === "zh" ? "主题默认" : "Theme default";
  const accentOptions = [...new Set(["", selectedAccent.toUpperCase(), ...ACCENT_PRESETS])];
  const saveAccent = (color: string) => onSave({ executeAccentColor: color, planningAccentColor: color });

  const renderLiveGroup = (groupKey: string) => {
    if (groupKey === "general") {
      return (
        <GeneralSettings
          {...{
            lang,
            settings,
            onSave,
            isDesktopRuntime,
            gentleScope,
            onOpenNotifications,
            openNotifications,
            navigateSettings,
            onRestartOnboarding,
            shortcutsOpen,
            setShortcutsOpen,
          }}
        />
      );
    }
    if (groupKey === "appearance") {
      return (
        <AppearanceSettings
          {...{
            lang,
            settings,
            onSave,
            extensionSnapshot,
            effectiveTheme,
            selectedAccent,
            saveAccent,
            accountScope: accountScope || activeAccountId || "local",
            onCustomizeToolbar: onCustomizeToolbar ? () => { onClose(); onCustomizeToolbar(); } : undefined,
          }}
        />
      );
    }
    if (groupKey === "workflow") {
      return <WorkflowSettings {...{ lang, settings, onSave, extensionSnapshot, pluginDestinations, navigateSettings }} />;
    }
    if (groupKey === "account-data") {
      return (
        <Suspense fallback={null}>
          <AccountDataSettings
            {...{
              lang,
              settings,
              data,
              onSave,
              onSaveData,
              onSaveOperation,
              isCurrentWorkspace,
              onSignOut,
              onDeleteAccount,
              onShowAbout,
              cloudReady,
              cloudLogin,
              checkCloudAvailability,
              offlineCopy,
              onOpenDeviceWorkspace,
              onMergeDeviceWorkspace,
              accounts,
              activeAccountId,
              cloudConfigured,
              accountSwitchBusy,
              onAddAccount,
              onSwitchAccount,
              onSwitchToLocalWorkspace,
              onSignOutAccount,
              onUpdateAccountMeta,
              workspaces,
              activeWorkspaceId,
              onSwitchWorkspace,
              onCreateWorkspace,
              onEditWorkspace,
              onDeleteWorkspace,
              isManualSyncing,
              onSyncNow,
              profileHero,
              isDesktopRuntime,
              navigateSettings,
              setError,
              setNotice,
            }}
          />
        </Suspense>
      );
    }
    if (groupKey.startsWith("plugin:")) {
      return renderInlinePluginSettings(groupKey.slice("plugin:".length));
    }
    return null;
  };

  const searchResults = (() => {
    if (modifiedOnly || !navigationQuery.trim()) return modifiedSearchResults;
    const trimmedLower = navigationQuery.trim().toLowerCase();
    const pickMatchBasis = (item: typeof navigationResults[number]): string | undefined => {
      const candidates = [
        lang === "zh" ? item.labelZh : item.labelEn,
        lang === "zh" ? item.descriptionZh : item.descriptionEn,
        lang === "zh" ? item.labelEn : item.labelZh,
        ...(item.keywords ? item.keywords.split(/\s+/) : []),
      ].filter((value): value is string => Boolean(value));
      return candidates.find((value) => value.toLowerCase().includes(trimmedLower));
    };
    type LiveGroup = { key: string; label: string; target: SettingsTarget; anchors: Set<string>; matchBasis: Map<string, string> };
    const groups = new Map<string, LiveGroup>();
    const jumpEntries: typeof navigationResults = [];
    const livePluginOwners = new Set([
      "official:navo-ai",
      "official:desktop-widget",
      "official:habits",
      "official:cloud-drive-sync",
    ]);

    for (const item of navigationResults) {
      let groupKey: string | null = null;
      let label = "";
      let target: SettingsTarget = item.target;

      if (item.target.category === "general" || item.target.category === "appearance" || item.target.category === "workflow" || item.target.category === "account-data") {
        groupKey = item.target.category;
        label = settingsCategoryLabel(item.target.category, lang);
        target = { category: item.target.category };
      } else if (item.target.category === "plugins" && item.target.pluginOwner && livePluginOwners.has(item.target.pluginOwner)) {
        const owner = item.target.pluginOwner;
        groupKey = `plugin:${owner}`;
        label = owner === "official:navo-ai"
          ? "Navo AI"
          : pluginDestinations.find((dest) => dest.owner === owner)?.title ?? settingsCategoryLabel("plugins", lang);
        target = { category: "plugins", pluginOwner: owner };
      } else if (item.target.category === "plugins" && (item.id === "metrics" || item.id.startsWith("metrics-"))) {
        groupKey = "plugin:official:metrics";
        label = pluginDestinations.find((dest) => dest.owner === "official:metrics")?.title ?? (lang === "zh" ? "指标" : "Metrics");
        target = { category: "plugins", pluginOwner: "official:metrics" };
      }

      if (!groupKey) {
        jumpEntries.push(item);
        continue;
      }

      let group = groups.get(groupKey);
      if (!group) {
        group = { key: groupKey, label, target, anchors: new Set<string>(), matchBasis: new Map<string, string>() };
        groups.set(groupKey, group);
      }
      const anchor = item.target.anchor || item.id;
      group.anchors.add(anchor);
      const basis = pickMatchBasis(item);
      if (basis && !group.matchBasis.has(anchor)) group.matchBasis.set(anchor, basis);
      if (anchor === "account") group.anchors.add("account-profile");
    }

    const liveGroups = Array.from(groups.values());
    if (!liveGroups.length && !jumpEntries.length && !matchingPluginPages.length) {
      return (
        <div className="df-settings-search-live">
          <div className="df-settings-search-results">
            <SettingSection>
              <SettingRow title={lang === "zh" ? "没有匹配的设置" : "No matching settings"} />
            </SettingSection>
          </div>
        </div>
      );
    }

    return (
      <div className="df-settings-search-live">
        {liveGroups.map((group) => (
          <section key={group.key} className="df-settings-search-group" aria-label={group.label}>
            <header className="df-settings-search-group-head">
              <h3>{group.label}</h3>
              <Button variant="text" className="df-settings-search-group-jump" onClick={() => navigateSettings(group.target)}>
                <span>{lang === "zh" ? "前往分区" : "Open section"}</span>
                <UiChevronRightIcon size={14} />
              </Button>
            </header>
            <SettingsSearchScope anchors={group.anchors} query={navigationQuery} matchBasis={group.matchBasis}>
              {renderLiveGroup(group.key)}
            </SettingsSearchScope>
          </section>
        ))}
        {(jumpEntries.length > 0 || matchingPluginPages.length > 0) && (
          <div className="df-settings-search-results">
            <SettingSection title={lang === "zh" ? "连接与插件" : "Connections & plugins"}>
              {jumpEntries.map((result) => (
                <SettingRow
                  key={result.id}
                  title={
                    <Button variant="text" className="df-settings-result-link" onClick={() => navigateSettings(result.target)}>
                      {renderHighlightedTitle(lang === "zh" ? result.labelZh : result.labelEn, navigationQuery, false)}
                    </Button>
                  }
                  description={settingsSearchPath(result, lang).split(" › ").slice(0, -1).join(" › ")}
                />
              ))}
              {matchingPluginPages.map((page) => (
                <SettingRow
                  key={page.id}
                  title={
                    <Button variant="text" className="df-settings-result-link" onClick={() => navigateSettings(page.target)}>
                      {renderHighlightedTitle(page.title, navigationQuery, false)}
                    </Button>
                  }
                  description={page.ownerTitle}
                />
              ))}
            </SettingSection>
          </div>
        )}
      </div>
    );
  })();

  const connection =
    settingsTarget.category === "integrations" && settingsTarget.anchor !== "connections"
      ? SETTINGS_SEARCH_ENTRIES.find((item) => item.id === settingsTarget.anchor)
      : undefined;
  const addOrigin = useRef<string | undefined>(undefined);
  const restoreAddFocus = useRef(false);
  const showConnectionAdd = !settingsHome && !searchActive && settingsTarget.category === "integrations"
    && (!settingsTarget.anchor || settingsTarget.anchor === "connections");
  useEffect(() => {
    if (showConnectionAdd && restoreAddFocus.current) {
      restoreAddFocus.current = false;
      panelRef.current?.querySelector<HTMLElement>(".df-connection-add-menu summary")?.focus({ preventScroll: true });
    }
    if (settingsTarget.anchor !== addOrigin.current) addOrigin.current = undefined;
  }, [showConnectionAdd, settingsTarget]);
  const directlyAdded = !!settingsTarget.anchor && settingsTarget.anchor === addOrigin.current;
  const advancedConnection = !directlyAdded && ["mcp", "calendar-feed"].includes(settingsTarget.anchor ?? "");
  const categoryTitle = settingsCategoryLabel(settingsTarget.category, lang);
  const title = modifiedOnly
    ? modifiedTitle
    : searchActive
      ? lang === "zh"
        ? "搜索设置"
        : "Search settings"
      : connection
        ? lang === "zh"
          ? connection.labelZh
          : connection.labelEn
        : pluginTitle || selectedPluginPage?.name || categoryTitle;
  const parent = searchActive
    ? undefined
    : connection
      ? {
          label: advancedConnection ? (lang === "zh" ? "高级连接" : "Advanced connections") : categoryTitle,
          go: () => {
            restoreAddFocus.current = directlyAdded;
            navigateSettings({ category: "integrations", anchor: directlyAdded ? undefined : advancedConnection ? "connection-advanced" : "connections" });
          },
        }
      : activePluginOwner || selectedPluginPage
        ? { label: categoryTitle, go: () => navigateSettings({ category: "plugins" }) }
        : undefined;
  const back = (
    <Button
      variant="text"
      className="df-settings-back-button"
      onClick={parent?.go ?? backToSettingsHome}
      aria-label={parent ? (lang === "zh" ? "返回" + parent.label : "Back to " + parent.label) : lang === "zh" ? "返回设置" : "Back to settings"}
    >
      <UiChevronLeftIcon size={16} />
      <span>{!compactLayout && parent ? parent.label : lang === "zh" ? "返回" : "Back"}</span>
    </Button>
  );
  async function commitProfileName() {
    if (profileNameSaveInFlightRef.current) return;
    const nextName = profileNameDraft.trim();
    if (!nextName || nextName === settings.displayName) {
      setProfileNameEditing(false);
      setProfileNameError("");
      return;
    }
    profileNameSaveInFlightRef.current = true;
    setProfileNameSaving(true);
    setProfileNameError("");
    try {
      await onSaveProfile({ displayName: nextName });
      setProfileNameEditing(false);
    } catch {
      setProfileNameError(lang === "zh" ? "保存失败，请重试。" : "Could not save. Please try again.");
    } finally {
      profileNameSaveInFlightRef.current = false;
      setProfileNameSaving(false);
    }
  }
  function openNotifications() {
    onClose();
    window.setTimeout(() => onOpenNotifications?.(), 220);
  }

  const profileHero = (
    <section className="df-settings-profile-hero" aria-label={lang === "zh" ? "当前账户" : "Current account"}>
      <label className="df-settings-avatar" title={lang === "zh" ? "点击编辑头像" : "Click to edit avatar"}>
        {settings.avatarDataUrl ? (
          <img src={settings.avatarDataUrl} alt="" />
        ) : (
          <span>{(settings.displayName || "N").slice(0, 1).toUpperCase()}</span>
        )}
        <span className="df-settings-avatar-edit" aria-hidden="true">
          <UiPencilIcon size={12} strokeWidth={2} />
        </span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            void uploadAvatar(event.target.files?.[0], lang, onSaveProfile, setProfileNameError);
            event.currentTarget.value = "";
          }}
        />
      </label>
      <div className="df-settings-profile-hero-copy">
        {profileNameEditing ? (
          <Input
            className="df-settings-profile-name-input"
            value={profileNameDraft}
            onChange={(event) => setProfileNameDraft(event.target.value)}
            onBlur={() => {
              void commitProfileName();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void commitProfileName();
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setProfileNameDraft(settings.displayName || "");
                setProfileNameError("");
                setProfileNameEditing(false);
              }
            }}
            disabled={profileNameSaving}
            autoFocus
            maxLength={64}
            aria-label={lang === "zh" ? "用户名" : "Username"}
          />
        ) : (
          <button
            type="button"
            className="df-settings-profile-name"
            onClick={() => {
              setProfileNameError("");
              setProfileNameEditing(true);
            }}
            aria-label={lang === "zh" ? "编辑用户名" : "Edit username"}
          >
            <strong>{settings.displayName || (lang === "zh" ? "NavoPath 用户" : "NavoPath user")}</strong>
            <UiPencilIcon size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
        {authEmail && <span>{authEmail}</span>}
        {profileNameError && (
          <span className="df-settings-profile-error" role="alert">
            {profileNameError}
          </span>
        )}
      </div>
    </section>
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (panelRef.current?.contains(event.target as Node | null)) return;
      if (document.querySelector(".ui-modal-overlay, .ui-shortcut-modal, .df-command-palette")) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || target.getAttribute("role") === "slider"));
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "/" || event.code === "Slash") {
        const searchInput = panelRef.current?.querySelector<HTMLInputElement>(".df-settings-search-bar input");
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const railButtons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>('.df-settings-rail [data-alt-select="settings-nav"]') || []);
        if (railButtons.length > 0) {
          event.preventDefault();
          const activeIndex = railButtons.findIndex((btn) => btn.getAttribute("aria-current") === "page" || btn === document.activeElement);
          const dir = event.key === "ArrowDown" ? 1 : -1;
          const next = activeIndex === -1 ? (dir > 0 ? 0 : railButtons.length - 1) : (activeIndex + dir + railButtons.length) % railButtons.length;
          railButtons[next]?.focus();
          railButtons[next]?.click();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <aside
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            if (event.target instanceof Element && event.target.closest(".ui-modal-overlay, [role=menu], [aria-expanded=true][aria-haspopup]")) {
              event.stopPropagation();
              return;
            }
            if (!searchActive && parent) {
              event.preventDefault();
              event.stopPropagation();
              parent.go();
              return;
            }
            if (searchActive) {
              event.preventDefault();
              event.stopPropagation();
              setNavigationQuery("");
              setModifiedOnly(false);
              setHighlight(-1);
            }
            return;
          }
          if (event.target instanceof Element && event.target.closest(".ui-modal-overlay, .ui-shortcut-modal, .df-command-palette")) return;
          const target = event.target instanceof HTMLElement ? event.target : null;
          const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || target.getAttribute("role") === "slider"));
          if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "/") {
            const searchInput = panelRef.current?.querySelector<HTMLInputElement>(".df-settings-search-bar input");
            if (searchInput) {
              event.preventDefault();
              searchInput.focus();
            }
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const railButtons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>('.df-settings-rail [data-alt-select="settings-nav"]') || []);
            if (railButtons.length > 0) {
              event.preventDefault();
              const activeIndex = railButtons.findIndex((btn) => btn.getAttribute("aria-current") === "page" || btn === document.activeElement);
              const dir = event.key === "ArrowDown" ? 1 : -1;
              const next = activeIndex === -1 ? (dir > 0 ? 0 : railButtons.length - 1) : (activeIndex + dir + railButtons.length) % railButtons.length;
              railButtons[next]?.focus();
              railButtons[next]?.click();
            }
          }
        }}
        className="df-utility-panel df-settings-surface"
        role="dialog"
        aria-labelledby={panelTitleId}
      >
        <MobileSheetDismissHandle onDismiss={onClose} lang={lang} />
        <div className="df-utility-head df-settings-header">
          <div className="df-utility-head-leading">
            {compactLayout && !settingsHome && back}
            {(!compactLayout || settingsHome) && <h2 id={panelTitleId} ref={settingsHome ? settingsHeadingRef : undefined} tabIndex={-1}>
              {t(lang, "settings.settings")}
            </h2>}
          </div>
          <div className="df-settings-header-actions">
            {showConnectionAdd && <ConnectionAddMenu zh={lang === "zh"}
              bridge={Boolean(extensionSnapshot.preferences.installed["official:cloud-drive-sync"]?.enabled && !extensionSnapshot.safeMode)}
              onChoose={(anchor) => { addOrigin.current = anchor; navigateSettings({ category: "integrations", anchor }); }} />}
            {save.content && <span key={save.content.phase}
              className="df-settings-save-status"
              data-motion-closing={save.closing || undefined}
              role="status"
              data-save-phase={save.content.phase}
              title={save.content.label}
            >
              {save.content.label}
            </span>}
            <span className="df-settings-undo-slot" data-visible={Boolean(latestUndo)}>
              <IconButton
                icon={<UiRefreshIcon size={16} />}
                label={lang === "zh" ? "撤销设置修改" : "Undo settings change"}
                disabled={!canUndoPreference(latestUndo, settings)}
                onClick={undoPreference}
              />
            </span>
            <CloseButton ref={closeButtonRef} label={t(lang, "settings.close")} data-shortcut-tip={t(lang, "settings.close")} data-shortcut-keys="Esc" onClick={onClose} />
          </div>
        </div>

        <div className={`df-utility-body df-settings-shell${settingsHome ? "" : " df-settings-detail-shell"}`}>
          {settingsHome ? (
            <SettingsHome
              {...{
                profileHero,
                searchBar,
                modifiedLink,
                searchResults,
                searchActive,
                onOpenNotifications,
                openNotifications,
                settings,
                lang,
                onSave,
                selectedAccent,
                accentOptions,
                saveAccent,
                defaultAccentLabel,
                categories,
                navigateSettings,
                pluginNavRows,
              }}
            />
          ) : (
            <>
              <div className="df-settings-rail">
                {searchBar}
                <nav
                  className="df-settings-nav ui-choice-list ui-choice-list--motion-selection"
                  aria-label={lang === "zh" ? "设置分区" : "Settings sections"}
                >
                  <SelectionIndicator
                    activeKey={
                      modifiedOnly
                        ? "modified"
                        : searchActive
                          ? ""
                          : `${activePluginOwner || (marketOpen ? "market" : settingsPrimaryCategory(settingsTarget.category))}:${lang}:${pluginNavExpanded}:${pluginDestinations.map((destination) => destination.owner).join(",")}`
                    }
                  />
                  {modifiedLink}
                  {categories.flatMap((category) => {
                    const active = !searchActive && !activePluginOwner && !marketOpen && settingsTarget.category === category.id;
                    const entry = <button type="button" key={category.id}
                      className={`ui-choice-item${active ? " active" : ""}`}
                      data-alt-select="settings-nav"
                      aria-current={active ? "page" : undefined}
                      onClick={() => navigateSettings({ category: category.id })}>
                      <SettingsCategoryIcon category={category.id} />
                      {lang === "zh" ? category.labelZh : category.labelEn}
                    </button>;
                    if (category.id !== "workflow") return [entry];
                    const ai = !searchActive && activePluginOwner === "official:navo-ai";
                    return [entry, <button key="navo-ai" type="button"
                      className={`ui-choice-item${ai ? " active" : ""}`}
                      data-alt-select="settings-nav"
                      aria-current={ai ? "page" : undefined}
                      onClick={() => navigateSettings({ category: "plugins", pluginOwner: "official:navo-ai" })}>
                      <UiSparklesIcon />NavoAI
                    </button>];
                  })}
                  {pluginNavRows(false)}
                </nav>
                {!searchActive && pluginUpdateCount > 0 && (
                  <button type="button" className="df-plugin-update-notice" onClick={() => navigateSettings({ category: "plugins" })}>
                    <span className="df-plugin-update-notice-dot" aria-hidden="true" />
                    <span>
                      <strong>{lang === "zh" ? `${pluginUpdateCount} 个插件可更新` : `${pluginUpdateCount} plugin updates`}</strong>
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                )}
              </div>
              <div ref={settingsContentRef} className="df-settings-content">
                <div
                  className={`df-settings-content-column${activePluginOwner && !searchActive ? " df-settings-content-column--plugin" : ""}`}
                  data-settings-spacing={
                    !searchActive && (settingsTarget.category === "general" || settingsTarget.category === "appearance") ? "calm" : undefined
                  }
                >
                  <h2 id={compactLayout ? panelTitleId : undefined} className="df-settings-content-title" ref={settingsHeadingRef} tabIndex={-1}>
                      {!compactLayout && parent && (
                        <>
                          {back}
                          <span aria-hidden="true"> / </span>
                        </>
                      )}
                      {title}
                  </h2>
                  <SettingNotice error={error} status={notice} />
                  {searchActive ? (
                    searchResults
                  ) : (
                    <>
                      {settingsTarget.category === "general" && renderLiveGroup("general")}

                      {settingsTarget.category === "appearance" && renderLiveGroup("appearance")}

                      {settingsTarget.category === "workflow" && renderLiveGroup("workflow")}

                      {settingsTarget.category === "integrations" && (
                        <Suspense fallback={null}>
                          <ConnectionProviders
                            key={JSON.stringify([activeAccountId, authEmail, accountSwitchBusy])}
                            expectedOwner={activeAccountId || undefined}
                            switching={accountSwitchBusy}
                            accountName={accounts?.find(a => a.id === activeAccountId)?.label || authEmail}
                            lang={lang}
                            anchor={settingsTarget.anchor}
                            onReading={() => navigateSettings(pluginDestinations.some(item => item.owner === "official:reading")
                              ? { category: "plugins", pluginOwner: "official:reading" }
                              : { category: "plugins", anchor: "plugin-market" })}
                            onSelect={(anchor) => navigateSettings({ category: "integrations", anchor })}
                            errorMessage={calendarFeedErrorMessage}
                            caldav={<CalDavManager lang={lang} errorMessage={calendarFeedErrorMessage} />}
                            externalCalendar={<ExternalCalendarManager lang={lang} />}
                            mcp={<McpTokenManager lang={lang} signedIn={Boolean(cloudReady)} authEmail={authEmail} workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} />}
                            bridge={<SyncBridgeManager lang={lang} />}
                          />
                        </Suspense>
                      )}
                      {settingsTarget.category === "plugins" && (
                        <Suspense fallback={null}>
                          <ExtensionSettings
                            inlineSettings={{
                              "official:reading": renderInlinePluginSettings("official:reading"),
                              "official:cloud-drive-sync": renderInlinePluginSettings("official:cloud-drive-sync"),
                              "official:navo-ai": renderInlinePluginSettings("official:navo-ai"),
                              "official:desktop-widget": renderInlinePluginSettings("official:desktop-widget"),
                              "official:habits": renderInlinePluginSettings("official:habits"),
                              "official:metrics": renderInlinePluginSettings("official:metrics"),
                            }}
                            settingsOwner={selectedPluginDestination?.owner}
                            settingsAnchor={
                              settingsTarget.anchor ?? (settingsTarget.pluginPage ? pluginPageAnchor(settingsTarget.pluginPage) : undefined)
                            }
                            openMarket={marketOpen}
                            onCloseMarket={() => navigateSettings({ category: "plugins" })}
                            onSelectOwner={(owner) => navigateSettings({ category: "plugins", pluginOwner: owner })}
                            onManageConnection={() => navigateSettings({ category: "integrations", anchor: "connection-super-productivity" })}
                            lang={lang}
                            kind="plugin"
                            mcpAccess={settings.extensionMcpAccess}
                            onMcpAccessChange={(owner, grant) => onSave({ extensionMcpAccess: { [owner]: grant } })}
                            settingsPageId={settingsTarget.pluginPage ?? null}
                            onSelectPage={(id) => navigateSettings({ category: "plugins", ...(id ? { pluginPage: id } : {}) })}
                          />
                        </Suspense>
                      )}
                      {settingsTarget.category === "account-data" && renderLiveGroup("account-data")}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
      {batch.length > 0 && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={modifiedTitle}
          onClose={() => setBatch([])}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setBatch([]);
            }
          }}
        >
          <h2>{lang === "zh" ? "恢复本类匹配的偏好？" : "Reset matching preferences in this category?"}</h2>
          <div className="df-dialog-actions">
            <Button onClick={() => setBatch([])}>{lang === "zh" ? "取消" : "Cancel"}</Button>
            <Button
              variant="primary"
              onClick={() => {
                onSave(resetRegisteredPreferences(batch));
                setBatch([]);
              }}
            >
              {lang === "zh" ? "恢复默认" : "Reset"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
