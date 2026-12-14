import type { CSSProperties } from "react";
import { ProductIcon } from "../WorkspacePresentation";
import { viewLabel, weekdayName } from "../i18n";
import type { EffectiveTheme, Language, Settings } from "../types";
import { accentColorInk } from "../utils/theme";
import {
  buildStarterTasks,
  SETUP_MANAGED_MODULES,
  SETUP_THEME_OPTIONS,
  type SetupThemeId,
  type SetupTimelineView,
} from "./workspaceSetupPresets";

const PREVIEW_START_MIN = 6 * 60;
const PREVIEW_SPAN_MIN = 18 * 60;

function parseTimeRatio(value: string, fallback: number): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return fallback;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Math.max(0, Math.min(1, (minutes - PREVIEW_START_MIN) / PREVIEW_SPAN_MIN));
}

export function WorkspaceSetupPreview({
  language,
  effectiveTheme,
  themeId,
  typographyStyle,
  accentColor,
  timelineView,
  scheduleDayStartTime,
  dayEndTime,
  weekStartsOn,
  selectedModules,
  showStarterTasks,
  isDesktopRuntime,
  desktopWidgetEnabled,
  compact = false,
}: {
  language: Language;
  effectiveTheme: EffectiveTheme;
  themeId: SetupThemeId;
  typographyStyle: Settings["typographyStyle"];
  accentColor: string;
  timelineView: SetupTimelineView;
  scheduleDayStartTime: string;
  dayEndTime: string;
  weekStartsOn: 0 | 1;
  selectedModules: ReadonlySet<string>;
  showStarterTasks: boolean;
  isDesktopRuntime: boolean;
  desktopWidgetEnabled: boolean;
  compact?: boolean;
}) {
  const zh = language === "zh";
  const themeOption = SETUP_THEME_OPTIONS.find((item) => item.id === themeId) ?? SETUP_THEME_OPTIONS[0];
  const palette = effectiveTheme === "dark" ? themeOption.dark : themeOption.light;
  const activeAccent = accentColor
    ? effectiveTheme === "dark"
      ? accentColorInk(accentColor)
      : accentColor
    : palette.accent;
  const previewStyle: CSSProperties = {
    "--preview-bg-app": palette.bgApp,
    "--preview-bg-soft": palette.bgAppSoft,
    "--preview-surface-main": palette.surfaceMain,
    "--preview-surface-card": palette.surfaceCard,
    "--preview-surface-raised": palette.surfaceRaised,
    "--preview-text-main": palette.textMain,
    "--preview-text-muted": palette.textMuted,
    "--preview-border-subtle": palette.borderSubtle,
    "--preview-border-soft": palette.borderSoft,
    "--preview-accent": activeAccent,
    "--preview-accent-on": accentColor && effectiveTheme === "dark" ? "#171717" : palette.accentOn,
    "--preview-coral": palette.coral,
    ...(effectiveTheme === "dark"
      ? {
          "--accent-color-lightness-min": "0.70",
          "--accent-color-lightness-max": "0.80",
          "--accent-color-chroma": "0.62",
        }
      : {}),
  } as CSSProperties;

  const weekdayIndices = weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const columnCount = timelineView === "daily" ? 1 : timelineView === "3day" ? 3 : 7;
  const columnHeaders =
    timelineView === "daily"
      ? [zh ? "今天" : "Today"]
      : timelineView === "3day"
        ? [zh ? "今天" : "Today", zh ? "明天" : "Tmrw", weekdayName(language, (new Date().getDay() + 2) % 7)]
        : weekdayIndices.map((day) => weekdayName(language, day));

  const startRatio = parseTimeRatio(scheduleDayStartTime, (8 - 6) / 18);
  const endRatio = Math.max(startRatio + 0.08, parseTimeRatio(dayEndTime, (22 - 6) / 18));
  const starterTasks = showStarterTasks ? buildStarterTasks(language, "2026-12-14") : [];
  const activeModuleItems = SETUP_MANAGED_MODULES.filter((item) => selectedModules.has(item.id));
  const visibleChips = activeModuleItems.slice(0, compact ? 3 : 4);
  const extraModulesCount = Math.max(0, activeModuleItems.length - visibleChips.length);

  return (
    <div className={`df-setup-preview-shell${compact ? " is-compact" : ""}`}>
      <div
        className={`df-setup-preview type-${typographyStyle}`}
        data-theme={effectiveTheme}
        style={previewStyle}
        aria-label={zh ? "工作区实时预览" : "Live workspace preview"}
      >
        <div className="df-setup-preview-topbar">
          <div className="df-setup-preview-brand">
            <ProductIcon compact />
            <span>{viewLabel(language, timelineView)}</span>
          </div>
          <div className="df-setup-preview-modules">
            {visibleChips.map((item) => (
              <span key={item.id} className="df-setup-preview-module-pill">
                {item.label[language]}
              </span>
            ))}
            {extraModulesCount > 0 && (
              <span className="df-setup-preview-module-more">+{extraModulesCount}</span>
            )}
          </div>
        </div>

        <div className="df-setup-preview-workspace">
          {!compact && (
            <div className="df-setup-preview-candidates">
              <div className="df-setup-preview-pane-title">{zh ? "任务" : "Tasks"}</div>
              {showStarterTasks ? (
                <div className="df-setup-preview-task-list">
                  {starterTasks.map((task) => (
                    <div key={task.id} className="df-setup-preview-task">
                      <span className="df-setup-preview-checkbox" aria-hidden="true" />
                      <span className="df-setup-preview-task-title">{task.title}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="df-setup-preview-skeleton-list" aria-hidden="true">
                  <div className="df-setup-preview-skeleton-row" />
                  <div className="df-setup-preview-skeleton-row is-short" />
                </div>
              )}
            </div>
          )}

          <div className="df-setup-preview-timeline">
            {timelineView === "month" ? (
              <div className="df-setup-preview-month">
                <div className="df-setup-preview-month-head">
                  {weekdayIndices.map((day) => (
                    <span key={day}>{weekdayName(language, day).replace(/^周/, "")}</span>
                  ))}
                </div>
                <div className="df-setup-preview-month-grid">
                  {Array.from({ length: 28 }, (_, index) => (
                    <div
                      key={index}
                      className={`df-setup-preview-month-cell${index === 9 ? " is-today" : ""}`}
                    >
                      <span>{index + 1}</span>
                      {(index === 9 || index === 11 || index === 16) && (
                        <i className="df-setup-preview-month-bar" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="df-setup-preview-grid-wrap">
                <div
                  className="df-setup-preview-col-heads"
                  style={{ gridTemplateColumns: `34px repeat(${columnCount}, minmax(0, 1fr))` }}
                >
                  <span />
                  {columnHeaders.map((label, idx) => (
                    <span key={`${label}-${idx}`} className={idx === 0 ? "is-today" : undefined}>
                      {label}
                    </span>
                  ))}
                </div>
                <div
                  className="df-setup-preview-grid"
                  style={{ gridTemplateColumns: `34px repeat(${columnCount}, minmax(0, 1fr))` }}
                >
                  <div className="df-setup-preview-hours">
                    {["06:00", "09:00", "12:00", "15:00", "18:00", "21:00", "24:00"].map((hour) => (
                      <span key={hour}>{hour}</span>
                    ))}
                  </div>
                  <div
                    className="df-setup-preview-paper-cols"
                    style={{
                      gridColumn: `2 / span ${columnCount}`,
                      gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                    }}
                  >
                    <div
                      className="df-setup-preview-rhythm-band"
                      style={{
                        top: `${startRatio * 100}%`,
                        height: `${Math.max(10, (endRatio - startRatio) * 100)}%`,
                      }}
                    />
                    <div
                      className="df-setup-preview-coral-line"
                      style={{ top: `${Math.min(82, Math.max(22, startRatio * 100 + 18))}%` }}
                    />
                    {Array.from({ length: columnCount }, (_, colIdx) => (
                      <div key={colIdx} className="df-setup-preview-col">
                        {colIdx === 0 && (
                          <div
                            className="df-setup-preview-block"
                            style={{ top: `${Math.min(68, startRatio * 100 + 6)}%` }}
                          >
                            <span className="df-setup-preview-block-dot" />
                            <span>{zh ? "深度专注" : "Deep work"}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {isDesktopRuntime && desktopWidgetEnabled && (
              <div className="df-setup-preview-widget-badge" aria-hidden="true">
                <span className="df-setup-preview-widget-dot" />
                <span>{zh ? "桌面小组件" : "Widget"}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="df-setup-preview-summary">
        {themeOption.label[language]} · {viewLabel(language, timelineView)} · {scheduleDayStartTime}–{dayEndTime} ·{" "}
        {zh ? `${selectedModules.size} 个模块` : `${selectedModules.size} module${selectedModules.size === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}
