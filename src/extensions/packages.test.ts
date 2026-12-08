import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { compareVersions, compatibility, mergeExtensionPreferences, normalizeExtensionPreferences, parsePackage, readPackage, sha256 } from "./packages";
import { officialCatalog, officialPackageTexts } from "./officialPackages";

describe("community extension packages", () => {
  it("orders numbered prereleases for compatibility and updates", () => {
    expect(compareVersions("1.5.2-beta.2", "1.5.2-beta.1")).toBeGreaterThan(0);
    expect(compareVersions("1.5.2-beta.10", "1.5.2-beta.2")).toBeGreaterThan(0);
    expect(compareVersions("1.5.2-beta.2", "1.5.2")).toBeLessThan(0);
    expect(compareVersions("1.5.2-beta", "1.5.2-beta.1")).toBeLessThan(0);
    expect(compareVersions("1.5.2-beta.2", "1.5.2-beta.2")).toBe(0);
  });
  it("validates both packaged light and dark previews", () => {
    const pkg = JSON.parse(officialPackageTexts.linen);
    pkg.manifest.previews = { light: pkg.manifest.preview, dark: "missing.png" };
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("preview resource");
    pkg.manifest.previews.dark = "../dark.png";
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("raster image");
    delete pkg.manifest.previews.dark;
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("light and dark");
  });
  it("verifies every shipped offline package against the exact catalog bytes", async () => {
    for (const entry of officialCatalog.packages) {
      if (!officialPackageTexts[entry.manifest.id]) continue;
      const bytes = new TextEncoder().encode(officialPackageTexts[entry.manifest.id]);
      expect(await sha256(bytes)).toBe(entry.sha256);
      expect(parsePackage(bytes).manifest).toEqual(entry.manifest);
    }
  });
  it("loads zipped plugin packages and rejects traversal before extraction", async () => {
    const pkg = parsePackage(new TextEncoder().encode(officialPackageTexts.weather));
    const zip = zipSync({ "weather/manifest.json": strToU8(JSON.stringify(pkg.manifest)), ...Object.fromEntries(Object.entries(pkg.files).map(([name, value]) => [`weather/${name}`, strToU8(value.data)])) });
    expect((await readPackage(zip)).manifest.id).toBe("weather");
    await expect(readPackage(zipSync({ "../outside.js": strToU8("bad") }))).rejects.toThrow("Unsafe");
  });
  it("rejects executable theme manifests and missing entry points", () => {
    const pkg = JSON.parse(officialPackageTexts.linen); pkg.manifest.main = "main.js";
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("CSS and resources only");
    const plugin = JSON.parse(officialPackageTexts.weather); delete plugin.files[plugin.manifest.main];
    expect(() => parsePackage(strToU8(JSON.stringify(plugin)))).toThrow("Missing text entry");
  });
  it("requires packaged raster previews and rejects remote or executable preview paths", () => {
    const pkg = JSON.parse(officialPackageTexts.linen);
    pkg.manifest.preview = "preview.svg";
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("raster image");
    pkg.manifest.preview = "https://example.com/preview.png";
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("package-relative");
    pkg.manifest.preview = "missing.png";
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("preview resource");
  });
  it("accepts a square currentColor plugin icon and rejects colored or unsafe SVGs", () => {
    const pkg = JSON.parse(officialPackageTexts.weather);
    pkg.manifest.icon = "icon.svg";
    pkg.files["icon.svg"] = { encoding: "utf8", data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" d="M4 4h16v16H4z"/></svg>' };
    expect(parsePackage(strToU8(JSON.stringify(pkg))).manifest.icon).toBe("icon.svg");
    pkg.files["icon.svg"].data = '<svg viewBox="0 0 24 24"><path fill="#ff0000" d="M0 0h24v24z"/></svg>';
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("monochrome SVG");
    pkg.files["icon.svg"].data = '<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>';
    expect(() => parsePackage(strToU8(JSON.stringify(pkg)))).toThrow("monochrome SVG");
  });
  it("retains incompatible installations without pretending they can run", () => {
    const manifest = JSON.parse(officialPackageTexts.weather).manifest;
    expect(compatibility({ ...manifest, platforms: ["desktop"] }, "web")).toContain("Unsupported");
    expect(compatibility({ ...manifest, minAppVersion: "9.0.0" }, "desktop")).toContain("9.0.0");
  });
  it("merges per-plugin changes and tombstones without resurrecting an uninstall", () => {
    const entry = officialCatalog.packages.find(e => e.manifest.id === "weather")!;
    const item = { key: "official:weather", sourceId: "official", manifest: entry.manifest, sha256: entry.sha256, enabled: true, installedAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
    const remote = normalizeExtensionPreferences({ installed: { [item.key]: item } });
    const local = { ...remote, installed: {}, removed: { [item.key]: "2026-11-02T00:00:00Z" } };
    const merged = mergeExtensionPreferences(remote, local);
    expect(merged.installed[item.key]).toBeUndefined();
    expect(merged.removed[item.key]).toBe("2026-11-02T00:00:00Z");
    const reinstalled = { ...item, updatedAt: "2026-11-03T00:00:00Z" };
    expect(mergeExtensionPreferences(local, { installed: { [item.key]: reinstalled } }).installed[item.key]).toEqual(reinstalled);
  });
  it("validates declarative theme surfaceEngine and stepped numeric theme options", () => {
    const theme = JSON.parse(officialPackageTexts.linen);
    theme.manifest.surfaceEngine = "liquid-glass";
    theme.manifest.options = [
      { key: "refraction", label: "Refraction", type: "number", variable: "--lg-refraction", default: 1, min: 0.4, max: 1.8, step: 0.05 },
    ];
    expect(parsePackage(strToU8(JSON.stringify(theme))).manifest.surfaceEngine).toBe("liquid-glass");

    const badEngine = JSON.parse(officialPackageTexts.linen);
    badEngine.manifest.surfaceEngine = "custom-js";
    expect(() => parsePackage(strToU8(JSON.stringify(badEngine)))).toThrow("surface engine");

    const badStep = JSON.parse(officialPackageTexts.linen);
    badStep.manifest.options = [
      { key: "refraction", label: "Refraction", type: "number", variable: "--lg-refraction", default: 1, min: 0.4, max: 1.8, step: 0 },
    ];
    expect(() => parsePackage(strToU8(JSON.stringify(badStep)))).toThrow("Invalid theme options");

    const plugin = JSON.parse(officialPackageTexts.weather);
    plugin.manifest.surfaceEngine = "liquid-glass";
    expect(() => parsePackage(strToU8(JSON.stringify(plugin)))).toThrow("surface engine");
  });
  it("validates theme selections using declared CSS-safe choices", () => {
    const pkg = JSON.parse(officialPackageTexts.linen);
    const choice = { key: "preset", label: "Style", type: "select", variable: "--paper-style", default: "paper",
      choices: [{ value: "paper", label: "Paper" }, { value: "frost", label: "Frost" }] };
    const read = (option: unknown) => parsePackage(strToU8(JSON.stringify({
      ...pkg, manifest: { ...pkg.manifest, options: [option] },
    })));
    expect(read(choice).manifest.options).toEqual([choice]);
    expect(() => read({ ...choice, default: "unknown" })).toThrow("Invalid theme options");
    expect(() => read({ ...choice, choices: [choice.choices[0], choice.choices[0]] })).toThrow("Invalid theme options");
    expect(() => read({ ...choice, choices: [...choice.choices, { value: "a;b", label: "Unsafe" }] })).toThrow("Invalid theme options");
  });
});
