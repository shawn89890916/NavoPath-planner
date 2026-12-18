import type { Language, PlannerData, ProjectProgressBlock } from "../types";
import { createProjectProgressBlock, isProjectProgressBlock, removeProjectProgressBlock, writeProjectProgressBlock } from "./projectProgress";
import { uid } from "./ids";

export type ProjectProgressMutation =
  | { kind: "schedule"; projectId: string; date: string; start: string }
  | { kind: "edit"; block: ProjectProgressBlock }
  | { kind: "delete"; id: string };

export function mutateProjectProgress(host: {
  current: () => PlannerData | null; now: () => Date; lang: Language;
  save: (next: PlannerData) => void; notify: (text: string) => void;
  undo: (text: string, revert: () => void) => void;
}, mutation: ProjectProgressMutation) {
  const current = host.current();
  if (!current) return;
  const zh = host.lang === "zh";
  if (mutation.kind === "schedule") {
    const project = current.projects.find(item => item.id === mutation.projectId && !item.archivedAt);
    if (!project) return;
    const block = createProjectProgressBlock(project, uid("project-block"), mutation.date, mutation.start, host.now().toISOString());
    const next = writeProjectProgressBlock(current, block);
    if (next === current) return;
    host.save(next);
    host.undo(zh ? "已安排项目" : "Project scheduled", () => {
      const latest = host.current();
      if (latest?.projectProgressBlocks?.some(item => item.id === block.id && item.updatedAt === block.updatedAt)) {
        host.save(removeProjectProgressBlock(latest, block.id));
      }
    });
    return;
  }

  const id = mutation.kind === "edit" ? mutation.block.id : mutation.id;
  const existing = current.projectProgressBlocks?.find(item => item.id === id);
  if (!existing) return;
  const newerThan = (timestamp?: string) => new Date(Math.max(host.now().getTime(), Date.parse(timestamp || "") + 1 || 0)).toISOString();
  if (mutation.kind === "edit") {
    const block = mutation.block;
    if (!isProjectProgressBlock(block)) return;
    host.save(writeProjectProgressBlock(current, {
      ...existing, notes: block.notes, scheduledDate: block.scheduledDate, scheduledStart: block.scheduledStart,
      scheduledEndDate: block.scheduledEndDate, scheduledEnd: block.scheduledEnd, updatedAt: newerThan(existing.updatedAt),
    }));
    host.notify(zh ? "时间块已保存" : "Time block saved");
    return;
  }
  host.save(removeProjectProgressBlock(current, id));
  host.undo(zh ? "已删除项目时间块" : "Project time block deleted", () => {
    const latest = host.current();
    if (!latest || latest.projectProgressBlocks?.some(item => item.id === id)) return;
    host.save(writeProjectProgressBlock(latest, {
      ...existing, updatedAt: newerThan(latest.sync?.deleted?.[`projectProgressBlocks:${id}`]),
    }));
  });
}
