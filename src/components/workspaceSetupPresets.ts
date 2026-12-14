import { extensionService } from "../extensions/service";
import type { CatalogEntry } from "../extensions/types";
import type { Language, Settings, Task, ThemePreference } from "../types";
import { buildThemePreferencePatch } from "../utils/theme";

export type SetupThemeId = "default" | "minimal" | "sage" | "ocean" | "typewriter" | "graphite";
export type SetupScenarioId = "minimal" | "study" | "deep-work" | "complete" | "custom";
export type SetupTimelineView = "daily" | "3day" | "weekly" | "month";
export type SetupModuleGroupId = "views" | "focus" | "tools";

export interface SetupThemePalette {
  bgApp: string;
  bgAppSoft: string;
  surfaceMain: string;
  surfaceCard: string;
  surfaceRaised: string;
  textMain: string;
  textMuted: string;
  borderSubtle: string;
  borderSoft: string;
  accent: string;
  accentOn: string;
  coral: string;
}

export interface SetupThemeOption {
  id: SetupThemeId;
  extensionId: Exclude<SetupThemeId, "default"> | null;
  label: { zh: string; en: string };
  note: { zh: string; en: string };
  light: SetupThemePalette;
  dark: SetupThemePalette;
}

export const SETUP_THEME_OPTIONS: readonly SetupThemeOption[] = [
  {
    id: "default",
    extensionId: null,
    label: { zh: "默认暖纸面", en: "Warm Paper" },
    note: { zh: "暖纸与中性炭灰", en: "Warm ivory & charcoal" },
    light: {
      bgApp: "#F5F1E8",
      bgAppSoft: "#EFECE4",
      surfaceMain: "#F8F7F3",
      surfaceCard: "#FFFFFF",
      surfaceRaised: "#FCFBF8",
      textMain: "#27231E",
      textMuted: "#665E53",
      borderSubtle: "#E7E2D8",
      borderSoft: "#D4CCC0",
      accent: "#584D3D",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#171717",
      bgAppSoft: "#232323",
      surfaceMain: "#1E1E1E",
      surfaceCard: "#262626",
      surfaceRaised: "#2C2C2C",
      textMain: "#ECECEC",
      textMuted: "#A0A0A0",
      borderSubtle: "rgba(255, 255, 255, 0.08)",
      borderSoft: "rgba(255, 255, 255, 0.14)",
      accent: "#D4D4D4",
      accentOn: "#171717",
      coral: "#D48977",
    },
  },
  {
    id: "minimal",
    extensionId: "minimal",
    label: { zh: "极简素白", en: "Minimal" },
    note: { zh: "纯净无干扰纸面", en: "Clean crisp paper" },
    light: {
      bgApp: "#F2F3F4",
      bgAppSoft: "#EDEFF1",
      surfaceMain: "#FFFFFF",
      surfaceCard: "#FFFFFF",
      surfaceRaised: "#FFFFFF",
      textMain: "#25292E",
      textMuted: "#626A73",
      borderSubtle: "#E3E7EB",
      borderSoft: "#D0D5DA",
      accent: "#343B43",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#111315",
      bgAppSoft: "#1D2126",
      surfaceMain: "#181B1F",
      surfaceCard: "#22262B",
      surfaceRaised: "#22262B",
      textMain: "#E2E5E9",
      textMuted: "#ADB5BF",
      borderSubtle: "#303740",
      borderSoft: "#505964",
      accent: "#E2E5E9",
      accentOn: "#181B1F",
      coral: "#D48977",
    },
  },
  {
    id: "sage",
    extensionId: "sage",
    label: { zh: "鼠尾草纸面", en: "Sage" },
    note: { zh: "柔和植物浅绿", en: "Calm botanical paper" },
    light: {
      bgApp: "#E8EDE3",
      bgAppSoft: "#E7EDDE",
      surfaceMain: "#F3F6ED",
      surfaceCard: "#FAFCF6",
      surfaceRaised: "#FAFCF6",
      textMain: "#283325",
      textMuted: "#626F5A",
      borderSubtle: "#DEE6D5",
      borderSoft: "#C9D3C0",
      accent: "#526548",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#131513",
      bgAppSoft: "#20231E",
      surfaceMain: "#1B1E1A",
      surfaceCard: "#252923",
      surfaceRaised: "#252923",
      textMain: "#DBE0D5",
      textMuted: "#AFB8A7",
      borderSubtle: "#30372C",
      borderSoft: "#50594A",
      accent: "#DBE0D5",
      accentOn: "#1B1E1A",
      coral: "#D48977",
    },
  },
  {
    id: "ocean",
    extensionId: "ocean",
    label: { zh: "雾蓝纸面", en: "Ocean" },
    note: { zh: "清冽海岸雾蓝", en: "Misty coastal slate" },
    light: {
      bgApp: "#DFE9ED",
      bgAppSoft: "#E5EEF1",
      surfaceMain: "#F0F6F8",
      surfaceCard: "#F6FAFC",
      surfaceRaised: "#FBFEFF",
      textMain: "#233B47",
      textMuted: "#526D79",
      borderSubtle: "#D2DFE5",
      borderSoft: "#AEBFC8",
      accent: "#385F73",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#10191E",
      bgAppSoft: "#17252D",
      surfaceMain: "#1B2B34",
      surfaceCard: "#20333D",
      surfaceRaised: "#243943",
      textMain: "#DCE8EC",
      textMuted: "#A9C0CA",
      borderSubtle: "#304A58",
      borderSoft: "#4F6E7D",
      accent: "#B0C8D2",
      accentOn: "#1B2B34",
      coral: "#D48977",
    },
  },
  {
    id: "typewriter",
    extensionId: "typewriter",
    label: { zh: "打字机手稿", en: "Typewriter" },
    note: { zh: "温润书稿墨色", en: "Manuscript warmth" },
    light: {
      bgApp: "#E8E0D1",
      bgAppSoft: "#EDE5D8",
      surfaceMain: "#F6EFE2",
      surfaceCard: "#F9F3E8",
      surfaceRaised: "#FFF8ED",
      textMain: "#392D23",
      textMuted: "#6C5B4B",
      borderSubtle: "#DCD1BE",
      borderSoft: "#BCAF99",
      accent: "#68503C",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#161311",
      bgAppSoft: "#211C18",
      surfaceMain: "#211D19",
      surfaceCard: "#27221D",
      surfaceRaised: "#2D2721",
      textMain: "#E7DDCB",
      textMuted: "#BFB19C",
      borderSubtle: "#3E342A",
      borderSoft: "#6A5B49",
      accent: "#C3B49A",
      accentOn: "#211D19",
      coral: "#D48977",
    },
  },
  {
    id: "graphite",
    extensionId: "graphite",
    label: { zh: "冷白石墨", en: "Graphite" },
    note: { zh: "冷静蓝灰秩序", en: "Cool slate graphite" },
    light: {
      bgApp: "#E9EBEE",
      bgAppSoft: "#E6E9ED",
      surfaceMain: "#F5F6F8",
      surfaceCard: "#FCFCFD",
      surfaceRaised: "#FCFCFD",
      textMain: "#282D36",
      textMuted: "#606A79",
      borderSubtle: "#DFE3E9",
      borderSoft: "#CBD1DA",
      accent: "#434E5D",
      accentOn: "#FFFFFF",
      coral: "#D7816A",
    },
    dark: {
      bgApp: "#111318",
      bgAppSoft: "#21262F",
      surfaceMain: "#1A1E25",
      surfaceCard: "#262C36",
      surfaceRaised: "#262C36",
      textMain: "#E1E5ED",
      textMuted: "#B2BBCB",
      borderSubtle: "#303A49",
      borderSoft: "#505D72",
      accent: "#E1E5ED",
      accentOn: "#1A1E25",
      coral: "#D48977",
    },
  },
];

export const SETUP_ACCENT_PRESETS: readonly string[] = [
  "#D7816A",
  "#584D3D",
  "#7EA172",
  "#0F0326",
  "#BE185D",
  "#D97706",
  "#2563EB",
];

export const SETUP_RHYTHM_PRESETS = [
  { id: "early", start: "07:00", end: "21:00", label: { zh: "早起", en: "Early" } },
  { id: "standard", start: "08:00", end: "22:00", label: { zh: "标准", en: "Standard" } },
  { id: "office", start: "09:00", end: "19:00", label: { zh: "办公", en: "Workday" } },
  { id: "late", start: "10:00", end: "23:30", label: { zh: "夜猫", en: "Night owl" } },
] as const;

export const SETUP_SCENARIO_PRESETS = [
  {
    id: "minimal",
    label: { zh: "极简执行", en: "Minimal focus" },
    description: { zh: "核心任务、时间轴、习惯与 AI，保持最安静的纸面。", en: "Core tasks, timeline, habits, and Navo AI with a calm, minimal paper workspace." },
    modules: ["habits", "navo-ai"],
  },
  {
    id: "study",
    label: { zh: "学生与自学", en: "Study & learning" },
    description: { zh: "集成课表、番茄钟、习惯打卡、阅读与 AI。", en: "Timetable, Pomodoro, habits, reading list, and Navo AI." },
    modules: ["class-timetable", "pomodoro", "habits", "reading", "navo-ai"],
  },
  {
    id: "deep-work",
    label: { zh: "项目与深度工作", en: "Deep work & projects" },
    description: { zh: "看板、四象限、习惯、心流计时、排程模板与统计分析。", en: "Kanban, matrix, habits, flowtime, templates, metrics, and Navo AI." },
    modules: ["kanban", "matrix", "habits", "flowtime", "schedule-templates", "metrics", "navo-ai"],
  },
  {
    id: "complete",
    label: { zh: "完整规划", en: "Complete planner" },
    description: { zh: "开启每日概览、多视图、习惯、专注计时与天气。", en: "Daily overview, views, habits, Pomodoro, metrics, and weather." },
    modules: ["daily-overview", "kanban", "list", "habits", "pomodoro", "metrics", "weather", "navo-ai"],
  },
] as const;

export interface SetupManagedModule {
  id: string;
  group: SetupModuleGroupId;
  label: { zh: string; en: string };
}

export const SETUP_MANAGED_MODULES: readonly SetupManagedModule[] = [
  { id: "kanban", group: "views", label: { zh: "看板", en: "Kanban" } },
  { id: "matrix", group: "views", label: { zh: "四象限", en: "Matrix" } },
  { id: "list", group: "views", label: { zh: "紧凑列表", en: "List" } },
  { id: "daily-overview", group: "views", label: { zh: "每日概览", en: "Daily Overview" } },
  { id: "pomodoro", group: "focus", label: { zh: "番茄钟", en: "Pomodoro" } },
  { id: "flowtime", group: "focus", label: { zh: "心流计时", en: "Flowtime" } },
  { id: "countdown", group: "focus", label: { zh: "倒计时", en: "Countdown" } },
  { id: "habits", group: "tools", label: { zh: "习惯", en: "Habits" } },
  { id: "class-timetable", group: "tools", label: { zh: "课表", en: "Class Timetable" } },
  { id: "reading", group: "tools", label: { zh: "阅读", en: "Reading" } },
  { id: "schedule-templates", group: "tools", label: { zh: "排程模板", en: "Schedule Templates" } },
  { id: "metrics", group: "tools", label: { zh: "统计", en: "Metrics" } },
  { id: "weather", group: "tools", label: { zh: "天气", en: "Weather" } },
  { id: "quick-capture", group: "tools", label: { zh: "快速记录", en: "Quick Capture" } },
  { id: "navo-ai", group: "tools", label: { zh: "Navo AI", en: "Navo AI" } },
];

export function matchScenarioPreset(modules: ReadonlySet<string>): SetupScenarioId {
  for (const preset of SETUP_SCENARIO_PRESETS) {
    if (preset.modules.length === modules.size && preset.modules.every((id) => modules.has(id))) {
      return preset.id;
    }
  }
  return "custom";
}

export function buildStarterTasks(lang: Language, today: string): Task[] {
  const now = new Date().toISOString();
  const stamp = Date.now().toString(36);
  const specs: Array<{ zh: string; en: string; hours: number; priority: "medium" | "low" }> = [
    {
      zh: "把这条任务拖到右侧时间轴试试",
      en: "Drag this task onto the timeline",
      hours: 0.5,
      priority: "medium",
    },
    {
      zh: "点击时间轴空白时段直接新建日程",
      en: "Click an open timeline slot to schedule directly",
      hours: 0.5,
      priority: "medium",
    },
    {
      zh: "完成后勾选左侧方框归档",
      en: "Check the box on the left to complete it",
      hours: 0.25,
      priority: "low",
    },
  ];
  return specs.map((spec, index) => ({
    id: `starter_${stamp}_${index + 1}`,
    title: spec[lang],
    dueDate: "",
    category: "personal",
    priority: spec.priority,
    notes: "",
    goalId: "",
    completed: false,
    estimatedHours: spec.hours,
    plannedForDate: today,
    executionLane: "candidate",
    workflowStatus: "next",
    order: index,
    createdAt: now,
    updatedAt: now,
  }));
}

export interface SetupDraftSettingsInput {
  language: Language;
  appearance: ThemePreference;
  typographyStyle: Settings["typographyStyle"];
  accentColor: string;
  defaultTimelineView: SetupTimelineView;
  scheduleDayStartTime: string;
  dayEndTime: string;
  weekStartsOn: 0 | 1;
  selectedModules: ReadonlySet<string>;
  isDesktopRuntime: boolean;
  desktopWidgetEnabled: boolean;
  widgetOpenOnLaunch: boolean;
}

export function buildSetupSettingsPatch(draft: SetupDraftSettingsInput): Partial<Settings> {
  const patch: Partial<Settings> = {
    language: draft.language,
    ...buildThemePreferencePatch(draft.appearance),
    typographyStyle: draft.typographyStyle,
    accentColor: draft.accentColor,
    executeAccentColor: draft.accentColor,
    planningAccentColor: draft.accentColor,
    defaultTimelineView: draft.defaultTimelineView,
    scheduleDayStartTime: draft.scheduleDayStartTime,
    dayEndTime: draft.dayEndTime,
    weekStartsOn: draft.weekStartsOn,
    featureHabitsEnabled: draft.selectedModules.has("habits"),
    hideAi: !draft.selectedModules.has("navo-ai"),
    featureMetricsEnabled: draft.selectedModules.has("metrics"),
    featureKanbanViewEnabled: draft.selectedModules.has("kanban"),
    featureQuadrantViewEnabled: draft.selectedModules.has("matrix"),
    featureListViewEnabled: draft.selectedModules.has("list"),
    featureTemplatesEnabled: draft.selectedModules.has("schedule-templates"),
    setupChecklistDismissed: false,
    setupChecklistDone: [],
  };
  if (draft.isDesktopRuntime) {
    patch.featureWidgetEnabled = draft.desktopWidgetEnabled;
    patch.widgetOpenOnLaunch = draft.desktopWidgetEnabled && draft.widgetOpenOnLaunch;
  }
  return patch;
}

type ExtensionSetupService = Pick<typeof extensionService, "getSnapshot" | "install" | "toggle" | "selectTheme">;

export async function applyWorkspaceSetupExtensions({
  selectedModules,
  selectedThemeId,
  isDesktopRuntime,
  desktopWidgetEnabled,
  service = extensionService,
  getBundled,
}: {
  selectedModules: ReadonlySet<string>;
  selectedThemeId: Exclude<SetupThemeId, "default"> | null;
  isDesktopRuntime: boolean;
  desktopWidgetEnabled: boolean;
  service?: ExtensionSetupService;
  getBundled?: (id: string) => (Omit<CatalogEntry, "sourceId"> & { sourceId: string }) | undefined;
}): Promise<{ failedIds: string[] }> {
  const resolveBundled = getBundled ?? (await import("../extensions/officialCatalog")).getBundledExtension;
  const failedIds: string[] = [];
  const managedIds = [
    ...SETUP_MANAGED_MODULES.map((item) => item.id),
    ...(isDesktopRuntime ? ["desktop-widget"] : []),
  ];

  for (const id of managedIds) {
    const key = `official:${id}`;
    const shouldEnable = id === "desktop-widget" ? desktopWidgetEnabled : selectedModules.has(id);
    try {
      const installed = service.getSnapshot().preferences.installed[key];
      if (shouldEnable) {
        if (!installed) {
          const entry = resolveBundled(id);
          if (!entry) throw new Error(`Missing bundled extension: ${id}`);
          await service.install(entry);
        }
        await service.toggle(key, true);
      } else if (installed?.enabled) {
        await service.toggle(key, false);
      }
    } catch (error) {
      console.warn(`[workspace-setup] failed to configure module "${id}"`, error);
      failedIds.push(id);
    }
  }

  try {
    if (selectedThemeId === null) {
      await service.selectTheme(null);
    } else {
      const themeKey = `official:${selectedThemeId}`;
      if (!service.getSnapshot().preferences.installed[themeKey]) {
        const entry = resolveBundled(selectedThemeId);
        if (!entry) throw new Error(`Missing bundled theme: ${selectedThemeId}`);
        await service.install(entry);
      }
      await service.selectTheme(themeKey);
    }
  } catch (error) {
    console.warn(`[workspace-setup] failed to apply theme "${selectedThemeId}"`, error);
    failedIds.push(selectedThemeId || "default");
  }

  return { failedIds };
}
