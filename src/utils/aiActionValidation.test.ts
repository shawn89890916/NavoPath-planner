import { describe, expect, it } from "vitest";
import type { AiAction } from "../aiAssistantApi";
import { isValidAiAction } from "./aiActionValidation";

const valid = (action: Record<string, unknown>) => isValidAiAction(action as AiAction);

describe("AI action validation", () => {
  it("accepts complete schedule imports and rejects invalid dates and times", () => {
    const action = { type: "import_schedule_item", kind: "task", title: "Read", date: "2026-12-20", startTime: "09:15", durationMinutes: 30 };
    expect(valid(action)).toBe(true);
    expect(valid({ ...action, date: "invalid" })).toBe(false);
    expect(valid({ ...action, startTime: "09:07" })).toBe(false);
    expect(valid({ ...action, title: " " })).toBe(false);
  });
  it("rejects invalid task durations and preserves unrelated actions", () => {
    expect(valid({ type: "create_task", durationMinutes: 17 })).toBe(false);
    expect(valid({ type: "schedule_task", start: "24:00" })).toBe(false);
    expect(valid({ type: "create_task" })).toBe(true);
    expect(valid({ type: "other" })).toBe(true);
  });
});
