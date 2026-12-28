import { readFileSync } from "node:fs";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DragCreateQuickAdd, dragCreatePlaceholder } from "./TimelineQuickEditors";
import type { DragCreateState } from "../main";

const baseState = (width: number, height = 40): NonNullable<DragCreateState> => ({
  date: "2026-12-28",
  dayIndex: 0,
  startMinutes: 960,
  endMinutes: 990,
  top: 960,
  height,
  left: 200,
  width,
  committed: true,
});

describe("DragCreateQuickAdd", () => {
  it("adapts placeholder text across narrow, medium, and wide widths", () => {
    expect(dragCreatePlaceholder(100, "zh")).toBe("任务");
    expect(dragCreatePlaceholder(220, "zh")).toBe("任务名称");
    expect(dragCreatePlaceholder(340, "zh")).toBe("任务名称（Enter 保存 · Esc 取消）");

    expect(dragCreatePlaceholder(100, "en")).toBe("Task");
    expect(dragCreatePlaceholder(220, "en")).toBe("Task title");
    expect(dragCreatePlaceholder(340, "en")).toBe("Task title (Enter save · Esc cancel)");
  });

  it("renders draft modifier class and width-aware placeholder", () => {
    const html = renderToStaticMarkup(
      <DragCreateQuickAdd
        state={baseState(220)}
        projects={[]}
        lang="zh"
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(html).toContain("df-time-block-draft");
    expect(html).toContain('placeholder="任务名称"');
    expect(html).not.toContain('placeholder="任务名称（Enter 保存 · Esc 取消）"');
  });

  it("excludes inline draft blocks from short-block trailing chip padding and passes conflict-split width", () => {
    const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");
    const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");

    expect(css).toContain(
      '.df-app .df-task-block[data-task-appearance][data-task-variant="scheduled"][data-schedule-size="short"]:not(.is-event):not(.df-time-block-week):not(.df-time-block-draft) .df-time-card-row',
    );
    expect(css).not.toContain(":has(> .df-block-project-wrap) .df-time-card-row");
    expect(css).toMatch(/#root \.df-app\[data-inline-timeline-draft\] \.drag-create-quick-add input \{[^}]*text-overflow: ellipsis;/);
    expect(main).toContain("const draftState = { ...dragCreate, left: draftStyle.left, width: draftStyle.width };");
    expect(main).toContain("<DragCreateQuickAdd state={draftState}");
  });
});
