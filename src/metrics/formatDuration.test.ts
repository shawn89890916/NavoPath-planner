import { describe, expect, it } from "vitest";
import { exactMinutesTitle, formatMetricDelta, formatMetricMinutes } from "./formatDuration";

describe("metrics duration formatting", () => {
  it("formats sub-hour, hour, and large minute durations clearly with exact titles", () => {
    expect(formatMetricMinutes(22, "zh")).toBe("22 分钟");
    expect(formatMetricMinutes(22, "en")).toBe("22 min");
    expect(formatMetricMinutes(120, "zh")).toBe("2 小时");
    expect(formatMetricMinutes(125, "en")).toBe("2h 5m");
    expect(formatMetricMinutes(34965, "zh")).toBe("582 小时 45 分");
    expect(exactMinutesTitle(34965, "zh")).toBe("34965 分钟");
    expect(exactMinutesTitle(34965, "en")).toBe("34965 min");
  });

  it("formats deltas including sub-minute changes and zero", () => {
    expect(formatMetricDelta(0.4, "en")).toBe("+<1 min");
    expect(formatMetricDelta(-0.4, "zh")).toBe("−<1 分钟");
    expect(formatMetricDelta(0, "en")).toBe("0 min");
    expect(formatMetricDelta(90, "en")).toBe("+1h 30m");
  });
});
