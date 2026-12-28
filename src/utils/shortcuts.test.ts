import { describe, expect, it } from "vitest";
import { SHORTCUTS, formatShortcutKeys, groupShortcutsByScope, isTypingContext, matchShortcut } from "./shortcuts";

describe("shortcuts", () => {
  it("lists the supported shortcuts without the retired Planning shortcut", () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id);
    expect(ids).toEqual(expect.arrayContaining(["command-search", "help", "alt-select", "new-task", "today", "execute", "timer-toggle"]));
    expect(ids).not.toContain("planning");
  });

  it("formats shortcut combos cleanly per platform and excludes range hints from matchShortcut", () => {
    expect(formatShortcutKeys("Ctrl/Cmd+K", true)).toEqual(["⌘", "K"]);
    expect(formatShortcutKeys("Ctrl/Cmd+K", false)).toEqual(["Ctrl", "K"]);
    expect(formatShortcutKeys("Ctrl/Cmd+Shift+Z", true)).toEqual(["⌘", "⇧", "Z"]);
    expect(formatShortcutKeys("Ctrl/Cmd+Shift+Z", false)).toEqual(["Ctrl", "Shift", "Z"]);
    expect(formatShortcutKeys("Alt+1–9", true)).toEqual(["⌥", "1–9"]);
    expect(formatShortcutKeys("Alt+1–9", false)).toEqual(["Alt", "1–9"]);
    expect(matchShortcut({ key: "1", altKey: true } as KeyboardEvent)).toBeNull();
  });

  it("maps ascending numeric shortcuts to progressively wider views", () => {
    expect(["1", "2", "3", "4"].map(key => matchShortcut({ key } as KeyboardEvent)?.id))
      .toEqual(["day-view", "three-day-view", "week-view", "month-view"]);
  });

  it("does not fire while typing", () => {
    expect(isTypingContext({ tagName: "input" } as unknown as EventTarget)).toBe(true);
    expect(isTypingContext({ tagName: "div", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingContext({ tagName: "button" } as unknown as EventTarget)).toBe(false);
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
    for (const patch of [{ ctrlKey: false }, { altKey: true }, { repeat: true },
      { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true }, { target: input }, { target: editor }]) {
      expect(matchShortcut(event(patch))).toBeNull();
    }
  });

  it("groups shortcut references by scope in registry order", () => {
    const groups = groupShortcutsByScope(SHORTCUTS);
    expect(groups.map((group) => group.scope)).toEqual(["global", "timeline", "mode", "timer"]);
    expect(groups[0].shortcuts.map((shortcut) => shortcut.id)).toContain("command-search");
    expect(groups[1].shortcuts.map((shortcut) => shortcut.id)).toContain("today");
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
});
