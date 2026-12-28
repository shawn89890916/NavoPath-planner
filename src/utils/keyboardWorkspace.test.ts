import { describe, expect, it } from "vitest";
import { cyclePlannedIntent, cyclePriority } from "./keyboardWorkspace";

describe("keyboardWorkspace helpers", () => {
  it("cycles task priorities in order: none -> low -> medium -> high -> none", () => {
    expect(cyclePriority(undefined)).toBe("low");
    expect(cyclePriority(null)).toBe("low");
    expect(cyclePriority("low")).toBe("medium");
    expect(cyclePriority("medium")).toBe("high");
    expect(cyclePriority("high")).toBeNull();
  });

  it("cycles planned date intents in order: today -> tomorrow -> later -> today", () => {
    expect(cyclePlannedIntent("today")).toBe("tomorrow");
    expect(cyclePlannedIntent("tomorrow")).toBe("later");
    expect(cyclePlannedIntent("later")).toBe("today");
  });
});
