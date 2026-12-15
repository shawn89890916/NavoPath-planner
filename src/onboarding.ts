import type { Settings, Task, TimelineRecord } from "./types";

export const WORKSPACE_GUIDE_STEPS = ["setup", "add", "schedule", "done"] as const;
export type WorkspaceGuideStep = (typeof WORKSPACE_GUIDE_STEPS)[number];

export const ONBOARDING_START = { workspaceGuideStep: "setup", workspaceGuideTaskId: "" } as const;
export const ONBOARDING_ADD = { workspaceGuideStep: "add", workspaceGuideTaskId: "" } as const;
export const ONBOARDING_SCHEDULE = (taskId: string) => ({ workspaceGuideStep: "schedule", workspaceGuideTaskId: taskId }) as const;
export const ONBOARDING_DONE = { workspaceGuideStep: "done", workspaceGuideTaskId: "" } as const;


export function onboardingStage(settings?: Settings | null) {
  return settings?.workspaceGuideStep ?? "done";
}

// A device's draft belongs only to a cloud workspace still awaiting setup.
export function pendingCloudSetup<T>(settings: Settings, draft: T): T | null {
  return onboardingStage(settings) === "setup" ? draft : null;
}

export function onboardingBlock(task?: Task, includeCompleted = true): Pick<TimelineRecord, "id" | "scheduledDate" | "scheduledStart"> | undefined {
  if (!task) return;
  const records = task.timelineRecords ?? [];
  const timed = records.filter((item) => item.scheduledDate && item.scheduledStart && item.scheduledEnd);
  const record = timed.find((item) => item.executionStatus === "scheduled")
    ?? (includeCompleted ? timed.find((item) => item.executionStatus === "completed") : undefined);
  if (record) return record;
  if (records.length === 0 && task.scheduledDate && task.scheduledStart && task.scheduledEnd
    && (!task.executionStatus || task.executionStatus === "scheduled" || (includeCompleted && task.executionStatus === "completed"))) {
    return { id: task.id, scheduledDate: task.scheduledDate, scheduledStart: task.scheduledStart };
  }
}

export function isOnboardingTask(task: Task) {
  return !task.completed && !task.parentTaskId && !task.caldav && !task.fixedCourse;
}

export function onboardingTarget(settings: Settings, tasks: Task[]) {
  return tasks.find((task) => task.id === settings.workspaceGuideTaskId);
}
