import { describe, expect, it } from "vitest";
import type { PlannerData, Settings } from "../types";
import { buildCommandSearchIndex, searchCommands } from "./commandSearch";

const data = {
  version: 1,
  importedSeedVersion: "",
  generatedAt: "now",
  goals: [],
  projects: [],
  tasks: [{ id: "task-1", title: "Read ESAT notes", dueDate: "2026-07-01", category: "exam", priority: null, notes: "", goalId: "", completed: false, timelineRecords: [{ id: "r1", taskId: "task-1", scheduledDate: "2026-07-01", scheduledStart: "09:00", scheduledEndDate: "2026-07-01", scheduledEnd: "10:00", executionStatus: "scheduled", createdAt: "now" }], createdAt: "now", updatedAt: "now" }],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiMemories: [],
  habits: [{ id: "habit-1", title: "Stretch", defaultDurationMinutes: 15, createdAt: "now", updatedAt: "now" }],
  habitDailyStates: [{ id: "state-1", habitId: "habit-1", date: "2026-07-01", completed: false, timelineRecordId: "r1", createdAt: "now", updatedAt: "now" }],
} as PlannerData;

describe("command search", () => {
  it("keeps archived projects and their tasks searchable for recovery", () => {
    const archived = { id: "p", title: "Old work", category: "project" as const, notes: "", completed: false,
      archivedAt: "2026-07-01", createdAt: "now", updatedAt: "now" };
    const input = { ...data, projects: [archived], tasks: [{ ...data.tasks[0], projectId: "p" }] };
    const index = buildCommandSearchIndex(input, { language: "en" } as Settings);
    expect(searchCommands(index, "Old work")[0]).toMatchObject({ id: "project:p", subtitle: "Archived project" });
    expect(searchCommands(index, "ESAT")[0].subtitle).toContain("Archived project");
    const restored = buildCommandSearchIndex({ ...input, projects: [{ ...archived, archivedAt: undefined }] }, { language: "en" } as Settings);
    expect(searchCommands(restored, "ESAT")[0].subtitle).toContain("Old work");
    expect(searchCommands(restored, "ESAT")[0].subtitle).not.toContain("Archived project");
  });
  it("finds scheduled tasks and exposes focus target", () => {
    const result = searchCommands(buildCommandSearchIndex(data, {} as Settings), "esat")[0];
    expect(result.title).toBe("Read ESAT notes");
    expect(result.focusTarget).toEqual({ date: "2026-07-01", recordId: "r1", taskId: "task-1", time: "09:00" });
  });

  it("indexes habits and settings", () => {
    const titles = searchCommands(buildCommandSearchIndex(data, {} as Settings), "stretch").map((item) => item.title);
    expect(titles).toContain("Stretch");
    expect(searchCommands(buildCommandSearchIndex(data, {} as Settings), "shortcuts")[0].kind).toBe("setting");
  });

  it("finds the scheduling gap by its previous label and preserves the settings target", () => {
    const index = buildCommandSearchIndex(data, { language: "en" } as Settings);
    const result = searchCommands(index, "Task buffer")[0];
    expect(result).toMatchObject({ id: "setting:schedule-buffer", title: "Gap between scheduled tasks", settingsTarget: { category: "workflow", anchor: "schedule-buffer" } });
    expect(searchCommands(index, "Super Productivity")[0].settingsTarget).toEqual({ category: "integrations", anchor: "connection-super-productivity" });
  });

  it("makes accent colors searchable in both light and dark mode", () => {
    const lightSettings = { theme: "light", language: "en" } as Settings;
    const darkSettings = { theme: "dark", language: "en" } as Settings;
    const lightSettingsIndex = buildCommandSearchIndex(data, lightSettings).filter((item) => item.kind === "setting");
    const darkSettingsIndex = buildCommandSearchIndex(data, darkSettings).filter((item) => item.kind === "setting");

    expect(lightSettingsIndex.some((item) => item.id === "setting:accent-colors")).toBe(true);
    expect(darkSettingsIndex.some((item) => item.id === "setting:accent-colors")).toBe(true);
  });

  it("surfaces quick actions first on empty query and matches quick action keywords", () => {
    const index = buildCommandSearchIndex(data, { language: "zh" } as Settings);
    const emptyResults = searchCommands(index, "");
    expect(emptyResults.slice(0, 4).map((item) => item.kind)).toEqual(["action", "action", "action", "action"]);
    expect(searchCommands(index, "backup").some((item) => item.id === "action:backup")).toBe(true);
    expect(searchCommands(index, "新建").some((item) => item.id === "action:new-task")).toBe(true);
    expect(searchCommands(index, "新建").find((item) => item.id === "action:new-task")?.shortcut).toBe("N");
    expect(searchCommands(index, "回到现在").find((item) => item.id === "action:today")?.shortcut).toBe("T");
    expect(searchCommands(index, "shortcuts").find((item) => item.id === "setting:shortcuts")?.shortcut).toBe("?");
  });

  it("supports multi-token AND search, subtask matching, subsequence fuzzy, and 1-edit typo tolerance", () => {
    const richData = {
      ...data,
      projects: [{ id: "p-exam", title: "Admissions", category: "project" as const, notes: "", completed: false, color: "#4A7C59", createdAt: "now", updatedAt: "now" }],
      tasks: [{
        ...data.tasks[0],
        projectId: "p-exam",
        priority: "high" as const,
        estimatedHours: 1.5,
        subtasks: [{ id: "sub-1", title: "Practice kinematics worksheet", completed: false, done: false, order: 0, createdAt: "now" }],
      }],
    };
    const index = buildCommandSearchIndex(richData, { language: "en" } as Settings);

    // Rich metadata exposed for native TaskBlock rendering
    const exactHit = searchCommands(index, "Read ESAT notes")[0];
    expect(exactHit).toMatchObject({
      taskId: "task-1",
      projectId: "p-exam",
      projectColor: "#4A7C59",
      projectTitle: "Admissions",
      priority: "high",
      durationMinutes: 90,
      completed: false,
      matchTier: "exact",
    });

    // Multi-token AND match across title
    expect(searchCommands(index, "read notes")[0].id).toBe("task:task-1");
    expect(searchCommands(index, "read notes")[0].matchTier).toBe("fuzzy");

    // Subtask title match
    expect(searchCommands(index, "kinematics")[0].id).toBe("task:task-1");

    // Ordered subsequence fuzzy match
    expect(searchCommands(index, "rdesat").some((item) => item.id === "task:task-1")).toBe(true);

    // 1-edit transposition typo tolerance
    expect(searchCommands(index, "shrotcuts").some((item) => item.id === "setting:shortcuts")).toBe(true);
  });
});
