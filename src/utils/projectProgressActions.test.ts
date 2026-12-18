import { describe, expect, it } from "vitest";
import type { PlannerData, Project } from "../types";
import { emptyLocalWorkspace } from "../browserFallback";
import { withDeletionTombstones } from "../syncMerge";
import { mutateProjectProgress } from "./projectProgressActions";
const today = "2026-12-18";
const createdAt = `${today}T01:00:00.000Z`;
const project: Project = { id: "warehouse", title: "Warehouse layout", category: "project", notes: "Keep the old entrance", completed: false, createdAt, updatedAt: createdAt };
function makeHost(target: PlannerData = { ...emptyLocalWorkspace(), projects: [project] }) {
  let current: PlannerData | null = target;
  let undo = () => {};
  const host = { current: () => current, now: () => new Date(createdAt), lang: "en" as const,
    save: (next: PlannerData) => { current = withDeletionTombstones(current, next, createdAt); },
    notify: () => {}, undo: (_text: string, revert: () => void) => { undo = revert; } };
  return { host, read: () => current, undo: () => undo(), clear: () => { current = null; } };
}
describe("deferred project time block actions", () => {
  it("restores only the deleted block and respects strict tombstone times", () => {
    const h = makeHost();
    mutateProjectProgress(h.host, { kind: "schedule", projectId: project.id, date: today, start: "09:00" });
    const block = h.read()!.projectProgressBlocks![0];
    mutateProjectProgress(h.host, { kind: "edit", block: { ...block, notes: "Measure turning radius" } });
    h.undo();
    expect(h.read()?.projectProgressBlocks).toHaveLength(1);
    expect(h.read()?.projectProgressBlocks?.[0].notes).toBe("Measure turning radius");
    mutateProjectProgress(h.host, { kind: "delete", id: block.id });
    expect(h.read()?.projectProgressBlocks).toHaveLength(0);
    h.undo();
    expect(h.read()?.projectProgressBlocks?.[0].notes).toBe("Measure turning radius");
    expect((h.read()?.projectProgressBlocks?.[0].updatedAt ?? "") > createdAt).toBe(true);
    expect(h.read()?.projects).toEqual([project]);
  });
  it("ignores archived projects for new bookings and discards an expired workspace callback", () => {
    const h = makeHost({ ...emptyLocalWorkspace(), projects: [{ ...project, archivedAt: createdAt }] });
    const request = { kind: "schedule", projectId: project.id, date: today, start: "09:00" } as const;
    mutateProjectProgress(h.host, request);
    expect(h.read()?.projectProgressBlocks).toBeUndefined();
    h.clear();
    mutateProjectProgress(h.host, request);
    expect(h.read()).toBeNull();
  });
});
