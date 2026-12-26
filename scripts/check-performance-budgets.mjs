import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { resolveDesktopOutputDir } from "./prepare-desktop-release.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const require = createRequire(import.meta.url);

function check(label, bytes, maxBytes) {
  console.log(label + ": " + (bytes / 1e6).toFixed(3) + " MB / " + maxBytes / 1e6 + " MB");
  if (bytes > maxBytes) throw new Error(label + " exceeds its size budget");
}

async function treeSize(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const bytes = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return treeSize(target);
    return (await stat(target)).size;
  }));
  return bytes.reduce((total, size) => total + size, 0);
}

async function checkFrontend() {
  const manifest = JSON.parse(await readFile(path.join(dist, ".vite", "manifest.json"), "utf8"));
  const main = Object.keys(manifest).find((key) => manifest[key].name === "main" && manifest[key].file.endsWith(".js"));
  function staticFiles(entries) {
    const visited = new Set();
    const files = new Set();
    function visit(key) {
      if (visited.has(key)) return;
      visited.add(key);
      const record = manifest[key];
      if (!record) throw new Error("Missing Vite manifest record: " + key);
      for (const file of [record.file, ...(record.css ?? []), ...(record.assets ?? [])]) files.add(file);
      for (const parent of record.imports ?? []) visit(parent);
    }
    for (const key of entries) visit(key);
    return [...files];
  }

  async function checkRoute(label, assets, limit) {
    const sizes = await Promise.all(assets.map(async (asset) => (await stat(path.join(dist, asset))).size));
    check(label, sizes.reduce((sum, size) => sum + size, 0), limit);
  }

  const widget = staticFiles(["index.html", "src/widget/WidgetApp.tsx"]);
  if (widget.some((file) => /\/(?:main-|supabase-|workspaceEnvironment-|PlanningView-|SettingsPanel-)/.test(file))) {
    throw new Error("The widget's startup graph contains workspace resources");
  }
  await checkRoute("Widget startup resources", widget, 260_000);
  await checkRoute("Cloud workspace startup resources", staticFiles(["index.html", main, "src/supabasePlannerApi.ts"]), 1_680_000);
  await check("Complete Vite output", await treeSize(dist), 10_900_000);
  // Whole-output category totals expose chunks omitted from named size-limit groups.
  const assets = await readdir(path.join(dist, "assets"), { withFileTypes: true });
  for (const [label, suffix] of [["All built JavaScript", /[.]m?js$/], ["All built CSS", /[.]css$/]]) {
    const bytes = await Promise.all(assets.filter(item => item.isFile() && suffix.test(item.name)).map(item => stat(path.join(dist, "assets", item.name)).then(item => item.size)));
    if (!bytes.length) throw new Error("Missing output category: " + label);
    console.log(label + ": " + bytes.reduce((sum, value) => sum + value, 0) + " bytes");
  }
}

async function checkAsar(archive, label) {
  const { getRawHeader, listPackage } = require("@electron/asar");
  const { header } = getRawHeader(archive);
  const modules = header.files.node_modules?.files ?? {};
  if (!modules["electron-updater"] || ["lucide-react", "three", "@capacitor", "react-markdown", "remark-gfm", "fflate"].some((name) => name in modules)) {
    throw new Error("Unexpected Electron runtime dependencies in app.asar");
  }
  if (Object.keys(header.files.electron.files).some((file) => file.endsWith(".test.cjs"))) {
    throw new Error("Desktop checks must stay outside the shipping archive");
  }
  if (listPackage(archive).some((file) => /\.m?js\.map$/.test(file))) {
    throw new Error("JavaScript source maps must stay outside the shipping archive");
  }
  await check(label, (await stat(archive)).size, 15_000_000);
}

async function checkDesktop() {
  const manifest = require("../package.json");
  const platformArg = process.argv.find((arg) => arg.startsWith("--platform="))?.slice("--platform=".length);
  const platform = platformArg || (process.platform === "darwin" ? "darwin" : "win32");
  const output = resolveDesktopOutputDir(manifest, platform);
  if (platform === "darwin") {
    const archive = path.join(output, "mac-universal", "NavoPath.app", "Contents", "Resources", "app.asar");
    await checkAsar(archive, "macOS universal app.asar");
    check("NavoPath-macOS-universal.dmg", (await stat(path.join(output, "NavoPath-macOS-universal.dmg"))).size, 260_000_000);
    for (const file of ["NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"]) {
      check(file, (await stat(path.join(output, file))).size, 150_000_000);
    }
    return;
  }

  const installed = path.join(output, "win-unpacked");
  const archive = path.join(installed, "resources", "app.asar");
  await checkAsar(archive, "Electron app.asar");
  const locales = (await readdir(path.join(installed, "locales"))).filter((file) => file.endsWith(".pak")).sort();
  const expected = manifest.build.win.electronLanguages.map((locale) => locale + ".pak").sort();
  if (locales.join(",") !== expected.join(",")) throw new Error("Unexpected Chromium locales: " + locales.join(", "));

  await check("Windows installed directory", await treeSize(installed), 355_000_000);
  for (const file of ["NavoPath-Setup.exe", "NavoPath-Portable.exe"]) {
    check(file, (await stat(path.join(output, file))).size, 112_000_000);
  }
}

if (process.argv.includes("--desktop")) await checkDesktop();
else await checkFrontend();
