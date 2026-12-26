import { afterEach, describe, expect, it, vi } from "vitest";
import { applyExtensionTheme } from "./theme";
import { getEffectiveSurfaceEngine, setPreferenceSurfaceEngine } from "./themeSurface";
import { clearActiveIconPack, getActiveIconPack } from "../icons/iconPackStore";
import type { ExtensionPackage } from "./types";

afterEach(() => {
  setPreferenceSurfaceEngine(null);
  clearActiveIconPack();
  vi.unstubAllGlobals();
});

describe("community theme resources and options", () => {
  it("resolves package assets, clamps options, updates options in place, and removes all resources on unload", () => {
    const appended: any[] = [];
    const dataset: Record<string, string> = {};
    vi.stubGlobal("document", {
      documentElement: { dataset },
      createElement: () => ({ dataset: {}, textContent: "", remove: vi.fn() }),
      head: { append: (...nodes: any[]) => appended.push(...nodes) },
    });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:theme-texture");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const pkg: ExtensionPackage = {
      manifest: { id: "paper", kind: "theme", name: "Paper", description: "Paper", author: "Test", version: "1.0.0", apiVersion: 1, minAppVersion: "1.0.0", platforms: ["web"], surfaceEngine: "liquid-glass", styles: "css/theme.css", options: [
        { key: "scale", label: "Scale", type: "number", variable: "--paper-scale", default: 1, min: 0.5, max: 2, step: 0.1 },
        { key: "ink", label: "Ink", type: "color", variable: "--paper-ink", default: "#27231E" },
        { key: "preset", label: "Style", type: "select", variable: "--paper-style", default: "paper", choices: [
          { value: "paper", label: "Paper" }, { value: "frost", label: "Frost" },
        ] },
      ] },
      files: { "css/theme.css": { encoding: "utf8", data: '.df-app { background: url("../assets/paper.svg"); }' }, "assets/paper.svg": { encoding: "utf8", data: "<svg/>" } },
    };
    const dispose = applyExtensionTheme(pkg, { scale: 99, ink: "red;}body{display:none" });
    expect(create).toHaveBeenCalledOnce();
    expect(appended[0].textContent).toContain('url("blob:theme-texture")');
    expect(appended[1].textContent).toContain("--paper-scale:2");
    expect(appended[1].textContent).toContain("--paper-ink:#27231E");
    expect(dataset.navopathThemeEngine).toBe("liquid-glass");
    expect(getEffectiveSurfaceEngine()).toBe("liquid-glass");
    expect(dataset.navopathThemePreset).toBe("paper");

    dispose.updateOptions?.({ scale: 1.4, ink: "#123456", preset: "frost" });
    expect(dataset.navopathThemePreset).toBe("frost");
    expect(appended[1].textContent).toContain("--paper-style:frost");
    expect(appended[1].textContent).toContain("--paper-scale:1.4");
    expect(appended[1].textContent).toContain("--paper-ink:#123456");

    dispose.updateOptions?.({ preset: "unknown" });
    expect(dataset.navopathThemePreset).toBe("paper");
    dispose();
    expect(dataset.navopathThemePreset).toBeUndefined();
    expect(appended.every((node) => node.remove.mock.calls.length === 1)).toBe(true);
    expect(revoke).toHaveBeenCalledWith("blob:theme-texture");
    expect(dataset.navopathThemeEngine).toBeUndefined();
    expect(getEffectiveSurfaceEngine()).toBeNull();
    create.mockRestore(); revoke.mockRestore();
  });

  it("keeps preference surface engine active when theme changes", () => {
    const dataset: Record<string, string> = {};
    vi.stubGlobal("document", {
      documentElement: { dataset },
      createElement: () => ({ dataset: {}, textContent: "", remove: vi.fn() }),
      head: { append: vi.fn() },
    });
    setPreferenceSurfaceEngine("liquid-glass");
    expect(dataset.navopathThemeEngine).toBe("liquid-glass");
    expect(getEffectiveSurfaceEngine()).toBe("liquid-glass");
    setPreferenceSurfaceEngine(null);
    expect(dataset.navopathThemeEngine).toBeUndefined();
  });

  it("injects theme icon style variables, monochrome brand mark mode, and icon overrides, and restores on dispose", () => {
    const appended: any[] = [];
    const dataset: Record<string, string> = {};
    vi.stubGlobal("document", {
      documentElement: { dataset },
      createElement: () => ({ dataset: {}, textContent: "", remove: vi.fn() }),
      head: { append: (...nodes: any[]) => appended.push(...nodes) },
    });
    const pkg: ExtensionPackage = {
      manifest: {
        id: "sharp-icons",
        kind: "theme",
        name: "Sharp",
        description: "Sharp icons",
        author: "Test",
        version: "1.0.0",
        apiVersion: 1,
        minAppVersion: "1.0.0",
        platforms: ["web"],
        styles: "theme.css",
        icons: {
          style: { strokeWidth: 1.5, linecap: "square", brandMarks: "monochrome" },
          overrides: {
            "ui.settings": "icons/settings.svg",
            "brand.navopath-mark": "icons/settings.svg",
          },
        },
      },
      files: {
        "theme.css": { encoding: "utf8", data: ".df-app { color: inherit; }" },
        "icons/settings.svg": { encoding: "utf8", data: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>' },
      },
    };
    const dispose = applyExtensionTheme(pkg, {});
    expect(appended[1].textContent).toContain("--np-icon-stroke-width:1.5");
    expect(appended[1].textContent).toContain("--np-icon-linecap:square");
    expect(appended[1].textContent).toContain("--np-icon-linejoin:miter");
    expect(dataset.navopathBrandMarks).toBe("monochrome");
    expect(getActiveIconPack().owner).toBe("sharp-icons");
    expect(getActiveIconPack().brandMarks).toBe("monochrome");
    expect(getActiveIconPack().overrides.get("ui.settings")).toEqual([
      { tag: "rect", attrs: { x: "4", y: "4", width: "16", height: "16" } },
    ]);
    expect(getActiveIconPack().overrides.has("brand.navopath-mark")).toBe(false);

    dispose();
    expect(dataset.navopathBrandMarks).toBeUndefined();
    expect(getActiveIconPack().owner).toBeNull();
    expect(getActiveIconPack().brandMarks).toBe("color");
    expect(getActiveIconPack().overrides.size).toBe(0);
  });

  it("does not inject anything for the default theme", () => {
    const append = vi.fn();
    vi.stubGlobal("document", { head: { append } });
    applyExtensionTheme(null, {})();
    expect(append).not.toHaveBeenCalled();
  });
});
