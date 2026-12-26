import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearActiveIconPack,
  getActiveIconPack,
  setActiveIconPack,
  subscribeIconPack,
} from "./iconPackStore";
import { parseSanitizedSvgPrimitives } from "./svgSanitize";

afterEach(() => {
  clearActiveIconPack();
});

describe("iconPackStore", () => {
  it("registers overrides, notifies subscribers, strips protected brand keys, and clears cleanly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeIconPack(listener);
    const settingsGlyph = parseSanitizedSvgPrimitives(`<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>`)!;
    const brandGlyph = parseSanitizedSvgPrimitives(`<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20"/></svg>`)!;

    setActiveIconPack({
      owner: "sample-theme",
      brandMarks: "monochrome",
      overrides: {
        "ui.settings": settingsGlyph,
        "brand.navopath-mark": brandGlyph,
        "BRAND.navopath-wordmark": brandGlyph,
        "ui.empty": [],
      },
    });

    const active = getActiveIconPack();
    expect(active.owner).toBe("sample-theme");
    expect(active.brandMarks).toBe("monochrome");
    expect(active.overrides.get("ui.settings")).toEqual(settingsGlyph);
    expect(active.overrides.has("brand.navopath-mark")).toBe(false);
    expect(active.overrides.has("BRAND.navopath-wordmark")).toBe(false);
    expect(active.overrides.has("ui.empty")).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    clearActiveIconPack();
    expect(getActiveIconPack().owner).toBeNull();
    expect(getActiveIconPack().brandMarks).toBe("color");
    expect(getActiveIconPack().overrides.size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);

    // Clearing an already-empty store does not emit redundantly.
    clearActiveIconPack();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    setActiveIconPack({ owner: "after-unsub", brandMarks: "monochrome" });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
