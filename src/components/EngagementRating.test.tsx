import { describe, expect, it, vi } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import type { Task, TimelineRecord } from "../types";
import { TimeBlock } from "../WorkspacePresentation";
import { EngagementRating } from "./EngagementRating";

const task: Task = {
  id: "work", title: "Work", dueDate: "2026-10-17", category: "personal", priority: null,
  notes: "", goalId: "", completed: false, createdAt: "now", updatedAt: "now",
};
const noop = () => {};
const record = (executionStatus: TimelineRecord["executionStatus"]): TimelineRecord => ({
  id: executionStatus, taskId: task.id, scheduledDate: "2026-10-17",
  scheduledStart: "09:00", scheduledEnd: "10:00", executionStatus, engagement: 40, createdAt: "now",
});

describe("engagement before completion", () => {
  it("offers the default rating on an unfinished task without execution records", () => {
    const markup = renderToStaticMarkup(<EngagementRating task={task} lang="en" onUpdate={noop} />);
    expect(markup).toContain('aria-label="Engagement · Work"');
    expect(markup).not.toContain('<select');
    expect(markup).toContain('aria-valuetext="80%"');
  });

  it("offers independent ratings for scheduled, completed, unfinished, and skipped records", () => {
    const timelineRecords = ["scheduled", "completed", "returned_unfinished", "skipped", "cancelled"].map(status => record(status as TimelineRecord["executionStatus"]));
    const markup = renderToStaticMarkup(<EngagementRating task={{ ...task, timelineRecords }} lang="en" onUpdate={noop} />);
    expect(markup.match(/type="range"/g)).toHaveLength(4);
    for (const item of timelineRecords) {
      const selected = renderToStaticMarkup(<EngagementRating task={{ ...task, timelineRecords }} record={item} lang="en" onUpdate={noop} />);
      if (item.executionStatus === "cancelled") expect(selected).toBe("");
      else expect(selected).toContain('aria-valuetext="40%"');
    }
  });

  it("shows unfinished record stripes consistently in all timeline views and honors the feature switch", () => {
    for (const viewMode of ["daily", "3day", "weekly"] as const) {
      for (const executionStatus of ["scheduled", "returned_unfinished", "completed"] as const) {
        for (const engagementEnabled of [false, true]) {
          const markup = renderToStaticMarkup(<TimeBlock
            task={{ ...task, ...record(executionStatus), completed: executionStatus === "completed" }}
            engagementEnabled={engagementEnabled} viewMode={viewMode} preview={null}
            projectName="" projects={[]} hovered={false} lang="en"
            onHover={noop} onSelect={noop} onEdit={noop} onToggleDone={noop}
            onProjectChange={noop} onProjectColorChange={noop} onCreateProject={noop}
            onDragStart={noop} onResizeStart={noop}
          />);
          if (engagementEnabled) {
            expect(markup).toContain('data-engagement="40"');
            expect(markup).toContain('title="Engagement: 40%"');
          } else expect(markup).not.toContain('data-engagement=');
        }
      }
    }
  });
});


describe("explicitly confirming the default engagement", () => {
  function sliderFixture() {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let tree!: ReactTestRenderer;
    const update = vi.fn();
    act(() => { tree = create(<EngagementRating task={task} lang="en" onUpdate={update} />); });
    const slider = tree.root.findByType("input");
    const down = () => slider.props.onPointerDown({ isPrimary: true, button: 0, pointerId: 1 });
    const up = (value = 80) => slider.props.onPointerUp({ pointerId: 1, currentTarget: { valueAsNumber: value } });
    const close = () => act(() => tree.unmount());
    return { slider, update, down, up, close };
  }

  it("never saves on mount, irrelevant pointer releases, or cancelled gestures, and confirms an intentional 80%", () => {
    const { slider, update, down, up, close } = sliderFixture();
    up();
    down();
    slider.props.onPointerCancel();
    up();
    expect(update).not.toHaveBeenCalled();
    down();
    up();
    expect(update).toHaveBeenCalledExactlyOnceWith("work", { engagement: 80 });
    close();
  });

  it("supports keyboard confirmation and does not save twice for a drag to another value", () => {
    const a = sliderFixture();
    a.slider.props.onKeyDown({ key: "Enter", preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(a.update).toHaveBeenCalledExactlyOnceWith("work", { engagement: 80 });
    a.close();
    const b = sliderFixture();
    b.down();
    b.slider.props.onChange({ target: { value: "70" } });
    b.up(70);
    expect(b.update).toHaveBeenCalledExactlyOnceWith("work", { engagement: 70 });
    b.close();
  });
});
