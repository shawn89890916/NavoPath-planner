import { describe, expect, it } from "vitest";
import type { Project } from "../types";
import { archivedProjectIds, isArchivedProjectTask } from "./projectVisibility";

const project: Project = { id: "p", title: "Project", category: "project", notes: "", completed: false, createdAt: "now", updatedAt: "now" };
describe("archived project visibility", () => {
  it("hides only tasks of an archived project and restores them without changing links", () => {
    const tasks = [{ projectId: "p" }, { projectId: "missing" }, {}];
    const archived = archivedProjectIds([{ ...project, archivedAt: "now" }]);
    expect(tasks.map(task => isArchivedProjectTask(task, archived))).toEqual([true, false, false]);
    const restored = archivedProjectIds([project]);
    expect(tasks.map(task => isArchivedProjectTask(task, restored))).toEqual([false, false, false]);
    expect(tasks[0].projectId).toBe("p");
  });
});
