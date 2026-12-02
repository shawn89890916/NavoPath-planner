import type { V2TimelinePresets } from "../../integrations/navopath-plugin-api/v2";
import { editScheduleTemplates, isBuiltInScheduleTemplate, resolveScheduleTemplates } from "./model";

export const scheduleTemplateEditor = {
  id: "schedule-templates",
  name: "Schedule Templates",
  resolve: resolveScheduleTemplates,
  isBuiltIn: isBuiltInScheduleTemplate,
  edit: editScheduleTemplates,
} satisfies V2TimelinePresets;
