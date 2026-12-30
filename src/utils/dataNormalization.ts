import type { PlannerData, Task } from "../types";
import { normalizeHabits, normalizeLegacyHabitPluginConfigs, syncHabitTaskTitles } from "./habits";
import { normalizeNullableLevel, normalizeUrgency } from "./productivityModel";
import { normalizeTimelineRecord } from "./timelineRecords";
import { buildAiProfile } from "../aiPersonalization";

export function normalizeTaskForClient(task: Task): Task {
  return {
    ...task,
    priority: normalizeNullableLevel(task.priority),
    importance: normalizeNullableLevel(task.importance),
    urgency: normalizeUrgency(task.urgency),
    timelineRecords: (task.timelineRecords || []).map(normalizeTimelineRecord),
  };
}

export function normalizePlannerDataForClient(data: PlannerData): PlannerData {
  const habitPatch = normalizeHabits(data);
  const normalized: PlannerData = {
    ...data,
    tasks: syncHabitTaskTitles((data.tasks || []).map(normalizeTaskForClient), habitPatch.habits || []),
    projects: (data.projects || []).map((project) => ({
      ...project,
      importance: normalizeNullableLevel(project.importance),
      urgency: normalizeNullableLevel(project.urgency),
    })),
    timeEntries: data.timeEntries || [],
    scheduleTemplates: data.scheduleTemplates || [],
    habits: habitPatch.habits || [],
    habitDailyStates: habitPatch.habitDailyStates || [],
    pluginConfigs: normalizeLegacyHabitPluginConfigs(data.pluginConfigs),
    ...(data.timetableOverrides ? { timetableOverrides: data.timetableOverrides } : {}),
  };
  return {
    ...normalized,
    aiProfile: data.aiProfile || buildAiProfile(normalized),
  };
}
