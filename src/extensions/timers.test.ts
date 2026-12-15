import { describe, expect, it, vi } from "vitest";
import { provider } from "../../community-plugins/pomodoro/main";
import { flowtimePreset } from "../../plugin-previews/flowtime/preset";
import { getFocusTimerPreset, registerFocusTimerPreset, getTimerMode, onTimerModeOpening, onTimerModeRemoving, openTimerMode, registerTimerMode } from "./timers";
import { replaceTimerModeDuring } from "./timerModeReplacement";

describe("public timer launcher", () => {
  it("opens the registered host controls without creating or advancing a timer", () => {
    const createRuntime = vi.fn(provider.createRuntime);
    const advance = vi.fn(provider.advance);
    const remove = registerTimerMode({ ...provider, createRuntime, advance } as any);
    const launch = vi.fn(); const off = onTimerModeOpening(launch);
    try {
      openTimerMode("pomodoro"); expect(launch).toHaveBeenCalledExactlyOnceWith("pomodoro");
      expect(createRuntime).not.toHaveBeenCalled(); expect(advance).not.toHaveBeenCalled();
      remove(); expect(getTimerMode("pomodoro")).toBeUndefined();
      expect(() => openTimerMode("pomodoro")).toThrow("not enabled");
      expect(launch).toHaveBeenCalledTimes(1);
    } finally { off(); remove(); }
  });
  it("explains when host controls are unavailable and releases the launcher", () => {
    const remove = registerTimerMode(provider as any);
    const off = onTimerModeOpening(() => {}); off();
    try { expect(() => openTimerMode("pomodoro")).toThrow("not available in this window"); }
    finally { remove(); }
  });
});

it("keeps the clock registered during an in-place timer update and settles only on removal", async () => {
  const key = "pomodoro";
  const canSettle = vi.fn(() => true);
  const removed = vi.fn();
  const off = onTimerModeRemoving(removed);
  const old = registerTimerMode(provider, canSettle);
  const next = { ...provider };
  let cleanup: (() => void) | undefined;
  try {
    await replaceTimerModeDuring(key, async () => {
      old();
      expect(getTimerMode(key)).toBe(provider);
      expect(removed).not.toHaveBeenCalled();
      cleanup = registerTimerMode(next, canSettle);
    });
    expect(getTimerMode(key)).toBe(next);
    expect(removed).not.toHaveBeenCalled();
    await expect(replaceTimerModeDuring(key, async () => {
      cleanup!();
      throw Error("Activation failed");
    })).rejects.toThrow("Activation failed");
    expect(removed).toHaveBeenCalledExactlyOnceWith(key, true);
    expect(getTimerMode(key)).toBeUndefined();
  } finally { off(); cleanup?.(); old(); }
});

it("keeps an active focus preset during replacement without registering a second clock", async () => {
  const remove = registerFocusTimerPreset(flowtimePreset);
  const replacement = { ...flowtimePreset, note: () => "Updated advice" };
  let removeReplacement: (() => void) | undefined;
  try {
    await replaceTimerModeDuring(flowtimePreset.id, async () => {
      remove();
      expect(getFocusTimerPreset(flowtimePreset.id)).toBe(flowtimePreset);
      removeReplacement = registerFocusTimerPreset(replacement);
    });
    expect(getFocusTimerPreset(flowtimePreset.id)).toBe(replacement);
    expect(getTimerMode(flowtimePreset.id)).toBeUndefined();
  } finally { removeReplacement?.(); remove(); }
});

it("swaps both clocks and the focus preset together without settling an active session", async () => {
  const register = () => [
    registerTimerMode({ ...provider }),
    registerTimerMode({ ...provider, id: "countdown" }),
    registerFocusTimerPreset({ ...flowtimePreset }),
  ];
  const removed = vi.fn(), off = onTimerModeRemoving(removed);
  let cleanup = register();
  try {
    await replaceTimerModeDuring(["pomodoro", "countdown", "flowtime"], async () => {
      cleanup.forEach(dispose => dispose());
      expect(getTimerMode("countdown")).toBeDefined();
      cleanup = register();
    });
    expect(removed).not.toHaveBeenCalled();
    expect(getFocusTimerPreset("flowtime")).toBeDefined();
  } finally { off(); cleanup.forEach(dispose => dispose()); }
});
