import { createDemoData, DEMO_DATE } from "./productDemoData";
import type { Language } from "./types";

const movedToCandidates = new Set(["content", "notebook", "check"]);
export function createBetaShowcaseData(lang: Language) {
  const base = createDemoData(lang, "execute", 2);
  return {
    ...base,
    tasks: base.tasks.map(task => movedToCandidates.has(task.id) ? {
      ...task,
      plannedForDate: DEMO_DATE,
      executionLane: "candidate" as const,
      executionStatus: undefined,
      scheduledDate: undefined,
      scheduledStart: undefined,
      scheduledEnd: undefined,
      timelineRecords: [],
    } : task),
  };
}
