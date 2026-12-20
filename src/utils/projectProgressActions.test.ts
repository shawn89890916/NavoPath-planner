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
  it("moves a cross-midnight block without changing its identity, duration or notes, and undoes the move", () => {
    const h = makeHost();
    mutateProjectProgress(h.host, { kind: "schedule", projectId: project.id, date: today, start: "23:45" });
    const original = h.read()!.projectProgressBlocks![0];
    mutateProjectProgress(h.host, { kind: "move", id: original.id, date: "2026-12-31", start: "23:50" });
    expect(h.read()!.projectProgressBlocks).toHaveLength(1);
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({ id: original.id, scheduledDate: "2026-12-31",
      scheduledStart: "23:50", scheduledEndDate: "2027-01-01", scheduledEnd: "00:20", createdAt: original.createdAt });
    h.undo();
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({ id: original.id, scheduledDate: today, scheduledStart: "23:45", scheduledEnd: "00:15" });
  });

  it("does not undo a move after a subsequent edit", () => {
    const h = makeHost();
    mutateProjectProgress(h.host, { kind: "schedule", projectId: project.id, date: today, start: "09:00" });
    const id = h.read()!.projectProgressBlocks![0].id;
    mutateProjectProgress(h.host, { kind: "move", id, date: "2026-12-19", start: "10:00" });
    mutateProjectProgress(h.host, { kind: "edit", block: { ...h.read()!.projectProgressBlocks![0], notes: "Updated" } });
    h.undo();
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({ scheduledDate: "2026-12-19", notes: "Updated" });
  });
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

  it("resizes start and end edges across midnight, enforces bounds, and undoes cleanly", () => {
    const h = makeHost();
    mutateProjectProgress(h.host, { kind: "schedule", projectId: project.id, date: today, start: "23:30" });
    const id = h.read()!.projectProgressBlocks![0].id;
    // End-edge resize across midnight to 90 minutes.
    mutateProjectProgress(h.host, { kind: "resize", id, date: today, start: "23:30", duration: 90 });
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({
      scheduledDate: today, scheduledStart: "23:30", scheduledEndDate: "2026-12-19", scheduledEnd: "01:00",
    });
    // Start-edge resize shifting start backward 30 minutes (120 min total).
    mutateProjectProgress(h.host, { kind: "resize", id, date: today, start: "23:00", duration: 120 });
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({
      scheduledDate: today, scheduledStart: "23:00", scheduledEndDate: "2026-12-19", scheduledEnd: "01:00",
    });
    // Reject > 1440m and <= 0m durations.
    const beforeInvalid = h.read()!.projectProgressBlocks![0];
    mutateProjectProgress(h.host, { kind: "resize", id, date: today, start: "23:00", duration: 1_455 });
    mutateProjectProgress(h.host, { kind: "resize", id, date: today, start: "23:00", duration: 0 });
    expect(h.read()!.projectProgressBlocks![0]).toEqual(beforeInvalid);
    // Undo restores the previous 90-minute span.
    h.undo();
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({
      scheduledDate: today, scheduledStart: "23:30", scheduledEndDate: "2026-12-19", scheduledEnd: "01:00",
    });
  });

  it("does not undo a resize after a subsequent edit", () => {
    const h = makeHost();
    mutateProjectProgress(h.host, { kind: "schedule", projectId: project.id, date: today, start: "09:00" });
    const id = h.read()!.projectProgressBlocks![0].id;
    mutateProjectProgress(h.host, { kind: "resize", id, date: today, start: "09:00", duration: 60 });
    mutateProjectProgress(h.host, { kind: "edit", block: { ...h.read()!.projectProgressBlocks![0], notes: "Kept" } });
    h.undo();
    expect(h.read()!.projectProgressBlocks![0]).toMatchObject({ scheduledStart: "09:00", scheduledEnd: "10:00", notes: "Kept" });
  });
});
