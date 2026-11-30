import { dailyOverview } from "../../community-plugins/daily-overview/main";
import type { PlannerData, Task } from "../types";
import type { V2DailyOverviewSnapshot, V2DailyTask } from "./sdkV2";

export function readDailyOverviewSnapshot(data: PlannerData, now = new Date()): V2DailyOverviewSnapshot {
  const day = dailyOverview(data.tasks, data.events, now);
  const projects = new Map(data.projects.map(project => [project.id, project.title]));
  const taskRow = (task: Task): V2DailyTask => ({
    id: task.id,
    title: task.title,
    projectTitle: task.projectId ? projects.get(task.projectId) : undefined,
    dueDate: task.dueDate?.slice(0, 10) || undefined,
  });
  return {
    date: day.date,
    today: day.today.map(taskRow),
    overdue: day.overdue.map(taskRow),
    calendar: day.calendar.map(({ id, title, startTime, endTime }) => ({ id, title, startTime, endTime })),
  };
}
