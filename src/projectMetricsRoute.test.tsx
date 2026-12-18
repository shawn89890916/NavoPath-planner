import { Writable } from "node:stream";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PlanningView from "./PlanningView";
import type { PlannerData, Project, Task } from "./types";

const date = "2026-12-18";
const now = date + "T00:00:00Z";
const project = (id: string, title: string): Project => ({
  id, title, notes: "", category: "project", completed: false, createdAt: now, updatedAt: now,
});
const projects = [project("work", "Alpha scope"), project("work-other", "Bravo scope")];
const task = (projectId: string, start: string, end: string): Task => ({
  id: projectId + "-task", title: projectId + "-task", projectId, category: "project", notes: "",
  dueDate: "", priority: null, goalId: "", completed: false, createdAt: now, updatedAt: now,
  timelineRecords: [{ id: projectId + "-r", taskId: projectId + "-task", scheduledDate: date,
    scheduledStart: start, scheduledEnd: end, executionStatus: "scheduled", createdAt: now }],
});
const data: PlannerData = {
  version: 1, importedSeedVersion: "", generatedAt: now, projects,
  tasks: [task("work", "09:00", "10:00"), task("work-other", "14:00", "15:30")],
  longTasks: [], goals: [], events: [], notes: [], drafts: [], chat: [], aiMemories: [],
};
const noop = () => {};
function render(projectId?: string, withPlans = false): Promise<string> {
  const fixture = withPlans ? data : { ...data, tasks: data.tasks.map(task => ({ ...task, timelineRecords: [] })) };
  return new Promise((resolve, reject) => {
    let html = "";
    const output = new Writable({ write(chunk, _, done) { html += chunk.toString(); done(); } });
    output.on("finish", () => resolve(html));
    output.on("error", reject);
    const stream = renderToPipeableStream(
      <PlanningView lang="en" data={fixture} projects={projects} tasks={fixture.tasks} viewMode="metrics"
        referenceDate={date} metricsProjectId={projectId} compact={false} collapsed={new Set()}
        onSetProjectFold={noop} onRevealProject={noop} onProjectEdit={noop} onTaskEdit={noop}
        onTaskUpdate={noop} onTaskCreate={noop} onDeleteSubtask={noop} onDataChange={noop} onTreeMove={noop} />,
      { onAllReady: () => stream.pipe(output), onError: reject },
    );
  });
}

describe("project metrics route", () => {
  it("keeps differently named projects sharing an ID prefix out of the scoped allocation", async () => {
    const html = await render("work");
    expect(html).toContain("Alpha scope");
    expect(html).not.toContain("Bravo scope");
  });

  it("opens global metrics with both projects, independent of a prior project scope", async () => {
    await render("work-other");
    const html = await render();
    expect(html).toContain("Alpha scope");
    expect(html).toContain("Bravo scope");
  });

  it("keeps weekly schedule cells scoped rather than counting the other project's due slot", async () => {
    const alpha = await render("work", true);
    const bravo = await render("work-other", true);
    expect(alpha).toContain("Morning, 1 task");
    expect(alpha).not.toContain("Afternoon, 1 task");
    expect(bravo).toContain("Afternoon, 1 task");
    expect(bravo).not.toContain("Morning, 1 task");
    const full = await render(undefined, true);
    expect(full).toContain("Morning, 1 task");
    expect(full).toContain("Afternoon, 1 task");
  });

  it("never broadens a stale or unrecognized project route into global figures", async () => {
    const html = await render("deleted-project");
    expect(html).not.toContain("Alpha scope");
    expect(html).not.toContain("Bravo scope");
  });
});
