import { useOrderPreview } from "../toolbar/useOrderPreview";
import type { Dispatch, SetStateAction } from "react";
import { t, viewLabel } from "../i18n";
import { formatMinutes } from "../WorkspacePresentation";
import type { Language, Task, TaskPaneCustomizeConfig } from "../types";
import { normalizeTaskPane, workspaceItemLabel } from "../toolbar/workspaceCustomizeModel";
import { IconButton, Button, CloseButton } from "./UiPrimitives";
import {
  UiCheckIcon, UiMoreIcon, UiCalendarCheckIcon,
  UiFolderInputIcon,
  UiListChecksIcon,
  UiSparklesIcon,
  UiPanelLeftCloseIcon,
  UiPanelRightCloseIcon,
} from "./UiIcons";

export type AiPlanPrefs = {
  scope: "day" | "3day" | "week";
  strategy: "random" | "byProject" | "alternativeProject" | "longShort";
};
interface Props {
  shelfMoreRef: React.Ref<HTMLButtonElement>;
  shelfMoreOpen: boolean;
  setShelfMoreOpen: Dispatch<SetStateAction<boolean>>;
  canShowScheduled: boolean;
  showScheduledCandidates: boolean;
  setShowScheduledCandidates: Dispatch<SetStateAction<boolean>>;
  lang: Language;
  layout?: TaskPaneCustomizeConfig;
  compactLayout: boolean;
  productDemo: boolean;
  shelfView?: { owner: string; nativeMode?: unknown } | null;
  groupByProject: boolean;
  setGroupByProject: Dispatch<SetStateAction<boolean>>;
  showCompletedCandidates: boolean;
  setShowCompletedCandidates: Dispatch<SetStateAction<boolean>>;
  aiEnabled: boolean;
  productAiPresentation: boolean;
  demoHasSchedule: boolean;
  demoPresetBusy: boolean;
  autoScheduleState: string;
  drawerOpen: boolean;
  demoTodayTasks: Task[];
  setAiPlanMenuOpen: (open: boolean) => void;
  runProductDemoPreset: () => void;
  planMyDay: () => void;
  acceptAllPreviews: () => void;
  cancelAutoSchedule: () => void;
  aiPlanMenuOpen: boolean;
  dailyCapacityRisk: { level: string; demandMinutes: number; availableMinutes: number };
  aiPlanPrefs: AiPlanPrefs;
  setAiPlanPrefs: Dispatch<SetStateAction<AiPlanPrefs>>;
  openDailyAiPrompt: (kind: "start" | "review") => void;
  preview: boolean;
  right: boolean;
  collapse?: () => void;
}

export default function TaskPaneActions({
  layout, shelfMoreRef, shelfMoreOpen, setShelfMoreOpen, canShowScheduled, showScheduledCandidates, setShowScheduledCandidates,
  shelfView,
  productDemo,
  preview,
  right,
  collapse,
  lang,
  compactLayout,
  groupByProject,
  setGroupByProject,
  showCompletedCandidates,
  setShowCompletedCandidates,
  aiEnabled,
  productAiPresentation,
  demoHasSchedule,
  demoPresetBusy,
  autoScheduleState,
  drawerOpen,
  demoTodayTasks,
  setAiPlanMenuOpen,
  runProductDemoPreset,
  planMyDay,
  acceptAllPreviews,
  cancelAutoSchedule,
  aiPlanMenuOpen,
  dailyCapacityRisk,
  aiPlanPrefs,
  setAiPlanPrefs,
  openDailyAiPrompt,
}: Props) {
  const { actionOrder, hiddenActions } = normalizeTaskPane(layout);
  const buttons = {
    "more-options": (!productDemo || collapse) && <IconButton ref={shelfMoreRef} className="df-candidate-header-icon" icon={<UiMoreIcon size={17} />} label={lang === "zh" ? "更多候选操作" : "More task options"} aria-expanded={shelfMoreOpen} onClick={() => setShelfMoreOpen((open) => !open)} />,
    "show-scheduled": !compactLayout && !productDemo && canShowScheduled && (
      <IconButton className="df-candidate-header-icon" icon={<UiCalendarCheckIcon size={17} />}
        label={workspaceItemLabel("show-scheduled", lang)} aria-pressed={showScheduledCandidates}
        onClick={() => setShowScheduledCandidates((show) => !show)} />
    ),
    "group-by-project": !compactLayout && !shelfView && (
      <IconButton
        className={`df-icon-action df-candidate-header-icon${groupByProject ? " active" : ""}`}
        icon={<UiFolderInputIcon size={17} />}
        label={lang === "zh" ? "按项目分类" : "Group by project"}
        aria-pressed={groupByProject}
        onClick={() => setGroupByProject((value) => !value)}
      />
    ),
    "completed-toggle": !compactLayout &&
      shelfView?.owner !== "official:reading" &&
      (!shelfView || Boolean(shelfView.nativeMode)) && (
        <Button
          variant="ghost"
          className={`df-candidate-header-icon df-completed-toggle${showCompletedCandidates ? " active" : ""}`}
          title={
            lang === "zh"
              ? "在任务与看板视图中共用：显示/隐藏已完成项"
              : "Shared across Tasks & Kanban: show/hide completed items"
          }
          aria-pressed={showCompletedCandidates}
          onClick={() => setShowCompletedCandidates((value) => !value)}
        >
          <UiListChecksIcon size={16} />
          {showCompletedCandidates && (
            <span style={{ fontSize: 11, marginInlineStart: 4 }}>{lang === "zh" ? "已完成" : "Done"}</span>
          )}
        </Button>
      ),
    "ai-plan": ((compactLayout && !productDemo) || aiEnabled) && (
      <span className="df-ai-plan-title-tools">
        <IconButton
          className={`df-ai-plan-title-icon${productAiPresentation && !demoHasSchedule && !demoPresetBusy ? " needs-demo-plan" : ""} ${autoScheduleState === "generating" || autoScheduleState === "committing" || (productAiPresentation && demoPresetBusy) ? "thinking" : ""}`}
          icon={<UiSparklesIcon />}
          label={t(lang, "timeline.aiPlanToday")}
          data-shortcut-tip={t(lang, "timeline.aiPlanToday")}
          data-shortcut-keys="A"
          data-shortcut-id="auto-plan"
          aria-describedby={
            productAiPresentation && !demoHasSchedule && !demoPresetBusy ? "product-ai-start-guide" : undefined
          }
          disabled={
            autoScheduleState === "generating" ||
            autoScheduleState === "committing" ||
            drawerOpen ||
            (productAiPresentation &&
              (demoPresetBusy ||
                !demoTodayTasks.some(
                  (task) =>
                    !task.scheduledStart && !task.timelineRecords?.some((record) => record.executionStatus === "scheduled"),
                )))
          }
          onClick={() => {
            setAiPlanMenuOpen(false);
            if (productAiPresentation) void runProductDemoPreset();
            else void planMyDay();
          }}
        />
        {!compactLayout && preview && autoScheduleState === "preview" && (
          <>
            <IconButton
              className="df-icon-action df-ai-plan-confirm ui-icon-button--borderless"
              icon={<UiCheckIcon />}
              label={t(lang, "timeline.adoptAll")}
              onClick={acceptAllPreviews}
            />
            <CloseButton
              className="df-ai-plan-cancel"
              onClick={() => cancelAutoSchedule()}
              label={t(lang, "timeline.cancelPreview")}
            />
          </>
        )}
        {aiPlanMenuOpen && (
          <span className="df-ai-plan-menu df-ai-plan-menu-visible open" onClick={(event) => event.stopPropagation()}>
            <CloseButton label={t(lang, "form.close")} onClick={() => setAiPlanMenuOpen(false)} />
            <span className={`df-ai-capacity-risk ${dailyCapacityRisk.level}`}>
              <strong>{lang === "zh" ? "今日容量" : "Today's capacity"}</strong>
              <small>
                {lang === "zh"
                  ? `待安排 ${formatMinutes(dailyCapacityRisk.demandMinutes)} / 可用 ${formatMinutes(dailyCapacityRisk.availableMinutes)}`
                  : `${formatMinutes(dailyCapacityRisk.demandMinutes)} to place / ${formatMinutes(dailyCapacityRisk.availableMinutes)} free`}
              </small>
            </span>
            <label>
              {t(lang, "timeline.scope")}
              <select
                value={aiPlanPrefs.scope}
                onChange={(event) =>
                  setAiPlanPrefs((current) => ({ ...current, scope: event.target.value as AiPlanPrefs["scope"] }))
                }
              >
                <option value="day">{viewLabel(lang, "daily")}</option>
                <option value="3day">{viewLabel(lang, "3day")}</option>
                <option value="week">{lang === "zh" ? "本周" : "This week"}</option>
              </select>
            </label>
            <label>
              {t(lang, "timeline.strategy")}
              <select
                value={aiPlanPrefs.strategy}
                onChange={(event) =>
                  setAiPlanPrefs((current) => ({ ...current, strategy: event.target.value as AiPlanPrefs["strategy"] }))
                }
              >
                <option value="alternativeProject">{t(lang, "timeline.alternateByProject")}</option>
                <option value="byProject">{t(lang, "timeline.scheduleByProject")}</option>
                <option value="longShort">{t(lang, "timeline.alternateLongShort")}</option>
                <option value="random">{t(lang, "timeline.random")}</option>
              </select>
            </label>
            <span className="df-ai-daily-tools">
              <button
                type="button"
                onClick={() => {
                  setAiPlanMenuOpen(false);
                  openDailyAiPrompt("start");
                }}
              >
                {lang === "zh" ? "开工简报" : "Start brief"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAiPlanMenuOpen(false);
                  openDailyAiPrompt("review");
                }}
              >
                {lang === "zh" ? "收工复盘" : "Day review"}
              </button>
            </span>
          </span>
        )}
      </span>
    ),
    "collapse-panel": !compactLayout && collapse && (
      <IconButton
        className="df-candidate-header-icon"
        label={t(lang, "candidate.collapse")}
        data-shortcut-tip={t(lang, "candidate.collapse")}
        data-shortcut-keys={"\\"}
        data-shortcut-id="toggle-sidebar"
        onClick={collapse}
        icon={right ? <UiPanelRightCloseIcon size={17} /> : <UiPanelLeftCloseIcon size={17} />}
      />
    ),
  };
  return useOrderPreview(actionOrder).map(
    (id) =>
      buttons[id] &&
      (compactLayout || !hiddenActions.includes(id) || (id === "ai-plan" && preview)) && (
        <span key={id} data-custom-action={id}>
          {buttons[id]}
        </span>
      ),
  );
}
