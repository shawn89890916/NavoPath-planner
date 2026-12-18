import { describe, expect, it } from "vitest";
import {
  DAILY_CONTINUOUS_DAY_COUNT,
  buildDailyContinuousDates,
  dailyContinuousBlockTop,
  dailyContinuousTargetFromContentY,
  getContinuousTimelineDateForOffset,
} from "./continuousTimeline";

describe("continuous daily timeline", () => {
  it("builds a centered vertical date range without requiring boundary switches", () => {
    expect(buildDailyContinuousDates("2026-07-01", true)).toEqual([
      "2026-06-28",
      "2026-06-29",
      "2026-06-30",
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
    ]);
    expect(buildDailyContinuousDates("2026-07-01", false)).toEqual(["2026-07-01"]);
  });

  it("maps vertical content past 24:00 to the next date instead of snapping selected date", () => {
    expect(dailyContinuousTargetFromContentY({
      contentY: 23 * 80,
      anchorDate: "2026-07-01",
      dayStartHour: 0,
      dayCount: DAILY_CONTINUOUS_DAY_COUNT,
    })).toMatchObject({ date: "2026-07-01", startTime: "23:00" });

    expect(dailyContinuousTargetFromContentY({
      contentY: 24 * 80,
      anchorDate: "2026-07-01",
      dayStartHour: 0,
      dayCount: DAILY_CONTINUOUS_DAY_COUNT,
    })).toMatchObject({ date: "2026-07-02", startTime: "00:00" });

    expect(dailyContinuousTargetFromContentY({
      contentY: 25 * 80,
      anchorDate: "2026-07-01",
      dayStartHour: 0,
      dayCount: DAILY_CONTINUOUS_DAY_COUNT,
    })).toMatchObject({ date: "2026-07-02", startTime: "01:00" });
  });

  it("offsets blocks into the next day in the same vertical flow", () => {
    expect(dailyContinuousBlockTop("2026-07-02", "01:00", "2026-07-01", 0)).toBe(25 * 80);
  });

  it("maps scroll offsets to the visible date window for daily, 3-day, and week views", () => {
    expect(getContinuousTimelineDateForOffset("2026-07-01", 0, 1)).toBe("2026-07-01");
    expect(getContinuousTimelineDateForOffset("2026-07-01", -1, 1)).toBe("2026-06-30");
    expect(getContinuousTimelineDateForOffset("2026-07-01", 1, 3)).toBe("2026-07-04");
    expect(getContinuousTimelineDateForOffset("2026-07-01", -1, 7)).toBe("2026-06-24");
  });
});

describe("non-midnight origins in the continuous daily canvas", () => {
  const anchorDate = "2026-12-18";
  function target(contentY: number, dayStartHour: number, hourHeight: number, dayCount = 2) {
    return dailyContinuousTargetFromContentY({ contentY, anchorDate, dayStartHour, dayCount, hourHeight });
  }

  it.each([
    [6, 80, 320, "2026-12-18", "10:00"],
    [6, 80, 1420, "2026-12-18", "23:45"],
    [6, 80, 1440, "2026-12-19", "00:00"],
    [6, 80, 1460, "2026-12-19", "00:15"],
    [6, 80, 1840, "2026-12-19", "05:00"],
    [6, 80, 1900, "2026-12-19", "05:45"],
    [6, 80, 1920, "2026-12-19", "06:00"],
    [6, 120, 2160, "2026-12-19", "00:00"],
    [9, 80, 1180, "2026-12-18", "23:45"],
    [9, 80, 1200, "2026-12-19", "00:00"],
    [9, 80, 1220, "2026-12-19", "00:15"],
    [9, 80, 1920, "2026-12-19", "09:00"],
  ] as const)("origin %i, %i px/h: Y=%i → %s %s (both directions)", (start, scale, y, date, time) => {
    expect(target(y, start, scale)).toMatchObject({ date, startTime: time });
    expect(dailyContinuousBlockTop(date, time, anchorDate, start, scale)).toBeCloseTo(y, 7);
  });

  it.each([0, 6, 9])("all slots at origin %i agree at both zooms, using an independent civil-date oracle", start => {
    for (let step = 0; step < 2 * 96; step++) {
      const instant = new Date(Date.UTC(2026, 11, 18, start, 15 * step)).toISOString();
      const date = instant.slice(0, 10), time = instant.slice(11, 16);
      for (const scale of [80, 120]) {
        const y = step * scale / 4;
        expect(dailyContinuousBlockTop(date, time, anchorDate, start, scale)).toBe(y);
        expect(target(y, start, scale)).toMatchObject({ date, startTime: time });
      }
    }
  });

  it.each([6, 9])("origin %i: clamp to first / final slot, and recover on re-entry", start => {
    for (const scale of [80, 120]) {
      const canvasEnd = 48 * scale;
      for (const y of [-scale, -1, 0]) {
        expect(target(y, start, scale)).toMatchObject({ date: anchorDate, startTime: `0${start}:00` });
      }
      for (const y of [canvasEnd - scale / 4, canvasEnd, canvasEnd + scale]) {
        expect(target(y, start, scale)).toMatchObject({ date: "2026-12-20", startTime: `0${start - 1}:45` });
      }
      expect(target((24 - start) * scale + scale / 4, start, scale)).toMatchObject({
        date: "2026-12-19", startTime: "00:15",
      });
    }
  });
});
