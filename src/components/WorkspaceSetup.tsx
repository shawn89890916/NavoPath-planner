import { useEffect, useMemo, useRef, useState } from "react";
import { ProductIcon, themeVars } from "../WorkspacePresentation";
import { readAutoLaunchState } from "../desktopAutoLaunch";
import { extensionService } from "../extensions/service";
import { t, viewLabel } from "../i18n";
import type { Language, Settings, Task, ThemePreference } from "../types";
import { accentColorInk, applyDocumentTheme, getThemePreference, resolveEffectiveTheme, subscribeSystemTheme, systemIsDark } from "../utils/theme";
import { SettingSegments, SettingTextInput, SettingToggle } from "./SettingsControls";
import {
  UiBookOpenIcon,
  UiCalendarClockIcon,
  UiCalendarDaysIcon,
  UiCheckIcon,
  UiChevronLeftIcon,
  UiChevronRightIcon,
  UiClockIcon,
  UiCloudSunIcon,
  UiHourglassIcon,
  UiKanbanIcon,
  UiLayoutGridIcon,
  UiLayoutTemplateIcon,
  UiListIcon,
  UiMatrixIcon,
  UiMetricsIcon,
  UiMoonIcon,
  UiPlusIcon,
  UiRepeatIcon,
  UiSparklesIcon,
  UiSunIcon,
  UiTargetIcon,
  UiTimerIcon,
  UiWorkflowIcon,
  UiZapIcon,
} from "./UiIcons";

const SETUP_RHYTHM_ICONS = {
  early: UiSunIcon,
  standard: UiClockIcon,
  office: UiCalendarClockIcon,
  late: UiMoonIcon,
} as const;

const SETUP_SCENARIO_ICONS = {
  minimal: UiTargetIcon,
  study: UiBookOpenIcon,
  "deep-work": UiWorkflowIcon,
  complete: UiLayoutGridIcon,
} as const;

const SETUP_MODULE_ICONS: Record<string, typeof UiKanbanIcon> = {
  kanban: UiKanbanIcon,
  matrix: UiMatrixIcon,
  list: UiListIcon,
  "daily-overview": UiLayoutGridIcon,
  pomodoro: UiTimerIcon,
  flowtime: UiClockIcon,
  countdown: UiHourglassIcon,
  habits: UiRepeatIcon,
  "class-timetable": UiCalendarDaysIcon,
  reading: UiBookOpenIcon,
  "schedule-templates": UiLayoutTemplateIcon,
  metrics: UiMetricsIcon,
  weather: UiCloudSunIcon,
  "quick-capture": UiZapIcon,
  "navo-ai": UiSparklesIcon,
};
import { Button } from "./UiPrimitives";
import { WorkspaceSetupPreview } from "./WorkspaceSetupPreview";
import {
  applyWorkspaceSetupExtensions,
  buildSetupSettingsPatch,
  buildStarterTasks,
  matchScenarioPreset,
  SETUP_ACCENT_PRESETS,
  SETUP_MANAGED_MODULES,
  SETUP_RHYTHM_PRESETS,
  SETUP_SCENARIO_PRESETS,
  SETUP_THEME_OPTIONS,
  type SetupModuleGroupId,
  type SetupScenarioId,
  type SetupThemeId,
  type SetupTimelineView,
} from "./workspaceSetupPresets";
import "./WorkspaceSetup.css";

export interface WorkspaceSetupCompletion {
  settingsPatch: Partial<Settings>;
  defaultTimelineView: SetupTimelineView;
  starterTasks: Task[];
  applyExtensions: () => Promise<{ failedIds: string[] }>;
  autoLaunchChange?: boolean;
  openAccountAfter?: boolean;
}

export interface WorkspaceSetupProps {
  settings: Settings;
  lang: Language;
  today: string;
  hasExistingTasks: boolean;
  isDesktopRuntime: boolean;
  cloudSignedIn: boolean;
  cloudConfigured: boolean;
  onComplete: (result: WorkspaceSetupCompletion) => Promise<void> | void;
  onSkip: () => void;
}

type SetupStep = 1 | 2 | 3 | 4;
const TIMELINE_VIEWS: readonly SetupTimelineView[] = ["daily", "3day", "weekly", "month"];
const MODULE_GROUPS: readonly SetupModuleGroupId[] = ["views", "focus", "tools"];

function resolveInitialThemeId(): SetupThemeId {
  const activeTheme = extensionService.getSnapshot().preferences.activeTheme;
  if (!activeTheme) return "default";
  const id = activeTheme.replace(/^official:/, "");
  const matched = SETUP_THEME_OPTIONS.find((item) => item.extensionId === id);
  return matched ? matched.id : "default";
}

function resolveInitialModules(settings: Settings, hasExistingTasks: boolean): Set<string> {
  if (!hasExistingTasks) {
    return new Set(SETUP_SCENARIO_PRESETS[0].modules);
  }
  const installed = extensionService.getSnapshot().preferences.installed;
  const active = new Set<string>();
  for (const mod of SETUP_MANAGED_MODULES) {
    const entry = installed[`official:${mod.id}`];
    if (entry?.enabled) active.add(mod.id);
  }
  if (active.size === 0) {
    if (settings.featureKanbanViewEnabled) active.add("kanban");
    if (settings.featureQuadrantViewEnabled) active.add("matrix");
    if (settings.featureListViewEnabled) active.add("list");
    if (settings.featureHabitsEnabled !== false) active.add("habits");
    if (settings.featureMetricsEnabled !== false) active.add("metrics");
    if (settings.featureTemplatesEnabled) active.add("schedule-templates");
    if (settings.hideAi !== true) active.add("navo-ai");
  }
  return active;
}

export function WorkspaceSetup({
  settings,
  lang,
  today,
  hasExistingTasks,
  isDesktopRuntime,
  cloudSignedIn,
  cloudConfigured,
  onComplete,
  onSkip,
}: WorkspaceSetupProps) {
  const [step, setStep] = useState<SetupStep>(1);
  const [maxVisitedStep, setMaxVisitedStep] = useState<SetupStep>(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Language & Paper Style
  const [language, setLanguage] = useState<Language>(settings.language || lang);
  const [appearance, setAppearance] = useState<ThemePreference>(() => getThemePreference(settings));
  const [themeId, setThemeId] = useState<SetupThemeId>(() => resolveInitialThemeId());
  const [typographyStyle, setTypographyStyle] = useState<Settings["typographyStyle"]>(settings.typographyStyle || "editorial");
  const [accentColor, setAccentColor] = useState<string>(settings.executeAccentColor || settings.planningAccentColor || settings.accentColor || "");
  const [systemDark, setSystemDark] = useState(systemIsDark);

  // Step 2: Daily Rhythm
  const [timelineView, setTimelineView] = useState<SetupTimelineView>(settings.defaultTimelineView || "daily");
  const [scheduleDayStartTime, setScheduleDayStartTime] = useState(settings.scheduleDayStartTime || "08:00");
  const [dayEndTime, setDayEndTime] = useState(settings.dayEndTime || "22:00");
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(settings.weekStartsOn ?? ((settings.language || lang) === "zh" ? 1 : 0));
  const [weekStartTouched, setWeekStartTouched] = useState(false);

  // Step 3: Modules by Scenario
  const [selectedModules, setSelectedModules] = useState<Set<string>>(() => resolveInitialModules(settings, hasExistingTasks));

  // Step 4: Starter Content & Device Settings
  const [includeStarterTasks, setIncludeStarterTasks] = useState(!hasExistingTasks);
  const [desktopWidgetEnabled, setDesktopWidgetEnabled] = useState(settings.featureWidgetEnabled !== false);
  const [widgetOpenOnLaunch, setWidgetOpenOnLaunch] = useState(Boolean(settings.widgetOpenOnLaunch));
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [autoLaunchInitial, setAutoLaunchInitial] = useState<boolean | null>(null);

  useEffect(() => subscribeSystemTheme(setSystemDark), []);

  useEffect(() => {
    if (!isDesktopRuntime || !window.desktopApi?.getAutoLaunch) return;
    let active = true;
    void readAutoLaunchState(window.desktopApi, false).then((enabled) => {
      if (!active) return;
      setAutoLaunch(enabled);
      setAutoLaunchInitial(enabled);
    });
    return () => {
      active = false;
    };
  }, [isDesktopRuntime]);

  const zh = language === "zh";
  const effectiveTheme = resolveEffectiveTheme({ baseMode: appearance }, systemDark);
  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;

  useEffect(() => {
    applyDocumentTheme(effectiveTheme, appearance, { persist: false });
  }, [effectiveTheme, appearance]);

  useEffect(() => {
    return () => {
      const saved = latestSettingsRef.current;
      const savedPref = getThemePreference(saved);
      applyDocumentTheme(resolveEffectiveTheme(saved, systemIsDark()), savedPref, { persist: false });
    };
  }, []);
  const scenarioId: SetupScenarioId = useMemo(() => matchScenarioPreset(selectedModules), [selectedModules]);
  const rhythmInvalid = !scheduleDayStartTime || !dayEndTime || dayEndTime <= scheduleDayStartTime;

  const stepLabels: Record<SetupStep, { zh: string; en: string }> = {
    1: { zh: "外观", en: "Appearance" },
    2: { zh: "节奏", en: "Rhythm" },
    3: { zh: "模块", en: "Modules" },
    4: { zh: "完成", en: "Ready" },
  };

  const stepHeadings: Record<SetupStep, { title: { zh: string; en: string }; subtitle: { zh: string; en: string } }> = {
    1: {
      title: { zh: "语言与纸面风格", en: "Language & paper style" },
      subtitle: { zh: "挑选符合你阅读与书写习惯的纸面底色、字体与标注色。", en: "Choose the paper tone, typography, and annotation accent that feel calmest to read." },
    },
    2: {
      title: { zh: "每日时间节奏", en: "Daily time rhythm" },
      subtitle: { zh: "设定默认打开的时间轴视图、每日规划时段与一周起点。", en: "Set your default timeline view, daily planning window, and start of the week." },
    },
    3: {
      title: { zh: "按场景装配模块", en: "Assemble workspace modules" },
      subtitle: { zh: "选一组贴合你当下节奏的起点组合，也可以随时勾选微调。", en: "Start from a scenario preset or toggle individual views, timers, and tools." },
    },
    4: {
      title: { zh: "启动内容与端侧设置", en: "Starter content & device options" },
      subtitle: { zh: "确认是否创建几条轻示例，其余低频配置可在进入后再补充。", en: "Decide how your workspace opens today; remaining options stay accessible anytime." },
    },
  };

  function goToStep(next: SetupStep) {
    if (step === 2 && next > 2 && rhythmInvalid) return;
    setStep(next);
    setMaxVisitedStep((prev) => (next > prev ? next : prev));
  }

  function handleLanguageChange(nextLang: Language) {
    setLanguage(nextLang);
    if (!weekStartTouched) {
      setWeekStartsOn(nextLang === "zh" ? 1 : 0);
    }
  }

  function toggleModule(id: string) {
    setSelectedModules((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleFinish(openAccountAfter = false) {
    if (submitting || rhythmInvalid) return;
    setSubmitting(true);
    try {
      const themeOption = SETUP_THEME_OPTIONS.find((item) => item.id === themeId) ?? SETUP_THEME_OPTIONS[0];
      const settingsPatch = buildSetupSettingsPatch({
        language,
        appearance,
        typographyStyle,
        accentColor,
        defaultTimelineView: timelineView,
        scheduleDayStartTime,
        dayEndTime,
        weekStartsOn,
        selectedModules,
        isDesktopRuntime,
        desktopWidgetEnabled,
        widgetOpenOnLaunch,
      });
      const starterTasks = !hasExistingTasks && includeStarterTasks ? buildStarterTasks(language, today) : [];
      const autoLaunchChange =
        isDesktopRuntime && autoLaunchInitial !== null && autoLaunch !== autoLaunchInitial
          ? autoLaunch
          : undefined;
      await onComplete({
        settingsPatch,
        defaultTimelineView: timelineView,
        starterTasks,
        applyExtensions: () =>
          applyWorkspaceSetupExtensions({
            selectedModules,
            selectedThemeId: themeOption.extensionId,
            isDesktopRuntime,
            desktopWidgetEnabled,
          }),
        autoLaunchChange,
        openAccountAfter,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const rootVars = useMemo(
    () =>
      themeVars(
        {
          ...settings,
          theme: effectiveTheme,
          executeAccentColor: accentColor,
          planningAccentColor: accentColor,
          accentColor,
        },
        "execute",
        effectiveTheme,
      ),
    [settings, effectiveTheme, accentColor],
  );

  const selectedThemeOption = SETUP_THEME_OPTIONS.find((item) => item.id === themeId) ?? SETUP_THEME_OPTIONS[0];
  const groupTitles: Record<SetupModuleGroupId, { zh: string; en: string }> = {
    views: { zh: "视图", en: "Views" },
    focus: { zh: "专注计时", en: "Focus timers" },
    tools: { zh: "节奏与工具", en: "Rhythm & tools" },
  };
  const customAccentActive = Boolean(accentColor)
    && !SETUP_ACCENT_PRESETS.some((preset) => preset.toLowerCase() === accentColor.toLowerCase());

  return (
    <main
      className={`df-app mode-execute df-workspace-setup theme-${effectiveTheme} type-${typographyStyle}`}
      data-theme={effectiveTheme}
      style={rootVars}
      lang={language}
    >
      <header className="df-workspace-setup-header">
        <div className="df-workspace-setup-brand">
          <ProductIcon compact />
          <span>NavoPath</span>
        </div>

        <nav className="df-workspace-setup-steps" aria-label={zh ? "配置步骤" : "Setup steps"}>
          {([1, 2, 3, 4] as const).map((stepNumber) => {
            const visited = stepNumber <= maxVisitedStep;
            const current = step === stepNumber;
            const completed = stepNumber < step;
            return (
              <button
                key={stepNumber}
                type="button"
                className={`df-setup-step-tab${current ? " is-current" : ""}${completed ? " is-done" : ""}`}
                aria-current={current ? "step" : undefined}
                disabled={!visited || submitting}
                onClick={() => goToStep(stepNumber)}
              >
                <span className="df-setup-step-index">{stepNumber}</span>
                <span className="df-setup-step-label">{stepLabels[stepNumber][language]}</span>
              </button>
            );
          })}
        </nav>

        <div className="df-workspace-setup-skip">
          <Button variant="text" disabled={submitting} onClick={onSkip}>
            {zh ? "跳过，使用默认设置" : "Skip & use defaults"}
          </Button>
        </div>
      </header>

      <div className="df-workspace-setup-body">
        <section className="df-workspace-setup-pane">
          <div className="df-workspace-setup-preview-mobile">
            <WorkspaceSetupPreview
              compact
              language={language}
              effectiveTheme={effectiveTheme}
              themeId={themeId}
              typographyStyle={typographyStyle}
              accentColor={accentColor}
              timelineView={timelineView}
              scheduleDayStartTime={scheduleDayStartTime}
              dayEndTime={dayEndTime}
              weekStartsOn={weekStartsOn}
              selectedModules={selectedModules}
              showStarterTasks={!hasExistingTasks && includeStarterTasks}
              isDesktopRuntime={isDesktopRuntime}
              desktopWidgetEnabled={desktopWidgetEnabled}
            />
          </div>

          <header className="df-workspace-setup-head">
            <h1>{stepHeadings[step].title[language]}</h1>
            <p>{stepHeadings[step].subtitle[language]}</p>
          </header>

          <div className="df-workspace-setup-content">
            {step === 1 && (
              <div className="df-setup-fields">
                <div className="df-setup-field">
                  <span className="df-setup-field-label">{zh ? "语言" : "Language"}</span>
                  <SettingSegments<Language>
                    ariaLabel={zh ? "语言" : "Language"}
                    value={language}
                    onChange={handleLanguageChange}
                    options={[
                      { value: "zh", label: "中文" },
                      { value: "en", label: "English" },
                    ]}
                  />
                </div>

                <div className="df-setup-field df-setup-field--stacked">
                  <span className="df-setup-field-label">{t(language, "settings.uiMode")}</span>
                  <div className="df-setup-mode-grid" role="group" aria-label={t(language, "settings.uiMode")}>
                    {([
                      { value: "light", label: t(language, "settings.light") },
                      { value: "dark", label: t(language, "settings.dark") },
                      { value: "system", label: zh ? "跟随系统" : "System" },
                    ] as const).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className="df-setup-mode-card"
                        data-mode={option.value}
                        aria-pressed={appearance === option.value}
                        onClick={() => setAppearance(option.value)}
                      >
                        <span className={`df-setup-mode-swatch is-${option.value}`} aria-hidden="true">
                          <span className="df-setup-mode-rule" />
                        </span>
                        <span className="df-setup-mode-label">{option.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="df-setup-field df-setup-field--stacked">
                  <div className="df-setup-field-head">
                    <span className="df-setup-field-label">{zh ? "纸面主题" : "Paper theme"}</span>
                    <span className="df-setup-field-meta">{selectedThemeOption.note[language]}</span>
                  </div>
                  <div className="df-setup-theme-grid" role="group" aria-label={zh ? "纸面主题" : "Paper theme"}>
                    {SETUP_THEME_OPTIONS.map((option) => {
                      const previewPalette = effectiveTheme === "dark" ? option.dark : option.light;
                      const selected = themeId === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className="df-setup-theme-card"
                          aria-pressed={selected}
                          onClick={() => setThemeId(option.id)}
                        >
                          <span
                            className="df-setup-theme-swatch"
                            style={{
                              backgroundColor: previewPalette.surfaceMain,
                              color: previewPalette.textMain,
                              borderColor: previewPalette.borderSoft,
                            }}
                            aria-hidden="true"
                          >
                            <span
                              className="df-setup-theme-swatch-bar"
                              style={{ backgroundColor: previewPalette.accent }}
                            />
                            <span
                              className="df-setup-theme-swatch-rule"
                              style={{ backgroundColor: previewPalette.borderSubtle }}
                            />
                          </span>
                          <span className="df-setup-theme-name">{option.label[language]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="df-setup-field">
                  <span className="df-setup-field-label">{zh ? "字体风格" : "Typography"}</span>
                  <SettingSegments<Settings["typographyStyle"]>
                    ariaLabel={zh ? "字体风格" : "Typography"}
                    value={typographyStyle}
                    onChange={setTypographyStyle}
                    options={[
                      { value: "editorial", label: zh ? "编辑衬线" : "Editorial" },
                      { value: "balanced", label: zh ? "平衡混排" : "Balanced" },
                      { value: "sans", label: zh ? "现代无衬线" : "Sans" },
                    ]}
                  />
                </div>

                <div className="df-setup-field df-setup-field--stacked">
                  <div className="df-setup-field-head">
                    <span className="df-setup-field-label">{zh ? "强调色" : "Accent color"}</span>
                    {accentColor && (
                      <Button variant="text" className="df-setup-inline-reset" onClick={() => setAccentColor("")}>
                        {zh ? "主题默认" : "Theme default"}
                      </Button>
                    )}
                  </div>
                  <div className="df-setup-accent-row df-settings-accent-swatches" role="group" aria-label={zh ? "强调色" : "Accent color"}>
                    <button
                      type="button"
                      className="df-setup-accent-default"
                      aria-pressed={!accentColor}
                      onClick={() => setAccentColor("")}
                    >
                      {zh ? "主题默认" : "Theme default"}
                    </button>
                    {SETUP_ACCENT_PRESETS.map((color) => {
                      const active = accentColor.toLowerCase() === color.toLowerCase();
                      const display = effectiveTheme === "dark" ? accentColorInk(color) : color;
                      return (
                        <button
                          key={color}
                          type="button"
                          className="df-settings-accent-swatch"
                          aria-label={color}
                          aria-pressed={active}
                          onClick={() => setAccentColor(color)}
                        >
                          <span aria-hidden="true" style={{ backgroundColor: display }} />
                        </button>
                      );
                    })}
                    <label
                      className="df-settings-accent-swatch df-settings-accent-swatch--custom"
                      data-selected={customAccentActive}
                    >
                      <input
                        type="color"
                        aria-label={zh ? "自定义强调色" : "Custom accent color"}
                        value={accentColor || "#584D3D"}
                        onChange={(event) => setAccentColor(event.target.value)}
                      />
                      <span
                        aria-hidden="true"
                        style={
                          customAccentActive
                            ? { backgroundColor: effectiveTheme === "dark" ? accentColorInk(accentColor) : accentColor }
                            : undefined
                        }
                      >
                        <UiPlusIcon size={13} />
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="df-setup-fields">
                <div className="df-setup-field df-setup-field--stacked">
                  <span className="df-setup-field-label">{zh ? "默认时间轴视图" : "Default timeline view"}</span>
                  <div className="df-setup-view-grid" role="group" aria-label={zh ? "默认时间轴视图" : "Default timeline view"}>
                    {TIMELINE_VIEWS.map((view) => (
                      <button
                        key={view}
                        type="button"
                        className="df-setup-view-card"
                        aria-pressed={timelineView === view}
                        onClick={() => setTimelineView(view)}
                      >
                        <span className={`df-setup-view-wireframe is-${view}`} aria-hidden="true">
                          {view === "daily" && (
                            <>
                              <i />
                              <i />
                            </>
                          )}
                          {view === "3day" && (
                            <>
                              <i />
                              <i />
                              <i />
                            </>
                          )}
                          {view === "weekly" && Array.from({ length: 7 }, (_, i) => <i key={i} />)}
                          {view === "month" && Array.from({ length: 12 }, (_, i) => <i key={i} />)}
                        </span>
                        <span className="df-setup-view-name">{viewLabel(language, view)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="df-setup-field df-setup-field--stacked">
                  <span className="df-setup-field-label">{zh ? "每日规划时段" : "Daily planning hours"}</span>
                  <div className="df-setup-rhythm-presets">
                    {SETUP_RHYTHM_PRESETS.map((preset) => {
                      const active = scheduleDayStartTime === preset.start && dayEndTime === preset.end;
                      const RhythmIcon = SETUP_RHYTHM_ICONS[preset.id];
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className="df-setup-rhythm-chip"
                          aria-pressed={active}
                          onClick={() => {
                            setScheduleDayStartTime(preset.start);
                            setDayEndTime(preset.end);
                          }}
                        >
                          <span className="df-setup-rhythm-head">
                            <RhythmIcon size={14} />
                            <span>{preset.label[language]}</span>
                          </span>
                          <small>{preset.start}–{preset.end}</small>
                        </button>
                      );
                    })}
                  </div>
                  <div className="df-setup-time-pair">
                    <label className="df-setup-time-field">
                      <span>{zh ? "规划开始" : "Starts"}</span>
                      <SettingTextInput
                        type="time"
                        value={scheduleDayStartTime}
                        ariaLabel={zh ? "规划开始时间" : "Planning start time"}
                        onChange={setScheduleDayStartTime}
                      />
                    </label>
                    <label className="df-setup-time-field">
                      <span>{zh ? "规划结束" : "Ends"}</span>
                      <SettingTextInput
                        type="time"
                        value={dayEndTime}
                        ariaLabel={zh ? "规划结束时间" : "Planning end time"}
                        onChange={setDayEndTime}
                      />
                    </label>
                  </div>
                  {rhythmInvalid && (
                    <p className="df-setup-error" role="alert">
                      {zh ? "结束时间需晚于开始时间。" : "End time must be later than start time."}
                    </p>
                  )}
                </div>

                <div className="df-setup-field">
                  <span className="df-setup-field-label">{zh ? "每周开始于" : "Week starts on"}</span>
                  <SettingSegments<"0" | "1">
                    ariaLabel={zh ? "每周开始于" : "Week starts on"}
                    value={String(weekStartsOn) as "0" | "1"}
                    onChange={(value) => {
                      setWeekStartTouched(true);
                      setWeekStartsOn(value === "1" ? 1 : 0);
                    }}
                    options={[
                      { value: "1", label: zh ? "周一" : "Monday" },
                      { value: "0", label: zh ? "周日" : "Sunday" },
                    ]}
                  />
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="df-setup-fields">
                <div className="df-setup-field df-setup-field--stacked">
                  <div className="df-setup-field-head">
                    <span className="df-setup-field-label">{zh ? "场景预设" : "Scenario presets"}</span>
                    <span className="df-setup-field-meta" role="status">
                      {scenarioId === "custom"
                        ? zh ? "已按你的选择自定义" : "Customized to your selection"
                        : SETUP_SCENARIO_PRESETS.find((item) => item.id === scenarioId)?.label[language]}
                    </span>
                  </div>
                  <div className="df-setup-scenario-grid" role="radiogroup" aria-label={zh ? "场景预设" : "Scenario presets"}>
                    {SETUP_SCENARIO_PRESETS.map((preset) => {
                      const selected = scenarioId === preset.id;
                      const ScenarioIcon = SETUP_SCENARIO_ICONS[preset.id];
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className="df-setup-scenario-card"
                          onClick={() => setSelectedModules(new Set(preset.modules))}
                        >
                          <div className="df-setup-scenario-head">
                            <span className="df-setup-scenario-title">
                              <ScenarioIcon size={15} />
                              <strong>{preset.label[language]}</strong>
                            </span>
                            <span className="df-setup-scenario-count">
                              {zh ? `${preset.modules.length} 项` : `${preset.modules.length}`}
                            </span>
                          </div>
                          <span>{preset.description[language]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="df-setup-module-groups">
                  {MODULE_GROUPS.map((group) => (
                    <div key={group} className="df-setup-module-group">
                      <h3>{groupTitles[group][language]}</h3>
                      <div className="df-setup-module-grid">
                        {SETUP_MANAGED_MODULES.filter((item) => item.group === group).map((item) => {
                          const enabled = selectedModules.has(item.id);
                          const ModuleIcon = SETUP_MODULE_ICONS[item.id];
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className="df-setup-module-toggle"
                              aria-pressed={enabled}
                              onClick={() => toggleModule(item.id)}
                            >
                              <span className="df-setup-module-check" aria-hidden="true">
                                {enabled && <UiCheckIcon size={13} strokeWidth={2.5} />}
                              </span>
                              {ModuleIcon && <ModuleIcon className="df-setup-module-icon" size={15} />}
                              <span>{item.label[language]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <p className="df-setup-note">
                  {zh ? "其余主题与插件随时可在「设置 → 插件」中增减。" : "Add or remove other themes and plugins anytime in Settings → Plugins."}
                </p>
              </div>
            )}

            {step === 4 && (
              <div className="df-setup-fields">
                <div className="df-setup-step4-section">
                  <h3>{zh ? "初始任务" : "Starter tasks"}</h3>
                  {!hasExistingTasks ? (
                    <div className="df-setup-toggle-row">
                      <div className="df-setup-toggle-copy">
                        <strong>{zh ? "添加 3 条轻量示例任务，立即体验拖拽排程" : "Add 3 lightweight starter tasks to try drag-to-schedule"}</strong>
                        <span>{zh ? "关闭后将保持空白，由你直接输入第一条任务。" : "Turn off to start from a clean slate and add your own first task."}</span>
                      </div>
                      <SettingToggle
                        checked={includeStarterTasks}
                        onChange={setIncludeStarterTasks}
                        ariaLabel={zh ? "添加示例任务" : "Add starter tasks"}
                      />
                    </div>
                  ) : (
                    <p className="df-setup-note-box">
                      {zh ? "已保留你现有的任务与日程，不会添加示例任务。" : "Your existing tasks and schedule are preserved; no starter tasks will be added."}
                    </p>
                  )}
                </div>

                {isDesktopRuntime && (
                  <div className="df-setup-step4-section">
                    <h3>{zh ? "桌面端" : "Desktop"}</h3>
                    <div className="df-setup-toggle-row">
                      <div className="df-setup-toggle-copy">
                        <strong>{zh ? "启用桌面小组件" : "Enable Desktop Widget"}</strong>
                        <span>{zh ? "在桌面悬浮显示当前任务与专注计时。" : "Keep your active task and focus timer floating on the desktop."}</span>
                      </div>
                      <SettingToggle
                        checked={desktopWidgetEnabled}
                        onChange={(next) => {
                          setDesktopWidgetEnabled(next);
                          if (!next) setWidgetOpenOnLaunch(false);
                        }}
                        ariaLabel={zh ? "启用桌面小组件" : "Enable Desktop Widget"}
                      />
                    </div>
                    <div className="df-setup-toggle-row">
                      <div className="df-setup-toggle-copy">
                        <strong>{zh ? "启动时自动打开小组件" : "Open widget on launch"}</strong>
                        <span>{zh ? "打开 NavoPath 时同步唤起桌面小组件。" : "Open the desktop widget automatically when NavoPath starts."}</span>
                      </div>
                      <SettingToggle
                        checked={desktopWidgetEnabled && widgetOpenOnLaunch}
                        disabled={!desktopWidgetEnabled}
                        onChange={setWidgetOpenOnLaunch}
                        ariaLabel={zh ? "启动时自动打开小组件" : "Open widget on launch"}
                      />
                    </div>
                    <div className="df-setup-toggle-row">
                      <div className="df-setup-toggle-copy">
                        <strong>{zh ? "开机自动启动" : "Launch at login"}</strong>
                        <span>{zh ? "登录系统后自动运行 NavoPath。" : "Start NavoPath automatically when you sign in to your computer."}</span>
                      </div>
                      <SettingToggle
                        checked={autoLaunch}
                        onChange={setAutoLaunch}
                        ariaLabel={zh ? "开机自动启动" : "Launch at login"}
                      />
                    </div>
                  </div>
                )}

                {!cloudSignedIn && cloudConfigured && (
                  <div className="df-setup-step4-section">
                    <h3>{zh ? "多端云同步" : "Cloud sync"}</h3>
                    <p className="df-setup-note-box">
                      {zh
                        ? "当前配置将立即保存到本机，无需账号即可使用；随时可以登录开启多端同步与云端 AI。"
                        : "Your setup saves directly to this device with no account required; sign in anytime for cloud sync and Navo AI."}
                    </p>
                    <div className="df-setup-cloud-action">
                      <Button variant="secondary" pending={submitting} onClick={() => void handleFinish(true)}>
                        {zh ? "进入后登录账号" : "Sign in after setup"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className="df-workspace-setup-footer">
            <div className="df-workspace-setup-footer-left">
              {step > 1 && (
                <Button
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => goToStep((step - 1) as SetupStep)}
                >
                  <UiChevronLeftIcon size={16} />
                  <span>{zh ? "上一步" : "Back"}</span>
                </Button>
              )}
            </div>
            <div className="df-workspace-setup-footer-right">
              {step < 4 ? (
                <Button
                  variant="primary"
                  disabled={submitting || (step === 2 && rhythmInvalid)}
                  onClick={() => goToStep((step + 1) as SetupStep)}
                >
                  <span>{zh ? "下一步" : "Next"}</span>
                  <UiChevronRightIcon size={16} />
                </Button>
              ) : (
                <Button
                  variant="primary"
                  pending={submitting}
                  disabled={rhythmInvalid}
                  onClick={() => void handleFinish(false)}
                >
                  {zh ? "进入工作区" : "Open workspace"}
                </Button>
              )}
            </div>
          </footer>
        </section>

        <aside className="df-workspace-setup-preview-pane" aria-label={zh ? "工作区实时预览" : "Live workspace preview"}>
          <WorkspaceSetupPreview
            language={language}
            effectiveTheme={effectiveTheme}
            themeId={themeId}
            typographyStyle={typographyStyle}
            accentColor={accentColor}
            timelineView={timelineView}
            scheduleDayStartTime={scheduleDayStartTime}
            dayEndTime={dayEndTime}
            weekStartsOn={weekStartsOn}
            selectedModules={selectedModules}
            showStarterTasks={!hasExistingTasks && includeStarterTasks}
            isDesktopRuntime={isDesktopRuntime}
            desktopWidgetEnabled={desktopWidgetEnabled}
          />
        </aside>
      </div>
    </main>
  );
}
