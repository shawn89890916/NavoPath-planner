import type { TimeBucket } from "./timeSeries";

export type HeatLevel = 0 | 1 | 2 | 3 | 4;
export type HeatThresholds = [number, number, number, number];
export type HeatDensity = "cozy" | "medium" | "compact";
export type ContributionWeekColumn = Array<TimeBucket | null>;
export type MonthLabel = { col: number; month: number; year: number };
export type ContributionMatrix = {
  weeks: ContributionWeekColumn[];
  monthLabels: MonthLabel[];
  density: HeatDensity;
  thresholds: HeatThresholds;
  activeDays: number;
  totalDays: number;
  longestStreak: number;
  peakDay: TimeBucket | null;
};
export type HourHeatmapSummary = {
  thresholds: HeatThresholds;
  peak: { dayIndex: number; hour: number; minutes: number } | null;
};

export function computeHeatThresholds(values: readonly number[]): HeatThresholds {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (pos.length === 0) return [0, 0, 0, 0];
  const max = pos[pos.length - 1];
  if (pos.length >= 4 && max > pos[0]) {
    const q1 = pos[Math.floor((pos.length - 1) * 0.25)];
    const q2 = pos[Math.floor((pos.length - 1) * 0.5)];
    const q3 = pos[Math.floor((pos.length - 1) * 0.75)];
    if (q1 < q2 && q2 < q3 && q3 < max) return [q1, q2, q3, max];
  }
  return [max * 0.25, max * 0.5, max * 0.75, max];
}

export function heatmapLevel(value: number, thresholds: HeatThresholds): HeatLevel {
  if (!Number.isFinite(value) || value <= 0 || thresholds[3] <= 0) return 0;
  if (value <= thresholds[0]) return 1;
  if (value <= thresholds[1]) return 2;
  if (value <= thresholds[2]) return 3;
  return 4;
}

export function buildContributionMatrix(rows: readonly TimeBucket[], weekStart: 0 | 1): ContributionMatrix {
  if (rows.length === 0) {
    return {
      weeks: [],
      monthLabels: [],
      density: "cozy",
      thresholds: [0, 0, 0, 0],
      activeDays: 0,
      totalDays: 0,
      longestStreak: 0,
      peakDay: null,
    };
  }

  const startDow = (new Date(rows[0].date + "T12:00:00").getDay() - weekStart + 7) % 7;
  const padded: Array<TimeBucket | null> = Array.from({ length: startDow }, () => null);
  for (const row of rows) padded.push(row);
  while (padded.length % 7 !== 0) padded.push(null);

  const weeks: ContributionWeekColumn[] = [];
  for (let i = 0; i < padded.length; i += 7) {
    weeks.push(padded.slice(i, i + 7));
  }

  const starts: MonthLabel[] = [];
  for (let col = 0; col < weeks.length; col++) {
    const firstOfMonth = weeks[col].find((cell) => cell !== null && cell.date.endsWith("-01"));
    if (firstOfMonth) {
      const [year, month] = firstOfMonth.date.split("-").map(Number);
      starts.push({ col, month, year });
    }
  }

  const monthLabels: MonthLabel[] = [];
  const firstNonNull = weeks[0].find((cell) => cell !== null);
  if (firstNonNull && !starts.some((s) => s.col === 0)) {
    const nextCol = starts[0]?.col;
    if (nextCol === undefined || nextCol >= 3) {
      const [year, month] = firstNonNull.date.split("-").map(Number);
      monthLabels.push({ col: 0, month, year });
    }
  }
  for (const label of starts) {
    const prev = monthLabels[monthLabels.length - 1];
    if (!prev || label.col - prev.col >= 3) {
      monthLabels.push(label);
    }
  }

  const density: HeatDensity = weeks.length <= 6 ? "cozy" : weeks.length <= 16 ? "medium" : "compact";
  let activeDays = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let peakDay: TimeBucket | null = null;
  for (const row of rows) {
    if (row.completed > 0) {
      activeDays++;
      currentStreak++;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
      if (!peakDay || row.completed > peakDay.completed) peakDay = row;
    } else {
      currentStreak = 0;
    }
  }

  return {
    weeks,
    monthLabels,
    density,
    thresholds: computeHeatThresholds(rows.map((d) => d.completed)),
    activeDays,
    totalDays: rows.length,
    longestStreak,
    peakDay,
  };
}

export function buildHourHeatmapSummary(completedHours: readonly (readonly number[])[]): HourHeatmapSummary {
  const flat: number[] = [];
  let peak: HourHeatmapSummary["peak"] = null;
  for (let dayIndex = 0; dayIndex < completedHours.length; dayIndex++) {
    const row = completedHours[dayIndex];
    for (let hour = 0; hour < row.length; hour++) {
      const minutes = row[hour];
      flat.push(minutes);
      if (Number.isFinite(minutes) && minutes > 0 && (!peak || minutes > peak.minutes)) {
        peak = { dayIndex, hour, minutes };
      }
    }
  }
  return {
    thresholds: computeHeatThresholds(flat),
    peak,
  };
}
