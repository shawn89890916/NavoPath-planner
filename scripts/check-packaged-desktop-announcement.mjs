import { extractFile, listPackage } from "@electron/asar";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { resolveDesktopOutputDir } from "./prepare-desktop-release.mjs";

const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const output = resolveDesktopOutputDir(pkg, "win32");
const archive = process.argv[2] || path.join(output, "win-unpacked", "resources", "app.asar");
const files = listPackage(archive).filter((name) => /[\\/]dist[\\/]assets[\\/]PlatformAnnouncement-[^\\/]+\.js$/.test(name));
if (files.length !== 1) throw new Error("The Windows package must contain one lazy announcement renderer.");
const js = extractFile(archive, path.normalize(files[0].replace(/^[\\/]+/, ""))).toString("utf8");
const url = process.env.VITE_NAVO_ANNOUNCEMENT_URL;
const key = process.env.VITE_NAVO_ANNOUNCEMENT_PUBLIC_KEY;
if (!url || !key || !js.includes(url) || !js.includes(key) || !js.includes("/rest/v1/rpc/active_navopath_announcement")) {
  throw new Error("The Windows package is missing the checked production announcement configuration.");
}
console.log("Verified announcement endpoint and dedicated public key in the actual packaged Windows renderer.");
