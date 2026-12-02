const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MAX_SNAPSHOT_BYTES,
  isSafeSnapshotFileName,
  isSnapshotFileSizeAllowed,
  listSnapshotEntries,
  readSnapshotFile,
  serializeSnapshot,
  writeSnapshotFile,
} = require("./snapshot-safety.cjs");

test("accepts snapshot files only within the local byte budget", () => {
  assert.equal(isSnapshotFileSizeAllowed(0), true);
  assert.equal(isSnapshotFileSizeAllowed(MAX_SNAPSHOT_BYTES), true);
  assert.equal(isSnapshotFileSizeAllowed(MAX_SNAPSHOT_BYTES + 1), false);
  assert.equal(isSnapshotFileSizeAllowed(-1), false);
  assert.equal(isSnapshotFileSizeAllowed(1.5), false);
});

test("serializes only bounded object-shaped snapshot payloads", () => {
  assert.throws(() => serializeSnapshot(null, "1.0.0"), /must be an object/);
  assert.throws(
    () => serializeSnapshot({ data: [] }, "1.0.0"),
    /data must be an object or null/,
  );
  assert.throws(
    () => serializeSnapshot({ data: { tasks: [] }, settings: { note: "long" } }, "1.0.0", undefined, 32),
    /maximum local file size/,
  );
  assert.deepEqual(
    JSON.parse(serializeSnapshot({ data: { tasks: [] } }, "1.2.3", "2026-07-27T00:00:00.000Z")),
    {
      exportedAt: "2026-07-27T00:00:00.000Z",
      appVersion: "1.2.3",
      data: { tasks: [] },
      settings: null,
      authUser: null,
    },
  );
});

test("atomically replaces snapshots and rejects oversized reads before parsing", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-snapshot-"));
  const filePath = path.join(directory, "snapshot.json");
  try {
    fs.writeFileSync(filePath, '{"marker":"old"}', "utf8");
    const source = serializeSnapshot({ data: { tasks: [] } }, "1.2.3");
    writeSnapshotFile(filePath, source);
    assert.deepEqual(readSnapshotFile(filePath).data, { tasks: [] });
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);

    fs.truncateSync(filePath, MAX_SNAPSHOT_BYTES + 1);
    assert.throws(() => readSnapshotFile(filePath), /maximum local file size/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("validates snapshot filenames and lists healthy snapshots newest first", () => {
  assert.equal(isSafeSnapshotFileName("navopath-snapshot-latest.json"), true);
  assert.equal(isSafeSnapshotFileName("navopath-snapshot-2026-12-02T08-00-00-000Z.json"), true);
  assert.equal(isSafeSnapshotFileName("../navopath-snapshot-latest.json"), false);
  assert.equal(isSafeSnapshotFileName("auth-session.json"), false);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-snapshot-list-"));
  try {
    writeSnapshotFile(
      path.join(directory, "navopath-snapshot-2026-12-01T08-00-00-000Z.json"),
      serializeSnapshot({ data: { tasks: [{ id: "1" }], projects: [] } }, "2.0.0-beta.17", "2026-12-01T08:00:00.000Z"),
    );
    writeSnapshotFile(
      path.join(directory, "navopath-snapshot-2026-12-02T08-00-00-000Z.json"),
      serializeSnapshot({ data: { tasks: [{ id: "1" }, { id: "2" }], projects: [{ id: "p1" }] } }, "2.0.0-beta.17", "2026-12-02T08:00:00.000Z"),
    );
    fs.writeFileSync(path.join(directory, "navopath-snapshot-2026-12-02T09-00-00-000Z.json"), "{broken", "utf8");
    const entries = listSnapshotEntries(directory, 10);
    assert.deepEqual(entries.map((entry) => [entry.fileName, entry.taskCount, entry.projectCount]), [
      ["navopath-snapshot-2026-12-02T08-00-00-000Z.json", 2, 1],
      ["navopath-snapshot-2026-12-01T08-00-00-000Z.json", 1, 0],
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("allows only the primary renderer to read or write desktop recovery snapshots", () => {
  const electronMainSource = fs.readFileSync(path.resolve("electron", "main.cjs"), "utf8");
  const rendererSource = fs.readFileSync(path.resolve("src", "main.tsx"), "utf8");

  assert.match(electronMainSource, /handleTrusted\("backup:writeSnapshot", \(event, payload\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:readLatest", \(event\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:listSnapshots", \(event\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:readSnapshot", \(event, fileName\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:openDirectory", async \(event\) => \{/);
  assert.equal(
    electronMainSource.match(/if \(!isPrimaryWindowEvent\(event\)\) return \{ ok: false,/g)?.length,
    5,
  );
  assert.match(rendererSource, /const isCompactWindowRoute = routeSearchParams\.get\("compactWindow"\) === "1";/);
  assert.match(rendererSource, /if \(typeof window === "undefined" \|\| isCompactWindowRoute \|\| !window\.desktopApi\?\.writeSnapshot\) return;/);
  assert.match(rendererSource, /if \(!isCompactWindowRoute\) \{\s*try \{\s*void window\.desktopApi\?\.writeSnapshot\?\.\(/);
});
