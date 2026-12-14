import { Suspense, lazy, useEffect, useLayoutEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { OnboardingSettingsHint, type OnboardingSettingsTopic } from "./components/OnboardingGuide";
import { UiChevronDownIcon, UiChevronRightIcon, UiPencilIcon, UiPlusIcon, UiRefreshIcon } from "./components/UiIcons";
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
import type { ReadingMutate } from "./reading/ReadingShelf";
import { useSettingsAnchor } from "./settings/useSettingsAnchor";
import {
  SETTINGS_SEARCH_ENTRIES,
  normalizeSettingsTarget,
  searchSettings,
  settingsCategoryLabel,
  settingsPrimaryCategory,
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
import { getWorkspaceStorage } from "./workspaceEnvironment";

import { nativeFeatureActive } from "./extensions/nativeFeatures";
import "./settings/SettingsPanel.css";

const AiSettings = lazy(() => import("./settings/AiSettings"));
const WidgetSettings = lazy(() => import("./settings/WidgetSettings"));
const MetricsSettings = lazy(() => import("./settings/MetricsSettings"));
const ExtensionSettings = lazy(() => import("./extensions/ExtensionSettings").then((module) => ({ default: module.ExtensionSettings })));

import { flushSync } from "react-dom";
import { SelectionIndicator } from "./components/SelectionIndicator";
import { SettingActionButton, SettingDisclosure, SettingNotice, SettingRow, SettingSection, SettingToggle } from "./components/SettingsControls";
import { Button, CloseButton, IconButton, Input, Modal } from "./components/UiPrimitives";
import { runMotionTransition } from "./motion";
import { saveFeedbackLabel, type SavePhase } from "./motion/feedback";
import { MobileSheetDismissHandle } from "./WorkspacePresentation";

import { exportTasksAsCsv } from "./dataExport";
import { AboutPanel } from "./settings/AboutPanel";
import {
  AccountMoreSection,
  ExternalCalendarManager,
  SubscriptionPanel,
  SyncSettingsControl,
  calendarFeedErrorMessage,
} from "./settings/AccountControls";
import { AppearanceSettings } from "./settings/AppearanceSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { importTasksFromCsv, uploadAvatar } from "./settings/ProfileAndTransfer";
import { SettingsCategoryIcon, SettingsHome } from "./settings/SettingsHome";
import { useSettingsSearch } from "./settings/SettingsSearch";
import { WorkflowSettings } from "./settings/WorkflowSettings";
const localStorage = getWorkspaceStorage();

const ReadingSettings = lazy(() => import("./reading/ReadingSettings"));
const LocalCloudRecoverySettings = lazy(() => import("./components/LocalCloudRecoverySettings"));
const LocalAutoBackupControls = lazy(() =>
  import("./components/LocalAutoBackupControls").then((module) => ({ default: module.LocalAutoBackupControls })),
);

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
  onboardingSettings?: OnboardingSettingsTopic;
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
  onSaveData: (next: PlannerData) => void | Promise<void>;
  isCurrentWorkspace?: () => boolean;
  onClearChatHistory: () => void;
  onShowAbout: () => void;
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
  onboardingSettings,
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
  onSaveData,
  isCurrentWorkspace,
  onClearChatHistory,
  onShowAbout,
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
  const [cloudLoginOpen, setCloudLoginOpen] = useState(false);
  const [cloudAvailable, setCloudAvailable] = useState<boolean | null>(null);
  const cloudSectionVisible = !settingsHome && settingsTarget.category === "account-data";
  useEffect(() => {
    if (!cloudSectionVisible || !cloudLogin || !checkCloudAvailability) return;
    let active = true;
    void checkCloudAvailability().then(
      (value) => {
        if (active) setCloudAvailable(value);
      },
      () => {
        if (active) setCloudAvailable(false);
      },
    );
    return () => {
      active = false;
    };
    // Probe once when entering the section, not on every render or password edit.
  }, [cloudSectionVisible, Boolean(cloudLogin), checkCloudAvailability]);

  const extensionSnapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const previousPluginDestinations = useRef<PluginSettingsDestination[]>([]);
  const pluginDestinations = pluginSettingsDestinations(extensionSnapshot, previousPluginDestinations.current, lang);
  useEffect(() => {
    previousPluginDestinations.current = pluginDestinations;
  }, [pluginDestinations]);
  const activePluginOwner = pluginSettingsOwner(settingsTarget, extensionSnapshot);
  const selectedPluginDestination = pluginDestinations.find((destination) => destination.owner === activePluginOwner);
  const marketOpen = settingsTarget.category === "plugins" && settingsTarget.anchor === "plugin-market";
  const [pluginNavExpanded, setPluginNavExpanded] = useState(Boolean(activePluginOwner));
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
    if (activePluginOwner) setPluginNavExpanded(true);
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
      { scope: "settings", direction: "neutral" },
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
  const pluginNavRows = (home: boolean) => (
    <>
      <button
        type="button"
        className="ui-choice-item df-settings-plugin-heading"
        aria-expanded={pluginNavExpanded}
        onClick={() => setPluginNavExpanded((value) => !value)}
      >
        <span>{lang === "zh" ? "插件设置" : "Plugin settings"}</span>
        {pluginNavExpanded ? <UiChevronDownIcon /> : <UiChevronRightIcon />}
      </button>
      {pluginNavExpanded &&
        pluginDestinations.map((destination) => {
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
  const { modifiedTitle, modifiedLink, searchBar, searchResults, setHighlight } = useSettingsSearch({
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

  const connection =
    settingsTarget.category === "integrations" && settingsTarget.anchor !== "connections"
      ? SETTINGS_SEARCH_ENTRIES.find((item) => item.id === settingsTarget.anchor)
      : undefined;
  const advancedConnection = ["mcp", "calendar-feed"].includes(settingsTarget.anchor ?? "");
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
          go: () => navigateSettings({ category: "integrations", anchor: advancedConnection ? "connection-advanced" : "connections" }),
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
      <span aria-hidden="true">‹</span>
      {!compactLayout && parent?.label}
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
  const [confirmResetSettings, setConfirmResetSettings] = useState(false);
  const [confirmClearLocalData, setConfirmClearLocalData] = useState(false);
  const [clearLocalDataPhrase, setClearLocalDataPhrase] = useState("");

  const selectedAccent = settings.executeAccentColor || settings.planningAccentColor || "";
  const defaultAccentLabel = lang === "zh" ? "主题默认" : "Theme default";
  const accentOptions = [...new Set(["", selectedAccent.toUpperCase(), ...ACCENT_PRESETS])];
  const saveAccent = (color: string) => onSave({ executeAccentColor: color, planningAccentColor: color });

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
  return (
    <>
      <aside
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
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
        }}
        className="df-utility-panel df-settings-surface"
        role="dialog"
        aria-labelledby={panelTitleId}
      >
        <MobileSheetDismissHandle onDismiss={onClose} lang={lang} />
        <div className="df-utility-head df-settings-header">
          <div className="df-utility-head-leading">
            {compactLayout && !settingsHome && back}
            <h2 id={panelTitleId} ref={compactLayout || settingsHome ? settingsHeadingRef : undefined} tabIndex={-1}>
              {compactLayout && !settingsHome ? title : t(lang, "settings.settings")}
            </h2>
          </div>
          <div className="df-settings-header-actions">
            <span
              className="df-settings-save-status"
              role="status"
              data-save-phase={settingsSavePhase}
              title={saveFeedbackLabel(settingsSavePhase, lang, Boolean(cloudReady))}
            >
              {saveFeedbackLabel(settingsSavePhase, lang, Boolean(cloudReady))}
            </span>
            <span className="df-settings-undo-slot" data-visible={Boolean(latestUndo)}>
              <IconButton
                icon={<UiRefreshIcon size={16} />}
                label={lang === "zh" ? "撤销设置修改" : "Undo settings change"}
                disabled={!canUndoPreference(latestUndo, settings)}
                onClick={undoPreference}
              />
            </span>
            <CloseButton ref={closeButtonRef} label={t(lang, "settings.close")} onClick={onClose} />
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
                  {categories.map((category) => (
                    <button
                      type="button"
                      key={category.id}
                      className={`ui-choice-item${!searchActive && !activePluginOwner && !marketOpen && settingsTarget.category === category.id ? " active" : ""}`}
                      aria-current={
                        !searchActive && !activePluginOwner && !marketOpen && settingsTarget.category === category.id ? "page" : undefined
                      }
                      onClick={() => navigateSettings({ category: category.id })}
                    >
                      <SettingsCategoryIcon category={category.id} />
                      {lang === "zh" ? category.labelZh : category.labelEn}
                    </button>
                  ))}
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
                  {!compactLayout && (
                    <h2 className="df-settings-content-title" ref={settingsHeadingRef} tabIndex={-1}>
                      {parent && (
                        <>
                          {back}
                          <span aria-hidden="true"> / </span>
                        </>
                      )}
                      {title}
                    </h2>
                  )}
                  <SettingNotice error={error} status={notice} />
                  {searchActive ? (
                    searchResults
                  ) : (
                    <>
                      {settingsTarget.category === "general" && (
                        <GeneralSettings
                          {...{
                            lang,
                            settings,
                            onSave,
                            isDesktopRuntime,
                            onOpenNotifications,
                            openNotifications,
                            navigateSettings,
                            onRestartOnboarding,
                            shortcutsOpen,
                            setShortcutsOpen,
                          }}
                        />
                      )}

                      {settingsTarget.category === "appearance" && (
                        <AppearanceSettings
                          {...{ lang, settings, onSave, extensionSnapshot, effectiveTheme, selectedAccent, saveAccent, defaultAccentLabel }}
                        />
                      )}

                      {settingsTarget.category === "workflow" && (
                        <WorkflowSettings {...{ lang, settings, onSave, extensionSnapshot, pluginDestinations, navigateSettings }} />
                      )}

                      {settingsTarget.category === "integrations" && (
                        <Suspense fallback={null}>
                          <ConnectionProviders
                            key={authEmail}
                            lang={lang}
                            anchor={settingsTarget.anchor}
                            onSelect={(anchor) => navigateSettings({ category: "integrations", anchor })}
                            errorMessage={calendarFeedErrorMessage}
                            caldav={<CalDavManager lang={lang} errorMessage={calendarFeedErrorMessage} />}
                            externalCalendar={<ExternalCalendarManager lang={lang} />}
                            mcp={<McpTokenManager lang={lang} />}
                            bridge={<SyncBridgeManager lang={lang} />}
                          />
                        </Suspense>
                      )}
                      {settingsTarget.category === "plugins" && (
                        <Suspense fallback={null}>
                          <ExtensionSettings
                            inlineSettings={{
                              "official:reading": (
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
                              ),
                              "official:cloud-drive-sync": (
                                <SettingSection anchor="sync-bridge" title={lang === "zh" ? "云盘桥接" : "Cloud folder bridge"}>
                                  <Suspense fallback={null}>
                                    <SyncBridgeManager lang={lang} />
                                  </Suspense>
                                </SettingSection>
                              ),
                              "official:navo-ai": (
                                <AiSettings
                                  {...{ lang, settings, data, cloudReady, onSave, onSaveData, onClearChatHistory, navigateSettings, setError }}
                                />
                              ),
                              "official:desktop-widget": (
                                <WidgetSettings {...{ lang, settings, onSave, onWidgetAction, widgetColorScheme, setWidgetColorScheme }} />
                              ),
                              "official:habits": (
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
                              ),
                              "official:metrics": <MetricsSettings {...{ lang, settings, onSave }} />,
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
                      {settingsTarget.category === "account-data" && (
                        <SettingSection anchor="account-profile" title={lang === "zh" ? "个人资料" : "Profile"}>
                          {profileHero}
                        </SettingSection>
                      )}
                      {settingsTarget.category === "account-data" && (
                        <SettingSection anchor="account" title={lang === "zh" ? "账户与云同步" : "Account and cloud sync"}>
                          <SubscriptionPanel lang={lang} />

                          {onSignOut && (
                            <SettingRow
                              title={t(lang, "settings.logout")}
                              control={<SettingActionButton onClick={onSignOut}>{t(lang, "settings.logout")}</SettingActionButton>}
                            />
                          )}

                          <div data-settings-anchor="sync" tabIndex={-1}>
                            {cloudAvailable === false && (
                              <SettingNotice
                                status={
                                  lang === "zh"
                                    ? "云服务暂不可用，目前只能在本机使用。"
                                    : "Cloud service is temporarily unavailable. You can still work locally."
                                }
                              />
                            )}
                            {cloudReady ? (
                              <>
                                <SyncSettingsControl
                                  settings={settings}
                                  lang={lang}
                                  cloudReady={cloudAvailable !== false}
                                  isManualSyncing={Boolean(isManualSyncing)}
                                  onChange={(patch) => onSave(patch)}
                                  onSyncNow={onSyncNow}
                                />
                                {onMergeDeviceWorkspace && (
                                  <SettingRow
                                    title={lang === "zh" ? "合并本机工作区" : "Merge device workspace"}
                                    control={
                                      <SettingActionButton disabled={cloudAvailable === false} onClick={onMergeDeviceWorkspace}>
                                        {lang === "zh" ? "合并…" : "Merge…"}
                                      </SettingActionButton>
                                    }
                                  />
                                )}
                              </>
                            ) : (
                              <Suspense fallback={null}>
                                <LocalCloudRecoverySettings
                                  {...{ lang, offlineCopy, isDesktopRuntime, cloudLogin, cloudLoginOpen, cloudAvailable, onOpenDeviceWorkspace }}
                                  onToggleCloudLogin={() => setCloudLoginOpen((open) => !open)}
                                  onViewBackups={() => navigateSettings({ category: "account-data", anchor: "data-backup" })}
                                />
                              </Suspense>
                            )}
                          </div>
                        </SettingSection>
                      )}
                      {settingsTarget.category === "account-data" && (
                        <SettingSection>
                          <SettingDisclosure anchor="data-backup" title={lang === "zh" ? "数据与备份" : "Data & Backup"}>
                            <Suspense fallback={null}>
                              <LocalAutoBackupControls
                                data={data}
                                settings={settings}
                                lang={lang}
                                onSave={onSave}
                                onSaveData={onSaveData}
                                isCurrentWorkspace={isCurrentWorkspace}
                              />
                            </Suspense>
                            <SettingRow
                              title={lang === "zh" ? "导出任务为 CSV" : "Export tasks as CSV"}
                              description={
                                lang === "zh" ? "仅导出任务列表，便于表格工具查看。" : "Export the task list only, for use in spreadsheet tools."
                              }
                              control={
                                <SettingActionButton onClick={() => exportTasksAsCsv(data)}>
                                  {lang === "zh" ? "导出 CSV" : "Export CSV"}
                                </SettingActionButton>
                              }
                            />
                            <SettingRow
                              title={lang === "zh" ? "导入任务 CSV" : "Import tasks CSV"}
                              description={lang === "zh" ? "把 CSV 中的任务合并到当前数据。" : "Merge tasks from a CSV file into the current data."}
                              control={
                                <SettingActionButton onClick={() => importTasksFromCsv({ lang, data, onSaveData, setError, setNotice })}>
                                  {lang === "zh" ? "导入 CSV" : "Import CSV"}
                                </SettingActionButton>
                              }
                            />
                          </SettingDisclosure>
                          <AccountMoreSection lang={lang} onShowAbout={onShowAbout} />
                        </SettingSection>
                      )}

                      {settingsTarget.category === "account-data" && (
                        <SettingDisclosure title={lang === "zh" ? "危险操作" : "Danger zone"}>
                          <SettingSection variant="grouped" anchor="recovery-settings" tone="danger">
                            <SettingRow
                              anchor="reset-settings"
                              title={lang === "zh" ? "重置所有设置" : "Reset all settings"}
                              description={
                                lang === "zh"
                                  ? "恢复可重置的账户偏好。保留任务、凭据、插件配置和设备设置。"
                                  : "Reset account preferences. Keep tasks, credentials, plugin configuration and device settings."
                              }
                              control={
                                <SettingActionButton tone="danger" onClick={() => setConfirmResetSettings(true)}>
                                  {lang === "zh" ? "重置…" : "Reset…"}
                                </SettingActionButton>
                              }
                            />
                            <SettingRow
                              anchor="clear-local-data"
                              title={lang === "zh" ? "清空本地数据" : "Clear local data"}
                              description={
                                lang === "zh"
                                  ? "删除当前浏览器 / 桌面端的所有本地数据（任务、项目、习惯、时间记录、设置）。云端数据不受影响。"
                                  : "Removes all local data on this browser / desktop build (tasks, projects, habits, time entries, settings). Cloud data is unaffected."
                              }
                              control={
                                <SettingActionButton tone="danger" onClick={() => setConfirmClearLocalData(true)}>
                                  {lang === "zh" ? "清空…" : "Clear…"}
                                </SettingActionButton>
                              }
                            />
                            {onDeleteAccount && (
                              <SettingRow
                                anchor="delete-account"
                                title={lang === "zh" ? "删除账号和全部数据" : "Delete account and all data"}
                                description={
                                  lang === "zh"
                                    ? "永久删除当前账户及其全部数据，此操作无法撤销。"
                                    : "Permanently delete your account and all its data. This cannot be undone."
                                }
                                control={
                                  <SettingActionButton tone="danger" onClick={onDeleteAccount}>
                                    {lang === "zh" ? "删除账户…" : "Delete account…"}
                                  </SettingActionButton>
                                }
                              />
                            )}
                          </SettingSection>
                        </SettingDisclosure>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
      {!settingsHome &&
        onboardingSettings &&
        (onboardingSettings === "plugins"
          ? settingsTarget.category === "plugins" && !selectedPluginPage && !activePluginOwner && !marketOpen
          : onboardingSettings === "ai"
            ? activePluginOwner === "official:navo-ai"
            : settingsTarget.category === "integrations" && settingsTarget.anchor === "mcp") && (
          <OnboardingSettingsHint topic={onboardingSettings} contentRef={settingsContentRef} lang={lang} onContinue={onClose} />
        )}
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
      {confirmResetSettings && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={lang === "zh" ? "重置所有设置" : "Reset all settings"}
          onClose={() => setConfirmResetSettings(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setConfirmResetSettings(false);
            }
          }}
        >
          <h2 id="df-reset-settings-title">{lang === "zh" ? "重置所有设置" : "Reset all settings"}</h2>
          <p className="df-settings-desc">
            {lang === "zh"
              ? "恢复可重置的账户偏好。保留任务、凭据、插件配置和设备设置。"
              : "Reset account preferences. Keep tasks, credentials, plugin configuration and device settings."}
          </p>
          <div className="df-dialog-actions">
            <Button onClick={() => setConfirmResetSettings(false)}>{lang === "zh" ? "取消" : "Cancel"}</Button>
            <Button
              variant="danger"
              onClick={() => {
                onSave(resetRegisteredPreferences(SETTINGS_REGISTRY));
                setConfirmResetSettings(false);
              }}
            >
              {lang === "zh" ? "重置" : "Reset"}
            </Button>
          </div>
        </Modal>
      )}
      {confirmClearLocalData && (
        <Modal
          className="df-dialog"
          role="alertdialog"
          label={lang === "zh" ? "清空本地数据" : "Clear local data"}
          onClose={() => {
            setConfirmClearLocalData(false);
            setClearLocalDataPhrase("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setConfirmClearLocalData(false);
              setClearLocalDataPhrase("");
            }
          }}
        >
          <h2 id="df-clear-local-title">{lang === "zh" ? "清空本地数据" : "Clear local data"}</h2>
          <p className="df-settings-desc">
            {lang === "zh"
              ? "这将删除当前浏览器 / 桌面端的所有本地数据（任务、项目、习惯、时间记录、设置）。云端数据不受影响。此操作无法撤销。"
              : "This removes all local data on this browser / desktop build (tasks, projects, habits, time entries, settings). Cloud data is unaffected. This cannot be undone."}
          </p>
          <label className="df-utility-confirm-phrase">
            <span>{lang === "zh" ? "请输入 DELETE 以确认" : "Type DELETE to confirm"}</span>
            <Input type="text" value={clearLocalDataPhrase} onChange={(event) => setClearLocalDataPhrase(event.target.value)} placeholder="DELETE" />
          </label>
          <div className="df-dialog-actions">
            <Button
              onClick={() => {
                setConfirmClearLocalData(false);
                setClearLocalDataPhrase("");
              }}
            >
              {lang === "zh" ? "取消" : "Cancel"}
            </Button>
            <Button
              variant="danger"
              disabled={clearLocalDataPhrase !== "DELETE"}
              onClick={() => {
                try {
                  // Wipe only NavoPath-owned local entries; Supabase auth
                  // session keys (sb-*) are preserved so the user stays
                  // signed in and the cloud profile is re-fetched.
                  const preserve: string[] = [];
                  const toRemove: string[] = [];
                  for (let i = 0; i < localStorage.length; i += 1) {
                    const key = localStorage.key(i);
                    if (!key) continue;
                    if (key.startsWith("sb-") || key.startsWith("supabase")) {
                      preserve.push(key);
                      continue;
                    }
                    toRemove.push(key);
                  }
                  for (const key of toRemove) localStorage.removeItem(key);
                } catch (err) {
                  console.error("Failed to clear local data:", err);
                }
                setConfirmClearLocalData(false);
                setClearLocalDataPhrase("");
                // Hard reload so the app re-bootstraps from a clean state.
                window.location.href = window.location.pathname;
              }}
            >
              {lang === "zh" ? "清空" : "Clear"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
