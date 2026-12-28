import { readFileSync } from "node:fs";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import TestRenderer, { act } from "react-test-renderer";
import { CourseBackgroundBlock, TimeBlock, themeVars } from "../WorkspacePresentation";
import { blockingCalendarEvents, computeCourseConflictLayout, expandCourseBackgrounds, hasCourseOverlap, isUneditedMigratedCourse, normalizeCourseOverlapOpacity } from "./courseBackground";
import { computeConflictLayout, computeConflictStyle, scheduledTaskIntervalsOnDate } from "./conflictLayout";
import { getVisibleDays } from "../timelineGeometry";
import { normalizeData } from "../browserFallback";
import { getFreeSlots } from "../autoSchedule";
import type { CalendarEvent, Settings, Task } from "../types";

const date = "2099-01-05";
const course: CalendarEvent = { id: "class", fixedCourse: true, title: "语言文学", date, startTime: "09:00", endTime: "10:00", category: "personal", details: "", createdAt: "" };
const task: Task = { id: "work", title: "写作练习", dueDate: date, scheduledDate: date, scheduledStart: "09:15", scheduledEnd: "09:45", category: "personal", priority: "medium", notes: "", goalId: "", completed: false, createdAt: "", updatedAt: "" };
const noop = () => {};
const background = expandCourseBackgrounds([course], [date])[0];

function courseMarkup(viewMode: "daily" | "3day" | "weekly", end = background.scheduledEnd) {
  return renderToStaticMarkup(<CourseBackgroundBlock background={{ ...background, scheduledEnd: end }} viewMode={viewMode} lang="zh" hourHeight={60} extraStyle={{ left: 8, width: 200, top: 60 }} />);
}
function taskMarkup(display: Task, courseOverlap = false) {
  return renderToStaticMarkup(<TimeBlock task={display} preview={null} projectName="" projects={[]} hovered
    onHover={noop} onSelect={noop} onEdit={noop} onToggleDone={noop} onProjectChange={noop}
    onProjectColorChange={noop} onCreateProject={noop} onDragStart={noop} onResizeStart={noop}
    lang="zh" viewMode="daily" hourHeight={60} courseOverlap={courseOverlap} extraStyle={{ left: 8, width: 200, top: 60 }} />);
}

describe("course backgrounds", () => {
  it("excludes all course variants from the foreground timeline fill override", () => {
    const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");
    expect(css).toContain('.df-timeline-panel .df-task-block[data-task-appearance]:not([data-task-variant="course"])');
  });

  it("uses the enabled Class Timetable plugin owner key for the rendered opacity", () => {
    const settingsFor = (key: string, opacity: number, enabled = true) => ({
      extensionConfigs: { [key]: { overlapTaskOpacity: opacity }, "class-timetable": { overlapTaskOpacity: 80 } },
      extensions: { installed: { [key]: { key, enabled, manifest: { id: "class-timetable" } } } },
    }) as unknown as Settings;
    const opacity = (settings: Settings) => themeVars(settings, "execute")["--class-timetable-overlap-opacity" as keyof ReturnType<typeof themeVars>];
    expect(opacity(settingsFor("official:class-timetable", 90))).toBe("90%");
    expect(opacity(settingsFor("imported:class-timetable", 85))).toBe("85%");
    expect(opacity(settingsFor("official:class-timetable", 80, false))).toBe("100%");
  });

  it("expands fixed course events into separate, non-Task timeline slices", () => {
    expect(background).toMatchObject({ kind: "course", sourceEventId: course.id, title: course.title, scheduledDate: date, scheduledStart: "09:00", scheduledEnd: "10:00" });
    expect("priority" in background).toBe(false);
    expect(expandCourseBackgrounds([{ ...course, fixedCourse: undefined }], [date])).toEqual([]);
  });

  it("preserves weekly recurrence and splits an overnight course into date slices", () => {
    const recurring = { ...course, recurrence: { mode: "scheduled" as const, frequency: "weekly" as const, startDate: date, startTime: "09:00", durationMinutes: 60 } };
    expect(expandCourseBackgrounds([recurring], [date, "2099-01-12"]).map(item => item.scheduledDate)).toEqual([date, "2099-01-12"]);
    const overnight = { ...course, startTime: "23:30", endTime: "01:00", endDate: "2099-01-06" };
    expect(expandCourseBackgrounds([overnight], [date, "2099-01-06"]).map(item => [item.scheduledDate, item.scheduledStart, item.scheduledEnd]))
      .toEqual([[date, "23:30", "00:00"], ["2099-01-06", "00:00", "01:00"]]);
  });

  it("marks only tasks with a real date-and-time intersection", () => {
    expect(hasCourseOverlap(task, [background])).toBe(true);
    expect(hasCourseOverlap({ ...task, scheduledStart: "10:00", scheduledEnd: "10:30" }, [background])).toBe(false);
    expect(hasCourseOverlap({ ...task, scheduledDate: "2099-01-06" }, [background])).toBe(false);
    expect(hasCourseOverlap({ ...task, fixedCourse: true }, [background])).toBe(false);
    expect(hasCourseOverlap(task, [{ ...background, scheduledStart: undefined, scheduledEnd: undefined }])).toBe(false);
  });

  it("detects overlap across both slices of an overnight course", () => {
    const overnight = expandCourseBackgrounds(
      [{ ...course, startTime: "23:30", endTime: "01:00", endDate: "2099-01-06" }],
      [date, "2099-01-06"],
    );
    expect(hasCourseOverlap({ ...task, scheduledDate: date, scheduledStart: "23:45", scheduledEnd: "00:15" }, overnight)).toBe(true);
    expect(hasCourseOverlap({ ...task, scheduledDate: "2099-01-06", scheduledStart: "00:30", scheduledEnd: "00:45" }, overnight)).toBe(true);
    expect(hasCourseOverlap({ ...task, scheduledDate: "2099-01-06", scheduledStart: "01:00", scheduledEnd: "01:15" }, overnight)).toBe(false);
  });

  it("marks only overlapping scheduled task blocks with the course-overlap attribute", () => {
    expect(taskMarkup(task, true)).toContain('data-course-overlap="true"');
    expect(taskMarkup(task, false)).not.toContain('data-course-overlap="true"');
  });

  it("normalizes the overlap opacity to 80–100% in five-point steps", () => {
    expect(normalizeCourseOverlapOpacity(undefined)).toBe(100);
    expect(normalizeCourseOverlapOpacity(92)).toBe(90);
    expect(normalizeCourseOverlapOpacity(80)).toBe(80);
    expect(normalizeCourseOverlapOpacity(100)).toBe(100);
    expect(normalizeCourseOverlapOpacity(10)).toBe(80);
    expect(normalizeCourseOverlapOpacity(110)).toBe(100);
  });

  it("keeps fixed courses out of blocking calendar occupancy and task conflict layout", () => {
    const meeting = { ...course, id: "meeting", fixedCourse: undefined, startTime: "10:00", endTime: "11:00" };
    const events = blockingCalendarEvents([course, meeting]);
    expect(events).toEqual([meeting]);
    const free = getFreeSlots({ dateRange: [date], scheduledEvents: events.map(event => ({ id: event.id, title: event.title, scheduledDate: date, scheduledStart: event.startTime, scheduledEnd: event.endTime })), settings: { dayStart: "09:00", dayEnd: "11:00", bufferMinutes: 0 } });
    expect(free).toEqual([expect.objectContaining({ date, startMinutes: 540, endMinutes: 600 })]);
    const layout = computeConflictLayout([task, { ...task, id: "second" }]);
    expect(layout.get(task.id)?.count).toBe(2);
    expect(scheduledTaskIntervalsOnDate([task], date)).toEqual([{ start: 555, end: 585 }]);
  });

  it("merges untouched legacy course tasks while retaining edited copies and actual tasks", () => {
    const event = { ...course, id: "course_literature", details: "source timetable" };
    const migrated = { ...task, id: "migrated_event_course_literature_primary", title: course.title, notes: event.details, timelineRecords: [{ id: "old", taskId: "old", scheduledDate: date, scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus: "scheduled" as const, createdAt: "" }] };
    expect(isUneditedMigratedCourse(migrated, [event])).toBe(true);
    expect(isUneditedMigratedCourse({ ...migrated, title: "个人任务" }, [event])).toBe(false);
    expect(isUneditedMigratedCourse({ ...migrated, completed: true }, [event])).toBe(false);
    expect(isUneditedMigratedCourse({ ...migrated, timelineRecords: [{ ...migrated.timelineRecords[0], scheduledStart: "09:15" }] }, [event])).toBe(false);
    expect(isUneditedMigratedCourse(task, [event])).toBe(false);
  });

  it("respects the host seven-day week", () => {
    expect(getVisibleDays("weekly", "2026-11-04")).toEqual(["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07"]);
  });

  it("preserves fixed courses as events across normalization instead of migrating them to tasks", () => {
    const data = { version: 2, importedSeedVersion: "test", generatedAt: "2026-11-02T00:00:00Z", aiMemories: [], tasks: [task], projects: [], events: [course], goals: [], longTasks: [], notes: [], drafts: [], chat: [] } as Parameters<typeof normalizeData>[0];
    const normalized = normalizeData(data);
    expect(normalized.events).toEqual([course]);
    expect(normalized.tasks.some(task => task.title === course.title)).toBe(false);
    expect(normalizeData(normalized).events).toEqual([course]);
  });

  it.each(["daily", "3day", "weekly"] as const)("renders %s courses accessibly without task controls", view => {
    const html = courseMarkup(view);
    expect(html).toContain('data-kind="course"');
    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-label="语言文学，09:00–10:00，课程"');
    expect(html).toContain("pointer-events:auto");
    expect(html).toContain("left:8px;width:200px;top:60px;height:60px");
    expect(html).toContain('<span class="df-course-background-title">语言文学</span>');
    expect(html).toContain("09:00–10:00");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("df-resize-dot");
    expect(html).not.toContain("df-task-block-check");
    expect(html).not.toContain("df-block-project");
    expect(taskMarkup(task)).toContain("df-task-block-check");
  });

  it("preserves the actual height of a fifteen-minute course", () => {
    expect(courseMarkup("weekly", "09:15")).toContain("height:15px");
  });

  it("lets left-clicks bubble to the timeline while keeping context menu and keyboard shortcuts", () => {
    const onCreateTask = vi.fn();
    const onOpenMenu = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <CourseBackgroundBlock
          background={background}
          viewMode="daily"
          lang="zh"
          hourHeight={60}
          onCreateTask={onCreateTask}
          onOpenMenu={onOpenMenu}
        />,
      );
    });
    const root = renderer.root.find((node) => node.type === "div" && String(node.props.className || "").includes("df-course-background"));
    expect(root.props.onClick).toBeUndefined();

    const makeEvent = (overrides: Record<string, unknown> = {}) => ({
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...overrides,
    });

    const contextEvent = makeEvent();
    root.props.onContextMenu(contextEvent);
    expect(contextEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(contextEvent.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(onOpenMenu).toHaveBeenCalledWith(contextEvent, background);
    expect(onCreateTask).not.toHaveBeenCalled();

    const enterEvent = makeEvent({ key: "Enter", shiftKey: false });
    root.props.onKeyDown(enterEvent);
    expect(enterEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(enterEvent.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onCreateTask).toHaveBeenCalledTimes(1);
    expect(onCreateTask).toHaveBeenCalledWith(background);

    const spaceEvent = makeEvent({ key: " ", shiftKey: false });
    root.props.onKeyDown(spaceEvent);
    expect(onCreateTask).toHaveBeenCalledTimes(2);

    const menuKeyEvent = makeEvent({ key: "ContextMenu", shiftKey: false });
    root.props.onKeyDown(menuKeyEvent);
    expect(onOpenMenu).toHaveBeenCalledTimes(2);

    const shiftF10Event = makeEvent({ key: "F10", shiftKey: true });
    root.props.onKeyDown(shiftF10Event);
    expect(onOpenMenu).toHaveBeenCalledTimes(3);

    act(() => renderer.unmount());
  });

  it("does not exclude course backgrounds from timeline click and drag-create guards", () => {
    const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
    const guardMatches = [...main.matchAll(/\.closest\("([^"]*df-time-block[^"]*)"\)/g)];
    expect(guardMatches.length).toBeGreaterThanOrEqual(4);
    for (const match of guardMatches) {
      expect(match[1]).not.toContain(".df-course-background");
    }
    expect(main).toContain("onCreateTask={createCourseSlotDraft}");
  });
});

describe("overlapping timetable backgrounds", () => {
  it("reuses task lane widths in timed views and preserves the vertical geometry", () => {
    const events = [course, { ...course, id: "second", startTime: "09:15", timetableColor: "#6255AA" }];
    const slices = expandCourseBackgrounds(events, [date]);
    const layout = computeCourseConflictLayout(slices);
    for (const mode of ["daily", "3day", "weekly"] as const) {
      const gap = mode === "weekly" ? 3 : 4;
      const [first, second] = slices.map(slice => computeConflictStyle(slice.id, layout, 200, 8, gap, mode)!);
      expect(first.width).toBe((200 - gap) / 2);
      expect(second.width).toBe(first.width);
      expect(second.left).toBe(first.left + first.width + gap);
      expect(second.left + second.width).toBe(208);
      const html = renderToStaticMarkup(<CourseBackgroundBlock background={slices[1]} viewMode={mode} lang="zh" dayStartHour={6} hourHeight={60} extraStyle={{ ...second, top: 195 }} />);
      expect(html).toContain("--df-course-color:#6255AA");
      expect(html).toContain("top:195px");
      expect(html).toContain("height:45px");
      expect(html).toContain("pointer-events:auto");
    }
  });

  it("packs three courses, skips hidden/all-day courses, and gives independent dates and later slots full width", () => {
    const next = "2099-01-06";
    const slices = expandCourseBackgrounds([
      { ...course, id: "first", startTime: "05:30", endTime: "06:30" },
      { ...course, id: "second", startTime: "05:45", endTime: "06:00" },
      { ...course, id: "third", startTime: "05:55", endTime: "06:10" },
      { ...course, id: "later", startTime: "06:30", endTime: "07:00" },
      { ...course, id: "next", date: next, startTime: "05:45", endTime: "06:00" },
      { ...course, id: "all", startTime: undefined, endTime: undefined },
      { ...course, id: "hidden", timetableHidden: true },
    ], [date, next]);
    const layout = computeCourseConflictLayout(slices);
    const bySource = (id: string) => slices.find(s => s.sourceEventId === id)!;
    expect(["first", "second", "third"].map(id => layout.get(bySource(id).id))).toEqual([
      { index: 0, count: 3 }, { index: 1, count: 3 }, { index: 2, count: 3 },
    ]);
    for (const id of ["later", "next", "all"]) expect(layout.has(bySource(id).id)).toBe(false);
    expect(bySource("hidden")).toBeUndefined();
  });
});
