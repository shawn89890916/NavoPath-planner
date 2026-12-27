import { createHash } from "node:crypto";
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

    expect(read("src/components/ShelfOptions.tsx")).toContain("df-shelf-more-menu");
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
    const match = main.match(/<EmptyState announce title=\{[^}]*todayHasBlocks[\s\S]*?<\/EmptyState>/);
    expect(match).not.toBeNull();
    expect(match?.[0]).toContain('<Button variant="primary" onClick={openTaskDraft}>');
    expect(match?.[0]).toContain('{t(lang, "planning.addTask")}');
    expect(match?.[0]).not.toContain("showTimelineWorkspace");
    expect(match?.[0]).not.toContain("View timeline");
  });

  it("pins browser and desktop defaults to the NavoPath N family", () => {
    const masterIcon = read("assets/brand/v1.0/navopath-icon-transparent.svg");
    const masterWordmark = read("assets/brand/v1.0/navopath-wordmark-transparent.svg");
    expect(masterIcon).toContain("#F8F7F3");
    expect(masterIcon).toContain("#242321");
    expect(masterWordmark).toContain('viewBox="0 0 1600 639"');

    expect(existsSync(resolve(process.cwd(), "public/favicon.svg"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "public/icon.png"))).toBe(false);
    const icon = readFileSync(resolve(process.cwd(), "public/navopath-icon.png"));
    // Pin the approved Brand 1.0 raster already shipped in Beta 15, not merely the path.
    expect(createHash("sha256").update(icon).digest("hex")).toBe("d48f5acca0ba57e535115d9bbda9ff831b0f9977c1e4cdd35250582968d6ec31");
    expect(existsSync(resolve(process.cwd(), "public/navopath-wordmark.svg"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "public/navopath-icon.png"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public/icon-192.png"))).toBe(true);
    const manifest = JSON.parse(read("public/manifest.webmanifest"));
    for (const { src, sizes } of manifest.icons) {
      const png = readFileSync(resolve(process.cwd(), "public", src.split("?")[0]));
      expect(sizes).toBe(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
      expect(src).toContain("?v=navo-brand-v1");
    }
    expect(read("electron/main.cjs")).not.toContain("desktop-icon.ico");
    expect(existsSync(resolve(process.cwd(), "build/icon.ico"))).toBe(true);

    const html = read("index.html");
    expect(html).toContain('href="%BASE_URL%navopath-icon.png?v=navo-brand-v1"');
    expect(html).toContain('rel="apple-touch-icon" href="%BASE_URL%navopath-icon.png?v=navo-brand-v1"');
    expect(html).toContain('href="%BASE_URL%manifest.webmanifest?v=navo-brand-v1"');

    const landing = read("src/LandingPage.tsx");
    expect(landing).not.toContain("BrandWordmark");

    const settings = read("src/settings/AboutPanel.tsx");
    expect(settings).toContain("<ProductIcon compact />");

    // Only the header and standalone sign-in logo receive the dark treatment.
    const logoRules = read("src/app.css").match(/[^{}]*\.dayflow-icon[^{}]*\{[^{}]*\}/g) ?? [];
    expect(logoRules.length).toBeGreaterThan(0);
    expect(logoRules.filter(rule => rule.includes(".df-auth-brand"))).toEqual([
      expect.stringContaining("filter: invert(1) opacity(0.88)"),
    ]);
    expect(logoRules.filter(rule => !rule.includes(".df-auth-brand")).join("\n")).not.toMatch(/filter:\s*invert\(/);
  });
});
