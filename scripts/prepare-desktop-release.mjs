import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractDesktopHighlightCandidates } from "./changelog-maintain.mjs";

const require = createRequire(import.meta.url);
const { load, dump } = require("js-yaml");
const { gt } = require("semver");
const { normalizeUpdateHighlights } = require("../electron/update-highlights.cjs");
const root = fileURLToPath(new URL("../", import.meta.url));
export const desktopReleaseAssets = ["latest.yml", "beta.yml", "NavoPath-Setup.exe", "NavoPath-Setup.exe.blockmap", "NavoPath-Portable.exe"];
export const macDesktopReleaseAssets = ["latest-mac.yml", "beta-mac.yml", "NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"];
const approvedStableReleaseVersions = new Set(["1.6.0", "1.6.3", "2.0.0", "2.1.0", "2.2.0", "2.2.1", "2.2.2"]);

export function resolveDesktopOutputDir(pkg, platform = process.platform, env = process.env) {
  if (env?.NAVOPATH_DESKTOP_OUTPUT) return path.resolve(env.NAVOPATH_DESKTOP_OUTPUT);
  if (platform === "win32") return path.resolve(pkg.build.directories.output);
  return path.resolve(root, "release-build");
}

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

export function assertDesktopReleasePlatform(pkg, platform) {
  assertDesktopReleasePolicy(pkg);
  if (platform === "darwin" && pkg.build.publish.channel === "beta" && gt(pkg.version, "2.2.2-beta.17")) {
    throw new Error("New desktop Beta versions are packaged for Windows only.");
  }
}

async function verifyManifestFile(outputDir, metadata, fileName) {
  const entry = metadata.files?.find((file) => file.url === fileName);
  if (!entry) throw new Error(`Desktop manifest must reference ${fileName}.`);
  const filePath = path.join(outputDir, fileName);
  if ((await stat(filePath)).size !== entry.size) throw new Error(`Desktop installer size does not match its manifest: ${fileName}.`);
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  if (hash.digest("base64") !== entry.sha512) throw new Error(`Desktop installer checksum does not match its manifest: ${fileName}.`);
}

export async function prepareDesktopRelease(pkg, outputDir, highlights, options = {}) {
  const platform = options.platform || "win32";
  assertDesktopReleasePlatform(pkg, platform);
  const isMac = platform === "darwin";
  const expectedAssets = isMac ? macDesktopReleaseAssets : desktopReleaseAssets;
  const latestName = isMac ? "latest-mac.yml" : "latest.yml";
  const betaName = isMac ? "beta-mac.yml" : "beta.yml";
  // electron-builder emits one channel manifest. Keep both channel manifests
  // describing this build so stable and opted-in clients can use the same assets.
  const sourceName = pkg.build.publish.channel === "beta" ? betaName : latestName;
  const sourcePath = path.join(outputDir, sourceName);
  const metadata = load(await readFile(sourcePath, "utf8"));
  if (metadata?.version !== pkg.version) throw new Error("Desktop manifest version does not match package.json.");
  const installers = isMac ? ["NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"] : ["NavoPath-Setup.exe"];
  for (const installerName of installers) {
    await verifyManifestFile(outputDir, metadata, installerName);
  }
  if (highlights !== undefined) {
    const safeHighlights = normalizeUpdateHighlights(highlights);
    if (!safeHighlights) throw new Error("Desktop update highlights must contain Chinese and English release notes.");
    metadata.navoReleaseHighlights = safeHighlights;
    await writeFile(sourcePath, dump(metadata, { lineWidth: -1, noRefs: true }));
  }
  await copyFile(sourcePath, path.join(outputDir, sourceName === latestName ? betaName : latestName));
  for (const name of expectedAssets) {
    if (!(await stat(path.join(outputDir, name))).size) throw new Error(`Desktop release asset is empty: ${name}`);
  }
  return expectedAssets;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assertDesktopReleasePolicy(pkg);
  const platformArg = process.argv.find((arg) => arg.startsWith("--platform="))?.slice("--platform=".length);
  if (platformArg) assertDesktopReleasePlatform(pkg, platformArg);
  if (!process.argv.includes("--check-policy")) {
    const platform = platformArg || (process.platform === "darwin" ? "darwin" : "win32");
    const changelog = await readFile(path.join(root, "CHANGELOG.md"), "utf8");
    const highlights = extractDesktopHighlightCandidates(changelog, `v${pkg.version}`);
    const assets = await prepareDesktopRelease(pkg, resolveDesktopOutputDir(pkg, platform), highlights, { platform });
    console.log(`Prepared ${pkg.version} (${platform}): ${assets.join(", ")}`);
  }
}
