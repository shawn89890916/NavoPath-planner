import { themeVars } from "../WorkspacePresentation";
import { defaultSettings } from "../defaultSettings";
import { accentColorInk } from "../utils/theme";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HabitCandidateCard from "./HabitCandidateCard";
import { habitRules } from "../utils/habits";
import {
  TaskBlock,
  TaskBlockAccent,
  TaskBlockAppearance,
  TaskBlockPriority,
  TaskSubtaskShelf,
  TaskCheckbox,
  TaskGroup,
  taskBlockClassNames,
  taskBlockDataAttrs,
  taskBlockStyle,
} from "./TaskBlock";

describe("TaskBlock shared component contract", () => {
  it.each([
    ["zh", "high", "优先级：高"],
    ["zh", "medium", "优先级：中"],
    ["en", "low", "Priority: Low"],
    ["en", null, "Priority: Unset"],
  ] as const)("exposes %s priority %s without losing the completion action", (lang, priority, label) => {
    const markup = renderToStaticMarkup(<TaskCheckbox lang={lang} priority={priority} ariaLabel="Toggle task" title="Task status" checked />);
    expect(markup).toContain(`aria-label="Toggle task · ${label}"`);
    expect(markup).toContain(`title="Task status · ${label}"`);
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain(`data-priority="${priority || "normal"}"`);
    expect(markup).toContain(`border-color:var(--task-priority-${priority || "normal"})`);
  });

  it("themes the unchecked face and outline independently without changing completion", () => {
    const plain = renderToStaticMarkup(<TaskCheckbox lang="en" checked={false} />);
    const high = renderToStaticMarkup(<TaskCheckbox lang="en" checked={false} priority="high" />);
    const returned = renderToStaticMarkup(<TaskCheckbox lang="en" checked={false} returned />);
    expect(plain).toContain("background-color:var(--navo-check-surface, var(--task-check-base, transparent))");
    expect(plain).toContain("border-color:var(--navo-check-stroke, var(--task-priority-normal))");
    expect(high).toContain("border-color:var(--task-priority-high)");
    expect(high).toContain("color-mix(in srgb, var(--task-priority-high) 9%, var(--navo-check-surface, var(--task-check-base, transparent)))");
    expect(returned).not.toContain("--navo-check-");
  });

  it("uses dark palette ink on checked task glyphs and contrast for form checkbox outlines", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const dark = css.match(/color-scheme: dark;\s*-webkit-font-smoothing: antialiased;[^}]+/)?.[0];
    expect(dark).toContain("--task-check-base: var(--surface-card)");
    expect(dark).toContain("--task-check-mark: var(--text-main)");
    expect(dark).toContain("--form-checkbox-stroke: var(--text-muted)");
    expect(css).toMatch(/\.df-block-check\.completed svg \{[^}]*color: var\(--task-check-mark, #1F2430\)/);
    expect(css).not.toMatch(/\.theme-dark [^{]*\.df-block-check svg \{[^}]*color: (?:#1[fF]2430|var\(--accent-on\))/);
    for (const scope of ["drawer", "utility-panel"]) {
      expect(css).toContain(`.df-app .df-${scope} input[type="checkbox"] {`);
    }
    expect(css).toContain("border: 1px solid var(--form-checkbox-stroke, var(--paper-rule-strong))");
  });

  it("does not assign task priority semantics to a habit checkbox", () => {
    const markup = renderToStaticMarkup(<TaskCheckbox lang="zh" checked={false} />);
    expect(markup).toContain('aria-label="标记为完成"');
    expect(markup).not.toContain("优先级");
  });
  it("places the localized engagement tooltip on the stripe while preserving the task title", () => {
    for (const [lang, label] of [["zh", "投入度：50%"], ["en", "Engagement: 50%"]] as const) {
      const markup = renderToStaticMarkup(<TaskBlock lang={lang} engagement={50} title="Task details" main="Work" />);
      expect(markup).toContain('title="Task details"');
      expect(markup).toContain(`class="df-task-block-accent" aria-hidden="true" title="${label}"`);
    }
    expect(renderToStaticMarkup(<TaskBlock main="Work" />)).not.toContain('title=');
  });

  it("builds one stable class contract for variant, appearance, priority, and state combinations", () => {
    expect(taskBlockClassNames({
      variant: "scheduled",
      appearance: "medium",
      priority: "high",
      checked: true,
      selected: true,
      dragging: true,
      className: "df-time-block",
    })).toBe(
      "df-task-block df-task-block--scheduled df-task-block--appearance-medium df-task-block--priority-high is-checked is-selected is-dragging df-time-block"
    );
  });

  it("defaults to calm appearance when none is provided", () => {
    expect(taskBlockClassNames({ variant: "candidate" })).toBe(
      "df-task-block df-task-block--candidate df-task-block--appearance-calm"
    );
  });


  it("keeps grouped tasks as one level of compact task blocks", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const markup = renderToStaticMarkup(
      <TaskGroup title="阅读" expanded>
        <span>Reading task</span>
      </TaskGroup>
    );

    expect(markup).toContain('class="df-task-group"');
    expect(markup).toContain('class="df-task-group-header"');
    expect(markup).toContain('class="df-task-group-list"');
    expect(css).toMatch(/\.df-app \.df-task-group\s*\{[^}]*padding:\s*0;[^}]*border:\s*0;[^}]*background:\s*transparent;/s);
    expect(css).toMatch(/\.df-app \.df-task-block\[data-task-appearance\]\[data-task-variant="candidate"\]\s*\{[^}]*--task-padding-y:\s*5px;[^}]*--task-min-height:\s*40px;[^}]*--task-gap:\s*8px;/s);
    expect(css).toMatch(/\.df-app \.df-task-block\[data-task-appearance\]\[data-task-variant="planning"\]\s*\{[^}]*--task-min-height:\s*40px;/s);
    expect(css).toMatch(/data-task-variant="candidate"\] :is\(\.df-task-block-title, \.df-candidate-title\)[\s\S]*?white-space:\s*nowrap;[\s\S]*?text-overflow:\s*ellipsis;/);
    expect(css).toMatch(/@media \(pointer:\s*coarse\)[\s\S]*?--task-min-height:\s*44px;/);
    expect(css).toMatch(/@media \(pointer:\s*coarse\)[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(css).toMatch(/#root \.df-app\.mode-execute \.df-habit-candidate-card\s*\{[^}]*background:\s*transparent;/s);
    expect(css).toMatch(/\.df-quick-add-submit:not\(:disabled\):hover\s*\{[^}]*transform:\s*none;/s);
    expect(css).toContain('--radius-detail: calc(var(--radius-card) / 4);');
    expect(css).toMatch(/\.df-task-card \.df-block-check\s*\{[^}]*border-radius:\s*var\(--radius-detail\);/s);
  });

  it("aligns the reading composer with shared task-creation controls", () => {
    const reading = readFileSync(resolve(__dirname, "../reading/ReadingShelf.tsx"), "utf8");
    const readingCss = readFileSync(resolve(__dirname, "../reading/ReadingShelf.css"), "utf8");
    const appCss = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(reading).toContain('<Button type="submit" variant="secondary" className="reading-composer-submit"');
    expect(readingCss).toMatch(/\.reading-composer\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto;/s);
    expect(readingCss).toMatch(/\.reading-composer-picker\s*\{[^}]*min-height:\s*var\(--reading-composer-control-height\);/s);
    const pickerChrome = readingCss.match(/\.reading-composer-picker\s*\{([^}]+)\}/)?.[1] || "";
    expect(pickerChrome).not.toMatch(/(?:border|box-shadow|background):/);
    expect(readingCss).toMatch(/\.df-app \.reading-composer select\.reading-composer-select\s*\{[^}]*border:\s*1px solid var\(--paper-rule-strong\);/s);
    expect(readingCss).toMatch(/\.reading-composer-picker:has\(\.reading-composer-select:focus-visible\)\s*\{[^}]*outline:\s*2px solid var\(--accent-active\);/s);
    expect(readingCss).toMatch(/\.reading-composer-submit\s*\{[^}]*min-height:\s*var\(--reading-composer-control-height\);/s);
    expect(appCss).toMatch(/#root \.df-app \.df-quick-add-submit\s*\{[^}]*height:\s*40px;[^}]*border-radius:\s*var\(--radius-control\);/s);
    expect(appCss).toMatch(/\.mode-execute \.df-quick-add input\s*\{[^}]*height:\s*40px;/s);
    expect(appCss).toMatch(/\.mode-execute \.df-quick-project-trigger\s*\{[^}]*height:\s*40px;/s);
  });

  it("exposes shared accent and density variables without hard-coded layout width", () => {
    expect(taskBlockStyle({
      projectColor: "#D7816A",
      density: "compact",
      style: { top: 20, height: 48 },
    })).toEqual({
      "--task-project-color": "oklch(from #D7816A clamp(var(--project-color-lightness-min, 0), l, var(--project-color-lightness-max, 1)) calc(c * var(--project-color-chroma, 1)) h)",
      "--cat": "oklch(from #D7816A clamp(var(--project-color-lightness-min, 0), l, var(--project-color-lightness-max, 1)) calc(c * var(--project-color-chroma, 1)) h)",
      "--task-block-density": "compact",
      top: 20,
      height: 48,
    });
  });

  it("emits data-task-appearance and data-task-variant attributes for CSS mode targeting", () => {
    const attrs = taskBlockDataAttrs({
      variant: "candidate",
      appearance: "medium",
      priority: "medium",
      checked: true,
      selected: false,
    });
    expect(attrs["data-task-appearance"]).toBe("medium");
    expect(attrs["data-task-variant"]).toBe("candidate");
    expect(attrs["data-task-priority"]).toBe("medium");
    expect(attrs["data-task-checked"]).toBe("true");
    expect(attrs["data-task-selected"]).toBeUndefined();
  });

  it("keeps the appearance type vocabulary closed to calm | medium | custom", () => {
    const values: TaskBlockAppearance[] = ["calm", "medium", "custom"];
    expect(values).toHaveLength(3);
  });

  it("keeps the priority type vocabulary closed to low | normal | medium | high", () => {
    const values: TaskBlockPriority[] = ["low", "normal", "medium", "high"];
    expect(values).toHaveLength(4);
  });

  it("keeps habit child rows on their own variant instead of reusing candidate or generic compact sizing", () => {
    expect(taskBlockClassNames({ variant: "habit-child", appearance: "calm" })).toBe(
      "df-task-block df-task-block--habit-child df-task-block--appearance-calm"
    );
    expect(taskBlockDataAttrs({ variant: "habit-child" })["data-task-variant"]).toBe("habit-child");
  });

  it("declares variant layout isolation rules in the shared stylesheet", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    expect(css).toContain('[data-task-variant="habit-child"]');
    expect(css).toContain("--task-grid-template: auto minmax(0, 1fr) auto auto;");
    expect(css).toContain("--task-min-height: unset;");
  });

  it("keeps scheduled blocks absolutely positioned so timeline top and height styles remain authoritative", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    expect(css).toMatch(/\.df-app \.df-task-block\[data-task-appearance\]\[data-task-variant="scheduled"\]\s*\{[^}]*position: absolute;/);
    expect(css).not.toMatch(/\.df-app \.df-task-block\[data-task-appearance\]\[data-task-variant="scheduled"\]\s*\{[^}]*height: 100%;/);
  });

  it("uses a project-color left rule in the shared TaskBlock stylesheet", () => {
    const taskBlockCss = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    expect(taskBlockCss).toContain("--task-accent-position: left;");
    expect(taskBlockCss).toContain("border-left-color: var(--task-project-color");
  });

  it("applies compact candidate sizing tokens to the execution shelf and grouped sections", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const candidateRule = css.match(/#root \.df-app\.mode-execute :is\(\.df-candidate-list \.df-candidate-task-row \.df-task-block\[data-task-variant="candidate"\], \.df-shelf-view \.df-task-card\[data-task-variant="candidate"\]\)\s*\{([^}]+)\}/)?.[1] || "";
    const groupHeader = css.match(/#root \.df-app\.mode-execute \.df-candidate-list \.df-task-group-header\s*\{([^}]+)\}/);
    const coarseControls = css.lastIndexOf("@media (pointer: coarse)");
    const readingCss = readFileSync(resolve(__dirname, "../reading/ReadingShelf.css"), "utf8");

    expect(candidateRule).toContain("min-height: var(--task-min-height, 48px);");
    expect(candidateRule).toContain("padding-block: var(--task-padding-y, 6px);");
    expect(candidateRule).not.toMatch(/min-height:\s*48px;/);
    expect(groupHeader?.[1]).toContain("min-height: 30px;");
    expect(groupHeader?.[1]).toContain("margin-bottom: 4px;");
    expect(coarseControls).toBeGreaterThan(groupHeader?.index ?? Number.MAX_SAFE_INTEGER);
    const coarse = css.slice(coarseControls);
    expect(coarse).toMatch(/\.df-quick-add,[^{]*\.df-project-group-header,[^{]*\.df-task-group-header,[^{]*\.df-group-inline-action,[^{]*\{\s*min-height:\s*44px;/s);
    expect(coarse).toMatch(/\.df-quick-add input,[^{]*\.df-quick-add-submit,[^{]*\.df-quick-project-trigger\s*\{\s*height:\s*44px;\s*min-height:\s*44px;/s);
    expect(readingCss).toMatch(/\.reading-composer\s*\{[^}]*--reading-composer-control-height:\s*40px;/s);
    expect(readingCss).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.reading-composer\s*\{\s*--reading-composer-control-height:\s*44px;/s);
    expect(readingCss).toMatch(/@media \(max-width: 980px\)\s*\{\s*\.mode-execute \.reading-composer\s*\{\s*--reading-composer-control-height:\s*44px;/s);
    expect(readingCss).toMatch(/\.reading-composer-select\s*\{[^}]*min-height:\s*var\(--reading-composer-control-height\);/s);
    const quickInput = css.match(/\.mode-execute \.df-quick-add input\s*\{([^}]+)\}/)?.[1] || "";
    const quickProject = css.match(/\.mode-execute \.df-quick-project-trigger\s*\{([^}]+)\}/)?.[1] || "";
    const quickSubmit = css.match(/#root \.df-app \.df-quick-add-submit\s*\{([^}]+)\}/)?.[1] || "";
    expect(quickInput).toContain("height: 40px;");
    expect(quickProject).toContain("height: 40px;");
    expect(quickSubmit).toContain("height: 40px;");
  });

  it("keeps candidate content vertically centered while allowing long titles to wrap left-aligned", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const contentRule = css.match(/Content[\s\S]*?\.df-app \.df-task-block\[data-task-appearance\] \.df-task-block-main[\s\S]*?\n}/)?.[0] || "";
    const titleRule = css.match(/\.df-app \.df-task-block\[data-task-appearance\] :is\(\s*\.df-task-block-title,[\s\S]*?\n}/)?.[0] || "";
    const actionsRule = css.match(/Actions[\s\S]*?\.df-app \.df-task-block\[data-task-appearance\] \.df-task-actions[\s\S]*?\n}/)?.[0] || "";

    expect(contentRule).toContain("justify-content: center;");
    expect(contentRule).toContain("align-self: stretch;");
    expect(titleRule).toContain("line-height: 1.35;");
    expect(titleRule).toContain("text-align: left;");
    expect(titleRule).toContain("overflow-wrap: anywhere;");
    expect(titleRule).toContain("word-break: break-word;");
    expect(titleRule).toContain("white-space: normal;");
    expect(actionsRule).toContain("align-self: center;");
    expect(actionsRule).toContain("flex-shrink: 0;");
  });

  it("keeps Planning task-like surfaces on the current TaskBlock variants", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const workspace = readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    const subtaskNode = planning.match(/function PlanningSubtaskNode[\s\S]*?function PlanningTaskNode/)?.[0] || "";
    const candidateSubtask = workspace.match(/export function CandidateSubtaskItem[\s\S]*?const candidateDateFormatters/)?.[0] || "";
    expect(subtaskNode).toContain("<CandidateSubtaskItem");
    expect(candidateSubtask).toContain('variant="habit-child"');
    expect(planning).not.toContain("<article");
    expect(css).toContain('.df-app .df-task-block[data-task-appearance][data-task-variant="candidate"]');
    expect(planning).toContain("<CandidateTaskCard");
    expect(workspace).toContain("<CandidateTaskCard");
    expect(css).toContain('.df-shelf-view .df-task-card[data-task-variant="candidate"]');
  });

  it("keeps completed task blocks free of full-card opacity and overlay masks", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const completedRule = css.match(/\.df-app \.df-task-block\[data-task-appearance\]\.is-checked\s*\{[\s\S]*?\n}/)?.[0] || "";

    expect(completedRule).toContain("opacity: 1;");
    expect(completedRule).not.toContain("opacity: .");
    expect(css).not.toMatch(/\.df-task-block[\s\S]*?::(?:before|after)[\s\S]*?background:\s*(?:gray|grey|rgba\(128|#ccc|#d)/i);
  });

  it("renders the accent layer with a position modifier", () => {
    expect(TaskBlockAccent({ position: "left" })).toMatchObject({
      props: expect.objectContaining({
        className: "df-task-block-accent df-task-block-accent--left",
      }),
    });
  });

  it("reuses compact project rows and retires the old planning sidebar", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(planning).not.toContain("df-planning-sidebar");
    expect(css).not.toContain(".df-planning-sidebar");
    expect(css).toContain("--task-project-accent-size: 0px;");
    expect(css).toContain(".df-category-branch");
    expect(css).toContain(".df-shelf-view .df-project-tasks");
  });

  it("keeps Planning filters as a top-right compact hover menu without search", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(planning).toContain("effectiveFilterCategories");
    expect(planning).toContain("const filterOptionsByCategory");
    expect(planning).toContain("createPortal(projectFilters, props.filterAnchor)");
    expect(planning).not.toContain("df-filter-search");
    expect(planning).not.toContain('key: "search"');
    expect(planning).not.toContain("filterQuery");
    expect(planning).not.toContain("filterSearchText");
    expect(planning).toContain("df-filter-flyout-panel");
    expect(planning).toContain("const activeFilterCategory = filterExpandedCategory");
    expect(planning).not.toContain("effectiveFilterCategories[0]?.key || null");
    expect(css).toContain(".df-project-filter-anchor .df-filter-panel");
    expect(css).toContain(".df-project-filter-anchor .df-filter-flyout-panel");
  });

  it("keeps alternative task views within the existing shelf width", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8") + readFileSync(resolve(__dirname, "../PlanningView.css"), "utf8");
    expect(css).toContain(".df-shelf-view :is(.df-kanban-board, .df-eisenhower-grid)");
    expect(css).toContain(".df-shelf-scroll");
    expect(css).toContain('[data-planning-drop="before"]::after');
    expect(css).toContain('@container (max-width: 520px)');
    expect(css).not.toContain(".df-planning-list");
  });

  it("renders candidate subtasks as collapsible TaskBlock child rows", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8") + readFileSync(resolve(__dirname, "../EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "../AiPanel.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(main).toContain("function CandidateSubtaskItem");
    expect(main).toContain("df-candidate-subtask-toggle");
    expect(main).toContain('variant="habit-child"');
    expect(main).toContain("df-candidate-subtask-nest");
    expect(main.match(/closest\("\.df-candidate-row \.df-block-check"\)/g)).toHaveLength(1);
    expect(main).toContain("const renderCandidateTask = (task: Task)");
    expect(main).toContain("tasks.map(renderCandidateTask)");
    expect(main).toContain("candidates.map(renderCandidateTask)");
    expect(main).toContain("renderTask={renderCandidateTask}");
    expect(main).toContain("readingCandidates.map(renderCandidateTask)");
    const candidateRow = css.match(/\.df-app \.df-candidate-task-row \{([^}]+)\}/)?.[1];
    expect(candidateRow).toBeDefined();
    expect(candidateRow).not.toMatch(/max-height\s*:/);
    expect(candidateRow).toContain("overflow: visible");
    expect(css).toContain("#root .df-app.mode-execute .df-candidate-list .df-habit-candidate-card {");
    expect(css).toContain(".df-app .df-candidate-subtask-toggle {");
    expect(css).toContain("border: 0;");
  });

  it("keeps edit subtasks visible while matching planning checkbox and AI motion", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8") + readFileSync(resolve(__dirname, "../EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "../AiPanel.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8") + readFileSync(resolve(__dirname, "../PlanningView.css"), "utf8");

    expect(main).toContain("function renderSubtaskRows(subtasks: Subtask[]");
    expect(main).toContain('className={`df-subtask-check${done ? " done" : ""}`}');
    expect(main).toContain("subtaskAiRevealIds.includes(subtask.id)");
    expect(main).toContain("aria-busy={props.subtaskAiLoading}");
    expect(css).toContain("@keyframes df-subtask-ai-orbit");
    expect(css).toContain("@keyframes df-subtask-ai-arrive");
    expect(css).toContain("@media (prefers-reduced-motion:reduce)");
    expect(css).toContain(".df-app .df-planning .df-subtask-list");
    expect(css).toContain("margin-left: 16px;");
    expect(css).toContain("width: min(420px, 100%)");
  });

  it("exposes a clear habit settings entry and weekly overview toolbar", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8") + readFileSync(resolve(__dirname, "../EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "./HabitPanel.tsx"), "utf8") + readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "../AiPanel.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    // Habit overview was refactored from `df-habit-week-*` to the borderless
    // `df-habit-overview-*` table layout. Assert the new class names so this
    // test tracks the post-refactor contract instead of the removed CSS.
    expect(main).toContain("df-habit-overview-toolbar");
    expect(main).toContain("df-habit-overview-add");
    // The small square settings button next to the "习惯" title was intentionally
    // removed; the habit overview is now opened by clicking the habit card itself
    // (TaskGroup onClick → onOpenOverview). Assert the button class is gone.
    expect(main).not.toContain("df-habit-candidate-settings");
    expect(css).toContain(".df-habit-overview-table");
  });

  it("renders continuous cross-day scroll as one vertical daily timeline", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8") + readFileSync(resolve(__dirname, "../EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "../AiPanel.tsx"), "utf8");

    expect(main).toContain("buildDailyContinuousDates");
    expect(main).toContain("dailyContinuousTargetFromContentY");
    expect(main).toContain("data-cross-day-scroll");
    expect(main).not.toContain("shiftTimelineAtScrollBoundary");
    expect(main).not.toContain("scrollTop = direction > 0 ? 0");
  });

  it("uses a shared pointer-event drag system for Planning views", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");

    expect(planning).toContain("beginPlanningDrag");
    expect(planning).toContain("beginTreeDrag");
    expect(planning).toContain("TaskDragLayer");
    expect(planning).toContain('dragState="overlay"');
    expect(planning).toContain("data-planning-drag-card");
    expect(planning).toContain("aria-grabbed");
  });

  it("preserves vertical touch scrolling before compact Planning drag starts", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const drag = planning.slice(planning.indexOf("const beginPlanningDrag"), planning.indexOf("const beginTreeDrag"));
    const move = drag.slice(drag.indexOf("const move"), drag.indexOf("const up"));

    expect(drag).toContain('event.pointerType === "touch"');
    expect(drag).toContain("setTimeout(() => {");
    expect(move.indexOf("if (!holdReady)")).toBeGreaterThanOrEqual(0);
    expect(move.indexOf("if (!holdReady)")).toBeLessThan(move.indexOf("pointerEvent.preventDefault()"));
    expect(move).toContain("if (distance >= 9)");
  });

  it("renders top-level habits with the candidate card and preserves daily completion and planned navigation", () => {
    const today = "2026-12-09";
    const instant = `${today}T11:00:00Z`;
    const markup = renderToStaticMarkup(
      <HabitCandidateCard
        recurrence={habitRules}
        habits={[{ id: "habit", title: "Read", defaultDurationMinutes: 30, createdAt: instant, updatedAt: instant }]}
        projects={[]}
        habitDailyStates={[{ id: "state", habitId: "habit", date: today, completed: true, timelineRecordId: "record", createdAt: instant, updatedAt: instant }]}
        today={today}
        lang="en"
        onToggle={() => {}}
        onPointerDragStart={() => {}}
        onSchedule={() => {}}
        onFocusScheduled={() => {}}
        onEditHabit={() => {}}
        onOpenOverview={() => {}}
        onCreateHabit={() => {}}
        draggedHabitId={null}
      />
    );
    expect(markup).toContain('class="df-candidate-task-row"');
    expect(markup).toContain('data-task-variant="candidate"');
    expect(markup).toContain('data-kind="habit"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-label="Jump to planned habit schedule"');
    expect(markup).toContain("icon-schedule");
    expect(markup).toContain('aria-label="Collapse habits"');
    expect(markup).toContain('aria-label="Add habit"');
    expect(markup).toMatch(/1\/1<\/span>.*aria-label="Add habit"/);
    expect(markup).toContain(">30m</span>");
  });

  it("paints the current time over timed cards without capturing pointer input", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const presentation = readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8");
    const current = css.match(/^\.df-now-line \{[^}]*z-index:\s*(\d+)/m);
    const darkCurrent = css.match(/^\.df-app\.theme-dark \.df-now-line \{[^}]+\}/m)?.[0];
    const course = css.match(/\.df-task-block\.df-course-background \{[^}]*z-index:\s*(\d+)/);
    const timed = presentation.match(/style=\{\{ zIndex: (\d+), \.\.\.extraStyle, top: resolvedTop/);
    const overlap = css.match(/\.df-app \.df-time-grid \.df-overlap-trigger \{[^}]*z-index:\s*(\d+)/);
    expect(Number(current?.[1])).toBeGreaterThan(Number(overlap?.[1]));
    expect(darkCurrent).toBeUndefined();
    expect(css).toMatch(/\.df-now-line \{[^}]*border-top: \d+px solid var\(--navo-coral\)/);
    expect(Number(course?.[1])).toBeLessThan(Number(current?.[1]));
    expect(Number(timed?.[1])).toBeLessThan(Number(current?.[1]));
    expect(css).toMatch(/^\.df-now-line \{[^}]*pointer-events: none;/m);
    const app = readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
    expect(app).toContain("<time dateTime={time}");
    expect(app).toContain("getTop?.(time) ?? timeBlockTop(time");
    expect(css).toMatch(/\.df-now-line\[data-day-column\] time/);
  });

  it("keeps narrow habit checkbox faces aligned with landscape while preserving 44px touch targets", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");
    const narrowRules = css.slice(
      css.indexOf("@media (max-width: 980px) {", css.indexOf("/* Browser zoom can cross")),
      css.indexOf("@media (max-width: 980px) and (hover: none) and (pointer: coarse)")
    );
    const sharedCheck = narrowRules.match(/\.df-task-card \.df-block-check \{[^}]+\}/)?.[0] || "";
    const touchTarget = narrowRules.match(/\.df-task-card \.df-block-check::before \{[^}]+\}/)?.[0] || "";
    expect(sharedCheck).not.toContain("width: 24px;");
    expect(sharedCheck).not.toContain("height: 24px;");
    expect(narrowRules).not.toContain("width: 20px;");
    expect(css).toContain(".df-app .df-task-block[data-task-appearance] .df-block-check {\n  box-sizing: border-box;\n  aspect-ratio: 1;\n  flex: 0 0 18px;\n  grid-column: 1 / 2;\n  align-self: center;\n  width: 18px;");
    expect(touchTarget).toContain("width: 44px;");
    expect(touchTarget).toContain("height: 44px;");
  });

  it("keeps project tree and timeline drag targets usable together", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8") + readFileSync(resolve(__dirname, "../PlanningView.css"), "utf8");

    expect(planning).toContain("props.onTimelineDrop?.(task, { x, y }, subtaskId)");
    expect(planning).toContain("props.onTimelineDrag?.(task, null, subtaskId)");
    expect(css).toContain(".df-shelf-view .df-tree-wrap");
    expect(css).toContain('[data-planning-drop="inside"]');
    expect(css).not.toContain(".df-tree-drop-preview");
    expect(planning).toContain("<CandidateSubtaskItem");
    expect(planning).toContain("planningTree");
    expect(planning).toContain('className="df-candidate-subtasks df-plan-subtask-list"');
    expect(planning).toContain("subtaskContent={renderTaskSubtasks(task)}");
    expect(css).toContain(".df-app .df-candidate-subtask-row");
    expect(css).toContain(".df-app .df-plan-subtask-list");
    expect(css).toContain("align-self: flex-start;");
    expect(css).not.toContain(".df-plan-subtask-node");
    expect(planning).not.toContain("df-planning-native-drag-image");
    expect(planning).toContain("beginTreeDrag");
    expect(css).toContain("cursor: grabbing;");
  });

  it("keeps the view switcher in the side workspace and uses one moving arrow", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
    const controls = readFileSync(resolve(__dirname, "MobileExecutionControls.tsx"), "utf8");
    expect(main).toContain('ref={shelfTitleRef}');
    expect(main).not.toContain('className="df-mobile-candidate-close"');
    expect(controls).toContain('onClick={drawerOpen ? onClose : onOpen}');
    expect(main).not.toContain("<WorkspaceModeTabs");
  });

  it("keeps compact landscape candidate switching at the lower left, separate from Dock N", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(main).toContain('const shelfTitle = activeFilter?.name ??');
    expect(css).toContain("@media (min-width: 761px) and (max-width: 980px) and (orientation: landscape)");
    expect(css).toContain("bottom: calc(68px + env(safe-area-inset-bottom));");
    expect(css).toContain("#root .df-app.mode-execute .df-compact-mode-logo { display: none; }");
  });

  it("keeps Planning fallbacks bound to the active theme accent", () => {
    const planning = readFileSync(resolve(__dirname, "../PlanningView.tsx"), "utf8");
    const appCss = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(planning).toContain('const DEFAULT_PROJECT_COLOR = "var(--accent-active)"');
    expect(planning).toContain("color-mix(in srgb, ${color} ${alpha * 100}%, transparent)");
    expect(planning).not.toContain("--accent-plan");
    expect(planning).not.toContain("#CAFF72");
    expect(planning).not.toContain("rgba(202, 255, 114");
    expect(appCss).not.toContain("--accent-plan");
    expect(appCss).not.toContain("#CAFF72");
    const settings = { ...defaultSettings, executeAccentColor: "#0F0326", planningAccentColor: "#2563EB" };
    expect(themeVars(defaultSettings, "execute", "dark")).not.toHaveProperty("--accent-active");
    expect(themeVars(defaultSettings, "planning", "light")).not.toHaveProperty("--accent-active");
    expect(themeVars(settings, "planning", "light")).toHaveProperty("--accent-active", "#2563EB");
    expect(themeVars(settings, "execute", "dark")).toMatchObject({
      "--accent-active": accentColorInk("#0F0326"),
      "--accent-on": "#171717",
    });
    expect(appCss).toContain('--accent-active: #584D3D;');
  });

  it("keeps retired purple and lime defaults out of shared app styles", () => {
    const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

    expect(css).not.toMatch(/#(?:C69CF9|CAFF72)/i);
    expect(css).not.toMatch(/rgba\(\s*198\s*,\s*156\s*,\s*249\s*,/i);
    expect(css).not.toMatch(/rgba\(\s*202\s*,\s*255\s*,\s*114\s*,/i);
  });
});

it("keeps subtask disclosure accessible without redundant visible label", () => {
  const html = renderToStaticMarkup(<TaskSubtaskShelf label="子任务" progress="1/3" expanded expandLabel="展开" collapseLabel="收起" onToggle={() => {}} />);
  expect(html).toContain('aria-label="子任务: 1/3"');
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain(">1/3<");
  expect(html).not.toContain(">子任务<");
});

it("aligns candidate duration on the far right with overdue/actions to its left", () => {
  const workspace = readFileSync(resolve(__dirname, "../WorkspacePresentation.tsx"), "utf8");
  const habit = readFileSync(resolve(__dirname, "./HabitCandidateCard.tsx"), "utf8");
  const css = readFileSync(resolve(__dirname, "../app.css"), "utf8");

  const taskCardBlock = workspace.slice(workspace.indexOf("{portraitMenu ? <TaskActions>"), workspace.indexOf("{suggestedProject &&"));
  expect(taskCardBlock.indexOf("{!isProjectPreview && <TaskActions>")).toBeLessThan(taskCardBlock.indexOf("<TaskBlockDuration>"));
  expect(habit.indexOf("<TaskActions>")).toBeLessThan(habit.indexOf("<TaskBlockDuration>"));
  expect(css).toContain('.df-app .df-task-block[data-task-appearance][data-task-variant="candidate"] .df-candidate-row > .df-task-actions');
  expect(css).toContain('.df-app .df-task-block[data-task-appearance][data-task-variant="candidate"] .df-candidate-row > .df-task-block-duration');
  expect(css).toContain('.df-app .df-task-block[data-task-appearance][data-task-variant="candidate"] .df-candidate-row:not(:has(> .df-task-block-duration)) > .df-task-actions');
});
