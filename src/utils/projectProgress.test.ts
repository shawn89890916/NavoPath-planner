import { describe, expect, it } from "vitest";
import type { PlannerData, Project, Task } from "../types";
import { normalizeData, emptyLocalWorkspace } from "../browserFallback";
import { mergePlannerData, withDeletionTombstones } from "../syncMerge";
import { createProjectProgressBlock, expandProjectProgressBlocks, isProjectProgressBlock, removeProjectProgressBlock, writeProjectProgressBlock } from "./projectProgress";
const stamp = "2026-12-18T08:00:00.000Z";
const later = "2026-12-18T08:20:00.000Z";
const after = "2026-12-18T08:40:00.000Z";
const project: Project = { id: "project-1", title: "Design review", category: "project", notes: "whole project", completed: false, createdAt: stamp, updatedAt: stamp };
const task: Task = { id: "task-1", title: "Test motors", projectId: project.id, category: "project", priority: null, notes: "keep", dueDate: "", goalId: "", completed: false, createdAt: stamp, updatedAt: stamp };
const base = (): PlannerData => ({ ...emptyLocalWorkspace(), projects: [project], tasks: [task] });
const block = createProjectProgressBlock(project, "block-1", "2026-12-18", "23:45", stamp);
describe("project time blocks", () => {
  it("schedules one independent 30-minute placement and does not mutate tasks or actual time", () => {
    const original = base();
    const data = writeProjectProgressBlock(original, block);
    expect(data.tasks).toBe(original.tasks);
    expect(data.projects).toBe(original.projects);
    expect(data.timeEntries).toBe(original.timeEntries);
    expect(data.projectProgressBlocks).toEqual([{ ...block, scheduledEndDate: "2026-12-19", scheduledEnd: "00:15" }]);
    expect(writeProjectProgressBlock(data, { ...block, notes: "private block note" }).projects[0].notes).toBe("whole project");
    expect(removeProjectProgressBlock(data, block.id).tasks).toBe(original.tasks);
  });
  it("keeps multiple blocks, follows live names, and preserves archived or missing-project history", () => {
    const data = writeProjectProgressBlock(writeProjectProgressBlock(base(), block), { ...block, id: "block-2", notes: "second" });
    const dates = new Set(["2026-12-18", "2026-12-19"]);
    const cards = expandProjectProgressBlocks(data.projectProgressBlocks!, [{ ...project, title: "Renamed", archivedAt: later }], dates);
    expect(cards).toHaveLength(4);
    expect(new Set(cards.map(card => card.id)).size).toBe(4);
    expect(cards[0]).toMatchObject({ title: "Renamed", scheduledStart: "23:45", scheduledEnd: "00:00", projectProgressBlockId: "block-1" });
    expect(cards[1]).toMatchObject({ title: "Renamed", scheduledStart: "00:00", scheduledEnd: "00:15" });
    expect(expandProjectProgressBlocks([block], [], dates)[0].title).toBe("Design review");
    expect(data.projectProgressBlocks![0].notes).toBe("");
  });
  it("rejects impossible dates, zero duration, reversed ends, and unbounded spans", () => {
    for (const patch of [
      { scheduledDate: "2026-02-30" },
      { scheduledEndDate: "2026-12-18", scheduledEnd: "23:45" },
      { scheduledEndDate: "2026-12-17" },
      { scheduledEndDate: "2026-12-20" },
      { scheduledStart: "24:00" },
    ]) expect(isProjectProgressBlock({ ...block, ...patch })).toBe(false);
    expect(normalizeData({ ...base(), projectProgressBlocks: [block, { ...block, id: "bad", scheduledStart: "bad" }] }).projectProgressBlocks).toEqual([block]);
  });
  it("merges and deletes independently and accepts a newer restoration after the tombstone", () => {
    const baseData = base();
    const scheduled = writeProjectProgressBlock(baseData, block);
    const merged = mergePlannerData(scheduled, writeProjectProgressBlock(baseData, { ...block, id: "block-2" }), later);
    expect(merged.projectProgressBlocks?.map(item => item.id)).toEqual(["block-1", "block-2"]);
    const deleted = withDeletionTombstones(merged, removeProjectProgressBlock(merged, block.id), later);
    expect(mergePlannerData(scheduled, deleted, after).projectProgressBlocks?.map(item => item.id)).toEqual(["block-2"]);
    const restored = writeProjectProgressBlock(deleted, { ...block, updatedAt: after });
    expect(mergePlannerData(deleted, restored, after).projectProgressBlocks?.map(item => item.id)).toEqual(["block-2", "block-1"]);
  });
});
