import { describe, expect, it } from "vitest";
import { normalizeTaskRecurrence } from "./browserFallback";

describe("imported task recurrence", () => {
  it("uses the imported date and time when recurrence fields are missing", () => {
    expect(normalizeTaskRecurrence({ frequency: "weekly", count: "3" }, {
      date: "2026-12-20", startTime: "09:15", durationMinutes: 30,
    })).toEqual({
      mode: "scheduled", frequency: "weekly", startDate: "2026-12-20",
      startTime: "09:15", durationMinutes: 30, endDate: undefined, count: 3,
    });
  });

  it("preserves explicit recurrence fields and rejects unsupported frequencies", () => {
    const imported = { date: "2026-12-20", startTime: "09:15", durationMinutes: 30 };
    expect(normalizeTaskRecurrence({ frequency: "daily", startDate: "2026-12-22",
      startTime: "10:00", durationMinutes: 22, endDate: "2026-12-21" }, imported)).toMatchObject({
      mode: "scheduled", startDate: "2026-12-22", startTime: "10:00", durationMinutes: 15, endDate: "2026-12-21",
    });
    expect(normalizeTaskRecurrence({ frequency: "none" }, imported)).toBeUndefined();
    expect(normalizeTaskRecurrence({ frequency: "daily" }, { date: imported.date })).toMatchObject({ mode: "flexible", startTime: undefined });
  });
});
