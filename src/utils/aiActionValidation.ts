import type { AiAction } from "../aiAssistantApi";
import { SLOT_MINUTES } from "./presentationMinutes";
import { validIsoDate, validTime } from "./taskEditorFields";

function validScheduleDuration(value: unknown) {
  if (value === undefined || value === null || value === "") return true;
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= SLOT_MINUTES && minutes <= 1440 && minutes % SLOT_MINUTES === 0;
}

export function isValidAiAction(action: AiAction) {
  const raw = action as Record<string, unknown>;
  if (action.type === "import_schedule_item") {
    return raw.kind === "task" &&
      typeof raw.title === "string" && raw.title.trim().length > 0 &&
      validIsoDate(raw.date) &&
      (!raw.startTime || validTime(raw.startTime)) &&
      (!raw.endTime || validTime(raw.endTime)) &&
      validScheduleDuration(raw.durationMinutes);
  }
  if (action.type === "create_scheduled_task" || action.type === "create_task" || action.type === "schedule_task") {
    return (!raw.start || validTime(raw.start)) &&
      (!raw.end || validTime(raw.end)) &&
      validScheduleDuration(raw.durationMinutes);
  }
  return true;
}
