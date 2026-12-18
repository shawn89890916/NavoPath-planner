import { describe, expect, it } from "vitest";
import { emptyLocalWorkspace, normalizeData } from "../browserFallback";
import type { PlannerData, Project, Task } from "../types";
import { cleanProjectNextTasks, normalizeProjectLinks, projectDisplayedPhase, projectTaskProgress, sanitizeProjectLink } from "./projectPrototype";
const stamp = "2026-12-18T01:00:00.000Z";
const update = "2026-12-18T01:01:00.000Z";
const project: Project = {
  id: "p1", title: "Build a rover", category: "project", notes: "", completed: false, createdAt: stamp, updatedAt: stamp,
};
const task: Task = {
  id: "one", title: "Measure torque", dueDate: "", category: "project", priority: null, notes: "", goalId: "",
  projectId: "p1", completed: false, createdAt: stamp, updatedAt: stamp,
};
const data = (): PlannerData => ({ ...emptyLocalWorkspace(), projects: [project], tasks: [task] });
describe("project prototype controls", () => {
  it("displays legacy completion independently of archive and does not infer progress as completion", () => {
    expect(projectDisplayedPhase(project)).toBe("not-started");
    expect(projectDisplayedPhase({ ...project, archivedAt: stamp, phase: "paused" })).toBe("paused");
    expect(projectDisplayedPhase({ ...project, phase: "active", completed: true })).toBe("done");
    const tasks = [task, { ...task, id: "two", completed: true }];
    expect(projectTaskProgress(tasks)).toEqual({ completed: 1, total: 2, remaining: [task] });
    expect(project.completed).toBe(false);
  });
  it("allows only explicit safe HTTP links and strips credentials, duplicate and unsafe schemes", () => {
    const good = "https://example.test/design";
    expect(sanitizeProjectLink("  " + good + "  ")).toBe(good);
    expect(normalizeProjectLinks([good, good, "javascript:alert(1)", "data:text/html,unsafe", "https://user:password@sample.test/", "file:///tmp/sample"])).toEqual([good]);
    expect(sanitizeProjectLink("http://exa\nmple.test/")).toBeUndefined();
    expect(sanitizeProjectLink("/relative")).toBeUndefined();
  });
  it("clears a pinned next task when the real task moves, completes, or is deleted", () => {
    const current = { ...data(), projects: [{ ...project, nextTaskId: task.id }] };
    expect(cleanProjectNextTasks(current)).toBe(current);
    for (const tasks of [[], [{ ...task, completed: true }], [{ ...task, projectId: "p2" }]]) {
      const next = cleanProjectNextTasks({ ...current, tasks }, update);
      expect(next.projects[0].nextTaskId).toBeUndefined();
      expect(next.projects[0].updatedAt).toBe(update);
      expect(next.tasks).toBe(tasks);
    }
    const normalized = normalizeData({ ...current, tasks: [], projects: current.projects.map(item => ({ ...item, links: ["javascript:alert(1)"] })) });
    expect(normalized.projects[0].links).toBeUndefined();
    expect(normalized.projects[0].nextTaskId).toBeUndefined();
  });
});
