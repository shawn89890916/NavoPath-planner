import { describe, expect, it, vi } from "vitest";
import {
  buildAdaptiveAiWelcome,
  buildAiMentions,
  buildModelMenuItems,
  buildSafetyMenuItems,
  filterAiMentions,
  formatMentionContextBlock,
  summarizeUserHabits,
} from "./aiAdaptiveSuggestions";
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

  it("stops prompting for class-timetable when plugin is enabled and courses are imported in events", () => {
    const data = makeData({
      events: [
        { id: "c1", title: "AP计算机原理", date: "2026-12-15", startDate: "2026-12-15", endDate: "2026-12-15", startTime: "15:10", endTime: "15:50", category: "personal", details: "", fixedCourse: true, imported: true, createdAt: "1" },
      ],
      tasks: [
        { id: "t1", title: "一般杂务", dueDate: "2026-12-30", category: "personal", priority: "low", notes: "", goalId: "", completed: false, estimatedHours: 0.5, createdAt: "1", updatedAt: "1" },
        { id: "t2", title: "TARA考试", dueDate: "2026-12-16", category: "exam", priority: "high", notes: "笔试复习", goalId: "", completed: false, estimatedHours: 2, createdAt: "1", updatedAt: "2" },
      ],
    });
    const installedPlugins = { "official:class-timetable": { enabled: true } };
    const summary = summarizeUserHabits(data, installedPlugins, "zh");
    expect(summary.persona).toBe("student");
    expect(summary.recommendedPluginId).toBeUndefined();

    const welcome = buildAdaptiveAiWelcome({ data, installedPlugins, enabled: true, lang: "zh", today: "2026-12-15" });
    expect(welcome.suggestions.some((item) => item.kind === "plugin-guide")).toBe(false);
    expect(welcome.suggestions.some((item) => /导入|启用/.test(item.label))).toBe(false);
    expect(welcome.suggestions[0]?.label).toContain("1 节课程");
    expect(welcome.suggestions[1]?.label).toContain("TARA考试");
  });

  it("builds right-click menu items for safety level and model selection", () => {
    const onSafety = vi.fn();
    const safetyItems = buildSafetyMenuItems("full", "zh", onSafety);
    expect(safetyItems[0]?.type).toBe("header");
    expect(safetyItems[1]?.checked).toBe(true);
    safetyItems[2]?.action?.();
    expect(onSafety).toHaveBeenCalledWith("approve");

    const onModel = vi.fn();
    const modelItems = buildModelMenuItems(["deepseek-v4.1-flash", "deepseek-v4-pro"], "deepseek-v4-pro", "en", onModel);
    expect(modelItems[0]?.type).toBe("header");
    expect(modelItems[2]?.checked).toBe(true);
    modelItems[1]?.action?.();
    expect(onModel).toHaveBeenCalledWith("deepseek-v4.1-flash");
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

it("uses readable names without changing the selected model ID", () => {
  const select = vi.fn();
  const items = buildModelMenuItems(["gpt-6.3-astra", "gpt-6.2-sol-work", "gpt-6-luna"], "gpt-6-luna", "zh", select);
  expect(items[1].label).toBe("GPT-6.3 Astra");
  expect(items[2].label).toBe("GPT-6 Luna");
  expect(items.at(-1)?.submenu?.[0].label).toBe("GPT-6.2 Sol Work");
  items[1].action?.();
  expect(select).toHaveBeenCalledWith("gpt-6.3-astra");
});

it("keeps mention limits, recent notes and localized plugin availability", () => {
  const items = Array.from({ length: 42 }, (_, i) => ({ id: String(i), title: String(i), content: "  " }));
  const mentions = buildAiMentions(items, items, items, items, [{ id: "reading", title: "Reading", enabled: true }], "zh");
  expect(mentions).toHaveLength(40 + 24 + 20 + 12 + 1);
  expect(mentions[84]).toEqual({ kind: "note", id: "41", title: "笔记" });
  expect(mentions.at(-1)).toMatchObject({ kind: "plugin", detail: "已启用" });
});
