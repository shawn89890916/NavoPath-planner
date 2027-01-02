import { describe, expect, it } from "vitest";
import type { TimeBucket } from "./timeSeries";
import {
  buildContributionMatrix,
  buildHourHeatmapSummary,
  computeHeatThresholds,
  heatmapLevel,
} from "./heatmapModel";

function makeDay(date: string, completed = 0, scheduled = completed): TimeBucket {
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(`${date}T23:59:59`);
  return {
    date,
    start,
    end,
    scheduled,
    completed,
    tracked: 0,
    trackedSessions: 0,
    hasRecords: completed > 0 || scheduled > 0,
  };
}

function dateRange(startIso: string, count: number, completedFn: (i: number, iso: string) => number = () => 0): TimeBucket[] {
  const out: TimeBucket[] = [];
  const d = new Date(`${startIso}T12:00:00`);
  for (let i = 0; i < count; i++) {
    const iso = [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
    out.push(makeDay(iso, completedFn(i, iso)));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

describe("heatmapModel", () => {
  it("computes quartile thresholds when values are distinct and falls back otherwise", () => {
    expect(computeHeatThresholds([])).toEqual([0, 0, 0, 0]);
    expect(computeHeatThresholds([0, 0, -5, Number.NaN])).toEqual([0, 0, 0, 0]);

    // Fewer than 4 positive values -> linear quarters of max
    expect(computeHeatThresholds([10, 40, 100])).toEqual([25, 50, 75, 100]);

    // 4+ distinct positive values -> quartiles
    const q = computeHeatThresholds([10, 20, 30, 40, 50, 60, 70, 80]);
    expect(q).toEqual([20, 40, 60, 80]);
    expect(heatmapLevel(0, q)).toBe(0);
    expect(heatmapLevel(10, q)).toBe(1);
    expect(heatmapLevel(20, q)).toBe(1);
    expect(heatmapLevel(25, q)).toBe(2);
    expect(heatmapLevel(50, q)).toBe(3);
    expect(heatmapLevel(70, q)).toBe(4);
    expect(heatmapLevel(80, q)).toBe(4);

    // Tied positive values -> linear fallback so equal values land on level 4
    const tied = computeHeatThresholds([60, 60, 60, 60]);
    expect(tied).toEqual([15, 30, 45, 60]);
    expect(heatmapLevel(0, tied)).toBe(0);
    expect(heatmapLevel(60, tied)).toBe(4);
  });

  it("handles empty rows", () => {
    expect(buildContributionMatrix([], 1)).toEqual({
      weeks: [],
      monthLabels: [],
      density: "cozy",
      thresholds: [0, 0, 0, 0],
      activeDays: 0,
      totalDays: 0,
      longestStreak: 0,
      peakDay: null,
    });
  });

  it("aligns weeks correctly for Monday and Sunday week starts", () => {
    // 2026-12-02 is Wednesday (getDay() === 3)
    const rows = dateRange("2026-12-02", 10);

    const mon = buildContributionMatrix(rows, 1);
    expect(mon.weeks).toHaveLength(2);
    expect(mon.weeks[0][0]).toBeNull();
    expect(mon.weeks[0][1]).toBeNull();
    expect(mon.weeks[0][2]?.date).toBe("2026-12-02");
    expect(mon.weeks[0][6]?.date).toBe("2026-12-06");
    expect(mon.weeks[1][0]?.date).toBe("2026-12-07");
    expect(mon.weeks[1][4]?.date).toBe("2026-12-11");
    expect(mon.weeks[1][5]).toBeNull();
    expect(mon.weeks[1][6]).toBeNull();

    const sun = buildContributionMatrix(rows, 0);
    expect(sun.weeks).toHaveLength(2);
    expect(sun.weeks[0][0]).toBeNull();
    expect(sun.weeks[0][1]).toBeNull();
    expect(sun.weeks[0][2]).toBeNull();
    expect(sun.weeks[0][3]?.date).toBe("2026-12-02");
    expect(sun.weeks[0][6]?.date).toBe("2026-12-05");
    expect(sun.weeks[1][0]?.date).toBe("2026-12-06");
    expect(sun.weeks[1][5]?.date).toBe("2026-12-11");
    expect(sun.weeks[1][6]).toBeNull();
  });

  it("places month labels with a minimum 3-column gap and skips crowded col 0", () => {
    // Start 2026-11-26 (Thursday), so Dec 1 is in col 1 (< 3 columns away from col 0)
    const crowded = dateRange("2026-11-26", 100);
    const matrix = buildContributionMatrix(crowded, 1);
    expect(matrix.monthLabels[0].month).toBe(12);
    expect(matrix.monthLabels[0].col).toBe(1);
    for (let i = 1; i < matrix.monthLabels.length; i++) {
      expect(matrix.monthLabels[i].col - matrix.monthLabels[i - 1].col).toBeGreaterThanOrEqual(3);
    }

    // Start 2026-11-05, so Dec 1 is >= 3 columns away -> col 0 label is included
    const roomy = dateRange("2026-11-05", 70);
    const roomyMatrix = buildContributionMatrix(roomy, 1);
    expect(roomyMatrix.monthLabels[0]).toEqual({ col: 0, month: 11, year: 2026 });
    for (let i = 1; i < roomyMatrix.monthLabels.length; i++) {
      expect(roomyMatrix.monthLabels[i].col - roomyMatrix.monthLabels[i - 1].col).toBeGreaterThanOrEqual(3);
    }
  });

  it("computes active days, longest streak, peak day, and density", () => {
    const pattern = [0, 30, 45, 0, 15, 90, 60, 20, 0, 10];
    const rows = dateRange("2026-10-05", pattern.length, (i) => pattern[i]);
    const cozy = buildContributionMatrix(rows, 1);
    expect(cozy.density).toBe("cozy");
    expect(cozy.activeDays).toBe(7);
    expect(cozy.totalDays).toBe(10);
    expect(cozy.longestStreak).toBe(4);
    expect(cozy.peakDay?.date).toBe("2026-10-10");
    expect(cozy.peakDay?.completed).toBe(90);

    expect(buildContributionMatrix(dateRange("2026-09-01", 60), 1).density).toBe("medium");
    expect(buildContributionMatrix(dateRange("2026-01-01", 200), 1).density).toBe("compact");
  });

  it("summarizes weekday x hour heatmap peak and thresholds", () => {
    const empty = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    expect(buildHourHeatmapSummary(empty)).toEqual({
      thresholds: [0, 0, 0, 0],
      peak: null,
    });

    const hours = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    hours[0][9] = 30;
    hours[2][14] = 90;
    hours[4][19] = 45;
    hours[6][10] = 15;
    const summary = buildHourHeatmapSummary(hours);
    expect(summary.peak).toEqual({ dayIndex: 2, hour: 14, minutes: 90 });
    expect(heatmapLevel(90, summary.thresholds)).toBe(4);
    expect(heatmapLevel(0, summary.thresholds)).toBe(0);
  });
});
