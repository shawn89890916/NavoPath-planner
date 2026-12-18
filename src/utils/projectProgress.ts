import type { PlannerData, Project, ProjectProgressBlock, Task } from "../types";
import { calculateTimelineRecordEnd, calendarDateTimeSpanMinutes } from "./timelineRecords";
import { expandTimedCalendarEvent } from "./calendarEventSlices";

export const PROJECT_PROGRESS_MINUTES = 30;
const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === value;
};

export function isProjectProgressBlock(input: unknown): input is ProjectProgressBlock {
  if (!input || typeof input !== "object") return false;
  const b = input as ProjectProgressBlock;
  return [b.id, b.projectId, b.projectTitle].every(value => typeof value === "string" && value.length > 0)
    && [b.notes, b.scheduledDate, b.scheduledStart, b.scheduledEnd, b.createdAt, b.updatedAt].every(value => typeof value === "string")
    && validDate(b.scheduledDate) && validTime(b.scheduledStart) && validTime(b.scheduledEnd)
    && (!b.scheduledEndDate || validDate(b.scheduledEndDate))
    && (b.scheduledEndDate || b.scheduledDate) >= b.scheduledDate
    && ((b.scheduledEndDate || b.scheduledDate) !== b.scheduledDate || b.scheduledEnd > b.scheduledStart)
    && calendarDateTimeSpanMinutes(b.scheduledDate, b.scheduledStart, b.scheduledEndDate || b.scheduledDate, b.scheduledEnd) <= 1_440;
}

export function createProjectProgressBlock(project: Project, id: string, date: string, start: string, now: string): ProjectProgressBlock {
  return { id, projectId: project.id, projectTitle: project.title, notes: "", scheduledDate: date, scheduledStart: start,
    ...calculateTimelineRecordEnd(date, start, PROJECT_PROGRESS_MINUTES), createdAt: now, updatedAt: now };
}

export function writeProjectProgressBlock(data: PlannerData, block: ProjectProgressBlock): PlannerData {
  if (!isProjectProgressBlock(block)) return data;
  const records = data.projectProgressBlocks || [];
  return { ...data, projectProgressBlocks: records.some(item => item.id === block.id)
    ? records.map(item => item.id === block.id ? block : item) : [...records, block] };
}

export function removeProjectProgressBlock(data: PlannerData, id: string): PlannerData {
  const records = data.projectProgressBlocks || [];
  return records.some(item => item.id === id)
    ? { ...data, projectProgressBlocks: records.filter(item => item.id !== id) } : data;
}

export function projectProgressDisplayTask(project: Pick<Project, "id" | "title" | "category">): Task {
  return { id: `project-preview:${project.id}`, title: project.title, category: project.category, goalId: "", dueDate: "",
    projectId: project.id, notes: "", completed: false, priority: null, createdAt: "", updatedAt: "", estimatedHours: PROJECT_PROGRESS_MINUTES / 60 };
}

/** Ephemeral timeline layout cards only. These are never persisted or used as real tasks. */
export function expandProjectProgressBlocks(blocks: readonly ProjectProgressBlock[], projects: readonly Project[], dates: Set<string>) {
  const byProject = new Map(projects.map(project => [project.id, project]));
  const days = [...dates];
  const output: Task[] = [];
  for (const block of blocks) {
    const project = byProject.get(block.projectId) || { id: block.projectId, title: block.projectTitle, category: "project" as const };
    const card = projectProgressDisplayTask(project);
    const endDate = block.scheduledEndDate || block.scheduledDate;
    if (!days.some(date => block.scheduledDate <= date && date <= endDate)) continue;
    for (const slice of expandTimedCalendarEvent({
      id: block.id, title: card.title, date: block.scheduledDate, startDate: block.scheduledDate, endDate,
      startTime: block.scheduledStart, endTime: block.scheduledEnd, category: card.category, details: "", createdAt: block.createdAt,
    }, days)) {
      output.push({ ...card, id: `project-progress:${block.id}:${slice.date}`, projectProgressBlockId: block.id,
        scheduledDate: slice.date, scheduledStart: slice.startTime, scheduledEnd: slice.endTime, estimatedHours: slice.durationMinutes / 60 });
    }
  }
  return output;
}
