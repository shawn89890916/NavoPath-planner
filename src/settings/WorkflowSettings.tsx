import {
  SettingActionButton,
  SettingDisclosure,
  SettingNumberInput,
  SettingRow,
  SettingSection,
  SettingSegments,
  SettingTextInput,
  SettingToggle,
} from "../components/SettingsControls";
import { extensionService } from "../extensions/service";
import { resolveEngagementPreference } from "../metrics/engagementPreference";
import { t, viewLabel } from "../i18n";
import { type PluginSettingsDestination } from "../pluginSettingsNavigation";
import { type SettingsTarget } from "../settingsNavigation";
import type { Language, Settings } from "../types";

export function WorkflowSettings({
  lang,
  settings,
  onSave,
  extensionSnapshot,
  pluginDestinations,
  navigateSettings,
}: {
  lang: Language;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
  extensionSnapshot: ReturnType<typeof extensionService.getSnapshot>;
  pluginDestinations: PluginSettingsDestination[];
  navigateSettings: (target: SettingsTarget) => void;
}) {
  return (
    <>
      <SettingSection variant="grouped" anchor="execution-defaults" title={lang === "zh" ? "时间轴" : "Timeline"}>
        <SettingRow
          anchor="default-timeline"
          title={lang === "zh" ? "默认时间轴视图" : "Default timeline view"}
          control={
            <SettingSegments<NonNullable<Settings["defaultTimelineView"]>>
              value={settings.defaultTimelineView || "daily"}
              ariaLabel={lang === "zh" ? "默认时间轴视图" : "Default timeline view"}
              onChange={(value) => onSave({ defaultTimelineView: value })}
              options={[
                { value: "daily", label: viewLabel(lang, "daily") },
                { value: "3day", label: viewLabel(lang, "3day") },
                { value: "weekly", label: viewLabel(lang, "weekly") },
                { value: "month", label: viewLabel(lang, "month") },
              ]}
            />
          }
        />
        <SettingRow
          anchor="week-starts-on"
          title={lang === "zh" ? "每周开始日" : "Week starts on"}
          description={lang === "zh" ? "统一用于日历、习惯周视图与统计中的“本周”计算。" : "Used consistently across calendars, habits, and “this week” metrics."}
          control={
            <SettingSegments<"sun" | "mon">
              value={(settings.weekStartsOn ?? 1) === 0 ? "sun" : "mon"}
              ariaLabel={lang === "zh" ? "每周开始日" : "Week starts on"}
              onChange={(value) => onSave({ weekStartsOn: value === "sun" ? 0 : 1 })}
              options={[
                { value: "sun", label: lang === "zh" ? "周日" : "Sun" },
                { value: "mon", label: lang === "zh" ? "周一" : "Mon" },
              ]}
            />
          }
        />
        <SettingRow
          anchor="hide-completed"
          title={t(lang, "settings.hideCompleted")}
          control={
            <SettingToggle
              checked={Boolean(settings.hideCompleted)}
              ariaLabel={t(lang, "settings.hideCompleted")}
              onChange={(next) => onSave({ hideCompleted: next })}
            />
          }
        />
        <SettingRow
          anchor="engagement"
          title={lang === "zh" ? "投入度" : "Engagement"}
          control={
            <SettingToggle
              checked={resolveEngagementPreference(settings)}
              ariaLabel={lang === "zh" ? "投入度" : "Engagement"}
              onChange={(next) => onSave({ coreEngagementEnabled: next })}
            />
          }
        />
        <SettingDisclosure title={lang === "zh" ? "进阶时间轴设置" : "Advanced timeline settings"}>
          <SettingRow
            anchor="day-start"
            title={lang === "zh" ? "一天开始时间" : "Day start time"}
            description={
              lang === "zh"
                ? "决定时间轴的起始分界，影响跨天滚动与统计范围。"
                : "Sets the boundary used by the timeline, cross-day scroll, and metric ranges."
            }
            control={
              <SettingTextInput
                type="time"
                value={settings.dayStartTime || "00:00"}
                ariaLabel={lang === "zh" ? "一天开始时间" : "Day start time"}
                onChange={(value) => onSave({ dayStartTime: value })}
              />
            }
          />
          <SettingRow
            anchor="continuous-scroll"
            title={lang === "zh" ? "开启无限跨天滚动" : "Continuous cross-day scroll"}
            control={
              <SettingToggle
                checked={settings.continuousCrossDayScroll !== false}
                ariaLabel={lang === "zh" ? "无限跨天滚动" : "Continuous cross-day scroll"}
                onChange={(next) => onSave({ continuousCrossDayScroll: next })}
              />
            }
          />
        </SettingDisclosure>
      </SettingSection>

      <SettingSection title={lang === "zh" ? "进阶" : "Advanced"}>
        <SettingDisclosure title={lang === "zh" ? "规划视图与指标" : "Planning views and metrics"}>
          <SettingRow
            anchor="planning-views"
            title={lang === "zh" ? "规划视图" : "Planning views"}
            description={extensionSnapshot.views
              .filter((view) => view.planningView && view.nativeMode !== "metrics" && extensionSnapshot.preferences.installed[view.owner]?.enabled)
              .map((view) => view.name)
              .join(" · ")}
            control={
              <SettingActionButton onClick={() => navigateSettings({ category: "plugins" })}>
                {lang === "zh" ? "管理插件" : "Manage plugins"}
              </SettingActionButton>
            }
          />
          {pluginDestinations.some((item) => item.owner === "official:metrics") && (
            <SettingRow
              title={lang === "zh" ? "指标与统计" : "Metrics and statistics"}
              control={
                <SettingActionButton onClick={() => navigateSettings({ category: "plugins", anchor: "metrics" })}>
                  {lang === "zh" ? "设置" : "Settings"}
                </SettingActionButton>
              }
            />
          )}
        </SettingDisclosure>
        <SettingDisclosure anchor="smart-scheduling" title={lang === "zh" ? "智能排程" : "Smart scheduling"}>
          <SettingRow
            anchor="schedule-start"
            title={lang === "zh" ? "规划开始" : "Planning starts"}
            control={
              <SettingTextInput
                type="time"
                value={settings.scheduleDayStartTime || "08:00"}
                ariaLabel={lang === "zh" ? "规划开始" : "Planning starts"}
                onChange={(value) => onSave({ scheduleDayStartTime: value })}
              />
            }
          />
          <SettingRow
            anchor="schedule-end"
            title={lang === "zh" ? "规划结束" : "Planning ends"}
            control={
              <SettingTextInput
                type="time"
                value={settings.dayEndTime || "22:00"}
                ariaLabel={lang === "zh" ? "规划结束" : "Planning ends"}
                onChange={(value) => onSave({ dayEndTime: value })}
              />
            }
          />
          <SettingRow
            anchor="schedule-buffer"
            title={lang === "zh" ? "排程任务间隔" : "Gap between scheduled tasks"}
            description={lang === "zh" ? "影响之后的自动排程；已有任务不变。" : "Affects future automatic scheduling; existing tasks stay unchanged."}
            control={
              <SettingNumberInput
                value={settings.scheduleBufferMinutes ?? 5}
                min={0}
                max={60}
                step={5}
                suffix={lang === "zh" ? "分钟" : "min"}
                ariaLabel={lang === "zh" ? "排程任务间隔" : "Gap between scheduled tasks"}
                onChange={(value) => onSave({ scheduleBufferMinutes: Math.max(0, Math.min(60, value)) })}
              />
            }
          />
        </SettingDisclosure>
      </SettingSection>
    </>
  );
}
