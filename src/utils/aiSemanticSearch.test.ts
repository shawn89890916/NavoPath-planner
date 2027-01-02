import { describe, expect, it } from "vitest";
import { buildSemanticSearchCandidates, mergeHybridSearchResults } from "./aiSemanticSearch";
import type { CommandSearchResult } from "./commandSearch";

function makeItem(id: string, kind: CommandSearchResult["kind"], title: string, extra: Partial<CommandSearchResult> = {}): CommandSearchResult {
  return { id, kind, title, subtitle: "", text: title.toLowerCase(), ...extra };
}

describe("aiSemanticSearch", () => {
  it("prioritizes active tasks and respects candidate cap", () => {
    const index: CommandSearchResult[] = [
      makeItem("setting:1", "setting", "Theme"),
      makeItem("task:done", "task", "Done task", { completed: true }),
      makeItem("action:1", "action", "New task"),
      makeItem("task:open", "task", "Active task", { completed: false }),
      makeItem("project:1", "project", "Exam Prep"),
    ];
    const candidates = buildSemanticSearchCandidates(index, 3);
    expect(candidates.map((item) => item.id)).toEqual(["task:open", "project:1", "task:done"]);
  });

  it("promotes high-confidence AI matches above instant results and deduplicates", () => {
    const taskA = makeItem("task:a", "task", "ESAT mock paper", { matchTier: "fuzzy" });
    const taskB = makeItem("task:b", "task", "Physics revision");
    const taskC = makeItem("task:c", "task", "Formula sheet");
    const taskD = makeItem("task:d", "task", "Past paper review");
    const indexById = new Map([taskA, taskB, taskC, taskD].map((item) => [item.id, item]));

    const groups = mergeHybridSearchResults(
      [taskA],
      [
        { id: "task:b", score: 0.93, promote: true, reason: "语义直接匹配" },
        { id: "task:a", score: 0.91, promote: true, reason: "模拟卷" },
        { id: "task:c", score: 0.88, promote: true, reason: "超过上限" },
        { id: "task:d", score: 0.65, promote: false, reason: "相关" },
      ],
      indexById,
    );

    expect(groups.promoted.map((item) => item.id)).toEqual(["task:b", "task:a"]);
    expect(groups.instant).toHaveLength(0);
    expect(groups.aiFuzzy.map((item) => item.id)).toEqual(["task:c", "task:d"]);
  });

  it("does not duplicate an already-#1 exact instant match into promoted", () => {
    const exact = makeItem("task:1", "task", "Read ESAT notes", { matchTier: "exact" });
    const related = makeItem("task:2", "task", "Physics notes");
    const indexById = new Map([exact, related].map((item) => [item.id, item]));

    const groups = mergeHybridSearchResults(
      [exact],
      [
        { id: "task:1", score: 0.98, promote: true, reason: "完全匹配" },
        { id: "task:2", score: 0.68, promote: false, reason: "同类笔记" },
      ],
      indexById,
    );

    expect(groups.promoted).toHaveLength(0);
    expect(groups.instant.map((item) => item.id)).toEqual(["task:1"]);
    expect(groups.instant[0].aiReason).toBe("完全匹配");
    expect(groups.aiFuzzy.map((item) => item.id)).toEqual(["task:2"]);
  });

  it("caps aiFuzzy results to 6 items", () => {
    const items = Array.from({ length: 8 }, (_, idx) => makeItem(`task:${idx}`, "task", `Task ${idx}`));
    const indexById = new Map(items.map((item) => [item.id, item]));
    const matches = items.map((item, idx) => ({ id: item.id, score: 0.8 - idx * 0.03, promote: false, reason: "related" }));

    const groups = mergeHybridSearchResults([], matches, indexById);
    expect(groups.aiFuzzy).toHaveLength(6);
  });
});
