import type { V2RecurrenceInput, V2RecurrenceRules } from "../../integrations/navopath-plugin-api/v2";

function startDate(rule: Pick<V2RecurrenceInput, "startDate" | "createdAt">) {
  if (rule.startDate) return rule.startDate;
  const created = new Date(rule.createdAt);
  if (Number.isNaN(created.getTime())) return rule.createdAt.slice(0, 10);
  const year = String(created.getFullYear()).padStart(4, "0");
  const month = String(created.getMonth() + 1).padStart(2, "0");
  const day = String(created.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function includesDate(rule: Pick<V2RecurrenceInput, "startDate" | "endDate" | "createdAt">, date: string) {
  const start = startDate(rule);
  return (!start || date >= start) && (!rule.endDate || date <= rule.endDate);
}

export const habitRules: V2RecurrenceRules = {
  id: "habits", name: "Habits", startDate, includesDate,
  isDue(rule, date) {
    if (rule.archived || !includesDate(rule, date)) return false;
    if (rule.frequencyRule !== "custom" || !rule.activeWeekdays?.length) return true;
    const [year, month, day] = date.split("-").map(Number);
    return rule.activeWeekdays.includes(new Date(Date.UTC(year, month - 1, day)).getUTCDay());
  },
};
