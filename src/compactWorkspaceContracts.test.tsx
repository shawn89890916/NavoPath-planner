import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TaskCard } from "./WorkspacePresentation";
import type { Task } from "./types";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-compact-1",
    title: "Long task title that wraps naturally inside the compact side workspace without inflating controls",
    dueDate: "",
    priority: null,
    notes: "",
    goalId: "",
    completed: false,
    category: "project",
    estimatedHours: 0.75,
    subtasks: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Compact workspace and prerelease artwork contracts", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders compact inline TaskCard without redundant task More button", () => {
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: true }),
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (fn: FrameRequestCallback) => { fn(0); return 1; },
      cancelAnimationFrame: () => {},
    });
    vi.stubGlobal("document", {
      getElementById: () => null,
    });
    const html = renderToStaticMarkup(
      <TaskCard
        task={makeTask()}
        projects={[{ id: "p1", title: "Alpha", category: "project", notes: "", completed: false, color: "#584D3D", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" }]}
        focusDate="2026-12-01"
        placementPreview={null}
        placementChoices={[]}
        onQuickDuration={() => {}}
        onProjectChange={() => {}}
        onDelete={() => {}}
        onToggleDone={() => {}}
        onClick={() => {}}
        onPointerDragStart={() => {}}
        onMobileSchedule={() => {}}
        onStartPlacementPreview={() => {}}
        onCancelPlacementPreview={() => {}}
        onConfirmPlacementPreview={() => {}}
        onConfirmPlacementChoice={() => {}}
        onScheduleDate={() => {}}
        onSaveDueDate={() => {}}
        onSaveRecurrence={() => {}}
        onMarkUnfinished={() => {}}
        onUnschedule={() => {}}
        lang="zh"
      />,
    );
    expect(html).toContain('data-candidate-layout="inline"');
    expect(html).toContain(`aria-label="${makeTask().title}"`);
    expect(html).toContain("df-duration-pill");
    expect(html).toContain("45m");
    expect(html).toContain("df-candidate-mobile-schedule");
    expect(html).toContain("安排");
    expect(html).not.toContain("df-candidate-more-toolbar");
  });

  it("keeps compact Tasks header on one row and moves secondary controls into More", () => {
    const main = read("src/main.tsx");
    const mobileCss = read("src/mobile-execution.css");
    const appCss = read("src/app.css");
    const mobileControls = read("src/components/MobileExecutionControls.tsx");

    expect(main).toContain("df-shelf-more-menu");
    expect(main).toContain("collapsedCandidateProjects");
    expect(main).toContain("tempExpandedProjects");
    expect(main).toContain("updateSideWorkspaceDragExposure");
    expect(main).toContain("onCompleteProject={completeProject}");
    expect(mobileControls).toContain(".df-shelf-more-menu");

    expect(mobileCss).toContain("flex-wrap: nowrap;");
    expect(mobileCss).toContain("data-side-workspace-drag-expanded");
    expect(appCss).toContain("white-space: normal;");
    expect(appCss).not.toContain("df-candidate-more-toolbar");
  });

  it("routes the empty candidate state to the shared task-creation entry", () => {
    const main = read("src/main.tsx");
    const match = main.match(/<EmptyState announce title={todayHasBlocks[\s\S]*?<\/EmptyState>/);
    expect(match).not.toBeNull();
    expect(match?.[0]).toContain('<Button variant="primary" onClick={openTaskDraft}>');
    expect(match?.[0]).toContain('{t(lang, "planning.addTask")}');
    expect(match?.[0]).not.toContain("showTimelineWorkspace");
    expect(match?.[0]).not.toContain("View timeline");
  });

  it("keeps Brand V1.0 in the archive and uses the existing artwork in prereleases", () => {
    const masterIcon = read("assets/brand/v1.0/navopath-icon-transparent.svg");
    const masterWordmark = read("assets/brand/v1.0/navopath-wordmark-transparent.svg");
    expect(masterIcon).toContain("#F8F7F3");
    expect(masterIcon).toContain("#242321");
    expect(masterWordmark).toContain('viewBox="0 0 1600 639"');

    expect(read("public/favicon.svg")).not.toBe(masterIcon);
    expect(existsSync(resolve(process.cwd(), "public/navopath-wordmark.svg"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "public/navopath-icon.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icon-192.png"))).toBe(true);
    const manifest = JSON.parse(read("public/manifest.webmanifest"));
    expect(manifest.icons.map(({ src }: { src: string }) => src)).toEqual(["icon-192.png", "navopath-icon.png"]);
    expect(existsSync(resolve(process.cwd(), "build/icon.ico"))).toBe(true);

    const html = read("index.html");
    expect(html).toContain('href="%BASE_URL%navopath-icon.png"');
    expect(html).toContain('href="%BASE_URL%manifest.webmanifest"');

    const landing = read("src/LandingPage.tsx");
    expect(landing).not.toContain("BrandWordmark");

    const settings = read("src/SettingsPanel.tsx");
    expect(settings).toContain("<ProductIcon compact />");

    // The same N keeps its white face in light/dark and compact/normal layouts.
    const logoRules = read("src/app.css").match(/[^{}]*\.dayflow-icon[^{}]*\{[^{}]*\}/g) ?? [];
    expect(logoRules.length).toBeGreaterThan(0);
    expect(logoRules.join("\n")).not.toMatch(/filter:\s*invert\(/);
  });
});
