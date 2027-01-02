import { SettingAnchor, SettingDisclosure, SettingRow, SettingSection, SettingSegments, SettingSelect } from "../components/SettingsControls";
import type { Settings } from "../types";

import type { UtilityPanelProps } from "../SettingsPanel";

export default function MetricsSettings({ lang, settings, onSave }: Pick<UtilityPanelProps, "lang" | "settings" | "onSave">) {
  return (
    <SettingAnchor anchor="metrics">
      <SettingSection variant="grouped" title={lang === "zh" ? "统计偏好" : "Statistics preferences"}>
        <SettingRow
          anchor="metrics-range"
          title={lang === "zh" ? "默认时间范围" : "Default time range"}
          control={
            <SettingSegments<NonNullable<Settings["metricsRangePreset"]>>
              value={settings.metricsRangePreset || "today"}
              ariaLabel={lang === "zh" ? "默认时间范围" : "Default time range"}
              onChange={(value) => onSave({ metricsRangePreset: value })}
              options={[
                { value: "today", label: lang === "zh" ? "今天" : "Today" },
                { value: "thisWeek", label: lang === "zh" ? "本周" : "This week" },
                { value: "thisMonth", label: lang === "zh" ? "本月" : "This month" },
                { value: "all", label: lang === "zh" ? "全部" : "All time" },
              ]}
            />
          }
        />
        <SettingRow
          anchor="metrics-group"
          title={lang === "zh" ? "默认分组" : "Default grouping"}
          control={
            <SettingSelect<NonNullable<Settings["metricsGroupBy"]>>
              value={settings.metricsGroupBy || "project"}
              ariaLabel={lang === "zh" ? "默认分组" : "Default grouping"}
              onChange={(value) => onSave({ metricsGroupBy: value })}
              options={[
                { value: "project", label: lang === "zh" ? "项目" : "Project" },
                { value: "customCategory", label: lang === "zh" ? "自定义分类" : "Custom category" },
                { value: "tag", label: lang === "zh" ? "标签" : "Tag" },
                { value: "importance", label: lang === "zh" ? "重要程度" : "Importance" },
                { value: "urgency", label: lang === "zh" ? "紧急程度" : "Urgency" },
              ]}
            />
          }
        />
        <SettingRow
          anchor="metrics-display"
          title={lang === "zh" ? "默认显示指标" : "Default display metric"}
          control={
            <SettingSelect<NonNullable<Settings["metricsDisplayMetric"]>>
              value={settings.metricsDisplayMetric || "percentage"}
              ariaLabel={lang === "zh" ? "默认显示指标" : "Default display metric"}
              onChange={(value) => onSave({ metricsDisplayMetric: value })}
              options={[
                { value: "percentage", label: lang === "zh" ? "占比" : "Percentage" },
                { value: "duration", label: lang === "zh" ? "时长" : "Duration" },
                { value: "taskCount", label: lang === "zh" ? "任务数" : "Task count" },
                { value: "completionRate", label: lang === "zh" ? "完成率" : "Completion rate" },
              ]}
            />
          }
        />
      </SettingSection>
      <SettingDisclosure title={lang === "zh" ? "统计范围" : "Scope"}>
        <SettingRow
          anchor="metrics-habits"
          title={lang === "zh" ? "习惯是否计入统计" : "Include habits in metrics"}
          control={
            <SettingSegments<NonNullable<Settings["metricsIncludeHabits"]>>
              value={settings.metricsIncludeHabits || "include"}
              ariaLabel={lang === "zh" ? "习惯是否计入统计" : "Include habits in metrics"}
              onChange={(value) => onSave({ metricsIncludeHabits: value })}
              options={[
                { value: "include", label: lang === "zh" ? "计入" : "Include" },
                { value: "exclude", label: lang === "zh" ? "排除" : "Exclude" },
                { value: "only", label: lang === "zh" ? "仅习惯" : "Habits only" },
              ]}
            />
          }
        />
        <SettingRow
          anchor="metrics-completion"
          title={lang === "zh" ? "完成状态筛选" : "Completion filter"}
          control={
            <SettingSegments<NonNullable<Settings["metricsCompletionFilter"]>>
              value={settings.metricsCompletionFilter || "all"}
              ariaLabel={lang === "zh" ? "完成状态筛选" : "Completion filter"}
              onChange={(value) => onSave({ metricsCompletionFilter: value })}
              options={[
                { value: "all", label: lang === "zh" ? "全部" : "All" },
                { value: "completed", label: lang === "zh" ? "仅已完成" : "Completed only" },
                { value: "incomplete", label: lang === "zh" ? "仅未完成" : "Incomplete only" },
              ]}
            />
          }
        />
      </SettingDisclosure>
    </SettingAnchor>
  );
}
