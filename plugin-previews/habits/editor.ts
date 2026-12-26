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
        { key: "target", label: zh ? "目标次数（次/天）" : "Target count (per day)", min: 1, step: 1,
          placeholder: zh ? "例如：1（留空表示不限）" : "e.g. 1 (blank = unlimited)",
          help: zh ? "填写 1–1000 的整数；留空表示不限次数。" : "Enter an integer from 1–1000, or leave blank for no limit." },
        { key: "duration", label: zh ? "时长" : "Duration", ...duration, help: zh ? "以 15 分钟为单位" : "Set in 15-minute increments" },
        { key: "weekdays", label: zh ? "打卡星期" : "Active weekdays", order: weekdays },
      ],
    };
  },
  resolve(draft, previous) {
    const title = draft.title.trim();
    if (draft.creating && !title) return null;
    const minutes = Number(draft.duration);
    const trimmedTarget = draft.targetCount.trim();
    const parsed = Number(trimmedTarget);
    const targetCount = Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : undefined;
    // Duration mode hides the counter input, so a stale invalid value cannot be corrected there.
    if (draft.trackingType === "click-counter" && trimmedTarget && targetCount === undefined) return null;
    const activeWeekdays = [...draft.activeWeekdays];
    return {
      title: title || previous.title,
      projectId: draft.projectId || undefined,
      notes: draft.notes,
      trackingType: draft.trackingType,
      defaultDurationMinutes: minutes >= duration.min && minutes <= duration.max && minutes % duration.step === 0
        ? minutes : (previous.defaultDurationMinutes || duration.min),
      startDate: draft.startDate,
      endDate: draft.endDate && draft.endDate >= draft.startDate ? draft.endDate : undefined,
      activeWeekdays,
      frequencyRule: activeWeekdays.length === 7 ? "daily" : "custom",
      targetCount,
      archived: !draft.enabled,
    };
  },
};
