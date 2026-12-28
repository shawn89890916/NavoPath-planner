import { describe, expect, it } from "vitest";
import {
  MASTERY_KEY_THRESHOLD,
  NUDGE_CLICK_THRESHOLD,
  NUDGE_DAILY_CAP,
  NUDGE_GLOBAL_COOLDOWN_MS,
  NUDGE_PER_SHORTCUT_COOLDOWN_MS,
  applyShortcutKeyUsed,
  applyShortcutPointerClick,
  createEmptyShortcutHabits,
  getShortcutHabitProgress,
  isShortcutMastered,
} from "./shortcutHabits";

describe("shortcutHabits", () => {
  it("nudges after repeated clicks and respects per-shortcut and global cooldowns", () => {
    const t0 = 1_700_000_000_000;
    let state = createEmptyShortcutHabits(t0);

    const first = applyShortcutPointerClick(state, "new-task", t0);
    expect(first.nudge).toBeNull();
    state = first.state;

    const second = applyShortcutPointerClick(state, "new-task", t0 + 1000);
    expect(NUDGE_CLICK_THRESHOLD).toBe(2);
    expect(second.nudge?.id).toBe("new-task");
    state = second.state;

    // Blocked by global cooldown
    const third = applyShortcutPointerClick(state, "today", t0 + 2000);
    expect(third.nudge).toBeNull();
    state = third.state;

    // After global cooldown, "today" can nudge, "new-task" still in per-shortcut cooldown
    const fourth = applyShortcutPointerClick(state, "new-task", t0 + NUDGE_GLOBAL_COOLDOWN_MS + 2000);
    expect(fourth.nudge).toBeNull();
    state = fourth.state;

    const fifth = applyShortcutPointerClick(state, "today", t0 + NUDGE_GLOBAL_COOLDOWN_MS + 3000);
    expect(fifth.nudge?.id).toBe("today");
    state = fifth.state;

    // After per-shortcut cooldown, "new-task" can nudge again
    const sixth = applyShortcutPointerClick(state, "new-task", t0 + NUDGE_PER_SHORTCUT_COOLDOWN_MS + 5000);
    expect(sixth.nudge?.id).toBe("new-task");
    state = sixth.state;

    // Daily cap reached (3 nudges already emitted)
    expect(NUDGE_DAILY_CAP).toBe(3);
    const seventh = applyShortcutPointerClick(state, "day-view", t0 + NUDGE_PER_SHORTCUT_COOLDOWN_MS * 2);
    state = seventh.state;
    const eighth = applyShortcutPointerClick(state, "day-view", t0 + NUDGE_PER_SHORTCUT_COOLDOWN_MS * 2 + 1000);
    expect(eighth.nudge).toBeNull();
  });

  it("graduates a shortcut to mastered after keyboard use and stops nudging", () => {
    const t0 = 1_700_000_000_000;
    let state = createEmptyShortcutHabits(t0);
    for (let i = 0; i < MASTERY_KEY_THRESHOLD; i++) {
      state = applyShortcutKeyUsed(state, "command-search");
    }
    expect(isShortcutMastered(state, "command-search")).toBe(true);
    expect(getShortcutHabitProgress(state).masteredIds).toContain("command-search");

    state = applyShortcutPointerClick(state, "command-search", t0).state;
    const res = applyShortcutPointerClick(state, "command-search", t0 + 1000);
    expect(res.nudge).toBeNull();
  });

  it("suppresses nudges when muted", () => {
    const t0 = 1_700_000_000_000;
    let state = { ...createEmptyShortcutHabits(t0), muted: true };
    state = applyShortcutPointerClick(state, "new-task", t0).state;
    expect(applyShortcutPointerClick(state, "new-task", t0 + 1000).nudge).toBeNull();
  });
});
