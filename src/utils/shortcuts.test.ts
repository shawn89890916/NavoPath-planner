import { describe, expect, it } from "vitest";
import {
  SHORTCUTS,
  formatShortcutKeys,
  formatShortcutSteps,
  getChordShortcuts,
  groupShortcutsByScope,
  isTypingContext,
  matchChordShortcut,
  matchShortcut,
  shortcutScopeLabel,
} from "./shortcuts";

describe("shortcuts", () => {
  it("lists the expanded conflict-free shortcuts without the retired Planning shortcut", () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id);
    expect(ids.length).toBeGreaterThanOrEqual(48);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([
      "command-search",
      "help",
      "alt-select",
      "new-task",
      "quick-add",
      "toggle-ai",
      "toggle-sidebar",
      "toggle-fullscreen",
      "auto-plan",
      "open-settings",
      "chord-settings",
      "chord-today",
      "task-schedule",
      "task-quick-schedule",
      "task-complete",
      "task-priority",
      "placement-confirm",
      "today",
      "timer-toggle",
    ]));
    expect(ids).not.toContain("planning");
  });

  it("formats shortcut combos and two-key chord steps cleanly per platform", () => {
    expect(formatShortcutKeys("Ctrl/Cmd+K", true)).toEqual(["⌘", "K"]);
    expect(formatShortcutKeys("Ctrl/Cmd+K", false)).toEqual(["Ctrl", "K"]);
    expect(formatShortcutKeys("Ctrl/Cmd+Shift+Z", true)).toEqual(["⌘", "⇧", "Z"]);
    expect(formatShortcutKeys("Ctrl/Cmd+Shift+Z", false)).toEqual(["Ctrl", "Shift", "Z"]);
    expect(formatShortcutKeys("Alt+1–9", true)).toEqual(["⌥", "1–9"]);
    expect(formatShortcutKeys("Alt+1–9", false)).toEqual(["Alt", "1–9"]);
    expect(formatShortcutSteps("G then S", false)).toEqual([["G"], ["S"]]);
    expect(formatShortcutSteps("Ctrl/Cmd+K", true)).toEqual([["⌘", "K"]]);
    expect(matchShortcut({ key: "1", altKey: true } as KeyboardEvent)).toBeNull();
  });

  it("maps ascending numeric shortcuts to progressively wider views", () => {
    expect(["1", "2", "3", "4"].map((key) => matchShortcut({ key } as KeyboardEvent)?.id))
      .toEqual(["day-view", "three-day-view", "week-view", "month-view"]);
  });

  it("supports Linear-style G chords without colliding with single keys", () => {
    expect(getChordShortcuts("G").length).toBe(12);
    expect(matchChordShortcut("G", { key: "s" } as KeyboardEvent)?.id).toBe("chord-settings");
    expect(matchChordShortcut("G", { key: "t" } as KeyboardEvent)?.id).toBe("chord-today");
    expect(matchChordShortcut("G", { key: "i" } as KeyboardEvent)?.id).toBe("chord-tasks");
    expect(matchChordShortcut("G", { key: "l" } as KeyboardEvent)?.id).toBe("chord-timeline");
    expect(matchChordShortcut("G", { key: "2" } as KeyboardEvent)?.id).toBe("chord-three-day");
    expect(matchChordShortcut("G", { key: "p" } as KeyboardEvent)?.id).toBe("chord-plugins");
    expect(matchChordShortcut("G", { key: "s", ctrlKey: true } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "G" } as KeyboardEvent)).toBeNull();
  });

  it("matches new global and direct task shortcuts without Shift collisions", () => {
    expect(matchShortcut({ key: "/" } as KeyboardEvent)?.id).toBe("command-search");
    expect(matchShortcut({ key: "c" } as KeyboardEvent)?.id).toBe("new-task");
    expect(matchShortcut({ key: "q" } as KeyboardEvent)?.id).toBe("quick-add");
    expect(matchShortcut({ key: "i" } as KeyboardEvent)?.id).toBe("toggle-ai");
    expect(matchShortcut({ key: "\\" } as KeyboardEvent)?.id).toBe("toggle-sidebar");
    expect(matchShortcut({ key: "z" } as KeyboardEvent)?.id).toBe("toggle-fullscreen");
    expect(matchShortcut({ key: "a" } as KeyboardEvent)?.id).toBe("auto-plan");
    expect(matchShortcut({ key: ",", ctrlKey: true } as KeyboardEvent)?.id).toBe("open-settings");
    expect(matchShortcut({ key: "s" } as KeyboardEvent)?.id).toBe("task-schedule");
    expect(matchShortcut({ key: "S", shiftKey: true } as KeyboardEvent)?.id).toBe("task-quick-schedule");
    expect(matchShortcut({ key: "d" } as KeyboardEvent)?.id).toBe("day-view");
    expect(matchShortcut({ key: "D", shiftKey: true } as KeyboardEvent)?.id).toBe("task-duplicate");
    expect(matchShortcut({ key: "x" } as KeyboardEvent)?.id).toBe("task-complete");
    expect(matchShortcut({ key: "u" } as KeyboardEvent)?.id).toBe("task-unschedule");
    expect(matchShortcut({ key: "p" } as KeyboardEvent)?.id).toBe("task-priority");
    expect(matchShortcut({ key: "[" } as KeyboardEvent)?.id).toBe("task-duration-dec");
    expect(matchShortcut({ key: "]" } as KeyboardEvent)?.id).toBe("task-duration-inc");
    expect(matchShortcut({ key: "l" } as KeyboardEvent)?.id).toBe("task-intent-cycle");
    expect(matchShortcut({ key: "f" } as KeyboardEvent)?.id).toBe("task-focus-timer");
    expect(matchShortcut({ key: "." } as KeyboardEvent)?.id).toBe("open-context-menu");
    expect(matchShortcut({ key: "?", shiftKey: true } as KeyboardEvent)?.id).toBe("help");
  });

  it("does not fire while typing", () => {
    expect(isTypingContext({ tagName: "input" } as unknown as EventTarget)).toBe(true);
    expect(isTypingContext({ tagName: "div", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingContext({ tagName: "button" } as unknown as EventTarget)).toBe(false);
  });

  it("ignores OS auto-repeat on one-shot action shortcuts like new-task", () => {
    expect(matchShortcut({ key: "n", repeat: true } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "c", repeat: true } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "i", repeat: true } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "n", repeat: false } as KeyboardEvent)?.id).toBe("new-task");
    expect(matchShortcut({ key: "j", repeat: true } as KeyboardEvent)?.id).toBe("previous-date");
    expect(matchShortcut({ key: "]", repeat: true } as KeyboardEvent)?.id).toBe("task-duration-inc");
  });

  it("opens search from text fields while leaving text undo and composition native", () => {
    const target = { tagName: "textarea" } as unknown as EventTarget;
    const event = (key: string, patch: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: true, target, ...patch }) as KeyboardEvent;
    expect(matchShortcut(event("k"))?.id).toBe("command-search");
    expect(matchShortcut(event("k", { ctrlKey: false, metaKey: true }))?.id).toBe("command-search");
    for (const patch of [{ isComposing: true }, { altKey: true }, { shiftKey: true }, { repeat: true }]) {
      expect(matchShortcut(event("k", patch))).toBeNull();
    }
    expect(matchShortcut(event("z"))).toBeNull();
    expect(matchShortcut(event("Backspace", { ctrlKey: false }))).toBeNull();
    expect(matchShortcut(event("Delete", { ctrlKey: false }))).toBeNull();
  });

  it("matches Ctrl or Cmd+Z only for fresh, unhandled non-editing events", () => {
    const input = { tagName: "input" } as unknown as EventTarget;
    const editor = { tagName: "span", isContentEditable: true } as unknown as EventTarget;
    const event = (patch: Partial<KeyboardEvent> = {}) =>
      ({ key: "z", ctrlKey: true, target: null, ...patch }) as KeyboardEvent;
    expect(matchShortcut(event())?.id).toBe("undo-task-operation");
    expect(matchShortcut(event({ ctrlKey: false, metaKey: true, key: "Z" }))?.id).toBe("undo-task-operation");
    expect(matchShortcut(event({ shiftKey: true }))?.id).toBe("redo-intent");
    expect(matchShortcut(event({ shiftKey: true, target: input }))).toBeNull();
    expect(matchShortcut(event({ ctrlKey: false }))?.id).toBe("toggle-fullscreen");
    for (const patch of [{ altKey: true }, { repeat: true },
      { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true }, { target: input }, { target: editor }]) {
      expect(matchShortcut(event(patch))).toBeNull();
    }
  });

  it("groups shortcut references by all 8 scopes in registry order", () => {
    const groups = groupShortcutsByScope(SHORTCUTS);
    expect(groups.map((group) => group.scope)).toEqual([
      "global",
      "chord",
      "navigation",
      "task",
      "placement",
      "drawer",
      "timeline",
      "timer",
    ]);
    expect(shortcutScopeLabel("chord", "zh")).toContain("G");
    expect(shortcutScopeLabel("placement", "en")).toContain("Placement");
    expect(shortcutScopeLabel("drawer", "zh")).toContain("详情");
    expect(shortcutScopeLabel("drawer", "en")).toContain("Details");
    // Drawer-scoped shortcuts must not hijack workspace matchShortcut.
    expect(matchShortcut({ key: "r" } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "#" } as KeyboardEvent)).toBeNull();
    expect(matchShortcut({ key: "Enter", ctrlKey: true } as KeyboardEvent)).toBeNull();
  });

  it("does not hijack Space on buttons, checkboxes, or summaries", () => {
    for (const target of [
      { tagName: "button" },
      { tagName: "summary" },
      { tagName: "div", role: "checkbox" },
      { tagName: "a" },
    ]) {
      expect(matchShortcut({ key: " ", target: target as unknown as EventTarget } as KeyboardEvent)).toBeNull();
    }
    expect(matchShortcut({ key: " ", target: null } as KeyboardEvent)?.id).toBe("timer-toggle");
  });

  it("normalizes Chinese IME punctuation and Process keys via physical code outside text inputs", () => {
    expect(matchShortcut({ key: "、", code: "Backslash", target: null } as KeyboardEvent)?.id).toBe("toggle-sidebar");
    expect(matchShortcut({ key: "【", code: "BracketLeft", target: null } as KeyboardEvent)?.id).toBe("task-duration-dec");
    expect(matchShortcut({ key: "】", code: "BracketRight", target: null } as KeyboardEvent)?.id).toBe("task-duration-inc");
    expect(matchShortcut({ key: "？", code: "Slash", shiftKey: true, target: null } as KeyboardEvent)?.id).toBe("help");
    expect(matchShortcut({ key: "Process", code: "KeyN", keyCode: 229, target: null } as KeyboardEvent)?.id).toBe("new-task");
    expect(matchChordShortcut("G", { key: "Process", code: "KeyS", keyCode: 229 } as KeyboardEvent)?.id).toBe("chord-settings");
    expect(matchShortcut({ key: "Process", code: "KeyN", keyCode: 229, target: { tagName: "input" } as unknown as EventTarget } as KeyboardEvent)).toBeNull();
  });
});
