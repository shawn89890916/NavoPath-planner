import { extensionService } from "../extensions/service";
import type { CatalogEntry } from "../extensions/types";
import type { Language, Settings, Task, ThemePreference } from "../types";
import { buildThemePreferencePatch } from "../utils/theme";

export const officialModules = ["habits", "pomodoro", "metrics", "navo-ai"];
export const communityModules = ["kanban", "matrix", "list", "daily-overview", "class-timetable", "reading",
  "schedule-templates", "weather", "quick-capture", "engagement", "cloud-drive-sync", "super-productivity-sync"];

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
  weekStartsOn: 0 | 1;
  selectedModules: ReadonlySet<string>;
  isDesktopRuntime: boolean;
}

export function buildSetupSettingsPatch(draft: SetupDraftSettingsInput): Partial<Settings> {
  const patch: Partial<Settings> = {
    language: draft.language,
    ...buildThemePreferencePatch(draft.appearance),
    weekStartsOn: draft.weekStartsOn,
    featureHabitsEnabled: draft.selectedModules.has("habits"),
    hideAi: !draft.selectedModules.has("navo-ai"),
    featureMetricsEnabled: draft.selectedModules.has("metrics"),
    featureKanbanViewEnabled: draft.selectedModules.has("kanban"),
    featureQuadrantViewEnabled: draft.selectedModules.has("matrix"),
    featureListViewEnabled: draft.selectedModules.has("list"),
    featureTemplatesEnabled: draft.selectedModules.has("schedule-templates"),
  };
  if (draft.isDesktopRuntime) {
    patch.featureWidgetEnabled = draft.selectedModules.has("desktop-widget");
  }
  return patch;
}

type ExtensionSetupService = Pick<typeof extensionService, "getSnapshot" | "install" | "toggle">;

export async function applyWorkspaceSetupExtensions({
  selectedModules,
  isDesktopRuntime,
  service = extensionService,
  getBundled,
}: {
  selectedModules: ReadonlySet<string>;
  isDesktopRuntime: boolean;
  service?: ExtensionSetupService;
  getBundled?: (id: string) => (Omit<CatalogEntry, "sourceId"> & { sourceId: string }) | undefined;
}): Promise<{ failedIds: string[] }> {
  const resolveBundled = getBundled ?? (await import("../extensions/officialCatalog")).getBundledExtension;
  const failedIds: string[] = [];
  const managedIds = [
    ...officialModules, ...communityModules,
    ...(isDesktopRuntime ? ["desktop-widget"] : []),
  ];

  for (const id of managedIds) {
    const key = `official:${id}`;
    const shouldEnable = selectedModules.has(id);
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

  return { failedIds };
}
