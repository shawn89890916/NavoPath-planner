import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_RELEASE_CATALOG_URL, readV2PreviewCatalog } from "../src/extensions/previewCatalogV2.ts";
import { mergePluginRelease, promotePluginRelease, stagePluginRelease } from "./release-plugin-v2.mjs";

const empty = { version: 2, packages: [] };
const manifest = {
  id: "reading", name: "Reading", author: "NavoPath", description: "Reading plugin",
  version: "2.0.0", apiVersion: 2, kind: "plugin", minAppVersion: "1.7.0-beta.142",
  platforms: ["desktop"], main: "main.js", permissions: [],
};
function catalog(version, bytes, id = manifest.id) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const downloadUrl = new URL("packages-v2/" + id + "-" + version + "-" + sha256 + ".navopackage.json", PLUGIN_RELEASE_CATALOG_URL).href;
  return { ...empty, packages: [{ manifest: { ...manifest, id, version }, downloadUrl, sha256 }] };
}

test("keeps V2 release entries isolated from the legacy catalog and preserves other plugins", () => {
  const reading = catalog("2.0.0", "reading");
  assert.throws(() => readV2PreviewCatalog(reading), /immutable URL/);
  assert.throws(() => readV2PreviewCatalog(reading, "https://example.com"), /Untrusted/);
  const current = mergePluginRelease(reading, catalog("3.0.0", "quick capture", "quick-capture"));
  const next = mergePluginRelease(current, catalog("2.0.1", "reading update"));
  assert.deepEqual(next.packages.map(entry => [entry.manifest.id, entry.manifest.version]), [
    ["quick-capture", "3.0.0"], ["reading", "2.0.1"],
  ]);
  assert.throws(() => mergePluginRelease(next, reading), /advance/);
  assert.throws(() => mergePluginRelease(next, catalog("2.0.1", "different bytes")), /immutable/);
  assert.strictEqual(mergePluginRelease(next, catalog("2.0.1", "reading update")), next);
});

test("stages an actual selected plugin and changes the catalog only after digest verification", async () => {
  const dir = await mkdtemp(join(tmpdir(), "navopath-plugin-release-"));
  const candidatePath = join(dir, "candidate.json");
  const legacyPath = join(dir, "catalog-v2.json");
  const livePath = join(dir, "catalog-v2-beta150.json");
  const legacy = catalog("2.0.1", "old host package");
  let asset, notes;
  try {
    await writeFile(legacyPath, JSON.stringify(legacy));
    await assert.rejects(stagePluginRelease("reading", dir, candidatePath, "plugin-v2/reading/v0.0.0"), /tag and manifest/);
    const readingManifest = JSON.parse(await readFile(new URL("../plugin-previews/reading/manifest.json", import.meta.url), "utf8"));
    const version = readingManifest.version;
    asset = await stagePluginRelease("reading", dir, candidatePath, "plugin-v2/reading/v" + version);
    const candidate = JSON.parse(await readFile(candidatePath, "utf8"));
    assert.match(asset, /^packages-v2\/reading-/);
    notes = join(dir, "release-notes", "reading-" + version + ".md");
    assert.match(await readFile(notes, "utf8"), /### 中文[\s\S]+### English/);
    await assert.rejects(readFile(livePath, "utf8"), { code: "ENOENT" });
    await assert.rejects(promotePluginRelease(dir, candidatePath, async () => new Response("corrupted")), /SHA-256/);
    await assert.rejects(readFile(livePath, "utf8"), { code: "ENOENT" });
    const good = await readFile(join(dir, asset));
    await promotePluginRelease(dir, candidatePath, async url => {
      assert.equal(url, candidate.packages[0].downloadUrl);
      return new Response(good);
    });
    const released = JSON.parse(await readFile(livePath, "utf8"));
    assert.deepEqual(JSON.parse(await readFile(legacyPath, "utf8")), legacy);
    assert.equal(released.packages[0].manifest.version, version);
    assert.equal(released.packages[0].sha256, candidate.packages[0].sha256);
  } finally {
    await rm(candidatePath, { force: true });
    await rm(livePath, { force: true });
    await rm(legacyPath, { force: true });
    if (asset) {
      await rm(join(dir, asset), { force: true });
      await rmdir(join(dir, "packages-v2"));
    }
    if (notes) {
      await rm(notes, { force: true });
      await rmdir(join(dir, "release-notes"));
    }
    await rmdir(dir);
  }
});

test("publishes upgraded tools in separate fields for each compatible host", async () => {
  const dir = await mkdtemp(join(tmpdir(), "navopath-quick-capture-release-"));
  const candidate = join(dir, "candidate.json");
  const legacy = join(dir, "catalog-v2.json");
  const beta150 = join(dir, "catalog-v2-beta150.json");
  let quickAsset, dailyAsset, listAsset, templatesAsset;
  const boardAssets = [];
  const additionalAssets = [];
  try {
    await writeFile(legacy, JSON.stringify(empty));
    await writeFile(beta150, JSON.stringify(empty));
    quickAsset = await stagePluginRelease("quick-capture", dir, candidate, "plugin-v2/quick-capture/v2.0.0");
    const bytes = await readFile(join(dir, quickAsset));
    await promotePluginRelease(dir, candidate, async () => new Response(bytes));
    const published = JSON.parse(await readFile(beta150, "utf8"));
    assert.equal(published.packagesBeta152[0].manifest.id, "quick-capture");
    assert.equal(published.packagesBeta152[0].manifest.minAppVersion, "1.7.0-beta.152");
    assert.deepEqual(JSON.parse(await readFile(legacy, "utf8")), empty);
    assert.deepEqual(published.packages, []);

    dailyAsset = await stagePluginRelease("daily-overview", dir, candidate, "plugin-v2/daily-overview/v2.0.0");
    const dailyBytes = await readFile(join(dir, dailyAsset));
    await promotePluginRelease(dir, candidate, async () => new Response(dailyBytes));
    const withDaily = JSON.parse(await readFile(beta150, "utf8"));
    assert.equal(withDaily.packagesBeta153[0].manifest.id, "daily-overview");
    assert.equal(withDaily.packagesBeta153[0].manifest.minAppVersion, "1.7.0-beta.153");
    assert.deepEqual(withDaily.packagesBeta152, published.packagesBeta152);
    assert.deepEqual(withDaily.packages, []);

    listAsset = await stagePluginRelease("list", dir, candidate, "plugin-v2/list/v2.0.0");
    const listBytes = await readFile(join(dir, listAsset));
    await promotePluginRelease(dir, candidate, async () => new Response(listBytes));
    const withList = JSON.parse(await readFile(beta150, "utf8"));
    assert.equal(withList.packagesV2Beta2[0].manifest.id, "list");
    assert.equal(withList.packagesV2Beta2[0].manifest.minAppVersion, "2.0.0-beta.2");
    const { packagesV2Beta2, ...olderFields } = withList;
    assert.deepEqual(olderFields, withDaily);

    for (const id of ["kanban", "matrix"]) {
      const asset = await stagePluginRelease(id, dir, candidate, "plugin-v2/" + id + "/v2.0.0");
      boardAssets.push([asset, id + "-2.0.0.md"]);
      const bytes = await readFile(join(dir, asset));
      await promotePluginRelease(dir, candidate, async () => new Response(bytes));
    }
    const { packagesV2Beta19, ...validOnOlderHosts } = JSON.parse(await readFile(beta150, "utf8"));
    assert.deepEqual(packagesV2Beta19.map(entry => entry.manifest.id), ["kanban", "matrix"]);
    assert.ok(packagesV2Beta19.every(entry => entry.manifest.minAppVersion === "2.0.0-beta.19"));
    assert.deepEqual(validOnOlderHosts, withList);

    templatesAsset = await stagePluginRelease("schedule-templates", dir, candidate, "plugin-v2/schedule-templates/v2.0.0");
    const templateBytes = await readFile(join(dir, templatesAsset));
    await promotePluginRelease(dir, candidate, async () => new Response(templateBytes));
    const { packagesV2Beta20, ...olderCatalog } = JSON.parse(await readFile(beta150, "utf8"));
    assert.deepEqual(packagesV2Beta20.map(({ manifest }) => [manifest.id, manifest.minAppVersion]), [
      ["schedule-templates", "2.0.0-beta.20"],
    ]);
    assert.deepEqual(olderCatalog, { ...validOnOlderHosts, packagesV2Beta19 });
    for (const id of ["pomodoro"]) {
      const asset = await stagePluginRelease(id, dir, candidate, "plugin-v2/" + id + "/v2.1.0");
      additionalAssets.push([asset, id + "-2.1.0.md"]);
      const bytes = await readFile(join(dir, asset));
      await promotePluginRelease(dir, candidate, async () => new Response(bytes));
    }
    const timers = JSON.parse(await readFile(beta150, "utf8"));
    assert.deepEqual(timers.packagesV2Beta23.map(({ manifest }) => manifest.id), ["pomodoro"]);
    assert.deepEqual(timers.packagesBeta152, published.packagesBeta152);
    const { version } = JSON.parse(await readFile(new URL("../plugin-previews/habits/manifest.json", import.meta.url), "utf8"));
    const asset = await stagePluginRelease("habits", dir, candidate, "plugin-v2/habits/v" + version);
    additionalAssets.push([asset, "habits-" + version + ".md"]);
    const habitBytes = await readFile(join(dir, asset));
    await promotePluginRelease(dir, candidate, async () => new Response(habitBytes));
    const { packagesV2Beta32, ...prior } = JSON.parse(await readFile(beta150, "utf8"));
    assert.deepEqual(prior, timers);
    assert.deepEqual(packagesV2Beta32.map(({ manifest }) => [manifest.id, manifest.minAppVersion, manifest.permissions]), [
      ["habits", "2.0.0-beta.32", ["recurrence.rule", "recurrence.editor"]],
    ]);
    assert.deepEqual(JSON.parse(await readFile(legacy, "utf8")), empty);
  } finally {
    for (const path of [candidate, legacy, beta150]) await rm(path, { force: true });
    for (const [asset, note] of [[quickAsset, "quick-capture-2.0.0.md"], [dailyAsset, "daily-overview-2.0.0.md"], [listAsset, "list-2.0.0.md"], [templatesAsset, "schedule-templates-2.0.0.md"], ...boardAssets, ...additionalAssets]) {
      if (!asset) continue;
      await rm(join(dir, asset), { force: true });
      await rm(join(dir, "release-notes", note), { force: true });
    }
    if (quickAsset || dailyAsset || listAsset) {
      await rmdir(join(dir, "packages-v2"));
      await rmdir(join(dir, "release-notes"));
    }
    await rmdir(dir);
  }
});

test("stages plugin release notes from root CHANGELOG.md and fails closed on missing or mismatched entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "navopath-changelog-release-"));
  const secondDir = await mkdtemp(join(tmpdir(), "navopath-changelog-release-custom-"));
  const candidate = join(dir, "candidate.json");
  const legacy = join(dir, "catalog-v2.json");
  const beta150 = join(dir, "catalog-v2-beta150.json");
  const customChangelog = join(secondDir, "CHANGELOG.md");
  const customCandidate = join(secondDir, "candidate.json");
  const readingManifest = JSON.parse(await readFile(new URL("../plugin-previews/reading/manifest.json", import.meta.url), "utf8"));
  const version = readingManifest.version;
  const tag = "plugin-v2/reading/v" + version;
  try {
    await writeFile(legacy, JSON.stringify(empty));
    await writeFile(beta150, JSON.stringify(empty));
    const asset = await stagePluginRelease("reading", dir, candidate, tag);
    const noteText = await readFile(join(dir, "release-notes", `reading-${version}.md`), "utf8");
    assert.ok(noteText.startsWith(`## ${version}\n\n### 中文\n`));
    assert.match(noteText, /^### English\n/m);

    // Root CHANGELOG.md (even a custom override) is the sole source and never alters the package bytes.
    await writeFile(
      customChangelog,
      [
        "# NavoPath 更新日志",
        "",
        "## 2026-12-02",
        "",
        `### Plugin · reading · ${version}`,
        "",
        "#### 改进",
        "",
        "- 测试自定义中文条目。",
        "",
        "# NavoPath Changelog",
        "",
        "## 2026-12-02",
        "",
        `### Plugin · reading · ${version}`,
        "",
        "#### Improved",
        "",
        "- Custom English test entry.",
        "",
      ].join("\n"),
    );
    await writeFile(join(secondDir, "catalog-v2.json"), JSON.stringify(empty));
    await writeFile(join(secondDir, "catalog-v2-beta150.json"), JSON.stringify(empty));
    const customAsset = await stagePluginRelease("reading", secondDir, customCandidate, tag, {
      changelogPath: customChangelog,
    });
    assert.equal(customAsset, asset);
    const bytesFromRoot = await readFile(join(dir, asset));
    const bytesFromCustom = await readFile(join(secondDir, customAsset));
    assert.equal(Buffer.compare(bytesFromRoot, bytesFromCustom), 0);
    const customNotes = await readFile(join(secondDir, "release-notes", `reading-${version}.md`), "utf8");
    assert.match(customNotes, /测试自定义中文条目/);

    // Missing entry in root changelog fails closed.
    await writeFile(
      customChangelog,
      "# NavoPath 更新日志\n\n## 2026-12-02\n\n### Web\n\n#### 改进\n\n- 其他条目。\n\n# NavoPath Changelog\n\n## 2026-12-02\n\n### Web\n\n#### Improved\n\n- Other entry.\n",
    );
    await assert.rejects(
      () => stagePluginRelease("reading", secondDir, customCandidate, tag, { changelogPath: customChangelog }),
      /missing mirrored entry/i,
    );

    // Bilingual mismatch fails closed.
    await writeFile(
      customChangelog,
      `# NavoPath 更新日志\n\n## 2026-12-02\n\n### Plugin · reading · ${version}\n\n#### 改进\n\n- 仅有中文。\n\n# NavoPath Changelog\n\n## 2026-12-02\n\n### Plugin · list · 2.0.0\n\n#### Improved\n\n- English mismatched component.\n`,
    );
    await assert.rejects(
      () => stagePluginRelease("reading", secondDir, customCandidate, tag, { changelogPath: customChangelog }),
      /bilingual parity check failed/i,
    );

    // Tag vs manifest mismatch fails closed.
    await assert.rejects(
      () => stagePluginRelease("reading", secondDir, customCandidate, "plugin-v2/reading/v9.9.9"),
      /Release tag and manifest do not match/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(secondDir, { recursive: true, force: true });
  }
});
