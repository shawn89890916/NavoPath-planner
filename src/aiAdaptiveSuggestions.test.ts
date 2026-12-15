import { describe, expect, it } from "vitest";
import { buildAdaptiveAiWelcome, filterAiMentions, formatMentionContextBlock, summarizeUserHabits } from "./aiAdaptiveSuggestions";
import type { PlannerData } from "./types";

function makeData(patch: Partial<PlannerData> = {}): PlannerData {
  return {
    version: 1,
    importedSeedVersion: "test",
    generatedAt: "2026-12-15T00:00:00Z",
    goals: [],
    projects: [],
    tasks: [],
    longTasks: [],
    events: [],
    notes: [],
    drafts: [],
    chat: [],
    aiMemories: [],
    ...patch,
  };
}

describe("aiAdaptiveSuggestions", () => {
  it("detects student cues and recommends class-timetable plugin when disabled", () => {
    const data = makeData({
      tasks: [
        { id: "t1", title: "高数期中复习", dueDate: "2026-12-16", category: "exam", priority: "high", notes: "整理课程作业", goalId: "", completed: false, estimatedHours: 1, createdAt: "1", updatedAt: "1" },
      ],
    });
    const summary = summarizeUserHabits(data, {}, "zh");
    expect(summary.persona).toBe("student");
    expect(summary.recommendedPluginId).toBe("class-timetable");

    const welcome = buildAdaptiveAiWelcome({ data, installedPlugins: {}, enabled: true, lang: "zh" });
    expect(welcome.heading).toContain("学习");
    expect(welcome.suggestions[0]?.pluginId).toBe("class-timetable");
    expect(welcome.suggestions[0]?.kind).toBe("plugin-guide");
  });

  it("falls back to neutral suggestions when adaptive personalization is turned off", () => {
    const data = makeData({
      tasks: [
        { id: "t1", title: "高数期末考试复习", dueDate: "2026-12-16", category: "exam", priority: "high", notes: "", goalId: "", completed: false, estimatedHours: 1, createdAt: "1", updatedAt: "1" },
      ],
    });
    const welcome = buildAdaptiveAiWelcome({ data, installedPlugins: {}, enabled: false, lang: "zh" });
    expect(welcome.summary).toBeUndefined();
    expect(welcome.suggestions.some((item) => item.kind === "plugin-guide")).toBe(false);
  });

  it("filters @ mentions and formats referenced entity blocks", () => {
    const items = [
      { kind: "task" as const, id: "t1", title: "Physics problem set" },
      { kind: "habit" as const, id: "h1", title: "Morning run" },
    ];
    expect(filterAiMentions(items, "phys")).toHaveLength(1);
    const block = formatMentionContextBlock(items, "en");
    expect(block).toContain("[task] Physics problem set (id: t1)");
    expect(block).toContain("[habit] Morning run (id: h1)");
  });
});
