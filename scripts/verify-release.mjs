#!/usr/bin/env node
/** Verify real GitHub release metadata and Windows + macOS updater manifests. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { desktopReleaseAssets, macDesktopReleaseAssets } from "./prepare-desktop-release.mjs";

const require = createRequire(import.meta.url);
const { load } = require("js-yaml");
const { normalizeUpdateHighlights } = require("../electron/update-highlights.cjs");
const tag = process.argv[2];
const requireHighlights = process.argv.includes("--require-highlights");
const draft = process.argv.includes("--draft");
const requireMac = process.argv.includes("--require-mac");
const windowsOnly = process.argv.includes("--windows-only");
if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-beta\.[1-9]\d*)?$/.test(tag || "")) {
  console.error("Usage: node scripts/verify-release.mjs <tag> (e.g. v1.5.2-beta.1)");
  process.exit(1);
}

const repo = "shawn89890916/NavoPath-planner";
const expectedVersion = tag.slice(1);
const isBeta = expectedVersion.includes("-beta.");
let failures = 0;
function fail(message) { console.error(`  FAIL  ${message}`); failures++; }
function ok(message) { console.log(`  OK    ${message}`); }

console.log(`Verifying release ${tag}...`);
let release;
try {
  release = JSON.parse(execFileSync("gh", ["release", "view", tag, "--repo", repo, "--json", "tagName,isDraft,isPrerelease,assets"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
} catch {
  console.error("Could not fetch release metadata. Is gh authenticated?");
  process.exit(2);
}
if (release.tagName !== tag) fail("release tag does not match the requested tag");
if (release.isDraft !== draft) fail(draft ? "release must remain a draft" : "release is still a draft");
else ok(draft ? "release is still private" : "release is published");
if (release.isPrerelease !== isBeta) fail(isBeta ? "Beta release must be marked prerelease" : "stable release must not be marked prerelease");
else ok(isBeta ? "Beta release is marked prerelease" : "stable release is not a prerelease");

const hasMacAssets = release.assets.some((item) => macDesktopReleaseAssets.includes(item.name));
if (windowsOnly && (requireMac || !isBeta || hasMacAssets)) fail("Windows-only is valid solely for a Beta with no Mac assets");
const checkMac = requireMac || hasMacAssets;
const required = [
  ...desktopReleaseAssets.filter((name) => isBeta || name !== "beta.yml"),
  ...(checkMac ? macDesktopReleaseAssets.filter((name) => isBeta || name !== "beta-mac.yml") : []),
];
for (const name of required) {
  const asset = release.assets.find((item) => item.name === name);
  if (!asset) fail(`missing asset: ${name}`);
  else if (asset.state !== "uploaded" || asset.size <= 0) fail(`asset is incomplete: ${name}`);
  else if (!draft && /untagged-/.test(asset.url || "")) fail(`asset is on an untagged URL: ${name}`);
  else ok(`asset present: ${name} (${asset.size} bytes)`);
}

function verifyManifestGroup(directory, manifests, expectedInstallers) {
  const contents = [];
  for (const name of manifests) {
    const file = path.join(directory, name);
    try {
      execFileSync("gh", ["release", "download", tag, "--repo", repo, "--pattern", name, "--output", file], { stdio: "ignore" });
      const yml = readFileSync(file, "utf8");
      contents.push(yml);
      const parsed = load(yml);
      const highlights = parsed?.navoReleaseHighlights;
      if (requireHighlights) {
        const normalized = normalizeUpdateHighlights(highlights);
        if (!normalized || JSON.stringify(highlights) !== JSON.stringify(normalized)) fail(name + " has no valid bilingual update highlights");
        else ok(name + " contains bilingual update highlights");
      }

      if (String(parsed?.version || "").trim() !== expectedVersion) fail(`${name} version does not match ${tag}`);
      else ok(`${name} version matches ${tag}`);
      if (!/^sha512:\s*\S+/m.test(yml)) fail(`${name} is missing sha512`);
      for (const installerName of expectedInstallers) {
        const manifestEntry = Array.isArray(parsed?.files) ? parsed.files.find((item) => item?.url === installerName) : null;
        const asset = release.assets.find((item) => item.name === installerName);
        if (!manifestEntry || !manifestEntry.sha512) fail(`${name} is missing manifest entry for ${installerName}`);
        else if (!manifestEntry.size || asset?.size !== Number(manifestEntry.size)) fail(`${name} size for ${installerName} does not match the release asset`);
        else ok(`${name} matches ${installerName} (${manifestEntry.size} bytes)`);
      }
    } catch (error) {
      fail(`could not inspect ${name}: ${error.message}`);
    } finally {
      try { unlinkSync(file); } catch { /* download may not have created a file */ }
    }
  }
  if (isBeta && contents.length === 2 && contents[0] !== contents[1]) {
    fail(`${manifests.join(" and ")} describe different installers`);
  }
}

const directory = mkdtempSync(path.join(os.tmpdir(), "navopath-release-"));
try {
  verifyManifestGroup(directory, isBeta ? ["latest.yml", "beta.yml"] : ["latest.yml"], ["NavoPath-Setup.exe"]);
  if (checkMac) {
    verifyManifestGroup(directory, isBeta ? ["latest-mac.yml", "beta-mac.yml"] : ["latest-mac.yml"], ["NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"]);
  }
} finally {
  rmdirSync(directory);
}
if (failures) {
  console.error(`${failures} release check(s) failed.`);
  process.exit(1);
}
console.log("All release and update-channel checks passed.");
