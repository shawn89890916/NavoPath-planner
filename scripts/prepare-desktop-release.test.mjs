import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertDesktopReleasePolicy, assertDesktopReleasePlatform, desktopReleaseAssets, macDesktopReleaseAssets, prepareDesktopRelease, resolveDesktopOutputDir } from "./prepare-desktop-release.mjs";

const betaPkg = { version: "1.6.0-beta.1", build: { publish: { provider: "github", releaseType: "prerelease", channel: "beta" } } };
const stablePkg = { version: "1.6.3", build: { publish: { provider: "github", releaseType: "release", channel: "latest" } } };

test("release policy accepts stable semver on latest and numbered Beta semver on beta", () => {
  assert.doesNotThrow(() => assertDesktopReleasePolicy(betaPkg));
  assert.doesNotThrow(() => assertDesktopReleasePolicy(stablePkg));
  assert.doesNotThrow(() => assertDesktopReleasePolicy({ ...stablePkg, version: "1.6.0" }));
  assert.doesNotThrow(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.0.0" }));
  assert.doesNotThrow(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.1.0" }));
  assert.doesNotThrow(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.2.2" }));
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.2.3" }), /not been explicitly approved/);
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.1.1" }), /not been explicitly approved/);
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, version: "2.0.1" }), /not been explicitly approved/);
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, version: "1.6.4" }), /not been explicitly approved/);
  for (const version of ["1.6", "1.6.0-beta", "1.6.0-alpha.1", "1.6.0-beta.0", "v1.6.0", "01.6.0"]) {
    assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, version }), /semver/);
  }
  assert.throws(() => assertDesktopReleasePolicy({ ...betaPkg, build: { publish: { provider: "github", releaseType: "release", channel: "latest" } } }), /Beta/);
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, build: { publish: { provider: "github", releaseType: "prerelease", channel: "beta" } } }), /stable/);
  assert.throws(() => assertDesktopReleasePolicy({ ...stablePkg, build: { publish: { provider: "generic", releaseType: "release", channel: "latest" } } }), /GitHub/);
});

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "navopath-beta-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const installer = Buffer.from("installer fixture");
  const hash = createHash("sha512").update(installer).digest("base64");
  const metadata = `version: ${betaPkg.version}\nfiles:\n  - url: NavoPath-Setup.exe\n    sha512: ${hash}\n    size: ${installer.length}\npath: NavoPath-Setup.exe\nsha512: ${hash}\n`;
  await writeFile(path.join(directory, "latest.yml"), metadata);
  await writeFile(path.join(directory, "beta.yml"), metadata);
  await writeFile(path.join(directory, "NavoPath-Setup.exe"), installer);
  await writeFile(path.join(directory, "NavoPath-Setup.exe.blockmap"), "blockmap");
  await writeFile(path.join(directory, "NavoPath-Portable.exe"), "portable");
  return { directory, metadata };
}

test("prepares matching beta.yml and latest.yml with the complete updater asset contract", async (t) => {
  const { directory, metadata } = await fixture(t);
  assert.deepEqual(await prepareDesktopRelease(betaPkg, directory), desktopReleaseAssets);
  assert.equal(await readFile(path.join(directory, "beta.yml"), "utf8"), metadata);
  assert.equal(await readFile(path.join(directory, "latest.yml"), "utf8"), metadata);
});

test("prepares matching stable latest.yml and beta.yml manifests", async (t) => {
  const { directory, metadata } = await fixture(t);
  const stableMetadata = metadata.replace(betaPkg.version, stablePkg.version);
  await writeFile(path.join(directory, "latest.yml"), stableMetadata);
  assert.deepEqual(await prepareDesktopRelease(stablePkg, directory), desktopReleaseAssets);
  assert.equal(await readFile(path.join(directory, "latest.yml"), "utf8"), stableMetadata);
  assert.equal(await readFile(path.join(directory, "beta.yml"), "utf8"), stableMetadata);
});

test("rejects stale manifests, changed installer content and missing updater assets", async (t) => {
  const { directory, metadata } = await fixture(t);
  await writeFile(path.join(directory, "beta.yml"), metadata.replace(betaPkg.version, "1.5.1"));
  await assert.rejects(prepareDesktopRelease(betaPkg, directory), /version/);
  await writeFile(path.join(directory, "beta.yml"), metadata);
  await writeFile(path.join(directory, "NavoPath-Setup.exe"), "installer changed");
  await assert.rejects(prepareDesktopRelease(betaPkg, directory), /size|checksum/);
  await writeFile(path.join(directory, "NavoPath-Setup.exe"), "installer fixture");
  await rm(path.join(directory, "NavoPath-Setup.exe.blockmap"));
  await assert.rejects(prepareDesktopRelease(betaPkg, directory), /ENOENT/);
});


test("adds bounded bilingual highlights to both published manifests without changing verification", async (t) => {
  const { directory, metadata } = await fixture(t);
  const highlights = {zh:["新功能","修复","改进","不应出现"],en:["New","Fix","Improvement","Not displayed"]};
  await prepareDesktopRelease(betaPkg, directory, highlights);
  const beta = await readFile(path.join(directory, "beta.yml"), "utf8");
  assert.equal(await readFile(path.join(directory, "latest.yml"), "utf8"), beta);
  assert.match(beta, /navoReleaseHighlights:/);
  assert.match(beta, /新功能/);
  assert.match(beta, /Improvement/);
  assert.doesNotMatch(beta, /不应出现|Not displayed/);
  assert.equal(beta.match(/^sha512: (.*)$/m)[1], metadata.match(/^sha512: (.*)$/m)[1]);
  await assert.rejects(prepareDesktopRelease(betaPkg, directory, {zh:["新功能"]}), /Chinese and English/);
});

test("prepares matching macOS beta-mac.yml and latest-mac.yml for universal, arm64, and x64 installers", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "navopath-mac-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const universal = Buffer.from("universal dmg fixture");
  const arm64 = Buffer.from("arm64 dmg fixture");
  const x64 = Buffer.from("x64 dmg fixture");
  const universalHash = createHash("sha512").update(universal).digest("base64");
  const arm64Hash = createHash("sha512").update(arm64).digest("base64");
  const x64Hash = createHash("sha512").update(x64).digest("base64");
  const metadata = [
    `version: ${betaPkg.version}`,
    "files:",
    "  - url: NavoPath-macOS-universal.dmg",
    `    sha512: ${universalHash}`,
    `    size: ${universal.length}`,
    "  - url: NavoPath-macOS-arm64.dmg",
    `    sha512: ${arm64Hash}`,
    `    size: ${arm64.length}`,
    "  - url: NavoPath-macOS-x64.dmg",
    `    sha512: ${x64Hash}`,
    `    size: ${x64.length}`,
    "path: NavoPath-macOS-universal.dmg",
    `sha512: ${universalHash}`,
    "",
  ].join("\n");
  await writeFile(path.join(directory, "beta-mac.yml"), metadata);
  await writeFile(path.join(directory, "NavoPath-macOS-universal.dmg"), universal);
  await writeFile(path.join(directory, "NavoPath-macOS-arm64.dmg"), arm64);
  await writeFile(path.join(directory, "NavoPath-macOS-x64.dmg"), x64);

  const highlights = { zh: ["支持多种 macOS 安装包"], en: ["Added macOS multi-arch builds"] };
  assert.deepEqual(
    await prepareDesktopRelease(betaPkg, directory, highlights, { platform: "darwin" }),
    macDesktopReleaseAssets,
  );
  const betaMac = await readFile(path.join(directory, "beta-mac.yml"), "utf8");
  assert.equal(await readFile(path.join(directory, "latest-mac.yml"), "utf8"), betaMac);
  assert.match(betaMac, /navoReleaseHighlights:/);
  assert.match(betaMac, /支持多种 macOS 安装包/);

  await writeFile(path.join(directory, "NavoPath-macOS-arm64.dmg"), "tampered");
  await assert.rejects(prepareDesktopRelease(betaPkg, directory, highlights, { platform: "darwin" }), /size|checksum/);
  assert.ok(resolveDesktopOutputDir({ build: { directories: { output: "D:/navopath-build" } } }, "darwin", {}).endsWith("release-build"));
});

test("new desktop betas package only on Windows while macOS stays available on stable", () => {
  for (const version of ["2.2.2-beta.18", "2.2.3-beta.1"]) {
    assert.doesNotThrow(() => assertDesktopReleasePlatform({ ...betaPkg, version }, "win32"));
    assert.throws(() => assertDesktopReleasePlatform({ ...betaPkg, version }, "darwin"), /Windows only/);
  }
  assert.doesNotThrow(() => assertDesktopReleasePlatform({ ...betaPkg, version: "2.2.2-beta.17" }, "darwin"));
  assert.doesNotThrow(() => assertDesktopReleasePlatform({ ...stablePkg, version: "2.2.2" }, "darwin"));
});
