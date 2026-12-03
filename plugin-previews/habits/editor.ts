import type { V2RecurrenceEditor } from "../../integrations/navopath-plugin-api/v2";

const duration = { min: 15, max: 480, step: 15 };
const weekdays = [1, 2, 3, 4, 5, 6, 0];

export const habitEditor: V2RecurrenceEditor = {
  form(language) {
    const zh = language === "zh";
    return {
      titleLabel: zh ? "习惯名称" : "Habit name",
      startLabel: zh ? "开始于" : "Starts",
      endLabel: zh ? "截止于" : "Ends",
      emptyEndLabel: zh ? "未设置" : "Not set",
      fields: [
        { key: "project", label: zh ? "归属项目" : "Project", emptyLabel: zh ? "未归属" : "Unassigned" },
        { key: "enabled", label: zh ? "启用" : "Enabled", ariaLabel: zh ? "启用习惯" : "Enable habit" },
        { key: "tracking", label: zh ? "类型" : "Type", ariaLabel: zh ? "习惯类型" : "Habit type", options: [
          { value: "click-counter", label: zh ? "点击计数" : "Click Counter" },
          { value: "duration", label: zh ? "累积时长" : "Duration" },
        ] },
        { key: "target", label: zh ? "目标次数" : "Target Count", min: 0 },
        { key: "duration", label: zh ? "时长" : "Duration", ...duration, help: zh ? "以 15 分钟为单位" : "Set in 15-minute increments" },
        { key: "weekdays", label: zh ? "检查连续的星期几 *" : "Weekdays to check *", order: weekdays },
      ],
    };
  },
  resolve(draft, previous) {
    const title = draft.title.trim();
    if (draft.creating && !title) return null;
    const minutes = Number(draft.duration);
    const count = Number(draft.targetCount);
    return {
      title: title || previous.title,
      projectId: draft.projectId || undefined,
      notes: draft.notes,
      trackingType: draft.trackingType,
      defaultDurationMinutes: minutes >= duration.min && minutes <= duration.max && minutes % duration.step === 0
        ? minutes : (previous.defaultDurationMinutes || duration.min),
      startDate: draft.startDate,
      endDate: draft.endDate && draft.endDate >= draft.startDate ? draft.endDate : undefined,
      activeWeekdays: [...draft.activeWeekdays],
      targetCount: draft.targetCount.trim() && Number.isFinite(count) && count >= 0 ? count : undefined,
      archived: !draft.enabled,
    };
  },
};
