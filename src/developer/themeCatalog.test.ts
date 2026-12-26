import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { themeCatalog, exportTheme } from "./themeCatalog";
import { validateManifest, readPackage } from "../extensions/packages";
it("includes the seven official theme styles and validated declarations", async () => {
  expect(themeCatalog.map((x) => x.manifest.id)).toEqual([
    "graphite",
    "linen",
    "liquid-glass",
    "minimal",
    "ocean",
    "sage",
    "typewriter",
  ]);
  for (const pkg of themeCatalog) {
    const m = validateManifest(pkg.manifest);
    expect(m.kind).toBe("theme");
    expect(pkg.files[m.styles!].data).toBe(
      readFileSync("community-plugins/" + m.id + "/styles.css", "utf8"),
    );
    await readPackage(new TextEncoder().encode(JSON.stringify(pkg)));
  }
});
it("round-trips styles and validated SVGs through the package reader", async () => {
  const css = "body .df-task-card {color:red}",
    style = {
      strokeWidth: 2.4,
      linecap: "square",
      brandMarks: "monochrome",
    } as const;
  const svg = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
  const pkg = await readPackage(
    new TextEncoder().encode(
      JSON.stringify(exportTheme(css, style, { "ui.settings": svg })),
    ),
  );
  expect(pkg.files["styles.css"].data).toBe(css);
  expect(pkg.manifest.icons?.style).toEqual(style);
  expect(pkg.files[pkg.manifest.icons!.overrides!["ui.settings"]].data).toBe(
    svg,
  );
  expect(() => exportTheme(css, style, { "brand.navopath-mark": svg })).toThrow(
    /protected/i,
  );
  expect(() =>
    exportTheme(css, style, { "ui.settings": "<svg><script/></svg>" }),
  ).toThrow();
});
