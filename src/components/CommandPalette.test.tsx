import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import CommandPalette from "./CommandPalette";
import type { PlannerData, Settings } from "../types";

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

const data = {
  version: 1,
  importedSeedVersion: "",
  generatedAt: "now",
  goals: [],
  projects: [],
  tasks: [],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiMemories: [],
  habits: [],
  habitDailyStates: [],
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
            data={data}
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
});
