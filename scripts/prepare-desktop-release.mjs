import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractDesktopHighlightCandidates } from "./changelog-maintain.mjs";

const require = createRequire(import.meta.url);
const { load, dump } = require("js-yaml");
const { normalizeUpdateHighlights } = require("../electron/update-highlights.cjs");
const root = fileURLToPath(new URL("../", import.meta.url));
export const desktopReleaseAssets = ["latest.yml", "beta.yml", "NavoPath-Setup.exe", "NavoPath-Setup.exe.blockmap", "NavoPath-Portable.exe"];
const approvedStableReleaseVersions = new Set(["1.6.0", "1.6.3", "2.0.0", "2.1.0"]);

export function assertDesktopReleasePolicy(pkg) {
  const stable = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(pkg.version);
  const beta = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-beta\.[1-9]\d*$/.test(pkg.version);
  if (!stable && !beta) throw new Error("Desktop releases must use stable x.x.x or numbered Beta x.x.x-beta.N semver.");
  if (stable && !approvedStableReleaseVersions.has(pkg.version)) throw new Error(`Stable desktop release ${pkg.version} has not been explicitly approved.`);
  const expectedReleaseType = beta ? "prerelease" : "release";
  const expectedChannel = beta ? "beta" : "latest";
  if (pkg.build?.publish?.provider !== "github" || pkg.build.publish.releaseType !== expectedReleaseType || pkg.build.publish.channel !== expectedChannel) {
    throw new Error(`Desktop ${beta ? "Beta" : "stable"} releases must use GitHub ${expectedChannel} publication with releaseType ${expectedReleaseType}.`);
  }
}

export async function prepareDesktopRelease(pkg, outputDir, highlights) {
  assertDesktopReleasePolicy(pkg);
  // electron-builder emits one channel manifest. Keep both channel manifests
  // describing this build so stable and opted-in clients can use the same assets.
  const sourceName = pkg.build.publish.channel === "beta" ? "beta.yml" : "latest.yml";
  const sourcePath = path.join(outputDir, sourceName);
  const metadata = load(await readFile(sourcePath, "utf8"));
  if (metadata?.version !== pkg.version) throw new Error("Desktop manifest version does not match package.json.");
  const installer = metadata.files?.find((file) => file.url === "NavoPath-Setup.exe");
  if (!installer) throw new Error("Desktop manifest must reference NavoPath-Setup.exe.");
  const installerPath = path.join(outputDir, "NavoPath-Setup.exe");
  if ((await stat(installerPath)).size !== installer.size) throw new Error("Desktop installer size does not match its manifest.");
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(installerPath)) hash.update(chunk);
  if (hash.digest("base64") !== installer.sha512) throw new Error("Desktop installer checksum does not match its manifest.");
  if (highlights !== undefined) {
    const safeHighlights = normalizeUpdateHighlights(highlights);
    if (!safeHighlights) throw new Error("Desktop update highlights must contain Chinese and English release notes.");
    metadata.navoReleaseHighlights = safeHighlights;
    await writeFile(sourcePath, dump(metadata, { lineWidth: -1, noRefs: true }));
  }
  await copyFile(sourcePath, path.join(outputDir, sourceName === "latest.yml" ? "beta.yml" : "latest.yml"));
  for (const name of desktopReleaseAssets) {
    if (!(await stat(path.join(outputDir, name))).size) throw new Error(`Desktop release asset is empty: ${name}`);
  }
  return desktopReleaseAssets;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assertDesktopReleasePolicy(pkg);
  if (!process.argv.includes("--check-policy")) {
    const changelog = await readFile(path.join(root, "CHANGELOG.md"), "utf8");
    const highlights = extractDesktopHighlightCandidates(changelog, `v${pkg.version}`);
    await prepareDesktopRelease(pkg, path.resolve(pkg.build.directories.output), highlights);
    console.log(`Prepared ${pkg.version}: ${desktopReleaseAssets.join(", ")}`);
  }
}
