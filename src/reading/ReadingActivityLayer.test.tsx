import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReadingActivityLayer from "./ReadingActivityLayer";
import type { TimeEntry } from "../types";

const baseEntry: TimeEntry = {
  id: "read",
  taskId: "task",
  startAt: "2026-11-29T08:02:00",
  endAt: "2026-11-29T08:05:00",
  durationMinutes: 3,
  source: "external",
  external: { provider: "weread", streamId: "stream", fromSeconds: 10, toSeconds: 190, estimated: true },
  createdAt: "2026-11-29T08:02:00",
  updatedAt: "2026-11-29T08:05:00",
};

describe("ReadingActivityLayer", () => {
  it("renders WeRead activity as canonical 15-minute TaskBlocks with calibrated engagement", () => {
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[baseEntry]}
        tasks={[{ id: "task", title: "Read a book" } as never]}
        library={null}
        visibleDates={["2026-11-29"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={(_date, time) => (time === "08:00" ? 42 : -1)}
      />,
    );
    expect(html).toContain("df-time-block");
    expect(html).toContain("df-reading-activity-block");
    expect(html).toContain('data-task-variant="scheduled"');
    expect(html).toContain('data-engagement="20"');
    expect(html).toContain("WeRead · Read a book · 3 min (15m slot · 20% engagement)");
    expect(html).toContain("top:42px");
    expect(html).toContain("height:30px");
  });

  it("merges nearby sessions for the same book with additive arithmetic duration", () => {
    const s1: TimeEntry = {
      ...baseEntry,
      id: "r1",
      startAt: "2026-11-29T06:50:00",
      endAt: "2026-11-29T06:54:00",
      durationMinutes: 4,
    };
    const s2: TimeEntry = {
      ...baseEntry,
      id: "r2",
      startAt: "2026-11-29T07:10:00",
      endAt: "2026-11-29T07:13:00",
      durationMinutes: 3,
    };
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[s1, s2]}
        tasks={[{ id: "task", title: "How to Speak Clearly" } as never]}
        library={null}
        visibleDates={["2026-11-29"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={(_date, time) => (time === "06:45" ? 120 : 999)}
      />,
    );
    expect((html.match(/df-reading-activity-block/g) || []).length).toBe(1);
    expect(html).toContain("top:120px");
    expect(html).toContain("height:30px");
    expect(html).toContain('data-engagement="47"');
    expect(html).toContain("How to Speak Clearly · WeRead · 7m");
  });

  it("prevents overlap between adjacent reading sessions across different books", () => {
    const first: TimeEntry = {
      ...baseEntry,
      id: "b1",
      taskId: "t1",
      startAt: "2026-11-29T08:02:00",
      endAt: "2026-11-29T08:06:00",
      durationMinutes: 4,
    };
    const second: TimeEntry = {
      ...baseEntry,
      id: "b2",
      taskId: "t2",
      startAt: "2026-11-29T08:09:00",
      endAt: "2026-11-29T08:14:00",
      durationMinutes: 5,
    };
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[first, second]}
        tasks={[{ id: "t1", title: "Book One" } as never, { id: "t2", title: "Book Two" } as never]}
        library={null}
        visibleDates={["2026-11-29"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={(_date, time) => (time === "08:00" ? 100 : time === "08:15" ? 130 : -1)}
      />,
    );
    expect((html.match(/df-reading-activity-block/g) || []).length).toBe(2);
    expect(html).toContain("top:100px");
    expect(html).toContain("top:130px");
  });

  it("positions estimated reading records in the correct multi-day column", () => {
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[baseEntry]}
        tasks={[]}
        library={null}
        visibleDates={["2026-11-29"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={() => 42}
        columnForDate={() => 1}
        columnWidth={200}
        columnGutter={4}
      />,
    );
    expect(html).toContain("left:204px");
    expect(html).toContain("width:192px");
    expect(html).toContain("top:42px");
  });

  it("splits overnight sessions across the corresponding day columns", () => {
    const overnight: TimeEntry = { ...baseEntry, startAt: "2026-11-29T23:59:00", endAt: "2026-11-30T00:01:00", durationMinutes: 2 };
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[overnight]}
        tasks={[]}
        library={null}
        visibleDates={["2026-11-29", "2026-11-30"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={(date) => (date.endsWith("29") ? 100 : 20)}
        columnForDate={(date) => (date.endsWith("29") ? 0 : 1)}
        columnWidth={200}
        columnGutter={4}
      />,
    );
    expect((html.match(/df-reading-activity-block/g) || []).length).toBe(2);
    expect(html).toContain("left:4px");
    expect(html).toContain("left:204px");
    expect(html).toContain("top:100px");
    expect(html).toContain("top:20px");
  });

  it("does not render manual entries or records outside the visible range", () => {
    const html = renderToStaticMarkup(
      <ReadingActivityLayer
        entries={[
          { ...baseEntry, source: "manual" },
          { ...baseEntry, id: "old", startAt: "2026-11-28T08:00:00", endAt: "2026-11-28T08:03:00" },
        ]}
        tasks={[]}
        library={null}
        visibleDates={["2026-11-29"]}
        pixelsPerMinute={2}
        lang="en"
        topFor={() => 42}
      />,
    );
    expect(html).toBe("");
  });
});
