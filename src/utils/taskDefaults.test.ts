import { describe, expect, it } from "vitest";
import { DEFAULT_TASK_PRIORITY, normalizeTaskPriority } from "./taskDefaults";

describe("task priority defaults", () => {
  it("keeps the default priority unset", () => {
    expect(DEFAULT_TASK_PRIORITY).toBeNull();
  });

  it("preserves an explicitly selected supported priority", () => {
    expect(normalizeTaskPriority("high")).toBe("high");
    expect(normalizeTaskPriority("medium")).toBe("medium");
    expect(normalizeTaskPriority("low")).toBe("low");
  });

  it("keeps missing or unsupported priorities unset", () => {
    expect(normalizeTaskPriority(undefined)).toBeNull();
    expect(normalizeTaskPriority(null)).toBeNull();
    expect(normalizeTaskPriority("urgent")).toBeNull();
  });
});
