import { describe, expect, it } from "vitest";
import { desktopHighlightNavigation } from "./desktopHighlightNavigation";

describe("installed release links", () => {
  it("splits the supported words without removing the rest of the update note", () => {
    expect(desktopHighlightNavigation("液态玻璃默认圆角改为 32 px。","zh")).toEqual({
      before:"", label:"液态玻璃默认圆角", after:"改为 32 px。", target:{category:"appearance", anchor:"corner-radius"},
    });
    expect(desktopHighlightNavigation("Try Liquid Glass with a smaller radius.","en")?.label).toBe("Liquid Glass");
  });
  it("does not turn unknown text or supplied links into a route", () => {
    expect(desktopHighlightNavigation("https://example.com/settings","en")).toBeNull();
  });
});
