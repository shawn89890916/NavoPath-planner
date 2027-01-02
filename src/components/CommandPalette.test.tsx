import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import CommandPalette from "./CommandPalette";
import * as aiSemanticSearch from "../utils/aiSemanticSearch";
import type { PlannerData, Settings } from "../types";

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

const baseData = {
  version: 1,
  importedSeedVersion: "",
  generatedAt: "now",
  goals: [],
  projects: [{ id: "p-1", title: "Admissions", category: "project", notes: "", completed: false, color: "#4A7C59", createdAt: "now", updatedAt: "now" }],
  tasks: [
    {
      id: "task-1",
      title: "Read ESAT notes",
      dueDate: "2026-07-01",
      category: "exam",
      priority: "high",
      projectId: "p-1",
      estimatedHours: 1.5,
      notes: "",
      goalId: "",
      completed: false,
      createdAt: "now",
      updatedAt: "now",
    },
    {
      id: "task-2",
      title: "Physics mock paper",
      dueDate: "2026-07-02",
      category: "exam",
      priority: "medium",
      projectId: "p-1",
      estimatedHours: 1,
      notes: "",
      goalId: "",
      completed: false,
      createdAt: "now",
      updatedAt: "now",
    },
  ],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiMemories: [],
  habits: [],
  habitDailyStates: [],
} as PlannerData;

const emptyData = {
  ...baseData,
  projects: [],
  tasks: [],
} as PlannerData;

describe("CommandPalette", () => {
  it("supports ArrowDown, ArrowUp, Home, End, and Enter keyboard selection", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    const scrollIntoView = vi.fn();
    const getElementById = vi.fn(() => ({ scrollIntoView }));
    vi.stubGlobal("document", { getElementById });
    const onChoose = vi.fn();
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <CommandPalette
            closing={false}
            query=""
            data={emptyData}
            settings={{ language: "en" } as Settings}
            lang="en"
            onQuery={() => {}}
            onClose={() => {}}
            onChoose={onChoose}
          />,
        );
      });
      const input = renderer.root.findByType("input");
      const options = renderer.root.findAllByProps({ role: "option" });
      expect(options.length).toBeGreaterThan(3);
      expect(options[0].props["aria-selected"]).toBe(true);
      expect(options[0].findByProps({ className: "df-command-kind" }).findAllByType("svg").length).toBe(1);

      await act(async () => {
        input.props.onKeyDown({ key: "ArrowDown", preventDefault: () => {} });
      });
      expect(renderer.root.findAllByProps({ role: "option" })[1].props["aria-selected"]).toBe(true);
      expect(getElementById).toHaveBeenCalledWith("cmd-opt-1");
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });

      await act(async () => {
        input.props.onKeyDown({ key: "End", preventDefault: () => {} });
      });
      const lastIdx = renderer.root.findAllByProps({ role: "option" }).length - 1;
      expect(renderer.root.findAllByProps({ role: "option" })[lastIdx].props["aria-selected"]).toBe(true);

      await act(async () => {
        input.props.onKeyDown({ key: "Home", preventDefault: () => {} });
      });
      expect(renderer.root.findAllByProps({ role: "option" })[0].props["aria-selected"]).toBe(true);

      await act(async () => {
        input.props.onKeyDown({ key: "ArrowDown", preventDefault: () => {} });
      });
      await act(async () => {
        input.props.onKeyDown({ key: "Enter", preventDefault: () => {} });
      });
      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose.mock.calls[0][0].id).toBe("action:today");
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      vi.unstubAllGlobals();
    }
  });

  it("renders task results as native TaskBlocks with interactive checkbox toggle", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    vi.stubGlobal("document", { getElementById: () => null });
    const onChoose = vi.fn();
    const onToggleTask = vi.fn();
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <CommandPalette
            closing={false}
            query="ESAT"
            data={baseData}
            settings={{ language: "en" } as Settings}
            lang="en"
            onQuery={() => {}}
            onClose={() => {}}
            onChoose={onChoose}
            onToggleTask={onToggleTask}
          />,
        );
      });

      const taskOption = renderer.root.find((node) => node.type === "div" && node.props.id === "cmd-opt-0");
      expect(taskOption.props.className).toContain("df-task-block");
      expect(taskOption.props.className).toContain("df-task-block--candidate");
      expect(taskOption.props.className).toContain("df-command-task-block");
      expect(taskOption.findByProps({ className: "df-task-block-duration" }).children).toEqual(["1.5h"]);

      const checkbox = taskOption.find((node) => node.type === "button" && String(node.props.className || "").includes("df-task-block-check"));
      const stopPropagation = vi.fn();
      await act(async () => {
        checkbox.props.onClick({ stopPropagation });
      });
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(onToggleTask).toHaveBeenCalledWith("task-1");
      expect(onChoose).not.toHaveBeenCalled();
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      vi.unstubAllGlobals();
    }
  });

  it("promotes high-confidence AI matches above instant results and shows fuzzy matches below with single dividers", async () => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    vi.stubGlobal("document", { getElementById: () => null });
    const searchSpy = vi.spyOn(aiSemanticSearch, "runAiSemanticSearch").mockResolvedValue([
      { id: "task:task-2", score: 0.94, promote: true, reason: "语义最佳匹配" },
      { id: "action:auto-plan", score: 0.62, promote: false, reason: "相关快捷操作" },
    ]);
    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(
          <CommandPalette
            closing={false}
            query="ESAT"
            data={baseData}
            settings={{ language: "zh" } as Settings}
            lang="zh"
            aiEnabled
            onQuery={() => {}}
            onClose={() => {}}
            onChoose={() => {}}
          />,
        );
      });

      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      await act(async () => {
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });

      expect(searchSpy).toHaveBeenCalledTimes(1);
      const sectionNames = renderer.root
        .findAll((node) => typeof node.props["data-section"] === "string")
        .map((node) => node.props["data-section"]);
      expect(sectionNames).toEqual(["promoted", "instant", "ai"]);

      const dividers = renderer.root.findAllByProps({ className: "df-command-divider" });
      expect(dividers).toHaveLength(2);
      expect(dividers.every((node) => node.type === "hr")).toBe(true);

      const options = renderer.root.findAll((node) => typeof node.type === "string" && node.props.role === "option");
      expect(options[0].props["data-command-source"]).toBe("promoted");
      expect(options[1].props["data-command-source"]).toBe("instant");
      expect(options[2].props["data-command-source"]).toBe("ai");
    } finally {
      searchSpy.mockRestore();
      await act(async () => {
        renderer?.unmount();
      });
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
